#!/bin/bash
# LibreTV 自动同步：检测源码改动 → git commit/push → 自动部署到服务器
# 由 launchd 每 10 秒调用一次；仅在有变化且稳定后执行，避免重复提交。
# 日志：.workbuddy/auto-sync.log

set -uo pipefail

export PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
# launchd 拉起的进程 HOME 环境可能不完整，显式指定，确保 ssh 能找到 ~/.ssh/id_ed25519
export HOME="/Users/wang"

PROJECT="/Users/wang/Documents/trae_projects/LibreTV"
LOCK_DIR="$PROJECT/.workbuddy/.autosync.lock"
LOG="$PROJECT/.workbuddy/auto-sync.log"
DEPLOYED_HEAD_FILE="$PROJECT/.workbuddy/.autosync-deployed-head"
cd "$PROJECT" || exit 1

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

# 原子并发锁：部署期间后续轮询直接退出；带 stale 检测（进程死了自动清锁）
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  HOLDER=$(cat "$LOCK_DIR/pid" 2>/dev/null || echo '')
  if [ -n "$HOLDER" ] && ! kill -0 "$HOLDER" 2>/dev/null; then
    rm -rf "$LOCK_DIR"
    mkdir "$LOCK_DIR" 2>/dev/null || exit 0
  else
    exit 0
  fi
fi
echo $$ > "$LOCK_DIR/pid"
trap 'rm -rf "$LOCK_DIR" 2>/dev/null' EXIT

# 只跟踪源码与配置，排除打包产物 / memory / .env 等
SRC_PATHS=(
  src public
  package.json package-lock.json
  next.config.ts tailwind.config.ts tsconfig.json
  postcss.config.mjs eslint.config.mjs vitest.config.ts next-env.d.ts
  Dockerfile docker-compose.yml README.md LICENSE deploy.sh
  android-packages/build_apk.py android-packages/MainActivity.java.tpl
  mac-packages/build/main.swift mac-packages/Info.plist mac-packages/LibreTVApp.swift
)

changes() { git status --porcelain -- "${SRC_PATHS[@]}" 2>/dev/null; }
ahead_count() { git rev-list --count '@{u}..HEAD' 2>/dev/null || echo 0; }

CHANGES="$(changes)"
AHEAD="$(ahead_count)"
HEAD_NOW="$(git rev-parse HEAD 2>/dev/null)"
DEPLOYED_HEAD="$(cat "$DEPLOYED_HEAD_FILE" 2>/dev/null || echo '')"

# 无源码改动、无未推送提交、 HEAD 已部署 → 空闲
if [ -z "$CHANGES" ] && [ "$AHEAD" = "0" ] && [ "$HEAD_NOW" = "$DEPLOYED_HEAD" ]; then
  exit 0
fi

# 防抖：等文件写入完成（连续两轮检测一致才动手）
if [ -n "$CHANGES" ]; then
  log "检测到源码改动，等待 8 秒防抖..."
  sleep 8
  CHANGES2="$(changes)"
  if [ "$CHANGES" != "$CHANGES2" ]; then
    log "文件仍在变化，本轮跳过"
    exit 0
  fi
fi

# 1) commit：仅暂存白名单内的源码
if [ -n "$CHANGES" ]; then
  git add -- "${SRC_PATHS[@]}" 2>>"$LOG"
  if git diff --cached --quiet; then
    log "暂存区无实际变更，跳过 commit"
  else
    MSG="auto: $(date '+%Y-%m-%d %H:%M:%S') 源码改动自动提交"
    if git commit -m "$MSG" >>"$LOG" 2>&1; then
      log "✓ commit: $MSG"
    else
      log "✗ commit 失败"
      exit 1
    fi
  fi
fi

# 2) push：即使已 commit 但未 push（上次失败）也重试
if [ "$(ahead_count)" != "0" ]; then
  if git push origin main >>"$LOG" 2>&1; then
    log "✓ push origin main 成功"
  else
    log "✗ push 失败，下轮重试"
    exit 1
  fi
fi

# 3) deploy：HEAD 变化则部署（服务器无 Docker，走 node 模式）
HEAD_NOW="$(git rev-parse HEAD 2>/dev/null)"
if [ "$HEAD_NOW" != "$DEPLOYED_HEAD" ]; then
  log "▶ 开始部署 HEAD=${HEAD_NOW:0:8} 到服务器..."
  if DEPLOY_MODE=node ./deploy.sh >>"$LOG" 2>&1; then
    echo "$HEAD_NOW" > "$DEPLOYED_HEAD_FILE"
    log "✓ 部署成功，HEAD=${HEAD_NOW:0:8}"
  else
    log "✗ 部署失败，下轮用同一 HEAD 重试"
    exit 1
  fi
fi
