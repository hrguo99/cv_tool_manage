@echo off
for /f "tokens=1,2 delims==" %%a in ('findstr "VITE_PORT" .env') do set PORT=%%b
if not defined PORT set PORT=5174
npm run dev -- --port %PORT%