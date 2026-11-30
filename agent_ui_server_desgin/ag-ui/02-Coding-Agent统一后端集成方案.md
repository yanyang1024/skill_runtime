# 把 Coding Agent Harness 统一进一个大后端：架构方案与 AG-UI 借鉴点

> 场景：以 opencode、pi 这类 coding agent harness 为执行引擎，在其上架设一个统一的后端/Server，
> 用更好的 Web 前端让用户交互和管理自己的多个 Agent 会话。
> 本文给出：现状盘点 → 参考架构 → 概念映射 → AG-UI 可借鉴点逐条落地 → 编码示例 → 落地路线。

---

## 1. 先看清两个 harness 的"可集成面"

### 1.1 opencode：天生 client/server

opencode 本身就是客户端/服务端架构——TUI、桌面端、IDE 插件、Web UI 全都是同一个本地 HTTP server 的客户端：

- **REST 面**：`POST /session` 建会话、`POST /session/{id}/prompt_async` 异步提交 prompt（立即返回）、`POST /session/{id}/abort` 中止、`POST /session/{id}/permissions/{permissionID}` 应答权限请求；
- **SSE 面**：`GET /event` 长连接事件流，推送消息增量、工具活动、权限请求、会话状态（busy/idle/error）；内部是 Core Engine → 事件总线（Bus）→ SSE 路由 → 前端 的传播链；
- **契约面**：server 自带 OpenAPI 3.1 规范（`GET /doc`），官方 SDK 由它生成——契约是一等公民，可以做代码生成和漂移检测；
- **持久化**：会话事件溯源存储（SQLite 事件表），事件可回放；
- **一个关键工程约定**：SSE 是 best-effort 的，消费者需要轮询 `GET /session/{id}/message` 对账权威消息状态；权限请求与权限应答是**分离的通道**（请求走 SSE，应答走 REST），关联是消费者的责任。

### 1.2 pi：四种模式，内核极小

pi 是极简 harness（核心约 400 行的双层循环），提供四种集成模式：

| 模式 | 形态 | 适合 |
|---|---|---|
| Interactive | 完整 TUI | 人用 |
| Print / JSON | `pi -p`、`--mode json` 输出 JSON Lines 事件流 | 脚本、管道 |
| **RPC** | stdin/stdout 上的 JSON 协议（`--mode rpc`） | 被其他进程/语言驱动 |
| **SDK** | 进程内嵌入（`createAgentSession`，事件订阅） | Node 应用内嵌 |

SDK 集成的核心形态（也是官方 OpenClaw 集成的方式）：

```typescript
import { createAgentSession, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";

const modelRuntime = await ModelRuntime.create();
const { session } = await createAgentSession({
  sessionManager: SessionManager.inMemory(),
  modelRuntime,
});

session.subscribe((event) => {
  if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
    process.stdout.write(event.assistantMessageEvent.delta);   // 三 tier 事件订阅
  }
});

await session.prompt("What files are in the current directory?");
```

pi 特有的交互原语：**steering message**（Agent 执行中用户插话，当前工具跑完即响应，跳过剩余排队工具）和 **follow-up**（等 Agent 做完再处理）；权限门、子 Agent、计划模式默认没有，由扩展机制补齐。

### 1.3 两者对比得出的关键结论

| 维度 | opencode | pi |
|---|---|---|
| 进程模型 | 独立 HTTP server（`opencode serve`） | 子进程（RPC）或进程内（SDK） |
| 事件通道 | SSE `/event` | JSON Lines / 进程内回调 |
| 控制通道 | REST（prompt/abort/permission） | RPC 请求 / SDK 方法调用 |
| 事件格式 | 自家格式（OpenAPI 描述） | 自家格式（agent/turn/message/tool 多层） |
| 权限审批 | 内建（SSE 请求 + REST 应答） | 默认无，靠扩展 |
| 中断输入 | abort | abort + steering + follow-up |
| 持久化 | 事件溯源（SQLite） | 会话文件（树形） |

**结论：两者骨子里已经是同一个模型——"命令通道（REST/RPC）+ 事件流（SSE/JSONL）+ 异步审批"。** 缺的不是能力，而是：

