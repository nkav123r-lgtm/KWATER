# PC별 1회: 저장소 로컬 훅 활성화 + 팀 지정 (+ 전역 훅/기본설정 설치는 -Global)
# 사용: powershell -ExecutionPolicy Bypass -File scripts/install_hooks.ps1 -Team C
#       powershell -ExecutionPolicy Bypass -File scripts/install_hooks.ps1 -Team C -Global
param(
  [ValidateSet("A", "B", "C", "ALL")][string]$Team = "",
  [switch]$Global
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".git")) { Write-Host "git 저장소가 아닙니다: $root"; exit 1 }
if (-not (Test-Path ".githooks")) { Write-Host ".githooks 폴더가 없습니다. 최신 main 을 먼저 받으세요: scripts/sync.ps1"; exit 1 }

git config core.hooksPath .githooks
if ($Team) { git config kwater.team $Team }
Write-Host "로컬 훅 활성화: core.hooksPath=$(git config core.hooksPath)"
Write-Host "팀(kwater.team): $(git config kwater.team)"

if ($Global) {
  & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "install_global_hooks.ps1")
}
Write-Host "완료. 훅 차단/우회 규칙은 훅_및_배포_가이드.md 참고."
