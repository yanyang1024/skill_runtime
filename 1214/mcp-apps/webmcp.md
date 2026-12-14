# WebMCP

> 类型：网页向浏览器内／授权帧内智能体暴露工具的 JavaScript API 草案  
> 当前阶段：W3C Web Machine Learning Community Group 孵化，不是 W3C 正式标准  
> 资料核验日期：2026-12-13  
> 定位判断：早期实现与原型阶段，不能视为主流浏览器全面支持的稳定标准。

## 一句话结论

WebMCP 让当前网页把已有功能注册成工具，由浏览器仲裁并提供给浏览器内 Agent 或获授权的帧内 Agent 使用。它特别适合复用当前标签页的 UI 状态、登录态和用户协作流程，但不等于“在网页里启动一个网络 MCP Server”。

## 1. 原始定义

WebMCP 是 W3C Web Machine Learning Community Group 的孵化项目，提出浏览器 JavaScript API，让 Web 应用向智能体暴露结构化工具。

核心关系为：

```text
网页 JavaScript
  └── document.modelContext.registerTool(...)
          │
          ▼
浏览器：发现、权限、仲裁与生命周期
          │
          ▼
浏览器内 Agent／获授权的帧内 Agent
```

规范本身不要求浏览器一定把这些工具以 MCP wire format 暴露给 Agent。因此，WebMCP 与 MCP 在概念上相近，但不是同一个规范，也不是简单的“MCP over Web”。

## 2. 要解决的问题

如果 Agent 只能通过通用浏览器自动化操作网页，它往往需要模拟点击、读取 DOM，并猜测当前状态。WebMCP 让网页直接声明：

- 有哪些可调用功能；
- 输入 JSON Schema 是什么；
- 怎样执行；
- 返回什么结构化内容；
- 工具何时注册、变更或注销。

这样可以复用网页已有的业务校验、登录态和用户上下文，减少脆弱的界面自动化。

## 3. 当前官方 API 使用样例

以下使用当前规范中的 `document.modelContext.registerTool()`：

```js
const controller = new AbortController();

await document.modelContext.registerTool({
  name: "add-todo",
  description: "Add a new item to the user's active todo list",
  inputSchema: {
    type: "object",
    properties: {
      text: { type: "string", description: "The text content of the todo item" }
    },
    required: ["text"]
  },
  async execute({ text }) {
    await addTodoItemToCollection(text);
    return {
      content: [
        { type: "text", text: `Added todo item: "${text}" successfully.` }
      ]
    };
  }
}, { signal: controller.signal });

// 取消注册
// controller.abort();
```

`addTodoItemToCollection()` 是网页自身已有的业务函数；WebMCP 负责注册和工具契约，不提供这个业务实现。

## 4. 当前 API 与旧资料的差异

阅读早期文章时必须注意：

- 当前使用 **`document.modelContext`**，不是旧文章里的 `navigator.modelContext`。
- 当前 `registerTool()` 返回 **Promise**，示例应使用 `await` 或正确处理异步结果。
- 旧 `provideContext()` 已移除。
- 声明式 HTML Form API 目前属于单独探索，不在当前规范主体的稳定能力内。
- 可用 `AbortController.signal` 控制注册生命周期。

直接复制旧 API 很可能导致示例无法运行。

## 5. 其他核心能力

当前资料还涉及：

- `getTools()`：获取工具；
- `executeTool()`：执行工具；
- `toolchange`：观察工具集合变化；
- Permissions Policy：控制能力暴露；
- `exposedTo`：限定工具暴露对象／范围。

浏览器是重要仲裁者，网页声明工具不代表任意 Agent 都能无条件调用。

## 6. 适用条件

- 目标浏览器或宿主明确实现当前 WebMCP API。
- 网页能在 JavaScript 中提供工具函数和输入 Schema。
- 工具与当前页面会话、登录态或 UI 状态存在实际协同价值。
- 已实现权限、用户确认、参数校验和副作用保护。
- 能处理工具动态注册、注销、页面导航及帧生命周期。
- 对草案 API 变更准备特性检测和适配层。

## 7. 典型场景

- Todo 页面把“新增任务”注册为工具，复用当前登录态。
- 设计工具向浏览器 Agent 暴露当前画布操作。
- 电商页面提供受控的商品筛选、比较和购物车功能。
- 企业 Web 应用让用户与 Agent 协同填写复杂表单。
- 网页根据当前路由和权限动态暴露或撤销工具。

## 8. 不适用场景与限制

- **跨组织通用 Agent 任务协议**：使用 A2A。
- **独立部署的工具服务**：MCP Server 更适合。
- **无浏览器环境**：WebMCP 的 `document` API 不适用。
- **草案不是正式 W3C 标准**：Community Group 孵化不能写成 W3C Recommendation。
- **并非所有浏览器默认可用**：需要按实现状态和 Origin Trial 条件验证。
- **安全边界仍需应用实现**：敏感操作不能只靠模型或网页描述自律。

## 9. 官方实现状态快照

官方 implementation status 页在本次核验时列出：

- Chrome 149：Origin Trial；
- Edge 150：Origin Trial；
- ChatGPT Desktop：支持；
- Brave Leo：支持预计 2027-01-05；
- Meta Ray-Ban Display：coming soon。

这些只是该页面当时的状态快照，尤其未来日期和 coming soon 不应写成已经交付。它也不能被概括为“主流浏览器全面支持”。

## 10. 采用与成熟度判断

WebMCP 有 W3C Community Group 孵化和多个早期实现，超越了个人概念提案；但仍属于**草案／早期实现**。适合原型、Origin Trial 和受限环境试验，生产选型必须做特性检测、降级方案并跟踪 API 变更。

## 11. 官方原始资料

- [WebMCP 官方仓库](https://github.com/webmachinelearning/webmcp)
- [当前规范草案](https://webmachinelearning.github.io/webmcp/)
- [Implementation Status](https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md)
- [W3C 对开源项目支持计划的说明](https://www.w3.org/blog/2026/w3c-launches-second-pilot-of-program-to-support-open-source-projects/)

通用工具协议见 [MCP](mcp.md)。
