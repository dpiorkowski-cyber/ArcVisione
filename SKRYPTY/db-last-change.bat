@echo off
rem ArcVisione - ostatnia zmiana danych w bazie (szczegoly w db-last-change.mjs).
node "%~dp0db-last-change.mjs" %*
set EXITCODE=%ERRORLEVEL%
echo.
pause
exit /b %EXITCODE%
