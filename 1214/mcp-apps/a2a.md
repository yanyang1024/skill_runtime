# Agent2Agent Protocol（A2A）

> 类型：独立智能体系统之间的开放通信与任务协作协议  
> 本次核验版本：1.0.0  
> 资料核验日期：2026-12-13  
> 定位判断：跨框架、跨组织智能体互操作的领先开放标准，已有生产采用，但普遍程度仍弱于 MCP。

## 一句话结论

A2A 适合把另一个**独立、可能不透明的智能体系统**当作协作者：先通过 Agent Card 了解能力，再发送 Message、管理 Task、接收 Artifact；它不要求双方共享内部状态、记忆、推理过程或工具。

## 1. 原始定义

官方规范原文：

> “The Agent2Agent (A2A) Protocol is an open standard designed to facilitate communication and interoperability between independent, potentially opaque AI agent systems.”

规范明确目标是让智能体发现能力、协商交互模式、管理协作任务并安全交换信息，且无需访问彼此的内部状态、记忆或工具。项目由 Google 发起，现由 Linux 基金会体系下的 AAIF 托管。

## 2. 要解决的问题

多智能体系统常遇到的不只是“怎样调用函数”，而是：

- 对方是另一个团队或厂商维护的黑盒服务；
- 工作可能持续很久，需要查询、取消、流式更新或 Webhook；
- 智能体需要宣传自身技能和输入输出模式；
- 任务可能要求补充输入、追加认证或人工介入；
- 最终交付物可能是一份文档、一张图或结构化数据，而非一句聊天回复。

A2A 用统一数据模型、操作和多种协议绑定处理这些问题。

## 3. 核心抽象

| 抽象 | 含义 |
|---|---|
| A2A Client | 代表用户或另一系统发起请求的应用／智能体。 |
| A2A Server / Remote Agent | 暴露 A2A 接口并处理任务的远程智能体系统。 |
| Agent Card | 描述身份、能力、技能、接口、安全要求和输入输出模式的 JSON 元数据。 |
| Message | 一个通信轮次，包含角色和一个或多个 Part。 |
| Part | 消息或产物中的最小内容单元，可承载文本、文件引用或结构化数据。 |
| Task | 有唯一 ID、有状态生命周期的基本工作单元。 |
| Artifact | 任务生成的产物，由一个或多个 Part 组成。 |
| Context | 用 `contextId` 逻辑关联多个相关任务和消息。 |

### 3.1 规范的三层结构

1. **Canonical Data Model**：与具体传输无关的数据对象，以 Proto 为权威定义。
2. **Abstract Operations**：发送消息、查询任务、取消、订阅、推送配置等抽象操作。
3. **Protocol Bindings**：映射到 JSON-RPC 2.0、HTTP+JSON／REST 或 gRPC。

### 3.2 任务状态

规范包含：

- `TASK_STATE_SUBMITTED`
- `TASK_STATE_WORKING`
- `TASK_STATE_COMPLETED`
- `TASK_STATE_FAILED`
- `TASK_STATE_CANCELED`
- `TASK_STATE_REJECTED`
- `TASK_STATE_INPUT_REQUIRED`
- `TASK_STATE_AUTH_REQUIRED`

终态任务不能继续接受消息；`INPUT_REQUIRED` 和 `AUTH_REQUIRED` 用于中断并请求客户端补充信息。

### 3.3 更新交付方式

| 方式 | 适用条件 | 权衡 |
|---|---|---|
| Get Task 轮询 | 简单客户端、受限网络 | 实现简单，但延迟和空轮询成本较高。 |
| Streaming | 交互式应用、实时进度 | 低延迟，要求 Agent Card 声明 streaming 能力。 |
| Push Notification / Webhook | 长任务、服务端到服务端 | 无需长连接，但客户端必须有可达且安全的 HTTP 端点。 |

## 4. 官方使用样例

### 4.1 发现 Agent Card

公共智能体通常可在以下 well-known URI 发布 Agent Card：

```http
GET /.well-known/agent-card.json HTTP/1.1
Host: agent.example.com
Accept: application/json
```

规范也允许企业注册中心或直接配置。注册中心本身的查询 API 目前并未由 A2A 核心规范统一。

