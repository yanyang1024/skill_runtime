# 星轮 WebUI Demo（内网交付版）

面向 Agent 与 Skill Owner 的资产治理、记忆迭代、Agent 文档维护、用户组授权和 Skill 分发前端 Demo。

- 源码：React 19 + TypeScript + Vite 7。
- 当前数据：浏览器内 Mock，刷新后恢复初始演示数据。
- 后端依赖：无；当前不会写入真实平台。
- 运行时外部资源：无外部字体、图片或 CDN 请求。
- 接口文档：[页面交互与真实接口适配](docs/page-interactions-and-api.md)。

## 1. 包内容

```text
stellar-loop-webui/
├── docs/
│   └── page-interactions-and-api.md  # 页面交互、Mock 边界、真实接口契约
├── public/                           # 本地静态资源
├── src/                              # 全部页面、组件、样式和 Mock 数据
├── index.html
├── package.json
├── package-lock.json                 # npm ci 锁文件
├── vite.config.ts
├── tsconfig*.json
└── .npmrc.example                    # 内网 Node 源配置示例
```

不包含 `node_modules`、Windows 本地依赖、构建产物、验证截图或临时文件。交付版移除了仅用于开发检查的 `kimi-plugin-inspect-react`，不影响页面功能，减少内网源依赖。

## 2. Linux 环境要求

- 推荐 Node.js 22 LTS 或 24 LTS。
- 本包在 Node.js `24.21.0` 下完成依赖安装、代码检查和生产构建验证。
- 需要可用的内网 npm／Node 包源；不需要 pip。
- 内网源需要包含锁文件中的依赖及 Linux 可选二进制包，例如 esbuild、Rollup 的 Linux 包。

不要从 Windows 复制 `node_modules` 到 Linux，请在 Linux 上重新执行 `npm ci`。

## 3. 使用内网 Node 源安装

解压后进入目录：

```bash
cd stellar-loop-webui
cp .npmrc.example .npmrc
```

编辑 `.npmrc`，将示例地址替换为公司的真实内网 Node 源：

```ini
registry=https://npm-registry.example.internal/
replace-registry-host=npmjs
```

`https://npm-registry.example.internal/` 只是占位地址，不能直接使用。`replace-registry-host=npmjs` 用于让 npm 将锁文件中的公共 npmjs 地址替换为内网源。

如果公司使用私有 CA，请按公司规范配置 CA 证书，不建议关闭 `strict-ssl`。

安装、检查和构建：

```bash
npm ci
npm run lint
npm run build
```

构建产物生成在 `dist/`。

也可以在命令行临时指定源，不写 `.npmrc`：

```bash
npm ci --registry="https://你的真实内网Node源/"
```

## 4. 本地或内网开发预览

开发模式：

```bash
npm run dev -- --host 0.0.0.0 --port 3000
```

生产构建预览，仅用于验证：

```bash
npm run preview -- --host 0.0.0.0 --port 3000
```

浏览器访问 `http://服务器IP:3000/`。`vite preview` 不建议作为正式生产服务。

## 5. Nginx 静态部署示例

将构建结果复制到 Web 目录：

```bash
mkdir -p /var/www/stellar-loop
cp -a dist/. /var/www/stellar-loop/
```

Nginx 示例：

```nginx
server {
    listen 80;
    server_name stellar-loop.example.internal;

    root /var/www/stellar-loop;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 接入真实后端后再开启，并按实际服务修改。
    # location /api/ {
    #     proxy_pass http://127.0.0.1:8080;
    #     proxy_set_header Host $host;
    #     proxy_set_header X-Forwarded-Proto $scheme;
    #     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    # }
}
```

`try_files ... /index.html` 是 React Router history 路由所需配置，否则直接打开 `/distribution` 等路径可能返回 404。

当前 Vite 配置和路由以站点根路径部署为默认。如果需要部署到 `/stellar/` 等子路径，请同步调整 `vite.config.ts` 的 `base` 和 `BrowserRouter` 的 `basename`，不要只修改 Nginx。

## 6. 真实接口接入

当前 `src/store.tsx` 直接操作本地 Mock 状态。请按照 `docs/page-interactions-and-api.md` 的契约新增 `src/api/` 层，并优先完成：

1. 按 `agentId` 隔离用户组、Skill 可达性和分发任务。
2. 用户组变化预检与确认。
3. Skill 分发预检、异步任务和逐成员回执。
4. 候选裁决、记忆、资产和 Agent 文档的真实写入。
5. 总览、夜间报告和权限受控日志。

生产环境不应在接口失败时无提示回退到 Mock 数据。

## 7. 已验证范围

- ESLint 通过。
- TypeScript 与 Vite 生产构建通过。
- 授权编辑、无效工号阻断、增量预览、Skill 缺装分发和任务回执通过浏览器验证。
- Agent 工作室与 Skill 详情进入分发流程的联动通过验证。
- 1440、1024、768、375px 视口无页面横向溢出，移动端弹窗与资产抽屉可用。

Linux 服务器上的最终安装和构建仍需使用你们的内网 Node 源复验；不同内网镜像的包完整性和 CA 配置不在本包控制范围内。
