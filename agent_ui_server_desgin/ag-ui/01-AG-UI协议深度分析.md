# AG-UI 协议深度分析：为 AI Agent 原生设计的交互协议

> 基于官方规范（docs.ag-ui.com / github.com/ag-ui-protocol/ag-ui，AG-UI 1.0 冻结版）的协议分析。
> 本文回答三个问题：它的核心思想是什么、核心交互模式有哪些、设计细节上为什么这么做。

---

## 1. 背景：为什么需要 AG-UI

传统的 Web 交互模型是 request/response：客户端发一个请求，服务端算完返回一个结果。这个模型对 AI Agent 根本不成立，因为 Agent 的执行过程是**连续的、多形态的、可被打断的**：

- 逐 token 流式输出文本；
- 输出到一半去调用工具，工具结果回来再继续输出；
- 维护一份随执行不断变化的状态；
- 中途暂停，等人类批准/修改后再继续；
- 派生子 Agent 并行工作；
- 一次执行可能持续几分钟到几小时。

在 AG-UI 之前，每个 Agent 框架（LangGraph、CrewAI、ADK……）都自定义一套 SSE/WebSocket 事件格式，前端想接一个框架就要写一套适配代码，换框架等于重写前端。AG-UI 把这些自定义接线替换成**一条双向的标准事件流**：Agent 发出类型化事件，任何客户端都能渲染，与框架无关。

它在 Agent 协议栈中的位置：

```
MCP   —— Agent ↔ 工具/数据      （Anthropic 主导）
A2A   —— Agent ↔ Agent          （Google 主导，Linux Foundation 治理）
AG-UI —— Agent ↔ 用户/前端应用   （CopilotKit 创建，本文主角）
```

三者互补。一个生产级 Agent 常常同时讲这三种协议：通过 MCP 调工具，通过 A2A 委托别的 Agent，通过 AG-UI 面对用户。

---

## 2. 核心思想：什么叫"为 AI Agent 原生设计"

AG-UI 的 Agent-native 体现在五条设计原则上，这五条也是理解整个规范的钥匙。

### 2.1 事件是一等公民，而不是请求/响应的附属品

协议的基本单元不是"消息"而是**事件（event）**。一次 Agent 执行被建模为一条有类型的、有序的事件流。协议层的核心抽象只有一个函数签名：

```typescript
// 协议的主抽象：跑一次 Agent，得到一条事件流
type RunAgent = () => Observable<BaseEvent>

class MyAgent extends AbstractAgent {
  run(input: RunAgentInput): RunAgent {
    const { threadId, runId } = input
    return () =>
      from([
        { type: EventType.RUN_STARTED, threadId, runId },
        {
          type: EventType.MESSAGES_SNAPSHOT,
          messages: [{ id: "msg_1", role: "assistant", content: "Hello, world!" }],
        },
        { type: EventType.RUN_FINISHED, threadId, runId },
      ])
  }
}
```

这个抽象的选择非常关键：它不规定 Agent 内部怎么实现（LLM 循环、图、状态机都行），只规定**对外可观察的行为是一串事件**。UI 由此变成事件流的纯函数——这是整个协议"前端可换框架、后端可换框架"能力的来源。

### 2.2 最小强制面，渐进式采用

AG-UI 1.0 定义了 31 种事件类型、8 个事件族，但**强制要求的只有运行生命周期**：`RUN_STARTED` 加 `RUN_FINISHED`/`RUN_ERROR` 这对边界。一个最小 Agent 只发几个事件就是合法实现；需要流式文本再加文本事件族，需要状态同步再加状态事件族。

这是对协议采纳成本的刻意压缩——已有的 Agent 框架不用重构内部，只要把 native 事件映射成 AG-UI 事件即可。官方称之为 **AG-UI-compatible 而非 AG-UI-exact**：中间件层允许事件不完全是 AG-UI 格式，只要语义兼容。这也是它一年内拿下 LangChain、CrewAI、Google ADK、Microsoft Agent Framework、AWS Strands 等二十多个集成的根本原因。

### 2.3 定义事件语义，不定义 UI 形态

AG-UI 规范里没有任何关于"聊天气泡长什么样"的规定。它说"这是一个工具调用事件，参数是这些"，至于前端渲染成卡片、表格、表单还是折叠面板，由客户端决定。

这个抽象层级的选择与生成式 UI 规范形成分工：

