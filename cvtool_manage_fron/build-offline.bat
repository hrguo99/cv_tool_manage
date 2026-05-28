@echo off
setlocal
cd /d "%~dp0"

set "NODE_EXE=%~dp0runtime\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

"%NODE_EXE%" -v >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node runtime not found.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo [ERROR] Offline dependencies are missing: node_modules\vite\bin\vite.js
  pause
  exit /b 1
)

echo Building production assets...
"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" build
pause