Agent Card 的阅读重点包括：`name`、`description`、服务接口、`capabilities`、`securitySchemes`／`security`、`skills`，以及技能的 `inputModes`、`outputModes` 和 `examples`。敏感细节可以通过认证后的 Extended Agent Card 提供。

### 4.2 发送消息：HTTP+JSON binding

以下依据官方 v1 HTTP 示例整理，并显式加入 v1 规范要求的版本头：

```http
POST /message:send HTTP/1.1
Host: agent.example.com
Content-Type: application/a2a+json
A2A-Version: 1.0
Authorization: Bearer token

{
  "message": {
    "role": "ROLE_USER",
    "parts": [{"text": "What is the weather today?"}],
    "messageId": "msg-uuid"
  }
}
```

客户端可以收到直接 Message，也可以收到用于后续追踪的 Task。Task 响应的典型核心结构为：

```json
{
  "id": "task-123",
  "contextId": "context-456",
  "status": {
    "state": "TASK_STATE_COMPLETED"
  },
  "artifacts": [
    {
      "artifactId": "artifact-789",
      "parts": [{"text": "It is sunny today."}]
    }
  ]
}
```

此响应片段用于展示 v1 的核心对象和枚举，省略了可选时间戳、历史与元数据；完整字段约束以规范和 `a2a.proto` 为准。

## 5. 适用条件

- 对方确实是独立部署或独立治理的智能体，而非一个进程内函数。
- 双方能就协议版本、binding、认证、输入输出 MIME 类型达成一致。
- 客户端能实现任务 ID、上下文 ID、状态机、错误与重试。
- 长任务已选择轮询、流式或 Webhook 中的合适机制。
- Agent Card 中的安全声明与实际网关、授权策略一致。

## 6. 典型场景

- 企业主助手把差旅审批任务交给独立差旅智能体。
- 供应链编排智能体向库存、物流和采购智能体分派子任务。
- 金融机构跨部门调用具有独立权限和数据域的研究或合规智能体。
- 不同框架实现的智能体通过同一协议参与长任务和人工审批。
- 公共或企业注册中心按技能发现远程智能体。

## 7. 不适用场景与限制

- **单一进程内部 agent 对象互相调用**：直接函数／消息传递通常成本更低。
- **工具接入**：如果目标只是查询数据库或调用 SaaS，MCP 更直接。
- **Agent Card 不等于信任**：声明的能力、安全和技能仍需验证。
- **发现并未完全标准化**：well-known URI 已定义，但企业注册中心 API 可由实现自行决定。
- **v0.3 示例不能直接当 v1**：旧 `message/send`、旧路径、旧状态大小写和复合 ID 表达要按迁移文档调整。
- **互操作不等于语义一致**：不同智能体对同一技能描述的实际质量、延迟和副作用仍可能不同。

## 8. 采用与成熟度判断

A2A 已发布 1.0 稳定规范，并进入 Google、Microsoft、AWS 等平台集成。Linux 基金会在 2026-04-09 公告中自报超过 150 个支持组织，并列举供应链、金融和移动平台生产案例。

因此可称为**领先开放标准**，但上述采用证据主要来自项目方／基金会披露，不应推导为“所有多智能体系统都默认采用 A2A”。落地时仍需验证对端版本、binding 和可选能力。

## 9. 官方原始资料

- [A2A Specification 1.0.0](https://a2a-protocol.org/latest/specification/)
- [What’s New in v1](https://a2a-protocol.org/latest/whats-new-v1/)
- [Agent Discovery / Agent Card](https://a2a-protocol.org/latest/topics/agent-discovery/)
- [规范与治理仓库](https://github.com/a2aproject/a2a)
- [Python SDK](https://github.com/a2aproject/a2a-python)
- [官方样例](https://github.com/a2aproject/a2a-samples)
- [A2A 加入 AAIF](https://aaif.io/blog/a2a-joins-aaif)
- [Linux 基金会一周年采用公告](https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year)

IBM／BeeAI 旧 ACP 与 A2A 的关系见 [Agent Communication Protocol](acp-agent-communication-protocol.md)。
