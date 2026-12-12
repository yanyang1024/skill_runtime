# 内网 Linux 离线构建与部署说明

本文说明如何在无法访问公网的 Linux 环境中，从源码安装依赖、执行静态验证、构建星轮 WebUI，并将构建产物交由 Nginx 提供服务。这里的“离线”是指构建机不访问公网；依赖由组织内网 npm 源提供。

> **部署前复验项（尚未实测）**
>
> - 真实部署服务器的 Node.js 版本尚未实测。部署前必须确认其为 **Node.js 24**，并核对实际 CPU 架构与 libc 环境。
> - 内网 npm 源中 lockfile 所需包及 Linux 可选二进制包的可用性尚未实测。部署前必须在目标内网执行一次干净的 `npm ci`，确认所有依赖均可获取。
> - 本文不构成“已在 Linux 验证通过”的声明；构建和验收结果应以目标 Linux 环境的实际输出为准。

## 1. 环境与依赖准备

- 使用 **Node.js 24** 及其自带 npm，先执行 `node --version`，确认输出为 `v24.x.y`。
- 准备可访问的内网 npm 源，并将 npm registry 指向该源。内网源必须包含 `package-lock.json` 锁定的全部直接、传递及可选依赖。
- 锁文件包含 esbuild、Rollup 等工具的 Linux 可选二进制包，例如 `@esbuild/linux-x64`、`@rollup/rollup-linux-x64-gnu` 和 `@rollup/rollup-linux-x64-musl`。内网源必须保留这些包，不能只同步 Windows 包；ARM64 等架构还需要对应的 Linux 二进制包。安装时不要使用 `--no-optional`。
- **禁止从 Windows 开发机复制 `node_modules` 到 Linux。** Windows 与 Linux 的可执行文件、原生二进制及可选依赖不同，必须在 Linux 上通过 `npm ci` 重新安装。
- 不需要 Python，**无需执行 `pip install`**；本项目没有 pip 依赖或 Python 构建步骤。
- 将 `package.json`、`package-lock.json`、源码和构建配置完整复制到 Linux 构建机。可以在干净目录中解压源码包，但不要带入其他平台的 `node_modules`。

可按组织实际地址配置内网源（示例地址必须替换）：

```bash
npm config set registry https://npm-registry.intra.example/
node --version
```

## 2. 安装、验证与构建

在项目根目录依次执行：

```bash
node --version
npm ci
npm run test
npm run lint
npm run build
```

各步骤要求：

1. `npm ci` 严格依据 `package-lock.json` 进行干净安装；如缺少 Linux 可选二进制包，应补齐内网源后重新执行，不要复制其他平台的依赖目录。
2. `npm run test` 应通过现有 **71 项**领域与状态测试；该数量来自下方本阶段实际运行结果，后续新增测试时应同步更新。
3. `npm run lint` 应无 ESLint 错误。
4. `npm run build` 成功后生成 `dist/`，该目录是部署到静态服务器的完整产物。

### 本阶段开发机静态验证记录

2026-12-12 在当前开发机执行 `npm run test && npm run lint && npm run build`，整体退出状态为 **0**：

- `npm run test`：退出状态 **0**，共 **71** 项测试，**71 通过、0 失败**，取消、跳过和待办均为 0。
- `npm run lint`：退出状态 **0**，无 ESLint 错误或警告输出。
- `npm run build`：退出状态 **0**，Vite 成功转换 **1816 个模块**并生成 `dist/`。Vite 提示一个非阻断警告：`dist/assets/index-B7kV9a4e.js` 压缩后为 **525.02 kB**（gzip **163.27 kB**），超过 500 kB 分块警告阈值。

这些结果仅对本次开发机运行有效，不替代目标 Linux 环境在确认 Node.js 24、执行干净 `npm ci` 后的重新验证，也不构成真实 Linux 或 Nginx 已实测的声明。

## 3. 使用 preview 做临时验证

`vite preview` **只用于验证构建产物，不用于生产部署，也不替代 Nginx**。在构建机上临时执行：

```bash
npm run preview -- --host 0.0.0.0 --port 3000
```

另开终端检查首页及前端路由，确认 SPA 回退能够访问（无权限路由同样返回页面，由应用内角色边界拦截）：

```bash
curl -I http://127.0.0.1:3000/
curl -I http://127.0.0.1:3000/iterations
curl -I http://127.0.0.1:3000/usage
curl -I 'http://127.0.0.1:3000/assets?open=a1'
curl -I http://127.0.0.1:3000/distribution
```

验证结束后，在运行 preview 的终端按 `Ctrl+C` 停止服务，不要留下 npm、Vite 或 Node 后台进程。

## 4. 外部运行时资源约束

应用运行时不依赖外部字体或 CDN，不需要访问公网字体服务、脚本 CDN、样式 CDN 或图片 CDN。字体使用本地/系统资源，构建后的 JavaScript 和 CSS 随 `dist/` 一起提供。

部署前可检查产物中是否意外引入外部资源引用：

```bash
grep -RInE 'https?://|//fonts\.|@import[[:space:]]+url' dist --include='*.html' --include='*.css' --include='*.js'
```

该命令若输出外部字体或 CDN 地址，应先消除对应运行时依赖再部署；源码映射、注释或包元数据中的普通说明性 URL 也应人工辨别，不能仅凭命令无输出替代浏览器验收。

