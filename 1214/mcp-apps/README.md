# 智能体与 LLM 应用层协议：原始资料、场景与成熟度

> 资料核验日期：2026-12-13  
> 范围：MCP、A2A、A2UI、AG-UI、两种 ACP、Agent Skills、OpenTelemetry GenAI Semantic Conventions，以及容易与它们一起讨论的 MCP Apps、AGENTS.md、Agent Plugins、Open Responses、Interoperable Context、WebMCP、ANP。

## 阅读结论

这些项目不在同一个层次，不能简单用“谁取代谁”来理解：

- **调用模型**：Open Responses 统一不同模型提供方的请求、输出项、工具调用和流式事件。
- **连接工具与上下文**：MCP 让 AI 应用发现并调用外部工具、资源和提示。
- **连接独立智能体**：A2A 让不同框架、厂商或组织的智能体交换消息、任务和产物。
- **连接智能体与前端**：AG-UI 传递运行、消息、工具调用、状态和中断事件。
- **描述界面**：A2UI 描述“应该渲染什么组件和数据”；MCP Apps 则把沙箱化 HTML UI 作为 MCP 扩展交付。
- **连接编辑器与编码智能体**：Zed 的 Agent Client Protocol 是垂直于 IDE／编码助手的协议。
- **复用指令和能力**：Agent Skills、AGENTS.md、Agent Plugins 是文件或包格式，不是网络通信协议。
- **观测**：OpenTelemetry GenAI Semantic Conventions 规定遥测数据如何命名，不负责智能体之间通信。
- **浏览器内工具**：WebMCP 是网页向浏览器内智能体暴露工具的 JavaScript API 草案。
- **去中心化身份与发现**：ANP 是围绕 DID、HTTP、DNS、发现和消息的一组独立协议。
- **Interoperable Context**：目前是互操作承诺与工作组倡议，不是可编码实现的协议。

## 成熟度口径

本文把“规范是否稳定”和“业界是否普遍采用”分开判断：

| 判断 | 含义 |
|---|---|
| 事实标准之一 | 多个重要厂商、客户端和框架实际支持，集成时经常被优先考虑；不代表唯一标准。 |
| 领先开放标准 | 有明确开放规范、治理与生产采用，但覆盖范围或实际采用面尚不足以称为普遍默认。 |
| 新兴开放项目 | 已有规范与实现，仍需验证跨厂商一致性、版本演进和长期生态。 |
| 垂直协议 | 在特定产品边界内有价值，不应外推成通用智能体协议。 |
| 草案／倡议 | 可能尚无稳定接口，或根本没有 wire format；不能按成熟协议采购或设计。 |
| 历史项目 | 已归档、合并或停止独立演进，主要用于理解历史资料。 |

基金会托管表示治理中立性有所增强，**不等同于**已被 ISO、W3C、IETF 等标准组织正式发布；“版本 1.0”也不自动等于广泛采用。

## 总览比较

| 项目 | 连接边界／交付物 | 网络通信协议？ | 本次核验的规范状态 | 采用判断与默认建议 |
|---|---|---:|---|---|
| [MCP](mcp.md) | AI 应用 ↔ 工具、资源、提示 | 是 | 2026-07-28 | 工具／上下文连接层事实标准之一；优先评估。 |
| [A2A](a2a.md) | 独立智能体 ↔ 独立智能体 | 是 | 1.0.0 | 领先开放标准；跨框架、跨组织协作优先评估。 |
| [A2UI](a2ui.md) | 智能体 → 客户端受控组件树与数据 | 是，但传输无关 | 1.0，Current | 新兴生成式 UI 规范；需要声明式原生 UI 时采用。 |
| [AG-UI](ag-ui.md) | 前端 ↔ 智能体后端的事件流 | 是 | 1.0 | 新兴交互协议；复杂聊天、状态同步和人机协作适用。 |
| [ACP：Agent Client Protocol](acp-agent-client-protocol.md) | 编辑器／IDE ↔ 编码智能体 | 是 | v1 稳定；v2 Preview | 垂直协议；编码客户端适配时采用。 |
| [ACP：Agent Communication Protocol](acp-agent-communication-protocol.md) | 通用智能体 REST 调用 | 是 | 已并入 A2A | 历史项目；新项目不要另起一套 ACP。 |
| [Agent Skills](agent-skills.md) | 可发现的指令、脚本与资源目录 | 否 | 活跃开放格式 | 适合复用专业知识；不是远程调用标准。 |
| [OpenTelemetry GenAI](opentelemetry-genai-semantic-conventions.md) | 模型、智能体、工具的 Traces／Metrics／Events | 否 | GenAI 具体约定为 Development | OTel 基础成熟，但 GenAI 字段须锁版本、准备迁移。 |
| [MCP Apps](mcp-apps.md) | MCP Server → 宿主的沙箱 HTML UI | 是，MCP 扩展 | 2026-01-26 稳定 | 官方可选扩展；先检查宿主支持。 |
| [AGENTS.md](agents-md.md) | 仓库内的智能体项目指令 | 否 | 开放约定 | 简单实用的事实性格式；不构成运行时协议。 |
| [Agent Plugins](agent-plugins.md) | Skills、MCP Server 和客户端扩展的可移植包 | 否 | 1.0.0 | 很新的打包格式；适合验证，不宜假定全客户端兼容。 |
| [Open Responses](open-responses.md) | 应用 ↔ 多提供方模型 API | 是 | 活跃开放规范 | 新兴模型 API 规范；适合多提供方抽象与网关。 |
| [Interoperable Context](interoperable-context.md) | 跨平台复用知识、指令和产物的共同承诺 | 否 | 倡议，无 wire format | 不能当作技术规范或采购兼容认证。 |
| [WebMCP](webmcp.md) | 网页 → 浏览器内／授权帧内智能体 | 浏览器 API，非独立网络协议 | Community Group 草案 | 早期实现；适合原型，不能视为跨浏览器正式标准。 |
| [ANP](anp.md) | 去中心化身份、发现、认证与消息 | 是，协议套件 | 多份 1.2 Released，部分 Draft | 独立新兴生态；跨厂商采用证据有限。 |

