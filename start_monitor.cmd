@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" "monitor\monitor.py" --open %*
    if errorlevel 1 pause
    exit /b
)
where py >nul 2>nul
if not errorlevel 1 (
    py -3 "monitor\monitor.py" --open %*
    if errorlevel 1 pause
    exit /b
)
where python >nul 2>nul
if not errorlevel 1 (
    python "monitor\monitor.py" --open %*
    if errorlevel 1 pause
    exit /b
)
echo Python 3.10 or newer is required. See README.md for setup instructions.
pause
exit /b 1
