# Agent Skills（SKILLS）

> 类型：可复用 Agent 指令、脚本和资源的目录／文件格式  
> 是否网络协议：否  
> 资料核验日期：2026-12-13  
> 定位判断：活跃开放格式，适合跨工具复用专业知识；不能替代 MCP、A2A 或模型 API。

## 一句话结论

Agent Skills 把“完成某类任务的知识和操作流程”封装为含 `SKILL.md` 的目录，让兼容 Agent 先看到名称与描述，命中任务后再加载完整说明，并按需读取引用或运行脚本。

## 1. 原始定义

Agent Skills 规范定义的是一种目录格式，而不是 RPC。核心入口是 `SKILL.md`：

- YAML frontmatter 提供机器可读元数据；
- Markdown 正文提供操作指令；
- 可选目录提供脚本、参考资料和资产；
- 通过渐进披露控制上下文占用。

项目由 Anthropic 贡献并进入 AAIF 中立治理。这里的 “Skills” 不应与 A2A Agent Card 中用于宣传能力的 `skills` 字段混为一谈。

## 2. 要解决的问题

团队经常反复粘贴同一套流程：如何生成报告、怎样操作内部系统、代码评审遵循什么规则、某个文件格式如何处理。直接把所有说明塞入系统提示会：

- 长期占用上下文；
- 难以版本控制和复用；
- 不同任务之间互相干扰；
- 大段参考文档即使不被需要也被加载。

Skills 用“按需发现、按需加载”把专业知识模块化。

## 3. 目录结构与元数据

典型结构：

```text
my-skill/
├── SKILL.md
├── scripts/
│   └── helper.py
├── references/
│   └── details.md
└── assets/
    └── template.txt
```

其中只有 `SKILL.md` 是核心必需入口；其他目录按需要添加。

Frontmatter 字段：

| 字段 | 要求 | 用途 |
|---|---|---|
| `name` | 必填 | Skill 名称。 |
| `description` | 必填 | 做什么、何时使用，供匹配与发现。 |
| `license` | 可选 | 许可证信息。 |
| `compatibility` | 可选 | 运行环境或兼容要求。 |
| `metadata` | 可选 | 额外键值元数据。 |
| `allowed-tools` | 实验性 | 对允许工具的约束表达；支持情况取决于宿主。 |

## 4. 官方最小示例

官方规范给出的最小 `SKILL.md` 形态为：

```markdown
---
name: skill-name
description: A description of what this skill does and when to use it.
---
```

实际使用时，在 frontmatter 后写具体指令。例如下面是一个**依据格式编写的应用示例**，不是官方逐字示例：

```markdown
---
name: release-notes
description: Draft consistent release notes from a list of merged changes. Use when preparing a product release summary.
---

# Release notes workflow

1. Group changes by user-visible impact.
2. Separate breaking changes, features, fixes, and internal work.
3. Do not invent version numbers or change descriptions.
4. Read references/style.md when the full style guide is needed.
```

## 5. 渐进披露

规范的核心运行方式：

1. **启动时**：只加载各 Skill 的 `name` 和 `description`。
2. **任务匹配后**：加载完整 `SKILL.md`。
3. **执行中**：按需读取 `references/`、使用 `assets/` 或执行 `scripts/`。

这意味着 `description` 是路由信息，正文是操作手册，引用文件是按需资料；三者不应写成重复内容。

## 6. 适用条件

- 宿主 Agent 支持 Agent Skills 格式或你已自行实现加载器。
- Skill 能描述为相对稳定的任务流程，而非每次完全变化的逻辑。
- 文件和脚本可以随项目、插件或包一起版本控制。
- 脚本所需依赖、权限和平台要求有明确说明。
- 对 `allowed-tools` 等实验字段不会假定所有客户端强制执行。

## 7. 典型场景

- 财务报表生成规范与模板。
- PDF、DOCX、PPTX 等文件处理步骤和辅助脚本。
- 公司代码评审、发布、故障排查手册。
- 特定内部 API 的操作说明与调用脚本。
- 把同一套领域流程复用到多个兼容编码或办公 Agent。

## 8. 不适用场景与限制

- **实时读取远程数据库**：仍需工具或 MCP；Skill 只能告诉 Agent 如何操作。
- **跨组织 Agent 任务管理**：属于 A2A。
- **前端状态流**：属于 AG-UI 等协议。
- **Skill 不是安全边界**：其中脚本可能执行危险操作，引用内容也可能包含提示注入。
- **格式兼容不等于行为一致**：不同模型和宿主对指令遵循、工具限制和脚本执行可能不同。
- **上下文节省不是零成本**：匹配错误会漏加载，描述不清会误加载。

## 9. 与 AGENTS.md、MCP 的差别

| 项目 | 主要内容 | 解决的问题 |
|---|---|---|
| Agent Skills | 某类任务的指令、脚本、参考和资产 | 可复用专业能力，按需加载。 |
| AGENTS.md | 仓库级／目录级工作守则 | 告诉编码 Agent 在本项目怎样工作。 |
| MCP | 网络或本地进程接口 | 发现并调用真实外部工具与上下文。 |

一个 Skill 可以指导 Agent 使用某个 MCP 工具，但它本身不把该工具实现出来。

## 10. 采用与成熟度判断

Agent Skills 已有公开规范、实际 Agent 生态支持和中立治理，可视为**活跃的新兴开放格式**。其简单目录结构有利于扩散，但“多个产品支持”不等于所有实现完整支持实验字段、脚本权限或同样的匹配行为。

## 11. 官方原始资料

- [Agent Skills Specification](https://agentskills.io/specification)
- [Agent Skills Home](https://agentskills.io/home)
- [AAIF 新项目公告（含 Agent Skills）](https://www.linuxfoundation.org/press/agentic-ai-foundation-announces-four-new-projects-agent-skills-open-responses-openenv-and-opensandbox)

相关格式：[AGENTS.md](agents-md.md)、[Agent Plugins](agent-plugins.md)。
