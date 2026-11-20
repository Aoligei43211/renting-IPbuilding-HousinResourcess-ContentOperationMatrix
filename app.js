const { cloud } = require('./utils/cloud.js');

App({
    globalData: {
        appName: '租房爆款文案工作台',
    },

    // 会话缓存：登录或退出后重置（供后续云端用户数据能力使用）
    ensureSession() {
        if (!this.sessionPromise) {
            this.sessionPromise = cloud.auth.getSession();
        }
        return this.sessionPromise;
    },

    resetSession() {
        this.sessionPromise = null;
    },
});