1. **统一的事件词汇表**——两套事件格式不同，前端要为每个 harness 写一套渲染和归约逻辑，加第三个 harness 时再写一套；
2. **统一的会话/运行抽象**——session、message、permission、run 在两边语义相近但 ID 体系和生命周期不同；
3. **面向"多 Agent 管理"的上层模型**——多会话并行、跨会话总览、审批队列、审计回放，两个 harness 都不提供，这正是你的大后端要补的层。

这三点恰好就是 AG-UI 已经标准化解决过的问题。

---

## 2. 参考架构：统一网关（Agent Gateway）

```
┌──────────────────────────── Web 前端（React/Vue）────────────────────────────┐
│  通用事件渲染器 + 共享状态视图 + 审批中心 + 多会话看板（diff 视图/终端视图等）   │
└──────────────────────────────▲──────────────────────────────────────────────┘
                               │ 统一 API：POST /threads/{id}/runs（提交 prompt）
                               │           GET  /threads/{id}/events（SSE 事件流）
                               │           POST /threads/{id}/interrupts/{iid}/answer（审批）
                               │           POST /threads/{id}/cancel（中止/插话）
┌──────────────────────────────┴──────────────────────────────────────────────┐
│                        Agent Gateway（你的大后端）                            │
│  ┌─────────────┐  ┌──────────────────┐  ┌───────────────────────────────┐   │
│  │ Thread/Run   │  │ Canonical Event   │  │ Event Store（事件溯源持久化） │   │
│  │ Registry     │→ │ Normalizer        │→ │ Postgres/SQLite，可回放审计   │   │
│  │ (会话/运行    │  │ (harness 事件 →    │  └───────────────────────────────┘   │
│  │  注册与路由)  │  │  统一事件词汇)     │  ┌───────────────────────────────┐   │
│  └─────────────┘  └──────────────────┘  │ Permission/Interrupt Broker   │   │
│                                          │ (审批队列、超时、多人协作策略)  │   │
│                                          └───────────────────────────────┘   │
├────────────── Adapter 层（每个 harness 一个适配器，唯一感知 harness 差异的层） ┤
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌───────────────────┐ │
│  │ OpenCodeAdapter       │  │ PiAdapter             │  │ ClaudeCodeAdapter │ │
│  │ spawn `opencode serve`│  │ spawn `pi --mode rpc` │  │ stdio JSON 协议    │ │
│  │ REST + SSE 客户端     │  │ 或进程内 SDK          │  │ ...               │ │
│  └──────────┬───────────┘  └──────────┬───────────┘  └────────┬──────────┘ │
└─────────────┼─────────────────────────┼───────────────────────┼────────────┘
        opencode server            pi 进程                 其他 harness
        （隔离工作区/容器）        （隔离工作区/容器）
```

分层职责：

1. **Adapter 层**：唯一感知 harness 差异的地方。负责拉起/管理 harness 进程（含工作区隔离、凭证注入、生命周期回收），把 harness 的 native 事件**翻译**成统一事件，把统一命令**翻译**成 harness 的 REST/RPC 调用。——对应 AG-UI 的"中间件兼容"思想：不要求 harness 改，适配发生在网关侧。
2. **规范化层**：统一事件模型（直接采用 AG-UI 事件词汇 + coding 扩展）、thread/run ID 映射、事件定序与去重。
3. **事件存储**：所有规范化后的事件追加写库。事件溯源让回放、审计、"从某个历史点分叉重跑"都成为可能（opencode 内部已这么做，提升到网关层即可跨 harness 统一）。
4. **审批 Broker**：把所有 harness 的权限请求汇成统一 interrupt 队列，前端审批中心统一应答；支持超时策略、自动批准规则（如只读工具白名单）。
5. **前端 API 面**：对前端只暴露统一协议，前端零感知底层是哪个 harness——**换一个 coding agent，前端一行不改**。

**执行环境注意**：coding agent 会执行任意 shell 命令，生产环境务必让每个 harness 进程跑在隔离环境（容器/沙箱，如 E2B、Daytona、Docker），工作区按 thread 挂载。网关与沙箱内 agent 之间仍是 HTTP/SSE——这个形态已被 sandbox-agent 等开源项目验证。

