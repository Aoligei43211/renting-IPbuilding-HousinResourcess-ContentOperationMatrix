/* 荷包找房 H5 · 登录（手机号验证码 / 微信扫码 / 平台 Relay）
 *
 * 为什么手机号是主路径：
 *   云服务的微信网页授权中继只会 302 到 open.weixin.qq.com/connect/qrconnect，
 *   scope 固定 snsapi_login —— 那是「电脑上手机扫码」。手机自带微信时没法扫自己的屏幕，
 *   而 relay 不提供公众号 snsapi_base 授权，手机内拿不到 openid。
 *   所以手机端统一走手机号 + 短信验证码（云服务原生支持，一次登录长期有效），
 *   电脑端两种都留。
 *
 * 关键约束（来自云服务认证文档，别改）：
 *   1. redirectTo 只能是 location.origin（站点根）。子路径会 404，code 直接丢失。
 *   2. 回调必须在任何鉴权守卫之前处理，code 是一次性的。
 *   3. 处理成功后必须清掉 ?code=&state=&provider=，否则刷新会重放已用过的 code。
 *   4. 只能用 handleWechatWebCallback，不能调 handleOAuthCallback（那是已下线的 Google 流程）。
 *
 * 外层只做状态管理，真正的登录动作全交给 SDK；不手写 /.cloud/auth/** 的请求。
 * 例外：数据库 RPC 走 PostgREST（SDK 的 database 模块同样可用，这里直接用 REST 更短）。
 */
