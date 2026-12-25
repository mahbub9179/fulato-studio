@echo off
rem The shortcuts of the installer: the studio in a window of its own. This small window belongs to it; closing it stops the studio.
title Fulato Studio
cd /d "%~dp0..\.."
set "PYTHONUTF8=1"
set "PATH=%CD%\tools\uv;%PATH%"
if exist "data\setup\ready" if exist ".venv\Scripts\python.exe" goto run
start "Fulato Studio setup" /wait cmd /c "%~dp0setup.cmd"
if not exist ".venv\Scripts\python.exe" exit /b 1
:run
".venv\Scripts\python.exe" -m fulato_studio --app %*
if errorlevel 1 start "Fulato Studio" cmd /k "echo Fulato Studio could not start. The reason is in logs. & cd /d ""%CD%"" & .venv\Scripts\python.exe -m fulato_studio"
