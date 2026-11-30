# OpenCode / Pi 服务端集成：面向 Web 工作台的沙盒架构与实施方案

> 场景：将 OpenCode、Pi 等 coding harness 集成到一个统一的大后端或 Server，并提供比终端更好的页面、流式消息、工具时间线、Diff、审批、文件与多会话交互。
>
> 本文给出的是一套新增的方案设计，不把示例代码冒充 OpenCode、Pi 或 External Sandbox 的上游实现。官方接口会演进，落地时应固定版本并重新运行契约测试。

![Coding Agent Server 沙盒架构](assets/server-sandbox-architecture.png)

## 一、先给结论：不要做一个“装所有 Agent 的大进程”

推荐采用 **集中控制面 + 每会话可信 Session Runner + 每会话／工作区独立执行沙盒** 的混合结构：

```text
浏览器
  │ 只访问产品 API / SSE / 受控终端 WebSocket
  ▼
API Gateway + AuthN/RBAC
  ▼
集中控制面：session / run / lease / event / approval / audit
  ▼
每会话 Session Runner：OpenCode 或 Pi + Adapter
  │ 不运行不可信项目代码
  ▼
Sandbox Broker：分配并绑定执行环境
  ▼
每会话或每工作区执行沙盒：bash / read / edit / grep / workspace
  │
  ├─ 默认无网；需要联网时经 Egress Policy Proxy
  └─ 使用独立 workspace volume / snapshot，而非任意宿主目录直挂
```

核心决策有八个：

1. **浏览器不直连 External Sandbox。** 原协议的 loopback 防护不是远程多租户认证，所有请求必须经产品 Gateway 授权。
2. **Agent 控制面与工具执行面分离。** Runner 管模型、会话和工具适配；执行沙盒管命令、文件、网络和资源。
3. **Runner 也不运行不可信项目代码。** 否则只需污染一个构建脚本或工具实现，就能绕过执行沙盒。
4. **多租户不可信负载优先 microVM / 强隔离。** 普通容器只适合可信或低风险内部场景，不能因“协议相同”而视为等价。
5. **权限弹窗不是 OS 沙盒。** allow/ask/deny 是产品和策略层，最终边界由 guest、volume、网络与凭据代理执行。
6. **统一事件，但不抹平能力差异。** OpenCode 与 Pi 的完成语义、交互和工具覆盖不同，Adapter 必须归一化并保留原始事件。
7. **事件先持久化，再推送。** 页面重连靠 cursor 补拉，不能把一次 WebSocket 连接当事实源。
8. **工作区是一等资源。** 它拥有配额、快照、Diff、恢复和销毁策略，不只是沙盒启动参数里的一个 mount。

这套结构保留了 External Sandbox 最有价值的“控制面在外、执行面在内”，同时补上生产服务所需的身份、租户、调度、事件恢复与长任务能力。

---

## 二、威胁模型：先定义“谁不可信”

### 2.1 不可信输入不止 shell 命令

| 来源 | 可能的攻击或事故 | 必须设置的边界 |
|---|---|---|
| 用户 prompt | 诱导读取秘密、删除文件、访问内网 | 工具策略 + guest + 网络默认 deny |
| 仓库内容 | 恶意 README、AGENTS、配置、依赖脚本 | 项目资源加载白名单；禁止自动执行仓库插件 |
| 依赖与安装脚本 | 供应链代码、反向 shell、数据外发 | 独立执行沙盒、受控 egress、最小凭据 |
| MCP / 扩展 | 未覆盖的宿主工具、宿主文件访问 | 可信 Runner 显式加载；未覆盖工具默认阻断 |
| 浏览器客户端 | 越权指定 sandbox URL、session 或宿主路径 | 服务端绑定资源；忽略客户端任意内部地址 |
| 其他租户 | 跨会话读取工作区、日志或 token | 每租户授权、每会话资源绑定、独立 volume |
| 慢客户端 / 失控进程 | 内存增长、进程泄漏、磁盘耗尽 | 全链路有界队列、背压、取消和配额 |

### 2.2 四种不建议直接用于生产的简化方案

**方案 A：在中央 API 进程里直接嵌入所有 Agent。**

优点是开发快，缺点是工具、插件、子进程和凭据共享宿主信任域；一个会话失控就可能影响整个服务。不建议用于多租户或不可信仓库。

**方案 B：每个会话启动一个完整 OpenCode / Pi 容器，所有工具都在其中。**

比 A 好，但模型密钥、会话状态和项目副作用仍耦合；也难以把工具协议与 harness 升级解耦。可用于可信单用户原型，不是本文首选。