```
A2UI / MCP Apps / Open-JSON-UI —— 生成式 UI 规范：描述 Agent 想展示什么 UI
AG-UI                          —— 运行时协议：把这些 UI 负载和其他一切事件
                                   从 Agent 搬运到应用
```

即：AG-UI 是管道，A2UI 类规范是管道里可以运载的货物之一。

### 2.4 双向交互：用户是协议的一等参与方

协议不是"服务端推、客户端看"的单向广播。每个 run 的输入 `RunAgentInput` 本身就携带用户侧的信息：

```jsonc
// RunAgentInput（客户端 → Agent）
{
  "threadId": "thread_123",
  "runId": "run_456",
  "messages": [ /* 对话历史 */ ],
  "tools": [   /* 前端提供给 Agent 调用的工具定义 */ ],
  "state": {   /* 共享状态的当前值 */ },
  "context": [ /* 用户正在看什么、选中了什么等上下文 */ ],
  "forwardedProps": { /* 应用自定义透传 */ }
}
```

四个字段值得注意：`tools`（前端工具——Agent 可以调用运行在浏览器里的函数，比如"打开某个面板"）、`state`（共享状态快照）、`context`（用户当前视图的上下文）、`messages`。用户侧的实时状况随每次 run 回流给 Agent，Agent 的行为通过事件流实时回流给用户——这才是"双向"的完整含义。

### 2.5 传输无关

规范定义两种官方绑定：HTTP + SSE（文本、易调试、兼容性最好）和 HTTP + Protobuf 二进制（高性能、省带宽）。但事件模型本身与传输解耦，WebSocket、webhook 甚至进程内回调都可以承载同一事件流。客户端通过 `Accept` 头协商编码格式：

```python
# 服务端根据 Accept 头选择编码
encoder = EventEncoder(accept=request.headers.get("accept"))
return StreamingResponse(events(), media_type=encoder.get_content_type())
```

---

## 3. 运行模型：Thread / Run / Step

协议里的三层执行模型，是理解所有事件的坐标系：

```
Thread（会话线程）          ← 一次完整的对话，跨多个 run，有持久身份
 └── Run（一次运行）        ← 一次 RunAgentInput 触发的一段执行，以
 │                            RUN_STARTED 开始，RUN_FINISHED/RUN_ERROR 结束
 │                            （或以 interrupt 结局暂停）
 │    └── Step（步骤）       ← run 内部的可选子阶段（STEP_STARTED/FINISHED），
 └── ...                        用于 UI 上的细粒度进度展示
```

对应的生命周期事件（唯一强制的事件族）：

```jsonc
{ "type": "RUN_STARTED",  "threadId": "...", "runId": "...",
  "parentRunId": "...",    // 可选：指向同 thread 中先前的 run，
                           // 形成类似 git 的 append-only 分支日志（时间旅行）
  "input": { /* 本次 run 的完整输入，用于序列化与回放 */ } }

{ "type": "STEP_STARTED",  "stepName": "retrieve_docs" }
{ "type": "STEP_FINISHED", "stepName": "retrieve_docs" }

{ "type": "RUN_FINISHED", "threadId": "...", "runId": "...",
  "outcome": { "type": "success" },
  "result": { /* 自由格式的完成负载 */ } }

{ "type": "RUN_ERROR", "message": "...", "code": "OPTIONAL_CODE" }
```

`parentRunId` 是个容易被忽略但很重要的设计：它让一次对话的历史成为可分支的日志，支持"从某个历史点重新分叉执行"（time travel / branching），这对需要"后悔药"的 Agent 应用（比如 coding agent 的回滚重试）是原语级支持。

---

## 4. 核心交互模式

规范中的 31 种事件看似繁杂，实则只由**三个基础模式**组合而成。掌握这三个模式就掌握了整个协议。

### 4.1 模式一：Start–Content–End 流式三段式

凡是可以流式产出的东西（文本消息、工具调用参数、推理内容），都切成三段：

```
TEXT_MESSAGE_START ─→ TEXT_MESSAGE_CONTENT ×N ─→ TEXT_MESSAGE_END
TOOL_CALL_START    ─→ TOOL_CALL_ARGS ×N      ─→ TOOL_CALL_END    ─→ TOOL_CALL_RESULT
REASONING_MESSAGE_START ─→ REASONING_MESSAGE_CONTENT ×N ─→ REASONING_MESSAGE_END
```

设计意图：

