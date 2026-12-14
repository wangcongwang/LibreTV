#!/usr/bin/env bash
# 统一升级安卓与网页版本号，保证两端显示一致。
# 用法：./scripts/bump-version.sh 166
#   versionCode = 166
#   versionName / 网页 package.json = 2.25.166
set -euo pipefail
CODE="${1:-}"
if [ -z "$CODE" ]; then
  echo "用法：$0 <versionCode>，例如 $0 166"
  exit 1
fi
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NAME="2.25.${CODE}"

# 安卓：versionCode / versionName
GRADLE="$ROOT/android-native/app/build.gradle.kts"
python3 - "$GRADLE" "$CODE" "$NAME" <<'PY'
import re, sys
path, code, name = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(path).read()
s = re.sub(r'versionCode\s*=\s*\d+', f'versionCode = {code}', s, count=1)
s = re.sub(r'versionName\s*=\s*"[^"]*"', f'versionName = "{name}"', s, count=1)
open(path, 'w').write(s)
print(f'安卓：versionCode={code} versionName={name}')
PY

# 网页：package.json + lock
cd "$ROOT"
npm version "$NAME" --no-git-tag-version --allow-same-version >/dev/null
echo "网页：package.json version=$NAME"
