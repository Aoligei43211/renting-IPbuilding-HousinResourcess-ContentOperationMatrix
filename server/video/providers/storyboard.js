'use strict';
// 分镜脚本：把一段合规文案拆成可拍/可生成的分镜序列（确定性规则，零算力）
// 输出结构被封面、口播、剧情三档共用。

// 按句切分，兼容中英文标点
function splitSentences(text) {
  var s = String(text || '').replace(/\r/g, '');
  var parts = s.split(/(?<=[。！？!?；;])|\n+/);
  return parts.map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 0; });
}

// 估算口播时长：中文约 4 字/秒，英文按词计，加 0.6 秒停顿
function estimateDuration(text) {
  var zh = (String(text).match(/[\u4e00-\u9fa5]/g) || []).length;
  var en = (String(text).match(/[A-Za-z]+/g) || []).length;
  var sec = zh / 4 + en / 2.6 + 0.6;
  return Math.max(1.5, Math.min(12, Math.round(sec * 10) / 10));
}

// 根据句子内容推断画面类型（供封面/剧情选素材用）
function shotType(sentence) {
  if (/价格|租金|万|元|押|首付|贷/.test(sentence)) return 'price';
  if (/面积|平米|㎡|两室|一居|三居|户型|朝向/.test(sentence)) return 'layout';
  if (/地铁|学校|商圈|公园|周边|配套/.test(sentence)) return 'location';
  if (/地铁口|楼下|步行|到达/.test(sentence)) return 'location';
  if (/合同|押金|退房|租期|核验|备案/.test(sentence)) return 'contract';
  return 'scene';
}

// 画面建议（无外部素材时用于程序化封面/分镜底图）
var SCENE_HINT = {
  price: '价格信息大字卡 + 房源实拍底图',
  layout: '户型/面积信息卡 + 室内实拍',
  location: '小区或周边配套实拍 + 位置标注',
  contract: '合同条款要点卡 + 中性背景',
  scene: '房源实拍或中性背景 + 口播字幕',
};

function buildStoryboard(input) {
  var cfg = input.cfg || {};
  var text = String(input.text || '').trim();
  var sentences = splitSentences(text);
  if (!sentences.length) throw new Error('文案为空，无法生成分镜');
  if (sentences.length > cfg.maxShots) sentences = sentences.slice(0, cfg.maxShots);

  var board = [];
  var total = 0;
  sentences.forEach(function (s, i) {
    var dur = estimateDuration(s);
    total += dur;
    board.push({
      index: i + 1,
      narration: s,
      subtitle: s.length > 40 ? s.slice(0, 38) + '…' : s,
      shotType: shotType(s),
      sceneHint: SCENE_HINT[shotType(s)],
      durationSec: dur,
      startSec: Math.round((total - dur) * 10) / 10,
      camera: i % 3 === 0 ? '缓慢推进' : i % 3 === 1 ? '固定机位' : '轻微平移',
    });
  });

  return {
    type: 'script',
    provider: 'free',
    vertical: input.vertical || 'rental',
    sourceText: text,
    shots: board,
    shotCount: board.length,
    totalDurationSec: Math.round(total * 10) / 10,
    aiLabel: cfg.aiLabel,
    createdAt: new Date().toISOString(),
  };
}

// 导出 SRT 字幕
function toSRT(board) {
  function ts(sec) {
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    var ms = Math.round((sec - Math.floor(sec)) * 1000);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + ',' + String(ms).padStart(3, '0');
  }
  return (board.shots || []).map(function (sh, i) {
    var end = sh.startSec + sh.durationSec;
    return (i + 1) + '\n' + ts(sh.startSec) + ' --> ' + ts(end) + '\n' + sh.subtitle + '\n';
  }).join('\n');
}

module.exports = {
  buildStoryboard: buildStoryboard,
  toSRT: toSRT,
  splitSentences: splitSentences,
  estimateDuration: estimateDuration,
};
