@echo off
rem Run by the installer: loads what the studio needs. The window stays open only when something went wrong.
cd /d "%~dp0..\.."
set "FULATO_NO_PAUSE=1"
call ".\Install.bat" %*
if not errorlevel 1 exit /b 0
if "%~1"=="--yes" exit /b 1
echo.
echo Something could not be loaded. The reason is in the lines above.
pause
exit /b 1
