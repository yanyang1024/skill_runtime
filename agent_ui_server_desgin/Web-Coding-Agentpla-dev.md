# 多引擎 Web Coding Agent 工作台开发需求文档

| 项目 | 内容 |
|---|---|
| 文档版本 | v1.0 |
| 文档状态 | 待开发团队评审 |
| 产品定位 | 单租户私有部署的多引擎 Web Coding Agent 工作台 |
| 首阶段执行引擎 | OpenCode、Pi，二者同步支持完整核心闭环 |
| 主要读者 | 产品、前端、后端、测试、运维与安全相关人员 |
| 需求日期 | 2026-11-30 |

---

## 1. 背景

当前 OpenCode、Pi 等 Coding Agent Harness 已具备模型调用、会话、工具执行等核心能力，但其接口、事件格式、完成语义、用户交互方式和扩展能力并不一致。直接使用 CLI/TUI 也不利于多会话管理、跨设备审批、结构化 Diff 审查、故障恢复和统一审计。

本项目拟建设一个自有 Web 工作台和控制后端，在复用现有 Harness 与隔离执行能力的基础上，为用户提供统一、可靠、可恢复的 Coding Agent 使用体验。

本项目的核心不是重新实现 Agent 内核，也不是仅把两个 CLI 包装成 HTTP 接口，而是建设：

> 一套前端、一套产品领域模型、两个 Harness Adapter、一套共同验收体系，以及可隔离、可恢复、可审计的执行环境。

## 2. 已确认的产品决策

以下内容为需求基线，如需变更必须显式评审：

1. **产品形态**：多引擎 Web Coding Agent 工作台。
2. **部署形态**：首版为单租户私有部署，服务本人或受信团队，不以公有云多租户为首版目标。
3. **引擎范围**：OpenCode 与 Pi 在第一阶段同步支持完整核心闭环。
4. **支持口径**：共同核心能力必须通过同一套产品级验收；引擎独有能力通过 Capability Manifest 保留和暴露，不强行抹平差异。
5. **交付约束**：不接受“OpenCode 完整实现、Pi 仅占位”作为第一阶段完成。允许分迭代开发，但阶段验收必须两者同时通过。
6. **实现策略**：复用 OpenCode、Pi 官方 Server/SDK/RPC 能力，不自建另一套 Agent 推理循环。
7. **安全策略**：权限弹窗不是安全边界；未验证的工具执行入口必须禁用，不得静默回退到宿主执行。
8. **可靠性策略**：SSE/WebSocket 是展示与传输通道，不是事实源；权威状态必须可持久化、可查询、可恢复。

## 3. 产品目标与成功标准

### 3.1 产品目标

- 用户能够在一个 Web 页面中管理 OpenCode 与 Pi 会话。
- 用户无需打开终端，即可完成主要“提交任务—观察执行—处理审批—审查 Diff—验证结果”闭环。
- 前端不依赖具体 Harness 的事件格式和 ID 体系。
- 页面刷新、网络中断、服务或 Runner 重启后，会话与待处理交互能够恢复。
- 所有项目命令和文件修改均进入明确配置的执行环境，不发生未声明的宿主副作用。

### 3.2 首阶段成功标准

1. OpenCode 与 Pi 均通过本文第 13.2 节的共同验收矩阵。
2. 规定故障测试中，无重复 prompt、无事件丢失、无误判完成状态。
3. 浏览器刷新和服务重启后，消息、Run 状态和 pending Interaction 可恢复。
4. 同一套前端可切换两个 Harness，核心流程无 Harness 专用分支硬编码。
5. 对启用的工具路径完成 host/guest canary 验证；沙盒不可用时不存在宿主回退。
6. API、事件、能力、错误和部署文档齐全，并可支持后续 Harness 扩展。

## 4. 用户与核心使用场景

### 4.1 目标用户

首版面向私有环境中的开发者或受信技术团队。用户具备基本软件开发经验，需要同时管理一个或多个 Coding Agent 任务。

### 4.2 核心场景