---

## 3. 概念映射：opencode / pi → 统一模型（借 AG-UI 词汇）

| 统一模型（AG-UI 词汇） | opencode | pi |
|---|---|---|
| `Thread`（会话线程） | session | session（会话文件） |
| `Run`（一次运行） | 一次 prompt 到 idle | 一次 prompt 到 loop 结束 |
| `RunAgentInput` | `POST .../prompt_async` 的 body | RPC/SKD 的 `prompt(...)` |
| `TEXT_MESSAGE_*` | message part 增量事件 | `text_delta` 等 message_update 事件 |
| `TOOL_CALL_START/ARGS/END` | tool 执行开始/完成事件 | tool 层事件 |
| `TOOL_CALL_RESULT` | tool 输出 part | tool result 消息 |
| **interrupt**（人机回环） | permission 请求（SSE） | 权限扩展的确认回调 |
| **resume**（审批应答） | `POST .../permissions/{id}` | 扩展应答回调 |
| `RUN_FINISHED` / cancel | session idle / `POST .../abort` | loop 结束 / abort |
| Run 中输入（steering） | 无对应（需扩展） | steering / follow-up 消息 |
| `STATE_SNAPSHOT/DELTA` | 轮询 `/message` 对账结果 | 会话状态 |
| `RAW` 事件 | SSE 里无法归类的原始事件 | 透传未知事件类型 |

两处需要特别注意的语义差异：

- **审批通道分离**（opencode 的请求走 SSE、应答走 REST）恰好印证 AG-UI 把 interrupt 建模为"结束本次 run、下个 run 带 resume"的正确性：审批本来就是异步、跨连接的。网关层把 permissionID 映射成 interruptId 即可，关联责任由网关承担，前端看到的是统一模型。
- **steering（pi 有、opencode 弱）**在 AG-UI 里没有一等原语，但可以用"同一 thread 上紧接一个新 run + 取消旧 run"或 CUSTOM 事件 `steering` 表达。建议网关统一建模为：`POST /threads/{id}/steer` → adapter 翻译成 pi 的 steering 或对 opencode 做 abort+re-prompt。

---

## 4. AG-UI 可借鉴点：逐条落地

### 4.1 直接采用"事件流 + 三大基础模式"作为网关内部统一词汇

不要发明第四种事件格式。网关的 canonical event model 直接复用 AG-UI 1.0 的 31 个事件类型：

- **Start–Content–End 三段式**：harness 的消息增量、工具调用统一归约成 `TEXT_MESSAGE_*` / `TOOL_CALL_*`。pi 的 `text_delta`、opencode 的 message part 增量都自然落入 `TEXT_MESSAGE_CONTENT`。
- **Snapshot–Delta**：多会话看板的"会话列表、各会话状态（running/idle/待审批）、token 用量"建模为共享状态，用 `STATE_SNAPSHOT` 初始化 + `STATE_DELTA`（JSON Patch）增量推给前端，避免每次全量刷新。
- **Lifecycle 括号**：`RUN_STARTED/FINISHED/ERROR` + `STEP_STARTED/FINISHED`（step 可映射 harness 的阶段，如 pi 的 turn、opencode 的工具批次）。

前端因此可以用现成的 AG-UI 客户端（`@ag-ui/client`）和组件生态（CopilotKit），不用从零写归约器。

### 4.2 借鉴 interrupt/resume 模型做统一审批中心

coding agent 的头号交互痛点就是权限审批（bash 执行、文件写入、网络访问）。照搬 AG-UI 的建模：

```
Agent 发起危险操作 → RUN_FINISHED outcome=interrupt（或 run 内 CUSTOM pending）
                   → 事件落库，前端审批中心出现卡片（工具、参数、diff 预览）
用户 批准/编辑参数/拒绝 → 下一个 run 的 RunAgentInput 带 resume
                   → adapter 翻译成 opencode 的 permission 应答 / pi 扩展回调
```

额外收益：审批可以跨设备（手机上批）、可以超时降级、可以留审计日志——这些都是"挂起模型"做不到的。

### 4.3 借鉴 `parentRunId` 做会话分叉与重试

