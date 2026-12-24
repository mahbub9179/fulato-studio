@echo off
title Fulato Studio
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (echo Run Install.bat first. & pause & exit /b 1)
set "PYTHONUTF8=1"
".venv\Scripts\python.exe" -m fulato_studio --open %*
if errorlevel 1 pause
