# Astryx「为 AI Agent 原生设计」：核心思想、交互模式与源码分析

> 研究对象：`meta/astryx`；重点阅读 CLI `0.7.18` 及其 main 分支源码快照。本文不是功能罗列，而是回答一个问题：**Astryx 如何把设计系统从“给人阅读的组件库”变成“Agent 可发现、可调用、可纠错、可持续验证的执行环境”？**
>
> 说明：下文将“官方明确陈述”“源码直接可见”“基于这些证据的设计判断”分开表述。代码块为真实源码节选，省略处以注释标明。

![Astryx Agent 原生设计闭环](assets/astryx-agent-loop.png)

## 研究范围与证据定位

| 证据 | 本次核对范围 |
|---|---|
| Astryx 源码 | main 分支快照 `4025f1315e19901a4a51cbd4011f4a9b3eda99e6`；CLI package 版本 `0.7.18`，Node 要求 `>=22.13.0` |
| 官方资料 | Astryx CLI 博客、`build` 博客、Working with AI、Vibe Tests |
| 代码定位 | 文中给出包内路径、行号和本地源码深链；代码块均为节选，未把建议代码冒充上游实现 |

## 一、执行摘要

Astryx 的 Agent 原生设计可以浓缩为一句话：**把 CLI 建成唯一事实源，再把同一事实源投影成人类帮助、JSON API、能力清单、MCP 工具和文档站；同时用高质量模板、确定性任务检索、结构化错误和持续评测，让 Agent 完成真实 UI 任务。**

它不是简单地“给组件库补一份 AI 文档”，而是改变了工具设计的起点：

1. **机器契约优先，而不是终端文本优先。** 所有命令有统一 JSON 包络，错误有稳定代码，Agent 不需要解析给人看的自然语言。
2. **能力可发现，而不是依赖模型记忆。** manifest 描述命令、参数、返回类型、示例、退出码、可用性和版本。
3. **按需取上下文，而不是一次塞入全部文档。** `search`、`build`、`component`、`--detail brief`、`--dense` 构成渐进式披露。
4. **围绕任务组织，而不是围绕组件名组织。** `build "analytics dashboard"` 返回起点模板、block、component、frame/foundation 和下一步动作。
5. **利用模型的模仿倾向，而不是假设它会凭空写好 UI。** 高质量 page/block/component 示例比单独罗列 props 更重要。
6. **把失败当成协议的一部分。** 稳定错误码、可选 suggestions、非零退出码和明确修复提示支持自动恢复。
7. **用真实任务评测闭环，而不是把“AI-friendly”当宣传语。** 子代理隔离、独立 Judge、UX 导向 prompt 和 nightly evaluation 用来持续验证系统。

**我的核心判断：Astryx 最值得复用的不是某个命令，而是“契约—上下文—执行—反馈”的闭环。** 对任何 Agent 工具、coding harness 或内部开发平台，这套方法都比单纯增加 MCP Server 更有价值。

---

## 二、为什么传统“AI 友好文档”不够

传统组件库通常这样支持 Agent：提供文档站、Storybook、README，再期望模型搜索并理解。它至少有五类系统性问题：

| 问题 | 对 Agent 的实际影响 | Astryx 的对应机制 |
|---|---|---|
| 文档、CLI、组件版本不同步 | 学到不存在的 prop 或旧 import | CLI 是事实源；项目内命令回答项目实际版本 |
| 文档面向人类浏览 | 难以稳定提取参数和返回结构 | `--json`、manifest、类型化 API |
| 全量上下文过大 | 成本高、关键信息被稀释 | `build/search` 检索，brief/dense 分层输出 |
| 只有原子 API，没有任务路径 | 知道 Button，却不会组合完整页面 | page → block → component 的任务包 |
| 出错只有一段文本 | 无法可靠分支和自动修复 | 稳定 `code`、错误包络、suggestions |

官方对第一点的表述非常直接：“CLI is the docs”，文档站是 CLI 的 consumer，而不是另维护一份可能过期的真相。[^1^]

对第二点的洞察更关键：官方发现 Agent 明明拥有全部 props 和示例，仍会绕开设计系统，因为它在复制质量不佳的示例。于是他们先提高模板质量，再把示例拆成 page、block、component 三种粒度。[^2^]

这说明 **Agent 原生设计首先是信息供应链设计，其次才是提示词设计**。

---

## 三、核心思想 1：CLI 是事实源，文档站只是投影

