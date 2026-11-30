@echo off
rem ApplyPilot launcher for Windows: double-click, or run start.cmd [--status|--stop|--foreground|--rebuild]
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-windows.ps1" %*
set "CODE=%ERRORLEVEL%"
rem Keep a double-clicked window open when something went wrong, so the message can be read.
if not "%CODE%"=="0" pause
exit /b %CODE%
