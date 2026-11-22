#!/usr/bin/env bash
# 统一 CI 入口（Gitee Go / GitHub Actions / 本地 pre-push 都可直接调用）
#   bash scripts/ci.sh
#
# 设计取舍：
#   - 不执行 npm install：三套服务零第三方依赖，自测不需要 node_modules，
#     避免私有 SDK 在公共 CI 上拉不到导致"测试没跑就红"。
#   - 顺序：自测（快，先失败先停）→ SQL 台账 → 文档一致性 → 配置预检。
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=== Node ==="
node --version
npm --version

echo "=== 自测 ==="
node server/douyin/selftest.js
node server/social/selftest.js
node server/video/selftest.js
node server/ops/selftest.js

echo "=== SQL 台账 ==="
node scripts/sql-manifest.cjs

echo "=== 路由静态校验 ==="
node scripts/check-routes.cjs

echo "=== 文档一致性 ==="
node scripts/check-docs.cjs

echo "=== 配置预检（CI 模式：环境类告警不拦截）==="
node scripts/doctor.cjs --ci

echo "=== CI 全绿 ==="