coding 场景天然需要"后悔药"：Agent 改坏了，从上个检查点分叉重来。AG-UI 的 `parentRunId`（git 式 append-only 运行日志）正好对应 coding agent 的 checkpoint/fork。pi 的会话本来就是树形结构，opencode 有事件溯源——网关把 run 记录成树，前端就能提供"从此处分叉"按钮。

### 4.4 借鉴 SUBAGENT 归因做多 Agent 并行可视化

用户同时跑 5 个会话、一个会话里 harness 又派生子 Agent 时，事件必须可归因。借 `subagentRunId` 的设计：网关注入两级归因——`threadId`（哪个会话）+ `subagentRunId`（会话内哪次子调用），前端按归因分组渲染，而不是一条混杂的流。

### 4.5 借鉴 REASONING 双通道分离"思考"与"结论"

coding agent 的推理过程很长，混入正文会刷屏。借 AG-UI 把 reasoning 建模为独立事件族：前端默认折叠，展开可见；`REASONING_ENCRYPTED_VALUE` 的模式也可用于在零留存策略下跨轮携带推理上下文。

### 4.6 借鉴 RAW / CUSTOM / rawEvent 三层逃生门

这是垂直场景能否用通用协议的关键。coding 特有而 AG-UI 不覆盖的事件，用 CUSTOM 扩展，例如：

```jsonc
// 文件 diff（coding 核心 UI 需求，AG-UI 无原语 → CUSTOM）
{ "type": "CUSTOM", "name": "file_diff",
  "value": { "path": "src/auth.ts", "language": "typescript",
             "hunks": [ /* unified diff hunks */ ], "additions": 24, "deletions": 7 } }

// 终端输出流
{ "type": "CUSTOM", "name": "terminal_output",
  "value": { "stream": "stdout", "chunk": "...", "exitCode": null } }

// 检查点
{ "type": "CUSTOM", "name": "checkpoint",
  "value": { "commit": "a1b2c3", "worktree": "/ws/thread_9", "label": "before-refactor" } }
```

同时所有翻译事件保留 `rawEvent`（harness 原始事件），调试对账时可溯源——opencode 消费者需要轮询对账的教训说明：**翻译层一定要保真留底**。

### 4.7 借鉴"传输无关 + 内容协商"

网关对前端默认 HTTP+SSE（简单、可穿透代理、浏览器原生 EventSource），高吞吐场景（终端输出洪流）可切 WebSocket 或二进制编码。事件模型与传输解耦，换传输不改任何业务代码。

### 4.8 借鉴"契约一等公民"

opencode 自带 OpenAPI 并从中生成 SDK 的做法值得在网关层复制：网关对前端的 API 也发布 OpenAPI 规范、事件模型发布 JSON Schema（AG-UI 1.0 正是这么做的，TS/Python/.NET SDK 全从 Schema 生成）。前后端契约可代码生成、可做漂移检测。

---

## 5. 编码示例

### 5.1 pi 适配器骨架（RPC 子进程 → 统一事件）

```typescript
// adapters/pi-adapter.ts
import { spawn } from "node:child_process";
import readline from "node:readline";

export class PiAdapter {
  private proc = spawn("pi", ["--mode", "rpc"], { cwd: this.workdir });
  private rl = readline.createInterface({ input: this.proc.stdout });

  constructor(private workdir: string, private emit: (e: CanonicalEvent) => void) {
    this.rl.on("line", (line) => this.onRpcEvent(JSON.parse(line)));
  }

  private currentMessageId?: string;

  private onRpcEvent(ev: any) {
    switch (ev.type) {
      case "agent_start":
        this.emit({ type: "RUN_STARTED", threadId: this.threadId, runId: ev.runId });
        break;
      case "message_update":
        if (ev.assistantMessageEvent?.type === "text_delta") {
          // 三段式：首 chunk 先补 START，后续发 CONTENT（或直接用 TEXT_MESSAGE_CHUNK）
          this.emit({ type: "TEXT_MESSAGE_CHUNK",
                      messageId: this.currentMessageId ??= crypto.randomUUID(),
                      delta: ev.assistantMessageEvent.delta });
        }
        break;
      case "tool_execution_start":
        this.emit({ type: "TOOL_CALL_START", toolCallId: ev.toolCallId,
                    toolCallName: ev.toolName });
        break;
      case "tool_execution_end":
        this.emit({ type: "TOOL_CALL_END", toolCallId: ev.toolCallId });
        this.emit({ type: "TOOL_CALL_RESULT", toolCallId: ev.toolCallId,
                    messageId: this.currentMessageId!, content: ev.result });
        break;
      case "agent_end":
        this.emit({ type: "RUN_FINISHED", threadId: this.threadId,
                    runId: ev.runId, outcome: { type: "success" } });
        break;
      default:
        // 未知事件不丢弃：RAW 透传 + rawEvent 保真
        this.emit({ type: "RAW", event: ev, source: "pi" });
    }
  }

  prompt(text: string) {   // 统一命令 → RPC 请求
    this.proc.stdin.write(JSON.stringify({ type: "prompt", message: text }) + "\n");
  }
  steer(text: string) {    // pi 特色能力经适配后暴露给统一 API
    this.proc.stdin.write(JSON.stringify({ type: "steer", message: text }) + "\n");
  }
}
```

