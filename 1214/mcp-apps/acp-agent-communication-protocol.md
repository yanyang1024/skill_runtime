# Agent Communication Protocol（ACP，IBM／BeeAI，已归档）

> 类型：REST-first 的通用智能体通信协议  
> 当前状态：已宣布并入 A2A，停止独立活跃开发  
> 资料核验日期：2026-12-13  
> 定位判断：历史项目；用于读懂旧资料，不建议新项目作为 A2A 的竞争方案采用。

## 一句话结论

IBM／BeeAI 的 Agent Communication Protocol 曾尝试用 REST、Agent Manifest、Run、Message 和 SSE 统一智能体调用。2025-08-29 官方宣布与 A2A 合力，BeeAI 转向 A2A；因此今天看到“ACP”时必须先确认不是 Zed 的 Agent Client Protocol。

## 1. 原始定义与历史定位

该项目由 IBM Research／BeeAI 生态推动，目标是让不同实现的 Agent 通过简单 REST 接口被发现和调用。其设计强调：

- REST-first；
- Agent Manifest 描述能力；
- Run 表示一次执行；
- Message 与 MessagePart 表达多模态输入输出；
- Await 处理需要外部输入的暂停；
- Session 维护连续交互；
- SSE 提供流式结果。

这些理念与后来的 A2A 有明显重叠，最终项目选择合并而非继续维护两套通用标准。

## 2. 核心抽象

| 抽象 | 用途 |
|---|---|
| Agent Manifest | 描述 Agent 名称、能力和调用信息。 |
| Run | 一次 Agent 执行及其状态／结果。 |
| Message | 一次输入或输出消息。 |
| MessagePart | 消息内的文本或其他内容片段。 |
| Await | 表示执行等待外部输入。 |
| Session | 关联连续交互。 |

主要端点形态包括：

- `GET /agents`：发现可用 Agent；
- `POST /runs`：创建一次运行；
- SSE：接收流式输出。

## 3. 归档使用样例

### 3.1 发现 Agent

归档接口最基本的调用为：

```bash
curl http://localhost:8000/agents
```

### 3.2 Python SDK 形态

归档 README 的 SDK 使用 `acp-sdk`，通过 Server 和 `@server.agent()` 装饰器声明 Agent。下面是仅保留结构的学习骨架，省略号代表归档示例中的具体类型、消息转换和 yield 逻辑，**不是完整可运行程序**：

```python
from acp_sdk.server import Server

server = Server()

@server.agent()
async def echo(...):
    ...
```

创建 Run 的归档示例使用：

```bash
curl -X POST http://localhost:8000/runs ...
```

这里刻意不补造请求体：旧 SDK 与旧文档应以归档仓库中的完整示例为准，而不是把 A2A v1 或 Zed ACP 的字段填进来。

## 4. 曾经的适用场景

- 通过统一 REST API 调用本地或远程 Agent；
- 在 BeeAI 平台中发现和运行多个 Agent；
- 用 SSE 展示流式执行结果；
- 用 Session 和 Await 实现多轮交互。

这些需求今天通常应优先评估 A2A；如果只是工具接入则评估 MCP。

## 5. 当前限制

- 不再作为独立活跃协议演进；
- 旧 SDK、旧部署和新生态之间缺乏持续发展保障；
- 网络上“ACP 是通用 Agent 协议”的文章可能停留在合并前；
- 与 Zed ACP 同名，搜索和依赖安装时极易误用。

## 6. 合并意味着什么

2025-08-29 的 LF AI & Data 官方公告说明 ACP 与 A2A 在 Linux 基金会体系下合力，ACP 团队停止独立活跃开发，BeeAI 转向 A2A。

因此合理的迁移理解是：

```text
旧 BeeAI／ACP 资料
    └── 用于理解 Manifest、Run、Message、Await 的历史设计
          └── 新通用 Agent 互操作需求 → 评估 A2A
```

“并入 A2A”不表示旧 ACP 请求可以原样发给 A2A Server；两者的数据模型和端点并不相同，需要真实迁移。

## 7. 采用与成熟度判断

这是**已归档的历史项目**。它曾对通用 Agent 通信设计产生影响，但不应再与 MCP、现行 A2A 或 Zed ACP 并列为新项目候选项。

## 8. 官方原始资料

- [IBM Research 项目页](https://research.ibm.com/projects/agent-communication-protocol)
- [归档仓库与原始示例](https://github.com/i-am-bee/acp)
- [ACP joins forces with A2A（2025-08-29）](https://lfaidata.foundation/communityblog/2025/08/29/acp-joins-forces-with-a2a-under-the-linux-foundations-lf-ai-data/)

现行替代方向见 [A2A](a2a.md)；同名编码协议见 [Agent Client Protocol](acp-agent-client-protocol.md)。