**方案 C：只设置 harness 的 `allow/ask/deny`。**

它能改善交互，但动态 shell、外部目录、MCP、code mode 和扩展会增加覆盖难度。权限检查应保留为产品层，不能替代内核／VM 边界。

**方案 D：让浏览器直接连沙盒的 `/exec/ws`。**

这会把内部拓扑、执行接口和授权问题暴露给客户端。生产环境必须由 Gateway 或 Runner 代理，并在服务端重新鉴权。

---

## 三、组件职责与信任边界

| 组件 | 负责 | 明确不负责 | 推荐隔离 |
|---|---|---|---|
| Web 工作台 | 展示、发送意图、审批、重连 | 选择任意宿主路径或内部 sandbox URL | 浏览器安全边界 |
| API Gateway | AuthN、RBAC、租户、幂等、限流 | 执行 Agent 或项目命令 | 公共服务 |
| Control Plane | session/run/lease、策略、审批、事件索引 | 保存明文模型／工具密钥 | 可信服务 |
| Scheduler / Broker | Runner 与 sandbox 生命周期、配额、绑定 | 解释模型消息 | 可信服务 |
| Session Runner | 驱动 OpenCode / Pi、归一化事件、调用沙盒 | 运行不可信项目代码 | 每会话进程或工作负载 |
| Execution Sandbox | Bash、文件、搜索、进程组、资源限制 | 持有模型密钥、决定用户权限 | microVM 优先 |
| Event Log | 持久事件、cursor、审计与投影重建 | 作为实时传输的唯一实现 | PostgreSQL / append log |
| Workspace Service | volume、snapshot、Diff、制品导出 | 任意宿主目录 bind mount | 每租户／工作区 |
| Egress Proxy | 目标授权、DNS/IP 校验、secret 替换 | 信任 guest 自行声明目标 | 独立网络策略层 |
| Credential Broker | 短期、最小权限、按用途签发秘密 | 把秘密写入 guest 环境 | 控制面信任域 |

### 3.1 为什么 Runner 与执行沙盒都要每会话隔离

只隔离执行沙盒还不够：Pi 扩展和 OpenCode 插件本身仍是代码，可能读取 Runner 的宿主环境。每会话 Runner 将这类风险限制在单个会话内；Runner 不运行项目代码，则避免把构建脚本直接带入控制面。

推荐信任关系：

```text
Control Plane  → 信任其配置与授权结果
Session Runner → 仅信任固定版本 harness + 审核过的 Adapter
Sandbox        → 运行不可信命令和依赖
Workspace      → 内容不可信；即使路径文本合法也不代表安全
Browser        → 永远不可信，所有 ID 与权限在服务端重查
```

---

## 四、统一领域模型：Session、Run、ToolCall、Sandbox 分开

不要把所有状态都塞进一个 `session.status`。

| 对象 | 关键字段 | 生命周期 |
|---|---|---|
| `Workspace` | tenantId、repository、volumeId、snapshotId、quota | creating → ready → snapshotting → archived |
| `Session` | tenantId、userId、harness、runnerId、workspaceId、externalSessionId | creating → ready → suspended → closed |
| `Run` | runId、sessionId、promptId、state、acceptedAt、settledAt | accepted → active → waiting_input → settled / failed / cancelled |
| `ToolCall` | toolCallId、runId、name、argsRef、state、sandboxExecId | proposed → authorized → running → completed / failed / cancelled |
| `Sandbox` | sandboxId、ownerSessionId、imageDigest、backend、lease、state | provisioning → ready → draining → destroyed |
| `Interaction` | interactionId、runId、kind、payload、expiresAt、resolution | pending → resolved / rejected / expired / cancelled |
| `Event` | eventId、sessionId、runId、seq、type、occurredAt、payload | append-only |

关键不变量：

- 一个活跃 Session 只能绑定一个 Runner lease；
- Runner 只能使用控制面分配给该 Session 的 sandboxId；
- ToolCall 只能属于一个 Run 和一个 Sandbox 执行；
- Run 的 `accepted`、`active`、`settled` 是不同事件；
- Interaction 必须持久化，浏览器刷新后仍可恢复；
- 所有时间戳使用 UTC，展示层再转本地时区。

---

## 五、OpenCode 适配：使用官方 Server / SDK，但重写工具执行路径

### 5.1 Server 与进程内 SDK 怎么选

OpenCode 官方是 client-server 架构，Server 持有 session、plugin、permission 等应用状态。当前 HTTP 参考包含 session create/prompt/interrupt、message、diff、event、form、permission 等操作；其中标为 experimental 的接口应做版本探测。[OpenCode Server](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fserver%2F&text=Returns%20once%20the%20message%20is%20queued%2C%20not%20when%20the%20agent%20finishes "citation")

