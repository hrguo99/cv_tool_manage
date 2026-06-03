#!/bin/bash
# CV训练数据管理平台 - 重启脚本

source /opt/conda/etc/profile.d/conda.sh
conda activate py311

echo "=========================================="
echo "重启后端服务"
echo "=========================================="

# 杀掉旧进程
echo "停止旧进程..."
pkill -f uvicorn || true
sleep 1

# 启动后端
echo "启动后端服务..."
cd /app/cvtool_manage_backend
nohup python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --log-level info > /app/logs/cvtool.log 2>&1 &
UVICORN_PID=$!

sleep 3

# 检查服务状态
echo "检查服务状态..."
if pgrep -a python | grep uvicorn > /dev/null 2>&1; then
    echo "后端服务启动成功"
else
    echo "后端服务启动失败"
    echo "查看日志: tail -f /app/logs/cvtool.log"
fi