
1. JSON-RPC binding：v1 方法名是 SendMessage 等 PascalCase，不是 message/send

结论： SDK 的实现是对的。 v1.0 把全部抽象操作重命名为 PascalCase，JSON-RPC 的 method 字段直接使用与 gRPC 相同的操作名；message/send、message/stream、tasks/get、tasks/cancel、tasks/resubscribe 都是 v0.3 的旧名字。

v1 的完整方法映射（三种 binding 对照）：

操作	JSON-RPC method	HTTP+JSON 路径
 
发消息	SendMessage	POST /message:send

流式发消息	SendStreamingMessage	POST /message:stream

取任务	GetTask	GET /tasks/{id}

列任务（v1 新增）	ListTasks	GET /tasks

取消任务	CancelTask	POST /tasks/{id}:cancel

订阅任务（原 resubscribe）	SubscribeToTask	POST /tasks/{id}:subscribe

推送配置 CRUD	Create/Get/List/DeleteTaskPushNotificationConfig	/tasks/{id}/pushNotificationConfigs...

扩展卡片（原 agent/getAuthenticatedExtendedCard）	GetExtendedAgentCard	GET /extendedAgentCard

依据：官方迁移文档明确 message/send → SendMessage、tasks/get → GetTask、tasks/resubscribe → SubscribeToTask。 What's New in v1， AAIF Builder's Guide。a2a-js 的兼容指南也证实服务端按 method 名区分版本（message/send → v0.3，SendMessage → v1）。 a2a-js compatibility-v0_3.md

对 enable_v0_3_compat 的建议：只有当需要继续接受 v0.3 客户端流量时才打开。v1 纯服务端不需要；如果打开，v0.3 可达性是按 interface 声明的——Agent Card 里要为该 binding 额外列一条 protocolVersion: "0.3" 的 AgentInterface，否则 v0.3 请求会被 -32009 VersionNotSupportedError 拒掉。

2. HTTP+JSON binding：路径正确；A2A-Version: 1.0 对 v1 客户端是 MUST

你列的路径与规范一致（v1 去掉了 v0.3 的 /v1 前缀）：/message:send、/message:stream、/tasks/{id}:cancel、/tasks/{id}:subscribe、GET /tasks/{id}、GET /tasks。 What's New in v1

版本头语义（§3.6）：

客户端 MUST 在每个请求上发送 A2A-Version 头（也可用查询参数 ?A2A-Version=1.0 替代）——对 v1 客户端而言它是必需的。

缺失/为空 ≠ 报错，而是默认按 0.3 处理："Agents MUST interpret empty value as 0.3 version"。所以如果你的服务只支持 1.0，缺失头的请求会命中 VersionNotSupportedError（-32009 / HTTP 400）。

服务端 MUST 按请求的 Major.Minor 处理；版本只用 Major.Minor 协商，patch 不参与。 A2A Specification §3.6

你本地文档 4.2 节的示例（POST /message:send + A2A-Version: 1.0）与规范一致，可保留。另外注意 v1.0.1 起 HTTP+JSON 推荐媒体类型为 application/a2a+json，错误体 Content-Type 从 v0.3 草案的 application/problem+json 改回 application/json（google.rpc.Status 形态）。

3. Agent Card：JSONRPC / GRPC / HTTP+JSON；旧字段已全部移除

protocolBinding 合法值：它是一个开放字符串（open form string），官方核心值恰好是三个：JSONRPC、GRPC、HTTP+JSON。注意是 JSONRPC（无连字符），不是 "JSON-RPC"；自定义 binding 应用 URI 形式命名。 A2A Specification §4.4.6

v1 的 AgentInterface 结构：url（必填，HTTP 系需绝对 HTTPS，gRPC 用 hostname:port）、protocolBinding（必填）、protocolVersion（必填，如 "1.0"）、tenant（可选，客户端须在每个请求里回显）。supportedInterfaces[] 有序，第一项为首选接口。

preferredTransport / additionalInterfaces / 顶层 url 确属 v0.3 遗留，v1 已全部移除并合并进 supportedInterfaces[]；同时顶层 protocolVersion 也移到每个 interface 内，supportsAuthenticatedExtendedCard 移到 capabilities.extendedAgentCard。 What's New in v1

securitySchemes / security 结构：沿用 OpenAPI 风格——securitySchemes 是「方案名 → 方案对象」的 map（v1 方案类型含 API key、HTTP auth、OAuth2、OpenID Connect，并新增 mutual TLS）；security 是 requirement 对象数组，每项为 {方案名: [scopes]}，数组元素之间是 OR、对象内多方案是 AND。官方样例卡片：

JSON
 
