# A2UI

> 类型：面向生成式、流式动态界面的声明式 UI 数据协议与框架  
> 本次核验版本：1.0，Status: Current  
> 资料核验日期：2026-12-13  
> 定位判断：新兴生成式 UI 开放规范；技术边界清晰，但采用面不能与 MCP 等同。

## 一句话结论

A2UI 让智能体告诉客户端“用哪些受允许的组件、以什么结构、绑定哪些数据来画界面”，而不是把任意 HTML／JavaScript 发给客户端执行。它关注**界面描述**，不负责完整的智能体运行事件流。

## 1. 原始定义

官方将 A2UI 描述为用于流式动态 UI 的 JSON 协议和生成式 UI 框架。智能体生成组件树和数据绑定，客户端 Renderer 根据共同约定的 Catalog，把描述映射为原生或应用内组件。

这个设计的核心安全与可移植性假设是：

- 传输的是经过 Schema 约束的 UI 数据，而不是任意可执行代码；
- 智能体只能请求 Catalog 中存在的组件和函数；
- 最终组件样式、交互能力、可访问性和平台行为由客户端掌握。

## 2. 要解决的问题

传统聊天只能返回文本或 Markdown，而很多任务更适合：

- 可填写的表单；
- 可选择的卡片或列表；
- 实时更新的数据视图；
- 根据后端结果逐步构建的界面。

直接让模型生成 React、HTML 或 JavaScript 会带来执行安全、品牌一致性、跨平台和 Schema 漂移问题。A2UI 把生成范围限制在客户端明确允许的组件目录内。

## 3. 核心抽象

| 抽象／消息 | 作用 |
|---|---|
| Surface | 一块可独立创建、更新和删除的 UI 表面。 |
| Catalog | 客户端与智能体共同遵守的组件、函数、Schema 和提示说明契约。 |
| `createSurface` | 创建 UI，给出组件、初始数据和 Catalog。 |
| `updateComponents` | 增量更新组件树。 |
| `updateDataModel` | 更新数据模型，不必重建整棵树。 |
| `deleteSurface` | 删除界面。 |
| `callRendererFunction` | Agent 请求 Renderer 执行 Catalog 中允许的函数。 |
| `callAgentFunction` | Renderer 请求 Agent 执行约定函数。 |
| 对应 response 消息 | 完成双向函数 RPC。 |

v1 使用 `@path` 做动态数据绑定，使用 `@call` 表达调用。A2UI 本身传输无关，可承载于 AG-UI、A2A、MCP、SSE 或 WebSocket 等环境。

## 4. 官方使用样例

以下官方 v1 示例创建一个用户资料卡片 Surface：

```json
{
  "version": "1.0",
  "createSurface": {
    "surfaceId": "user_profile_card",
    "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
    "sendDataModel": true,
    "components": [
      {
        "id": "root",
        "component": "Column",
        "children": ["user_name"]
      },
      {
        "id": "user_name",
        "component": "Text",
        "text": {"@path": "/name"}
      }
    ],
    "dataModel": {
      "name": "John Doe"
    }
  }
}
```

这里有两个关键边界：

1. `Column` 和 `Text` 并非任意模型虚构组件，而由指定 Catalog 定义。
2. `text` 不必每次作为固定字符串重发；`@path` 让它绑定到数据模型的 `/name`。

后续可以只发送 `updateDataModel` 改变名字，也可以增量增加其他组件。

## 5. 适用条件

- 客户端有 A2UI Renderer，并能解析所选版本的 Catalog。
- 智能体和 Renderer 对 `catalogId`、组件属性、函数和绑定语义达成一致。
- 产品希望保留原生组件、设计系统和交互控制，而不是直接执行模型生成代码。
- 能处理 Surface 生命周期、增量消息顺序、函数响应和错误。
- 需要跨传输复用时，外层协议可以可靠承载 JSON 消息。

## 6. 典型场景

- 旅行智能体逐步生成目的地卡片、日期选择器和报价列表。
- 数据智能体用受控组件展示筛选器、表格和图表。
- 客服智能体生成退款表单，最终提交仍由客户端业务函数处理。
- 同一 Agent UI 描述分别渲染为 Web、移动端或桌面原生组件。
- AG-UI 传输运行事件，同时承载 A2UI 作为更结构化的活动／界面内容。

## 7. 不适用场景与限制

- **只需 Markdown 文本**：引入组件 Catalog 和 Renderer 是额外复杂度。
- **完全自由、一次性的网页生成**：A2UI 的优势恰是受控，而非任意代码生成。
- **工具结果只需一个完整 HTML 沙箱面板**：MCP Apps 可能更直接。
- **运行状态、工具调用、审批事件同步**：这是 AG-UI 等外层协议的职责。
- **跨端一致并非自动获得**：不同 Catalog、组件能力和样式仍会导致差异。
- **函数调用需要安全治理**：即使函数在 Catalog 中，也仍需权限、参数校验和用户确认。

## 8. 与 AG-UI、MCP Apps 的差别

| 项目 | 主要回答的问题 | 输出 |
|---|---|---|
| A2UI | 界面由哪些组件和数据组成？ | 声明式 Surface／组件／绑定消息 |
| AG-UI | 一次 Agent Run 的消息、工具、状态和中断怎样流动？ | 双向事件流 |
| MCP Apps | MCP 工具怎样把交互式 HTML 面板交给宿主？ | `ui://` HTML 资源与沙箱 iframe 通信 |

它们可组合，不是同层三选一。

## 9. 采用与成熟度判断

A2UI 已有 Current 的 1.0 规范、Catalog 和客户端指南，属于**新兴但明确可实现的开放项目**。其规范成熟度不等于普遍采用：选型前应验证目标 Renderer、框架集成和 Catalog 支持，并避免把 v0.9 示例混入 v1。

## 10. 官方原始资料

- [A2UI 官方仓库](https://github.com/a2ui-project/a2ui)
- [A2UI 1.0 Specification](https://a2ui.org/specification/v1.0-a2ui/)
- [Messages 概念](https://a2ui.org/concepts/messages/)
- [Catalogs 概念](https://a2ui.org/concepts/catalogs/)
- [Client Setup Guide](https://a2ui.org/guides/client-setup/)

相关项目：[AG-UI](ag-ui.md)、[MCP Apps](mcp-apps.md)。
