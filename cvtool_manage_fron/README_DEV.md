# CV训练数据管理平台开发迁移说明

## 1. 一键运行

推荐在 Windows 开发/测试机上直接双击：

```text
start-dev.bat
```

脚本会优先使用包内 `runtime/node.exe`，如果不存在则使用系统 Node.js。默认启动地址：

```text
http://127.0.0.1:5173
```

构建检查：

```text
build-check.bat
```

预览生产构建：

```text
preview-build.bat
```

## 2. 开发环境

如果不使用批处理脚本，也可以手动运行：

```bash
npm ci
npm run dev:local
npm run build
```

建议 Node.js 版本：20 或以上。

## 3. 后端接入开关

当前页面默认仍使用前端本地数据和浏览器持久化，方便无后端时开发测试。接后端时新增 `.env.local`：

```text
VITE_API_BASE_URL=http://127.0.0.1:8080/api/v1
VITE_USE_BACKEND=true
```

后端接口契约见：

```text
docs/后端接口设计.md
docs/前端接后端改造说明.md
```

前端请求入口集中在：

```text
src/services/apiClient.js
src/services/backendApi.js
```

## 4. 迁移包内容

迁移包包含：

- `src/`：完整前端源码
- `docs/`：后端接口设计、接后端说明、功能模块架构
- `package.json`、`package-lock.json`：依赖和脚本锁定
- `node_modules/`：当前依赖，便于离线或弱网环境直接启动
- `runtime/node.exe`：可选便携 Node 运行时
- `start-dev.bat`、`build-check.bat`、`preview-build.bat`：一键运行脚本

迁移包不包含：

- 旧的一键运行包
- 历史截图和浏览器 profile
- 大批量测试数据目录
- 临时日志和旧构建产物

## 5. 默认登录

当前演示登录账号：

```text
账号：admin
密码：admin123
```

账号、单位、批次、资产、数据集版本和导出任务在无后端时存放在当前浏览器的 `localStorage` / IndexedDB 中。
