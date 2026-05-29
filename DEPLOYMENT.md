# CV训练数据管理平台 - 部署指南

## 概述

本项目包含前端 (`cvtool_manage_fron`) 和后端 (`cvtool_manage_backend`) 两个部分。

## 快速部署

所有可配置变量集中在项目根目录的 `deploy.env` 文件中。

### 1. 复制配置文件

**后端：**
```bash
cp deploy.env cvtool_manage_backend/.env
```

**前端：**
```bash
cp deploy.env cvtool_manage_fron/.env
```

### 2. 修改配置值

编辑 `deploy.env` 中的以下值：

#### 后端配置
| 变量名 | 说明 | 示例值 |
|--------|------|--------|
| `DATABASE_URL` | 数据库连接 | `dm://user:pass@host:5236/dbname` 或 `postgresql://user:pass@host:5432/dbname` |
| `DATABASE_DRIVER` | 数据库驱动类型 | `dm` (达梦) 或 `postgresql` (默认) |
| `MINIO_ENDPOINT` | MinIO 服务器地址 | `localhost:9000` |
| `MINIO_ACCESS_KEY` | MinIO 访问密钥 | `your-access-key` |
| `MINIO_SECRET_KEY` | MinIO 秘密密钥 | `your-secret-key` |
| `JWT_SECRET` | JWT 签名密钥 (生产必须修改) | `随机字符串` |

#### 前端配置
| 变量名 | 说明 | 示例值 |
|--------|------|--------|
| `VITE_API_BASE_URL` | 后端 API 地址 | `http://your-server:8080/api/v1` |
| `VITE_USE_BACKEND` | 是否启用后端模式 | `true` |
| `VITE_PORT` | 开发服务器端口 | `5174` |
| `VITE_HOST` | 开发服务器主机 | `0.0.0.0` |
| `VITE_API_PROXY_PATH` | API 代理路径 | `/api/v1` |
| `VITE_API_PROXY_TARGET` | API 代理目标 | `http://your-server:8080` |

## 启动服务

### 后端
```bash
cd cvtool_manage_backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8080 --reload
```

### 前端 (开发)
```bash
cd cvtool_manage_fron
npm install
npm run dev
```

### 前端 (生产构建)
```bash
cd cvtool_manage_fron
npm run build
# 构建产物在 dist/ 目录
```

## 环境变量说明

### 后端 (Python/FastAPI)
- 使用 Pydantic Settings 读取 `.env` 文件
- `app/core/config.py` 中定义所有配置
- 生产环境必须设置 `JWT_SECRET`

### 前端 (React/Vite)
- 以 `VITE_` 开头的变量暴露给前端代码
- 使用 `import.meta.env.VITE_*` 访问
- `VITE_USE_BACKEND=false` 时为本地离线模式

## Docker 部署 (离线环境 - 单一容器)

### 前置条件
- Docker 和 docker-compose 已安装
- 网络可访问 Docker Hub (构建时)

### 基础镜像
- Ubuntu 22.04 (兼容麒麟 v10 国防版)

### 构建镜像

```bash
# 构建镜像
docker build -t cvtool:latest .

# 或使用 docker-compose
docker-compose build
```

### 导出离线镜像

在有网络的机器上构建完成后，运行导出脚本：

```bash
./export-images.sh
```

这将生成 `cvtool-offline.tar.gz` 离线安装包。

### 在麒麟 v10 环境中部署

1. 传输 `cvtool-offline.tar.gz` 到目标机器
2. 解压并导入镜像：

```bash
tar -xzvf cvtool-offline.tar.gz
cd offline-package
docker load -i cvtool.tar
```

3. 配置环境变量，创建 `.env` 文件：

```bash
DATABASE_URL=dm://user:pass@your-dm-host:5236/cvtool
DATABASE_DRIVER=dm
MINIO_ENDPOINT=your-minio-host:9000
MINIO_ACCESS_KEY=your-access-key
MINIO_SECRET_KEY=your-secret-key
JWT_SECRET=your-random-secret
```

4. 启动服务：

```bash
docker-compose up -d
```

### 架构说明

单一容器内运行：
- **Nginx**: 反向代理 + 静态文件服务 (端口 8080)
- **Uvicorn**: FastAPI 后端 (内部端口 8000)
- **React**: 前端静态文件

Nginx 将 `/api/` 请求代理到后端 Uvicorn。

### 验证部署

```bash
# 检查服务状态
docker-compose ps

# 查看日志
docker-compose logs -f

# 验证前端
curl http://localhost:8080

# 验证后端 API
curl http://localhost:8080/api/v1/auth/me
```

## 生产部署检查清单

- [ ] 修改 `JWT_SECRET` 为随机字符串
- [ ] 配置生产数据库 `DATABASE_URL`
- [ ] 配置 `DATABASE_DRIVER=dm` (使用达梦数据库时)
- [ ] 配置 MinIO 生产服务器
- [ ] 设置 `VITE_API_BASE_URL` 为实际后端地址
- [ ] 前端执行 `npm run build` 生成静态文件
- [ ] 配置反向代理 (如 Nginx) 处理 API 和静态文件