@echo off
setlocal
cd /d "%~dp0"

set "PORT=4173"
set "HOST=127.0.0.1"
set "NODE_EXE=%~dp0runtime\node.exe"

if not exist "%NODE_EXE%" (
  set "NODE_EXE=node"
)

"%NODE_EXE%" --version >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  pause
  exit /b 1
)

if not exist "%~dp0dist\index.html" (
  echo dist was not found. Building first...
  "%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

echo Previewing build at http://%HOST%:%PORT%
start "" "http://%HOST%:%PORT%"
"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" preview --host %HOST% --port %PORT%
pause
