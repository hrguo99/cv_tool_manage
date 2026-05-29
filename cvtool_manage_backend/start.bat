@echo off
if exist .env (
    for /f "tokens=1,2 delims==" %%a in ('findstr /b "PORT=" .env') do set PORT=%%b
)
if not defined PORT set PORT=8080
python -m uvicorn app.main:app --host 0.0.0.0 --port %PORT% --reload