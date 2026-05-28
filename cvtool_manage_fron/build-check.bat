@echo off
setlocal
cd /d "%~dp0"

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

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo node_modules was not found. Run start-dev.bat once or run npm ci.
  pause
  exit /b 1
)

"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" build
pause
