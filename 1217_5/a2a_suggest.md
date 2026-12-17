三个问题都核验完毕（权威依据是规范仓库里的 specification/a2a.proto，它是 v1 唯一规范性定义）。逐条回答：

1. v1 Agent Card：基本字段 + Demo

按 a2a.proto 中 AgentCard 的 REQUIRED 标注，必填字段有 8 个，其余可选。 a2a.proto · AgentCard

字段	必填	说明
 
name	✅	人类可读名称

description	✅	用途描述（路由/匹配用）

supportedInterfaces[]	✅	有序接口列表，第一项为首选；每项含 url / protocolBinding / protocolVersion / 可选 tenant

version	✅	agent 自身的版本（如 "1.2.0"），不是协议版本

capabilities	✅	streaming / pushNotifications / extendedAgentCard / extensions[]

defaultInputModes	✅	默认输入媒体类型，可被 skill 级覆盖

defaultOutputModes	✅	默认输出媒体类型

skills[]	✅	至少一项；skill 的 id / name / description / tags 必填

provider	可选	organization + url（对象存在时 url 必填）

documentationUrl、iconUrl	可选	文档与图标

securitySchemes / security	可选	鉴权声明（见第 3 问）

signatures	可选	JWS 签名（RFC 7515 + JCS 规范化）

一个可直接改用的最小可用 demo（含一个流式能力、一个技能、Bearer 鉴权）：

JSON
 
