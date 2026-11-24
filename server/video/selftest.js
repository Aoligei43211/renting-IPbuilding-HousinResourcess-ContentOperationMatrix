'use strict';
// 视频产线自测（零第三方依赖）：node selftest.js
var C = require('./config.js');
var sb = require('./providers/storyboard.js');
var cover = require('./providers/cover.js');
var talking = require('./providers/talking.js');
var drama = require('./providers/drama.js');
var tokenhub = require('./tokenhub.js');
var budget = require('./budget.js');
var lowcost = require('./lowcost.js');
var server = require('./server.js');

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? ' :: ' + JSON.stringify(detail) : '')); }
}

var cfg = C.load();
cfg.dryRun = true;
var TEXT = '这套两室一厅在朝阳区，建面60平，月租金3200元。楼下就是地铁站，出行方便。房东直租，随时可以看房。';

console.log('\n=== 分镜脚本 ===');
var board = sb.buildStoryboard({ text: TEXT, cfg: cfg, vertical: 'rental' });
check('分镜数量 2-12', board.shots.length >= 2 && board.shots.length <= 12, board.shots.length);
check('时长递增且为正', board.shots.every(function (s, i) { return s.durationSec > 0 && (i === 0 || s.startSec >= board.shots[i - 1].startSec); }));
check('含 AI 标识', !!board.aiLabel, board.aiLabel);
var srt = sb.toSRT(board);
check('SRT 含时间轴', /-->/.test(srt) && /00:00:00,000/.test(srt));
check('空文本报错', (function () { try { sb.buildStoryboard({ text: '', cfg: cfg }); return false; } catch (e) { return true; } })());
// 计费口径回归：整段无标点的长文案不能被当成「一句话 12 秒」，否则报价偏低会超预算
var LONG = '字'.repeat(300);
var longBoard = sb.buildStoryboard({ text: LONG, cfg: cfg, vertical: 'rental' });
check('长文案时长按字数算（300字≈75秒+换气停顿）', longBoard.totalDurationSec >= 70 && longBoard.totalDurationSec <= 90, longBoard.totalDurationSec);
check('长句自动拆镜头', longBoard.shots.length > 1 && longBoard.shots.every(function (s) { return s.durationSec <= 12.1; }), longBoard.shots.length);
check('分镜条数仍受上限约束', longBoard.shots.length <= cfg.maxShots, longBoard.shots.length);
check('超长文案标记截断', longBoard.truncatedShots === true);

console.log('\n=== 封面 ===');
var cov = cover.buildCover({ text: TEXT, vertical: 'rental', cfg: cfg });
check('封面为 SVG', cov.format === 'svg' && /<svg/.test(cov.svg));
check('封面含中文标题', /两室一厅|朝阳区/.test(cov.svg));
check('封面含 AI 显式标识', cov.svg.indexOf(cfg.aiLabel) >= 0);
check('封面含隐式元数据', cov.meta.generatedBy === 'AI' && !!cov.meta.createdAt);
var covP = cover.buildCover({ text: TEXT, vertical: 'property', cfg: cfg });
check('买房赛道配色不同', covP.svg.indexOf('#185FA5') >= 0);
check('XSS 转义', (function () { var x = cover.buildCover({ text: '<script>x</script>', cfg: cfg }); return x.svg.indexOf('<script>') < 0; })());

console.log('\n=== 单人口播三来源 ===');
['public', 'photo', 'clone'].forEach(function (src) {
  var auth = src === 'public' ? {} : { portraitConsent: true, voiceConsent: true };
  var r = talking.buildFreeTalking(board, cfg, { avatarSource: src, auth: auth });
  check('口播-' + src + ' 产出骨架', r.format === 'motion-skeleton' && r.storyboard.shots.length === board.shots.length);
  check('口播-' + src + ' 含标识', r.reelHTML.indexOf(cfg.aiLabel) >= 0 || r.reelHTML.indexOf(cfg.sceneLabel) >= 0);
  check('口播-' + src + ' 含剪映清单', r.editList.length === board.shots.length && r.editList[0].voiceover);
});
check('照片无授权被拦截', talking.requireLicense('photo', {}).ok === false);
check('复刻缺声音授权被拦截', talking.requireLicense('clone', { portraitConsent: true }).ok === false);
check('公模无需授权', talking.requireLicense('public', {}).ok === true);

