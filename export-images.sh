#!/bin/bash
# 导出离线镜像包 (单一容器方案)
# 用法: 在有网络的机器上运行 ./export-images.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OFFLINE_DIR="${SCRIPT_DIR}/offline-package"

echo "=========================================="
echo "CV训练数据管理平台 - 离线镜像导出工具"
echo "=========================================="

# 创建离线包目录
mkdir -p "${OFFLINE_DIR}"

# 导出构建的镜像（包含所有依赖和基础镜像）
echo "[1/2] 导出 cvtool 镜像..."
docker save -o "${OFFLINE_DIR}/cvtool.tar" cvtool:latest

# 打包成 tar.gz
echo ""
echo "[2/2] 打包离线安装包..."
cd "${OFFLINE_DIR}"
tar -czvf "${SCRIPT_DIR}/cvtool-offline.tar.gz" *

echo ""
echo "=========================================="
echo "完成! 离线包已生成: ${SCRIPT_DIR}/cvtool-offline.tar.gz"
echo "=========================================="
echo ""
echo "在麒麟 v10 环境中部署步骤:"
echo "  1. 解压: tar -xzvf cvtool-offline.tar.gz"
echo "  2. 导入镜像: docker load -i cvtool.tar"
echo "  3. 配置环境变量，创建 .env 文件"
echo "  4. 启动: docker-compose up -d"
echo ""