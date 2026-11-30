# OpenCode / Pi 统一 Coding Agent 后端与前端交互设计

> 目标场景：把多个 coding harness 接入一个统一的大后端或 Server，为 Web 页面提供比终端更好的会话、流式输出、审批、Diff、文件和多任务交互。
>
> 本文给出可实施的架构，而不是简单地把两个 CLI 包进 HTTP 接口。依据包括 OpenCode 与 Pi 当前官方文档及源码；其中标记为“建议设计”的代码是本文新增示例，不是上游项目源码。

![OpenCode 与 Pi 统一后端架构](assets/unified-agent-backend.png)

## 研究范围与证据定位

| 项目 | 本次核对的源码快照 | 重点证据 |
|---|---|---|
| Astryx | `4025f1315e19901a4a51cbd4011f4a9b3eda99e6`；CLI `0.7.18` | manifest、统一响应、稳定错误码、build、MCP、Vibe Tests |
| OpenCode | `7e1e0293f95a07cf2451f7e0587ba7577e4a72b3` | SDK host、Server、permissions、Durable Object profile |
| Pi | `04261649196f05fad10aa1aa76b505f499e7dad2` | SDK、RPC、JSONL、事件流、Extension UI |

上游接口会演进，尤其 experimental API；落地时应固定版本，并重新运行契约测试。

## 一、先给结论

建议采用 **“统一控制面 + 隔离运行面 + 持久事件流 + 能力驱动前端”**：

```text
Web/React
   ↓ REST 命令与查询；SSE 事件；WebSocket 终端
API/BFF + Auth/RBAC
   ↓
Control Plane：项目 / 会话 / 运行 / 审批 / 审计 / 配额
   ↓
Scheduler + Runner Lease
   ↓
每任务或每工作区隔离的 Runner
   ├─ OpenCodeAdapter：官方 HTTP Server 或进程内 SDK
   └─ PiAdapter：Node/Bun 用 SDK；跨语言或进程隔离用 JSONL RPC
```

关键决策有六个：

1. **不要把所有 harness 直接嵌进一个巨型 API 进程。** 用户代码、依赖和凭据必须在隔离 Runner 中执行；控制面只管理元数据和调度。
2. **统一命令与事件契约，但不抹平能力差异。** 用 Capability Manifest 告诉前端谁支持 steer、fork、forms、diff、extension UI。
3. **把“请求已接受”和“Agent 已稳定完成”分开。** HTTP 200、Pi 的 prompt response、`agent_end` 都不能单独代表整个任务结束。
4. **事件必须先持久化再推送。** SSE 是展示通道，不是事实源；断线后通过 sequence 补拉并重新同步。
5. **审批和表单是一等持久对象。** 不能只存在于 WebSocket 消息或浏览器弹窗中。
6. **借鉴 Astryx 的“单一事实源 + manifest + 稳定错误码 + 任务包 + 持续评测”，而不是照搬它的每调用 spawn CLI 模式。**

第一阶段不必拆成很多微服务。一个模块化 Control Plane、一个事件服务、一组 Runner，加上 PostgreSQL 和队列，就足以验证核心体验。

---

## 二、OpenCode 与 Pi：集成面并不相同

### 2.1 能力对照

| 维度 | OpenCode | Pi | 对统一后端的影响 |
|---|---|---|---|
| 主要集成入口 | HTTP Server、生成的 Client、进程内 SDK | Node/Bun SDK、长驻 JSONL RPC、一次性 JSON 模式 | 两类 Adapter，不共享传输假设 |
| OpenAPI | 官方服务文档公开 OpenAPI 3.1 操作与 schema | RPC 有 TypeScript 类型和命令文档，但不是 OpenAPI HTTP 服务 | OpenCode 可生成 Client；Pi 需类型化协议客户端 |
| 会话 | session CRUD、fork、消息、inbox、context、diff 等 | 树状持久会话、navigate/fork/clone、活动 leaf | 统一保存外部 session ID 与分支映射 |
| 发送 prompt | 返回表示已排队，执行依赖事件或 wait | RPC response 表示 accepted/queued/handled；SDK Promise 语义不同 | Adapter 必须屏蔽 SDK/RPC 的完成语义差异 |
| 运行中输入 | inbox delivery mode、interrupt/resume 等 | `steer` 与 `followUp` 明确不同 | UI 提供“插入当前工作”和“完成后跟进”两个动作 |
| 流式消息 | 事件订阅；有 experimental durable session log | delta-only wire event，`message_end` 为权威完整消息 | 统一事件投影，同时保存原始事件 |
| 用户交互 | permissions、forms、question 等 | `extension_ui_request`：select/confirm/input/editor + 单向通知 | 统一为持久 InteractionRequest，并保留 harness 类型 |
| 权限策略 | 有序 allow/deny/ask 规则、组织 hard-deny policy | 官方定位是 primitives，可由扩展实现权限门、路径保护和沙箱 | 两者都必须由外层 Runner 隔离，不能信任弹窗即安全 |
| 前端定制 | Server API 很适合自有 Web 客户端 | RPC 适合自定义 UI，但 TUI 组件、主题等不能原样跨 RPC | 不承诺“把 TUI 搬进浏览器”；重建 Web 交互 |

OpenCode Server 当前参考包含 session、prompt、interrupt、diff、inbox、forms、permissions、events 等操作；其中 durable session log 和 wait 等仍是 experimental，集成时应做版本特性探测，而不是假定永久稳定。[^1^]

Pi 官方定位是 minimal harness，提供 interactive、print/JSON、RPC、SDK 四种模式，强调 extensions、skills、prompt templates 和树状会话。[^2^]

