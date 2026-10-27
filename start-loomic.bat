@echo off
setlocal
set "NEXT_TELEMETRY_DISABLED=1"
REM ============================================================
REM  Look one-click launcher (lives IN the repo, so it always
REM  stays in sync with every project update).
REM  Healthy already -> open the app. Not running ->
REM    production build present (apps\web\.next\BUILD_ID)
REM      -> next start + api (fast, no dev compilation)
REM    otherwise -> pnpm dev (slow first compile, for development)
REM  Then: gateway :8080 + cloudflared tunnel (URL to clipboard).
REM ============================================================
set "APP_DIR=%~dp0"
set "APP_URL=http://localhost:8080"
set "API_PORT=3001"
for /f "delims=" %%P in ('node --env-file="%APP_DIR%\.env.local" -p "process.env.LOOMIC_SERVER_PORT ? process.env.LOOMIC_SERVER_PORT : 3001"') do set "API_PORT=%%P"
set "HEALTH_URL=http://127.0.0.1:%API_PORT%/api/health"
set "LOG_FILE=%TEMP%\loomic-dev.log"

REM make sure pnpm (npm global dir) is on PATH for double-click launches
where pnpm >nul 2>&1 || set "PATH=%PATH%;%APPDATA%\npm"

REM ---- branch 1: EVERYTHING healthy -> just open ----
curl.exe -fsS --noproxy "*" --max-time 2 -o nul "%HEALTH_URL%" && curl.exe -fsS --noproxy "*" --max-time 2 -o nul "%APP_URL%" && goto gateway

REM ---- branch 2: production build present -> start ONLY what is missing ----
if not exist "%APP_DIR%\apps\web\.next\BUILD_ID" goto dev_start
echo [Look] starting only the missing services ...
netstat -ano | findstr ":%API_PORT%" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto web_check
echo [Look] starting api + worker ...
start "Look API" /min cmd /c "cd /d %APP_DIR% && pnpm --filter @loomic/server dev:server > %LOG_FILE% 2>&1"
ping -n 4 127.0.0.1 >nul
start "Look Worker" /min cmd /c "cd /d %APP_DIR% && pnpm --filter @loomic/server dev:worker >> %LOG_FILE% 2>&1"
:web_check
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 goto wait_healthy
echo [Look] starting web ...
powershell -NoProfile -Command "Start-Process -WindowStyle Minimized -FilePath cmd -ArgumentList '/c','cd /d %APP_DIR%\apps\web && node ..\..\node_modules\next\dist\bin\next start -p 3000 -H 0.0.0.0'"
goto wait_healthy

:dev_start
REM ---- branch 3: no production build -> dev stack ----
echo [Look] no production build, starting pnpm dev ...
start "Look Dev" /min cmd /c "cd /d %APP_DIR% && pnpm dev > %LOG_FILE% 2>&1"

REM wait for health, up to 150 seconds
set /a waited=0
:wait_healthy
ping -n 4 127.0.0.1 >nul
set /a waited+=3
curl.exe -fsS --noproxy "*" --max-time 2 -o nul "%HEALTH_URL%" && goto gateway
if %waited% geq 150 (
  echo [Look] startup timeout. Check log: %LOG_FILE%
  pause
  exit /b 1
)
goto wait_healthy

:gateway
REM ---- unified gateway on :8080 (web:3000 + api:3001 in one origin) ----
netstat -ano | findstr /R /C:":8080 .*[Ll]isten" >nul 2>&1
if not errorlevel 1 goto gateway_done
start "Look Gateway" /min node --env-file="%APP_DIR%\.env.local" "%APP_DIR%\apps\server\dev-gateway.mjs"
ping -n 4 127.0.0.1 >nul
:gateway_done

REM ---- remote access: cloudflared quick tunnel (auto-start if absent) ----
set "TUNNEL_LOG=%TEMP%\loomic-tunnel.log"
tasklist /FI "IMAGENAME eq cloudflared.exe" 2>nul | findstr /I "cloudflared.exe" >nul
if not errorlevel 1 goto tunnel_done
if not exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" goto tunnel_done
del /q "%TUNNEL_LOG%" 2>nul
start "Look Tunnel" /min cmd /c ""C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:8080 > %TUNNEL_LOG% 2>&1"
set /a tun_try=0
:tun_wait
ping -n 3 127.0.0.1 >nul
findstr /C:"trycloudflare.com" %TUNNEL_LOG% >nul 2>&1 && goto tun_ready
set /a tun_try+=1
if %tun_try% lss 12 goto tun_wait
goto tunnel_done
:tun_ready
for /f "tokens=3" %%u in ('findstr /C:"https://" %TUNNEL_LOG% ^| findstr "trycloudflare"') do set "TUNNEL_URL=%%u"
if defined TUNNEL_URL echo %TUNNEL_URL%| clip
if defined TUNNEL_URL echo [Look] Remote URL copied to clipboard: %TUNNEL_URL%
:tunnel_done

:open_app
REM only open the browser once the web side really answers
set /a webwait=0
:web_wait
curl.exe -s --noproxy "*" --max-time 2 -o nul "%APP_URL%" && goto open_now
set /a webwait+=3
ping -n 4 127.0.0.1 >nul
if %webwait% lss 120 goto web_wait
echo [Look] web did not come up. Check log: %LOG_FILE%
pause
exit /b 1
:open_now
start "" "%APP_URL%"
exit /b 0