1. **创建任务**：选择工作区、Harness、模型和策略，创建会话并提交 prompt。
2. **观察执行**：查看流式回复、工具参数摘要、执行状态、输出、重试、压缩和错误。
3. **处理交互**：处理权限、表单、选择、确认、输入或编辑器请求。
4. **控制运行**：停止任务；按引擎能力插入当前工作或添加完成后跟进。
5. **审查结果**：查看文件树、按 Run 或消息范围查看 Diff、终端日志和测试结果。
6. **管理任务**：切换多个会话、查看活跃/等待/失败状态、创建分支或归档会话。
7. **恢复现场**：刷新页面、断网重连或服务重启后继续查看和处理任务。

## 5. 范围定义

### 5.1 P0：第一阶段必须交付

- 工作区管理；
- OpenCode/Pi 会话创建、映射、列表、详情、分支和归档；
- prompt、流式执行、停止和运行状态管理；
- 统一消息与工具时间线；
- 持久事件、序号补拉、快照恢复；
- 持久 InteractionRequest 与审批中心；
- Diff、文件、终端和基础测试结果视图；
- Capability Manifest；
- 统一错误码、命令幂等和基础审计；
- 每会话逻辑 Actor、按需 Runner 和独立执行环境；
- 双引擎契约测试、故障测试与工具隔离测试；
- 私有部署所需的最小认证、配置和部署文档。

### 5.2 P1：核心闭环稳定后交付

- 长任务后台化与通知；
- Workspace snapshot/restore；
- 大日志和大 Diff 对象存储；
- 更完整的 token、成本和模型统计；
- 移动端查看进度、审批和停止；
- Harness 升级回归与灰度流程；
- 项目任务模板和 Golden Examples。

### 5.3 P2：确有业务需求时交付

- 团队 RBAC 和组织策略；
- 云端多租户；
- microVM 集群、自动伸缩和跨区域容灾；
- Secret Broker、完整 Egress Policy Proxy；
- 计费、配额运营和审计导出。

### 5.4 明确不在首阶段范围内

- 自研通用 Coding Agent 推理内核；
- 同时支持 OpenCode、Pi 之外的全部 Harness；
- 完整实现 AG-UI 的全部事件类型；
- 同时支持 v86、Apple Container、QEMU 等所有沙盒后端；
- 将 Pi TUI 组件原样序列化到浏览器；
- 执行扩展传来的任意 JavaScript；
- 首版即实现完整公有云多租户和计费体系；
- 承诺覆盖所有上游 experimental API；
- 复杂移动端 Diff 审查体验。

## 6. 功能需求

优先级说明：P0 为第一阶段必须完成，P1 为后续增强。

### 6.1 工作区管理

#### FR-WS-001 创建与恢复工作区（P0）

- 至少支持一种受控来源：私有环境内受控项目目录、Git 仓库或上传包。
- 浏览器不得直接指定任意宿主路径；服务端必须基于允许根目录或预配置资源绑定工作区。
- 工作区保存来源、根目录、当前状态、配额和默认执行策略。
- 每个工作区拥有独立的可写范围，不得默认共享宿主机 Home、Docker Socket 或控制面目录。

#### FR-WS-002 工作区事实与 Diff（P0）

- 工作区与 Session、Run、ToolCall 建立明确关联。
- 支持按 Run 查看文件变更，至少包括新增、删除、修改和重命名的可识别结果。
- 大文件和大 Diff 必须按需加载，不得阻塞主消息流。
- 工作区销毁与长期数据保留应分离，不得因执行环境销毁而意外丢失需要保留的结果。

### 6.2 会话与分支

#### FR-SES-001 创建会话（P0）

- 用户可选择 workspace、harness、model 和策略。
- 服务端保存内部 sessionId 与 harnessSessionId/sessionFileRef 的映射。
- 保存 harnessVersion、protocolVersion、adapterVersion 和 activeLeafId（适用时）。
- 对 `(harness, harnessSessionId)` 建唯一约束，避免重复绑定。

#### FR-SES-002 会话列表与详情（P0）

- 显示工作区、Harness、模型、创建时间、更新时间和当前状态。
- 至少区分 starting、running、waiting_for_input、settled、failed、cancelled、needs_recovery。
- 支持归档；归档不得物理删除审计和事件记录。

#### FR-SES-003 会话树与分支（P0）

