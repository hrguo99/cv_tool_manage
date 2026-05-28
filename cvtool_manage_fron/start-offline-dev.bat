@echo off
setlocal
cd /d "%~dp0"

set "NODE_EXE=%~dp0runtime\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

"%NODE_EXE%" -v >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node runtime not found.
  echo Put the bundled runtime under runtime\nodejs or install Node.js on this machine.
  pause
  exit /b 1
)

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo [ERROR] Offline dependencies are missing: node_modules\vite\bin\vite.js
  echo This offline package must include node_modules. Rebuild the package from the source machine.
  pause
  exit /b 1
)

echo Starting CV training data platform...
echo URL: http://127.0.0.1:5173
echo Press Ctrl+C to stop.
"%NODE_EXE%" "%~dp0node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 5173 --strictPort
pause
