# PC 최초 1회 설정: 원격 연결 + rebase/한글경로 설정 + (선택) 사용자 정보
# 사용: powershell -ExecutionPolicy Bypass -File scripts/setup_repo.ps1 -Name "팀A 담당자" -Email "a@example.com"
param(
  [string]$RemoteUrl = "https://github.com/te5695-bot/KWATER.git",
  [string]$Name = "",
  [string]$Email = "",
  [ValidateSet("A", "B", "C", "ALL")][string]$Team = ""
)
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".git")) { Write-Host "git 저장소가 아닙니다: $root"; exit 1 }

$hasOrigin = (git remote) | Select-String -SimpleMatch "origin"
if ($hasOrigin) { git remote set-url origin $RemoteUrl } else { git remote add origin $RemoteUrl }

git config pull.rebase true
git config rebase.autoStash true
git config fetch.prune true
git config core.quotepath false
git config core.autocrlf true
git config core.hooksPath .githooks
if ($Team) { git config kwater.team $Team }
if ($Name) { git config user.name $Name }
if ($Email) { git config user.email $Email }

Write-Host "원격: $(git remote get-url origin)"
Write-Host "사용자: $(git config user.name) <$(git config user.email)>"
git fetch origin --prune
if ($LASTEXITCODE -ne 0) { Write-Host "[안내] fetch 실패 → GitHub 인증이 필요합니다: gh auth login (또는 PAT 저장)"; exit 1 }
Write-Host "로컬 훅: core.hooksPath=$(git config core.hooksPath) / 팀: $(git config kwater.team)"
Write-Host "설정 완료. 이제 scripts/sync.ps1 로 시작하세요. (전역 훅은 PC마다 1회 scripts/install_global_hooks.ps1)"