### 2.2 OpenCode：进程内 SDK 与 HTTP Server 怎么选

OpenCode SDK 在应用进程内组装 Server 和路由，不打开网络 listener；调用通过内存中的 HTTP router，并保留与网络 Client 相同的 Promise、声明错误和 `AsyncIterable` 事件流。[^3^]

真实入口很薄。源码位置：`packages/sdk/src/opencode.ts:28-42`。[opencode](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fopencode%2Fpackages%2Fsdk%2Fsrc%2Fopencode.ts&line=28&text=export%20type%20Interface%20%3D%20Omit%3COpenCodeClient%2C%20%22plugin%22%20%7C%20%22session%22%20%7C%20%22event%22%3E%20%26%20%7B "citation")

```ts
export type Interface = Omit<OpenCodeClient, "plugin" | "session" | "event"> & {
  readonly sessions: OpenCodeClient["session"]
  readonly events: OpenCodeClient["event"]
  readonly close: () => Promise<void>
}

export async function create(options: CreateOptions = {}): Promise<Interface> {
  return (await PromiseSdk.createWithHost(options)).sdk
}
```

内部宿主确实复用 Server routes 和 fetch transport；默认数据库路径是内存，同时允许调用方覆盖。源码位置：`packages/sdk/src/internal/host.ts:61-107`。[host](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fopencode%2Fpackages%2Fsdk%2Fsrc%2Finternal%2Fhost.ts&line=73&text=const%20routes%20%3D%20embed.profile "citation")

```ts
const routes = embed.profile
  ? embed.profile.routes(overrides)
  : createEmbeddedRoutes({
      ...server,
      app: { ...server.app, name: server.app?.name ?? "sdk" },
      database: { path: ":memory:", ...server.database },
    }, overrides)

const handler = runtime.runSync(serve.pipe(
  Effect.provideService(Scope.Scope, runtime.scope)
))
const transport = OwnedFetch.make(handler, runtime.dispose)
```

**选择建议：**

- 如果 Runner 本身是受支持的 TypeScript 运行时，并且希望减少进程与网络跳数，选 SDK；
- 如果希望独立升级 harness、跨语言、复用标准 OpenAPI 或把 OpenCode 当作 Runner 内独立服务，选 HTTP Server；
- 无论哪种方式，都调用 `close()` 或显式资源管理，清理 router、fibers、插件和 Location 服务；
- SDK 默认 `:memory:` 不等于生产持久化方案，必须明确配置数据库与恢复策略。

OpenCode 的 Cloudflare Durable Object profile 使用对象 SQLite、持久事件和 `blockConcurrencyWhile` 处理初始化与驱逐恢复，可作为“每会话/工作区一个 actor”的参考；但不要为了这个模式强行把全部系统迁到 Cloudflare。[^4^]

### 2.3 Pi：SDK 与 RPC 的完成语义必须分别处理

Pi SDK 文档明确：一个 `AgentSession` 拥有对话、模型、工具、队列、compaction 和 extension runtime；运行时执行 new/switch/fork 后会替换 active session，旧订阅必须重绑。[^5^]

RPC 则是长驻子进程，stdin/stdout 传 JSONL，适合语言无关集成、进程隔离、IDE 和自定义 UI。[^6^]

`RpcClient` 的真实实现用请求 ID 关联响应，并单独订阅 session events。源码位置：`packages/coding-agent/src/modes/rpc/rpc-client.ts:56-64`、`193-205`、`523-539`。[rpc-client](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fsrc%2Fmodes%2Frpc%2Frpc-client.ts&line=193&text=Send%20a%20prompt%20to%20the%20agent. "citation")

```ts
private pendingRequests: Map<string, {
  resolve: (response: RpcResponse) => void
  reject: (error: Error) => void
}> = new Map()

async prompt(message: string, images?: ImageContent[],
             streamingBehavior?: "steer" | "followUp") {
  const response = await this.send({
    type: "prompt", message, images, streamingBehavior
  })
  return this.getData<{ disposition: PromptDisposition }>(response).disposition
}
```

源码注释明确：prompt 返回只表示接收后的 disposition；若 `handled`，扩展已经处理输入，没有启动 run，不应再等待 `agent_settled`。

---

## 三、推荐服务边界：控制面统一，运行面隔离

### 3.1 各组件只承担一种职责

| 组件 | 职责 | 明确不负责 |
|---|---|---|
| Web/React | 展示、命令、审批、Diff、恢复连接 | 持有模型密钥；直接访问 harness 进程 |
| API/BFF | AuthN/RBAC、参数校验、幂等、查询聚合 | 执行用户 shell；保存明文长期凭据 |
| Control Plane | 项目、会话、run、能力、策略、审计 | 高吞吐 token 转发的唯一事实源 |
| Scheduler | 选择 Runner、租约、心跳、超时、重试 | 解释模型业务语义 |
| Event Gateway | 按权限推送、补拉、背压、在线状态 | 仅内存保存事件 |
| OpenCodeAdapter | OpenCode 命令与事件映射 | 自定义一套绕过官方 API 的会话实现 |
| PiAdapter | SDK/RPC 生命周期、JSONL 帧、Pi 事件映射 | 把 RPC 当授权边界 |
| Runner | 工作区、进程、工具、网络和资源隔离 | 跨租户共享可写目录和凭据 |

### 3.2 Runner 粒度怎么选