console.log('\n=== 多角色剧情 ===');
var dr = drama.buildFreeDrama(board, cfg, { roles: ['房东', '租客'] });
check('剧情角色分配', dr.roleAssignments.length === board.shots.length && dr.roles.length === 2);
check('剧情含情景演绎标识', dr.reelHTML.indexOf(cfg.sceneLabel) >= 0);
check('剧情含角色参考图提示', /角色参考图/.test(dr.editList[0].referenceImage));
check('剧情含一致性策略', !!dr.consistency);

console.log('\n=== 成本预算器 ===');
var qLow = budget.estimate('talking', 60, 'lowcost', { includeTTS: true });
check('图片数字人含配音进1元', qLow.total <= 1 && qLow.total > 0, qLow);
check('图片数字人不足1分钟按1分钟', budget.billableMinutes(20, 'lowcost') === 1);
check('逐帧档远高于1元', budget.estimate('talking', 60, 'tokenhub').total > 50);
check('免费档成本为0', budget.estimate('cover', 60, 'free').total === 0);
check('超预算被识别', budget.guard(budget.estimate('talking', 60, 'tokenhub'), 1).ok === false);
check('低价档预算内', budget.guard(qLow, 1).ok === true);
check('封面永远走free档', budget.providerFor('cover', { provider: 'tokenhub' }) === 'free');
check('口播按配置选lowcost', budget.providerFor('talking', { provider: 'lowcost' }) === 'lowcost');
check('剧情低价档不逐帧', budget.providerFor('drama', { provider: 'lowcost' }) === 'free');
check('成本说明含合计', /合计/.test(budget.explain(qLow)));

console.log('\n=== 提交前报价预览 ===');
var quoteBoard = sb.buildStoryboard({ text: TEXT, cfg: cfg, vertical: 'rental' });
var quoteByText = budget.estimate('talking', quoteBoard.totalDurationSec, 'lowcost', { includeTTS: true });
check('按文案时长报价金额为正且进1元', quoteByText.total > 0 && quoteByText.withinOneYuan, quoteByText);
check('报价时长取自分镜器', quoteByText.seconds === quoteBoard.totalDurationSec, quoteByText.seconds);
check('封面/字幕报价恒为免费', budget.providerFor('cover', { provider: 'lowcost' }) === 'free'
  && budget.estimate('cover', 60, 'free', { includeTTS: true }).total === 0);
check('超预算护栏可拦截逐帧档', budget.guard(budget.estimate('talking', 60, 'tokenhub', { includeTTS: true }), 1).ok === false);

console.log('\n=== 低成本通道（无凭证不联网）===');
var cfgLow = Object.assign({}, cfg, { provider: 'lowcost', dryRun: true });
check('低成本未配置端点视为未就绪', lowcost.ready(cfgLow) === false);
var lcDry = lowcost.dryResult(cfgLow, 60);
check('低成本 dry-run 返回成本规格', lcDry.mode === 'dry-run' && lcDry.costEstimate.total <= 1);
check('低成本不编造固定端点', /未配置/.test(lcDry.request.endpoint) || /控制台/.test(lcDry.request.note));
var lcDrama = lowcost.renderDrama(cfgLow, { board: board });
check('剧情低价档明确拒绝逐帧', lcDrama.mode === 'not-supported' && /无法/.test(lcDrama.reason));
check('剧情给出混合路由建议', /口播用/.test(lcDrama.advice) && /tokenhub/.test(lcDrama.advice));

console.log('\n=== 合规闸门 ===');
var g1 = server.gate(TEXT, 'rental');
check('干净文案通过', g1.passed === true);
var g2 = server.gate('學區房，保证入学，稳赚不赔', 'property');
check('违禁文案被拦截', g2.passed === false && !!g2.safeText);
check('拦截后返回安全文案', g2.safeText !== '學區房，保证入学，稳赚不赔');
check('title/subtitle/roles 夹带违禁词被拦截', server.gate(TEXT, 'rental', ['干净标题', ['学区房']]).passed === false);
check('合规模块就绪（fail-closed 前提）', server.complianceReady === true);

