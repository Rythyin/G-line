@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem ============================================================
rem  G-LINE 联机服务
rem    start.bat            局域网（同一个 WiFi 就能玩）
rem    start.bat lan        同上
rem    start.bat tunnel     顺便拉起 cloudflared，给一个公网地址
rem ============================================================

if /i "%~1"=="tunnel" goto tunnel
if /i "%~1"=="--tunnel" goto tunnel

echo.
echo  [局域网模式] 只监听本机与同一 WiFi 的设备，公网进不来。
echo  想跨网络：把 start.bat 拖到命令行，或改用  start.bat tunnel
echo.
node server.js
goto end

:tunnel
echo.
echo  [公网模式] 会用 cloudflared 开一条临时隧道。
echo  需要 cloudflared.exe 和本文件放在同一个目录（只需下载一次）。
echo.
if not exist "%~dp0cloudflared.exe" (
  echo  [!] 没找到 cloudflared.exe
  echo.
  echo  下载地址：
  echo    https://github.com/cloudflare/cloudflared/releases/latest
  echo  文件名：cloudflared-windows-amd64.exe，下载后改名为 cloudflared.exe
  echo  放进这个目录：%~dp0
  echo.
  echo  现在先按局域网模式启动……
  echo.
  node server.js
  goto end
)
node server.js --tunnel

:end
echo.
echo 服务已停止。按任意键关闭窗口。
pause >nul
