#!/usr/bin/env bash
# 작업 시작 전 최신 main 받기 (macOS/Linux) — Windows는 scripts/sync.ps1
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
REMOTE="${1:-origin}"; BRANCH="${2:-main}"
git fetch "$REMOTE" --prune
git pull --rebase --autostash "$REMOTE" "$BRANCH"
git log --oneline -5
