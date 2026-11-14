@echo off
rem ArcVisione - instalacja / aktualizacja produkcji z katalogu testowego (szczegoly w update-prod.ps1).
rem Uzycie: update-prod.bat  albo  update-prod.bat -DryRun  (tylko podglad zmian)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-prod.ps1" %*
set EXITCODE=%ERRORLEVEL%
echo.
pause
exit /b %EXITCODE%
