#!/bin/bash
source .env 2>/dev/null || true
PORT=${VITE_PORT:-5174}
kill $(lsof -ti:$PORT) 2>/dev/null || true