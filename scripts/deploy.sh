#!/usr/bin/env bash
# MSP Pulse 배포 스크립트 — test_log.md의 수작업 절차를 스크립트화한 것.
#
# 배경: Node 테스트는 `.ts` 확장자 import + NodeNext + noEmit을 요구하고,
# Forge 번들러는 noEmit에서 "TypeScript emitted no output"으로 실패한다.
# 그래서 배포 시에만 import를 확장자 없음 + tsconfig를 bundler/ESNext/
# noEmit 없음으로 바꿔 배포하고, 배포 후 로컬 소스를 원상태로 복원한다.
#
# 사용법 (Park 또는 Forge API 토큰 보유자만):
#   cd ~/workspace/goals/kaggle-ai-5-1/code/codegeist-msp-jira
#   bash scripts/deploy.sh [--environment development]
# 전제: FORGE_EMAIL / FORGE_API_TOKEN 환경변수 또는 `forge login` 완료.
#   Forge API 토큰은 2026-12-17 만료 예정 — 만료 전 재배포·재발급 필요.
#   토큰 값은 이 스크립트·보고서 어디에도 적지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV="${1:-development}"
BACKUP_DIR="$(mktemp -d /tmp/msp-pulse-deploy-backup.XXXXXX)"
echo "백업 위치: $BACKUP_DIR"

# 1. 로컬 소스 백업 (src + tsconfig.json)
cp -r src "$BACKUP_DIR/src"
cp tsconfig.json "$BACKUP_DIR/tsconfig.json"

cleanup() {
  local code=$?
  if [ -d "$BACKUP_DIR/src" ]; then
    echo "로컬 소스 복원 중..."
    rm -rf src
    cp -r "$BACKUP_DIR/src" src
    cp "$BACKUP_DIR/tsconfig.json" tsconfig.json
    rm -rf "$BACKUP_DIR"
  fi
  exit $code
}
trap cleanup EXIT

# 2. 배포용으로 전환: .ts 확장자 import 제거 + tsconfig bundler 모드
echo "배포용 소스로 전환 중..."
find src -name '*.ts' -o -name '*.tsx' | xargs sed -i -E "s/from '(\.[^']+)\.ts'/from '\1'/g; s/from \"(\.[^\"]+)\.ts\"/from \"\1\"/g"
cat > tsconfig.json <<'JSON'
{
  "compilerOptions": {
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "skipLibCheck": true,
    "strict": true,
    "target": "ES2022"
  },
  "include": ["src"]
}
JSON

# 3. 린트 + 배포 (XDG_CONFIG_HOME 분리로 샌드박스 EPERM 회피)
export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$PWD/.forge-home/.config}"
export HOME="${FORGE_HOME_OVERRIDE:-$HOME}"
npx forge lint
npx forge deploy --environment "$ENV"

echo "배포 완료. 설치는 이미 된 사이트면 다시 할 필요가 없다."
echo "로컬 소스는 trap에서 원상태로 복원된다. 복원 후 검증: npm test && npm run typecheck"
