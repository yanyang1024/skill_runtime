# Open Responses

> 类型：基于 OpenAI Responses API 的多提供方 LLM 接口开放规范  
> 端点核心：`POST /v1/responses`  
> 资料核验日期：2026-12-13  
> 定位判断：已有真实规范和实现的新兴开放项目，尚不能称为全行业普遍标准。

## 一句话结论

Open Responses 统一应用调用不同模型提供方时的请求、输出 Items、工具调用、状态机和语义流式事件。它位于“应用 ↔ 模型 API”层，不替代 MCP 的工具连接、A2A 的独立 Agent 协作或 AG-UI 的前端事件流。

## 1. 原始定义

官方规范原文：

> “Open Responses is an open-source specification and ecosystem for building multi-provider, interoperable LLM interfaces based on the OpenAI Responses API.”

项目定义共享 Schema、客户端库和工具层，让开发者以一致方式调用语言模型、接收流式结果并组合 agentic workflows。

2026-10-22，Open Responses 由 OpenAI 贡献给 AAIF。规范组织与仓库是 `openresponses/openresponses`；不要误用名称相近的其他自托管实现作为规范来源。

## 2. 要解决的问题

不同模型 API 虽已收敛到消息、工具和多模态等概念，但具体表达仍不同：

- 请求字段和消息内容结构不同；
- 工具调用与工具结果对象不同；
- 文本流可能是裸 delta，也可能是丰富事件；
- 推理、提供方托管工具和响应状态难以统一；
- 多提供方路由、评测和日志需要反复转换。

Open Responses 的目标是一次描述输入输出，在兼容提供方之间复用 agent loop 和流式处理逻辑。

## 3. 核心抽象

### 3.1 Items → Items

**Item** 是上下文的基本单元，可以表示消息、工具调用、工具结果或推理状态。Item 既可以作为输入，也可以作为输出。

通用 Item 具有多态 `type` 和生命周期状态，例如：

- `in_progress`
- `incomplete`
- `completed`

Item 有状态机不代表一定被服务端持久化；持久化是单独问题。

### 3.2 语义流式事件

Open Responses 不只传原始文本 delta，而传有意义的状态或内容变化：

- `response.in_progress`
- `response.output_item.added`
- `response.content_part.added`
- `response.output_text.delta`
- `response.output_text.done`
- `response.content_part.done`
- `response.output_item.done`
- `response.completed`
- `response.failed`
- `response.incomplete`

HTTP 流式响应使用 `text/event-stream`。流必须以 `response.completed`、`response.failed` 或 `response.incomplete` 之一结束；之后可以出现字面量 `[DONE]`，客户端也必须接受没有 `[DONE]` 的合法结束。

### 3.3 工具与续接

- **Externally hosted tools**：函数或外部系统由开发者侧执行，模型输出调用，开发者再把结果送回。
- **Internally hosted tools**：由模型提供方内部执行，例如托管搜索。
- `previous_response_id`：在已有响应的输入和输出之后追加新 Items，避免重发完整 transcript。
- `tool_choice`：控制自动、禁止、必须或指定工具。
- `allowed_tools`：在不改变可见 `tools` 全集的情况下限制实际允许调用的子集。
- `truncation`：选择自动压缩上下文还是超限硬失败。

## 4. 官方规范使用样例

### 4.1 最小 HTTP 请求

以下依据官方请求构造示例与 HTTP 规范整理：

```bash
curl https://provider.example.com/v1/responses \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-openresponses-1",
    "input": "Explain semantic events in one sentence.",
    "max_output_tokens": 512
  }'
```

官方 JavaScript 构造器的核心也正是：

```js
function buildRequest(endpoint, model, prompt) {
  return {
    url: endpoint,
    body: {
      model,
      input: prompt,
      max_output_tokens: 512
    }
  };
}
```

### 4.2 Message Item

官方规范中的 Message Item 示例：

```json
{
  "type": "message",
  "id": "msg_01A2B3C4D5E6F7G8H9I0J1K2L3M4N5O6",
  "role": "assistant",
  "status": "completed",
  "content": [
    {
      "type": "output_text",
      "text": "Hello! How can I assist you today?"
    }
  ]
}
```

