@echo off
rem ============================================================
rem  G-LINE test launcher (ASCII only on purpose)
rem  Chinese text lives in tools\menu.js -- cmd.exe mis-parses
rem  long UTF-8 lines inside .bat files.
rem
rem    test.bat            interactive menu
rem    test.bat all        run unit tests
rem    test.bat e2e        two-browser game (local)
rem    test.bat tunnel     two-browser game (cloudflare)
rem    test.bat mobile     phone emulation
rem    test.bat serve      start LAN server
rem    test.bat servetun   start public server
rem ============================================================
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [!] Node.js not found. Install Node 18+ first:
  echo      https://nodejs.org/
  echo.
  pause
  exit /b 1
)

node tools\menu.js %1 %2 %3
set RC=%ERRORLEVEL%
if not "%RC%"=="0" (
  echo.
  echo  exit code: %RC%
  pause
)
exit /b %RC%
