@echo off
REM 让手机/同局域网设备能访问 http://<本机IP>:8080
REM 右键此文件 -> 以管理员身份运行。只需跑一次，规则永久生效。
REM
REM 为什么需要它：本机 WLAN 的网络位置是「公用」(Public)，
REM Windows 防火墙默认拦掉一切入站连接，手机就进不来。
REM 规则用 profile=any，这样无论网络被识别成公用还是专用都放行。
REM 想撤销：netsh advfirewall firewall delete rule name="Look LAN 8080"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo [!] 需要管理员权限。请右键本文件，选择「以管理员身份运行」。
  pause
  exit /b 1
)

netsh advfirewall firewall delete rule name="Look LAN 8080" >nul 2>&1
netsh advfirewall firewall add rule name="Look LAN 8080" dir=in action=allow protocol=TCP localport=8080 profile=any
netsh advfirewall firewall add rule name="Look LAN 3000" dir=in action=allow protocol=TCP localport=3000 profile=any

echo.
echo [OK] 已放行 8080 和 3000。
echo 手机打开： http://172.29.218.11:8080
ipconfig | findstr /i "IPv4"
pause