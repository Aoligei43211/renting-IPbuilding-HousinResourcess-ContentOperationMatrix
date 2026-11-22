'use strict';
// 多角色剧情数字人：把分镜分配给多个角色，逐镜头生成再拼接
// free 档：角色分配 + 多角色动态分镜预览 + 剪映清单（含"情景演绎"显式标识）
// tokenhub 档：每镜头用角色参考图驱动，逐段生成（dry-run 默认）

var storyboard = require('./storyboard.js');
var motion = require('./motion.js');
var C = require('../config.js');

var ROLE_COLORS = [
  { bg: '#0F6E56', accent: '#E1F5EE' },
  { bg: '#185FA5', accent: '#E6F1FB' },
  { bg: '#993C1D', accent: '#FAECE7' },
  { bg: '#534AB7', accent: '#EEEDFE' },
];

// 角色分配：按分镜轮流分配；若指定了 roles 数组则按内容关键词匹配
function assignRoles(board, roles) {
  var list = roles && roles.length ? roles : ['角色A', '角色B'];
  return (board.shots || []).map(function (sh, i) {
    var idx = i % list.length;
    return { shot: sh.index, role: list[idx], color: ROLE_COLORS[idx % ROLE_COLORS.length] };
  });
}

function buildFreeDrama(board, cfg, input) {
  var roles = input.roles || ['角色A', '角色B'];
  var assign = assignRoles(board, roles);
  var shotsWithRole = (board.shots || []).map(function (sh, i) {
    return Object.assign({}, sh, { role: assign[i].role });
  });
  var fakeBoard = Object.assign({}, board, { shots: shotsWithRole });
  return {
    type: 'drama',
    provider: 'free',
    format: 'motion-skeleton',
    roles: roles,
    roleAssignments: assign,
    storyboard: fakeBoard,
    srt: storyboard.toSRT(board),
    reelHTML: motion.buildReelHTML(fakeBoard, cfg, {
      label: cfg.sceneLabel || cfg.aiLabel,
      roles: shotsWithRole.map(function (s) { return '出演：' + s.role; }),
    }),
    editList: (board.shots || []).map(function (sh, i) {
      return {
        shot: sh.index,
        role: assign[i].role,
        seconds: sh.durationSec,
        referenceImage: '角色参考图：' + assign[i].role + '（需本人授权或平台公模）',
        subtitle: sh.subtitle,
        voiceover: sh.narration,
        transition: '硬切 / 叠化 0.3s',
      };
    }),
    // 角色一致性策略（给用户看，降低"脸崩"预期）
    consistency: '每个角色固定一张参考图，全程复用；不要中途换图，避免跨镜头不一致。',
    note: '剧情类强制标注"情景演绎"；角色形象需授权或平台公模，不得冒用真人。',
    meta: {
      generatedBy: 'AI', label: cfg.aiLabel, sceneLabel: cfg.sceneLabel,
      roles: roles, createdAt: new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
  };
}

async function buildDrama(input) {
  var cfg = input.cfg || {};
  var board = input.storyboard || storyboard.buildStoryboard({ text: input.text, cfg: cfg, vertical: input.vertical });
  if (cfg.provider === 'lowcost') {
    var lc = require('../lowcost.js');
    var low = lc.renderDrama(cfg, { board: board, roles: input.roles || ['角色A', '角色B'] });
    var fb = buildFreeDrama(board, cfg, input);
    fb.costAdvice = low; // 说明为何剧情不能走低价档，以及混合路由建议
    return fb;
  }
  if (cfg.provider === 'tokenhub' && C.tokenhubReady(cfg)) {
    var th = require('../tokenhub.js');
    return await th.renderDrama(cfg, { board: board, roles: input.roles || ['角色A', '角色B'] });
  }
  return buildFreeDrama(board, cfg, input);
}

module.exports = { buildDrama: buildDrama, buildFreeDrama: buildFreeDrama, assignRoles: assignRoles };