| 粒度 | 优点 | 风险/成本 | 建议 |
|---|---|---|---|
| 每请求新进程 | 实现简单 | 无法自然支持长会话、 steer 和状态恢复 | 仅用于一次性任务 |
| 每会话 Runner | 状态清晰、串行容易 | 会话多时资源常驻成本高 | 交互式 coding 的优先方案 |
| 每工作区 Runner，多会话串行 | 资源利用较好，环境复用 | 会话间排队 | 团队项目的默认折中 |
| 每 run Runner | 隔离和弹性最好 | 启动成本高，会话重附着复杂 | 高风险或批处理任务 |
| 所有租户共享进程 | 成本最低 | 安全与故障隔离不可接受 | 不采用 |

推荐 **逻辑上每会话一个 actor，物理上按需启动 Runner**。actor 负责顺序和状态，容器可以休眠/销毁；恢复时根据持久会话重新附着。不要把“actor 在线”与“容器永远在线”混为一谈。

### 3.3 版本与实例映射

每个 session 至少保存：

```text
tenantId / projectId / workspaceId
internalSessionId
harness = opencode | pi
harnessVersion / protocolVersion / capabilityVersion
harnessSessionId / sessionFileRef / activeLeafId
runnerId / runnerLeaseId / lastHeartbeat
modelProvider / modelId（不保存 provider secret）
status / createdAt / updatedAt
```

为 `(harness, harnessSessionId)` 建唯一约束；为 `harnessVersion` 和 Adapter 版本做兼容测试。上游标记 experimental 的接口要有 fallback，不应隐含升级。

---

## 四、统一契约：标准化语义，不标准化到“最低公分母”

### 4.1 Capability Manifest

这是最值得从 Astryx 迁移的机制。前端不应通过 `if harness === "pi"` 猜测按钮是否存在，而应读取服务端声明。

以下为**建议设计**：

```ts
type HarnessCapability = {
  harness: "opencode" | "pi";
  harnessVersion: string;
  adapterVersion: string;
  protocolVersion: string;
  features: {
    steer: boolean;
    followUp: boolean;
    fork: boolean;
    sessionTree: boolean;
    approvals: boolean;
    forms: boolean;
    diff: boolean;
    terminal: boolean;
    compact: boolean;
    extensionUI: boolean;
  };
  interactionMethods: Array<
    "permission" | "form" | "select" | "confirm" | "input" | "editor"
  >;
  eventSchemaVersion: "agent-events/v1";
};
```

Manifest 应由 Adapter 代码和契约测试生成，而非维护一份手工 JSON。每次 harness 升级跑同一场景测试，能力变化必须产生明确 diff。

### 4.2 统一事件包络

```ts
type AgentEventEnvelope<T = unknown> = {
  eventId: string;          // 全局唯一，用于去重
  tenantId: string;
  projectId: string;
  sessionId: string;        // 平台内部 ID
  runId: string;
  seq: number;              // run 内单调递增，由服务端分配
  ts: string;               // 服务端接收时间，ISO 8601
  harness: "opencode" | "pi";
  harnessVersion: string;
  type: string;             // 平台投影类型
  payload: T;
  rawRef: string;           // 原始事件存储引用
  traceId: string;
};
```

设计要点：

- `seq` 由平台分配，不依赖不同 harness 的事件顺序字段；
- `eventId` 用于消费者幂等，`seq` 用于补拉与排序，两者职责不同；
- 原始事件与统一投影都保留，避免映射错误后无法重放；
- 大段工具输出、文件和 Diff 放对象存储，事件只带引用与摘要；
- 密钥、环境变量和敏感文件内容在落库前脱敏，不能因为是“原始事件”就无限复制。

### 4.3 统一命令

```ts
type AgentCommand =
  | { type: "prompt"; text: string; delivery?: "auto" | "steer" | "followUp" }
  | { type: "abort" }
  | { type: "compact"; instructions?: string }
  | { type: "fork"; sourceEntryId: string }
  | { type: "interaction.reply"; interactionId: string; answer: unknown };
```

所有变更命令接收 `Idempotency-Key`。服务端先创建命令记录，再由会话 actor 顺序执行；重复请求返回第一次结果，避免网络重试导致 prompt 重复进入上下文。

---

## 五、生命周期：最容易做错的地方

### 5.1 推荐状态机

```text
created
  → accepted             命令通过校验并入队
  → starting             Runner 与 harness 正在启动
  → running              Agent/工具正在执行
  → waiting_for_input    审批、表单或扩展对话框等待用户
  → running              用户回复后继续
  → settling             当前低层 run 结束，检查 retry/queue/compaction
  → settled              不会继续自动工作
  → succeeded            平台业务验收完成

任一活动状态 → aborting → aborted
任一活动状态 → failed
Runner 失联 → reconnecting → running / failed / needs_recovery
```

`settled` 与 `succeeded` 也可以分离：Agent 不再自动工作，不代表测试通过或业务验收完成。如果暂时不需要业务验收，可让 settled 直接映射 succeeded，但协议中仍保留原因和结果。

### 5.2 Pi：等待 `agent_settled`，不是 prompt response 或 `agent_end`

Pi 官方文档明确：

- 成功 prompt response 只表示 accepted、queued 或 handled；
- `agent_end` 只结束低层 run，之后仍可能 retry、overflow recovery、compaction、steer 或 follow-up；
- `agent_settled` 才表示 Pi 不会继续自动工作；
- 必须在 prompt 前订阅，避免快速完成事件丢失。[^6^]

真实 `RpcClient.promptAndWait()` 也是先建立事件收集，再发送 prompt。源码位置：`rpc-client.ts:468-517`。[rpc-wait](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fsrc%2Fmodes%2Frpc%2Frpc-client.ts&line=468&text=Wait%20for%20agent%20to%20become%20idle%20(no%20streaming). "citation")

