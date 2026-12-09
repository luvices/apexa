@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [Apexa] Creating Python virtual environment...
    where py >nul 2>nul
    if %errorlevel%==0 (
        py -3.11 -m venv .venv 2>nul
        if not exist ".venv\Scripts\python.exe" (
            python -m venv .venv
        )
    ) else (
        python -m venv .venv
    )
    if not exist ".venv\Scripts\python.exe" (
        echo [Apexa] Failed to create .venv. Make sure Python 3.11+ is installed.
        pause
        exit /b 1
    )
    echo [Apexa] Installing Python dependencies...
    set VGAMEPAD_SKIP_VIGEMBUS_INSTALL=true
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo [Apexa] Dependency installation failed.
        pause
        exit /b 1
    )
)

if not exist "web\dist\dashboard\index.html" (
    echo [Apexa] Building web assets...
    pushd web
    call npm install
    if errorlevel 1 (
        popd
        echo [Apexa] npm install failed. Make sure Node.js is installed.
        pause
        exit /b 1
    )
    call npm run build
    if errorlevel 1 (
        popd
        echo [Apexa] Web build failed.
        pause
        exit /b 1
    )
    popd
)

echo [Apexa] Starting server...
".venv\Scripts\python.exe" -m server.main %*
