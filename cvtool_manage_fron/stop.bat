@echo off
if exist .env (
    for /f "tokens=1,2 delims==" %%a in ('findstr /c:"VITE_PORT" .env') do set PORT=%%b
)
if not defined PORT set PORT=5174
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :%PORT% ^| findstr LISTENING') do taskkill /F /PID %%a