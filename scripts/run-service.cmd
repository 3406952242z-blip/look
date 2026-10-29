@echo off
REM Supervise one look service: restart it whenever it exits.
REM
REM `node --watch` restarts on file change but NOT on a crash, and a dead API is
REM invisible from the UI: the gateway answers every /api/* with 502 and the
REM canvas just spins. This loop makes that failure self-healing.
REM
REM usage: run-service.cmd server|worker
setlocal
set SERVICE=%1
if "%SERVICE%"=="" set SERVICE=server
cd /d %~dp0..\apps\server
set LOG=D:\aaaaaaaaa\hermes\cache\scratch\look-logs\%SERVICE%.log

:loop
echo [%date% %time%] starting %SERVICE% >> "%LOG%"
node --env-file=../../.env.local --import tsx ./src/%SERVICE%.ts >> "%LOG%" 2>&1
echo [%date% %time%] %SERVICE% exited with %errorlevel%, restarting in 3s >> "%LOG%"
timeout /t 3 /nobreak >nul
goto loop