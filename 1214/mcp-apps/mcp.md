# Model Context Protocol（MCP）

> 类型：AI 应用与外部工具／上下文之间的开放通信协议  
> 本次核验版本：2026-07-28  
> 资料核验日期：2026-12-13  
> 定位判断：工具与上下文连接层的事实标准之一，但客户端版本和可选扩展支持并不完全一致。

## 一句话结论

MCP 解决的是“AI 应用如何以统一方式发现并使用外部能力”，而不是不同独立智能体如何协作，也不是模型提供方 API 本身。它最适合把数据库、搜索、文件、业务系统和开发工具接到多个 AI 宿主中。

## 1. 原始定义

官方将 MCP 定义为连接 AI 应用与外部系统的开放标准。其架构围绕三类角色：

- **Host**：用户直接使用的 AI 应用，例如桌面助手、IDE 或聊天应用。
- **Client**：Host 内维护与某个 MCP Server 连接的协议客户端。
- **Server**：通过统一接口暴露工具、资源、提示等能力的程序。

从模型视角看，MCP 把“有哪些可用能力、如何描述参数、如何执行、结果怎样返回”变成一致协议；从工具提供方视角看，一个 Server 可以被多个兼容 Host 复用。

## 2. 要解决的问题

没有 MCP 时，每接一个模型应用往往要重写：

1. 工具发现与能力描述；
2. 参数 Schema 与结果格式；
3. 本地或远程连接；
4. 权限、用户确认和生命周期；
5. 资源读取、提示模板等周边交互。

MCP 标准化的是这个应用集成边界。它不规定模型怎样推理，也不要求 Server 必须用 LLM。

## 3. 核心抽象与工作流程

### 3.1 Server 原语

| 原语 | 用途 | 典型例子 |
|---|---|---|
| Tools | 可执行操作，通常可由模型选择调用 | 查询订单、创建工单、运行测试 |
| Resources | 可读取的数据或上下文 | 文件、数据库记录、文档、日志 |
| Prompts | 可复用的提示模板 | “帮我审查这个 PR”的预置工作流 |

### 3.2 传输与编码

- 消息基于 **JSON-RPC 2.0**。
- 本地工具常使用 **stdio** 子进程。
- 远程连接使用 **Streamable HTTP**。
- 旧的独立 HTTP+SSE 传输已进入 Deprecated；新实现应使用 Streamable HTTP。

### 3.3 当前版本的重要变化

2026-07-28 版与大量旧教程存在显著差别：

- 协议核心改为无状态、自包含请求；
- 不再以旧的 `initialize`／`initialized` 握手建立协议级会话；
- 删除协议级 Session 与 `Mcp-Session-Id`；
- 使用 `_meta` 和 `MCP-Protocol-Version` 在逐请求层面表达版本与能力；
- `server/discover` 用于发现；
- Tasks 不再是核心必备部分，而成为 `io.modelcontextprotocol/tasks` 扩展；
- Roots、Sampling、Logging 和旧 HTTP+SSE 均标为 Deprecated。

**实务含义**：旧博客中的代码可能仍能配合旧 SDK 工作，但不能据此推断当前协议核心。部署时要同时记录“规范版本、SDK 版本、Host 支持版本”。

## 4. 官方使用样例

### 4.1 Python Server

以下代码来自官方 Python SDK 当前示例，展示一个工具与一个资源：

```python
from mcp.server import MCPServer

mcp = MCPServer("Demo")

@mcp.tool()
def add(a: int, b: int) -> int:
    """Add two numbers."""
    return a + b

@mcp.resource("greeting://{name}")
def greeting(name: str) -> str:
    """Greet someone by name."""
    return f"Hello, {name}!"
```

### 4.2 Python Client

```python
import asyncio
from mcp import Client

async def main() -> None:
    async with Client("http://localhost:8000/mcp") as client:
        result = await client.call_tool("add", {"a": 1, "b": 2})
        print(result.structured_content)

asyncio.run(main())
```

这两个片段说明 MCP 的基本开发体验：Server 声明能力，Client 发现并调用；模型是否以及如何决定调用工具，由 Host／Agent 逻辑负责。

## 5. 适用条件

采用 MCP 通常需要满足以下条件：

- 至少有一个兼容的 Host／Client，或你愿意在自己的应用中嵌入 Client。
- Server 的能力可以清晰表达为工具、资源或提示。
- 你能定义输入输出 Schema、错误处理、认证和授权边界。
- 对写操作有用户确认、最小权限、审计和防护策略。
- 对远程部署能处理 TLS、身份、令牌、租户隔离和网络访问控制。

MCP 的价值在“一次实现，多处接入”时最大。只有一个私有应用且永不需要互操作时，直接函数调用也可能更简单。

## 6. 典型场景

- IDE 通过 MCP 使用 issue 系统、浏览器、测试工具和代码检索服务。
- 企业助手连接 CRM、ERP、数据仓库、工单和内部搜索。
- 数据团队把指标查询和语义层封装为 MCP Tools／Resources。
- 多个桌面 AI 客户端复用同一个本地文件或效率工具 Server。
- 平台团队统一建设公司内部 MCP Server 目录，减少每个助手的重复适配。

## 7. 不适用场景与限制

- **独立智能体之间的长任务协作**：A2A 的 Task、Artifact、Agent Card 更匹配。
- **统一模型提供方 API**：Open Responses 或各模型 SDK 解决的是另一层。
- **前端运行状态流**：MCP 不是完整的 Agent–UI 事件协议。
- **仅打包提示和脚本**：Agent Skills 更轻量。
- **MCP 并不自动提供安全**：工具描述可能误导模型，Server 也可能恶意或越权；不能把“兼容 MCP”当作可信认证。
- **生态版本差异**：旧 Server、旧 Host 和新 SDK 之间可能需要兼容配置。

## 8. 采用与成熟度判断

MCP 已获得广泛的模型应用、IDE、SDK 和工具生态支持，可合理称为**事实标准之一**。但这个判断限于“AI 应用连接外部工具和上下文”的边界：

- 不代表 MCP 已成为所有多智能体通信的默认标准；
- 不代表所有 Host 支持所有原语、传输和扩展；
- 不代表 Deprecated 功能已从所有实现中消失；
- 不代表接入 MCP 后无需自行设计权限和安全。

## 9. 官方原始资料

- [MCP Specification 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28)
- [2026-07-28 Changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)
- [Versioning](https://modelcontextprotocol.io/docs/learn/versioning)
- [Architecture](https://modelcontextprotocol.io/docs/learn/architecture)
- [官方版本发布公告](https://blog.modelcontextprotocol.io/posts/2026-07-28/)
- [Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)

相关界面扩展见 [MCP Apps](mcp-apps.md)。
