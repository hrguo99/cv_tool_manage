@echo off
setlocal
cd /d "%~dp0"

set "PORT=5173"
set "HOST=127.0.0.1"
set "NODE_EXE=%~dp0runtime\node.exe"

if not exist "%NODE_EXE%" (
  set "NODE_EXE=node"
)

"%NODE_EXE%" --version >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  echo Install Node.js 20+ or keep runtime\node.exe in this package.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo node_modules was not found. Installing dependencies with npm ci...
  where npm >nul 2>nul
  if errorlevel 1 (
    echo npm was not found. Install Node.js with npm, then run this script again.
    pause
    exit /b 1
  )
  call npm ci
  if errorlevel 1 (
    echo npm ci failed.
    pause
    exit /b 1
  )
)

echo Starting CV training data platform at http://%HOST%:%PORT%
start "" "http://%HOST%:%PORT%"
"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" --host %HOST% --port %PORT%
pause