```ts
async promptAndWait(message: string, images?: ImageContent[], timeout = 60000) {
  const eventsPromise = this.collectEvents(timeout)
  await this.prompt(message, images)
  return eventsPromise
}
```

Adapter 伪代码：

```ts
async prompt(input: PromptInput) {
  const run = await runs.createAccepted(input); // 先持久化 run
  const off = pi.onEvent(event => eventSink.appendFromPi(run.id, event));
  try {
    const disposition = await pi.prompt(input.text, input.images, input.delivery);
    await runs.markDisposition(run.id, disposition);
    if (disposition === "handled") await runs.markHandled(run.id);
    // 不在此 HTTP/RPC 响应中假装整轮完成
  } catch (error) {
    off();
    await runs.markFailed(run.id, normalizeError(error));
    throw error;
  }
  // 常驻订阅由 session actor 统一管理；这里仅示意顺序
}
```

生产实现应由 session actor 在建会话时完成常驻订阅，而不是每次 prompt 添加一个可能泄漏的 listener。

### 5.3 OpenCode：prompt 200 只表示排队

OpenCode Server 文档明确：`POST /api/session/{sessionID}/prompt` 在消息排队后返回，不是 Agent 完成；调用方通过事件或 experimental wait 等待，再读取消息。[^1^]

因此统一后端可以返回：

```http
HTTP/1.1 202 Accepted
```

```json
{
  "runId": "run_01J...",
  "sessionId": "ses_01J...",
  "status": "accepted",
  "eventsUrl": "/v1/runs/run_01J.../events?after=0"
}
```

不要用 200 + 空 assistant 消息让前端误以为“任务完成但没有输出”。

---

## 六、流式事件：持久化、顺序与断线恢复

### 6.1 Pi 的 delta-only 设计值得直接借鉴

Pi 在线协议中移除累计 `partial` 快照，只传 delta 和固定大小元数据；`message_end` 带权威完整消息。源码位置：`packages/coding-agent/src/modes/json-event.ts:40-60`。[json-event](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fsrc%2Fmodes%2Fjson-event.ts&line=40&text=Remove%20cumulative%20assistant%20snapshots%20from%20streaming%20wire%20events. "citation")

```ts
const { partial: _partial, ...deltaEvent } = event
return deltaEvent

// message_start：初始消息
// deltas：构建实时显示
// message_end：权威完整消息
```

官方还说明这样可避免流体积随累计快照平方增长；客户端用 `contentIndex` 定位 block，完成时用权威内容覆盖重建值。[^7^]

统一平台可采用同样原则：

- delta 只用于即时渲染；
- 每个 content block 的 end 事件覆盖该 block；
- `message_end` 覆盖整条临时消息；
- 服务端权威消息落库后，前端以消息 ID 收敛；
- 工具 `partialResult` 是替换还是追加由工具契约决定，不能全局假设。

### 6.2 严格 JSONL 帧不是实现细节，而是正确性边界

Pi 刻意不用 Node `readline`，因为它会把 JSON 字符串中合法的 U+2028/U+2029 也当成行分隔。真实实现用 `StringDecoder` 处理 UTF-8 chunk，并只按 LF 分帧。源码位置：`packages/coding-agent/src/modes/rpc/jsonl.ts:4-54`。[jsonl](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fsrc%2Fmodes%2Frpc%2Fjsonl.ts&line=14&text=Attach%20an%20LF-only%20JSONL%20reader%20to%20a%20stream. "citation")

```ts
const decoder = new StringDecoder("utf8")
let buffer = ""

const onData = (chunk: string | Buffer) => {
  const text = typeof chunk === "string" ? chunk : decoder.write(chunk)
  // 只扫描新增文本；按 \n 分帧
}
```

自写 Pi RPC 客户端还必须持续读取 stdout，遵守 backpressure，把日志写 stderr；子进程退出时拒绝所有 pending request，不能让 Promise 永久悬挂。`RpcClient` 已在 exit/error 路径中执行 `rejectPendingRequests()`。

### 6.3 推荐投递顺序

```text
Harness 原始事件
  → Adapter 校验与标准化
  → 数据库事务：分配 seq、写 raw event、写 projection、更新 run 摘要
  → 提交事务
  → Event Gateway 发布
  → Web 客户端按 seq 幂等应用
```

**先入日志，再推送。** 如果先推送后写库，进程崩溃会产生“用户看见但历史里没有”的幽灵事件。

### 6.4 SSE 与 WebSocket 的分工

- 默认用 **SSE** 推送 run/message/tool/approval 事件；浏览器自动重连和 `Last-Event-ID` 很方便；
- 命令走普通 REST，天然支持鉴权、幂等、审计和错误码；
- 只有终端双向字节流、特殊低延迟双向场景才需要 WebSocket；
- 无论 SSE 或 WebSocket，都提供 `GET /events?after=seq` 的补拉接口。

重连流程：

```text
1. GET /sessions/:id/snapshot
2. 得到 lastSeq 与权威会话状态
3. GET /sessions/:id/events?after=lastSeq
4. 按 seq 去重并应用
5. 开启 SSE；若事件不连续，回到步骤 1
```

如果客户端保存的 seq 超过保留窗口，返回明确 `EVENT_WINDOW_EXPIRED`，前端全量重同步，而不是静默漏事件。

---

## 七、把审批、表单与扩展 UI 统一为 InteractionRequest

### 7.1 为什么不能只做一个弹窗事件

