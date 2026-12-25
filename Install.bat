@echo off
title Fulato Studio setup
cd /d "%~dp0"
if exist "tools\uv\uv.exe" set "PATH=%~dp0tools\uv;%PATH%"
where uv >nul 2>nul && goto run
if exist "%USERPROFILE%\.local\bin\uv.exe" set "PATH=%USERPROFILE%\.local\bin;%PATH%" & goto run
echo Fulato Studio needs uv, a small free program that brings the right Python.
choice /m "Install uv now with winget"
if errorlevel 2 exit /b 1
winget install --id astral-sh.uv -e --accept-source-agreements --accept-package-agreements
set "PATH=%LOCALAPPDATA%\Microsoft\WinGet\Links;%PATH%"
where uv >nul 2>nul || (echo Close this window and run Install.bat again. & pause & exit /b 1)
:run
uv run --no-project --python 3.11 install.py %*
set "CODE=%ERRORLEVEL%"
if not defined FULATO_NO_PAUSE pause
exit /b %CODE%
