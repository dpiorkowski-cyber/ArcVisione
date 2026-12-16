@echo off
rem ArcVisione - uruchomienie aplikacji (szczegoly w start.ps1).
rem Uzycie: start.bat  albo  start.bat -Build  (wymuszona przebudowa, np. po git pull)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
set EXITCODE=%ERRORLEVEL%
echo.
pause
exit /b %EXITCODE%
