# Docker 部署命令

## 启动容器

```bash
docker run -d \
  --name cvtool \
  -p 8080:8080 \
  --env-file deploy.env \
  -v "$(pwd)/cvtool_manage_backend:/data/backend" \
  -v "$(pwd)/cvtool_manage_frontend/dist:/app/static" \
  -v "$(pwd)/docker/nginx.conf:/etc/nginx/nginx.conf" \
  -v "$(pwd)/docker/start.sh:/app/start.sh" \
  cv-tool:latest \
  sleep infinity
```

## 进入容器

```bash
docker exec -it cvtool bash
```

## 执行启动脚本

```bash
bash /app/start.sh
```

## 查看日志

```bash
docker logs -f cvtool
```

## 常用命令

```bash
# 停止容器
docker stop cvtool

# 删除容器
docker rm cvtool

# 重启容器
docker restart cvtool

# 查看容器状态
docker ps | grep cvtool
```