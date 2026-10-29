@echo off
REM Serve the built app instead of `next dev`.
REM
REM Dev mode compiles a route the first time it is opened and swaps chunk URLs
REM every time source changes, so any tab that was already open ends up pointing
REM at chunks that no longer exist — the page sits on the loading screen and the
REM dev overlay logs an error. Production output is content-hashed and stable.
REM
REM First run: pnpm --filter @loomic/web build
cd /d %~dp0..
start "look-web" cmd /c "cd apps\web && ..\..\node_modules\.bin\next start -p 3000 -H 0.0.0.0"
start "look-api" cmd /c "cd apps\server && node --watch --env-file=../../.env.local --import tsx ./src/server.ts"
start "look-worker" cmd /c "cd apps\server && node --watch --env-file=../../.env.local --import tsx ./src/worker.ts"
timeout /t 3 >nul
start "look-gateway" cmd /c "node scripts\dev-gateway.mjs"
echo.
echo web (prod) : http://0.0.0.0:3000
echo api        : http://0.0.0.0:3002
echo single port: http://0.0.0.0:8080