- 在双方稳定 API 支持的范围内提供会话树和 fork。
- 保存外部分支/叶节点与内部 Session/Run 的映射。
- Pi session switch/fork 后必须重新绑定事件订阅，旧订阅必须解绑。
- 不支持的具体能力通过 Manifest 暴露，不得点击后才以未知错误失败。

### 6.3 Prompt 与运行控制

#### FR-RUN-001 提交 Prompt（P0）

- 所有 prompt 命令必须接收 `Idempotency-Key`。
- 服务端先创建命令与 Run 记录，再交给对应 Session Actor 顺序执行。
- 接受请求后返回 `202 Accepted`、runId、当前状态和事件补拉地址。
- 网络重试不得导致 prompt 重复进入会话上下文。

#### FR-RUN-002 运行状态（P0）

统一 Run 执行状态至少包括：

```text
accepted → starting → running ⇄ waiting_for_input → settling → settled
                         ├→ cancelling → cancelled
                         ├→ failed
                         └→ needs_recovery
```

要求：

- `accepted` 只表示已接受，不表示完成；
- `waiting_for_input` 表示审批、表单或其他双向交互等待；
- `settled` 只表示自动执行已经稳定结束，不表示测试或业务验收成功；
- 测试/业务验证使用独立 `validationStatus`，不得与执行状态混为一谈；
- 所有状态迁移必须持久化，并带原因和时间戳。

#### FR-RUN-003 双引擎完成语义（P0）

OpenCode：

- prompt HTTP 成功只映射为 queued/accepted；
- 必须消费实际执行事件并确认稳定状态后，才能进入 settled；
- 不得用一次 200 响应或空 assistant 消息结束 loading。

Pi：

- RPC prompt response 只表示 accepted、queued 或 handled；
- `agent_end` 只表示低层运行结束，之后仍可能 retry、compaction、steer 或 follow-up；
- 必须以 `agent_settled` 及平台队列状态判断整体稳定结束；
- disposition 为 `handled` 时不得永远等待 `agent_settled`；
- 必须在 prompt 前建立事件订阅，或使用会话级常驻订阅，避免快速完成事件丢失。

#### FR-RUN-004 取消（P0）

- 取消必须传播到 Harness、活动工具连接和 guest 进程组。
- 页面显示取消前，应等待或对账最终工具状态。
- 无法确认工具状态时显示 `reconciling/unknown`，不得乐观显示成功。
- 取消完成后不得留下仍持续写文件的进程。

#### FR-RUN-005 运行中输入与跟进（P0）

- 统一命令支持 `delivery=auto|steer|followUp`（以实际能力为准）。
- Pi 保留 steer 与 followUp 的语义差异。
- OpenCode 使用其原生 inbox/interrupt 等稳定能力映射；无等价能力时不得伪装支持。
- 若采用 abort+re-prompt 等平台降级策略，必须在 UI 明示这是一个新运行，不得冒充原生 steer。

### 6.4 统一事件与恢复

#### FR-EVT-001 统一事件信封（P0）

每个事件至少包含：

```text
eventId / sessionId / runId / seq / occurredAt
harness / harnessVersion / rawType / type / payload / rawRef / traceId
```

要求：

- `seq` 由平台在 Session 内单调分配，不能依赖 Harness 自有顺序字段；
- `eventId` 用于幂等，`seq` 用于补拉和排序；
- 统一投影与原始事件均需保留，原始事件须按策略脱敏；
- 大输出、大 Diff 和二进制内容使用受控 Blob 引用，事件只保存摘要和引用。

#### FR-EVT-002 持久化与发布顺序（P0）

```text
Harness 原始事件
  → Adapter 校验和标准化
  → 事务写入 raw event、projection、Run/Session 摘要并分配 seq
  → 提交事务
  → SSE/WebSocket 发布
  → 客户端按 eventId/seq 幂等应用
```

不得先推送后落库，避免产生“用户看见但历史不存在”的幽灵事件。

#### FR-EVT-003 实时通道与补拉（P0）