console.log('\n=== 鉴权与白名单 ===');
check('type 白名单拒绝原型链键', C.hasOwn(C.JOB_TYPES, '__proto__') === false && C.hasOwn(C.JOB_TYPES, 'toString') === false);
check('type 白名单接受自有键', C.hasOwn(C.JOB_TYPES, 'talking') === true);
var jobIdA = server.newJobId(), jobIdB = server.newJobId();
check('job id 不可预测（UUID）', jobIdA !== jobIdB && /^[0-9a-f-]{30,}$/i.test(jobIdA), jobIdA);
check('负预算上限被拒', (function () {
  try { process.env.VIDEO_MAX_YUAN = '-1'; C.load(); return false; }
  catch (e) { return /VIDEO_MAX_YUAN/.test(e.message); }
  finally { delete process.env.VIDEO_MAX_YUAN; }
})());
check('速率限制触发', (function () {
  for (var i = 0; i < 30; i++) server.rateOk('__selftest__');
  return server.rateOk('__selftest__') === false;
})());

console.log('\n=== 端到端任务 ===');
var j1 = { id: 'T1', type: 'script', input: { text: TEXT, vertical: 'rental' } };
server.runJob(j1).then(function () {
  check('script 任务完成', j1.status === 'done' && !!j1.result.storyboard);
  var j2 = { id: 'T2', type: 'cover', input: { text: TEXT, vertical: 'rental' } };
  return server.runJob(j2).then(function () {
    check('cover 任务完成', j2.status === 'done' && !!j2.artifacts.cover);
    var j3 = { id: 'T3', type: 'talking', input: { text: TEXT, vertical: 'rental', avatarSource: 'public' } };
    return server.runJob(j3).then(function () {
      check('talking 任务完成', j3.status === 'done' && !!j3.artifacts.reel);
      check('任务结果携带实际账单字段', !!j3.quote && !!j3.budget && j3.quote.seconds === quoteBoard.totalDurationSec);
      var j4 = { id: 'T4', type: 'drama', input: { text: TEXT, vertical: 'rental', roles: ['A', 'B'] } };
      return server.runJob(j4).then(function () {
        check('drama 任务完成', j4.status === 'done' && !!j4.result.roleAssignments);
        var j5 = { id: 'T5', type: 'cover', input: { text: '學區房保证升学', vertical: 'property' } };
        return server.runJob(j5).then(function () {
          check('违禁任务被拦截', j5.status === 'blocked');
          return talking.buildTalking({
            text: TEXT, cfg: cfgLow, vertical: 'rental', avatarSource: 'public', storyboard: board,
          });
        }).then(function (talkLow) {
          check('口播lowcost档附成本预览且出骨架', !!talkLow.reelHTML && !!talkLow.lowcostPreview);
          return drama.buildDrama({ text: TEXT, cfg: cfgLow, vertical: 'rental', storyboard: board });
        }).then(function (dramaLow) {
          check('剧情lowcost档附成本建议且出骨架', !!dramaLow.reelHTML && !!dramaLow.costAdvice);
          return tokenhub.renderTalking(cfg, { board: board, avatarSource: 'photo' });
        }).then(function (dry) {
          check('付费档 dry-run 不联网', dry.mode === 'dry-run' && !!dry.reason);
          check('付费档含成本提示', /积分|元/.test(dry.costHint));
          var cfgNoCred = Object.assign({}, cfg, { dryRun: false });
          return tokenhub.renderTalking(cfgNoCred, { board: board, avatarSource: 'public' });
        }).then(function (dryNoCred) {
          check('无凭证自动降级不联网', dryNoCred.mode === 'dry-run');
          console.log('\n=== 结果 ===\nPASS=' + pass + '  FAIL=' + fail);
          process.exitCode = fail ? 1 : 0;
        });
      });
    });
  });
}).catch(function (e) {
  console.log('  端到端异常: ' + (e && e.stack || e));
  fail++;
  console.log('\n=== 结果 ===\nPASS=' + pass + '  FAIL=' + fail);
  process.exitCode = 1;
});