### 3.1 不是“三份文档”，而是“一份定义，多种消费者”

`defineCommand()` 的文件注释把依赖关系写得很清楚：同一个 `CommandDoc + FunctionDoc` 转换成 Commander 命令，同时供应 `--help`、manifest、`astryx docs` 和文档站。源码位置：`packages/cli/clients/cli/lib/define-command.mjs:3-24`。[define-command](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fclients%2Fcli%2Flib%2Fdefine-command.mjs&line=3&text=The%20CommandDoc%20-%3E%20Commander%20converter. "citation")

```js
// packages/cli/clients/cli/lib/define-command.mjs
export function defineCommand(parent, doc, { fn, action, hidden, bareSubcommand } = {}) {
  const token = doc.name.split(' ').pop() ?? doc.name;
  const argSpec = (doc.args ?? [])
    .map(a => {
      const inner = a.variadic ? `${a.name}...` : a.name;
      return a.required ? `<${inner}>` : `[${inner}]`;
    })
    .join(' ');

  const cmd = parent.command(argSpec ? `${token} ${argSpec}` : token,
    hidden ? { hidden: true } : {});
  Object.defineProperty(cmd, COMMAND_DOCS, {
    value: { doc, fn },
    configurable: true,
  });
  // 后续：从同一 doc 注册描述、参数、选项、示例和 exit codes
}
```

这段实现的价值不在 Commander 本身，而在于 **元数据附着在执行对象上**：`COMMAND_DOCS` 把命令和文档定义绑定，后续 manifest 不必重新猜命令结构。

### 3.2 用 CI 防止事实源漂移

manifest 文件头部明确列出 drift-guard tests：每个注册命令必须出现；每个支持 JSON 的命令必须有 response types；示例和返回类型必须与文档一致，否则 CI 失败。源码位置：`packages/cli/clients/cli/lib/manifest.mjs:3-36`。[manifest](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fclients%2Fcli%2Flib%2Fmanifest.mjs&line=20&text=Drift-guard%20tests%20(manifest.test.mjs)%20assert%20every%20registered%20command%20appears "citation")

这是一种非常重要的工程态度：**“文档不漂移”不是约定，而是构建约束。** 对其他系统的可复用做法是：

- 新 API 没有 schema、示例、错误码，就不能合入；
- manifest 与实现做快照或语义 diff；
- 返回类型必须由实现引用，而不是文档作者另写；
- 文档站、SDK、MCP tools 都从同一构建产物生成。

---

## 四、核心思想 2：统一机器契约，而不是让 Agent 抓取帮助文本

### 4.1 CLI 与可导入 API 共用响应包络

源码位置：`packages/cli/api/index.mjs:3-20`。[index](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fapi%2Findex.mjs&line=3&text=Programmatic%20API%20for%20the%20Astryx%20CLI. "citation")

```js
/**
 * Every function returns the same { type, data } envelope that `astryx --json` outputs.
 * Errors throw AstryxError (with optional .suggestions).
 */
export { component } from './component/component.mjs';
export { docs } from './docs/docs.mjs';
export { build } from './build/build.mjs';
export { AstryxError } from './error.mjs';
```

这里有两个设计决定：

- **同一实现服务不同入口。** 进程内 API 不是另一套业务逻辑，CLI 只是它的一种宿主。
- **`type` 是判别字段。** 调用方可以先判断 `component.detail`、`component.list`、`build.kit`，再进入对应解析路径。

配套的消费工具非常小，却体现了契约意识。源码位置：`packages/cli/api/json/parse.mjs:15-42`。[parse](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fapi%2Fjson%2Fparse.mjs&line=15&text=export%20function%20parseResponse(raw) "citation")

```js
export function parseResponse(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

export function assertResponse(raw, expectedType) {
  const result = parseResponse(raw);
  if (isError(result)) throw new Error(result.error);
  if (result.type !== expectedType) {
    throw new Error(`Expected type "${expectedType}", got "${result.type}"`);
  }
  return result;
}
```

### 4.2 错误代码是稳定的，消息是可读但可变化的

`AstryxError` 同时携带稳定 `code`、人类消息和可选 suggestions，默认落入 `ERR_UNKNOWN`，避免旧 throw site 破坏包络。源码位置：`packages/cli/api/error.mjs:30-51`。[error](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fapi%2Ferror.mjs&line=30&text=export%20class%20AstryxError%20extends%20Error "citation")

