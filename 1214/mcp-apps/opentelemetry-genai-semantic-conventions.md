# OpenTelemetry GenAI Semantic Conventions

> 类型：生成式 AI 遥测数据的命名与结构约定  
> 是否运行时通信协议：否  
> 本次核验状态：所涉 GenAI Agent／Client 文档均标为 Development  
> 资料核验日期：2026-12-13  
> 定位判断：OpenTelemetry 基础生态成熟，但 GenAI 具体字段仍在演进，实施必须锁版本并准备迁移。

## 一句话结论

OpenTelemetry GenAI Semantic Conventions 让不同 SDK、框架和模型提供方用一致的 Span、Metric、Event 与属性记录模型调用、Agent 调用、规划和工具执行；它不规定 Agent 如何通信，也不执行工具。

## 1. 原始定义与仓库迁移

官方 Agent Span 文档说明，这些语义约定覆盖远程服务和本地框架中的 GenAI Agent 及框架操作，并扩展、覆盖通用 GenAI Span 约定。

GenAI 语义约定已从主 `semantic-conventions` 仓库迁到独立仓库：

- 新仓库：`open-telemetry/semantic-conventions-genai`
- 旧 opentelemetry.io 对应页面标注 **Moved**，不再作为维护入口。

引用资料时应使用新仓库，不要只依赖旧网页快照。

## 2. 要解决的问题

如果每个框架自行命名遥测数据，同一个业务调用可能出现：

- `llm.call`、`model_request`、`chat` 等不同 Span 名；
- 输入／输出 token 字段名称和单位不一致；
- Agent 调用与工具调用无法建立统一层级；
- 错误、首 token 延迟和总耗时难以跨厂商比较；
- 可观测性后端无法复用统一 dashboard 和告警。

Semantic Conventions 统一的是“观测数据的语言”。实际数据仍通过 OpenTelemetry API、SDK、Collector 和后端系统采集处理。

## 3. 核心 Span 抽象

| 抽象 | `gen_ai.operation.name`／名称形态 | 典型 Span Kind | 用途 |
|---|---|---|---|
| Create Agent | `create_agent` | CLIENT | 创建通常由远程服务托管的 Agent。 |
| Invoke Agent Client | `invoke_agent` 等客户端调用约定 | CLIENT | 调用进程外或远程 Agent 服务。 |
| Invoke Agent Internal | `invoke_agent`、`invoke_workflow` 或 `invoke_{framework_entrypoint}` | INTERNAL | 进程内 Agent、Workflow 或框架入口。 |
| Plan | `plan` | INTERNAL | 可可靠识别的计划／任务分解阶段。 |
| Execute Tool | `execute_tool` | 依调用位置而定 | 执行工具，并记录工具名、调用 ID、类型等。 |

### 3.1 Agent 与 Workflow 的区分

官方当前约定建议：

- LLM 通过工具调用驱动控制流时，使用 `invoke_agent`；
- 应用自己定义控制流时，使用 `invoke_workflow`；
- 框架入口本身不是 Agent 或 Workflow 时，可用 `invoke_{framework_entrypoint}`。

纯内部实现细节不应机械地再生成一个入口 Span；应用显式定义的嵌套 Workflow 则可能有观测价值。

### 3.2 常用属性

- `gen_ai.operation.name`
- `gen_ai.provider.name`
- `gen_ai.agent.id`
- `gen_ai.agent.name`
- `gen_ai.agent.version`
- `gen_ai.conversation.id`
- `gen_ai.request.model`
- `gen_ai.usage.input_tokens`
- `gen_ai.usage.output_tokens`
- `gen_ai.response.finish_reasons`
- `gen_ai.tool.name`
- `gen_ai.tool.call.id`
- `error.type`

`gen_ai.agent.name` 要求低基数；不应把每次实例 ID、框架默认类型名或 `StateGraph` 等泛化名称默认写入。`gen_ai.conversation.id` 也不应为了“有值”而随意新生成 UUID 或用 Trace ID 代替。

## 4. 指标

本次核验的官方指标文档包含：

- `gen_ai.client.operation.duration`
- `gen_ai.client.token.usage`
- `gen_ai.server.time_to_first_token`
- `gen_ai.invoke_agent.duration`
- `gen_ai.invoke_agent.inference_calls`
- `gen_ai.invoke_agent.tool_calls`