### 4.3 Function Call Item

```json
{
  "type": "function_call",
  "id": "fc_00123xyzabc9876def0gh1ij2klmno345",
  "name": "sendEmail",
  "call_id": "call_987zyx654wvu321",
  "arguments": "{\"recipient\":\"jane.doe@example.com\",\"subject\":\"Meeting Reminder\",\"body\":\"Don't forget about our meeting tomorrow at 10am.\"}"
}
```

Function Call 的 `arguments` 是 JSON 编码字符串，不是此处直接嵌入的对象。`call_id` 用于后续关联工具结果。

## 5. WebSocket 与 compact

2026-04-24 规范增加 WebSocket 和 compact 相关能力：

- WebSocket 仍使用同一 `/v1/responses` 资源与响应对象模型；
- 每轮以 `type: "response.create"` 开始；
- 事件顺序与 HTTP SSE 相同；
- 单连接同时最多处理一个 in-flight response；
- 可用 `previous_response_id` 续接；
- standalone `/responses/compact` 返回压缩后的输入窗口，而不是 response ID；
- 重连和 `store=false` 场景需要按规范处理连接本地状态与全量上下文重建。

## 6. 扩展规则

提供方可以扩展 Items、事件和托管工具，但非标准类型必须以实现方 slug 为前缀，例如：

```json
{
  "type": "openai:web_search_call",
  "id": "ws_0df093a2d268cd7f0068efe79ac9408190b9833ec01e5d05ed",
  "status": "completed"
}
```

未知扩展能否安全忽略、是否可跨提供方 round-trip，是实现兼容性的关键。使用扩展越多，可移植性通常越弱。

## 7. 适用条件

- 模型提供方、网关或代理明确实现 Open Responses，或能提供真正的兼容超集。
- 客户端能处理 Items、工具循环、状态机和完整流式事件。
- 已核对提供方支持的模型、模态、工具、存储和扩展。
- 对 `previous_response_id`、`store`、数据保留和 compact 有一致策略。
- 鉴权、错误、限流、重试和成本统计仍按实际服务配置。

## 8. 典型场景

- 一个应用通过相同 API 调用多家云模型或本地模型。
- AI Gateway 在前端与不同上游模型之间提供统一接口。
- 对多个提供方使用相同日志、评测与路由逻辑。
- 复用包含工具调用和流式输出的 agentic loop。
- 新模型服务直接暴露共同的 Responses 风格接口。

## 9. 不适用场景与限制

- **外部工具发现与连接**：Open Responses 可表达工具调用，但不替代 MCP 的 Server 生态。
- **独立 Agent 任务协作**：使用 A2A。
- **前端 Agent 状态协议**：使用 AG-UI。
- **“兼容”需要实测**：仅端点路径相同，不代表 Items、流事件和扩展完整兼容。
- **提供方扩展会削弱可移植性**：尤其是托管工具、推理和专有内容类型。
- **状态机不等于持久化**：应用仍需明确存储、保留与删除策略。

## 10. 采用与成熟度判断

Open Responses 已有规范、客户端工具和中立治理，官方资料也列出 Databricks Model Serving、Vercel AI Gateway 等实现。它是**真实的新兴开放规范**，不是个人概念文章；但项目进入 AAIF 时间较近，当前不宜宣称业界普遍采用。

## 11. 官方原始资料

- [Open Responses 官方站点](https://www.openresponses.org/)
- [Specification](https://www.openresponses.org/specification)
- [Reference](https://www.openresponses.org/reference)
- [Changelog](https://www.openresponses.org/changelog)
- [规范仓库](https://github.com/openresponses/openresponses)
- [AAIF 项目页](https://aaif.io/projects/open-responses)
- [官方解释文章](https://aaif.io/blog/what-open-responses-changes-for-ai-developers)
- [进入 AAIF 的基金会公告](https://www.linuxfoundation.org/press/agentic-ai-foundation-announces-four-new-projects-agent-skills-open-responses-openenv-and-opensandbox)

相邻层次：[MCP](mcp.md)、[A2A](a2a.md)、[AG-UI](ag-ui.md)。