- 命令和查询使用 REST；
- 消息、Run、工具和 Interaction 默认使用 SSE；
- 终端双向字节流按需使用 WebSocket；
- 提供 `GET /events?after=seq` 补拉接口；
- 客户端发现序号缺口时停止增量渲染并补拉；
- 超出保留窗口时返回明确 `RESYNC_REQUIRED` 或 `EVENT_WINDOW_EXPIRED`，触发全量重同步；
- 页面刷新不得清空后台仍在运行的会话状态。

#### FR-EVT-004 Pi 流式协议正确处理（P0）

- delta 只用于即时渲染，权威 block/message 在 end 事件中覆盖临时内容；
- JSONL 必须按 UTF-8 字节流解码并仅按 LF 分帧；
- 不得使用会错误拆分 U+2028/U+2029 的通用 readline；
- 持续读取 stdout，遵守 backpressure；
- stdout 只承载协议，日志写 stderr；
- 子进程退出时必须拒绝所有 pending request，并保存诊断信息。

### 6.5 用户交互与审批

#### FR-INT-001 持久 InteractionRequest（P0）

至少支持：

```text
permission / form / select / confirm / input / editor
```

字段至少包括：

```text
id / sessionId / runId / harness / harnessRequestId
kind / status / title / description / schema
risk / expiresAt / answer / answeredBy / version
createdAt / answeredAt / deliveryStatus
```

状态至少包括：

```text
pending / answered / rejected / cancelled / expired
```

要求：

- 请求先持久化，再向用户展示；
- 回复接口要求幂等键和 version 乐观锁；
- 浏览器刷新、换设备或服务重启后 pending 请求仍可恢复；
- 数据库状态迁移与 Harness 投递状态分开记录，失败可重试；
- 双向请求与 Pi 的单向通知必须分开建模。

#### FR-INT-002 审批中心（P0）

- 汇总所有会话的 pending 请求；
- 支持按会话、风险和类型筛选；
- 显示命令、文件、工作目录、网络目标和风险说明；
- 对 once/always 的范围和保存结果作明确说明；
- 默认不开放过宽的 always，例如 shell `*`、任意外部目录和未知 MCP 工具；
- 不提供缺少风险详情的盲目批量允许。

### 6.6 Web 工作台

#### FR-UI-001 信息架构（P0）

至少包括：

- 左侧：工作区、会话树、活跃/等待/失败状态；
- 中间：用户消息、assistant、工具、重试、压缩和错误时间线；
- 右侧：文件、Diff、测试、终端和执行环境；
- 顶部：Harness、模型、运行状态、连接状态和能力入口；
- 全局：审批中心；
- 底部：prompt、附件和 delivery mode。

#### FR-UI-002 结构化时间线（P0）

- 工具调用不得只渲染成一段 Markdown 文本；
- 按 toolCallId 关联参数、状态、输出、审批、退出码和 Diff；
- 区分“模型实际收到的工具结果”和“完整执行日志”；
- 输出截断、超时、取消和资源上限必须有明确标识。

#### FR-UI-003 真实进度与连接状态（P0）

至少展示：

- 正在启动执行环境；
- 等待模型；
- 正在生成；
- 正在执行指定工具；
- 自动重试及原因；
- compact；
- 等待审批；
- 已暂停/已取消；
- 连接中断但后台仍运行；
- settled 及独立测试结果。

#### FR-UI-004 能力驱动 UI（P0）

- 前端依据 Capability Manifest 显示或隐藏能力；
- 核心 UI 不得通过 `if harness === "pi"` 等硬编码猜功能；
- 不支持的能力需隐藏或解释；
- 实验能力必须标注，并提供安全回退；
- 未知扩展 UI 使用安全 JSON 表单，不执行任意脚本。

#### FR-UI-005 性能与可访问性（P0）

- 长消息列表虚拟化；
- delta 更新按动画帧或短时间批处理；
- 大日志分块加载，不把完整终端历史放入 React 全局状态；
- Diff 按需加载，大文件折叠；
- 高风险操作具备键盘焦点、明确确认和非颜色唯一提示。

### 6.7 Capability Manifest

#### FR-CAP-001 能力声明（P0）

每个 Harness/版本组合至少声明：

```text
harness / harnessVersion / adapterVersion / protocolVersion
steer / followUp / fork / sessionTree / approvals / forms
diff / terminal / compact / extensionUI
interactionMethods / eventSchemaVersion
```

