# 河栋文案台 · H5 轻量版

小程序提审被主体资质卡住时的替代入口：同一套文案内核，跑在浏览器里，一个链接就能用，**不需要备案、不需要审核、不需要装任何东西**。

## 两种使用方式（页面顶部切换）

| 模式 | 怎么跑 | 成本 | 断网 |
|---|---|---|---|
| **零算力模式**（默认） | 手机浏览器本地执行 `data/*.js` 模板拼装 + 合规扫描 | **0 token、0 积分** | 可用 |
| **云端增强** | 调 OpenAI 兼容接口改写，走本站同源代理，key 只在服务端 | 按模型计费 | 不可用 |

云端出稿后仍会用本地合规规则再扫一遍，命中硬红线会在卡片右上角标红提示。

## 本地跑起来

```bash
npm run build:h5      # 把 data/*.js + utils/local-copy.js 打成 h5/public/copy-core.js
npm run start:h5      # http://localhost:8080
```

`?demo=1` 会自动跑一次示例，用来确认内核正常。

## 云端增强怎么配

复制 `h5/.env.example` 为 `h5/.env`，填三项后重启：

```
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
LLM_API_KEY=sk-xxxx
```

不填也能用——`/api/llm` 会返回 501，页面提示「先用零算力模式」，不影响出稿。

也可以只在浏览器里临时配：点「云端增强」弹出的设置面板里填接口地址 + Key，存在本机 `localStorage`，不经过服务端（适合没有后端、只做静态托管的情况；此时 key 在浏览器里，注意别在公用设备上存）。

## 目录

```
h5/
  public/
    index.html     页面（单文件：结构 + 样式 + 交互）
    prompt.js      云端提示词与返回解析（前后端共用，唯一源头）
    copy-core.js   构建产物，勿手改；改 data/ 或 utils/local-copy.js 后重跑 npm run build:h5
  server.js        零依赖 Node 服务：静态托管 + /api/llm 同源代理 + /api/health
  .env.example     云端增强的环境变量样例
```

## 和小程序的关系

- **共用内核**：`copy-core.js` 是把小程序里 `data/copy-templates.js`、`data/rental.js`、`data/property.js`、`data/ip-framework*.js`、`utils/compliance.js`、`utils/local-copy.js` 原样打包出来的产物，不是复制粘贴。改模板只改一处，两边同时生效。
- **互不打包**：`h5/` 已写进 `project.config.json` 的 `packOptions.ignore`，不会进小程序上传包（doctor 有断言守着）。
- **能力差异**：H5 拿不到小程序码、微信分享卡片、附近的小程序；链接在群里可能被折叠。日常自己用、手动发给客户看房足够。

## 发布

`h5/` 是标准静态站 + 一个可选 Node 服务，直接发布即可。发布时把 `PORT` 交给平台注入（`server.js` 读 `process.env.PORT`），有云端需求再加 `LLM_*` 环境变量。
