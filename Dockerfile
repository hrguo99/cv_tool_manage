# =============================================
# CV训练数据管理平台 - 统一 Docker 镜像
# 前端 (React+Vite) + 后端 (FastAPI) + Nginx
# =============================================

FROM ubuntu:22.04 AS builder

# 安装构建依赖
RUN apt-get update && apt-get install -y --no-install-recommends \
    nodejs \
    npm \
    curl \
    && rm -rf /var/lib/apt/lists/*

# =============================================
# 阶段1: 构建前端
# =============================================
FROM builder AS frontend-builder

WORKDIR /app/frontend

# 复制前端代码
COPY cvtool_manage_fron/package*.json ./
RUN npm ci

COPY cvtool_manage_fron/ ./
RUN npm run build

# =============================================
# 阶段2: 安装后端依赖 (Ubuntu)
# =============================================
FROM ubuntu:22.04

WORKDIR /app

# 安装系统依赖和 Python
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3.11 \
    python3.11-venv \
    python3-pip \
    gcc \
    libpq-dev \
    curl \
    nginx \
    && rm -rf /var/lib/apt/lists/* \
    && ln -sf /usr/bin/python3.11 /usr/bin/python

# 复制后端 requirements 并安装
COPY cvtool_manage_backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 复制后端代码
COPY cvtool_manage_backend/ .

# 从前端构建阶段复制静态文件
COPY --from=frontend-builder /app/frontend/dist /app/static

# 创建日志和运行目录
RUN mkdir -p /app/logs /run /var/log/nginx && \
    touch /var/log/nginx/access.log /var/log/nginx/error.log && \
    chmod -R 777 /app/logs /run

# 复制 Nginx 和启动脚本配置
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/start.sh /app/start.sh
RUN chmod +x /app/start.sh

# 注意: 不切换用户，保持 root 权限以便 Nginx 绑定端口

EXPOSE 8080

CMD ["/app/start.sh"]