### 5.2 opencode 适配器骨架（REST 控制 + SSE 事件）

```typescript
// adapters/opencode-adapter.ts
export class OpenCodeAdapter {
  constructor(private baseUrl: string, private emit: (e: CanonicalEvent) => void) {}

  async start() {
    // 事件面：订阅 SSE /event，翻译后 emit
    const es = new EventSource(`${this.baseUrl}/event`);
    es.onmessage = (msg) => this.onSseEvent(JSON.parse(msg.data));
  }

  private async onSseEvent(ev: any) {
    switch (ev.type) {
      case "message.part.updated":
        if (ev.part.type === "text")
          this.emit({ type: "TEXT_MESSAGE_CHUNK", messageId: ev.part.messageID,
                      delta: ev.part.text });
        break;
      case "permission.asked":        // 权限请求 → AG-UI interrupt 模型
        this.emit({ type: "RUN_FINISHED", threadId: ev.sessionID, runId: this.runId,
                    outcome: { type: "interrupt", interrupts: [{
                      id: ev.permissionID, reason: "tool_approval",
                      payload: ev }] }, rawEvent: ev });
        break;
      default:
        this.emit({ type: "RAW", event: ev, source: "opencode" });
    }
    // 工程要点：SSE 是 best-effort，周期性轮询 /session/{id}/message 对账
  }

  async prompt(sessionId: string, text: string) {  // 控制面：REST
    await fetch(`${this.baseUrl}/session/${sessionId}/prompt_async`, {
      method: "POST", body: JSON.stringify({ parts: [{ type: "text", text }] }),
    });
  }

  async answerInterrupt(sessionId: string, permissionId: string, approved: boolean) {
    // resume → opencode 的权限应答端点
    await fetch(`${this.baseUrl}/session/${sessionId}/permissions/${permissionId}`, {
      method: "POST", body: JSON.stringify({ response: approved ? "once" : "reject" }),
    });
  }
}
```

### 5.3 网关对前端的统一端点

```typescript
// gateway/server.ts（Fastify/Hono 皆可，示意）
app.post("/threads/:id/runs", async (req) => {
  const input: RunAgentInput = req.body;              // 直接收 AG-UI 输入模型
  const thread = registry.get(req.params.id);
  const adapter = adapters.for(thread.harness);       // "opencode" | "pi" | ...
  const run = await adapter.startRun(input, (event) => {
    eventStore.append(thread.id, event);              // 事件溯源：先落库
    sseHub.publish(thread.id, event);                 // 再广播给在线前端
  });
  return { runId: run.id };
});

app.get("/threads/:id/events", (req, res) =>
  sseHub.subscribe(req.params.id, res, {
    replayFrom: req.headers["last-event-id"],         // 断线重连：从事件库补发
  }));

app.post("/threads/:id/interrupts/:iid/answer", async (req) => {
  await adapters.for(thread.harness)
    .answerInterrupt(thread.id, req.params.iid, req.body);  // → resume
});
```

### 5.4 前端归约（可直接用官方客户端）

