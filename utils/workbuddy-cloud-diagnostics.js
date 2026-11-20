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
