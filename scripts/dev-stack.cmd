@echo off
REM Start the whole Look stack on this machine: API (3002), worker, web (3000),
REM and the single-port gateway (8080) that makes page + /api same-origin so a
REM phone on the LAN can reach everything through one address.
REM Logs go to this folder so a crash is diagnosable without a console.
setlocal
set ROOT=%~dp0..
set LOG=%~dp0..\..\hermes\cache\scratch\look-logs
if not exist "%LOG%" mkdir "%LOG%"
cd /d "%ROOT%"

start "look-api"    /min cmd /c pnpm --filter @loomic/server dev:server > "%LOG%\api.log" 2>&1
start "look-worker" /min cmd /c pnpm --filter @loomic/server dev:worker > "%LOG%\worker.log" 2>&1
start "look-web"    /min cmd /c pnpm --filter @loomic/web dev > "%LOG%\web.log" 2>&1
timeout /t 8 /nobreak > nul
start "look-gateway" /min cmd /c node scripts\dev-gateway.mjs > "%LOG%\gw.log" 2>&1

echo Started: api 3002, worker, web 3000, gateway 8080
endlocal