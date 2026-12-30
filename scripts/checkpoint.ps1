# 체크포인트 커밋 + 동기화 푸시 (3팀 동시 작업용)
# 사용: powershell -ExecutionPolicy Bypass -File scripts/checkpoint.ps1 -Team C -Message "3D 탭 index.html 연결"
#   -Done   : 완료 커밋([DONE])  /  -NoPush : 로컬 커밋만
param(
  [Parameter(Mandatory = $true)][ValidateSet("A", "B", "C", "ALL")][string]$Team,
  [Parameter(Mandatory = $true)][string]$Message,
  [string]$Remote = "origin",
  [string]$Branch = "main",
  [switch]$NoPush,
  [switch]$Done
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".git")) { Write-Host "git 저장소가 아닙니다: $root"; exit 1 }

$prefix = if ($Done) { "[DONE]" } else { "[WIP]" }
$msg = "$prefix[$Team] $Message"

git add -A
$staged = git diff --cached --name-only
if (-not $staged) {
  Write-Host "커밋할 변경이 없습니다."
} else {
  git commit -m $msg
  if ($LASTEXITCODE -ne 0) { Write-Host "커밋 실패"; exit $LASTEXITCODE }
  Write-Host "커밋: $msg"
}
if ($NoPush) { Write-Host "NoPush: 로컬 커밋만 완료했습니다."; exit 0 }

$remotes = git remote
if (-not ($remotes | Select-String -SimpleMatch $Remote)) {
  Write-Host "[안내] 원격 '$Remote' 이(가) 없습니다. 먼저 scripts/setup_repo.ps1 을 실행하세요."
  exit 2
}

for ($i = 1; $i -le 5; $i++) {
  git pull --rebase --autostash $Remote $Branch
  if ($LASTEXITCODE -ne 0) {
    Write-Host "rebase 중 충돌·실패. 'git status' 로 확인 후 해결하세요 (팀_협업_가이드.md §4)."
    exit 1
  }
  git push $Remote $Branch
  if ($LASTEXITCODE -eq 0) {
    Write-Host "푸시 완료 (시도 $i회)"
    Write-Host "배포: GitHub Actions 'deploy-pages' 가 검증 후 실행됩니다 → https://te5695-bot.github.io/KWATER/"
    exit 0
  }
  Write-Host "푸시 실패 → 최신 $Branch 를 rebase 후 재시도 ($i/5)"
  Start-Sleep -Seconds 2
}
Write-Host "푸시 실패: GitHub 인증(gh auth login 또는 PAT)과 네트워크를 확인하세요."
exit 1