```js
export class AstryxError extends Error {
  suggestions;
  code;

  constructor(message, suggestions, code) {
    super(message);
    this.name = 'AstryxError';
    this.code = code || ERROR_CODES.ERR_UNKNOWN;
    if (Array.isArray(suggestions) && suggestions.length) this.suggestions = suggestions;
  }
}
```

源码注释还直接要求消费者 **branch on code, never on message text**。这是 Agent 工具设计的基本分界线：

- 人可以读 `Could not write ... EACCES`；
- 程序应判断 `ERR_WRITE_FAILED`、`ERR_INVALID_ARGUMENT`、`ERR_DEP_MISSING`；
- suggestions 给下一步候选，但不应绕过权限或用户确认。

**设计判断：** 对 Agent 来说，“可恢复错误”比“成功率很高的工具”更现实。模型和外部环境都会失败，系统要回答的是：失败后能否识别类别、保留状态并采取下一步。

---

## 五、核心思想 3：能力清单是 Agent 的 OpenAPI

### 5.1 manifest 描述的不只是命令名

`buildManifest()` 最终返回版本、API 版本、全局选项、命令树、JSON 支持、运行 base 和返回类型索引。源码位置：`packages/cli/clients/cli/lib/manifest.mjs:363-393`。[manifest-build](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fclients%2Fcli%2Flib%2Fmanifest.mjs&line=363&text=export%20function%20buildManifest(program%2C%20opts%20%3D%20%7B%7D) "citation")

```js
return {
  name: 'astryx',
  version,
  apiVersion: API_VERSION,
  description: program.description() || '',
  globalOptions: describeGlobalOptions(program),
  commands,
  jsonSupported: [...jsonSupported].sort(),
  globalMode: GLOBAL_MODE,
  base: manifestBase(shown),
  responseTypes: Object.fromEntries(
    flattenCommands(commands)
      .filter(c => c.responseTypes)
      .map(c => [c.name, [...c.responseTypes]]),
  ),
};
```

每个命令还可以包含：

- `arguments`：名称、必填、variadic、说明；
- `options`：flag、boolean/string/enum、choices、default、negate；
- `responseTypes`：该命令可能返回的判别类型；
- `examples`、`exitCodes`、`outsideProject`；
- `requires` 与 `available`：当前 base 是否实际支持；
- 子命令稳定排序，避免注册顺序无意改变输出。

### 5.2 为什么这比“一份很长的工具说明”更好

| Agent 问题 | manifest 的回答 |
|---|---|
| 我能做什么？ | 命令树与说明 |
| 这个命令怎么调用？ | 参数、选项、枚举、默认值 |
| 当前项目能不能用？ | `available` 与 `base` |
| 返回什么？ | `responseTypes` |
| 失败怎么分支？ | `exitCodes` 与稳定错误码 |
| 有没有可模仿的调用？ | `examples` |
| 双方版本是否一致？ | `version`、`apiVersion`、base version |

这形成 **discover → validate → invoke → parse → recover** 的完整链路。只实现 invoke 的 MCP 包装，并不能替代前面的发现和后面的恢复。

---

## 六、核心思想 4：渐进式披露，按任务最小化上下文

Astryx 官方建议的三步流程是：

1. `build "<idea>"`：获取起点模板、备选、相关 components 和 blocks；
2. `template <name> <path>`：把模板落入项目；
3. `component <Name>`：读取实际使用组件的 import、usage 和 props。

`init --features agents` 会把这套流程和行为规则写入 AGENTS.md、CLAUDE.md 等上下文文件；升级时还能刷新由 Astryx 管理的区块。[^3^]

这里的关键不是“自动化写了一个 AGENTS.md”，而是把上下文拆成三层：

| 层级 | 内容 | 何时进入上下文 |
|---|---|---|
| 常驻层 | 工作流、设计约束、命令入口 | 每次会话 |
| 任务层 | 与当前页面相关的模板、block、component | `build/search` 后 |
| 细节层 | 某组件完整 props、示例、源码 | 确定使用后 |

`--detail brief` 和 `--dense` 是同一思想的输出侧实现：先给签名或短文本，需要时再展开。**节省 token 只是表面收益，更重要的是减少无关上下文对决策的干扰。**

---

## 七、核心思想 5：`build` 是任务路由器，不是搜索结果列表

### 7.1 无 query 给操作手册，有 query 给组合包

