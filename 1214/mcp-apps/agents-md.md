# AGENTS.md

> 类型：仓库内供编码智能体读取的 Markdown 项目指令约定  
> 是否网络协议：否  
> 资料核验日期：2026-12-13  
> 定位判断：简单、低摩擦的事实性格式；适合项目工作守则，不是运行时通信标准。

## 一句话结论

AGENTS.md 用普通 Markdown 告诉编码 Agent 在这个仓库里怎样安装、测试、构建、提交和修改代码；无需 YAML Schema、SDK 或专门传输。子目录可以放更具体的文件，距离目标文件更近的指令优先。

## 1. 原始定义

AGENTS.md 的官方定位是给编码智能体阅读的项目说明：把构建步骤、测试命令、代码规范和注意事项放在仓库中，让 Agent 不必只依赖通用训练知识或用户重复说明。

它现由 AAIF 托管。格式本身没有必填 frontmatter，也没有 `initialize`、请求／响应或工具发现机制。

## 2. 要解决的问题

很多仓库已有给人看的 README，但编码 Agent 还需要更具体的操作约束：

- 使用哪个包管理器；
- 测试、lint、类型检查和构建命令；
- 生成文件能否修改；
- 哪些目录有特殊规则；
- 提交信息、分支、代码风格和测试要求；
- 常见环境陷阱。

AGENTS.md 把这些指令作为仓库内容版本化，并随代码一起评审。

## 3. 文件发现与优先级

典型方式：

```text
repository/
├── AGENTS.md
├── frontend/
│   ├── AGENTS.md
│   └── src/...
└── backend/
    └── src/...
```

- 根目录文件提供全仓库通用规则。
- 子目录文件为其范围提供更具体规则。
- 修改某文件时，离它最近的 AGENTS.md 优先于更上层的一般说明。
- 用户显式指令具有更高优先级。

具体产品的扫描范围、合并算法和额外配置文件可能不同，应查看所用 Agent 的实现文档。

## 4. 使用样例

以下是依据“普通 Markdown、无必填字段”约定编写的示例，不是官方逐字模板：

```markdown
# Coding guide

## Setup

- Use the existing lockfile and package manager.
- Do not edit generated files under `src/generated/`.

## Validation

- Run the unit tests for every changed package.
- Run the formatter and type checker before finishing.

## Code style

- Preserve existing public APIs unless the task requires a change.
- Add regression tests for bug fixes.

## Commits

- Describe the user-visible behavior, not only the implementation.
```

这份文件的价值在“具体且可执行”。“请写出高质量代码”之类泛泛指令很难改变 Agent 行为。

## 5. 适用条件

- 项目由支持 AGENTS.md 的编码 Agent 处理，或工具已配置为读取它。
- 指令适合公开给所有有权读取仓库的人与自动化系统。
- 规则能通过代码评审持续维护。
- 命令、路径和范围尽量明确，避免相互矛盾。

## 6. 典型场景

- Monorepo 为前端、后端和基础设施分别定义检查命令。
- 禁止 Agent 修改自动生成代码或迁移历史。
- 指定代码风格、测试覆盖和提交格式。
- 记录构建系统的特殊约束与常见失败处理。
- 让新加入项目的 Agent 快速获得仓库特定上下文。

## 7. 不适用场景与限制

- **按需加载某个专业任务手册**：Agent Skills 更适合。
- **暴露实时工具／数据库**：需要 MCP 或直接工具接口。
- **远程 Agent 互操作**：需要 A2A 等协议。
- **不是权限控制**：文件中的“禁止”只是指令，不能代替 CI、文件权限、沙箱和代码审查。
- **不是秘密存储**：不要在 AGENTS.md 中放 token、密码或敏感配置。
- **指令可能冲突**：根目录和子目录规则需要定期审查。

## 8. 与 Agent Skills 的差别

AGENTS.md 更像“在本仓库工作时的守则”，通常随目录作用域持续生效；Agent Skills 更像“做某类任务时按需打开的操作手册”。一个仓库可以同时使用两者。

## 9. 采用与成熟度判断

AGENTS.md 的极低格式成本促进了采用。官方页面自报已被超过 60,000 个开源项目使用，这一数字应视为**项目官方自报**而非独立审计。

可以把它看作一种事实性项目约定，但这不意味着：所有 Agent 都以相同方式解析、所有规则都被可靠执行、或它已经成为正式技术标准。

## 10. 官方原始资料

- [AGENTS.md 官方站点与格式说明](https://agents.md/)

相关格式：[Agent Skills](agent-skills.md)、[Agent Plugins](agent-plugins.md)。
