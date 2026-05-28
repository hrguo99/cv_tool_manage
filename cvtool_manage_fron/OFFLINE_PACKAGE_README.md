# CV训练数据管理平台离线开发包

## 一键启动

双击 `start-offline-dev.bat`。

启动成功后访问：

```text
http://127.0.0.1:5173
```

默认登录账号：

```text
账号：admin
密码：admin123
```

## 离线说明

本包包含源码、`node_modules`、锁定依赖文件和 Windows 版 Node 运行时。目标机器无需联网安装依赖。

如果端口 `5173` 已被占用，启动脚本会失败并停留在窗口中，请关闭占用端口的旧服务后重新启动。

## 开发说明

- 源码目录：`src`
- 文档目录：`docs`
- 测试数据准备脚本：`scripts/prepare-real-test-data.mjs`
- 构建脚本：`build-offline.bat`

## 平台限制

当前包是 Windows 离线开发包。若迁移到麒麟 V10/Linux 离线环境，需要在目标系统重新准备 Linux 版 Node 运行时和 `node_modules`，不能直接复用 Windows 版依赖目录。
