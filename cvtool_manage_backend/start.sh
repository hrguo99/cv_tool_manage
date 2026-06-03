#!/bin/bash
# CV训练数据管理平台 - 启动脚本

echo "=========================================="
echo "CV训练数据管理平台"
echo "Python: $(python --version)"
echo "=========================================="

export PYTHONPATH=/app:$PYTHONPATH

# 启动 Nginx
echo "启动 Nginx..."
nginx -c /etc/nginx/nginx.conf

# 启动后端
echo "启动后端服务..."
cd /app/cvtool_manage_backend
nohup python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --log-level info > /app/logs/cvtool.log 2>&1 &
UVICORN_PID=$!

sleep 3

# 检查服务状态
echo "检查服务状态..."
ps -p $UVICORN_PID > /dev/null 2>&1 && UVICORN_RUNNING=1 || UVICORN_RUNNING=0
pgrep nginx > /dev/null 2>&1 && NGINX_RUNNING=1 || NGINX_RUNNING=0

if [ $UVICORN_RUNNING -eq 1 ] && [ $NGINX_RUNNING -eq 1 ]; then
    echo "=========================================="
    echo "服务启动成功!"
    echo "访问地址: http://localhost:8080"
    echo "=========================================="
    tail -f /dev/null
else
    echo "服务启动失败"
    echo "Uvicorn: $UVICORN_RUNNING, Nginx: $NGINX_RUNNING"
    echo "查看日志: tail -f /app/logs/cvtool.log"
    exit 1
fi