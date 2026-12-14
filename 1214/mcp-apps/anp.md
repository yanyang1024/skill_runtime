# Agent Network Protocol（ANP）

> 类型：围绕去中心化身份、描述、发现、认证和消息的独立协议套件  
> 本次核验状态：多份规范 Released v1.2，授权、元协议等仍有 Draft  
> 资料核验日期：2026-12-13  
> 定位判断：有完整规范和开源实现的新兴独立生态，跨厂商采用证据明显弱于 MCP／A2A。

## 一句话结论

ANP 不是单一 RPC，而是一组基于 HTTP、DNS、TLS、DID、JSON／JSON-LD 和 Schema.org 的协议，目标是让智能体在开放网络中以去中心化方式证明身份、描述能力、被发现并交换消息。

## 1. 原始定义

ANP 由独立社区发起，强调以 Web 基础设施和去中心化标识构建 Agent Network。与只在既有客户端／服务端应用内做工具集成不同，ANP 更关注：

- Agent 的持久身份怎样表达和验证；
- Agent Description 怎样发布；
- 怎样通过 well-known URI 或搜索服务发现 Agent；
- 不同域之间怎样认证与授权；
- 消息如何在不同 Profile 下交换。

它是一套协议组合，不能只看其中一个 Messaging 文档就概括整个项目。

## 2. 协议套件状态

| 编号／模块 | 本次核验状态 | 作用 |
|---|---|---|
| ANP-02 DID Authentication | Released v1.2 | 基于 DID 的认证。 |
| ANP-03 `did:wba` | Released v1.2 | ANP 提出的 DID 方法。 |
| ANP-04 Naming | Released v1.2 | 命名相关约定。 |
| ANP-05 Authorization | Draft | 授权，仍非稳定 Released。 |
| ANP-06 Meta-protocol | Draft | 元协议协商。 |
| ANP-07 Agent Description | Released v1.2 | Agent 的结构化描述。 |
| ANP-08 Agent Discovery | Released v1.2 | 主动与被动发现。 |
| ANP-09 Messaging | 多 Profile | 消息交换；部分群组 E2EE Profile 仍为 candidate。 |

因此“ANP 已稳定到 1.2”是不准确的概括：必须具体到模块和 Profile。

## 3. 技术路线与核心抽象

ANP 使用或引用：

- HTTP、DNS、TLS；
- DID，包括 `did:wba` 和原生 `did:web` 路线；
- JSON／JSON-LD；
- Schema.org 词汇；
- OpenRPC；
- MCP 接口引用；
- `.well-known/agent-descriptions`；
- 搜索服务注册与发现。

### 3.1 两类发现

- **主动发现**：在域名下访问 well-known Agent Description Collection，读取其中列出的 Agent。
- **被动注册／搜索**：Agent 向搜索服务注册，由调用方通过搜索发现。

Agent Description 可以声明身份、能力、接口和其他元数据，调用方再按具体接口规范通信。

## 4. 官方发现示例

官方 Agent Discovery 规范给出的 CollectionPage 示例：

```json
{
  "@context": {
    "@vocab": "https://schema.org/",
    "did": "https://w3id.org/did#",
    "ad": "https://agent-network-protocol.com/ad#"
  },
  "@type": "CollectionPage",
  "url": "https://agent-network-protocol.com/.well-known/agent-descriptions",
  "items": [
    {
      "@type": "ad:AgentDescription",
      "name": "Smart Assistant",
      "@id": "https://agent-network-protocol.com/agents/smartassistant/ad.json"
    }
  ]
}
```

使用流程可概括为：

```text
GET https://agent-network-protocol.com/.well-known/agent-descriptions
  → 得到 CollectionPage
  → 选择 items 中的 Agent Description URL
  → 获取 ad.json
  → 按描述中的身份、认证和接口信息继续交互
```

此例体现 ANP 与 A2A Agent Card 的一个设计差异：ANP 明确使用 JSON-LD／Schema.org 及 DID 体系，而不是仅定义一个独立 JSON Card。

## 5. 适用条件

- 参与方接受 ANP 的身份、描述和发现技术路线。
- 能维护域名、HTTP／TLS、DID 文档及相应密钥。
- 客户端能处理 JSON-LD、Schema.org 和 ANP 模块版本。
- 对 Draft／candidate 模块有额外兼容和升级策略。
- 已验证目标对端确实有 ANP 实现，而非只读取规范。
- 能自行建设或选择合适的注册、搜索和信任基础设施。

## 6. 典型场景

- 跨组织开放网络中的 Agent 身份认证。
- 通过域名和 well-known URI 发布多个 Agent 的描述。
- 建立去中心化 Agent 搜索与目录服务。
- 将 DID 身份与 Agent 能力、接口和授权关联。
- 探索不依赖单一平台账户体系的 Agent 网络。

## 7. 不适用场景与限制

- **仅给现有 AI 应用接一个工具**：MCP 成本和生态更匹配。
- **两个已知企业 Agent 简单任务协作**：A2A 通常更直接。
- **规范 Released 不等于生态普及**：需要真实对端和跨实现测试。
- **模块成熟度不同**：Authorization、Meta-protocol 等不能按 Released 1.2 处理。
- **DID 不自动解决信任**：密钥控制、域名安全、服务信誉和授权仍需治理。
- **JSON-LD 与 DID 增加实现成本**：小型应用未必需要这些能力。
- **群组 E2EE 仍需看具体 Profile**：不能笼统宣称所有消息都有同等端到端加密保障。

## 8. 与 MCP、A2A 的关系

| 维度 | MCP | A2A | ANP |
|---|---|---|---|
| 主要边界 | AI 应用 ↔ 工具／上下文 | 独立 Agent ↔ 独立 Agent | 开放网络中的身份、发现、认证、消息 |
| 核心入口 | Host／Client／Server | Agent Card、Task、Message、Artifact | DID、Agent Description、Discovery、Messaging |
| 身份路线 | 由应用／传输安全机制承载 | 使用标准 Web 安全实践 | DID 与 Web 基础设施是核心设计 |
| 当前采用判断 | 事实标准之一 | 领先开放标准 | 独立新兴生态 |

ANP 可以引用 MCP 接口，因此并非所有模块都与 MCP 互斥；但在通用 Agent 协作选型上，它与 A2A 的部分目标重叠。

## 9. 采用与成熟度判断

ANP 已有多份完整规范与开源实现，不能贬为“只有个人想法”。但截至本次核验，缺乏与 MCP／A2A 同等级的跨厂商平台采用证据，故应归类为**独立新兴协议套件**。生产采用前应重点验证对端数量、互操作测试、安全审计和模块状态，而不是仅看仓库文档完整度。

## 10. 官方原始资料

- [ANP 主仓库](https://github.com/agent-network-protocol/AgentNetworkProtocol)
- [Agent Description v1.2](https://agent-network-protocol.com/specs/1.2/agent-description)
- [Agent Discovery v1.2](https://agent-network-protocol.com/specs/1.2/agent-discovery)
- [DID Authentication v1.2](https://agent-network-protocol.com/specs/1.2/did-authentication)
- [Messaging 规范](https://agent-network-protocol.com/specs/1.2/message/)

比较阅读：[A2A](a2a.md)、[MCP](mcp.md)。
