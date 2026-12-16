# 基于 A2A 协议的 AgentHub：Agent Card 预览、能力验证与分享平台设计

## 执行摘要

**可以做，而且已有明确的技术依据与真实参照；但“再做一个 Agent 列表站”不足以形成差异化。** A2A 已把 Agent Card 定义为 Agent 的自描述清单，官方也承认 Curated Registry 是合理的发现方式，但核心规范没有统一注册中心 API。这给你的产品留下了空间，同时也意味着发布、搜索、版本、权限、信任和同步都需要自行设计。[A2A Agent Discovery](kimi-cite://web?url=https%3A%2F%2Fa2a-protocol.org%2Flatest%2Ftopics%2Fagent-discovery%2F&text=The%20current%20A2A%20specification%20does%20not%20prescribe%20a%20standard%20API%20for%20curated%20registries. "citation")

推荐的定位不是商业 Agent 商店，也不是另一个调试器，而是：**面向 A2A 开发者的 Agent Card 技术档案与分享网络**。它应当同时像 GitHub README 一样易读、像 Swagger UI 一样能帮助理解和试用接口、像 npm/PyPI 一样拥有稳定命名与版本快照，又像 Hugging Face 一样便于公开分享。核心差异化建议落在五件事：**高保真 Card 可视化、不可变版本与 diff、分项可信证据、可嵌入分享、受控在线试调用**。

业界和开源界已经有多个相近实现。`a2aregistry.org` 已覆盖公开目录、Card 快照、健康检查和测试消息；`a2a-registry.org` 已覆盖公共目录、组织、DNS/GitHub 验证和机器发现；AWS Labs 有语义检索注册中心；官方 A2A Inspector 已覆盖深度调试；AGNTCY、NANDA 则分别代表跨协议联邦目录和去中心化可信身份路线。因此，**最佳策略是兼容和联邦现有目录，复用官方 SDK/Inspector，而不是假设生态空白并重造全部基础设施。**

---

## 1. A2A 为 AgentHub 提供了什么，又没有提供什么

### 1.1 Agent Card 是很好的“事实源”，但不是完整产品档案

Agent Card 能提供一组非常适合生成详情页的结构化数据：名称、描述、提供方、Agent 版本、文档和图标、支持接口、流式/推送等能力、认证方式、默认输入输出 MIME 类型，以及技能的 ID、名称、描述、标签、示例和技能级输入输出覆盖。v1 的 `supportedInterfaces` 是有序列表，每项同时描述 URL、协议 binding 和协议版本，不能再沿用旧版单一 `url + preferredTransport` 的展示模型。[A2A Specification](kimi-cite://web?url=https%3A%2F%2Fa2a-protocol.org%2Flatest%2Fspecification%2F&text=Ordered%20list%20of%20supported%20interfaces.%20The%20first%20entry%20is%20preferred. "citation")

但 Card 本质上仍是**提供方自声明**。它能回答“这个 Agent 声称自己能做什么、在哪里、怎样通信”，不能独立证明“域名确实属于发布者、能力确实可用、输出质量足够好、调用没有副作用”。另外，`skills` 是面向发现和理解的描述性能力，不等同于 MCP Tool 那样的精确函数调用 Schema。产品不应只凭技能名称和示例生成一个看似精确的参数表单，而应提供真实的 A2A Message 编辑器、Data Part JSON 编辑器和任务状态展示。

| Card 信息 | 推荐页面表达 | 不应误解为 |
|---|---|---|
| `name`、`description`、`provider` | 标题、简介、提供方、图标 | 已验证的品牌或公司身份 |
| `supportedInterfaces` | 有序接口卡片，显示 URL、binding、协议版本、首选接口 | 所有接口都实际可达 |
| `capabilities` | Streaming、Push Notifications、Extensions 等能力标签 | 声明的可选能力已通过测试 |
| `securitySchemes`、`securityRequirements` | 认证方式、 scopes、OAuth/OIDC 配置链接 | Hub 已替用户获得调用授权 |
| `defaultInputModes` / `defaultOutputModes` | 文本、JSON、图片、文件等 MIME 类型标签 | 精确的请求/响应 JSON Schema |
| `skills` | 可展开的技能卡、标签、示例、技能级模式覆盖 | 每个技能都是可独立 RPC 调用的函数 |
| `signatures` | 签名状态、算法、密钥来源、验证时间 | 签名有效即代表 Agent 安全或有能力 |
| `version` | Agent 自身版本及对应历史快照 | A2A 协议版本；两者必须分栏显示 |

### 1.2 Registry 是官方预留的层，但 API 和信任模型由你负责

官方发现机制列出了 well-known URI、Curated Registry 和直接配置三种策略。你的 AgentHub 正属于第二种：提供方发布 Card，Hub 抓取并索引，用户或其他 Agent 按技能、标签、能力和接口搜索。官方还建议遵循 HTTP 缓存、ETag 条件请求，以及按调用者身份选择性披露；敏感信息应放在认证后的 Extended Card，而不是公开快照里。[A2A Agent Discovery](kimi-cite://web?url=https%3A%2F%2Fa2a-protocol.org%2Flatest%2Ftopics%2Fagent-discovery%2F&text=The%20current%20A2A%20specification%20does%20not%20prescribe%20a%20standard%20API%20for%20curated%20registries. "citation")

因此，实现时应把四个概念彻底拆开：**原始 Agent Card**由提供方负责；**Publication**是 Hub 的分类、主页、仓库、许可证、价格和展示设置；**Verification/Evidence**是 Hub 或第三方观察到的校验证据；**Authorization**决定某调用者是否能看或能调用。公开收录不能自动产生调用权限，Hub 也不应通过改写原始 Card 来保存自己的发布元数据。

---

## 2. 业界、开源界和网站上的类似实现

### 2.1 代表性项目对照

下表把“直接竞品”“可复用开源组件”“企业注册中心”和“相邻范式”放在一起，避免把所有名字相似的项目都当成同一种产品。

| 项目 / 网站 | 类型与已核实能力 | 与你的关系 | 主要缺口或边界 |
|---|---|---|---|
| **A2A Inspector** | 官方校验和调试工具；可识别 v1/v0.3、列出接口、验证 Card、获取 Extended Card，并支持三种 binding、消息、任务和流量检查。[官方 Releases](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fa2aproject%2Fa2a-inspector%2Freleases&text=Agent%20cards%3A%20detects%20v1.0%20or%20v0.3%2C%20lists%20the%20interfaces%2C%20validates%20the%20card%20and%20fetches%20the%20extended%20card. "citation") | 校验器、协议测试与本地敏感调用的复用基础 | 不是公开目录、版本档案或分享网络 |
| **a2aregistry.org** | 托管式公共目录，支持自助注册、Card 快照、搜索、健康/conformance 检查、Python 客户端与 MCP 查询。[项目仓库](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fprassanna-ravishankar%2Fa2a-registry&text=The%20worker%20checks%20your%20agent%27s%20health%20every%2030%20minutes%20and%20updates%20conformance%20status. "citation") | **最接近的直接参照之一** | 可进一步差异化高保真预览、版本 diff、所有权证据、OG/嵌入分享和更完整测试体验 |
| **a2a-registry.org** | 另一套公共 Global Registry，具有组织命名空间、DNS/GitHub 验证、公开浏览和机器发现；注意与上一个站点域名不同。[项目文档仓库](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2FA2ARegistry%2FGlobalA2ARegistry&text=Create%20and%20manage%20Personal%20or%20Business%20organizations%20directly%20in%20the%20Developer%20Console. "citation") | **最接近的直接参照之一**，尤其适合参考验证和分享 SEO | 已覆盖“公共目录 + 验证”，新产品必须提供更深的开发者体验或联邦能力 |
| **AWS Labs A2A Agent Registry** | Apache-2.0 开源；Lambda、S3 Vectors、Bedrock、React UI、Python SDK，支持语义搜索和技能过滤。[AWS Labs 仓库](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fawslabs%2Fa2a-agent-registry-on-aws&text=Semantic%20search%20%E2%80%94%20Find%20agents%20using%20natural%20language%20queries%20%28not%20just%20keyword%20matching%29 "citation") | 目录后端和混合检索的参考实现 | 云绑定较强，仓库说明缺少细粒度授权；部分模型/API 仍带旧版痕迹，不宜直接当 v1 完整性基准 |
| **Agennect Open** | MIT 开源注册中心，带 A2A Card、MCP 目录、语义搜索、健康检查，也可代理 Agent 调用。[Agennect 仓库](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fagennect%2Fagennect-open&text=The%20registry%20acts%20as%20an%20A2A%20endpoint%20for%20every%20agent%20it%20knows%20about. "citation") | 轻量自托管和 Registry-as-Endpoint 的参考 | 搜索结果显示其 Card 示例仍基于旧规范；代理调用会扩大安全与授权责任 |
| **AGNTCY Directory / OASF** | 跨 A2A、MCP 等的扩展记录模型和联邦目录，强调内容寻址、签名、分类与互操作。[AGNTCY 文档](kimi-cite://web?url=https%3A%2F%2Fdocs.agntcy.org%2F&text=Extensible%20data%20model%20for%20describing%20agent%20attributes%2C%20skills%2C%20and%20capabilities%20across%20A2A%2C%20MCP%2C%20and%20more. "citation") | 未来跨协议和联邦导出适配器 | 对 A2A-only MVP 过重，不应一开始复制其完整架构 |
| **NANDA Index / AgentFacts** | 去中心化索引与可验证元数据路线，AgentFacts 强调密码学验证、隐私和跨域能力凭证。[NANDA 综述](kimi-cite://web?url=https%3A%2F%2Farxiv.org%2Fhtml%2F2508.03095v1&text=NANDA%20Index%20introduces%20AgentFacts%2C%20a%20cryptographically%20verifiable%20and%20privacy-preserving%20metadata%20model%20designed%20for%20dynamic%20discovery%2C%20credentialed%20capabilities%2C%20and%20cross-domain%20interoperability. "citation") | 稳定身份、可验证声明和联邦解析的长期参考 | 不是以 Card 预览和分享为重点的现成产品 |
| **AgentHub 论文与参考原型** | 同名研究项目，提出不可变清单快照、版本绑定证据、追加式生命周期日志，以及 publish/search/resolve/verify 等接口。[论文](kimi-cite://web?url=https%3A%2F%2Farxiv.org%2Fhtml%2F2510.03495v2&text=Agent%20entries%20are%20represented%20as%20versioned%20snapshots%20of%20a%20canonical%20manifest%20stored%20immutably%20by%20content%20hash%2C%20while%20the%20registry%20maintains%20mutable%20metadata%20%28indexes%2C%20lifecycle%20state%2C%20and%20evidence%20summaries%29%20that%20can%20evolve%20without%20changing%20the%20underlying%20artifact. "citation") | **数据模型和证据设计的高度相关参考** | 属研究原型；未核实到持续维护的官方 GitHub 工程，且实验规模不能外推 |
| **Google Cloud Agent Registry** | ADK 可列出、读取和连接注册的 A2A Agent、MCP Server 与 Endpoint，并可把记录解析成远程子 Agent；文档标为 Preview。[ADK 文档](kimi-cite://web?url=https%3A%2F%2Fadk.dev%2Fintegrations%2Fagent-registry%2F&text=The%20Agent%20Registry%20client%20library%20within%20Agent%20Development%20Kit%20%28ADK%29%20allows%20developers%20to%20discover%2C%20look%20up%2C%20and%20connect%20to%20AI%20Agents%20and%20MCP%20Servers%20cataloged%20within%20the%20Google%20Cloud%20Agent%20Registry. "citation") | “从目录一键接入编排器”的集成参照 | 云项目内治理和组合控制面，不是开放公共分享社区 |
| **AWS Agent Registry** | 企业注册与治理服务；ACM 的综述引述其于 2026-08-31 GA，接收 A2A Card 并按 Schema 验证。[ACM](kimi-cite://web?url=https%3A%2F%2Fcacm.acm.org%2Fblogcacm%2Fpatterns-endure-a2a-needs-an-agent-registry-before-it-needs-more-agents%2F&text=AWS%20made%20its%20Agent%20Registry%20generally%20available%20on%20August%2031%2C%202026%3B%20it%20accepts%20A2A%20agent%20cards%20as%20a%20record%20type%20and%20validates%20definitions%20against%20the%20MCP%20and%20A2A%20schemas. "citation") | 审批、治理、企业目录的参照 | 与公开技术档案和分享页面的目标不同 |
| **MCP Registry（相邻范式）** | 官方集中元数据仓库，提供反向 DNS 命名空间、GitHub/OIDC 与 DNS/HTTP 验证、REST API 和下游 sub-registry 生态。[MCP Registry](kimi-cite://web?url=https%3A%2F%2Fmodelcontextprotocol.io%2Fregistry%2Fabout&text=The%20MCP%20Registry%20uses%20namespace%20authentication%20to%20ensure%20that%20servers%20come%20from%20their%20claimed%20sources. "citation") | **命名空间、发布 CLI、增量同步和责任边界最值得借鉴** | MCP Tool/Server 元数据与 A2A Agent 能力模型不同，不能直接复用 Schema |

### 2.2 竞争格局的真正结论

直接公共目录已经存在，所以“能提交 URL、展示 JSON、按技能搜索”只能算入场功能。官方 Inspector 又已经能很好地完成底层协议调试，因此单纯做一个线上 JSON-RPC 控制台也很难构成壁垒。另一方面，现有项目的定位并不相同：企业云 Registry 强调治理和运行时组合，商业 Marketplace 强调采购、部署和计费，AGNTCY/NANDA 强调联邦与身份，研究型 AgentHub 强调可复现证据。你仍可选择“公开、云中立、以开发者和分享体验为中心”的清晰位置。

最值得切入的不是数据数量，而是**每一条记录的可理解性、可验证性和可传播性**。如果一个 Agent 作者愿意把详情页链接放进 GitHub README、技术博客和文档站，如果访问者能一眼看清接口兼容性、复制可用接入代码、查看版本变化和验证证据，那么这个 Hub 就不只是爬虫目录，而是 Agent 的公开技术主页。这也是与现有注册中心形成互补、而不是单纯竞争的方式。

---

## 3. 推荐的产品定位与核心用户流程

### 3.1 产品一句话与差异化优先级

推荐的一句话是：**“输入一个 Agent Card URL，即可获得可验证、可试用、可版本化、可分享的 A2A Agent 技术主页。”** 这一定义把输入成本降到最低，又把结果落到开发者真正需要的动作上。初版同时支持粘贴 Card JSON，方便尚未部署 well-known URI 的开发者预览；但“本地草稿预览”和“公开可复现的 URL 导入”必须标识为不同来源。

功能优先级应围绕分享闭环排序，而不是围绕企业治理堆功能。建议按下表划分产品层：

| 产品层 | 必做能力 | 形成的价值 |
|---|---|---|
| 导入 | URL 自动发现、粘贴 JSON、v1/v0.3 检测、错误定位 | 几分钟内得到可用页面 |
| 预览 | 身份、技能、接口、能力、认证、MIME、示例、原始 JSON | 把机器 Card 变成人类可理解档案 |
| 版本 | 内容哈希、永久快照、历史列表、字段/技能 diff | 可复现分享，避免“链接内容悄悄变化” |
| 信任 | Schema、签名、所有权、可达性、协议测试分项状态 | 用户知道每个 badge 到底证明什么 |
| 分享 | 稳定 slug、版本永久链接、OG 图、静态徽章、嵌入卡片 | 适合 README、博客、文档和社交传播 |
| 接入 | 复制 Card URL、原始 JSON、cURL、Python/JS 示例 | 从“看过”转为“真正接入” |
| 试用 | 异步 Message/Task/Artifact 测试、流式状态、协议日志 | 验证声明与实际行为 |
| 机器发现 | REST 搜索/解析/快照、增量同步，后续增加 MCP 查询 | 让其他 Agent 和下游目录使用 Hub |

### 3.2 三条关键用户流程

**发布者流程**应当是：粘贴域名或 Card URL → Hub 只尝试规范 well-known 路径和用户明确给出的 URL → 显示分版本校验结果 → 预览页面 → 通过 GitHub 或 DNS 声明所有权 → 选择公开资料与分类 → 发布。发布后获得两个链接：`/a/{namespace}/{slug}` 始终指向当前公开版本，`/a/{namespace}/{slug}/s/{digest}` 永远指向某个不可变快照。后续刷新若内容哈希不变，只更新抓取时间，不制造新版本。

**访问者流程**应当是：关键词或结构化条件搜索 → 查看技能、接口和验证证据 → 对比两个快照或两个 Agent → 复制接入片段 → 对明确允许的公开 Agent 发起一次受限测试 → 分享页面或嵌入徽章。遇到 `AUTH_REQUIRED`、私有 Extended Card 或需要长期凭据的情况，不应诱导用户把密钥交给公共 Hub，而应导出到本地 Inspector/客户端继续。

**机器客户端流程**应当是：调用搜索 API 得到候选和兼容性原因 → 根据稳定 ID 与版本约束解析 → 获取原始来源 URL、快照 digest 和接口信息 → 自己决定是否信任并直接连接 Agent。Hub 默认不是所有流量的代理，避免把发现服务变成高风险的集中执行网关。

---

## 4. 技术架构与实现方案

![AgentHub 总体架构](agenthub-architecture.png)

### 4.1 推荐组件与技术选型

建议采用一个常规 Web 控制面，加两个彼此隔离的出站执行组件：**Fetch Gateway**只负责安全地读取 Card、文档图标和公开验证材料；**Test Runner**只在用户主动触发时运行真实 A2A 测试。二者都不与主数据库、内部管理服务或云元数据共享网络路径。在线测试需要长连接、流式响应和资源配额，因此不宜把所有逻辑都塞进短生命周期 Serverless 函数。

| 层 | 推荐实现 | 说明 |
|---|---|---|
| Web 前端 | Next.js + React + TypeScript | SSR/SSG 利于公开详情页 SEO、OG 和分享；原始 JSON 使用安全高亮组件 |
| API 控制面 | Hono、Fastify 或 NestJS | 发布、所有权、搜索、快照、徽章和公开 API；保持云中立 |
| A2A 模型与客户端 | 官方 A2A JavaScript SDK；必要语言用官方对应 SDK | 不手写 Message/Task 状态机和三种 binding |
| 深度校验/调试 | 复用官方 A2A Inspector 的规则、Schema 或独立内部部署 | 公共 Hub 负责轻量检查，敏感和复杂调试引导到本地工具 |
| 主数据库 | PostgreSQL，JSONB + 全文检索；后期加入 pgvector | 同时承载业务记录、原始 JSON、结构化过滤和混合检索，MVP 无需独立向量库 |
| 不可变对象存储 | S3 兼容对象存储 | 保存原始响应、规范化 Card、测试日志、证据 Artifact 和 OG 图 |
| 异步任务 | BullMQ/Redis、SQS 或等价队列 | 刷新、健康检查、签名验证、截图和在线测试均异步化 |
| 安全抓取 | 独立容器/服务的 HTTP Fetch Gateway | DNS 固定、重定向复核、出口防火墙、大小/超时限制 |
| 在线执行 | 无内网路由的沙箱或独立 Runner + Egress Proxy | 默认无凭据，限制任务时长、流量、Artifact 和费用 |
| 身份 | GitHub OAuth/OIDC + DNS TXT；后续组织 SSO | 证明命名空间控制，不把它包装成安全审计 |

### 4.2 数据模型：原始事实、发布信息、证据和生命周期分离

核心设计是“**不可变 Snapshot + 可变 Agent/Publication + 追加式 Check/Lifecycle Event**”。原始 Card 的每次内容变化生成新快照，快照由完整规范化 Card 的 SHA-256 标识；签名验证则按规范另行计算“去掉 `signatures` 字段后的 JCS  payload”。两种 digest 不要混为一谈。页面上的分类、主页、仓库、价格、维护者说明等放在 Publication，不写回原始 Card。

| 实体 | 关键字段 | 设计目的 |
|---|---|---|
| `agents` | `id`、`namespace`、`slug`、`current_snapshot_id`、`owner_id`、`lifecycle_state` | 稳定身份和当前公开指针 |
| `agent_snapshots` | `id`、`agent_id`、`raw_json`、`canonical_json`、`sha256`、`agent_version`、`fetched_at`、`source_card_url`、`etag` | 不可变、可复现的 Card 版本 |
| `snapshot_interfaces` | `snapshot_id`、`position`、`url`、`protocol_binding`、`protocol_version` | 保留首选顺序并支持兼容过滤 |
| `snapshot_skills` | `snapshot_id`、`skill_id`、`name`、`description`、`tags[]`、`input_modes[]`、`output_modes[]`、`examples` | 技能检索、展示和版本 diff |
| `publications` | `agent_id`、`visibility`、`categories`、`homepage`、`repository`、`license`、`pricing_text` | Hub 自有发布元数据，不污染 Card |
| `ownership_claims` | `agent_id`、`type`、`proof_reference`、`status`、`verified_at`、`expires_at` | DNS/GitHub 等所有权证据 |
| `checks` / `evidence_records` | `snapshot_id`、`kind`、`status`、`method_version`、`started_at`、`finished_at`、`artifact_refs`、`error_code` | 绑定具体快照的可审计证据 |
| `test_runs` | `snapshot_id`、`request_summary`、`task_id`、`state`、`artifact_refs`、`quota_usage` | 在线测试与协议行为记录 |
| `lifecycle_events` | `agent_id`、`from_state`、`to_state`、`reason`、`actor`、`created_at` | 追加式发布、弃用、撤销和恢复历史 |

检索索引是派生数据，可以从快照重建，不应成为唯一事实源。`revoked`、`retired` 默认不出现在搜索和 `latest` 解析结果中，但历史快照仍可凭永久链接查看，并显示醒目的撤销原因。对“同名不同来源”的 Agent，唯一性优先绑定规范化 Card URL、命名空间和快照 digest，而不是仅靠容易重复的显示名称或接口 URL。

### 4.3 公开 API 与内部任务 API

A2A 没有统一 Registry API，所以你的 API 应保持小而稳定，并显式版本化。初版建议围绕 search、resolve、snapshot 和 publish，而不是立即实现复杂联邦协议。响应里同时给出原始来源、Hub 快照和证据摘要，调用方可以决定是否绕过 Hub 直接访问原始 Card。

```text
POST   /v1/imports                         # cardUrl 或 cardJson，创建预览/校验任务
POST   /v1/agents                          # 发布一个已验证导入
GET    /v1/agents                          # q、skill、tag、binding、protocolVersion、
                                           # inputMode、outputMode、verified、cursor
GET    /v1/agents/{agentId}                # 当前公开记录与证据摘要
GET    /v1/agents/{agentId}/versions       # 快照历史
GET    /v1/agents/{agentId}/s/{digest}     # 不可变快照
GET    /v1/agents/{agentId}/s/{digest}/card.json
POST   /v1/agents/{agentId}/refresh        # 需所有权或管理员权限
POST   /v1/agents/{agentId}/claims         # GitHub/DNS 所有权声明
POST   /v1/agents/{agentId}/test-runs      # 用户主动触发，默认仅公开无凭据 Agent
GET    /v1/test-runs/{runId}               # 状态、消息、Task、Artifact、错误
GET    /v1/changes?since={cursor}          # 下游目录增量同步
```

`card.json` 应清楚标识它是 Hub 快照而非提供方实时 well-known endpoint，可附 `X-AgentHub-Source-URL`、`X-AgentHub-Fetched-At` 和内容 digest。Hub 自己也可以发布一个 Agent Card，提供“搜索其他 Agent”的 A2A 服务，但这是后续机器入口，不是 MVP 的前置条件。类似地，提供 `search_agents`、`get_agent`、`resolve_agent` 三个只读 MCP Tool 可以方便助手接入，但不能用 MCP Tool 的函数语义误改 A2A 原始数据模型。

### 4.4 详情页和分享页的具体布局

详情页首屏应回答“是谁、做什么、怎样连接、现在是否可用”，而不是先堆一整段 JSON。建议左栏放图标、名称、提供方、Agent 版本、当前快照、所有权与分项检查；中间放描述、技能、示例和输入输出；右栏放首选接口、其他 binding、认证说明和“复制接入”。第二屏再放版本 diff、健康历史、测试控制台、原始 JSON 和扩展字段。所有作者文本只按纯文本/Markdown 白名单渲染，禁止任意 HTML、脚本和自动加载远程 embed。

分享材料建议一次生成三种：**静态 OG 图**用于社交链接，**SVG/PNG 徽章**用于 README，**受控 iframe 卡片**用于文档站。徽章显示名称、协议版本和某一单项状态即可，不要把多项证据压缩成一个“100% Trusted”。版本永久链接在 OG 图和徽章中也带 digest；当前页可以变化，但历史分享不会漂移。静态图片加链接通常比第三方 JavaScript embed 更安全，应作为默认。

---

## 5. 验证、信任与在线试用的安全边界

### 5.1 把“验证”拆成可解释的独立证据

建议建立分层检查流水线，每层都有独立状态、时间、检查器版本和证据。A2A v1 的 Card 签名在 JCS 规范化后采用 JWS，验证时应处理密钥来源、算法允许列表、过期/撤销和信任策略；数学上的签名有效不自动证明签名者有权代表所声称的公司，也不证明 Agent 行为安全。[A2A Specification](kimi-cite://web?url=https%3A%2F%2Fa2a-protocol.org%2Flatest%2Fspecification%2F&text=Agent%20Card%20Canonicalization%3A%20When%20creating%20cryptographic%20signatures%20of%20Agent%20Cards%2C%20it%20is%20required%20to%20produce%20a%20canonical%20JSON%20representation. "citation")

| 检查层 | 通过时的准确含义 | 不能推出的结论 |
|---|---|---|
| Fetch / Transport | 指定 URL 可读取，HTTPS、类型和大小符合策略 | Agent endpoint 可调用 |
| Schema | 符合所检测协议版本的必需字段与类型 | 所有语义都正确 |
| Semantic | 技能 ID、接口顺序、认证引用、MIME 等通过额外规则 | 提供方身份真实 |
| Signature | 某个公钥能验证 Card 的 JWS，且本地密钥策略通过 | 该公司已授权、Agent 无恶意 |
| Ownership | 发布者控制了对应 GitHub 命名空间或 DNS 域名 | 代码和能力经过安全审计 |
| Reachability | 某时刻 Card/接口有网络响应 | 协议响应正确、长期可用 |
| Conformance | 选定消息、流式、Task 等测试符合协议预期 | 任务质量高、无副作用 |
| Behavioral Evidence | 某个可复现测试集产生了指定结果 | 所有真实输入都能达到同样效果 |

AAIF 的迁移与安全指南特别提醒，Card 会进入模型上下文，描述和示例可能携带提示注入，因此它既是网络输入，也是不可信模型输入。[AAIF Builder's Guide](kimi-cite://web?url=https%3A%2F%2Faaif.io%2Fblog%2Fa2a-v1-0-a-builder-s-guide-part-2-migration-security-and-production&text=The%20card%20is%20fetched%20over%20the%20network%2C%20it%20goes%20into%20a%20model%27s%20context%2C%20and%20it%20is%20the%20only%20thing%20telling%20your%20client%20where%20to%20send%20work. "citation") Hub 不应把第三方 Card 全文自动拼进具有发布、支付、凭据或工具权限的系统提示；如果未来使用 LLM 生成摘要或检索解释，也应使用低权限隔离流程，并保留原文与生成内容的标识。

### 5.2 在线试调用应默认收敛，而不是默认开放代理

初版在线测试只允许用户主动选择的公开、无长期凭据接口，且优先使用只读、低风险示例。遇到认证要求时，页面应解释认证方式并提供本地接入指引，而不是替用户长期保存 API Key。确实需要支持 OAuth 时，应使用逐次授权、最小 scope、短寿命令牌和独立 Token Vault，并确保令牌不会进入日志、页面、证据 Artifact 或第三方模型上下文。

Runner 需要独立出站代理、任务总时限、流式事件数/字节上限、并发限制、单用户费用配额、Artifact 大小和类型限制。返回的 HTML、SVG、Markdown、文件和图片都按不可信内容处理：HTML 不直接内联，SVG 默认不原样执行，文件经类型检查/病毒扫描后以附件下载，日志脱敏。对 `INPUT_REQUIRED`、`AUTH_REQUIRED` 和长任务，测试状态机必须可以暂停、恢复和取消，而不是把一次 HTTP 请求无限挂起。

### 5.3 URL 导入与抓取必须有 SSRF 防线

公共 Hub 最大的基础设施风险之一，就是攻击者提交一个看似普通的 URL，诱导服务器访问 localhost、私网、云元数据或内部管理端口。OWASP 建议组合使用目标 allowlist、应用层校验和网络出口控制；在必须支持任意公网 URL 的场景，要在连接时校验解析 IP、固定连接地址，并逐跳复核重定向，而不是只在字符串层面检查一次域名。[OWASP SSRF Prevention](kimi-cite://web?url=https%3A%2F%2Fcheatsheetseries.owasp.org%2Fcheatsheets%2FServer_Side_Request_Forgery_Prevention_Cheat_Sheet.html "citation")

最低实现清单包括：只允许 HTTP/HTTPS，生产优先 HTTPS；拒绝 URL 内凭据和异常端口；阻止 loopback、private、link-local、multicast、unspecified、IPv4-mapped IPv6 和云元数据地址；DNS 解析后固定 IP 并保留原始 Host/SNI；关闭自动重定向或人工逐跳验证；限制连接/读取超时、响应大小、JSON 深度、压缩比和 Content-Type；Fetch Gateway 所在网络默认无法访问内网与元数据；不把原始错误响应和内部网络细节返回给提交者。图标、文档、JWKS、OAuth discovery 等“Card 内二级 URL”也必须走同一个安全抓取器，不能成为绕过入口。

---

## 6. 搜索、比较与传播设计

### 6.1 先做结构化检索，再做可解释的混合搜索

初版搜索的关键词应覆盖名称、描述、提供方、技能名/描述和标签，结构化过滤覆盖协议版本、binding、输入输出 MIME、streaming/push、认证类型、所有权状态、健康和生命周期。等记录量和查询需求出现后，再对名称、描述和技能文本生成向量，使用 BM25 + embedding 的混合召回与 RRF 融合。不要把示例和扩展字段无限制加入向量化文本，以免噪声、恶意自我宣传和检索投毒放大排名。

排序结果应给出“为什么匹配”：命中了哪个技能、哪个标签、哪个接口或哪段描述，并优先当前 active 快照。研究型 AgentHub 的小规模实验显示，混合检索在其数据集上取得较好的首名准确率，而加入在线访谈显著增加延迟；这支持把行为验证设计成异步证据，而不是让每次普通搜索都等待真实 Agent 互相问答。[AgentHub 论文](kimi-cite://web?url=https%3A%2F%2Farxiv.org%2Fhtml%2F2510.03495v2&text=Hybrid%20retrieval%20achieves%20the%20best%20balance%20among%20retrieval-only%20methods%20%28Precision%401%2083.33%25%2C%20Recall%403%2095.83%25%2C%20latency%200.57s%29%2C%20while%20the%20full%20pipeline%20maintains%20high%20Recall%403%20%2898.61%25%20%C2%B1%201.97%25%29%20at%20substantially%20higher%20latency%20%28101.30s%20%C2%B1%207.25s%29 "citation") 该实验只有 8 个 Agent 和 24 条查询，适合作为设计启发，不应作为普遍性能承诺。

![AgentHub 论文中的小规模检索实验结果](agenthub-retrieval-evidence.png)

### 6.2 比较功能比“更多列表”更能形成使用价值

建议提供两类比较。版本比较面向同一 Agent：接口是否新增或删除、协议版本是否变化、技能是否改名、tags/MIME/认证是否变化、签名与所有权是否变化，并标记“可能破坏兼容性”的删除和认证收紧。Agent 间比较面向用户选择：并列展示技能、接口、模式、认证、所有权、健康和证据覆盖，但不要仅根据自声明文本给出“谁更强”的绝对评分。

长期可加入证据覆盖排序，例如优先展示近期仍可达、所有权可验证、协议测试与具体版本绑定的记录。评分模型必须能解释，且将“缺少证据”与“测试失败”区分。下载量、收藏数和星级可以作为补充，不能压过兼容性、撤销状态和新鲜度，否则会重复包注册中心中流行度反馈回路的问题。

---

## 7. 分阶段实施路线

### 7.1 MVP、增强版与长期版本

建议先用较小闭环验证“作者是否愿意分享、访问者是否能理解和接入”，再决定是否做复杂执行和联邦。不要一开始同时实现公开爬虫、全量代理、企业 RBAC、跨协议统一 Schema、信誉市场和支付系统。

| 阶段 | 范围 | 验收结果 |
|---|---|---|
| **P0：可分享 MVP** | URL/JSON 导入；v1/v0.3 校验；安全 Fetch Gateway；详情页；原始 JSON；不可变快照；关键词/结构化搜索；稳定 slug、OG 图、README 徽章；基础 REST API | 一个作者能提交 Agent 并把可靠的技术主页链接放进 README；访问者能复制接入信息 |
| **P1：可信与可试用** | GitHub/DNS 所有权；JWS 验证；ETag 定时刷新；版本 diff；健康历史；受限 Message/Task/Artifact 测试；客户端代码生成；增量同步 | 用户能区分不同证据，并验证某个具体快照的声明与行为 |
| **P2：网络与企业能力** | 混合语义检索；MCP 只读入口；下游 sub-registry；导入/导出其他目录；组织/RBAC；私有实例；可复现行为测试集 | Hub 成为可互操作的上游/下游目录，而非孤立数据库 |
| **暂缓** | 全量调用代理、长期密钥托管、支付、自动安装/运行第三方 Agent、复杂信誉分、DHT | 等真实需求、责任边界和安全预算明确后再评估 |

### 7.2 开源与托管服务如何分工

为了形成生态而不是再造孤岛，建议开源 Card 适配器、分版本校验器、React 预览组件、徽章/OG 模板和公开 API 类型；托管服务负责安全抓取、定时刷新、可用性历史、测试执行和公共目录。公开 API 要允许下游增量同步，尽可能导入现有 `a2aregistry.org`、`a2a-registry.org` 等目录，并保留其原始来源与命名空间，避免通过冷启动爬虫制造大量低质量重复数据。

产品指标也应围绕闭环：导入成功率、导入到发布转化、详情页到复制接入的转化、分享链接回访、快照新鲜度、验证失败类型分布、测试成功/失败与取消原因。不要把“收录总量”作为首要 North Star，因为失效、重复和未验证记录会迅速降低目录价值。名称方面，`AgentHub` 已被论文和多个工程/商业项目使用，正式命名前应做商标、域名、GitHub 和包命名空间排查；本报告中的 AgentHub 仅作为工作名称。

---

## 8. 最终建议

**建议做，但把边界控制在“A2A 原生的技术档案、验证证据和分享基础设施”，而不是泛化成 Agent 商店或集中调用网关。** 最小可行产品只需要把“安全导入 → 高保真预览 → 不可变快照 → 好看的可分享页面 → 复制接入”这条链路做到明显优于现有目录，就已经具有独立价值。官方 SDK/Inspector 解决协议正确性，PostgreSQL/对象存储/队列解决大部分工程问题，真正需要投入产品设计的，是分版本兼容、证据表达、版本 diff、开发者分享和安全的在线体验。

从长期看，最有潜力的壁垒也不是私有 Card 数据库，而是**跨目录都可使用的稳定身份、可复现快照、版本绑定证据和广泛嵌入的分享组件**。保持原始 Card 无损、公开 API 可同步、所有权与能力证据分开、执行平面默认收敛，你的 AgentHub 就能既利用 A2A 的开放性，又避免成为一个不可信内容和高风险调用的集中放大器。