"securitySchemes": {
  "google": { "openIdConnectSecurityScheme": { "openIdConnectUrl": "https://accounts.google.com/.well-known/openid-configuration" } }
},
"security": [{ "google": ["openid", "profile", "email"] }]
 
specification.md (v1.0.1) §8.5 Sample Agent Card。OAuth 方面注意 v1 移除了 implicit/password flow，新增 Device Code flow 和 PKCE 的 pkceRequired 字段。

4. 状态枚举与「直接返回 Message」

枚举名是 TASK_STATE_COMPLETED 这种 SCREAMING_SNAKE_CASE、带类型前缀，不是小写 completed。v0.3 的 "completed"、"input-required" 在 v1 分别变为 "TASK_STATE_COMPLETED"、"TASK_STATE_INPUT_REQUIRED"；同理 role 从 "user"/"agent" 变为 "ROLE_USER"/"ROLE_AGENT"。共 8 个状态 + TASK_STATE_UNSPECIFIED。 What's New in v1

SendMessage 直接返回 Message 而不建 Task 完全合规。规范 §3.1.1 原文："The agent MAY create a new Task … or MAY return a direct Message response for simple interactions"。流式版本同样允许 message-only stream（恰好一个 Message 事件后立即关流）。你本地文档「直接 Message 或 Task 两种返回」的表述与规范一致。 A2A Specification §3.1.1

5. 错误码映射：与规范一致

v1 的 A2A 专属错误码占用 -32001 ~ -32009，三绑定映射表如下：

A2A 错误	JSON-RPC	gRPC	HTTP
 
TaskNotFoundError	-32001	NOT_FOUND	404

TaskNotCancelableError	-32002	FAILED_PRECONDITION	409

PushNotificationNotSupportedError	-32003	UNIMPLEMENTED	400

UnsupportedOperationError	-32004	UNIMPLEMENTED	400

ContentTypeNotSupportedError	-32005	INVALID_ARGUMENT	415

InvalidAgentResponseError	-32006	INTERNAL	502

ExtendedAgentCardNotConfiguredError	-32007	FAILED_PRECONDITION	400

ExtensionSupportRequiredError	-32008	FAILED_PRECONDITION	400

VersionNotSupportedError	-32009	UNIMPLEMENTED	400

A2A Specification §5.4 Error Code Mappings

你提的三个码都对：-32001 任务不存在、-32009 版本不支持、-32601 是 JSON-RPC 2.0 标准码「Method not found」（方法名未知时使用，比如对 v1 服务端发 message/send 就会吃到它）。其余标准码 -32700/-32600/-32602/-32603 保持 JSON-RPC 原生语义。两点 v1 新细节：① error.data 变为数组，内含 google.rpc.ErrorInfo 的 ProtoJSON Any 表示（reason 用 UPPER_SNAKE 如 TASK_NOT_FOUND，domain: "a2a-protocol.org"）；② JSON-RPC 层失败仍返回 HTTP 200，错误只体现在 body 里（a2a-python 实测即如此）。 a2a-python issue #1344

6. v0.3 → v1 变化清单（按你关心的四类）

维度	v0.3	v1.0
 
方法名	message/send、message/stream、tasks/get、tasks/cancel、tasks/resubscribe、tasks/pushNotificationConfig/*、agent/getAuthenticatedExtendedCard	SendMessage、SendStreamingMessage、GetTask、CancelTask、SubscribeToTask、*TaskPushNotificationConfig*、GetExtendedAgentCard，并新增 ListTasks

状态/角色大小写	"completed"、"input-required"、"user"	TASK_STATE_COMPLETED、TASK_STATE_INPUT_REQUIRED、ROLE_USER（SCREAMING_SNAKE_CASE + 前缀）

HTTP 路径	/v1/message:send 等带 /v1 前缀；复合资源 ID	去前缀：/message:send、GET /tasks/{id}；ID 简化为普通字面量

版本头	无强制版本协商	A2A-Version: Major.Minor（头或查询参数），客户端 MUST 发送；缺失按 0.3 处理；不支持则 -32009

另外几个构建时绕不开的 v1 变化：Agent Card 结构重组（supportedInterfaces[] 替代顶层 url/preferredTransport）；Part 统一为单类型、删 kind 判别字段（用成员存在性判别：text/url/raw/data），mimeType → mediaType；流事件删 kind 和 final 字段，改为 statusUpdate/artifactUpdate 包装成员；ListTasks 用游标分页（pageToken/nextPageToken，nextPageToken 必须始终存在、末页为空串）。 What's New in v1

总体结论：你的本地笔记与 v1.0.0 规范吻合，你们 SDK 采用 PascalCase 方法名是正确的方向；enable_v0_3_compat 只在需要服务存量 v0.3 客户端时开启，开启时务必在 Agent Card 中按 interface 声明 protocolVersion: "0.3" 的副本条目。
