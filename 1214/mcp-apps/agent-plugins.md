# Agent Plugins

> 类型：打包 Agent Skills、MCP Server 与客户端扩展的可移植包格式  
> 本次核验版本：1.0.0  
> 是否网络协议：否  
> 资料核验日期：2026-12-13  
> 定位判断：由多家厂商参与的新兴包格式，但项目很新，不能假定所有 Agent 客户端兼容。

## 一句话结论

Agent Plugins 规定怎样把 `plugin.json`、Skills、`mcp.json` 和客户端特定扩展组织成一个可校验、可分发的包；它不定义插件市场、安装 UX、沙箱、权限提示或网络 RPC。

## 1. 原始定义

Agent Plugins 1.0.0 是可移植包格式，目标是把 Agent 能力作为一个整体交付，而不是让用户分别复制 Skill、配置 MCP Server、再处理客户端扩展。

规范关注：

- 包目录结构；
- manifest 与 Schema 校验；
- 组件发现；
- 包内组件失败时的隔离；
- 跨客户端可复用的基础布局。

初始技术指导委员会包括 Amazon、Cursor、Microsoft、OpenAI、Vercel。多家参与是积极信号，但项目年龄和实际客户端覆盖仍需单独评估。

## 2. 要解决的问题

一个真实 Agent 能力可能同时包含：

- 专业操作说明；
- 辅助脚本和参考文件；
- 一个或多个 MCP Server；
- 针对某客户端的附加功能。

没有统一包结构时，安装文档和目录约定容易碎片化。Agent Plugins 尝试提供共同的最外层“信封”。

## 3. 包结构

典型布局：

```text
my-plugin/
├── plugin.json
├── skills/
│   └── my-skill/
│       └── SKILL.md
├── mcp.json
└── client-specific-extension-directories/
```

固定位置的 `skills/` 和 `mcp.json` 让兼容客户端发现标准组件；客户端扩展目录用于不能被通用部分表达的能力。

## 4. 官方最小 manifest

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "minimal-plugin"
}
```

该示例只证明 manifest 的最小形态。实际包含 Skills、MCP Server 或扩展时，还要按 Build Guide 和 JSON Schema 添加并校验对应组件。

## 5. 工作流程

```text
作者编写 plugin.json
  ├── 放入标准 Skills
  ├── 放入 MCP 配置
  └── 按需加入客户端扩展
        │
        ▼
使用官方 Schema／工具校验
        │
        ▼
兼容客户端发现组件、隔离单个组件失败并加载
```

最后一步中的具体安装入口、信任提示和运行隔离由客户端决定，不是 1.0.0 核心规范统一给出的行为。

## 6. 适用条件

- 需要把多个 Agent 组件作为一个版本化单元分发。
- 目标客户端声明支持 Agent Plugins，或你为其提供适配。
- 包内 Skills 和 MCP 配置本身符合各自规范。
- 使用 Schema 校验，且测试缺失依赖、错误组件和部分失败。
- 对第三方插件的代码和 MCP Server 有独立安全审查。

## 7. 典型场景

- 公司内部发布“财务分析插件”：包含分析 Skill、数据 MCP Server 和模板。
- 开源项目把安装说明从多步复制变成一个标准包。
- 工具作者同时分发标准能力和某客户端的增强功能。
- 平台在校验阶段发现无效组件，并避免单个坏组件破坏整个包加载。

## 8. 不适用场景与限制

- **运行时工具调用协议**：仍由 MCP 等负责。
- **任务知识本身**：仍是 Agent Skills 的职责。
- **统一应用商店**：规范不定义市场、搜索、支付或分发平台。
- **统一权限 UX**：安装确认和授权界面由客户端决定。
- **不是安全沙箱标准**：插件可含代码和远程服务配置，必须另行审查。
- **包格式兼容不等于全功能兼容**：客户端特定扩展天然可能不可移植。

## 9. 与相邻项目的关系

| 层次 | 项目 | 职责 |
|---|---|---|
| 内容 | Agent Skills | 描述某类任务的指令和资源。 |
| 连接 | MCP | 提供工具、资源和提示接口。 |
| 包装 | Agent Plugins | 把 Skills、MCP 配置和扩展组成一个包。 |
| 项目守则 | AGENTS.md | 给仓库内工作提供持续指令。 |

## 10. 采用与成熟度判断

Agent Plugins 有正式 1.0.0 Schema 和多家知名厂商参与，但仍属于**很新的开放格式**。现阶段适合试点和工具链验证，不宜在没有目标客户端支持清单的情况下把它当作普遍可移植标准。

## 11. 官方原始资料

- [Agent Plugins 官方站点](https://agent-plugins.org/)
- [Agent Plugins 1.0.0 Specification](https://agent-plugins.org/specification)
- [Build an Agent Plugin](https://agent-plugins.org/plugin-authors/build-an-agent-plugin)

相关项目：[Agent Skills](agent-skills.md)、[MCP](mcp.md)、[AGENTS.md](agents-md.md)。
