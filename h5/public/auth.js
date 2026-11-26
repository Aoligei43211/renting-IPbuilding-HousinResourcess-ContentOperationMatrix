/* 河栋 H5 · 登录（微信网页授权 / 平台 Relay）
 *
 * 关键约束（来自云服务认证文档，别改）：
 *   1. redirectTo 只能是 location.origin（站点根）。子路径会 404，code 直接丢失。
 *   2. 回调必须在任何鉴权守卫之前处理，code 是一次性的。
 *   3. 处理成功后必须清掉 ?code=&state=&provider=，否则刷新会重放已用过的 code。
 *   4. 只能用 handleWechatWebCallback，不能调 handleOAuthCallback（那是已下线的 Google 流程）。
 *
 * 外层只做状态管理，真正的登录动作全交给 SDK；不手写 /.cloud/** 的请求。
 */
(function () {
  'use strict';

  var cfg = window.HD_CONFIG || {};
  var CLOUD_KEYS = ['code', 'state', 'provider'];
  var RETURN_KEY = 'hd_return';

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

  // ---------- SDK 初始化 ----------
  var cloud = null;
  var initError = '';
  (function init() {
    var factory = window.WorkBuddyCloud && window.WorkBuddyCloud.createWorkBuddyCloud;
    if (!factory) { initError = '云端 SDK 未加载'; return; }
    if (!cfg.endpoint || !cfg.publishableKey) { initError = '云端未配置'; return; }
    if (!cfg.oauthRelayBaseUrl) { initError = '缺少登录中继地址'; return; }
    try {
      cloud = factory({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey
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
  }

  // 微信网页授权：微信内是「快速授权」一键确认，电脑上是扫码。由微信按客户端条件决定。
  async function signInWithWechat() {
    if (!cloud) return { error: initError || '云端未配置' };
    if (state.busy) return { error: '' };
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
    signInWithWechat: signInWithWechat,
    signOut: signOut,
    getToken: getToken,
    ensureSignedIn: ensureSignedIn,
    getCloud: getCloud,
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
      var label = s.busy ? '登录中…' : '登录';
      var disabled = s.busy || !s.cloudReady;
      el.innerHTML = '<button class="hd-login" type="button"' + (disabled ? ' disabled' : '') + '>' +
        '<span class="hd-wx">微信</span>' + label + '</button>';
      if (!s.cloudReady) el.title = initError || '云端不可用';
      el.querySelector('.hd-login').onclick = async function () {
        var r = await signInWithWechat();
        if (r && r.error) toast(r.error);
      };
    }

    listeners.push(draw);
    draw(state);

    if (state.ready && state.error) toast(state.error);
    else if (state.ready && !state.cloudReady && initError) toast(initError);
  }

  restore();
})();
