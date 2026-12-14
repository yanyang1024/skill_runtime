# AG-UI（Agent–User Interaction Protocol）

> 类型：前端与智能体后端之间的双向、事件驱动交互协议  
> 本次核验版本：1.0  
> 资料核验日期：2026-12-13  
> 定位判断：新兴开放交互协议，已有多框架集成，但尚不是所有 Agent 前端的通用默认。

## 一句话结论

AG-UI 负责把一次智能体运行中的消息、工具调用、共享状态、错误和中断等事件传给前端，并把用户输入或恢复信息传回后端。它描述“运行过程怎样流动”，不规定界面应该由哪些组件组成。

## 1. 原始定义

AG-UI 全称 **Agent–User Interaction Protocol**，由 CopilotKit 生态发起。官方将其定义为连接 Agent 后端与用户前端的双向、事件驱动协议。

典型 HTTP 形态是：

1. 前端向 Agent 端点发送 `RunAgentInput`；
2. 后端执行 Agent；
3. 后端返回一串 `BaseEvent`；
4. 前端把事件还原为消息、工具活动、状态、审批和错误 UI；
5. 如果运行以 interrupt 结束，后续请求可通过 `resume` 逐项回应。

## 2. 要解决的问题

直接把任意 Agent 框架接到前端，通常需要自行约定：

- 文本消息的 start／delta／end；
- 工具调用参数如何流式显示，结果怎样关联；
- Agent 状态是完整快照还是增量 patch；
- 多次 Run 与 Thread 如何关联；
- 错误、取消、子智能体和人工审批如何表达；
- 多模态内容和 usage 元数据怎样传递。

AG-UI 用统一事件模型降低前端与具体 Agent 框架的耦合。

## 3. 核心抽象

### 3.1 `RunAgentInput`

官方 Python SDK 类型包含：

| 字段 | 含义 |
|---|---|
| `thread_id` | 会话线程 ID。 |
| `run_id` | 本次运行 ID。 |
| `parent_run_id` | 可选，父 Run ID，用于子智能体等关系。 |
| `state` | 可选，当前 Agent 状态；缺省表示无状态。 |
| `messages` | 会话消息列表。 |
| `tools` | 客户端为本次 Run 提供的工具；后端工具应保留在后端配置中。 |
| `context` | 附加上下文对象列表。 |
| `forwarded_props` | 透传给 Agent 的额外属性。 |
| `resume` | 可选，针对上次 interrupt 的逐项恢复响应。 |

`ResumeEntry` 使用 `interrupt_id`、`status`（`resolved` 或 `cancelled`）、可选 `payload` 和 `metadata`。其中 `payload` 才是用户答案，应按 interrupt 的 `response_schema` 校验；`metadata` 是路由、签名等信封信息。

### 3.2 事件族

- Run：`RUN_STARTED`、`RUN_FINISHED`、`RUN_ERROR`。
- 文本：`TEXT_MESSAGE_START`、`TEXT_MESSAGE_CONTENT`、`TEXT_MESSAGE_END`。
- 工具：`TOOL_CALL_START`、`TOOL_CALL_ARGS`、`TOOL_CALL_END`、`TOOL_CALL_RESULT`。
- 状态：`STATE_SNAPSHOT`、`STATE_DELTA`、`MESSAGES_SNAPSHOT`。
- 1.0 还覆盖子智能体、metadata、多模态工具结果、interrupt 和 usage 等能力。

## 4. 官方使用样例

### 4.1 HTTP 请求体

以下依据官方 `RunAgentInput` 类型整理成最小可读 JSON，采用线上的 camelCase 形式。具体端点路径由服务端应用决定，部分适配器会代填列表或属性。

```http
POST /agent HTTP/1.1
Content-Type: application/json
Accept: text/event-stream

{
  "threadId": "thread-123",
  "runId": "run-456",
  "state": {},
  "messages": [
    {
      "id": "message-789",
      "role": "user",
      "content": "Summarize the current task."
    }
  ],
  "tools": [],
  "context": [],
  "forwardedProps": {}
}
```

这段是**依据官方 SDK 类型整理的请求样例**，不是声称所有 AG-UI 服务都固定在 `/agent`。生产实现还需按所用服务端文档处理认证、SSE／其他传输、错误和断线恢复。

### 4.2 事件序列

官方事件说明中的典型顺序可概括为：

```text
RUN_STARTED
TOOL_CALL_START
TOOL_CALL_RESULT
STATE_DELTA
TEXT_MESSAGE_CONTENT
RUN_FINISHED
```

真实流中通常还会出现工具参数、消息 start／end 和更多 content delta；前端不应只依赖一个 `RUN_FINISHED` 才更新 UI。

## 5. 适用条件

- 后端能输出符合 AG-UI 的事件，或通过框架适配器转换事件。
- 前端能按事件类型和 ID 累积消息、工具调用及状态。
- 双方对 Thread、Run、Message、ToolCall 的生命周期有共同理解。
- 共享状态有明确 Schema；`STATE_DELTA` 的 patch 语义由实现正确处理。
- interrupt／resume 用于审批时，要有持久化、超时、取消和权限校验。

## 6. 典型场景

- 聊天应用实时显示文本生成、搜索进度和工具结果。
- Copilot 类应用在前端和后端之间同步可编辑共享状态。
- Agent 运行到高风险操作时发出 interrupt，等待用户批准或填写信息。
- 多步骤／子智能体任务在 UI 中按 Run 和父子关系展示。
- 同一前端接入多种 Agent 框架，减少每个框架一套事件协议。

## 7. 不适用场景与限制

- **组件树和原生界面描述**：使用 A2UI。
- **独立智能体之间的任务协议**：使用 A2A。
- **模型 API 流式事件**：Open Responses 的 `response.*` 事件是模型 API 层语义。
- **事件不等于持久化**：AG-UI 不替应用决定数据库、消息存储、任务恢复或审计系统。
- **共享状态需要谨慎**：不要默认把敏感后端状态全部同步给浏览器。
- **适配器覆盖不同**：框架适配不代表每种自定义事件或扩展都能无损互操作。

## 8. 与相邻协议的组合

```text
AG-UI：Run、Message、ToolCall、State、Interrupt 怎样传输
  └── 可承载或衔接 A2UI：某个 Surface 应画哪些组件和数据

后端 Agent
  ├── MCP：调用工具和资源
  ├── A2A：委托独立远程智能体
  └── Open Responses：调用模型提供方
```

因此，“支持 AG-UI”并不自动意味着“支持 A2UI／MCP／A2A”。

## 9. 采用与成熟度判断

AG-UI 已发布稳定 1.0 规范并具备多框架集成，属于**新兴开放交互协议**。它适合有复杂 Agent UX 的应用，但不应把 CopilotKit 生态的活跃程度直接等同于整个行业普遍采用。选型应验证目标框架适配器、事件覆盖、interrupt 语义和版本。

## 10. 官方原始资料

- [AG-UI Introduction](https://docs.ag-ui.com/introduction)
- [Architecture](https://docs.ag-ui.com/concepts/architecture)
- [Events](https://docs.ag-ui.com/concepts/events)
- [Python Core Types / RunAgentInput](https://docs.ag-ui.com/sdk/python/core/types)
- [AG-UI 1.0 发布公告](https://www.copilotkit.ai/blog/ag-ui-1.0)

相关项目：[A2UI](a2ui.md)、[A2A](a2a.md)、[Open Responses](open-responses.md)。
