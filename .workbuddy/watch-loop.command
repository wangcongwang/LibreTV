#!/bin/bash
# LibreTV 自动同步轮询（窗口保持打开即持续工作，每 10 秒检测）
LOG="$HOME/Library/Application Support/libretv/watch-loop.pid"
echo $$ > "$LOG"
echo "LibreTV 自动同步轮询已启动 (PID $$)，窗口保持打开即可"
echo "实时日志: tail -f '/Users/wang/Documents/trae_projects/LibreTV/.workbuddy/auto-sync.log'"
while true; do
  /bin/bash "$HOME/Library/Application Support/libretv/auto-sync.sh" >/dev/null 2>&1
  sleep 10
done
