## 自动检查规则（每次修改代码后必须执行）
1. 后端检查：运行 `python -m py_compile backend/**/*.py` 捕获语法错误；然后运行 `pytest --tb=short` 捕获逻辑错误。
2. 前端检查：运行 `npx eslint frontend/src --ext .js,.jsx,.ts,.tsx`；再运行 `npx tsc --noEmit`。
3. 前后端集成：启动测试服务器（`python backend/app.py &` 和 `npm start &`），然后运行一个简单的集成测试脚本（示例见下文）。
4. 将以上每步的输出整理成表格，如果有非零退出码，立即停止并指出修复方法。

### 集成测试脚本示例（用于检查前后端调用）：
// test-integration.js
const axios = require('axios');
// 前端调用的所有 API 列表（可动态从代码中提取）
const endpoints = [
  { method: 'get', url: 'http://localhost:5000/api/users' },
  { method: 'post', url: 'http://localhost:5000/api/login', data: { user: 'test', pass: '123' } }
];
Promise.all(endpoints.map(e => axios[e.method](e.url, e.data).catch(err => err)))
  .then(responses => responses.forEach((res, i) => {
    if (res instanceof Error) console.error(`❌ ${endpoints[i].url} error:`, res.message);
    else console.log(`✅ ${endpoints[i].url} ok`);
  }));