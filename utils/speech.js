// 语音能力：微信同声传译插件（语音转文字）+ 录音附件兜底
// 插件不可用时（预览环境 / 未添加插件）自动降级为"录音附件 + 文字输入"，不阻塞主链路。

const PLUGIN_NAME = 'WechatSI';

function getPlugin() {
  try {
    if (typeof requirePlugin !== 'function') return null;
    return requirePlugin(PLUGIN_NAME);
  } catch (e) {
    return null;
  }
}

function asrAvailable() {
  var p = getPlugin();
  return !!(p && typeof p.getRecordRecognitionManager === 'function');
}

// 语音转文字（需求对话用）。onFinal 收到最终文本；失败时回调 onFallback 提示改文字输入
function startASR(handlers) {
  var h = handlers || {};
  var plugin = getPlugin();
  if (!plugin) {
    if (h.onFallback) h.onFallback('当前环境不支持语音识别，请改用文字输入');
    return false;
  }
  var manager = plugin.getRecordRecognitionManager();
  manager.onStart = function () { if (h.onStart) h.onStart(); };
  manager.onRecognize = function (res) { if (h.onPartial && res && res.result) h.onPartial(res.result); };
  manager.onStop = function (res) {
    var text = res && res.result ? String(res.result).trim() : '';
    if (text && h.onFinal) h.onFinal(text);
    else if (h.onFallback) h.onFallback('没有识别到内容，请再说一遍或改用文字');
  };
  manager.onError = function (res) {
    if (h.onFallback) h.onFallback('语音识别失败：' + ((res && res.msg) || '请改用文字输入'));
  };
  try {
    manager.start({ duration: 30000, lang: 'zh_CN' });
    return true;
  } catch (e) {
    if (h.onFallback) h.onFallback('语音启动失败，请改用文字输入');
    return false;
  }
}

function stopASR() {
  var plugin = getPlugin();
  if (!plugin) return;
  try { plugin.getRecordRecognitionManager().stop(); } catch (e) {}
}

// 录一段语音（房源语音介绍用），返回临时文件路径
function recordVoice(handlers) {
  var h = handlers || {};
  var recorder = wx.getRecorderManager();
  recorder.onStop(function (res) {
    if (res && res.tempFilePath && h.onStop) h.onStop({ path: res.tempFilePath, duration: res.duration || 0 });
    else if (h.onError) h.onError('录音失败，请重试');
  });
  recorder.onError(function () { if (h.onError) h.onError('录音失败，请重试'); });
  try {
    recorder.start({ duration: 60000, format: 'mp3', sampleRate: 16000, numberOfChannels: 1 });
    return { stop: function () { try { recorder.stop(); } catch (e) {} } };
  } catch (e) {
    if (h.onError) h.onError('录音启动失败');
    return null;
  }
}

function playVoice(url) {
  if (!url) return;
  var audio = wx.createInnerAudioContext();
  audio.src = url;
  audio.play();
  audio.onError(function () { wx.showToast({ title: '语音播放失败', icon: 'none' }); });
}

module.exports = {
  asrAvailable: asrAvailable,
  startASR: startASR,
  stopASR: stopASR,
  recordVoice: recordVoice,
  playVoice: playVoice,
};
