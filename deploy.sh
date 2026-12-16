#!/usr/bin/env bash
# LibreTV 一键部署：rsync 同步代码到云服务器 → 远程构建 → 重启服务 → 健康检查
#
# 用法：
#   ./deploy.sh                 # 同步 + 构建重启 + 健康检查
#   ./deploy.sh --dry-run       # 只预演同步内容，不改动服务器
#   SERVER=root@1.2.3.4 ./deploy.sh   # 临时覆盖服务器地址
#
# 首次使用：把下面的 SERVER / DEPLOY_DIR 改成你的真实值，
# 或者在项目根目录建 .deploy.env（已被 rsync 排除，不会同步到服务器）：
#   SERVER=root@123.45.67.89
#   DEPLOY_DIR=/opt/libretv

set -euo pipefail

# ───────── 配置（环境变量或 .deploy.env 可覆盖）─────────
[ -f .deploy.env ] && . ./.deploy.env

SERVER="${SERVER:-root@59.80.20.98}"   # 必填：user@host，例如 root@123.45.67.89
SSH_PORT="${SSH_PORT:-22}"                # SSH 端口
DEPLOY_DIR="${DEPLOY_DIR:-/opt/libretv}"  # 服务器上的项目目录（不存在会自动创建）
DEPLOY_MODE="${DEPLOY_MODE:-node}"        # node（当前服务器：Ubuntu + Node22 + pm2，无 Docker）| docker
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8081}"  # 走 Nginx 反代（对外 http://59.80.20.98:8081）；直连 8080 被云安全组拦截
SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
SSH_OPTS="${SSH_OPTS:--i $SSH_KEY -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new}"

DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

# ───────── 前置检查 ─────────
command -v rsync >/dev/null || { echo "✗ 本机缺少 rsync"; exit 1; }
command -v ssh   >/dev/null || { echo "✗ 本机缺少 ssh"; exit 1; }

if [ "$SERVER" = "root@your-server-ip" ]; then
  echo "✗ 请先设置服务器地址：编辑本脚本的 SERVER，或执行 SERVER=user@host ./deploy.sh"
  exit 1
fi

echo "▶ 目标: $SERVER:$DEPLOY_DIR  (模式: $DEPLOY_MODE)"
ssh -p "$SSH_PORT" $SSH_OPTS "$SERVER" "mkdir -p '$DEPLOY_DIR'" \
  || { echo "✗ SSH 连接失败。检查 IP / 端口 / 免密登录（ssh-copy-id $SERVER）"; exit 1; }

# ───────── 同步代码 ─────────
# 排除项：依赖与构建缓存、git 数据、打包产物、服务器本地配置（.env 含密码，绝不能覆盖）
RSYNC_OPTS=(
  -az --delete --human-readable
  --exclude 'node_modules/'
  --exclude 'node_modules.*/'
  --exclude 'public/downloads/'
  --exclude '.next/'
  --exclude '.git/'
  --exclude '.env'
  --exclude '.deploy.env'
  --exclude 'tsconfig.tsbuildinfo'
  --exclude 'android-native/'
  --exclude 'android-packages/build/'
  --exclude 'android-packages/*.apk'
  --exclude 'mac-packages/build/dmg/'
  --exclude 'mac-packages/*.app/'
  --exclude 'mac-packages/*.dmg'
  --exclude 'mac-packages/*.zip'
)
[ $DRY_RUN -eq 1 ] && RSYNC_OPTS+=(--dry-run --itemize-changes)

echo "▶ 同步代码$([ $DRY_RUN -eq 1 ] && echo '（预演，未实际写入）')..."
rsync "${RSYNC_OPTS[@]}" -e "ssh -p $SSH_PORT $SSH_OPTS" ./ "$SERVER:$DEPLOY_DIR/"

if [ $DRY_RUN -eq 1 ]; then
  echo "✓ 预演完成。去掉 --dry-run 即可正式部署。"
  exit 0
fi

# ───────── 远程构建 + 重启 ─────────
echo "▶ 远程构建与重启..."
ssh -p "$SSH_PORT" $SSH_OPTS "$SERVER" "bash -s" <<EOF
set -euo pipefail
cd '$DEPLOY_DIR'

if [ ! -f .env ]; then
  echo "✗ 服务器缺少 .env（至少需要 PASSWORD=你的访问密码），已中止"
  exit 1
fi

if [ '$DEPLOY_MODE' = 'docker' ]; then
  command -v docker >/dev/null || { echo "✗ 服务器未安装 Docker，可改用 DEPLOY_MODE=node"; exit 1; }
  docker compose up -d --build
  docker compose ps
  echo "── 最近日志 ──"
  docker compose logs --tail=20
else
  command -v npm >/dev/null || { echo "✗ 服务器未安装 Node.js/npm"; exit 1; }
  npm ci --no-audit --no-fund
  npm run build
  if command -v pm2 >/dev/null 2>&1; then
    pm2 restart libretv 2>/dev/null || pm2 start npm --name libretv -- start
    pm2 save
  else
    pkill -f "next start" || true
    nohup npm run start > libretv.log 2>&1 &
  fi
fi

echo "▶ 健康检查 $HEALTH_URL ..."
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS -o /dev/null --max-time 5 '$HEALTH_URL'; then
    echo "✓ 服务已就绪"
    exit 0
  fi
  sleep 3
done
echo "✗ 健康检查未通过，服务可能仍在启动或启动失败"
exit 1
EOF

echo "✓ 部署完成：$SERVER:$DEPLOY_DIR"
echo "  访问地址：http://59.80.20.98:8081"
