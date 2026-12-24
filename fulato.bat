@echo off
rem The studio from a command line: fulato --help
setlocal
if not exist "%~dp0.venv\Scripts\python.exe" (echo Run Install.bat first. & exit /b 1)
set "PYTHONUTF8=1"
set "PYTHONPATH=%~dp0."
"%~dp0.venv\Scripts\python.exe" -m fulato_studio %*
exit /b %errorlevel%