- **START 先建立 ID**（messageId / toolCallId），后续所有 chunk 挂在同一个 ID 上，UI 可以在第一个字节到达前就创建好容器（消息气泡、加载动画）；
- **CONTENT 是增量 delta**，客户端按序拼接，实现逐 token 渲染；
- **END 让 UI 收敛状态**（去掉加载态、触发自动滚动等）；
- 工具调用的**参数也流式**（TOOL_CALL_ARGS 的 delta 通常是 JSON 片段），因为大模型生成参数本身也要时间，前端可以渐进式展示"Agent 正在构造一个什么样的调用"；
- 工具调用的发起与结果分离（TOOL_CALL_END vs TOOL_CALL_RESULT），因为两者之间可能隔着人工审批或长时间执行。

示例（服务端，Python，官方最小实现）：

```python
import uuid
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from ag_ui.core import (
    PROTOCOL_VERSION, RunAgentInput,
    RunStartedEvent, RunFinishedEvent,
    TextMessageStartEvent, TextMessageContentEvent, TextMessageEndEvent,
)
from ag_ui.encoder import EventEncoder

app = FastAPI()

@app.post("/")
async def run_agent(input_data: RunAgentInput, request: Request):
    encoder = EventEncoder(accept=request.headers.get("accept"))

    async def events():
        yield encoder.encode(RunStartedEvent(
            thread_id=input_data.thread_id,
            run_id=input_data.run_id,
            protocol_version=PROTOCOL_VERSION,
        ))
        message_id = str(uuid.uuid4())
        yield encoder.encode(TextMessageStartEvent(message_id=message_id, role="assistant"))
        for chunk in ["Hello ", "from ", "AG-UI!"]:
            yield encoder.encode(TextMessageContentEvent(message_id=message_id, delta=chunk))
        yield encoder.encode(TextMessageEndEvent(message_id=message_id))
        yield encoder.encode(RunFinishedEvent(
            thread_id=input_data.thread_id, run_id=input_data.run_id))

    return StreamingResponse(events(), media_type=encoder.get_content_type())
```

**降低实现成本的配套设计：CHUNK 便捷事件。** 手写三段式繁琐，所以协议提供 `TEXT_MESSAGE_CHUNK` / `TOOL_CALL_CHUNK` / `REASONING_MESSAGE_CHUNK`：生产者只发 chunk，客户端的流变换器自动展开成 Start → Content → End 三元组（流切换到新 ID 或结束时自动补 End）。生产者省事，消费者面对的仍是规范三元组——**把复杂度收敛到客户端一处**。

### 4.2 模式二：Snapshot–Delta 状态同步

凡是有"当前值"概念的东西（共享状态、活动进度、消息列表），都用快照 + 增量维护：

```
STATE_SNAPSHOT      完整状态（同步点，客户端整体替换，不做合并）
STATE_DELTA         JSON Patch（RFC 6902）增量操作序列，按序应用
MESSAGES_SNAPSHOT   完整对话历史（断线重连、新加入者初始化用）
ACTIVITY_SNAPSHOT / ACTIVITY_DELTA   结构化"进行中活动"（如计划、搜索进度）
```

为什么选 JSON Patch 而不是自定义 diff 格式：

1. **RFC 6902 是现成国际标准**，几乎所有语言都有成熟实现，不用发明新格式；
2. **操作语义明确**（add/remove/replace/move/copy/test），客户端可以无歧义地按序应用；
3. **带宽效率**：共享状态可能很大（比如一份 Agent 正在编辑的文档），每次全量推快照浪费严重，delta 只发变化部分；
4. **可恢复**：客户端发现 patch 应用后不一致，可以随时请求一个新的 SNAPSHOT 重新对齐——快照是"重置到已知基线"的逃生门。

```jsonc
// STATE_DELTA 示例：Agent 把待办清单第 2 项标记为完成
{ "type": "STATE_DELTA",
  "delta": [
    { "op": "replace", "path": "/todos/1/status", "value": "done" },
    { "op": "add",     "path": "/logs/-",        "value": "todo#2 completed" }
  ] }
```

共享状态是 AG-UI 区别于"聊天协议"的本质：这不是 message 协议，而是**应用状态协议**。Agent 和前端读写同一份类型化状态——比如 Agent 填表单填到一半，用户手动改了两个字段，状态 delta 双向流动，两边始终看到同一份数据。

### 4.3 模式三：Lifecycle 生命周期括号

`X_STARTED ... X_FINISHED | X_ERROR` 的括号结构贯穿 run、step、subagent 三个层级，给 UI 提供确定性的状态机锚点：什么时候显示 loading、什么时候允许取消、什么时候清理资源、什么时候报错并给出恢复选项。

