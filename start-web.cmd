@echo off
rem Offerglide web app for Windows: double-click, or run start-web.cmd [--restart|--status|--stop|--rebuild|--no-browser]
rem Starts the web app on this computer only and opens it in your browser (just opens the browser if it is already running).
call "%~dp0start.cmd" --web %*
exit /b %ERRORLEVEL%