```typescript
import { HttpAgent } from "@ag-ui/client";

const agent = new HttpAgent({ url: `${GATEWAY}/threads/${threadId}/runs` });
await agent.runAgent({}, {
  onTextMessageContentEvent: ({ event }) => appendDelta(event.messageId, event.delta),
  onToolCallStartEvent:      ({ event }) => showToolCard(event.toolCallName),
  onCustomEvent:             ({ event }) => {
    if (event.name === "file_diff")       renderDiffView(event.value);
    if (event.name === "terminal_output") appendTerminal(event.value.chunk);
  },
  onRunFinishedEvent: ({ event }) => {
    if (event.outcome?.type === "interrupt")
      approvalCenter.push(event.outcome.interrupts);   // 统一审批中心
  },
});
```

---

## 6. 不能照搬的部分：coding 场景的特有扩展

AG-UI 面向通用对话型 Agent，以下 coding 刚需它没有原语，用 CUSTOM + 前端专用组件补：

| 需求 | 建议建模 |
|---|---|
| 文件 diff 展示与确认 | CUSTOM `file_diff` + 前端 Monaco diff 组件；高危写入走 interrupt 审批 |
| 终端输出洪流 | CUSTOM `terminal_output`，单独的高吞吐通道/二进制传输，不进主事件流 |
| 检查点与回滚 | CUSTOM `checkpoint` + `parentRunId` 分叉；worktree 快照由网关协调 |
| 多 worktree/并行任务 | 一个 thread 绑定一个 worktree；看板视图用 STATE_SNAPSHOT 汇总 |
| 权限策略 | 网关侧规则引擎（路径白名单、命令黑名单、自动批准只读工具），interrupt 只是兜底 |
| 成本/用量统计 | `BaseEvent.metadata`（token 用量后置补写，后写覆盖——AG-UI 已支持） |

---

## 7. 落地路线建议

1. **MVP（1-2 周）**：单 harness（建议先 opencode，因其自带 server/OpenAPI，适配成本最低）→ 单 adapter + 事件落库 + SSE 转发 + 一个只读 Web 会话视图 + 审批应答。
2. **第二期**：抽象出 Canonical Event Model 与 Adapter 接口，接 pi（SDK 模式进程内嵌入或 RPC 子进程），验证"换 harness 前端不改"。
3. **第三期**：多会话看板（Snapshot–Delta 推送）、审批中心（队列/策略/审计）、steering、会话分叉（parentRunId + 检查点）。
4. **第四期**：沙箱化执行（每 thread 一容器）、移动端审批、用量统计与配额。

**动手前先评估现成轮子**：

- **sandbox-agent**（rivet-dev）：开源 Rust server，跑在沙箱里，把 Claude Code / Codex / OpenCode / Cursor / Amp / Pi 统一到一个 HTTP/SSE API，含统一会话 schema、权限处理、事件持久化——与本文架构几乎同构，可直接用或作为 adapter 层参考；
- **opencode serve + `opencode web`**：如果只打算支持 opencode，官方 Web 客户端可能已够用，不必造网关；
- **AG-UI Dojo / CopilotKit**：前端侧的事件渲染与生成式 UI 组件可直接复用。

**核心判断**：这个项目的本质风险不在事件翻译（那是体力活），而在①执行隔离与安全（必须沙箱化）、②审批的可靠性（幂等、超时、审计）、③事件对账（SSE best-effort，必须有权威存储可回放）。AG-UI 提供的价值是把"交互协议"这一层的决策全部替你做完并验证过，让你把精力放在这三件真正难的事上。

---

## 附：参考来源

- AG-UI 规范：https://github.com/ag-ui-protocol/ag-ui ，https://docs.ag-ui.com
- opencode server 模式与 OpenAPI：https://opencode.ai/docs/server ，https://opencode.ai/docs/build/sdk/
- pi（badlogic / earendil-works）：https://pi.dev ，https://github.com/earendil-works/pi
- sandbox-agent（多 harness 统一 API 的现成实现）：https://sandboxagent.dev ，https://github.com/rivet-dev/sandbox-agent
- 配套阅读：《01-AG-UI协议深度分析.md》（同目录）
