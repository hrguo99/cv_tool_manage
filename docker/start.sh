#!/bin/bash
# CV训练数据管理平台 - 启动脚本

set -e

echo "=========================================="
echo "CV训练数据管理平台"
echo "=========================================="

# 等待数据库就绪 (可选，通过环境变量控制)
if [ -n "$WAIT_FOR_DB" ]; then
    echo "等待数据库连接..."
    max_attempts=30
    attempt=0
    while [ $attempt -lt $max_attempts ]; do
        if curl -sf "http://127.0.0.1:8000/api/v1/auth/me" > /dev/null 2>&1; then
            echo "数据库连接成功"
            break
        fi
        attempt=$((attempt + 1))
        echo "等待数据库... ($attempt/$max_attempts)"
        sleep 2
    done
fi

# 启动 Nginx (后台运行)
echo "启动 Nginx..."
nginx -c /etc/nginx/nginx.conf

# 启动 Uvicorn (后台运行)
echo "启动后端服务..."
cd /app
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --log-level info &

# 等待后端启动
echo "等待后端服务..."
sleep 3

# 检查服务状态
if pgrep -x "uvicorn" > /dev/null && pgrep -x "nginx" > /dev/null; then
    echo "=========================================="
    echo "服务启动成功!"
    echo "=========================================="
    echo "访问地址: http://localhost:8080"
    echo ""
else
    echo "服务启动失败，请检查日志"
    exit 1
fi

# 保持容器运行
tail -f /dev/null