浏览器可能刷新、用户可能换手机、审批可能超时、Runner 可能重启。如果请求只在 socket 里，任何一次断线都可能让 Agent 永久等待。

建议模型：

```ts
type InteractionRequest = {
  id: string;
  tenantId: string;
  sessionId: string;
  runId: string;
  harness: "opencode" | "pi";
  harnessRequestId: string;
  kind: "permission" | "form" | "select" | "confirm" | "input" | "editor";
  status: "pending" | "answered" | "rejected" | "cancelled" | "expired";
  title: string;
  description?: string;
  risk?: {
    action: string;
    resources: string[];
    commandPreview?: string;
    diffRef?: string;
  };
  schema?: Record<string, unknown>;
  defaultAnswer?: unknown;
  expiresAt?: string;
  createdAt: string;
  answeredBy?: string;
  answer?: unknown;
  version: number; // 乐观锁，防双端重复提交
};
```

回复接口要求幂等键和 `version`。数据库事务完成“pending → answered”后，才向 harness 发送响应；若发送失败，记录 delivery 状态并由 actor 重试，而不是让用户重复回答。

### 7.2 Pi 的双向与单向 UI 要分开

Pi RPC 把 `select/confirm/input/editor` 做成 request/response，把 `notify/setStatus/setWidget/setTitle/set_editor_text` 做成 fire-and-forget；前者可 timeout/abort，后者不需要响应。[^8^]

真实 `createDialogPromise()` 创建 UUID、登记 pending map、处理 timeout/abort，并输出 `extension_ui_request`。源码位置：`packages/coding-agent/src/modes/rpc/rpc-mode.ts:95-135`。[rpc-mode](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fsrc%2Fmodes%2Frpc%2Frpc-mode.ts&line=95&text=Helper%20for%20dialog%20methods%20with%20signal%2Ftimeout%20support "citation")

```ts
const id = crypto.randomUUID()
// 注册 timeout 与 abort 清理
pendingExtensionRequests.set(id, {
  resolve: response => { cleanup(); resolve(parseResponse(response)) },
  reject,
})
output({ type: "extension_ui_request", id, ...request })
```

Pi RPC 不支持自定义 TUI 组件、footer/header、主题切换等能力；`setWidget` 也只支持字符串数组。[^8^] 所以正确做法是 **为浏览器重建组件协议**，而不是试图把终端组件工厂序列化到网页。

### 7.3 OpenCode 权限映射

OpenCode 的规则是 `action/resource/effect`，支持 `allow/deny/ask`；最后匹配规则生效，多资源操作中任何 deny 都优先。用户可 once/always/reject，always 会保存项目级 allow pattern，但 configured deny 和组织 hard-deny policy 仍优先。[^9^]

映射时保留原始 action、resource、建议保存 pattern 和风险说明。UI 不应只显示“允许吗？”，而应显示：

- 将执行什么命令或修改什么文件；
- 工作目录、网络目标和凭据范围；
- once 与 always 的差异；
- always 将保存多宽的匹配模式；
- 超时后的默认行为；
- 是否被组织策略禁止。

生产环境建议默认关闭过宽的 always，尤其是 shell `*`、任意外部目录和未知 MCP 工具。

---

## 八、前端应是一套 Agent 工作台，而不是更漂亮的聊天框

### 8.1 推荐信息架构

| 区域 | 内容 | 关键交互 |
|---|---|---|
| 左侧：项目与会话树 | 工作区、分支、活跃/等待/失败状态 | fork、切换分支、归档、搜索 |
| 中间：任务流 | 用户消息、assistant、工具调用、compaction、retry | steer、follow-up、停止、重试、定位到 Diff |
| 右侧：工作上下文 | 文件、Diff、测试、终端、运行环境 | 审查 hunk、打开文件、 rerun 测试 |
| 顶部：运行控制条 | 模型、harness、状态、token/成本、连接状态 | 切模型、查看能力、重新连接 |
| 全局审批中心 | 所有 pending InteractionRequest | 按风险筛选、批量查看但不能盲目批量允许 |
| 底部输入区 | prompt、附件、delivery mode | 明确选择“当前插入”或“完成后跟进” |

### 8.2 消息与工具不要混成一条 Markdown 流

建议把工具执行建成结构化 timeline：

```text
 assistant text
 tool_call.started       bash · pnpm test
 tool_call.progress      最近输出摘要 / 查看完整日志
 interaction.requested   需要访问外部目录
 tool_call.completed     exit 1 · 2 failed
 assistant text          根据失败测试继续修复
```

这样可以按 toolCallId 折叠、搜索、重放和关联 Diff。原始 args 可能含敏感信息，应根据策略脱敏，并限制日志长度。

### 8.3 用状态表达真实进度

不要只有一个旋转 spinner。至少展示：

- 正在启动隔离环境；
- 正在等待模型；
- 正在生成；
- 正在运行某个工具；
- 正在自动重试及原因；
- 正在 compact；
- 等待你审批；
- 已暂停/已取消；
- 连接中断，后台仍在运行；
- 已 settled，测试是否通过。

### 8.4 能力驱动的渐进 UI

- 不支持 fork 时隐藏或解释，而不是点击后才报错；
- 不支持 steer 时只显示排队；
- 不支持 diff 时提供 Git worktree diff 作为平台级 fallback，并标注来源；
- Pi 扩展请求按 manifest 注册 Web renderer；未知 renderer 使用安全 JSON 表单，不执行扩展传来的任意 JS；
- 实验能力带 visibly experimental 标记，并允许回退。

### 8.5 性能与可用性