如果 Runner 是 TypeScript / Bun，进程内 SDK 是更直接的适配点：它在应用内组装 Server，通过内存 HTTP router 调用，不开放网络 listener。

```ts
// OpenCode 官方 SDK 形态；生产还需显式资源、工具和权限配置。
import { OpenCode } from "@opencode/sdk"

await using opencode = await OpenCode.create()
const session = await opencode.sessions.create({
  location: { directory: "/workspace" },
})

await opencode.sessions.prompt({
  sessionID: session.id,
  text: "Review the current changes",
})

for await (const event of opencode.events.subscribe()) {
  // 建议：先写统一 Event Log，再推送给前端。
  console.log(event.type)
}
```

`OpenCode.create()` 的所有权属于调用方，关闭时要释放 router、Location services、fibers 和插件注册。[OpenCode SDK](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fsdk%2F&text=It%20opens%20no%20HTTP%20listener%20and%20adds%20no%20network%20hop%20between%20the%20client%20and%20server. "citation")

选择建议：

| Runner 环境 | 建议 |
|---|---|
| TypeScript / Bun、需要直接控制插件和资源 | 进程内 SDK |
| 非 TypeScript 控制服务、已有独立 OpenCode 进程 | 官方 HTTP Server + 生成 Client |
| 不可信项目插件或配置 | 两者都不能自动加载；先固定可信 Runner 镜像 |
| 需要跨会话共享 Server | 谨慎；每会话 Runner 更容易隔离与回收 |

### 5.2 `prompt` 返回不等于任务完成

OpenCode 当前 `session.prompt` 文档明确：响应表示消息已排队，不是 Agent 已完成。Adapter 应将其映射成 `run.accepted`，再消费执行事件，最终产生 `run.settled` 或 `run.failed`。不要只用一次 HTTP 200 关闭前端 loading。

同理，OpenCode 的 `session.shell` 是一个真实执行入口。若保留该 API，必须确认它也进入执行沙盒；否则它会形成绕过自定义工具的本地执行通道。

### 5.3 permissions 是产品层，不是隔离层

