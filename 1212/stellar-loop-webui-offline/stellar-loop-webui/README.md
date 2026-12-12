# 星轮 WebUI Demo

星轮资产治理与迭代平台的前端演示项目，采用 React、TypeScript、Vite 与 Tailwind CSS。当前数据、身份和写入均为**前端 Mock**，不包含真实 SSO、后端审核、ZIP 上传、registry 或服务端持久化。

## 内网构建

需要 Node.js 24 和可访问组织内网 npm 源的 npm。不要从其他操作系统复制 `node_modules`。

```bash
npm ci
npm run test
npm run lint
npm run build
```

构建产物位于 `dist/`。本包同时包含本次开发机生成的 `dist/`，但部署到 Linux 前仍应在目标环境重新安装依赖并构建。

## 适配文档

- [页面交互与 Mock API 内网适配说明](docs/page-interactions-and-mock-api.md)：页面清单、角色边界、Store 与建议 REST API 对照、统一写入契约及替换 Mock 的顺序。
- [内网 Linux 离线构建与部署说明](docs/linux-offline-build.md)：依赖准备、验证命令、SPA 回退、Nginx 示例和部署前验收清单。

## 本阶段范围

已演示资产正文编辑、身份隔离草稿、校验、统一写入预览、个人发布、RD 送审、管理员直写与审核、版本对比、不可变回退、下载和审计。分发版本来源与回执、双文档与多 Agent、完整迭代闭环、RD 管理与真实用量仍属于后续独立工作。