要求：

- Manifest 由 Adapter 定义和契约测试生成或验证，不允许长期手工维护无测试 JSON；
- Harness 升级必须产生能力差异报告；
- 前端按能力渲染，Agent 和调试工具也可读取同一能力信息。

### 6.8 错误与诊断

#### FR-ERR-001 稳定错误码（P0）

错误响应统一为：

```json
{
  "error": {
    "code": "HARNESS_UNAVAILABLE",
    "message": "Human-readable message",
    "retryable": true,
    "suggestions": [],
    "causeRef": "protected-diagnostic-reference"
  }
}
```

至少覆盖：

```text
HARNESS_UNAVAILABLE
HARNESS_VERSION_UNSUPPORTED
CAPABILITY_UNSUPPORTED
RUN_ALREADY_SETTLED
INTERACTION_ALREADY_SETTLED
EVENT_WINDOW_EXPIRED
RESYNC_REQUIRED
RUNNER_LOST
POLICY_DENIED
PROVIDER_RETRYING
INVALID_ARGUMENT
INTERNAL_ERROR
```

程序必须根据 `code` 分支，不得匹配可变的人类错误消息。

## 7. 架构与技术约束

### 7.1 推荐逻辑架构

```text
Web/React
  │ REST + SSE；终端按需 WebSocket
  ▼
API/BFF + 私有部署认证 + 参数校验 + 幂等
  ▼
Control Plane
  ├─ Workspace / Session / Run / ToolCall
  ├─ Interaction / Command / Audit
  ├─ Event Log / Snapshot / Event Gateway
  └─ Capability / Policy / Runner Lease
  ▼
每会话逻辑 Session Actor
  ▼
按需启动的 Session Runner
  ├─ OpenCodeAdapter
  └─ PiAdapter
  ▼
Sandbox Broker + 每会话或每工作区执行环境
  ├─ 独立 Workspace
  ├─ 工具执行与进程组取消
  └─ 网络、资源与凭据边界
```

### 7.2 组件职责

- **Web**：展示、发送意图、审批和恢复连接；不得持有模型密钥或直接访问 Harness/Sandbox。
- **API/BFF**：认证、参数校验、幂等、查询聚合；不得执行用户 shell。
- **Control Plane**：管理元数据、状态、事件、策略和审计；不得作为高吞吐终端日志的唯一存储。
- **Session Actor**：保证单会话命令顺序、生命周期和恢复；逻辑 Actor 在线不等于容器永久在线。
- **Runner**：驱动固定版本 Harness、维护订阅和适配工具；不得运行不可信项目代码。
- **Execution Sandbox**：执行 bash、文件、搜索等副作用操作；不得持有模型密钥或决定产品权限。
- **Workspace Service**：管理工作区、Diff、制品和后续快照能力。

### 7.3 默认技术建议

以下为默认方案，替代方案需在设计评审中说明理由：

- Control Plane/Adapter：TypeScript；
- HTTP：Fastify、Hono 或 NestJS，采用 schema-first；
- 前端：React；
- 数据库：PostgreSQL；
- 实时：REST + SSE，终端按需 WebSocket；
- 隔离：私有首版采用硬化容器或现有 External Sandbox 兼容后端；
- 观测：OpenTelemetry trace 贯穿 API、Run、Adapter、工具和模型请求。

首阶段采用模块化服务，不要求为每个模块拆独立微服务。Adapter 默认位于 Runner 内，不天然成为独立微服务。

## 8. Adapter 要求

### 8.1 共同接口

两个 Adapter 至少实现或显式声明不支持：

```text
discoverCapabilities
createSession / restoreSession / closeSession
prompt / abort
steer / followUp（能力允许时）
fork / getSessionTree（能力允许时）
replyInteraction / cancelInteraction
subscribeEvents / reconcile
dispose
```

### 8.2 OpenCodeAdapter

- 优先使用官方 Server、生成 Client 或官方进程内 SDK；
- SDK 路径必须显式释放 router、fibers、插件和相关资源；
- SDK 默认内存数据库不得被误用为生产持久化；
- prompt 排队与实际完成必须分离；
- permissions/forms 等映射到持久 InteractionRequest；
- 对 session.shell、MCP、插件、code mode 等额外执行入口必须逐一适配或禁用。