(function () {
  'use strict';

  var cfg = window.HD_CONFIG || {};
  var CLOUD_KEYS = ['code', 'state', 'provider'];
  var RETURN_KEY = 'hd_return';
  var PW_KEY = 'hd_phone_pw';
  // browserEndpoint 为空串 = 同源代理（见 h5/server.js 的 /.cloud/* 转发）
  var EP = (cfg.browserEndpoint === undefined) ? String(cfg.endpoint || '') : String(cfg.browserEndpoint || '');
  var DB = String(EP || '').replace(/\/+$/, '') + '/.cloud/database/rest/';

  var state = {
    ready: false,
    signedIn: false,
    user: null,
    error: '',
    busy: false,
    cloudReady: false
  };

  var listeners = [];
  var resolveReady;
  var readyPromise = new Promise(function (res) { resolveReady = res; });

  function emit() {
    listeners.forEach(function (fn) {
      try { fn(state); } catch (e) { /* 单个订阅者出错不影响其他 */ }
    });
  }

  function isRootPath(p) {
    return p === '/' || p === '/index.html';
  }

  // 微信内置浏览器：这里扫不了自己屏幕上的二维码，只能走手机号
  function inWeChat() {
    return /MicroMessenger/i.test(navigator.userAgent || '');
  }

  // 11 位纯数字（容忍 +86 / 0086 / 空格 / 短横）
  function digitsOf(raw) {
    var d = String(raw == null ? '' : raw).replace(/\D/g, '');
    if (d.slice(0, 4) === '0086') d = d.slice(4);
    else if (d.length === 13 && d.slice(0, 2) === '86') d = d.slice(2);
    return d;
  }

  // signUp 必须带密码（云端拒绝纯用户名注册）；同设备复用同一个，别每次生成新的
  function devicePassword() {
    try {
      var p = localStorage.getItem(PW_KEY) || '';
      if (p.length >= 8) return p;
      p = 'Hd' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(PW_KEY, p);
      return p;
    } catch (e) {
      return 'Hd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
  }

  // 网关会把每个请求的 Authorization 换成它自己的站点令牌（云服务判 invalid_grant），
  // SDK 内部设置的 Authorization 必须在发出去之前搬进 x-hd-token，再由代理还原。
  function proxiedFetch(url, opt) {
    opt = opt || {};
    var out = {};
    var src = opt.headers || {};
    if (typeof Headers !== 'undefined' && src instanceof Headers) {
      src.forEach(function (v, k) { out[k] = v; });
    } else {
      Object.keys(src).forEach(function (k) { out[k] = src[k]; });
    }
    Object.keys(out).forEach(function (k) {
      if (k.toLowerCase() !== 'authorization') return;
      var v = String(out[k] || '').replace(/^Bearer\s+/i, '').trim();
      delete out[k];
      if (v) out['x-hd-token'] = v;
    });
    return fetch(url, Object.assign({}, opt, { headers: out }));
  }

  // ---------- SDK 初始化 ----------
  var cloud = null;
  var initError = '';
  (function init() {
    var factory = window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud;
    if (!factory) { initError = '云端 SDK 未加载'; return; }
    if ((!EP && !cfg.endpoint) || !cfg.publishableKey) { initError = '云端未配置'; return; }
    if (!cfg.oauthRelayBaseUrl) { initError = '缺少登录中继地址'; return; }
    try {
      cloud = factory({
        endpoint: (EP ? new URL(EP, location.origin).href : location.origin).replace(/\/+$/, ''),
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey,
        fetch: proxiedFetch
      });
      state.cloudReady = true;
    } catch (e) {
      initError = (e && e.message) || '云端初始化失败';
    }
  })();

  function pickUser(session) {
    if (!session) return null;
    var u = session.user || {};
    var meta = u.user_metadata || u.metadata || {};
    return {
      id: u.id || '',
      name: meta.nickname || meta.name || meta.full_name || u.nickname || u.name || '',
      avatar: meta.avatar_url || meta.avatar || u.avatar_url || '',
      phone: u.phone || '',
      email: u.email || ''
    };
  }

  function applySession(session) {
    state.user = pickUser(session);
    state.signedIn = !!session;
    emit();
  }

  async function refreshSession() {
    if (!cloud) return null;
    try {
      var cur = await cloud.auth.getSession();
      applySession(cur && cur.data);
      return cur && cur.data;
    } catch (e) {
      return null;
    }
  }

  async function restore() {
    if (!cloud) {
      state.error = initError;
      state.ready = true;
      emit();
      return resolveReady(state);
    }

    var url = new URL(location.href);
    var hasCallback = url.searchParams.has('code') || url.searchParams.has('error');

    // 回调只落根路径；若在别的页面收到，带回根路径处理（code 一次性，不能留）
    if (hasCallback && !isRootPath(url.pathname)) {
      location.replace('/' + url.search);
      return;
    }

    if (hasCallback) {
      var provider = url.searchParams.get('provider');
      var handler = provider === 'wechat'
        ? cloud.auth.handleWechatWebCallback
        : provider === 'workbuddy' ? cloud.auth.handleWorkBuddyCallback : null;

      if (typeof handler !== 'function') {
        state.error = '授权回调缺少有效的登录方式，请重新登录';
      } else {
        try {
          var res = await handler.call(cloud.auth);
          if (res && res.error) {
            state.error = res.error.message || '登录失败，请重试';
          } else if (res && res.data) {
            CLOUD_KEYS.forEach(function (k) { url.searchParams.delete(k); });
            history.replaceState(null, '', url.pathname + url.search + url.hash);
          }
        } catch (e) {
          state.error = (e && e.message) || '登录回调处理失败';
        }
      }
    }

    try {
      var cur = await cloud.auth.getSession();
      if (cur && cur.error) state.error = state.error || cur.error.message;
      applySession(cur && cur.data);
    } catch (e) {
      state.error = state.error || (e && e.message) || '读取登录状态失败';
    }

    // 登录完成后回到原页面：回调只能落站点根，不记来处的话，
    // 在详情页点「登录」会被送回列表，用户还得自己找回来。
    var back = '';
    try { back = sessionStorage.getItem(RETURN_KEY) || ''; } catch (e) { back = ''; }
    if (state.signedIn && back) {
      try { sessionStorage.removeItem(RETURN_KEY); } catch (e) {}
      var target = back.split('?')[0];
      if (!isRootPath(target)) { location.replace(back); return; }
    }

    state.ready = true;
    emit();
    resolveReady(state);
    claimPendingInvite();
  }

  // ---------- 邀请归因 ----------
  // 之前 H5 只把 ?invite= 存进 sessionStorage，从没写进 referral_bindings，
  // 结果通过分享链接来的人在服务端是「无邀请人」，发布准入会被挡在门外。
  // 这里补上：登录后把待绑定邀请码提交一次，成功即清掉本地缓存。
  async function claimPendingInvite() {
    if (!state.signedIn) return null;
    var code = '';
    try { code = sessionStorage.getItem('hd_invite') || ''; } catch (e) { return null; }
    if (!code) return null;
    try {
      var r = await rpc('track_referral', { p_code: code, p_kind: 'login', p_path: location.pathname });
      if (r && r.ok) {
        try { sessionStorage.removeItem('hd_invite'); } catch (e) {}
      }
      return r;
    } catch (e) {
      return null;
    }
  }

  // ---------- 微信扫码（只在电脑上可用） ----------
  async function signInWithWechat() {
    if (!cloud) return { error: initError || '云端未配置' };
    if (state.busy) return { error: '' };
    if (inWeChat()) {
      return { error: '手机微信里没法扫自己屏幕上的二维码，请用手机号 + 验证码登录' };
    }
    state.busy = true;
    state.error = '';
    emit();
    // 记住来处：回调只能落站点根，登录成功后 restore() 会把人送回来
    try {
      if (!isRootPath(location.pathname)) {
        sessionStorage.setItem(RETURN_KEY, location.pathname + location.search);
      } else {
        sessionStorage.removeItem(RETURN_KEY);
      }
    } catch (e) { /* 隐私模式下写不了，退化为回首页 */ }
    try {
      var res = await cloud.auth.signInWithOAuth({
        provider: 'wechat',
        redirectTo: location.origin
      });
      if (res && res.error) {
        state.busy = false;
        state.error = res.error.message || '发起登录失败';
        emit();
        return { error: state.error };
      }
      var url = res && res.data && res.data.url;
      if (!url) {
        state.busy = false;
        state.error = '没有拿到授权地址，请重试';
        emit();
        return { error: state.error };
      }
      location.assign(url);
      return { error: '' };
    } catch (e) {
      state.busy = false;
      state.error = (e && e.message) || '发起登录失败';
      emit();
      return { error: state.error };
    }
  }

  // ---------- 手机号 + 验证码（手机端主路径） ----------
  async function sendPhoneCode(raw) {
    if (!cloud) return { error: initError || '云端未配置' };
    var d = digitsOf(raw);
    if (!/^1[3-9]\d{9}$/.test(d)) return { error: '请输入 11 位手机号' };
    try {
      var res = await cloud.auth.sendOtp({ phone: '+86 ' + d });
      if (res && res.error) return { error: res.error.message || '验证码发送失败' };
      var data = (res && res.data) || {};
      if (!data.verificationId) return { error: '没有拿到验证码会话，请重试' };
      return {
        error: '',
        verificationId: data.verificationId,
        isExistingUser: !!data.isExistingUser,
        phone: d
      };
    } catch (e) {
      return { error: (e && e.message) || '验证码发送失败' };
    }
  }

  async function signInWithPhone(raw, code, ctx) {
    if (!cloud) return { error: initError || '云端未配置' };
    var d = digitsOf(raw);
    var c = String(code == null ? '' : code).replace(/\D/g, '');
    if (!/^1[3-9]\d{9}$/.test(d)) return { error: '请输入 11 位手机号' };
    if (!/^\d{4,8}$/.test(c)) return { error: '请输入收到的验证码' };
    var verificationId = (ctx && ctx.verificationId) || '';
    if (!verificationId) return { error: '验证码已过期，请重新获取' };
    state.busy = true;
    state.error = '';
    emit();
    try {
      var res = await cloud.auth.verifyOtp({
        phone: '+86 ' + d,
        verificationId: verificationId,
        token: c,
        password: devicePassword(),
        isExistingUser: !!(ctx && ctx.isExistingUser)
      });
      if (res && res.error) {
        state.busy = false;
        state.error = res.error.message || '验证码不正确或已过期';
        emit();
        return { error: state.error };
      }
      await refreshSession();
      state.busy = false;
      emit();
      return { error: '' };
    } catch (e) {
      state.busy = false;
      state.error = (e && e.message) || '登录失败，请重试';
      emit();
      return { error: state.error };
    }
  }

  // ---------- 主管理员：手机号登录后认领 / 从小程序账号继承 ----------
  async function rpc(fn, args, anon) {
    var token = anon ? '' : await getToken();
    var h = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
    if (cfg.publishableKey) h['x-wb-webapp-access-key'] = cfg.publishableKey;
    if (token) h['x-hd-token'] = token;
    var r = await fetch(DB + 'rpc/' + fn, {
      method: 'POST',
      headers: h,
      body: JSON.stringify(args || {}),
      cache: 'no-store'
    });
    var text = await r.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    if (!r.ok) {
      var msg = (json && (json.message || json.error_description || json.error)) || ('请求失败 ' + r.status);
      var err = new Error(msg);
      err.status = r.status;
      throw err;
    }
    return json;
  }

  // 白名单手机号在前端只以 189****0028 形式出现，用来判断「这次登录有没有必要尝试认领」
  function hintMatch(hint, digits) {
    var m = /^(\d{3})\*+(\d{4})$/.exec(String(hint == null ? '' : hint));
    if (!m || !digits) return false;
    return digits.slice(0, 3) === m[1] && digits.slice(-4) === m[2];
  }

  function ownerState() {
    // 带上当前 token（未登录时 getToken 返回空串，自动退化为匿名），这样 my_role 才准
    return rpc('owner_inherit_state', {}).catch(function () { return null; });
  }

  async function claimOwner(raw) {
    var d = digitsOf(raw);
    if (!/^1[3-9]\d{9}$/.test(d)) return { error: '请输入 11 位手机号' };
    try {
      var out = await rpc('claim_owner_by_verified_phone', { p_phone: d });
      return { error: '', data: out || {} };
    } catch (e) {
      return { error: (e && e.message) || '绑定失败' };
    }
  }

  async function signOut() {
    if (!cloud) return;
    try { await cloud.auth.signOut(); } catch (e) { /* 本地状态照样清 */ }
    applySession(null);
    state.error = '';
    emit();
  }

  async function getToken() {
    if (!cloud) return '';
    try {
      var r = await cloud.auth.getAccessToken();
      return (r && (r.data || r)) || '';
    } catch (e) {
      return '';
    }
  }

  // 写操作前的统一闸门：已登录直接放行；未登录返回 ok=false，由调用方提示或主动拉起登录。
  async function ensureSignedIn() {
    if (!state.ready) { try { await readyPromise; } catch (e) { /* 忽略 */ } }
    if (state.signedIn) return { ok: true, user: state.user };
    return { ok: false, error: state.error || '需要登录后才能操作' };
  }

  // 存储上传要用 SDK 自己的实例（它负责签名与令牌），页面不要另建客户端
  function getCloud() { return cloud; }

  window.HDAuth = {
    ready: readyPromise,
    getState: function () { return state; },
    onChange: function (fn) {
      listeners.push(fn);
      if (state.ready) { try { fn(state); } catch (e) {} }
      return function () {
        var i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    inWeChat: inWeChat,
    signInWithWechat: signInWithWechat,
    sendPhoneCode: sendPhoneCode,
    signInWithPhone: signInWithPhone,
    ownerState: ownerState,
    claimOwner: claimOwner,
    claimPendingInvite: claimPendingInvite,
    signOut: signOut,
    getToken: getToken,
    ensureSignedIn: ensureSignedIn,
    getCloud: getCloud,
    openLoginSheet: openLoginSheet,
    mountAuthUI: mountAuthUI
  };

  // ---------- 轻量 UI：任何页面放一个 [data-hd-auth] 容器即可 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'hd-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('on'); }, 10);
    setTimeout(function () {
      el.classList.remove('on');
      setTimeout(function () { el.remove(); }, 300);
    }, 2600);
  }

  var sheetCss = false;
  function injectSheetCss() {
    if (sheetCss) return;
    sheetCss = true;
    var st = document.createElement('style');
    st.textContent = [
      '.hd-mask{position:fixed;inset:0;background:rgba(16,24,40,.45);z-index:9000;display:flex;align-items:flex-end;justify-content:center}',
      '.hd-sheet{width:100%;max-width:460px;background:var(--card,#fff);border-radius:18px 18px 0 0;padding:18px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -8px 30px rgba(16,24,40,.18)}',
      '.hd-sheet h3{margin:0 0 4px;font-size:17px}',
      '.hd-sheet .hd-sub{margin:0 0 14px;font-size:12px;color:var(--muted,#8a93a6);line-height:1.6}',
      '.hd-row{display:flex;gap:8px;margin-bottom:10px}',
      '.hd-row input{flex:1;min-width:0;height:44px;border:1px solid var(--line,#e3e7ee);border-radius:12px;padding:0 12px;font-size:15px;background:var(--bg,#f7f8fb);color:var(--text,#1f2329)}',
      '.hd-row .hd-pre{display:flex;align-items:center;padding:0 10px;height:44px;border:1px solid var(--line,#e3e7ee);border-radius:12px;font-size:14px;color:var(--muted,#8a93a6);background:var(--bg,#f7f8fb)}',
      '.hd-row button{height:44px;padding:0 14px;border-radius:12px;border:1px solid var(--line,#e3e7ee);background:var(--card,#fff);font-size:14px;white-space:nowrap;color:var(--text,#1f2329)}',
      '.hd-row button:disabled{opacity:.55}',
      '.hd-go{width:100%;height:46px;border:0;border-radius:12px;background:var(--blue,#2f6bff);color:#fff;font-size:16px;font-weight:600;margin-top:2px}',
      '.hd-go:disabled{opacity:.6}',
      '.hd-alt{margin-top:12px;font-size:13px;color:var(--muted,#8a93a6);text-align:center}',
      '.hd-alt button{border:0;background:none;color:var(--blue,#2f6bff);font-size:13px;text-decoration:underline}',
      '.hd-err{min-height:18px;margin:10px 0 0;font-size:12.5px;color:#d93f3f;text-align:center}',
      '.hd-x{position:absolute;right:14px;top:12px;border:0;background:none;font-size:22px;line-height:1;color:var(--muted,#8a93a6)}',
      '.hd-sheet{position:relative}'
    ].join('');
    document.head.appendChild(st);
  }

  // 统一的登录面板：手机号验证码是主路径；电脑上额外给微信扫码。
  function openLoginSheet(opts) {
    injectSheetCss();
    var o = opts || {};
    var ctx = { verificationId: '', isExistingUser: false, phone: '' };
    var mask = document.createElement('div');
    mask.className = 'hd-mask';

    var wxLine = inWeChat()
      ? '<div class="hd-alt">手机微信里请用上面的手机号登录；扫码要在电脑上打开。</div>'
      : '<div class="hd-alt">或 <button type="button" id="hdWx">微信扫码登录</button></div>';

    mask.innerHTML =
      '<div class="hd-sheet" role="dialog" aria-modal="true">' +
        '<button class="hd-x" type="button" aria-label="关闭">×</button>' +
        '<h3>' + esc(o.title || '登录') + '</h3>' +
        '<p class="hd-sub">' + esc(o.subtitle || '手机号 + 验证码，一次登录长期有效，不用扫码。') + '</p>' +
        '<div class="hd-row"><span class="hd-pre">+86</span>' +
          '<input id="hdPhone" type="tel" inputmode="numeric" maxlength="11" placeholder="11 位手机号" autocomplete="tel" /></div>' +
        '<div class="hd-row"><input id="hdCode" type="tel" inputmode="numeric" maxlength="8" placeholder="短信验证码" autocomplete="one-time-code" />' +
          '<button id="hdSend" type="button">获取验证码</button></div>' +
        '<button class="hd-go" id="hdGo" type="button">登录</button>' +
        wxLine +
        '<p class="hd-err" id="hdErr"></p>' +
      '</div>';

    document.body.appendChild(mask);

    var $ = function (id) { return mask.querySelector('#' + id); };
    var phoneEl = $('hdPhone');
    var codeEl = $('hdCode');
    var sendEl = $('hdSend');
    var goEl = $('hdGo');
    var errEl = $('hdErr');

    try { phoneEl.value = localStorage.getItem('hd_phone') || ''; } catch (e) {}

    function close() { mask.remove(); }
    function fail(msg) { errEl.textContent = msg || ''; }

    mask.querySelector('.hd-x').onclick = close;
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

    var left = 0;
    var timer = null;
    function cooling(sec) {
      left = sec;
      sendEl.disabled = true;
      sendEl.textContent = left + 's';
      clearInterval(timer);
      timer = setInterval(function () {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer);
          sendEl.disabled = false;
          sendEl.textContent = '重新获取';
        } else {
          sendEl.textContent = left + 's';
        }
      }, 1000);
    }

    sendEl.onclick = async function () {
      fail('');
      var d = digitsOf(phoneEl.value);
      if (!/^1[3-9]\d{9}$/.test(d)) { fail('请输入 11 位手机号'); return; }
      sendEl.disabled = true;
      sendEl.textContent = '发送中…';
      var r = await sendPhoneCode(d);
      if (r.error) {
        sendEl.disabled = false;
        sendEl.textContent = '获取验证码';
        fail(r.error);
        return;
      }
      ctx.verificationId = r.verificationId;
      ctx.isExistingUser = r.isExistingUser;
      ctx.phone = r.phone;
      try { localStorage.setItem('hd_phone', r.phone); } catch (e) {}
      codeEl.focus();
      cooling(60);
      fail('验证码已发送，请查收短信');
      errEl.style.color = 'var(--muted,#8a93a6)';
    };

    goEl.onclick = async function () {
      fail('');
      errEl.style.color = '#d93f3f';
      if (!ctx.verificationId) {
        // 直接点登录：先发码，省一步
        sendEl.click();
        return;
      }
      goEl.disabled = true;
      goEl.textContent = '登录中…';
      var r = await signInWithPhone(phoneEl.value, codeEl.value, ctx);
      goEl.disabled = false;
      goEl.textContent = '登录';
      if (r.error) { fail(r.error); return; }
      close();
      toast('已登录');

      // 白名单手机号登录：顺手把主管理员身份绑到当前账号，用户不用再点一次。
      // 服务端仍会独立核验手机号归属，前端这一步只是省事，不作安全边界。
      var nd = digitsOf(phoneEl.value);
      try {
        var st = await ownerState();
        if (st && (st.can_inherit || st.can_bind) && hintMatch(st.allow_phone_hint, nd)) {
          var cr = await claimOwner(nd);
          if (cr && !cr.error) {
            toast('已同时绑定为主管理员');
            emit(); // 让页面重新拉一次 profile，角色立刻变成 owner
          }
        }
      } catch (e) { /* 认领失败不影响登录本身 */ }

      claimPendingInvite();

      if (typeof o.onDone === 'function') {
        try { o.onDone(state); } catch (e) {}
      }
    };

    var wxBtn = mask.querySelector('#hdWx');
    if (wxBtn) {
      wxBtn.onclick = async function () {
        var r = await signInWithWechat();
        if (r && r.error) fail(r.error);
      };
    }

    setTimeout(function () {
      if (!phoneEl.value) phoneEl.focus();
      else codeEl.focus();
    }, 120);

    return { close: close };
  }

  function mountAuthUI(el) {
    if (!el) return;

    function draw(s) {
      if (s.signedIn) {
        var name = (s.user && (s.user.name || s.user.phone || s.user.email)) || '已登录';
        el.innerHTML = '<button class="hd-user" type="button">' + esc(name) + '</button>';
        el.querySelector('.hd-user').onclick = function () {
          if (window.confirm('退出当前账号？')) signOut();
        };
        return;
      }
      var disabled = !s.cloudReady;
      el.innerHTML = '<button class="hd-login" type="button"' + (disabled ? ' disabled' : '') + '>' +
        '<span class="hd-wx">手机号</span>登录</button>';
      if (!s.cloudReady) el.title = initError || '云端不可用';
      el.querySelector('.hd-login').onclick = function () { openLoginSheet(); };
    }

    listeners.push(draw);
    draw(state);

    if (state.ready && state.error) toast(state.error);
    else if (state.ready && !state.cloudReady && initError) toast(initError);
  }

  restore();
})();