- 长消息列表虚拟化，delta 更新限制到动画帧或短时间批处理；
- 大日志分块加载，不把整个终端历史放进 React state；
- Diff 按需加载，大文件折叠；
- 断线显示最后同步 seq 和后台状态，不清空当前内容；
- 移动端优先做“查看进度 + 审批 + 停止”，复杂 Diff 审查仍引导桌面端；
- 所有高风险操作有键盘焦点、确认和审计，不只靠颜色表达状态。

---

## 九、安全：权限弹窗不是沙箱

### 9.1 OpenCode 默认策略不能原样暴露给不受信任用户

OpenCode 官方文档显示，内置基础策略以通用 allow 开头，对 `.env` 等读取追加 ask；`external_directory` 默认允许，若不做额外规则，项目外路径不一定弹窗。组织 policy 可以把 allow/ask 硬转为 deny。[^9^]

因此生产部署至少要做：

1. 组织级 hard deny 覆盖危险 shell、外部目录和敏感路径；
2. 默认限制 external directory，不依赖项目仓库里的配置；
3. 审核“always”保存的 pattern，不能允许仓库把自身权限扩大；
4. 对无法安全解析的 shell 采用保守拒绝或人工审批；
5. 把策略判定放在服务端，浏览器只展示结果。

### 9.2 Pi 的策略由宿主明确补齐

Pi 官方把 permission gates、path protection、SSH execution、sandboxing 等列为可通过扩展构建的 primitives。[^2^] 因此统一平台不能把“Pi RPC 收到命令”视为已经授权；应在 Runner 和工具扩展两层实施 allowlist、路径保护与审批。

### 9.3 Runner 最低安全基线

| 层 | 建议 |
|---|---|
| 工作负载 | 每租户/任务独立容器或微 VM；不以多进程共享代替隔离 |
| 文件系统 | 非 root；只挂当前 workspace；rootfs 只读；禁止 host Docker socket |
| 系统权限 | 去 capabilities；seccomp/AppArmor；禁止 privileged 和宿主机敏感挂载 |
| 网络 | 默认 deny 或域名 allowlist；限制 metadata 服务与内网横向访问 |
| 凭据 | Secret Broker 发短时、最小范围 token；不写进镜像、日志和持久事件 |
| 资源 | CPU、内存、PID、磁盘、进程数、运行时长和输出大小配额 |
| 供应链 | 固定 harness 版本和镜像 digest；扩展/模板来源审查 |
| 审计 | 记录命令、审批、策略版本、Runner 镜像、模型与关键事件引用 |

控制面应向 Runner 下发“任务凭据”，而不是把全平台模型密钥、数据库连接串和对象存储管理密钥交进去。

---

## 十、稳定错误码与任务恢复

借鉴 Astryx，统一后端的错误也应让程序分支，而不是让前端匹配英文消息。

```ts
type PlatformError = {
  code:
    | "HARNESS_UNAVAILABLE"
    | "HARNESS_VERSION_UNSUPPORTED"
    | "CAPABILITY_UNSUPPORTED"
    | "RUN_ALREADY_SETTLED"
    | "INTERACTION_ALREADY_SETTLED"
    | "EVENT_WINDOW_EXPIRED"
    | "RUNNER_LOST"
    | "POLICY_DENIED"
    | "PROVIDER_RETRYING"
    | "INVALID_ARGUMENT"
    | "INTERNAL_ERROR";
  message: string;          // 给人看，可迭代
  retryable: boolean;
  suggestions?: Array<{ label: string; action: string }>;
  causeRef?: string;        // 受权限保护的诊断引用
};
```

典型恢复策略：

| 故障 | 不应做 | 应做 |
|---|---|---|
| prompt 请求超时 | 直接重发，造成重复 prompt | 用幂等键查询首次命令结果 |
| SSE 断线 | 清空消息重新开始 | 按 seq 补拉 |
| Runner 崩溃 | 把所有 pending Promise 永久悬挂 | 失败/重附着，标记 needs_recovery |
| Pi 子进程退出 | 只记录 exit code | 拒绝 pending，保存 stderr 诊断，评估会话恢复 |
| 权限等待时刷新 | 丢失弹窗 | 从 InteractionRequest 恢复 pending |
| `agent_end` | 标记全部完成 | 等 `agent_settled` 或平台等价状态 |
| 版本升级 | 默认所有事件不变 | 跑契约测试，更新 manifest 与映射 |

---

## 十一、Astryx 哪些点可以直接迁移

| Astryx 机制 | 在统一 Coding Agent 平台中的对应物 | 预期收益 |
|---|---|---|
| CLI 是单一事实源 | Adapter 定义、JSON Schema、事件文档由同一代码生成 | 避免前后端与文档漂移 |
| manifest | Harness/项目/模型 Capability Manifest | 前端按能力渲染，Agent 可自我发现 |
| `{ type, data }` | 统一命令响应与事件 envelope | 稳定解析与版本演进 |
| 稳定错误码 | 平台错误注册表与可恢复建议 | 自动恢复、可靠 UI 状态 |
| `build` 任务包 | 针对“修 bug/加功能/写测试”的上下文包 | 不只给模型工具，还给任务起点 |
| page/block/component | 项目级 Golden Task / 工作流模板 / 原子工具示例 | 提高可模仿产物质量 |
| brief/dense | 探索摘要与按需详情 | 降低 token 与页面信息噪声 |
| init/upgrade agent docs | 项目指令、策略与模板版本化更新 | 避免长期上下文腐烂 |
| drift tests | Adapter 与 harness 升级的契约测试 | 提前发现不兼容 |
| Vibe Tests | 真实编码任务、独立评审、回归基准 | 衡量完成质量，而非仅测接口连通 |

