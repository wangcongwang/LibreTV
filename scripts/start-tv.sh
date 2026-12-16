#!/usr/bin/env bash
# 影小集网页版 · TV 专用包启动脚本
# 用法（在解压后的目录里）：bash scripts/start-tv.sh
# 环境变量：PORT 指定端口（默认 8090），HOST 指定监听地址（默认 0.0.0.0）
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d node_modules ]; then
  echo "▶ 首次启动，安装运行依赖（npm ci --omit=dev）…"
  npm ci --omit=dev
fi

PORT="${PORT:-8090}"
HOST="${HOST:-0.0.0.0}"
echo "▶ 影小集 TV 版启动：http://$HOST:$PORT"
exec env NEXT_DIST_DIR=.next-tv npx next start -H "$HOST" -p "$PORT"
