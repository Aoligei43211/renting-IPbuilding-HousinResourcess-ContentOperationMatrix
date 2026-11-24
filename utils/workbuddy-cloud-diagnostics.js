function diagnosticObject(value) {
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return {};
        }
    }
    return value !== null && typeof value === 'object' ? value : {};
}

function diagnosticText(value) {
    return typeof value === 'string' ? value.slice(0, 512) : undefined;
}

function responseHeader(headers, name) {
    const key = Object.keys(headers || {}).find(key => key.toLowerCase() === name);
    return key ? diagnosticText(headers[key]) : undefined;
}

function logFailure(options, startedAt, status, data, headers) {
    const url = options.url.split(/[?#]/, 1)[0].replace(/^(https?:\/\/)[^/]*@/, '$1');
    const payload = diagnosticObject(data);
    const nestedError = typeof payload.error === 'object' ? diagnosticObject(payload.error) : {};
    let code = payload.code;
    if (typeof payload.error === 'string') code = payload.error;
    else if (nestedError.code !== undefined) code = nestedError.code;
    const rawMessage = payload.error_description || nestedError.message || payload.message;
    const message = typeof rawMessage === 'string'
        ? diagnosticText(rawMessage.split(options.url).join(url))
        : undefined;
    const login = /^https?:\/\/[^/]+\/\.cloud\/auth\/v1\/login-wechat$/.test(url)
        ? diagnosticObject(options.data)
        : {};

    // 只记录失败摘要，避免凭据、查询参数和完整响应体进入手机日志。
    console.error('[WorkBuddy Cloud] request failed', JSON.stringify({
        stage: status === 0 ? 'network' : 'http',
        method: (options.method || 'GET').toUpperCase(),
        url,
        status,
        durationMs: Date.now() - startedAt,
        appid: diagnosticText(login.appid),
        code: typeof code === 'number' ? code : diagnosticText(code),
        message: message || `HTTP ${status}`,
        requestId: responseHeader(headers, 'x-request-id'),
        traceId: responseHeader(headers, 'x-trace-id'),
    }));
}

// 字符串 -> UTF-8 字节，用于把普通响应用作流式 chunk（兼容中文）
function toUtf8Bytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c < 0x80) {
            out.push(c);
        } else if (c < 0x800) {
            out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
        } else if (c >= 0xD800 && c <= 0xDBFF) {
            const lo = str.charCodeAt(i + 1);
            if (!isNaN(lo)) {
                const cp = 0x10000 + ((c - 0xD800) << 10) + (lo - 0xDC00);
                out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
                i++;
            } else {
                out.push(0xEF, 0xBF, 0xBD);
            }
        } else {
            out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
        }
    }
    return new Uint8Array(out);
}

// H5 / 应用卡预览环境没有小程序原生的分块回调（onChunkReceived）。
// 这里判断是否处于该环境：小程序真机没有 window/document。
function isH5Runtime(originalWx) {
    const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';
    if (!hasDom) return false;
    // 小程序真机即使注入了 window 也通常没有 DOM；再以 wx 的浏览器特征兜底。
    return true;
}

// 二进制上传：SDK 的 miniProgramFetch 把 ArrayBuffer 直接塞给 wx.request 的 data，
// 真机网络层会以 net::ERR_FAILED 拒绝。微信官方上传文件的通道是 wx.uploadFile
// （multipart/form-data），而 WorkBuddy 云存储是 Supabase Storage 协议 —— 其标准上传
// 正是 multipart。注意：Supabase JS SDK 用空字符串字段名，但微信的 wx.uploadFile 要求
// name 必填且非空（传 '' 会报 uploadFile:fail fileName error），故这里用 'file'
// （Supabase 服务端不挑字段名，Dart/Flutter 直接调 REST 即用 'file'）。
// 这里在适配层把「POST + ArrayBuffer」请求转成 wx.uploadFile，复用 SDK 已拼好的
// URL / Bearer token / x-upsert 头，SDK 上层完全无感知。这样图片/视频/凭证可上传任意
// 大小、保留原始格式，且不受 wx.request 二进制 body 的大小限制。
const BINARY_UPLOAD_ENABLED = true;

function isArrayBuffer(data) {
    if (typeof ArrayBuffer === 'undefined') return false;
    return data instanceof ArrayBuffer || (data && data.buffer instanceof ArrayBuffer);
}

// 把 SDK 传入的二进制 body 转成 wx.uploadFile 能上传的本地临时文件。
function writeBinaryTempFile(fsManager, data, ext) {
    const ab = data instanceof ArrayBuffer ? data : data.buffer;
    const bytes = new Uint8Array(ab);
    const dir = (typeof wx !== 'undefined' && wx.env && wx.env.USER_DATA_PATH) ? wx.env.USER_DATA_PATH : '';
    const path = (dir ? dir + '/' : '') + 'wb-cloud-upload-' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + (ext || '');
    fsManager.writeFileSync(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), 'binary');
    return path;
}

