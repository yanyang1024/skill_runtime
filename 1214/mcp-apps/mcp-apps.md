# MCP Apps

> 类型：MCP 的官方交互式 HTML UI 扩展  
> 扩展 ID：`io.modelcontextprotocol/ui`  
> 稳定规范版本：2026-01-26  
> 资料核验日期：2026-12-13  
> 定位判断：规范稳定的官方可选扩展；是否可用取决于具体 Host。

## 一句话结论

MCP Apps 允许 MCP Server 给工具关联一个 `ui://` HTML 资源，由 Host 在沙箱 iframe 中渲染；View 通过 `postMessage` 上的 JSON-RPC 与 Host 通信。不支持该扩展的 Host 应退化为普通工具结果。

## 1. 原始定义

MCP Apps 是 MCP 的首个官方扩展之一，目标是在 MCP 工具结果之上提供交互式界面。它把界面作为资源纳入 MCP：

- URI 使用 `ui://`；
- MIME 类型为 `text/html;profile=mcp-app`；
- Tool 的 `_meta.ui.resourceUri` 关联 UI 资源；
- Host 负责渲染 sandboxed iframe；
- View 不直接拥有 Host 权限，而是通过受控消息与 Host 交互。

它不是另起一个与 MCP 并列的协议，而是 `io.modelcontextprotocol/ui` 扩展。

## 2. 要解决的问题

普通工具结果适合文本和结构化数据，但以下交互往往不够：

- 数据可视化和可交互图表；
- 多步配置面板；
- 文件、行程、商品等可视选择；
- 在工具上下文中显示自定义预览和编辑界面。

MCP Apps 在保留 MCP 工具调用的同时，让 Server 提供一个受限 HTML UI，而不要求所有 Host 实现相同的前端业务代码。

## 3. 核心工作流程

```text
MCP Server
  ├── 注册 Tool，并在 metadata 中指向 ui:// 资源
  └── 提供 text/html;profile=mcp-app 的 HTML Resource
          │
          ▼
MCP Host 调用 Tool，发现 UI metadata
  ├── 支持 Apps → 在 sandboxed iframe 加载 Resource
  │                 └── View ↔ Host：postMessage + JSON-RPC
  └── 不支持 Apps → 显示普通文本／结构化 Tool Result
```

View 与 Host 的 Apps 握手使用：

- `ui/initialize`
- `ui/notifications/initialized`

不要把旧传输示例里的普通 `initialize` 当作 View 的 Apps 握手。

## 4. 官方使用样例的核心结构

官方 React Server 示例使用：

```ts
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE
} from "@modelcontextprotocol/ext-apps/server";
```

其中 Tool 关联 UI 的关键 metadata 形态为：

```json
{
  "_meta": {
    "ui": {
      "resourceUri": "ui://example-app/main.html"
    }
  }
}
```

Resource 的内容契约可概括为：

```json
{
  "uri": "ui://example-app/main.html",
  "mimeType": "text/html;profile=mcp-app",
  "text": "<!doctype html><html>...</html>"
}
```

这两个 JSON 片段是依据官方规范整理的**核心字段示意**，不是完整的 `registerAppTool`／`registerAppResource` 函数签名。完整可运行代码应直接参考官方 `basic-server-react/server.ts`，因为 SDK helper 的参数和传输初始化会随版本调整。

## 5. 安全模型

- UI 运行在 sandboxed iframe，而非与 Host 同权限执行。
- View 与 Host 的通信是 JSON-RPC over `postMessage`。
- CSP 默认拒绝外部连接。
- 如需访问外部服务或资源，必须声明相应 `connectDomains`、`resourceDomains` 等权限。
- Host 仍需校验消息来源、工具权限、域名和用户操作。

沙箱降低风险，但不代表可以信任任意 HTML、外部 URL 或工具返回数据。

## 6. 适用条件

- 已经使用 MCP，并且 Server 确实需要提供交互式 UI。
- 目标 Host 明确支持 `io.modelcontextprotocol/ui`。
- Server 能提供 HTML Resource，并处理 Tool 与 UI 的数据关联。
- UI 在无扩展支持的 Host 上仍有可读、可用的降级结果。
- 外部网络、资源加载、用户授权和敏感数据经过 CSP 与 Host 策略审查。

## 7. 典型场景

- MCP 数据分析工具返回可交互图表。
- 旅行工具展示可筛选行程或座位面板。
- 设计工具提供预览和局部编辑界面。
- 内部业务工具用表单收集结构化确认，再提交操作。
- 同一个 MCP 工具在支持的 Host 中显示 UI，在其他 Host 中显示 JSON／文本。

## 8. 不适用场景与限制

- **宿主不支持扩展**：只能使用降级结果，不能假定 UI 一定出现。
- **跨多个前端原生组件渲染**：A2UI 的声明式 Catalog 更匹配。
- **完整 Agent Run 事件同步**：AG-UI 负责另一层。
- **不是任意远程代码执行许可**：CSP、iframe 和 Host 权限仍限制 View。
- **UI 与 Tool 必须共同设计**：如果只有 HTML 没有可理解工具结果，降级 Host 的体验会很差。
- **SDK 示例需看版本**：不要把核心 MCP 的旧握手教程与 Apps 的 `ui/initialize` 混在一起。

## 9. 采用与成熟度判断

2026-01-26 规范已稳定，官方公告列出 ChatGPT、Claude、Goose、VS Code 等支持环境，说明它不是只有个人提案。但它仍是**可选扩展**：Host 覆盖、扩展版本和具体能力必须逐个确认，不能由“支持 MCP”推断“支持 MCP Apps”。

## 10. 官方原始资料

- [MCP Apps 扩展仓库](https://github.com/modelcontextprotocol/ext-apps)
- [2026-01-26 Apps Specification](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx)
- [官方 basic-server-react 示例](https://github.com/modelcontextprotocol/ext-apps/blob/main/examples/basic-server-react/server.ts)
- [MCP Apps 发布公告](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/)

基础协议见 [MCP](mcp.md)；声明式组件方案见 [A2UI](a2ui.md)。