源码位置：`packages/cli/api/build/build.mjs:37-79`。[build](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fapi%2Fbuild%2Fbuild.mjs&line=45&text=export%20async%20function%20build(query%2C%20options%20%3D%20%7B%7D) "citation")

```js
export async function build(query, options = {}) {
  if (!query || !String(query).trim()) {
    return buildHelp({ cwd: options.cwd });
  }
  if (options.limit != null &&
      (!Number.isInteger(options.limit) || options.limit <= 0)) {
    throw new AstryxError(
      `Invalid limit "${options.limit}". Must be a positive integer.`,
      undefined,
      ERROR_CODES.ERR_INVALID_ARGUMENT,
    );
  }
  // 有 query：运行 BUILD_TREE，返回 build.kit
}
```

这让同一入口承担两种职责：Agent 不知道流程时获得 playbook；知道目标时获得任务材料。相比要求模型先理解十几个命令，这是更低认知负担的交互。

### 7.2 返回“下一步”，而不仅是候选项

源码位置：`packages/cli/api/build/tree.mjs:33-60`。[tree](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fapi%2Fbuild%2Ftree.mjs&line=33&text=const%20main%20%3D%20defineSearcher "citation")

```js
const main = defineSearcher({
  id: 'main',
  summary: 'Ranks page templates, blocks, and components by the words of the request...',
  run: async (request, ctx) => {
    const signals = await kitSignals(request.query, request.options);
    if (!ctx.blocks) return kitAnswer(signals);
    const picked = pickBlocks(signals.idea, signals, ctx.blocks, ctx.keepBlocks);
    return kitAnswer(signals, picked.names, picked.entries);
  },
});
```

官方说明其底层是普通、确定性的 ranking：清洗 query、内置同义词扩展、词干处理、按名称/关键词/近似匹配/描述等信号评分；模板还按其实际使用的组件建立索引。相同输入得到相同结果，无网络调用，也没有另一个模型藏在后面。[^2^]

**设计判断：** 这是“确定性工具做检索，生成模型做生成”的合理分工。它带来可测试、可复现、低延迟和易调试的好处；局限是内置同义词和规则难以覆盖所有自然语言表达，因此仍需要真实任务评测，而不能把确定性等同于语义理解。

---

## 八、核心思想 6：MCP 是同一 CLI 的适配器，不是第二套产品

### 8.1 manifest 直接变成工具 schema

`toolOf()` 将命令参数和选项映射成 JSON Schema，并显式设置 `additionalProperties: false`。源码位置：`packages/cli/clients/cli/lib/mcp-tools.mjs:169-215`。[mcp-tools](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fclients%2Fcli%2Flib%2Fmcp-tools.mjs&line=169&text=function%20toolOf(command%2C%20rootOptions%2C%20docsOnly) "citation")

```js
return {
  name: words.join('_'),
  words,
  title: `astryx ${command.name}`,
  description: command.description,
  inputSchema: {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  },
  args,
  options,
  docsOnly,
};
```

调用转换时还会主动拒绝未声明字段，并统一附加 `--json`。源码位置：同文件 `325-384`。

```js
for (const key of Object.keys(given)) {
  if (used.has(key)) continue;
  throw new McpInputError(`${tool.name} takes no ${JSON.stringify(key)}...`);
}

return {
  argv: [...tool.words, ...flags, '--json',
    ...(positionals.length > 0 ? ['--', ...positionals] : [])],
  cwd: tool.docsOnly ? root : commandFolder(given[CWD_INPUT], root),
};
```

这不是可有可无的严格性：如果未知字段被静默忽略，模型会误以为某个选项生效，后续错误更难定位。

### 8.2 工具调用保持协议与日志分离

MCP Server 每次工具调用 spawn 当前 CLI，stdout 只承载协议，stderr 独立收集，非零退出映射为 `isError`；客户端断开时 abort 尚在运行的子进程。源码位置：`packages/cli/clients/cli/lib/mcp-server.mjs:51-95`、`155-175`、`277-284`。[mcp-server](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fresearch%2Fastryx-snapshot%2Fpackages%2Fcli%2Fclients%2Fcli%2Flib%2Fmcp-server.mjs&line=51&text=Run%20this%20CLI%20once%2C%20with%20%60argv%60%2C%20in%20%60cwd%60. "citation")

```js
const child = spawn(process.execPath, [CLI_BIN, ...argv], {
  cwd,
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
  signal,
});
// stdout / stderr 分开缓冲
// toolResult: isError = run.exitCode !== 0
```

