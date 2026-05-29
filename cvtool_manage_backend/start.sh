#!/bin/bash
source .env 2>/dev/null || true
PORT=${PORT:-8080}
nohup python -m uvicorn app.main:app --host 0.0.0.0 --port $PORT --reload > logs/startup.log 2>&1 &
echo "Backend started on port $PORT, PID: $!"