### 8.3 PiAdapter

- Node/Bun Runner 可使用 SDK；需要进程边界或跨语言时使用长驻 JSONL RPC；
- 区分 SDK Promise 与 RPC response 的完成语义；
- 使用 session 级常驻订阅，避免每次 prompt 泄漏 listener；
- new/switch/fork 后重新绑定 active session 订阅；
- 严格实现 JSONL 分帧、请求 ID 关联、背压、stderr 诊断和 pending request 清理；
- extension UI 双向请求与单向通知分开处理。

## 9. 最小 API 范围

以下为本项目逻辑 API 要求，路径可在设计评审中微调，但能力不得缺失：

```text
GET    /v1/projects/:id/capabilities
POST   /v1/workspaces
GET    /v1/workspaces/:id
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
GET    /v1/sessions/:id/files
GET    /v1/interactions?status=pending
POST   /v1/interactions/:id/reply        Idempotency-Key + version
POST   /v1/interactions/:id/cancel
GET    /v1/runs/:id
WS     /v1/tools/:toolCallId/terminal    按需
```

OpenAPI、事件 JSON Schema、前端类型和文档应由同一事实源生成，并加入契约漂移检查。

## 10. 最小数据模型

| 对象/表 | 必备内容 |
|---|---|
| `workspaces` | 来源、受控根目录、状态、策略版本、配额 |
| `agent_sessions` | tenant/owner、workspace、Harness 映射、版本、active leaf、状态 |
| `runs` | prompt、执行状态、disposition、validationStatus、起止时间、结果 |
| `tool_calls` | runId、工具、参数引用、状态、执行 ID、退出码、输出引用 |
| `event_log` | eventId、sessionId、runId、seq、projection、rawRef、hash、时间 |
| `interaction_requests` | 类型、风险、状态、回复、过期、version、deliveryStatus |
| `runner_leases` | runner、心跳、租约过期、fencing token、恢复代数 |
| `commands` | 幂等键、命令内容、执行结果、执行者 |
| `audit_log` | 用户、审批、策略版本、Runner 镜像、关键事件引用 |
| `blobs` | 大输出、大 Diff、制品引用、大小、摘要、保留期 |

所有变更命令、事件应用和审批回复必须考虑幂等。Runner Lease 必须使用 fencing token，防止旧 Runner 恢复后继续写入。

## 11. 执行安全要求

### 11.1 私有首版最低基线

- 每会话或每工作区独立执行环境；
- 非 root 运行，只读 rootfs；
- 只挂当前 Workspace；
- 禁止宿主机 Docker Socket 和敏感目录挂载；
- 去除不必要 capabilities，配置 seccomp/AppArmor（平台支持时）；
- 设置 CPU、内存、PID、磁盘、inode、打开文件、运行时长和输出大小限制；
- 默认不继承宿主环境变量；
- 模型密钥和控制面凭据不得进入 guest；
- 网络默认 deny 或仅允许显式配置的白名单，提供受控开启方式；
- 所有缓冲和队列必须有界，慢消费者和洪泛必须 fail closed。

### 11.2 工具覆盖与禁止宿主回退

- 首版只开放经过验证的工具集合；
- 未验证的 MCP、插件、code mode、用户 shell、formatter、patch 等路径必须禁用或完成专项适配；
- 对 read/edit/write/grep/glob/bash 等启用工具进行 host/guest canary 测试；
- 沙盒断开后工具必须失败，不得自动在 Runner 或 API 宿主执行；
- 给模型读取的完整日志必须位于模型实际可访问的一侧，并提供受控归档。

### 11.3 服务端资源绑定

浏览器只提交 sessionId、prompt 等业务意图。以下字段不得由浏览器决定：

```text
sandboxUrl / hostPath / containerName / internalToken / runnerAddress
```

所有资源由服务端根据 Session、Workspace 和 Runner 绑定关系解析。

## 12. 非功能需求

### 12.1 可靠性