`cwd` 通过 `assertWithin()` 限制在服务根目录内，docs-only 模式还使用明确白名单，而不是从 manifest 猜测哪些命令只读。这些属于输入与路径边界，**不等于完整多租户安全沙箱**。

### 8.3 三种入口怎么选

| 入口 | 最适合 | 优点 | 代价/边界 |
|---|---|---|---|
| 可导入 API | Node 进程内、批量组合、自定义宿主 | 无子进程和文本序列化；类型化返回值 | 宿主直接承担生命周期与隔离 |
| CLI `--json` | Coding Agent、脚本、人工调试 | 与终端工作流天然一致；易复现 | 每次进程启动与输出解析成本 |
| MCP | 只能使用 MCP 工具的 Agent | 自动暴露 schema；工具生态通用 | 当前实现每次调用启动 CLI；不是长会话服务 |

官方也建议：能运行命令的 Agent 优先直接使用 CLI，只有在不能运行命令或只能经 MCP 调用工具时才优先 MCP。[^3^]

---

## 九、核心交互模式：从一次调用变成可恢复闭环

### 9.1 初始化：把工具知识安装到项目，而不是依赖模型记忆

`astryx init --features agents` 不仅安装依赖，还生成项目级 Agent 指南。它处理不同工具读取 AGENTS.md、CLAUDE.md、GEMINI.md 等文件的差异，并通过受控标记区块更新自己的部分，保留周围用户内容。[^3^]

**可复用原则：** Agent 上下文也是版本化项目资产，应有 owner、更新机制和漂移检测，而不是一次复制后永久腐烂。

### 9.2 发现：先问能力系统，再问模型记忆

推荐顺序应是：

```text
manifest / build / search
        ↓
确认当前 base 的 available 与版本
        ↓
获取最贴近任务的 page / block / component
        ↓
按需读取组件细节
```

这比“请模型写出 Astryx 页面，然后看它记得多少”可靠得多。

### 9.3 执行：结构化请求与响应，下一步显式化

一次成功调用不只给数据，还给后续命令或起点建议；一次失败调用不只说“错了”，还给稳定代码和修复线索。Agent 因此可以把任务写成状态机，而不是无限重试同一段 prompt。

### 9.4 维护：升级不是只改 package.json

官方把 `upgrade` 设计成 codemod + Agent 文档刷新，把 `doctor` 设计成发现问题并给出修复。[^1^] 这意味着 Agent 原生接口的生命周期包括 **初始化、使用、诊断、升级**，而不只是首次生成代码。

---

## 十、质量保障：把 Agent 输出当作持续评测对象

Astryx 的 Vibe Tests 方法包含子代理隔离、独立 Judge、描述 UX 而非组件名的 prompt、结果解释和 nightly evaluation。[^4^] 这些选择分别解决不同偏差：

| 方法 | 防止什么 |
|---|---|
| 子代理隔离 | 测试执行者偷看评分标准或其他方案答案 |
| 独立 Judge | 生成者给自己的结果过高评价 |
| UX 导向 prompt | 提示词直接泄露组件名，虚高设计系统价值 |
| 对照基线 | 无法判断是否优于 shadcn/Tailwind 或 raw HTML |
| nightly / 趋势 | 一次演示很好，升级后却回归 |

官方文档也坦承，模型仍可能退回通用 React 模式或虚构 props，因此需要正确上下文。[^3^] 所以合理结论不是“Astryx 消除了幻觉”，而是：**它把幻觉从不可控生成问题，转化为可以通过版本对齐、结构化工具、约束与回归评测持续降低的工程风险。**

### 建议怎样复用这套评测

为自己的 Agent 平台建立任务集时，至少记录：

- 任务成功率：是否完成可运行页面，而非只生成文本；
- 约束遵循率：import、props、token、布局规则是否正确；
- 工具效率：调用次数、无效调用率、上下文 token；
- 恢复能力：注入错误后是否能依据 code 修复；
- 回归趋势：按 harness、模型、项目模板版本分组；
- 人工体验：可读性、可修改性、视觉质量与可访问性。

---

## 十一、边界、反例与不应误读的地方

