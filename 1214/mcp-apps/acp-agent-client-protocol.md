# Agent Client Protocol（ACP，Zed）

> 类型：编辑器／IDE 与编码智能体之间的垂直通信协议  
> 本次核验状态：v1 为稳定实现基础；v2 于 2026-11-20 进入 Preview  
> 资料核验日期：2026-12-13  
> 定位判断：编码智能体领域有明确价值的垂直协议，不是通用 Agent 协作标准。

## 一句话结论

Zed 发起的 Agent Client Protocol 类似“编码智能体领域的 LSP”：让编辑器以一致方式启动、连接和控制不同编码 Agent，同时把文件访问、diff、终端、权限和会话更新表达为统一交互。

## 1. 原始定义

官方将 ACP 描述为 Agent 与 Client 之间的协议：双方可以调用对方暴露的方法，也可以发送不要求响应的通知。Client 通常是代码编辑器、IDE 或其他编码 UI；Agent 通常是使用生成式 AI 自主修改代码的程序，本地通常作为 Client 的子进程运行。

它基于 **JSON-RPC 2.0**，并针对编码 UX 增加会话、权限、diff、终端和文件操作等类型。它可以复用部分 MCP JSON 表达，但 ACP 本身不是 MCP Server。

## 2. 要解决的问题

编码助手不仅需要“发送 prompt 收到文本”，还需要：

- 创建、加载和取消编码会话；
- 把 Agent 的流式更新显示到编辑器；
- 让 Agent 请求读取或写入工作区文件；
- 请求用户批准危险操作；
- 创建终端、等待命令、获取输出或终止进程；
- 展示代码 diff 和工具活动；
- 在不同 Agent 之间复用同一个 IDE 前端。

如果每个编码 Agent 都定义私有插件 API，编辑器需要反复适配。

## 3. 核心交互模型

### 3.1 消息类型

- **Request／Response**：调用方法并返回 `result` 或标准 `error`。
- **Notification**：单向消息，不返回响应。
- 属性名采用 camelCase，discriminator 字符串采用 snake_case。
- `_meta` 可承载自定义数据，下划线前缀方法可用于扩展，初始化时可声明自定义能力。

### 3.2 v1 典型流程

官方 Overview 给出的流程为：

```text
Client → Agent  initialize
Client          按声明完成认证（如需要）
Client → Agent  session/new
                或 session/load（如果支持）

Client → Agent  session/prompt
Agent  → Client session/update（进度、消息和用户可见通知）
Agent  → Client 文件操作、终端或权限请求（如需要）
Client → Agent  session/cancel（如需要）
Agent  → Client session/prompt response，携带 stop reason
```

这是官方的**方法级使用样例**。具体 `params`、能力字段和响应 Schema 应按 v1 Schema 或 SDK 生成类型实现，不能仅凭上述方法名猜测。

### 3.3 额外约束

- 协议中的文件路径必须是绝对路径。
- 行号从 1 开始。
- 文件、终端等能力需要协商；不能假设所有 Agent／Client 都支持。
- Notification 没有成功或失败响应。

## 4. v2 Preview 的重要变化

v2 已可以构建和试验，但截至本次核验仍是 **Preview**，不能写成“ACP 当前只有 v1”，也不能把 v2 当作已稳定版本。

v2 的关键生命周期变化：

- `session/prompt` 响应只确认用户消息已插入，并返回 `messageId`；
- 它不再等待整个 turn 完成后才响应；
- 前台运行状态通过 `session/update` 和 `state_update` 表达。

因此 v1 客户端若直接升级到 v2，必须重新检查“Prompt 请求结束”和“Agent turn 结束”是否被正确区分。

## 5. 传输与部署

- 本地常见方式是编辑器启动 Agent 子进程，通过 **stdio** 交换 JSON-RPC。
- HTTP／WebSocket 远程支持仍在完善，不应默认所有实现均具备一致的远程能力。
- 编辑器掌握用户界面和资源访问控制，Agent 不能绕过 Client 隐式取得所有权限。

## 6. 适用条件

- 你在实现编辑器、编码 UI 或编码 Agent，而非通用业务智能体平台。
- 双方支持相同 ACP 主版本，并完成能力协商。
- Client 能处理双向调用，而不只是向 Agent 单向发请求。
- 文件、终端和权限回调有安全策略。
- 本地进程生命周期、工作目录、认证和会话恢复得到管理。

## 7. 典型场景

- 一个 IDE 用同一 UI 接入多个编码 Agent。
- 编码 Agent 请求读取当前文件、展示 patch，并在用户批准后写入。
- Agent 请求创建终端运行测试，编辑器显示输出并允许用户终止。
- 用户加载以前的编码会话并继续 Prompt。
- 编辑器以一致方式呈现不同 Agent 的工具活动和进度。

## 8. 不适用场景与限制

- **两个业务智能体远程协作**：A2A 更适合。
- **AI 应用仅调用一个外部业务工具**：MCP 更适合。
- **普通聊天前端状态同步**：AG-UI 更贴近。
- **不是通用远程标准**：本地 stdio 子进程是重要设计前提之一。
- **v2 仍是 Preview**：生产系统需要明确锁定 v1 或承担预览迁移成本。
- **权限 UI 不自动等于安全沙箱**：Client 仍需真正实现文件和命令隔离。

## 9. 采用与成熟度判断

ACP 是**垂直于编码客户端的活跃开放协议**，解决了真实的多 Agent 适配问题。它的适用边界比 MCP／A2A 窄，不能用编码编辑器内的采用情况证明它已成为通用智能体通信标准。当前版本选型必须同时考虑 v1 稳定生态与 v2 Preview 的生命周期变化。

## 10. 官方原始资料

- [ACP Introduction](https://agentclientprotocol.com/overview/introduction)
- [v1 Overview 与消息流](https://agentclientprotocol.com/protocol/v1/overview)
- [v1 Schema](https://agentclientprotocol.com/protocol/v1/schema)
- [v2 Schema](https://agentclientprotocol.com/protocol/v2/schema)
- [ACP v2 Preview 公告](https://agentclientprotocol.com/announcements/acp-v2-preview)
- [v2 Migration](https://agentclientprotocol.com/protocol/v2/migration)

不要与 [IBM／BeeAI Agent Communication Protocol](acp-agent-communication-protocol.md) 混淆。