这些指标可用于总延迟、token 消耗、流式首 token 延迟、每次 Agent 调用的模型推理次数和工具调用次数等分析。具体单位、属性和适用条件以对应版本文档为准。

## 5. 官方非规范性调用样例

官方 `examples-agent-calls.md` 给出一个 `root_agent` 通过 Agent Tool 调用 `weather_specialist`，待其返回后继续执行的例子。以下是保留核心字段的缩减版：

```text
invoke_agent root_agent                    [INTERNAL]
  gen_ai.operation.name = invoke_agent
  gen_ai.agent.name     = root_agent
  gen_ai.request.model  = gemini-2.0-flash
  │
  └── execute_tool weather_specialist      [INTERNAL]
      gen_ai.operation.name        = execute_tool
      gen_ai.agent.name            = root_agent
      gen_ai.tool.name             = weather_specialist
      gen_ai.tool.type             = function
      gen_ai.tool.call.id          = call_weather_1
      gen_ai.transfer.mode         = return_to_caller
      gen_ai.transfer.target.name  = weather_specialist
      │
      └── invoke_agent weather_specialist  [INTERNAL]
          gen_ai.operation.name = invoke_agent
          gen_ai.agent.name     = weather_specialist
          gen_ai.request.model  = gemini-2.0-flash
```

官方还给出“pass_control”例子：外层 `invoke_workflow sequential-agents` 下，`agent-a` 与 `agent-b` 是兄弟步骤，transfer tool 只选择下一 Agent，不负责直接调用它。这说明 Span 层级应反映真实执行关系，而不是看到“handoff”就固定套一种树形结构。

## 6. 适用条件

- 应用或框架使用 OpenTelemetry 埋点，或你愿意添加相应 Processor／Instrumentation。
- 团队固定一个 GenAI semantic conventions 版本或 commit。
- 后端能够接收 OTLP／相应 OTel 数据并理解这些字段。
- 对低基数、采样、错误记录和敏感内容有配置策略。
- 对 Development 字段的变化有升级测试和 dashboard 迁移能力。

## 7. 典型场景

- 比较不同模型提供方的延迟、token 和错误率。
- 追踪一个 Agent 运行中每次模型调用和工具调用。
- 分析多智能体 handoff 是否造成额外跳数、延迟或循环。
- 统计一次用户任务包含多少 inference calls 和 tool calls。
- 跨 LangChain、LangGraph、CrewAI、Agent Framework 等实现统一监控。

## 8. 隐私、安全与成本限制

`gen_ai.input.messages`、`gen_ai.output.messages`、系统指令和工具定义等属于 **Opt-In** 内容，可能包含：

- 用户 PII、商业秘密和凭据；
- 工具参数、检索结果和模型输出中的敏感信息；
- 外部存储 URI 中的 bucket、tenant、object 等元数据。

默认应优先采集低基数元数据和指标；内容采集需要显式策略、过滤、截断、访问控制与保留周期。外部内容引用 URI 不应嵌入签名凭据。

## 9. 不适用场景与限制

- **不是 Agent RPC**：不会替代 MCP、A2A、AG-UI。
- **不是自动 instrumentation 保证**：规范存在不代表所用 SDK 已实现相同字段。
- **Development 状态是真实风险**：Span 名、属性、指标和 requirement level 可能变化。
- **高基数风险**：Agent 名、会话 ID 和工具参数不能直接无约束进入所有指标 label。
- **嵌套层级需要语义判断**：不能把每次内部函数调用都误标成用户可见 Agent。

## 10. 采用与成熟度判断

OpenTelemetry 本身是广泛采用的观测生态，但**不能由此推断 GenAI Semantic Conventions 已全部稳定**。当前 Agent、Client Invocation、GenAI Spans 和 Metrics 关键文档标为 Development，合理策略是：可以使用，但必须锁版本、记录字段来源、测试升级，并避免把未稳定字段当作永久数据契约。

## 11. 官方原始资料

- [新主仓库：semantic-conventions-genai](https://github.com/open-telemetry/semantic-conventions-genai)
- [GenAI Agent and Framework Spans](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-agent-spans.md)
- [Client Agent Invocations](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-invoke-agent.md)
- [GenAI Spans](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md)
- [GenAI Metrics](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-metrics.md)
- [官方 Agent Call Examples（非规范性）](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/non-normative/examples-agent-calls.md)

横切关联：[MCP](mcp.md)、[A2A](a2a.md)、[AG-UI](ag-ui.md)。