## 一个应用中如何组合

```text
用户／浏览器前端
    │
    │ AG-UI：运行、消息、工具、状态、中断事件
    ▼
智能体应用／编排层
    ├── Open Responses → 不同模型提供方
    ├── MCP → 数据库、SaaS、文件、内部工具
    │     └── MCP Apps（可选）→ 沙箱 HTML 工具界面
    ├── A2A → 其他独立智能体／外部组织智能体
    └── AG-UI → 前端；A2UI 消息可承载在合适的传输中 → 受控组件 UI

Agent Skills + AGENTS.md + Agent Plugins
    └── 提供可复用指令、脚本、资源和打包方式

OpenTelemetry GenAI Semantic Conventions
    └── 横切记录模型调用、智能体调用、工具执行、token、延迟与错误
```

这些项目并不强制一起使用。例如，一个简单内部助手可以只用 MCP；一个单进程 LangGraph 应用没有必要为了“多智能体”名义额外部署 A2A；一个普通聊天 UI 也未必需要 A2UI。

## 按需求选择

1. **只是让模型调用数据库、搜索或内部 API**：先看 MCP，不必先引入 A2A。
2. **要把任务委托给独立部署、内部实现不透明的另一个智能体**：A2A 更匹配。
3. **要显示 token、工具进度、共享状态、审批和中断**：AG-UI 解决前端事件流；A2UI 不负责这些运行语义。
4. **要智能体生成表单、卡片、 dashboard 等界面，并由客户端原生组件渲染**：评估 A2UI。
5. **已经使用 MCP，只想给某个工具附带交互式 HTML 面板**：评估 MCP Apps。
6. **要换模型而不改请求和流式处理逻辑**：评估 Open Responses，但要核对提供方扩展和兼容范围。
7. **要统一复用团队操作流程**：使用 Agent Skills；要统一仓库工作守则，使用 AGENTS.md。
8. **要跨语言、跨厂商观测模型和智能体调用**：使用 OTel GenAI 约定，并固定所依赖的 commit／release。
9. **要编辑器接入不同编码智能体**：看 Agent Client Protocol，而不是 IBM 已归档的 Agent Communication Protocol。
10. **要让网页在当前登录态和标签页上下文中向浏览器智能体暴露功能**：关注 WebMCP，但为 API 变化准备适配层。

## 易混淆与过时资料

- **两种 ACP 完全不同**：Zed 的 Agent Client Protocol 面向编辑器；IBM／BeeAI 的 Agent Communication Protocol 已于 2025-08-29 宣布并入 A2A。
- **AG-UI 不等于 A2UI**：前者是事件传输和运行语义，后者是 UI 组件与数据描述。
- **MCP 旧教程很多**：2026-07-28 版核心已转向无状态、自包含请求；旧 `initialize`／`initialized`、`Mcp-Session-Id`、旧 HTTP+SSE 教程不能直接当现行规范。
- **A2A v0.3 与 v1 不同**：v1 的状态枚举、HTTP binding 和版本头有变化；不能混用示例。
- **A2UI v0.9 与 v1 不同**：本文使用 v1 的 `createSurface` 等消息和 `@path` 绑定。
- **WebMCP 新旧 API 不同**：当前资料使用 `document.modelContext.registerTool()`；旧文章的 `navigator.modelContext`、`provideContext()` 不应照搬。
- **OpenTelemetry 文档已迁移**：GenAI 约定的新主仓库是 `open-telemetry/semantic-conventions-genai`，旧网站页标注 Moved。
- **Open Responses 同名仓库**：规范组织是 `openresponses/openresponses`；名称相近的其他自托管实现不是本项目的规范来源。
- **SKILLS 通常指 Agent Skills**：它是一种目录格式，不是某次 HTTP 调用的协议名称。

## 文档索引与内容说明

每份分协议文档均包括：原始定义、要解决的问题、核心抽象或流程、官方示例或明确标注的精简示例、适用条件、典型场景、限制，以及采用与成熟度判断。

1. [MCP](mcp.md)
2. [A2A](a2a.md)
3. [A2UI](a2ui.md)
4. [AG-UI](ag-ui.md)
5. [ACP：Agent Client Protocol](acp-agent-client-protocol.md)
6. [ACP：Agent Communication Protocol](acp-agent-communication-protocol.md)
7. [Agent Skills](agent-skills.md)
8. [OpenTelemetry GenAI Semantic Conventions](opentelemetry-genai-semantic-conventions.md)
9. [MCP Apps](mcp-apps.md)
10. [AGENTS.md](agents-md.md)
11. [Agent Plugins](agent-plugins.md)
12. [Open Responses](open-responses.md)
13. [Interoperable Context](interoperable-context.md)
14. [WebMCP](webmcp.md)
15. [ANP](anp.md)

## 资料使用边界

- 规范状态、示例和实现状态以各项目官方规范、官方文档、官方仓库和官方公告为主。
- 采用数量和支持组织数量若来自项目方或基金会，会明确标为“官方自报”，不视为独立市场审计。
- 本文没有声称逐一验证所有第三方客户端的实际兼容性；落地时仍需检查具体版本、传输、认证和可选扩展。
- 文中的“官方原文”表示代码或短引直接来自所列官方资料；“依据规范整理”表示为突出核心语义做了删减或字段组合，应以链接中的完整 Schema 为最终依据。
