// 视频自动解析模块
// 大模型只能读图片（image_url），不能直接读视频文件；因此把视频关键帧转成图片，
// 上传到云存储换取临时公网 URL，再交给视觉模型读取画面字幕/场景。
// 说明：只能读取"烧录在画面上的字幕"，读不到纯音频口播（当前服务无语音转文字能力）。

const { cloud } = require('./cloud.js');

const MAX_FRAMES = 6;                 // 最多抽取帧数（控制图片数量与用量）
const FRAME_WIDTH_LIMIT = 720;        // 单帧宽度上限，控制体积
const SEEK_POINTS_MS = [0, 1500, 3200, 5200, 7600, 11000, 16000, 22000];

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// 旧版基础库的 decoder 控制方法不返回 Promise，这里统一包装
function callControl(decoder, method, args, eventName, timeoutMs) {
  return new Promise(function (resolve, reject) {
    var settled = false;
    var ok = function () { if (!settled) { settled = true; resolve(); } };
    var timer = setTimeout(ok, timeoutMs || 1500);
    try {
      var ret = decoder[method].apply(decoder, args || []);
      if (ret && typeof ret.then === 'function') {
        ret.then(function () { clearTimeout(timer); ok(); }).catch(function (e) { clearTimeout(timer); if (!settled) { settled = true; reject(e); } });
      } else if (decoder.on && eventName) {
        decoder.on(eventName, function () { clearTimeout(timer); ok(); });
      }
    } catch (e) {
      clearTimeout(timer);
      if (!settled) { settled = true; reject(e); }
    }
  });
}

// 微信一键登录（按需，仅视频解析使用）
async function ensureLogin() {
  var sessionResult = await cloud.auth.getSession();
  if (sessionResult && sessionResult.data) {
    return sessionResult.data;
  }
  return new Promise(function (resolve, reject) {
    if (typeof wx.login !== 'function') {
      reject(new Error('当前预览环境不支持微信登录，请在真机或微信开发者工具中使用视频解析'));
      return;
    }
    wx.login({
      success: async function (res) {
        if (!res.code) { reject(new Error('微信登录失败：未获取到 code')); return; }
        try {
          var appid = wx.getAccountInfoSync().miniProgram.appId;
          var result = await cloud.auth.signInWithWechat(res.code, appid);
          if (result.error || !result.data) {
            reject(new Error('登录失败：' + ((result.error && result.error.message) || '请重试')));
          } else {
            resolve(result.data);
          }
        } catch (e) { reject(e); }
      },
      fail: function () { reject(new Error('微信登录失败，请重试')); },
    });
  });
}

// 从相册/相机选择一个视频，返回本地临时路径与封面帧
function chooseVideo() {
  return new Promise(function (resolve, reject) {
    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album', 'camera'],
      success: function (res) {
        var f = res.tempFiles && res.tempFiles[0];
        if (!f) { reject(new Error('未选择到视频')); return; }
        resolve({
          path: f.tempFilePath,
          thumb: f.thumbTempFilePath || '',
          size: f.size || 0,
          duration: f.duration || 0,
        });
      },
      fail: function (err) {
        if (err && err.errMsg && err.errMsg.indexOf('cancel') >= 0) {
          reject({ cancelled: true });
        } else {
          reject(new Error('选择视频失败'));
        }
      },
    });
  });
}

// 反复取帧，直到拿到有效帧或超时
async function grabRawFrame(decoder, tries) {
  var n = tries || 12;
  for (var i = 0; i < n; i++) {
    var frame = null;
    try { frame = decoder.getFrameData(); } catch (e) { throw e; }
    if (frame && frame.data && frame.width && frame.height) return frame;
    await sleep(60);
  }
  return null;
}

