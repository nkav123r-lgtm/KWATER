#!/usr/bin/env bash
# 체크포인트 커밋 + 동기화 푸시 (macOS/Linux) — Windows는 scripts/checkpoint.ps1
# 사용: bash scripts/checkpoint.sh C "메시지" [--done] [--no-push]
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
TEAM="${1:?팀(A|B|C|ALL)을 입력하세요}"; MSG="${2:?커밋 메시지를 입력하세요}"; shift 2
PREFIX="[WIP]"; PUSH=1
for a in "$@"; do [ "$a" = "--done" ] && PREFIX="[DONE]"; [ "$a" = "--no-push" ] && PUSH=0; done
REMOTE="${REMOTE:-origin}"; BRANCH="${BRANCH:-main}"
FULL="$PREFIX[$TEAM] $MSG"

git add -A
if git diff --cached --quiet; then echo "커밋할 변경이 없습니다."; else git commit -m "$FULL"; echo "커밋: $FULL"; fi
[ "$PUSH" = "0" ] && { echo "NoPush: 로컬 커밋만 완료"; exit 0; }

for i in 1 2 3 4 5; do
  git pull --rebase --autostash "$REMOTE" "$BRANCH"
  if git push "$REMOTE" "$BRANCH"; then echo "푸시 완료 (시도 $i회)"; exit 0; fi
  echo "푸시 실패 → rebase 후 재시도 ($i/5)"; sleep 2
done
echo "푸시 실패: GitHub 인증(gh auth login / PAT) 확인"; exit 1
