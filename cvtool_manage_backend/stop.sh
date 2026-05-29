#!/bin/bash
source .env 2>/dev/null || true
PORT=${PORT:-8080}
kill $(lsof -ti:$PORT) 2>/dev/null || true