- 事件、命令和审批可恢复；
- 所有外部调用有超时、取消和资源清理；
- Runner 崩溃后 Lease 能过期并进入对账；
- 事件保留窗口过期时必须显式重同步；
- 无法确认的状态必须显示 unknown/reconciling，不得伪造成功。

### 12.2 性能与容量

- 首版容量目标由开发团队在评审时确认，不得把测试规模硬编码为系统上限；
- 在未另行确认前，以“20 个会话、5 个并发 Run”作为首版设计与测试基线；
- accepted 延迟、首个可见事件延迟、Runner 启动延迟分别度量；
- 大输出不得随累计快照产生平方级网络增长；
- 长消息、大日志和大 Diff 不得阻塞主交互。

### 12.3 可观测性

至少记录：

- accepted 延迟、首个可见事件延迟；
- 事件缺口率、重复率、重连恢复时间；
- Run 状态误判和异常终态；
- pending Interaction 等待、过期和投递失败；
- Runner 启动失败、失联和恢复；
- 工具执行、取消延迟、输出上限和资源上限；
- 每成功任务 token/成本（具备数据时）；
- 按 Harness、模型和版本分组的任务成功率。

日志和 trace 不得记录明文密钥、完整敏感环境变量或无界工具输出。

## 13. 测试要求

### 13.1 测试分层

1. **Adapter 单元测试**：使用录制的 OpenCode/Pi 原始事件。
2. **共同契约测试**：同一场景分别运行两个 Adapter，验证统一语义。
3. **端到端测试**：覆盖浏览器、控制面、Runner 和执行环境。
4. **故障注入测试**：断网、重复投递、崩溃、超时和慢消费者。
5. **隔离测试**：canary、宿主回退、跨工作区访问和资源耗尽。
6. **真实任务评测**：修 bug、加功能、写测试，验证最终代码和测试，而非仅验证接口连通。

### 13.2 双引擎共同验收矩阵

| 场景 | 预期结果 |
|---|---|
| prompt 响应前断网 | 通过幂等键查询首次结果，不重复 prompt |
| 快速任务在订阅前完成 | 从持久事件补回，不丢 settled |
| SSE 中断 30 秒 | after-seq 无缺口恢复 |
| 事件重复投递 | eventId/seq 幂等，不重复渲染 |
| Agent 自动 retry | 低层 end 后仍保持 running/settling |
| 审批时刷新页面 | pending 请求恢复，答案不重复提交 |
| Runner 在工具中途崩溃 | pending 被拒绝或恢复，UI 明确显示 |
| 会话 fork/switch | 映射正确，旧订阅解绑，新订阅生效 |
| 大日志/大 Diff | 分块或 Blob 化，不阻塞主数据库和 UI |
| Harness 次版本升级 | Manifest 和契约测试暴露不兼容 |
| 沙盒不可用 | 工具失败，无宿主回退 |
| 取消活动工具 | 进程组终止，最终状态可对账 |
| 状态无法确认 | 显示 reconciling/unknown，不伪造成功 |

### 13.3 Pi 专项测试

- 输出含 U+2028/U+2029 时 JSONL 记录不被错误拆分；
- response 乱序时按 ID 正确关联；
- 子进程退出时所有 pending Promise 被拒绝；
- `handled` 不错误等待 settled；
- `agent_end` 不被误判为整体完成；
- steer、followUp、retry、compaction 后状态正确。

### 13.4 OpenCode 专项测试

- prompt queued 不提前显示完成；
- permission/form 请求和回复跨连接可恢复；
- once/always/reject 与策略结果一致；
- external directory 默认行为经过显式策略覆盖；
- session.shell、MCP、插件等路径已适配或禁用；
- SDK 路径资源释放无泄漏。

## 14. 实施阶段与交付物

### 阶段 A：技术验证与设计冻结

目标：在开发完整 UI 前证明两个 Harness 的语义能够可靠统一。

工作内容：

- 固定 OpenCode、Pi 和沙盒后端版本；
- 完成两引擎 create session → prompt → stream → tool → interaction → cancel → settled；
- 建立 Run 状态机、事件 envelope、错误注册表和 Capability Manifest v1；
- 建立 Adapter 录制事件单元测试；
- 完成工具执行路径 spike 和 host/guest canary；
- 输出架构图、ADR、OpenAPI/JSON Schema 初稿。