function createDiagnosticWx(originalWx) {
    // 自定义 wx 适配器可能只实现请求和存储接口。
    if (typeof originalWx.getAccountInfoSync === 'function') {
        const appid = originalWx.getAccountInfoSync().miniProgram.appId;
        console.info('[WorkBuddy Cloud] initialized', JSON.stringify({ appid }));
    }

    const h5 = isH5Runtime(originalWx);

    const diagnosticWx = {
        request(options) {
            const startedAt = Date.now();
            const isChunked = options.enableChunked === true;

            // 二进制上传拦截：仅真机（非 H5）+ 有 wx.uploadFile + POST + ArrayBuffer body。
            // 这是 SDK storage.upload() 发出的唯一形态；JSON 请求 data 是字符串，不会命中。
            if (BINARY_UPLOAD_ENABLED && !h5 && typeof originalWx.uploadFile === 'function' &&
                typeof originalWx.getFileSystemManager === 'function' &&
                String(options.method || 'GET').toUpperCase() === 'POST' && isArrayBuffer(options.data)) {
                let tempPath = '';
                let uploadTask = null;
                const proxyTask = { abort() { if (uploadTask && uploadTask.abort) uploadTask.abort(); } };
                try {
                    // 从 SDK 已拼好的路径里取扩展名，让临时文件带正确后缀。
                    const urlPath = String(options.url || '').split('?')[0];
                    const m = urlPath.match(/\.([a-zA-Z0-9]{1,5})$/);
                    tempPath = writeBinaryTempFile(originalWx.getFileSystemManager(), options.data, m ? '.' + m[1] : '');
                } catch (e) {
                    const err = { errMsg: 'wx.uploadFile failed: 写临时文件失败 ' + (e && e.message) };
                    logFailure(options, startedAt, 0, { message: err.errMsg });
                    if (options.fail) options.fail(err);
                    return proxyTask;
                }

                // 透传 SDK 的鉴权头，但移除 content-type —— 它由 wx.uploadFile 按 multipart 自动设置。
                const header = {};
                Object.keys(options.header || {}).forEach(function (k) {
                    if (k.toLowerCase() !== 'content-type') header[k] = options.header[k];
                });

                uploadTask = originalWx.uploadFile({
                    url: options.url,
                    filePath: tempPath,
                    // 微信要求 name 必填且非空，传 '' 会在请求发出前直接报 uploadFile:fail fileName error。
                    // Supabase Storage 服务端不挑字段名：Dart/Flutter 直接调 REST 时就用 'file'，
                    // 服务端取 multipart 的第一个文件 part，因此这里用 'file' 兼容两端。
                    name: 'file',
                    header: header,
                    timeout: 120000,
                    success(result) {
                        // 包装成 wx.request 的响应形态，交回 SDK 的 miniProgramFetch 解析。
                        const r = {
                            statusCode: result.statusCode,
                            header: result.header || {},
                            data: result.data,
                        };
                        if (result.statusCode < 200 || result.statusCode >= 300) {
                            logFailure(options, startedAt, result.statusCode, result.data, result.header);
                        }
                        if (options.success) options.success.call(this, r);
                    },
                    fail(result) {
                        if (!result.errMsg || result.errMsg.indexOf('abort') < 0) {
                            logFailure(options, startedAt, 0, { message: result.errMsg });
                        }
                        if (options.fail) options.fail.call(this, result);
                    },
                    complete() {
                        try { originalWx.getFileSystemManager().unlinkSync(tempPath); } catch (e) {}
                    },
                });
                console.info('[WorkBuddy Cloud] binary upload via wx.uploadFile', JSON.stringify({
                    url: String(options.url || '').split('?')[0],
                    bytes: (options.data.byteLength || (options.data.buffer && options.data.buffer.byteLength) || 0),
                }));
                return proxyTask;
            }

            // 预览环境 + SSE 流式请求：降级为普通请求，拿到完整文本后手动喂给分块回调。
            if (h5 && isChunked) {
                let chunkCb = null;
                let headerCb = null;
                let pushed = false;
                let realTask = null;

                const proxyTask = {
                    onHeadersReceived(cb) { headerCb = cb; },
                    onChunkReceived(cb) { chunkCb = cb; },
                    abort() { if (realTask && realTask.abort) realTask.abort(); },
                };

                realTask = originalWx.request({
                    ...options,
                    enableChunked: false,
                    responseType: 'text',
                    success(result) {
                        if (result.statusCode < 200 || result.statusCode >= 300) {
                            logFailure(options, startedAt, result.statusCode, result.data, result.header);
                        }
                        let text = '';
                        if (typeof result.data === 'string') text = result.data;
                        else if (result.data && typeof result.data === 'object') text = JSON.stringify(result.data);
                        if (chunkCb && !pushed && text) {
                            pushed = true;
                            if (headerCb) headerCb({ header: result.header || {} });
                            chunkCb({ data: toUtf8Bytes(text) });
                        }
                        if (options.success) options.success.call(this, result);
                    },
                    fail(result) {
                        if (result.errMsg !== 'request:fail abort') {
                            logFailure(options, startedAt, 0, { message: result.errMsg });
                        }
                        if (options.fail) options.fail.call(this, result);
                    },
                });
                return proxyTask;
            }

            // 真机：原生分块路径，仅加日志包装，行为不变。
            return originalWx.request({
                ...options,
                success(result) {
                    if (result.statusCode < 200 || result.statusCode >= 300) {
                        logFailure(options, startedAt, result.statusCode, result.data, result.header);
                    }
                    if (options.success) options.success.call(this, result);
                },
                fail(result) {
                    if (result.errMsg !== 'request:fail abort') {
                        logFailure(options, startedAt, 0, { message: result.errMsg });
                    }
                    if (options.fail) options.fail.call(this, result);
                },
            });
        },
        getStorageSync(key) {
            return originalWx.getStorageSync(key);
        },
        setStorageSync(key, value) {
            return originalWx.setStorageSync(key, value);
        },
        removeStorageSync(key) {
            return originalWx.removeStorageSync(key);
        },
    };
    for (const method of ['getAccountInfoSync', 'getRandomValues', 'navigateToMiniProgram']) {
        if (typeof originalWx[method] === 'function') {
            diagnosticWx[method] = originalWx[method].bind(originalWx);
        }
    }
    return diagnosticWx;
}

module.exports = { createDiagnosticWx, isH5Runtime, toUtf8Bytes };
