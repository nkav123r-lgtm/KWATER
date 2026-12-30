# 전역 훅 디스패처 + 팀 공통 git 기본설정 (이 PC의 모든 git 저장소에 적용)
# - 저장소 루트에 .githooks/<hook> 이 있으면 그 훅을 실행합니다 (KWATER 클론이면 자동 보호).
# 사용: powershell -ExecutionPolicy Bypass -File scripts/install_global_hooks.ps1
$ErrorActionPreference = "Stop"

$dir = Join-Path $HOME ".git-hooks"
New-Item -ItemType Directory -Path $dir -Force | Out-Null

$dispatcher = @'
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
'@
$dispatcher = $dispatcher -replace "`r`n", "`n"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
foreach ($h in @("pre-commit", "commit-msg", "pre-push")) {
  $p = Join-Path $dir $h
  [System.IO.File]::WriteAllText($p, $dispatcher, $utf8NoBom)
}

$hooksPath = $dir.Replace("\", "/")
git config --global core.hooksPath $hooksPath
git config --global pull.rebase true
git config --global rebase.autoStash true
git config --global fetch.prune true
git config --global core.quotepath false
git config --global init.defaultBranch main
git config --global push.default simple
git config --global core.autocrlf true

Write-Host "전역 훅 디스패처: $hooksPath"
Write-Host "전역 기본값 설정됨: pull.rebase, rebase.autoStash, fetch.prune, core.quotepath, init.defaultBranch, push.default, core.autocrlf"

$gname = git config --global --get user.name
$gemail = git config --global --get user.email
if (-not $gname -or -not $gemail) {
  Write-Host "[안내] 전역 user.name/user.email 이 비어 있습니다. 각자 이름으로 설정하세요:"
  Write-Host '  git config --global user.name "이름"'
  Write-Host '  git config --global user.email "you@example.com"'
}