### 不应照搬的三点

1. **每工具调用 spawn CLI 不适合长会话流。** OpenCode/Pi Runner 要维护生命周期、订阅和背压。
2. **面向模型的 dense 输出不能直接等于面向用户的输出。** 审批、Diff 和审计需要完整上下文。
3. **Astryx 的路径约束不等于 Agent 执行隔离。** 统一平台仍需容器/微 VM、网络、凭据和配额体系。

---

## 十二、建议 API 与数据模型

### 12.1 最小 API

```text
GET    /v1/projects/:id/capabilities
POST   /v1/sessions
GET    /v1/sessions/:id
GET    /v1/sessions/:id/tree
POST   /v1/sessions/:id/prompts          Idempotency-Key
POST   /v1/sessions/:id/abort
POST   /v1/sessions/:id/fork
GET    /v1/sessions/:id/snapshot
GET    /v1/sessions/:id/events?after=N
GET    /v1/sessions/:id/events/stream    SSE
GET    /v1/sessions/:id/diff
GET    /v1/interactions?status=pending
POST   /v1/interactions/:id/reply        Idempotency-Key + version
POST   /v1/interactions/:id/cancel
GET    /v1/runs/:id
```

错误响应统一为 `{ error: { code, message, retryable, suggestions? } }`。事件 schema、API schema、前端 SDK 从同一 OpenAPI/JSON Schema 生成。

### 12.2 最小表集合

| 表 | 关键内容 |
|---|---|
| `projects` / `workspaces` | 租户、仓库、根目录、策略版本 |
| `agent_sessions` | harness 映射、版本、当前状态、active leaf |
| `runs` | prompt、状态、disposition、起止时间、结果 |
| `event_log` | runId、seq、type、projection、rawRef、hash |
| `interaction_requests` | 请求、风险、状态、回复、过期、版本 |
| `runner_leases` | runner、心跳、租约过期、恢复代数 |
| `commands` | 幂等键、命令、结果、执行者 |
| `audit_log` | 用户、策略、审批、配置变化、trace |

事件保留策略可按租户配置；原始大 payload 与索引分开，避免数据库被终端日志撑爆。

---

## 十三、技术选型与部署建议

### 13.1 一套务实的默认栈

- **Control Plane / Adapter：** TypeScript，便于同时复用 OpenCode 与 Pi 的官方类型；
- **HTTP：** 团队熟悉的 Fastify/Hono/NestJS 均可，重点是 schema-first，而非框架名；
- **数据库：** PostgreSQL，事务分配 seq、保存会话/运行/交互；
- **队列与租约：** Redis + 队列，或现有云队列；租约必须有 fencing token，防止旧 Runner 复活后继续写；
- **实时：** SSE + REST；终端按需 WebSocket；
- **前端：** React + 虚拟列表 + 结构化 Diff 编辑器/查看器 + 终端组件；
- **隔离：** 容器起步，高风险或强多租户场景使用微 VM；
- **观测：** OpenTelemetry trace 贯穿 API、run、Adapter、工具与模型请求。

如果控制面未来需要非 TypeScript 服务，Pi 留在独立 Node Runner，通过 RPC/内部协议通信；不要在一个进程里强行桥接所有语言。

### 13.2 不必一开始拆成微服务

推荐部署单元：

```text
control-api      一个模块化服务
event-gateway    可独立扩容
runner-worker    按工作区/任务调度
postgres + queue + object storage
```

Adapter 是 Runner 内模块，不是天然独立微服务。只有当发布周期、扩容量或故障域确实不同，再拆出去。

---

## 十四、分阶段实施路线

### 阶段 0：协议验证，不做漂亮页面

目标：证明两个 harness 的语义能被可靠统一。

- 固定 OpenCode、Pi 版本；
- 跑通 create session → prompt → stream → settled → abort；
- 验证 Pi steer/followUp/handled、message_end/agent_end/agent_settled；
- 验证 OpenCode prompt queued、events、permission/form；
- 建立第一版 event envelope、run 状态机和错误注册表；
- 用录制事件做 Adapter 单元测试。

**退出条件：** 无输出丢失、无重复 prompt、完成状态判断一致。

### 阶段 1：单租户 MVP

- 一个 Control Plane + 一个 Runner 服务；
- PostgreSQL 持久事件；
- SSE + after-seq 补拉；
- 会话列表、消息流、工具时间线、停止按钮；
- 基础审批中心；
- 每工作区容器隔离与组织默认 deny；
- Capability Manifest v1。

**退出条件：** 浏览器刷新、断网、Runner 重启后，会话与 pending 审批可恢复。

### 阶段 2：真正提高开发体验

- 会话树/fork；
- Diff 审查、测试视图、终端；
- steer 与 follow-up；
- token/成本/模型视图；
- 项目任务模板与 Golden Examples；
- 移动端审批与通知；
- harness 升级契约测试。

**退出条件：** 用户不必打开终端，即可完成主要编码—审查—审批闭环。

### 阶段 3：多租户与企业能力

- 微 VM 或更强隔离；
- Secret Broker、网络 egress、配额；
- RBAC、组织策略、审计导出；
- Runner 自动伸缩与跨区域容灾；
- 真实任务基准、独立 Judge、回归门禁；
- 按版本灰度升级 harness。

---

## 十五、测试矩阵与验收指标

### 15.1 必测故障