## 5. Nginx 生产部署与 SPA 回退

将 Linux 构建机生成的 `dist/` 内容部署到 Nginx 静态目录，例如 `/var/www/stellar-loop`。前端使用客户端路由，Nginx 必须将未知路径回退到 `index.html`：

```nginx
server {
    listen 80;
    server_name stellar-loop.intra.example;
    root /var/www/stellar-loop;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

重载 Nginx 后，分别访问 `/`、`/iterations`、`/memory`、`/assets`、`/assets?open=a1`、`/distribution`、`/agent-studio`、`/usage` 和 `/night`，并执行角色及响应式浏览器验收：

- 普通用户访问 `/assets?open=a1` 时不得打开 Owner 的 RD 资产详情；领导打开同一深链时仅显示只读详情。
- 普通用户与领导直接访问无权限路由 `/iterations`、`/distribution` 时，应显示应用内“当前角色无权访问”，不得依赖导航按钮隐藏作为唯一边界。
- 切换角色后，候选与分发弹层不得保留；普通用户不得看到 Owner 的个人 Agent、记忆或 RD 治理数据。

生产环境不要使用 `vite preview` 提供服务。

## 6. 本阶段前端验收清单（功能均为前端 Mock）

完成第 2 节静态命令后，还须通过浏览器实际操作逐项验收。静态测试、ESLint 与构建通过不代表下列项目已经通过；未实际执行的浏览器项目不得标记为完成。

本阶段的个人发布、RD 送审、Admin 审核、版本、回退和审计均为**前端 Mock 数据与交互**。真实上传、SSO、远端 registry、后端审核和服务端并发不在已验证范围内；真实 Linux、Nginx 和屏幕阅读器也未实测。内网 npm registry 的依赖可用性仍须按第 1、2 节在目标环境复验。

### 个人 Skill 与正文草稿：`/assets?open=a3`

- [ ] Owner 通过 `/assets?open=a3` 打开个人 Skill，检查正文、当前版本和历史版本；修改正文并保存草稿，确认草稿与当前已发布版本相互独立。
- [ ] 对正文执行个人发布，确认生成新的当前版本、保留历史版本，并追加对应的发布审计记录。
- [ ] 修改正文后重新打开编辑与预览，确认展示的是当前身份可见的正确正文和草稿，而不是静态假版本或其他用户的正文。

### RD Skill、Admin 审核、回退与审计：`/assets?open=a1`

- [ ] Owner 通过 `/assets?open=a1` 打开 RD Skill，编辑正文、保存草稿并执行 RD 送审；确认送审版本进入审核中，送审前的当前版本仍保持不变。
- [ ] Admin 批准送审时，确认对应版本成为新的当前版本并记录审核审计；重复决定或基础版本已变化时应被拒绝，不得覆盖较新的状态。
- [ ] Admin 驳回送审时，确认必须填写非空原因、原当前版本保持不变，且驳回原因可在审计中追溯。
- [ ] Admin 直写正文时，确认必须填写非空原因；成功后立即生成新的当前版本，并将直写原因写入审计。
- [ ] 对历史版本执行回退，确认历史版本不被篡改，RD 回退按流程生成基于当前版本的新送审版本，而不是直接覆盖当前版本。
- [ ] 分别检查个人发布、RD 送审、Admin 批准、驳回、直写和回退后的版本列表与审计记录，确认操作顺序、版本关联及原因记录一致。

### User 与 Leader 权限边界

- [ ] 普通用户（User）只能查看并编辑自己的个人正文和草稿；不得读取其他用户正文或草稿，也不得通过 `/assets?open=a1` 深链打开 Owner 的 RD 资产详情。
- [ ] 领导（Leader）可以只读查看获授权的正文、版本、下载内容和审计记录；界面不得出现正文编辑、草稿保存、发布、送审、审核、直写或回退等写操作按钮，直接访问深链也不能绕过只读边界。

### 响应式、diff 与键盘操作

- [ ] 在 1440、1024、768 和 375px 宽度下检查相关页面，确认无页面级横向溢出，主要操作与版本内容可访问。
- [ ] 在 **375px** 下分别检查个人 Skill 与 RD Skill 的正文版本 diff，确认新增、删除、保留行及行号可辨认，diff 与操作按钮不造成页面级横向溢出。
- [ ] 使用键盘打开 Dialog，确认焦点进入弹层，Tab 与 Shift+Tab 可在弹层内导航，Escape 在非忙碌状态可关闭弹层，关闭后焦点返回触发控件；忙碌或校验失败时的关闭保护仍有效。
- [ ] 仅使用键盘操作 Tabs，确认 Tab 可进入标签区域、方向键可切换标签，当前标签与焦点状态清晰，切换后正文、版本、diff 和审计面板内容对应正确。

### SPA 连续状态与真实刷新分别验收

- [ ] **SPA 连续状态：**在不刷新页面的同一会话中连续编辑、保存、送审和审核，确认旧预览或旧草稿遇到基础版本冲突时保留本地输入，可基于最新当前版本重新保存；连续写入不丢版本，角色切换不泄露上一身份的数据。
- [ ] **真实刷新重新初始化：**另做真实页面刷新或新标签深链测试，单独记录应用重新初始化后的角色、正文、草稿、版本和弹层状态。不得用 SPA 内连续状态保持宣称真实刷新后仍然保持，也不得把浏览器内存中的 Mock 状态描述为后端持久化。