// 把视频（本地路径或直链）抽成若干 jpg 临时文件
async function extractFrames(params) {
  var source = params.source;
  var thumbPath = params.thumbPath;
  var frames = []; // { tempFilePath, from }

  // 封面帧作为兜底
  if (thumbPath) frames.push({ tempFilePath: thumbPath, from: 'thumb' });

  var canDecode = typeof wx.createVideoDecoder === 'function' &&
    (typeof wx.canIUse !== 'function' || wx.canIUse('createVideoDecoder'));
  if (!canDecode) {
    if (!frames.length) throw new Error('当前微信版本不支持视频逐帧解析，请升级微信后重试');
    return frames;
  }

  var decoder = null;
  try {
    decoder = wx.createVideoDecoder();
    await callControl(decoder, 'start', [{ source: source, abortAudio: true }], 'start', 2500);

    var first = await grabRawFrame(decoder, 25);
    if (!first) throw new Error('视频无法解码，请确认是常见格式（mp4/mov）且文件未损坏');
    var W = first.width, H = first.height;
    var canvas = wx.createOffscreenCanvas({ type: '2d', width: W, height: H });
    var ctx = canvas.getContext('2d');
    var destW = Math.min(W, FRAME_WIDTH_LIMIT);
    var destH = Math.max(1, Math.round(H * destW / W));

    function drawFrame(frame) {
      try {
        var img = ctx.createImageData(frame.width, frame.height);
        img.data.set(new Uint8ClampedArray(frame.data));
        ctx.putImageData(img, 0, 0);
      } catch (e) { return Promise.resolve(null); }
      return new Promise(function (resolve) {
        wx.canvasToTempFilePath({
          canvas: canvas,
          fileType: 'jpg',
          quality: 0.75,
          destWidth: destW,
          destHeight: destH,
          success: function (r) { resolve({ tempFilePath: r.tempFilePath, from: 'frame' }); },
          fail: function () { resolve(null); },
        });
      });
    }

    var f0 = await drawFrame(first);
    if (f0) frames.push(f0);

    for (var i = 1; i < SEEK_POINTS_MS.length && frames.length < MAX_FRAMES; i++) {
      try {
        await callControl(decoder, 'seek', [SEEK_POINTS_MS[i]], 'seek', 1500);
        var fr = await grabRawFrame(decoder, 12);
        if (!fr) break; // 超出视频时长
        var out = await drawFrame(fr);
        if (out) frames.push(out);
      } catch (e) { break; }
    }
  } catch (e) {
    if (!frames.length) throw e;
    // 已有封面帧兜底，继续
  } finally {
    if (decoder) {
      try { await callControl(decoder, 'remove', [], null, 800); } catch (e) {}
    }
  }

  if (!frames.length) throw new Error('未能从视频中提取到画面，请换一个视频重试');
  return frames;
}

// 上传帧图片到云存储，换取临时公网 URL
async function uploadFrames(frames, session) {
  var fs = wx.getFileSystemManager();
  var paths = [];
  var stamp = Date.now();
  for (var i = 0; i < frames.length; i++) {
    var ab = fs.readFileSync(frames[i].tempFilePath);
    var p = cloud.storage.userPath(session.user.id, 'video-frames/' + stamp + '_' + i + '.jpg');
    var r = await cloud.storage.upload(p, ab, { contentType: 'image/jpeg', upsert: false });
    if (r.error) throw new Error('画面上传失败：' + r.error.message);
    paths.push(p);
    try { fs.unlinkSync(frames[i].tempFilePath); } catch (e) {}
  }
  var signedResult = await cloud.storage.createSignedUrls(paths, 600);
  if (signedResult.error || !signedResult.data) {
    throw new Error('获取画面链接失败：' + ((signedResult.error && signedResult.error.message) || '请重试'));
  }
  var urls = signedResult.data.map(function (x) { return x.signedUrl || x.signedURL; }).filter(Boolean);
  if (!urls.length) throw new Error('画面链接为空，请重试');
  return { urls: urls, paths: paths };
}

// 删除已上传的帧（蒸馏完成后调用，避免堆积）
async function cleanupFrames(paths) {
  if (!paths || !paths.length) return;
  try { await cloud.storage.remove(paths); } catch (e) {}
}

// 主入口：解析视频 → 返回可交给视觉模型的图片 URL
async function parseVideo(params, onProgress) {
  var mode = params.mode || 'file';
  var session = await ensureLogin();
  if (onProgress) onProgress('登录成功，准备读取视频…');

  var source = params.videoPath;
  var thumb = params.videoThumb || '';
  if (mode === 'link') {
    var link = (params.videoLink || '').trim();
    if (!/^https?:\/\//i.test(link)) {
      throw new Error('请填写以 http:// 或 https:// 开头的视频直链（.mp4 等文件地址）');
    }
    source = link;
    thumb = '';
  } else if (!source) {
    throw new Error('请先选择视频');
  }

  if (onProgress) onProgress('正在抽取视频关键画面…');
  var frames = await extractFrames({ source: source, thumbPath: thumb });
  if (onProgress) onProgress('已提取 ' + frames.length + ' 帧，正在上传画面…');
  var uploaded = await uploadFrames(frames, session);
  if (onProgress) onProgress('画面就绪，AI 正在蒸馏翻拍…');
  return {
    imageUrls: uploaded.urls,
    cloudPaths: uploaded.paths,
    frameCount: frames.length,
  };
}

module.exports = {
  ensureLogin,
  chooseVideo,
  parseVideo,
  cleanupFrames,
};
