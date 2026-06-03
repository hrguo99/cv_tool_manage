#!/bin/bash
# 数据库初始化脚本

source /opt/conda/etc/profile.d/conda.sh
conda activate py311

echo "=========================================="
echo "数据库初始化"
echo "=========================================="

cd /app/cvtool_manage_backend

# 检查数据库是否已初始化
echo "检查数据库初始化状态..."
python -c "
import sys
sys.path.insert(0, '/app/cvtool_manage_backend')
from sqlalchemy import create_engine, text
import os

url = os.environ.get('DATABASE_URL', '')
if not url:
    from app.core.config import get_settings
    url = get_settings().database_url

engine = create_engine(url)
with engine.connect() as conn:
    result = conn.execute(text('SELECT 1 FROM alembic_version LIMIT 1'))
    print('initialized')
" 2>/dev/null | grep -q "initialized"

if [ $? -eq 0 ]; then
    echo "数据库已初始化，跳过"
else
    echo "数据库未初始化，开始创建表..."
    python create_tables.py
    echo "数据库初始化完成"
fi