OpenCode 的 `allow/ask/deny` 很适合构建审批体验，规则按顺序匹配，后匹配规则优先；但默认策略允许 `external_directory`，必须显式添加 ask 或 deny。[OpenCode Permissions](kimi-cite://web?url=https%3A%2F%2Fopencode.ai%2Fdocs%2Fpermissions%2F&text=The%20default%20policy%20allows%20external_directory%2C%20so%20external%20paths%20are%20not%20prompted%20unless%20you%20add%20a%20rule. "citation")

建议基础策略：

```jsonc
{
  "permissions": [
    { "action": "external_directory", "resource": "*", "effect": "deny" },
    { "action": "execute", "resource": "*", "effect": "deny" },
    { "action": "shell", "resource": "*", "effect": "ask" },
    { "action": "read", "resource": "*.env", "effect": "deny" },
    { "action": "read", "resource": "*.env.*", "effect": "deny" }
  ]
}
```

这只是 Runner 内部策略示例，不是安全边界。真正的 path 限制由 sandbox workspace 决定；`execute`、MCP 和其他工具若业务需要开启，必须逐一验证其最终执行位置。

### 5.4 工具重定向要先做适配 spike，不能靠假设

不能未经当前版本源码和端到端测试，就声称一个 OpenCode 插件必然能：

- 覆盖全部同名内置工具；
- 拦截 code mode、MCP、subagent 和用户 shell 的全部路径；
- 保证格式化器、LSP、patch、worktree 等附属操作也进入 guest。

推荐先做一个小型 spike：

1. 固定 OpenCode 版本与 Runner 镜像；
2. 只启用 `shell/read/edit/write/grep/glob` 等明确适配的工具；
3. 禁用不需要的内置工具、MCP、code mode 与项目插件；
4. 在 Runner 宿主放置 canary 文件，在 guest workspace 放置同名不同内容文件；
5. 对每种工具断言读取到的是 guest 内容，且宿主审计没有本地执行；
6. 沙盒断开后必须失败，不能回退宿主；
7. 通过后再扩展工具集合。

---

## 六、Pi 适配：Node/Bun 用 SDK，跨语言或进程隔离用 RPC

### 6.1 SDK 路径

Pi 官方 SDK 将 `AgentSession` 嵌入 Node.js / Bun，可显式控制 model、session manager、resource loader 和 tools。

```ts
import { createAgentSession } from "@earendil-works/pi-coding-agent"

const { session } = await createAgentSession({
  // 生产建议显式传入受控 cwd、SessionManager、ResourceLoader 和 tools。
})

const unsubscribe = session.subscribe((event) => {
  // message_update / tool_execution_* / agent_settled → 统一事件信封
})

try {
  await session.prompt("Review this workspace")
} finally {
  unsubscribe()
  session.dispose()
}
```

SDK 的 `prompt()` 对 accepted run 会在 run 完成后 resolve；这与 RPC response 的 accepted/queued/handled 语义不同，Adapter 不应把两者直接暴露成同一个前端完成信号。[Pi SDK](kimi-cite://web?url=https%3A%2F%2Fraw.githubusercontent.com%2Fearendil-works%2Fpi%2Fmain%2Fpackages%2Fcoding-agent%2Fdocs%2Fsdk.md&text=For%20an%20accepted%20agent%20run%2C%20it%20resolves%20after%20the%20run%20finishes%2C%20including%20automatic%20retries. "citation")

Pi SDK 默认不加载 CLI 的 codemode、tool_search 和 MCP 内置扩展；宿主应显式控制 ResourceLoader 与工具集，而不是继承开发机的全部配置。[Pi SDK](kimi-cite://web?url=https%3A%2F%2Fraw.githubusercontent.com%2Fearendil-works%2Fpi%2Fmain%2Fpackages%2Fcoding-agent%2Fdocs%2Fsdk.md&text=The%20CLI%20loads%20codemode%2C%20tool_search%2C%20and%20MCP%20as%20built-in%20extensions.%20SDK%20sessions%20do%20not "citation")

### 6.2 RPC 路径

跨语言或希望 Pi 处于独立子进程时，使用 `pi --mode rpc --no-session`。RPC 是长驻子进程上的 JSONL command/response/event 流，不是一次性 CLI 输出。

实现时有四个容易出错的点：

1. **严格按 LF 分帧。** 不能使用会把 U+2028 / U+2029 当换行的通用 readline；
2. **按 ID 关联 response。** 异步处理意味着不能按返回顺序匹配；
3. **持续读取 stdout。** Pi 遵守 stdout backpressure，客户端不读会卡住进程；日志走 stderr；
4. **先订阅再 prompt。** 否则可能错过快速完成事件。[Pi RPC](kimi-cite://web?url=https%3A%2F%2Fraw.githubusercontent.com%2Fearendil-works%2Fpi%2Fmain%2Fpackages%2Fcoding-agent%2Fdocs%2Frpc.md&text=Read%20stdout%20as%20a%20byte%20or%20UTF-8%20stream%20and%20split%20records%20only%20on%20LF. "citation")

### 6.3 等待 `agent_settled`，而不是 `agent_end`

RPC 的成功 `prompt` response 只说明 accepted、queued 或 handled。`agent_end` 只表示一次低层 run 结束，之后仍可能有 retry、compaction、steering 或 follow-up；真正“不再自动继续”的信号是 `agent_settled`。若 disposition 是 `handled`，没有 run 启动，也不应等待 settled。[Pi RPC](kimi-cite://web?url=https%3A%2F%2Fraw.githubusercontent.com%2Fearendil-works%2Fpi%2Fmain%2Fpackages%2Fcoding-agent%2Fdocs%2Frpc.md&text=Wait%20for%20agent_settled%20when%20the%20client%20needs%20to%20know%20Pi%20will%20not%20continue%20automatically. "citation")

统一映射建议：

| Pi 原始信号 | 产品事件 | 前端行为 |
|---|---|---|
| prompt response `started/queued` | `run.accepted` | 显示已接受，不显示完成 |
| message delta | `message.delta` | 增量渲染 |
| tool execution start/end | `tool.started/completed` | 更新工具卡片 |
| `agent_end` | `agent.run_ended` | 保留内部状态，不一定停止 loading |
| `agent_settled` | `run.settled` | 结束活跃状态，刷新 Diff |
| abort / process failure | `run.cancelled/failed` | 显示可恢复错误与日志 |

---

## 七、执行沙盒：复用 External Sandbox 协议，但增加生产控制层

### 7.1 可以直接复用的部分

| External Sandbox 设计 | 在本方案中的位置 |
|---|---|
| `POST /exec` | Runner 内部短命令与 conformance 测试 |
| `WS /exec/ws` | 流式工具执行、stdin、取消、进程组终态 |
| `WS /codex` | 需要多路进程与文件 RPC 的适配器 |
| `/health` + mounts | Runner 启动时环境发现、cwd 与路径映射 |
| fresh shell 语义 | 注入 harness 系统提示与工具 description |
| 严格 URL / base64 / 结果校验 | Runner 的 sandbox client |
| stdin ack 与有界缓冲 | 背压、慢消费者和资源防护 |
| guest 内完整日志 | 模型可继续读取的排错材料 |
| 默认无网 + allow-list proxy | Egress Policy Proxy |
| 黑盒 conformance suite | 每次后端或协议升级的兼容门禁 |

### 7.2 生产必须新增的部分

| 缺口 | 生产扩展 |
|---|---|
| loopback 服务，无远程多租户认证 | mTLS / workload identity；Gateway 与 Runner 双层鉴权 |
| revision 1 无 wire 版本协商 | `protocolVersion`、capability manifest、升级与降级规则 |
| 没有 session/run 关联 | 每个执行带 sandboxExecutionId、sessionId、runId、toolCallId |
| 最大 300 秒 timeout | 长任务任务化、心跳、持久日志、租约与恢复，不只放大 timeout |
| 可写宿主 mount | workspace volume、snapshot、Diff、保留与销毁策略 |
| 单机 activeCommands | 集群级 CPU、内存、PID、磁盘、网络、并发与队列配额 |
| 本地 browser token | 产品用户身份、RBAC、短期 execution capability |
| 协议兼容测试 | 逃逸、SSRF、资源耗尽、跨租户、供应链与故障恢复测试 |

### 7.3 服务端绑定，而不是客户端传 URL

浏览器只提交业务意图：

```json
{
  "sessionId": "ses_123",
  "text": "修复失败测试",
  "idempotencyKey": "01J..."
}
```

控制面根据 Session 查询 runnerId、workspaceId 和 sandboxId。以下来自浏览器的字段一律忽略或拒绝：

```text
sandboxUrl、hostPath、containerName、internalToken、runnerAddress
```

Sandbox Broker 向 Runner 下发短期、单会话、单用途的 execution capability；每次调用在沙盒侧再次验证绑定与配额。这样即使前端被 XSS 或用户篡改请求，也不能把执行转向任意内网服务。

---

## 八、统一 API 与持久事件协议

### 8.1 对外 API 建议

| API | 用途 |
|---|---|
| `POST /v1/workspaces` | 创建／恢复快照工作区 |
| `POST /v1/sessions` | 选择 harness、workspace、模型与策略 |
| `POST /v1/sessions/{id}/prompts` | 幂等提交 prompt，返回 runId |
| `POST /v1/runs/{id}/cancel` | 取消模型与活动工具 |
| `GET /v1/sessions/{id}` | 获取当前状态投影 |
| `GET /v1/sessions/{id}/events?after=cursor` | 补拉事件 |
| `GET /v1/sessions/{id}/stream` | SSE 实时事件，携带 Last-Event-ID |
| `POST /v1/interactions/{id}/reply` | 权限、表单或选择回复 |
| `GET /v1/sessions/{id}/diff` | 按 run 或消息范围获取 Diff |
| `GET /v1/sessions/{id}/files` | 有界文件树与内容读取 |
| `WS /v1/tools/{toolCallId}/terminal` | 受控终端流；每帧重新关联权限与生命周期 |

SSE 适合服务器到浏览器的消息与状态；stdin 丰富的终端使用 WebSocket。两者都读取同一 Event Log，不各自维护真相。

### 8.2 统一事件信封

```json
{
  "eventId": "evt_01J...",
  "sessionId": "ses_123",
  "runId": "run_456",
  "seq": 182,
  "type": "tool.output",
  "occurredAt": "2026-11-29T14:00:00.000Z",
  "payload": {
    "toolCallId": "tool_789",
    "stream": "stdout",
    "dataRef": "blob://...",
    "encoding": "base64"
  },
  "harness": {
    "name": "pi",
    "version": "pinned-version",
    "rawType": "tool_execution_update"
  }
}
```

建议规则：

- `seq` 在 Session 内单调递增，由单一持久化路径分配；
- 大输出和大 Diff 放对象存储，事件只保存 `dataRef`、大小、摘要与保留期；
- 原始 harness 事件保留 `rawRef`，统一 payload 供前端稳定消费；
- 先提交事件和状态投影，再向 SSE/WS publish；
- publish 失败不回滚事件；客户端用 cursor 补拉；
- cursor 过期时返回明确 `RESYNC_REQUIRED`，前端获取 snapshot 后继续；
- 所有事件有大小上限、速率上限和租户级保留策略。

### 8.3 Run 状态机

```text
prompt received
     │
     ▼
 accepted ────────────────► rejected
     │
     ▼
  active ◀───────────────┐
     │                   │
     ├─► waiting_input ──┘  （审批 / 表单解决后）
     │
     ├─► cancelling ─► cancelled
     │
     ├─► failed
     │
     └─► settled
```

`settled` 不必然代表代码正确，只代表本次自动工作已稳定结束；测试结果和 Diff 仍是独立事实。取消需要同时传播到 harness、活动 WebSocket 和 guest 进程组，并等待最终工具事件，避免页面已取消而命令仍写文件。

---

## 九、前端交互：围绕可恢复时间线，而不是围绕终端文本

### 9.1 推荐页面结构

| 区域 | 展示内容 | 数据来源 |
|---|---|---|
| 会话树 | 多任务、分支、活跃／等待／完成状态 | Session + Run 投影 |
| 消息时间线 | 用户、assistant delta、压缩、重试、错误 | 统一事件 |
| 工具卡片 | 工具名、参数摘要、状态、耗时、退出码、输出 | ToolCall + sandbox 事件 |
| 终端抽屉 | stdout/stderr、受控 stdin、取消 | 同一 ToolCall 的实时流 |
| Diff 视图 | 每文件变更、run 范围、快照比较 | Workspace Service |
| 审批中心 | 权限、表单、过期、拒绝理由、审计 | Interaction |
| 沙盒面板 | backend、镜像摘要、资源、网络策略、挂载 | Sandbox + health |
| 文件与制品 | 文件树、下载、测试报告、构建产物 | Workspace / Blob |
| 审计视图 | 谁批准、访问何 origin、是否替换凭据 | Event Log / Proxy audit |

### 9.2 不要只显示原始 stdout

工具卡片应将“模型看到了什么”和“完整执行日志”分开：

- 模型结果：工具返回给 harness 的截断文本和结构化结果；
- 完整日志：guest 内文件或 Blob Store 对象；
- 前端预览：有界、可搜索、可下载；
- 安全提示：输出是否截断、是否超时、是否因上限终止。

External Sandbox 的“完整日志保存在 guest”值得保留；服务端可额外把日志归档到对象存储，但不能只给模型一个它无法访问的宿主路径。

### 9.3 断线与刷新体验

1. 页面打开时并行获取 Session snapshot 和最新 cursor；
2. SSE 从 cursor 后继续；
3. 若发现 seq 缺口，停止增量渲染并补拉；
4. 待审批 Interaction 从持久状态恢复，不依赖旧 WebSocket；
5. Runner 重启后先上报 lease 和工具真实状态，再允许新 prompt；
6. 对无法确认的工具显示 `unknown / reconciling`，不要乐观显示成功。

---

## 十、工作区、快照、网络与凭据

### 10.1 不直接挂用户宿主目录

原项目的实时可写 mount 很适合本地 coding Agent，但服务端多租户场景应改为：

```text
Git / 上传 / 模板
      ▼
Workspace Service：每租户、每工作区 volume
      ▼
创建 snapshot S0 → 挂载到执行沙盒
      ▼
Run 完成 → 计算 Diff → snapshot S1 → 保留／导出
```

建议：

- 每会话写层或 copy-on-write snapshot；
- 路径 canonicalization 与 symlink 测试在 guest 内完成；
- 默认禁止访问 Runner 文件系统和控制面 metadata 服务；
- Diff 与快照按 runId 关联；
- 用户明确“应用变更”后才同步到长期分支或外部仓库；
- 销毁 sandbox 不自动销毁需要保留的 volume，二者生命周期分开。

### 10.2 网络默认 deny

最小默认策略：

```yaml
network:
  default: deny
  allow:
    - origin: "https://registry.example.org"
      methods: ["GET", "HEAD"]
      paths: ["/allowed/package/path"]
  dns:
    resolveAt: host-proxy
    rejectPrivateAddresses: true
    revalidateOnRedirect: true
  credentials:
    injectAt: host-proxy-only
```

代理需要：

- guest 无法选择任意宿主目标；
- 精确 origin/method/path 授权；
- DNS 解析与目标 IP 校验，防私网 SSRF 和 DNS rebinding；
- redirect 重新授权；
- 请求与响应大小、流速、连接数和时长上限；
- 策略更新后撤销不符合新策略的现有连接；
- 审计中不记录真实 secret。

### 10.3 凭据分层

| 凭据 | 存放位置 | guest 是否可见 |
|---|---|---|
| 模型 API key | 控制面 / Runner 的受控 secret store | 否 |
| 产品用户 token | Gateway | 否 |
| execution capability | Runner → 指定 sandbox，短期单用途 | 仅传输所需凭据 |
| 第三方工具 token | Credential Broker / Egress Proxy | 只见 placeholder |
| Git 写权限 token | 短期、最小 scope，按操作签发 | 尽量否；必要时限定到单次任务 |

literal secret redaction 只能作为补充。被允许的上游仍可能编码、拆分或变换秘密；真正控制靠最小权限、短生命周期、目标绑定、审计和撤销。

---

## 十一、隔离与资源配额建议

### 11.1 后端选择

| 场景 | 推荐 |
|---|---|
| 本地单用户、协议和 UI 原型 | v86 / 现有 External Sandbox 后端 |
| macOS 可信内部开发 | Apple Container，明确容器边界与挂载风险 |
| 需要完整 VM 的本地验证 | Quicksand / QEMU |
| 云端多租户不可信仓库 | microVM 或等价强隔离，配合独立节点与网络策略 |
| 可信内部低风险自动化 | 硬化容器可用，但仍需 seccomp/AppArmor、只读根、PID/磁盘/网络限制 |

### 11.2 配额不是只有 timeout

至少设置：

- 每租户活跃 Session / Run / Sandbox 数；
- 每 Runner 内存、CPU、进程数与最长租约；
- 每沙盒 CPU、内存、PID、磁盘、inode、打开文件数；
- 单命令输出、累计 run 输出、单文件和 workspace 总大小；
- stdin chunk、队列深度、WebSocket payload 和 replay buffer；
- 每会话网络连接、带宽、请求数与响应大小；
- 事件速率、Blob 大小、日志保留与快照数量；
- 慢消费者 deadline；超限后 fail closed，而不是无界堆内存。

External Sandbox 的 300 秒协议上限可作为短命令默认值；长任务应转为持久 ToolCall，通过心跳、输出序号和租约恢复，而不是把单个 WS 永久挂着。

---

## 十二、威胁到控制的对应矩阵

| 威胁 | 仅靠 harness 权限是否足够 | 需要的实际控制 |
|---|---|---|
| 命令读取宿主文件 | 否 | 独立 guest、无宿主 home mount、workspace volume |
| 恶意依赖访问内网 | 否 | 默认无网、宿主代理、DNS/IP 校验 |
| 工具插件绕过 Bash 适配 | 否 | 可信 Runner、显式工具集、未覆盖工具 deny、E2E canary |
| 浏览器调用他人沙盒 | 否 | Gateway RBAC、session→sandbox 服务端绑定 |
| 断连后命令继续写文件 | 否 | 进程组 cancel、lease、终态对账 |
| 慢客户端造成内存膨胀 | 否 | 背压、有界队列、输出 Blob 化、慢消费者断开 |
| 模型看到宿主秘密 | 否 | 最小环境、secret broker、代理侧替换 |
| 可写挂载误删原仓库 | 否 | copy-on-write、snapshot、显式应用变更 |
| 重连后重复消息或漏事件 | 否 | 持久 seq、幂等 eventId、cursor 补拉 |
| 把 accepted 当完成 | 是交互 bug | 独立 run.accepted / run.settled 状态 |
| conformance 全绿即认定安全 | 否 | 逃逸、SSRF、DoS、多租户与供应链测试 |

---

## 十三、分阶段实施路线

### Phase 0：两周内的适配 spike

目标不是做完整平台，而是证明“没有任何宿主执行回退”。

- 固定 OpenCode、Pi、sandbox client 和后端版本；
- 各跑通一个 Session：prompt → tool → output → settled；
- Pi 复用现有 external-sandbox-pi 的七工具路径；
- OpenCode 只开放已验证的自定义工具，禁用未验证入口；
- 放置 host/guest canary，验证 read/edit/bash 全部只触达 guest；
- 验证沙盒断连、取消、非零退出、超时和输出上限；
- 记录能力矩阵，未覆盖能力在 UI 隐藏而不是假装支持。

**退出条件**：两个 harness 都有端到端测试证明工具在 guest；任一失败都不会回退宿主。

### Phase 1：单租户 Web MVP

- Gateway + Auth；
- 每会话 Runner 与 Sandbox；
- PostgreSQL Event Log + SSE；
- 消息时间线、工具卡片、取消、审批和 Diff；
- 独立 workspace volume 与每日快照；
- 默认无网，先不接任意第三方工具密钥。

**退出条件**：浏览器刷新和服务重启后，会话与待审批状态可恢复；取消后无遗留进程。

### Phase 2：长任务与生产可靠性

- Runner lease、心跳、重连和工具状态对账；
- 输出 Blob 化、事件补拉、cursor 过期 resync；
- workspace snapshot / restore；
- 长任务后台化、通知与审计；
- 指标：启动时延、run 成功率、取消延迟、队列内存、沙盒回收时间。

### Phase 3：多租户与高级网络

- microVM 强隔离与节点级租户策略；
- Credential Broker + Egress Proxy；
- 组织策略、审批策略与不可覆盖 hard deny；
- 资源公平调度、成本配额、审计导出；
- 安全评估、逃逸测试、SSRF／DoS／供应链演练。

---

## 十四、验收测试清单

### 14.1 协议与工具覆盖

- [ ] stdout/stderr 分离，二进制 base64 严格校验；
- [ ] 非零退出是正常工具结果，不被当成传输成功；
- [ ] 无 `exit` 的 WS 关闭被标记失败；
- [ ] stdin ID 单调、ack 背压、EOF 与 cancel 顺序正确；
- [ ] fresh shell 下 `cd` / 变量不跨调用，文件保留；
- [ ] read/edit/write/grep/find/ls/bash 都触达 guest canary；
- [ ] MCP、code mode、用户 shell、formatter、patch 等路径要么已适配，要么禁用；
- [ ] sandbox 不可用时没有 host fallback。

### 14.2 生命周期与恢复

- [ ] prompt accepted 不提前显示完成；
- [ ] Pi 等 `agent_settled`，OpenCode 等实际执行稳定状态；
- [ ] 取消传播到进程组，页面最终收到 settled/cancelled/failed；
- [ ] Runner 崩溃后 lease 能过期并被对账，不产生双 Runner；
- [ ] SSE 断线从 cursor 补拉，无重复、无 seq 缺口；
- [ ] 待审批 Interaction 在浏览器刷新和服务重启后仍存在；
- [ ] 工具状态无法确认时显示 reconciling/unknown，不伪造成功。

### 14.3 隔离与网络

- [ ] guest 无法读 Runner 和 Gateway 文件；
- [ ] guest 默认不能访问公网、私网与云 metadata；
- [ ] DNS rebinding、redirect、私网 IP、CONNECT 均被测试；
- [ ] 客户端传任意 sandboxUrl/hostPath 不影响服务端绑定；
- [ ] 租户 A 无法读取租户 B 的 session、event、blob、volume 或 sandbox；
- [ ] 模型密钥不出现在 guest env、命令行、日志或事件中；
- [ ] 可写工作区可 snapshot/restore，不直接破坏外部原仓库。

### 14.4 资源与故障

- [ ]  stdout 洪泛、stdin 洪泛、超大文件、超深目录有明确上限；
- [ ] 慢 SSE/WS 消费者不会导致 Runner 或沙盒内存无界增长；
- [ ] PID、磁盘、inode、网络连接和事件速率配额有效；
- [ ] 超限后 fail closed，并留下可审计原因；
- [ ] 后端升级运行 External Sandbox conformance，同时另跑安全测试；
- [ ] 不把 conformance 全绿写成“已完成安全认证”。

---

## 十五、最终推荐与可参考点

如果只做最小可行实现，建议从这个组合开始：

```text
TypeScript / Bun Session Runner
  ├─ OpenCode：进程内 SDK 或官方 HTTP Client
  ├─ Pi：SDK；需要进程边界时改严格 JSONL RPC
  ├─ 统一 Adapter：session/run/tool/interaction/event
  └─ External Sandbox Client：/exec/ws + guest 文件操作
          │
          ▼
每会话 microVM / 强隔离执行沙盒 + workspace volume
          │
          └─ 默认 deny 的 Egress Proxy（后续阶段）
```

最值得从原项目借鉴的不是“三种后端都要支持”，而是：

1. **用统一协议替换执行后端，而不是让每个 harness 直接操作 VM。**
2. **让环境、fresh shell、路径和挂载成为模型可见事实。**
3. **把 started/output/ack/cancel/exit 做成严格状态机。**
4. **所有队列和输出有界，断连与超限 fail closed。**
5. **文件与日志位于模型真正能读取的一侧。**
6. **默认不继承环境、不开放网络、不暴露真实工具密钥。**
7. **用黑盒 conformance 保证互操作，同时承认它不是隔离证明。**

而面向你的大后端场景，最关键的新增设计是：**每会话可信 Runner、服务端资源绑定、持久事件日志、独立 workspace volume，以及明确的 accepted → active → settled 生命周期。** 这五件事决定系统能否从本地原型变成可恢复、可审计、可扩展的 Web Coding Agent 平台。

原项目的源码级分析与协议细节见配套文档 `external-sandbox-source-analysis.md`。