1. **Astryx 是设计系统工具链，不是通用 Agent 后端。** 它没有替你解决多租户、长会话调度、凭据代理、审批审计等问题。
2. **MCP 每次 spawn CLI 适合离散工具调用。** 不应直接套用到持续流式 token、长任务心跳和会话恢复的架构。
3. **确定性 ranking 不等于理解任意需求。** 它可复现，但仍受索引、同义词、权重和模板覆盖范围限制。
4. **结构化输出降低解析失败，不保证业务正确。** `build.kit` 合法不代表模板选择最适合，仍需评测。
5. **dense 不是越短越好。** Agent 探索时可压缩；审批、审计、Diff 等高风险交互必须保留完整信息。
6. **路径检查和 schema 校验不是沙箱。** 真正执行不受信任代码仍需操作系统级隔离、网络与资源控制。
7. **官方材料主要证明设计意图与实现机制。** 不应把官方博客中的质量陈述直接当作独立第三方结论；更可信的是可重跑任务、公开反例和持续基准。

---

## 十二、可迁移到其他 Agent 产品的设计清单

### 契约层

- [ ] 一份命令/能力定义同时生成文档、SDK、CLI/MCP schema；
- [ ] 响应使用稳定判别字段，例如 `{ type, data }`；
- [ ] 错误使用稳定 `code`，消息面向人，suggestions 面向恢复；
- [ ] manifest 带版本、可用性、输入、输出、示例和退出语义；
- [ ] CI 检测实现、schema、文档漂移。

### 上下文层

- [ ] 常驻规则、任务材料、细节文档分层；
- [ ] 提供任务入口，而非只提供原子工具；
- [ ] 高质量、可复制、可组合的示例优先；
- [ ] 输出支持 brief/full，但高风险信息不可被“省 token”省略；
- [ ] Agent 文件随项目版本升级。

### 执行与安全层

- [ ] 严格拒绝未知输入；
- [ ] stdout 协议与 stderr 诊断分离；
- [ ] 支持取消、超时、资源清理；
- [ ] cwd、路径、网络和凭据有明确边界；
- [ ] 权限提示不替代沙箱。

### 反馈层

- [ ] 用真实用户目标而非泄露答案的 prompt；
- [ ] 独立 Judge 与对照组；
- [ ] 记录失败样例并加入 nightly 回归；
- [ ] 同时衡量结果质量、工具效率和恢复能力。

## 结论

Astryx 的“Agent 原生”并不是一种 UI 风格，而是一套接口生产关系：**命令定义成为事实源，文档和协议成为它的投影，模板成为可执行知识，错误成为可编程状态，评测成为发布门禁。**

如果只借鉴三件事，我建议依次是：

1. 建立带版本和返回类型的 Capability Manifest；
2. 把文档检索升级为“面向任务的组合包 + 明确下一步”；
3. 用真实任务持续评测，并保留失败反例。

这三点组合起来，才从“模型可以调用工具”迈向“系统能够帮助模型稳定完成工作”。

[^1^]: Astryx 官方博客，“The Astryx CLI”：CLI 是事实源、统一 JSON、稳定错误码、manifest、dense mode、upgrade 与 doctor。[官方文章](kimi-cite://web?url=https%3A%2F%2Fastryx.atmeta.com%2Fblog%2Fthe-astryx-cli&text=The%20CLI%20is%20the%20source%20of%20truth. "citation")
[^2^]: Astryx 官方博客，“The Astryx CLI build command”：page/block/component 三级示例、模板质量、确定性 ranking、无网络和无模型调用。[官方文章](kimi-cite://web?url=https%3A%2F%2Fastryx.atmeta.com%2Fblog%2Fastryx-cli-build-command&text=All%20of%20this%20is%20fast%20and%20deterministic%20so%20the%20same%20prompt%20returns%20the%20same%20result%20every%20time. "citation")
[^3^]: Astryx 官方文档，“Working with AI”：Agent 文件生成与升级、三步工作流、brief/dense、CLI 与 MCP 使用建议。[官方文档](kimi-cite://web?url=https%3A%2F%2Fastryx.atmeta.com%2Fdocs%2Fworking-with-ai&text=The%20generated%20context%20teaches%20your%20AI%20a%203-step%20workflow%20before%20writing%20any%20UI%20code "citation")
[^4^]: Astryx Wiki，“Vibe Tests”：子代理隔离、独立 Judge、UX 导向 prompt 与 nightly evaluation。[项目 Wiki](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fmeta%2Fastryx%2Fwiki%2FVibe-Tests&text=Sub-Agent%20Isolation%20%E2%80%94%20how%20to%20prevent%20contamination "citation")
