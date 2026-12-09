#!/bin/bash
# LibreTV 自动同步服务 — 双击启动（macOS 终端运行）
# 功能：检测源码改动 → 自动 git commit/push → 自动部署到 59.80.20.98:8081

PLIST="$HOME/Library/LaunchAgents/com.libretv.autosync2.plist"
LABEL="com.libretv.autosync2"

echo "=================================================="
echo " LibreTV 自动同步服务"
echo " 源码改动 → git push → 自动部署"
echo "=================================================="

# 重新加载（保证使用最新 plist 配置）
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
sleep 1
launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST" 2>/dev/null
sleep 1

if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then
  echo "✓ 服务已注册，launchd 每 10 秒检测一次改动，开机自动运行"
  echo ""
  echo "  实时日志: tail -f '/Users/wang/Documents/trae_projects/LibreTV/.workbuddy/auto-sync.log'"
  echo "  停止服务: launchctl bootout gui/$(id -u)/$LABEL"
else
  echo "✗ 启动失败，请手动执行："
  echo "  launchctl bootstrap gui/$(id -u) $PLIST"
fi
echo ""
read -r -p "按回车关闭窗口..."
