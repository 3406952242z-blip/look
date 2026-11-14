# Look 服务栈守护脚本（幂等）
# 作用：缺哪个起哪个 + 健康检查 + 写 guard.log。安全重复执行。
# 手动跑一次：powershell -NoProfile -ExecutionPolicy Bypass -File D:\aaaaaaaaa\ALOOK\.scratch\look-stack-guard.ps1
# 卸载：任务计划程序删 LookStackGuard / LookStackLogon 两条即可

$ErrorActionPreference = "Continue"
$logs = "D:\aaaaaaaaa\hermes\cache\scratch\look-logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$guardLog = Join-Path $logs "guard.log"

function Log($m) {
  $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
  Add-Content -Path $guardLog -Value "$ts  $m"
}

function Test-Port($p) {
  return [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)
}

function Start-Svc($cmdline, $name) {
  Start-Process -WindowStyle Hidden -FilePath "cmd.exe" -ArgumentList @("/c", $cmdline)
  Log "START $name"
}

# --- 幂等启动 ---
if (-not (Test-Port 3002)) {
  $c = 'cd /d D:\aaaaaaaaa\ALOOK\apps\server && set LOOMIC_SERVER_PORT=3002 && node --env-file=../../.env.local --import tsx ./src/server.ts >> "' + $logs + '\server.log" 2>> "' + $logs + '\server.err"'
  Start-Svc $c "server(3002)"
  Start-Sleep -Seconds 8
}

$workerAlive = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*worker.ts*' }
if (-not $workerAlive) {
  $c = 'cd /d D:\aaaaaaaaa\ALOOK\apps\server && set LOOMIC_SERVER_PORT=3002 && node --env-file=../../.env.local --import tsx ./src/worker.ts >> "' + $logs + '\worker.log" 2>> "' + $logs + '\worker.err"'
  Start-Svc $c "worker"
  Start-Sleep -Seconds 3
}

if (-not (Test-Port 3000)) {
  $c = 'cd /d D:\aaaaaaaaa\ALOOK\apps\web && set LOOMIC_SERVER_PORT=3002 && npx next start -p 3000 -H 0.0.0.0 >> "' + $logs + '\web-prod.log" 2>> "' + $logs + '\web-prod.err"'
  Start-Svc $c "web(3000)"
  Start-Sleep -Seconds 10
}

if (-not (Test-Port 8080)) {
  $c = 'cd /d D:\aaaaaaaaa\ALOOK && set LOOMIC_SERVER_PORT=3002 && node scripts/dev-gateway.mjs >> "' + $logs + '\gateway.log" 2>> "' + $logs + '\gateway.err"'
  Start-Svc $c "gateway(8080)"
  Start-Sleep -Seconds 4
}

# --- 健康检查（curl.exe 绕开系统代理，Clash 会接管 localhost）---
$code = (& curl.exe -s --noproxy '*' -o NUL -w "%{http_code}" -m 10 "http://localhost:8080/api/health" 2>$null)
if ("$code" -eq "200") {
  Log "health OK (3002 up=$(Test-Port 3002), 3000 up=$(Test-Port 3000), 8080 up=$(Test-Port 8080))"
} else {
  Log "health FAIL http=$code"
}