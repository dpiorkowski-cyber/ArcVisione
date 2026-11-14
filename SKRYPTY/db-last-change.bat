@echo off
rem ArcVisione - ostatnia zmiana danych w bazie (szczegoly w db-last-change.cjs).
node "%~dp0db-last-change.cjs" %*
set EXITCODE=%ERRORLEVEL%
echo.
pause
exit /b %EXITCODE%