### 4.4 组合模式：Human-in-the-Loop = 三段式 + 生命周期 + 双向输入

人机回环是 AG-UI 交互模式里最精妙的一个，它不是某种"挂起"原语，而是**用 run 的结束 + 下一个 run 的输入**组合出来的：

```
Run N:   RUN_STARTED ─→ ... ─→ RUN_FINISHED
                                  outcome: { type: "interrupt",
                                             interrupts: [ { id, reason, payload } ] }
              （这次 run 以"中断"结局终止，状态已通过 SNAPSHOT 持久化）

（用户在前端批准 / 编辑 / 拒绝）

Run N+1: RunAgentInput 中携带 resume: [ { interruptId, answer } ]
         RUN_STARTED ─→ ... 从中断点继续 ... ─→ RUN_FINISHED (success)
```

```jsonc
// RUN_FINISHED 的 interrupt 结局
{ "type": "RUN_FINISHED", "threadId": "t1", "runId": "r7",
  "outcome": {
    "type": "interrupt",
    "interrupts": [
      { "id": "int_1",
        "reason": "tool_approval",
        "payload": { "tool": "send_email", "args": { "to": "a@b.com" } } }
    ]
  } }

// 下一个 run 的输入里回答这个 interrupt
{ "threadId": "t1", "runId": "r8",
  "resume": [ { "interruptId": "int_1", "answer": { "approved": true } } ] }
```

为什么建模成"结束旧 run、开新 run"而不是"挂起-恢复同一个连接"？

- **HTTP/SSE 天然是短连接**，挂起意味着长连接保活，跨设备、跨刷新、跨负载均衡都脆弱；"结束 + 恢复"把断点信息放进状态，任何时间、任何设备都能继续；
- **审批可能要等几小时甚至几天**（经理出差回来才批），挂起模型根本无法支撑；
- 持久化天然成立：interrupt 存在事件日志里，服务重启不丢；
- 分支友好：用户拒绝后可以选择从 parentRunId 分叉走另一条路，而不是被迫继续。

子 Agent 场景还有配套设计：`SubagentFinished` 的 outcome 可以是 `{ type: "suspended", interruptIds }`，表示子 Agent 被检查点（checkpoint）在半空中，等待 run 级 interrupt 的答案来恢复。

### 4.5 子 Agent 归因

多个子 Agent 并发流式输出时，如果不加归因，前端收到的是一条无法区分来源的混合流。AG-UI 的解法是**在几乎所有事件上挂可选的 `subagentRunId`**，外加三个括号事件：

```
SUBAGENT_STARTED  { subagentRunId, name, parentSubagentRunId?, parentToolCallId? }
   ... 所有该子 Agent 产生的事件都带同一个 subagentRunId ...
SUBAGENT_FINISHED { subagentRunId, result?, outcome? }
SUBAGENT_ERROR    { subagentRunId, message, code? }
```

细节：`subagentRunId` 标识的是**一次调用（invocation）而非子 Agent 定义**——同一个子 Agent 跑两次就是两个不同的 ID。状态事件也可以归因，但归因是**溯源（provenance）而非所有权**：状态始终是 run 级单一文档，不存在"子 Agent 私有状态"。这个取舍避免了分布式状态一致性的深坑。

### 4.6 推理可见性与加密推理

`REASONING_*` 事件族把"思考过程"和"正式回复"分成两条独立的流，各自走三段式。最有意思的是 `REASONING_ENCRYPTED_VALUE`：

```jsonc
{ "type": "REASONING_ENCRYPTED_VALUE",
  "subtype": "message",          // 或 "tool-call"
  "entityId": "msg_42",          // 附着在哪条消息/哪个工具调用上
  "encryptedValue": "eyJ..." }   // 加密的思维链 blob
```

解决的问题：在 `store: false` / 零数据保留（ZTR）策略下，服务端不存推理内容，但跨轮次又需要推理上下文。方案是**把加密的思维链交给客户端不透明地保管和回传**——只有 Agent 后端能解密。客户端存的是哑数据，隐私合规与上下文连续兼得。

### 4.7 扩展与逃生门：RAW / CUSTOM / rawEvent / metadata

协议承认自己不可能覆盖一切，留了四层扩展机制：

