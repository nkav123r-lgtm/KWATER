# 작업 시작 전 최신 main 받기 (내 미커밋 변경은 autostash로 보존)
param([string]$Remote = "origin", [string]$Branch = "main")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".git")) { Write-Host "git 저장소가 아닙니다: $root"; exit 1 }
git fetch $Remote --prune
if ($LASTEXITCODE -ne 0) { Write-Host "fetch 실패: 원격/인증을 확인하세요."; exit 1 }
git pull --rebase --autostash $Remote $Branch
if ($LASTEXITCODE -ne 0) { Write-Host "rebase 충돌: 팀_협업_가이드.md §4 참고"; exit 1 }
git log --oneline -5
