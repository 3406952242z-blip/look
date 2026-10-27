# recover.ps1 — 新电脑一键恢复（Windows 11）
# 用法：在仓库根执行  powershell -ExecutionPolicy Bypass -File scripts\recover.ps1
# 前置：已 git clone 本仓库；gh 已登录；密钥密文已从 Supabase deliverables 桶下载到 %USERPROFILE%\Downloads
$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
Write-Host "== look recovery ==" -ForegroundColor Cyan

# 1) toolchain
foreach ($cmd in @("node", "pnpm", "git", "gh")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Error "missing tool: $cmd (see ENVIRONMENT_RECOVERY.md §1)" }
}
Write-Host "[1/6] toolchain OK"

# 2) deps
Push-Location $repo
pnpm install
Write-Host "[2/6] dependencies installed"

# 3) secrets
$envFile = Join-Path $repo ".env.local"
if (-not (Test-Path $envFile)) {
  $bin = Get-ChildItem "$env:USERPROFILE\Downloads\loomic-secrets-encrypted.bin" -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $bin) { Write-Error "download loomic-secrets-encrypted.bin from Supabase deliverables bucket first" }
  if (-not $env:LOOK_HANDOFF_PASSPHRASE_SOURCE) { Write-Error "set LOOK_HANDOFF_PASSPHRASE_SOURCE (see SECRETS_INVENTORY.md)" }
  node (Join-Path $repo "scripts\decrypt-handoff-backup.cjs") $bin.FullName (Join-Path $env:TEMP "look-restore")
  Copy-Item (Join-Path $env:TEMP "look-restore\root-env\.env.local") $envFile
  Copy-Item (Join-Path $env:TEMP "look-restore\web-env\.env.local") (Join-Path $repo "apps\web\.env.local")
  Copy-Item -Recurse (Join-Path $env:TEMP "look-restore\.certs") (Join-Path $repo ".certs")
}
Write-Host "[3/6] secrets restored"

# 4) build
pnpm --filter @loomic/shared build
pnpm --filter @loomic/web build
Write-Host "[4/6] build OK"

# 5) health
Write-Host "[5/6] start services via start-loomic.bat, then verify:"
Write-Host "  curl http://localhost:3001/api/health        -> 200"
Write-Host "  curl http://localhost:8080/api/models        -> contains dashscope models"
Write-Host "  browser: login free@test.loomic.com / opensourceloomic"

# 6) checklist
Write-Host "[6/6] run the verification list in docs/agent-handoff/ENVIRONMENT_RECOVERY.md §5"
Pop-Location
Write-Host "recovery sequence finished — verify before declaring success." -ForegroundColor Green