退出条件：

- 无输出丢失、无重复 prompt、无完成状态误判；
- 沙盒不可用无宿主回退；
- 所有 P0 能力有明确实现方案，不支持项有明确声明。

### 阶段 B：双引擎完整私有版

工作内容：

- 交付全部 P0 功能；
- 交付统一 Web 工作台；
- 交付 PostgreSQL 持久化、SSE 补拉和快照恢复；
- 交付两个 Adapter 和共同契约测试；
- 交付隔离执行环境、基础认证、配额和审计；
- 交付部署、配置、备份恢复和故障排查文档。

退出条件：

- OpenCode 与 Pi 同时通过共同验收矩阵和各自专项测试；
- 浏览器刷新、断网、服务重启和 Runner 重启后可恢复；
- 用户无需终端即可完成主要编码—审批—审查闭环。

### 阶段 C：稳定性与体验增强

按 P1 范围推进长任务、快照、对象存储、通知、成本统计、升级回归和真实任务基准。

### 每阶段必须提交的交付物

- 可运行源代码和数据库迁移；
- 架构与关键 ADR；
- OpenAPI、事件 Schema、Capability Schema；
- 单元、契约、端到端和故障测试；
- Harness/Adapter/协议版本兼容矩阵；
- 私有部署配置与运维文档；
- 测试报告、已知限制和后续风险清单。

## 15. Definition of Done

只有同时满足以下条件，第一阶段才可宣称完成：

### 功能

- [ ] OpenCode 与 Pi 均完成全部 P0 共同核心闭环；
- [ ] 独有能力按 Manifest 正确暴露，不支持项有明确说明；
- [ ] 同一套 Web 前端支持两个 Harness；
- [ ] 消息、工具、Interaction、Diff、文件、终端和状态可关联查询。

### 可靠性

- [ ] 无重复 prompt；
- [ ] 无持久事件缺口和重复渲染；
- [ ] accepted/end/settled 语义正确；
- [ ] 刷新、断网和服务重启可恢复；
- [ ] 审批回复和命令均幂等；
- [ ] 取消后无遗留写文件进程。

### 安全

- [ ] 所有启用工具通过 canary 验证；
- [ ] 未覆盖工具默认禁用；
- [ ] 沙盒不可用无宿主回退；
- [ ] 模型密钥不进入 guest、日志和持久事件；
- [ ] 浏览器无法指定任意内部地址或宿主路径；
- [ ] 所有资源与输出限制有效。

### 质量与文档

- [ ] 双引擎共同契约测试全部通过；
- [ ] 故障矩阵和专项测试全部通过；
- [ ] 无未解决的严重级别缺陷；
- [ ] API、事件、错误、能力和部署文档与实现一致；
- [ ] 版本矩阵、已知限制和回滚方案已提交。

## 16. 开发团队评审时需确认的事项

以下事项不影响本需求基线，但需在技术评审中给出明确结论：

1. OpenCode、Pi、模型提供方和沙盒后端的固定版本；
2. 工作区首版来源及允许根目录策略；
3. 首版实际并发与数据保留目标；
4. 私有部署操作系统、容器能力和认证方式；
5. 终端、日志和 Diff 的 Blob 存储方案；
6. 技术栈是否采用默认建议，若替代需说明影响；
7. 任务拆分、人员分工、排期和主要技术风险；
8. 对 rivet-dev/sandbox-agent 等现成实现的验证结论：采用、复用部分模块或自研，须基于实际试用和源码核验，而非仅依据项目介绍。

## 17. 参考材料

本需求基于以下目录内研究文档整理：

- `ag-ui/01-AG-UI协议深度分析.md`
- `ag-ui/02-Coding-Agent统一后端集成方案.md`
- `astryx/01-astryx-agent-native-analysis.md`
- `astryx/02-coding-agent-unified-backend-design.md`
- `sandbox-agent/external-sandbox-source-analysis.md`
- `sandbox-agent/coding-agent-server-sandbox-design.md`

参考文档中的上游版本和实验接口在实际落地前必须重新核验；不得把参考文档中的示例代码直接视为已完成的生产实现。
