#!/bin/bash
source .env 2>/dev/null || true
PORT=${VITE_PORT:-5174}
nohup npm run dev -- --port $PORT > logs/startup.log 2>&1 &
echo "Frontend started on port $PORT"