| 机制 | 用途 |
|---|---|
| `RAW` 事件 | 原样透传外部系统的事件（`event` + `source`），前端可自行处理 |
| `CUSTOM` 事件 | 应用自定义语义的事件（`name` + `value`），不改规范就能扩展 |
| `BaseEvent.rawEvent` | 中间件转换前的原始事件保真留存，调试与审计用 |
| `BaseEvent.metadata` | 开放键值附加信息（token 用量、trace id、finish reason），合并规则是"后写覆盖"，允许生产者在消息最后一个事件才补上事先不知道的统计 |

---

## 5. 客户端侧：事件流如何变成 UI

客户端把事件流 fold（归约）成应用状态。官方 TS 客户端 `HttpAgent` 内置了这个归约器，开发者订阅归约后的状态或直接订阅事件：

```typescript
import { HttpAgent } from "@ag-ui/client";

const agent = new HttpAgent({ url: "http://localhost:8000/" });
agent.addMessage({ id: crypto.randomUUID(), role: "user", content: "Hi there!" });

await agent.runAgent({}, {
  onRunStartedEvent: ({ event }) =>
    console.log(`run started (AG-UI ${event.protocolVersion})`),
  onTextMessageContentEvent: ({ event }) => { process.stdout.write(event.delta) },
  onToolCallStartEvent: ({ event }) => showToolSpinner(event.toolCallName),
  onStateDeltaEvent: ({ event }) => applyJsonPatch(appState, event.delta),
  onRunFinishedEvent: ({ event }) => {
    if (event.outcome?.type === "interrupt") showApprovalDialog(event.outcome.interrupts);
  },
});
```

一个简化版的归约器核心逻辑长这样：

```typescript
function reduce(state: AppState, event: BaseEvent): AppState {
  switch (event.type) {
    case "TEXT_MESSAGE_START":
      return appendMessage(state, { id: event.messageId, role: event.role, content: "" });
    case "TEXT_MESSAGE_CONTENT":
      return updateMessage(state, event.messageId,
        (m) => ({ ...m, content: m.content + event.delta }));   // delta 按序拼接
    case "STATE_SNAPSHOT":
      return { ...state, shared: event.snapshot };              // 整体替换，不合并
    case "STATE_DELTA":
      return { ...state, shared: applyPatch(state.shared, event.delta) };
    case "RUN_FINISHED":
      return { ...state, running: false, outcome: event.outcome };
    // ...
  }
}
```

因为 UI = f(events)，所以同一条事件流喂给 React、Vue、React Native、终端、Slack，各自渲染自己的形态——"一个 Agent，任意端"。

---

## 6. 设计得失评价

**赌对的地方：**

1. **抽象层级正确**：只定义事件语义、不定义 UI 形态，框架适配成本极低，这是它快速集齐主流框架集成的根因。
2. **渐进式采用**：只强制生命周期事件，老框架包一层中间件就能接入，采纳摩擦小。
3. **组合式原语**：interrupt/resume、分支、子 Agent 归因都不是新机制，而是从"run 边界 + 状态快照 + 事件归因"这些基础原语组合出来的，规范自身保持小而一致。
4. **工程细节务实**：CHUNK 便捷事件降低生产者成本、JSON Patch 用现成标准、rawEvent 保真便于调试、metadata 后写覆盖解决"统计信息后置"问题。

**风险与不足：**

1. **治理归属**：MCP、A2A 已进入 Linux Foundation 等中立治理，AG-UI 仍由 CopilotKit 一家创业公司主导；若大厂推出官方交互层方案，格局可能重排。
2. **生态成熟度早期**：最成熟的实现仍是 CopilotKit，独立实现生产者/消费者的案例还不多。
3. **规范覆盖的是"通用对话型 Agent"**，对垂直场景（如 coding agent 的 diff 展示、终端输出、检查点回滚）需要用 CUSTOM/RAW 自行扩展——规范故意不管这些。

**对工程团队的判断**：采用它是低风险决策。交互层代码本来就要写，与其自定义一套 SSE 事件格式，不如直接用 AG-UI 的事件词汇表；即使协议未来被替代，"类型化事件流 + JSON Patch 状态同步 + run 生命周期"这套模式也不会过时，迁移成本可控。

---

## 附：参考来源

- AG-UI 官方仓库与规范：https://github.com/ag-ui-protocol/ag-ui ，https://docs.ag-ui.com
- 事件参考（31 事件 / 8 族）：https://docs.ag-ui.com/concepts/events
- 架构概念：https://docs.ag-ui.com/concepts/architecture
- CopilotKit 主仓库：https://github.com/CopilotKit/CopilotKit
