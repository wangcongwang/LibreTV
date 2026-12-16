#!/usr/bin/env bash
# 打一个 TV 专用网页包：TV 模式构建 → 生成 dist-tv/yxj-tv-web-<version>.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
echo "▶ 构建 TV 专用包 (v$VERSION)…"
NEXT_PUBLIC_TV_BUILD=1 NEXT_DIST_DIR=.next-tv npx next build

OUT_DIR="dist-tv"
OUT="$OUT_DIR/yxj-tv-web-$VERSION.tar.gz"
mkdir -p "$OUT_DIR"
rm -f "$OUT"

echo "▶ 打包 ${OUT} …"
tar --exclude='.next-tv/cache' -czf "$OUT" \
  .next-tv \
  public \
  package.json \
  package-lock.json \
  next.config.ts \
  tsconfig.json \
  scripts/start-tv.sh \
  README-TV.md

SIZE=$(du -h "$OUT" | awk '{print $1}')
echo "✓ 完成：${OUT}（${SIZE}）"