{
  "name": "Travel Approval Agent",
  "description": "处理差旅审批：校验政策合规性、生成审批单并返回结构化结果。",
  "supportedInterfaces": [
    { "url": "https://travel-agent.example.com/a2a/v1", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" },
    { "url": "https://travel-agent.example.com/a2a/rest", "protocolBinding": "HTTP+JSON", "protocolVersion": "1.0" }
  ],
  "provider": { "organization": "Example Corp", "url": "https://example.com" },
  "version": "1.0.0",
  "documentationUrl": "https://docs.example.com/travel-agent",
  "capabilities": { "streaming": true, "pushNotifications": false, "extendedAgentCard": false },
  "securitySchemes": {
    "bearer": { "httpAuthSecurityScheme": { "scheme": "Bearer", "bearerFormat": "JWT" } }
  },
  "security": [{ "bearer": [] }],
  "defaultInputModes": ["application/json", "text/plain"],
  "defaultOutputModes": ["application/json"],
  "skills": [
    {
      "id": "travel-approval",
      "name": "差旅审批",
      "description": "根据公司差旅政策审批出差申请，输出审批结论与理由。",
      "tags": ["travel", "approval", "policy"],
      "examples": ["审批一张 12 月 20 日北京到上海的机票申请"],
      "inputModes": ["application/json"],
      "outputModes": ["application/json"]
    }
  ]
}
 
对照官方 §8.5 样例卡片，结构一致（securitySchemes 为方案名→方案对象的 map，security 为 {方案名: [scopes]} 的数组）。 specification.md §8.5 Sample Agent Card。注意方案对象是 oneof：apiKeySecurityScheme / httpAuthSecurityScheme / oauth2SecurityScheme / openIdConnectSecurityScheme / mtlsSecurityScheme，JSON 里用成员名区分（proto 已验证）。 a2a.proto · SecurityScheme

2. Message 与 Task 的设计理念

2.1 设计哲学：Message 是「沟通」，Task 是「工作」，Artifact 是「产出」

规范 §3.7 把这条分界线写得很明确：Message 承担四类角色——发起任务、澄清提问、进度/中断通知、追加输入；而 "Messages SHOULD NOT be used to deliver task outputs. Results SHOULD BE returned using Artifacts associated with a Task"。 A2A Specification §3.7

判断准则（SendMessage 返回 Message 还是建 Task，规范明确两种都合规）：

场景	设计为	理由
 
一问一答、秒级完成、无需追踪（翻译、查天气、FAQ）	直接返回 Message	无状态开销；returnImmediately 对它无意义

耗时处理、需要进度反馈/取消/断线重订	Task	有状态机，可轮询（GetTask）、流式（SubscribeToTask）、推送

会产生交付物（报告、图片、结构化单据）	Task + Artifact	产出必须挂 Artifact，不进 Message

需要中途向客户端要补充信息/追加授权	Task（TASK_STATE_INPUT_REQUIRED / AUTH_REQUIRED 中断态）	客户端带同一 taskId+contextId 继续对话

审批、人审环节、跨小时/天的长流程	Task + push notification	客户端不可能挂连接等

服务端主动想“先问清楚再干活”	先回 Message（澄清），确认后再建 Task	规范允许任务创建前的澄清消息

经验法则：调用方事后还需要“问到它”（查状态、取消、拿结果、续聊）→ Task；说完就完 → Message。一个 agent 可以两种混用，按请求复杂度动态决定。

2.2 必填字段（proto REQUIRED 标注）

Message：messageId、role、parts 三个必填；contextId/taskId 可选，但 proto 注释有硬约束：服务端消息必须带 contextId，若建了 Task 才带 taskId；客户端两都提供时必须与 Task 上的 contextId 一致（不一致服务端 MUST 拒绝）。 a2a.proto · Message

Task：id（服务端生成）、status（其中 status.state 必填）必填；contextId、artifacts[]、history[]、metadata 可选但实践中 contextId 几乎总该有。

Artifact：artifactId、parts（至少一个 Part）必填。

2.3 样例（JSON-RPC binding）

样例 A：简单交互，直接回 Message（不建 Task）

jsonc
 
// 请求
{ "jsonrpc": "2.0", "id": "req-1", "method": "SendMessage",
  "params": { "message": { "role": "ROLE_USER", "messageId": "m-001",
    "parts": [{ "text": "今天北京天气如何？", "mediaType": "text/plain" }] } } }

// 响应：result 里是 Message（v1 用成员名判别，无 kind 字段）
{ "jsonrpc": "2.0", "id": "req-1",
  "result": { "role": "ROLE_AGENT", "messageId": "m-002", "contextId": "ctx-9f2",
    "parts": [{ "text": "晴，3-12°C。", "mediaType": "text/plain" }] } }
 
样例 B：长任务，返回 Task（终态带 Artifact）

jsonc
 
{ "jsonrpc": "2.0", "id": "req-2",
  "result": {
    "id": "task-7c1",                       // 服务端生成
    "contextId": "ctx-9f2",
    "status": {
      "state": "TASK_STATE_COMPLETED",
      "timestamp": "2026-12-17T04:00:00.000Z"   // ISO 8601 UTC 毫秒精度
    },
    "artifacts": [{
      "artifactId": "art-01",
      "name": "审批结论",
      "parts": [{ "data": { "approved": true, "reason": "符合差旅政策 4.2 条" },
                  "mediaType": "application/json" }]
    }],
    "history": [ /* Message 数组，长度受 historyLength 控制 */ ]
  } }
 
样例 C：中断态，要求补充输入（客户端随后用同一 taskId+contextId 再发 SendMessage 续跑）

jsonc
 
{ "id": "task-7c1", "contextId": "ctx-9f2",
  "status": { "state": "TASK_STATE_INPUT_REQUIRED",
    "message": { "role": "ROLE_AGENT", "messageId": "m-101", "contextId": "ctx-9f2",
      "taskId": "task-7c1",
      "parts": [{ "text": "请补充出行人与成本中心编号。" }] },
    "timestamp": "2026-12-17T03:59:58.000Z" } }
 
流式场景用 StreamResponse 包装，每个事件恰好是 task / message / statusUpdate / artifactUpdate 之一（oneof，proto 已验证）；终态由流的关闭表达，不再有 v0.3 的 final 字段。

3. 鉴权与「token → 资源」权限矩阵的设计建议

先对齐规范给你的三个抓手，再给矩阵方案。

规范抓手：

声明层：securitySchemes/security 是 OpenAPI 3.2 风格，且 skill 级 securityRequirements 可覆盖 agent 级——这是你做「不同 token 对应不同资源」的官方声明通道。 a2a.proto · AgentSkill

数据可见性：规范强制按调用者做授权范围裁剪——ListTasks/GetTask "MUST return only tasks visible to the authenticated client"，且 MUST NOT 泄露客户端无权访问的资源存在性（无权限和不存在的 task 都回 TaskNotFoundError，别区分 404/403）。 A2A Specification §3.1.4

协商机制：遇到权限不足时有两个规范内选项——用 TASK_STATE_AUTH_REQUIRED 中断态让客户端补授权，或回 HTTP 401/403（SHOULD 带认证质询信息，但 MUST NOT 泄露资源细节）。敏感技能还可放进需认证的 Extended Agent Card 再披露。

建议的权限模型：把「操作×资源域」编码成 OAuth2 scope（或自定义 token claim），鉴权分两层：

第一层：端点/能力级（token 能不能调这个方法/技能）——用 scope 表达，网关在请求入口校验；

第二层：实例级（这个 token 能不能动 这个 task/context）——用 token 里的 sub/tenant/部门 claim 与 Task 的属主记录比对，服务端在数据层强制。

参考权限矩阵（按你的场景替换资源名）：

Scope / claim	SendMessage	GetTask / ListTasks	CancelTask	Subscribe / Push	Extended Card
 
a2a:message	✅ 可发起	—	—	—	—

a2a:tasks:read	—	✅ 仅属主/同租户	—	✅	—

a2a:tasks:write（或 :cancel）	—	—	✅ 仅属主	—	—

a2a:skills:travel-approval（每技能一个 scope）	✅ 仅该技能	—	—	—	—

a2a:card:extended	—	—	—	—	✅

无 scope（匿名）	❌ 401	❌	❌	❌	❌ 只给公共卡

落地要点：

属主记录随 Task 持久化：建 Task 时把 token 的 sub+tenant 存进 Task 元数据（内部存储，不进 wire metadata），之后 Get/Cancel/Subscribe/List 全部按它过滤——这正是 §13.1 要求的授权裁剪。

skill 级声明用够：在 Agent Card 里给敏感 skill 单独写 securityRequirements（如要求 a2a:skills:finance scope），客户端在读卡阶段就能自检，服务端入口再强制一次。

错误语义守规范：token 无效/缺失 → 401；scope 不够 → 403；task 存在但无权限 → -32001 TaskNotFoundError（防探测），这条别图省事回 403。

token 选型：服务间用 OAuth2 Client Credentials + JWT（bearerFormat: "JWT" 声明）；企业内可叠加 mtlsSecurityScheme；webhook 推送配置里的 token/authentication 字段用于服务端回调客户端时的鉴权，要校验防伪造推送。

审计：Task 状态迁移（尤其 CANCELED/REJECTED）记操作者 claim，矩阵变更后老 token 要能即时失效（短 TTL + introspection，而非长寿命 JWT）。
