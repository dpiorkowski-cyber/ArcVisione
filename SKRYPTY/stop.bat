@echo off
rem ArcVisione - zatrzymanie aplikacji (szczegoly w stop.ps1).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1" %*
set EXITCODE=%ERRORLEVEL%
echo.
pause
exit /b %EXITCODE%