| 场景 | 预期 |
|---|---|
| prompt 响应前断网 | 幂等查询，不重复进入会话 |
| 快速任务在订阅前完成 | 从持久事件补回，不丢 settled |
| SSE 中断 30 秒 | after-seq 无缺口恢复 |
| 事件重复投递 | eventId/seq 幂等，不重复渲染 |
| Pi 输出含 U+2028/U+2029 | JSONL 记录不被错误拆分 |
| Runner 在工具中途崩溃 | pending 被拒绝或恢复，UI 明确显示 |
| 审批时刷新页面 | pending 请求恢复，答案不重复提交 |
| Agent 自动 retry | `agent_end` 后仍保持 running/settling |
| 会话 fork/switch | Pi 旧订阅解绑并重新绑定 |
| 大日志/大 Diff | 有分块和对象存储，不阻塞主数据库 |
| harness 次版本升级 | manifest/契约测试暴露变化 |

### 15.2 指标不要只看“接口成功率”

建议至少跟踪：

- accepted 延迟、首个可见事件延迟；
- 事件缺口率、重复率、重连恢复时间；
- run 状态误判率（尤其 accepted/end/settled）；
- pending interaction 平均等待与过期率；
- Runner 启动失败、失联、恢复成功率；
- 无效工具调用率、审批拒绝率、危险策略拦截率；
- 每成功任务 token/成本，而非每请求成本；
- 真实编码任务的测试通过率、人工接受率、回滚率；
- 按 harness、模型、版本、项目类型分组的回归趋势。

Astryx 的 Vibe Tests 方法在这里同样适用：任务描述用户目标，不把实现答案写进 prompt；执行与评审隔离；保留对照与历史趋势。[^10^]

---

## 十六、最终建议

如果只能先做五项，按以下顺序：

1. **定义 run 状态机和持久事件 envelope。** 这是所有页面正确性的基础。
2. **做 OpenCodeAdapter 与 PiAdapter，但用 Capability Manifest 保留差异。** 不追求虚假的完全一致。
3. **实现 SSE + after-seq + snapshot 恢复。** 让刷新和断线成为正常情况。
4. **把审批/表单做成持久 InteractionRequest。** 这是 Web 工作台相对终端最有价值的交互之一。
5. **隔离 Runner 与服务端策略先于扩大用户量。** 权限弹窗不是安全边界。

Astryx 给这个场景最大的启发是：**优秀 Agent 产品不是把工具暴露给模型，而是让能力、上下文、执行、错误和评测形成一套可演进的系统。** 对你的统一后端而言，Capability Manifest 和稳定事件契约就是这套系统的起点。

[^1^]: OpenCode Server 官方参考：OpenAPI 3.1、session/prompt/interrupt/diff/inbox/forms，以及 prompt 仅排队和 experimental durable log。[官方文档](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fserver%2F&text=Send%20a%20user%20message%20and%20start%20the%20agent%20unless%20resume%20is%20false. "citation")
[^2^]: Pi 官方首页：四种模式、树状会话、steer/follow-up、扩展与 primitives 定位。[官方网站](kimi-cite://web?url=https%3A%2F%2Fpi.dev%2F&text=Pi%20is%20a%20minimal%20agent%20harness. "citation")
[^3^]: OpenCode SDK 官方指南：进程内路由、无网络 listener、与网络 Client 相同的事件和错误接口、显式资源释放。[官方文档](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fbuild%2Fsdk%2F&text=It%20opens%20no%20HTTP%20listener%20and%20adds%20no%20network%20hop%20between%20the%20client%20and%20server. "citation")
[^4^]: OpenCode Cloudflare 指南：Durable Object SQLite、持久事件、`blockConcurrencyWhile` 和宿主生命周期。[官方文档](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fbuild%2Fsdk%2Fcloudflare%2F&text=This%20profile%20uses%20the%20object%E2%80%99s%20SQLite%20storage%2C%20persists%20durable%20events%20for%20eviction%20recovery "citation")
[^5^]: Pi SDK 文档：session ownership、持久树、运行时替换后的订阅重绑，以及 SDK prompt 与 `agent_settled` 语义。[sdk](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fdocs%2Fsdk.md&line=26&text=Session%20lifecycle "citation")
[^6^]: Pi RPC 文档：长驻 JSONL、ID 关联、prompt disposition、先订阅、`agent_end` 与 `agent_settled` 的区别。[rpc](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fdocs%2Frpc.md&line=58&text=Run%20lifecycle "citation")
[^7^]: Pi JSON Event Stream：delta-only、`contentIndex`、权威 block/message 覆盖和工具生命周期。[json](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fdocs%2Fjson.md&line=70&text=Reconstruct%20streaming%20messages "citation")
[^8^]: Pi RPC Extension UI：双向 dialog、单向通知、timeout/abort 和 TUI 能力限制。[rpc-extension-ui](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fpi%2Fpackages%2Fcoding-agent%2Fdocs%2Frpc-extension-ui.md&line=1&text=RPC%20Extension%20UI "citation")
[^9^]: OpenCode Permissions：有序规则、最后匹配、多资源 deny 优先、once/always/reject、external directory 默认行为和组织 hard-deny。[官方文档](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fpermissions%2F&text=The%20default%20policy%20allows%20external_directory "citation")
[^10^]: Astryx Vibe Tests：子代理隔离、独立 Judge、UX 导向 prompt 和 nightly evaluation。[项目 Wiki](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fmeta%2Fastryx%2Fwiki%2FVibe-Tests&text=Prompt%20Design%20%E2%80%94%20writing%20prompts%20that%20describe%20UX%2C%20not%20components "citation")
