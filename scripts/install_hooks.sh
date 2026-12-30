#!/usr/bin/env bash
# macOS/Linux용: 로컬 훅 활성화 + 팀 지정 + 전역 훅 디스패처/기본설정 설치
# 사용: bash scripts/install_hooks.sh C
set -e
team="${1:-}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

git config core.hooksPath .githooks
[ -n "$team" ] && git config kwater.team "$team"
chmod +x .githooks/pre-commit .githooks/commit-msg .githooks/pre-push

dir="$HOME/.git-hooks"
mkdir -p "$dir"
for h in pre-commit commit-msg pre-push; do
  cat > "$dir/$h" <<'EOF'
#!/bin/sh
# KWATER 전역 훅 디스패처 (git config --global core.hooksPath)
# 저장소 루트에 .githooks/<hook> 파일이 있으면 실행합니다.
hook=$(basename "$0")
repo=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
target="$repo/.githooks/$hook"
if [ -f "$target" ]; then
  exec sh "$target" "$@"
fi
exit 0
EOF
  chmod +x "$dir/$h"
done
chmod +x .githooks/pre-commit .githooks/commit-msg .githooks/pre-push

git config --global core.hooksPath "$dir"
git config --global pull.rebase true
git config --global rebase.autoStash true
git config --global fetch.prune true
git config --global core.quotepath false
git config --global init.defaultBranch main
git config --global push.default simple

echo "완료: core.hooksPath=$dir / 팀=$(git config kwater.team || true)"
echo "전역 user.name/email 이 비어 있으면 각자 설정하세요: git config --global user.name/email"
