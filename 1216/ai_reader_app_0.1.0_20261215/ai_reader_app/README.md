# AI Reader

带 AI 的本地优先阅读与理解工作台：把 PDF、Markdown、HTML、Excel 拖进来，边读边划选、提问、做笔记，并用“理解快照”让自己的复述接受原文证据的对照。

设计上只借鉴 A2UI / AG-UI 的边界，不引入其运行时：

- **受控阅读组件**：模型只产生结构化数据（对比表、笔记草稿、理解反馈），由前端固定组件渲染，不生成 HTML / JS，也不能直接写笔记或调用工具。
- **可见的运行过程**：一次 AI 运行被建模为 `Run → 事件流 → Artifact → 确认`。上下文清单、阶段、取消、重试和断线重连都持久化在 SQLite 中，不展示模型私密思维链。
- **依据可回到原文**：回答中的 `[E1]` 等编号由服务端回查真实证据后建立，点击可跳回原文位置；知识库片段单独标注，不伪装成本地高亮。

## 已实现的功能

- 资料库：拖拽/多选上传、后台任务进度、解析失败信息、mock/真实适配器状态提示。
- 阅读器
  - PDF：自托管 PDF.js worker / CMaps / 标准字体 / WASM，按页懒加载，文字层选取，归一化坐标高亮与引用脉冲。
  - Markdown / HTML：块级重排渲染、内联样式、表格、标题目录、选择偏移高亮；HTML 只保留白名单内的结构，脚本、样式、外部图片和危险链接不会进入内容模型。
  - Excel（`.xlsx` / `.xlsm`）：SheetJS 读取，单元格/区域拖拽选择，公式与缓存值分开显示；公式没有缓存结果时提示“未计算”。
- 阅读辅助
  - 划选后：**解释…、提问、笔记、快照**。解释 / 对比 / 生成笔记草稿都不会直接发送：先把选区放进上下文，在右侧显示可编辑提示词与“确认发送”按钮，确认后才调用模型。
  - 发送前确认：解释会按选区形态生成可编辑提示词（短词 / 短语会针对“在当前上下文中的含义”发问）；批量托盘中的“对比…”和“生成笔记…”同样进入待确认状态，可修改提示词或移出选区后再确认。
  - 上下文范围可选：自动（短选区带入所在小节，并把所在完整句 / 列表项放回原位置）/ 所在小节 / 前后范围 / 仅选区；短词不再只带相邻两段而丢掉所在列表。
  - 批量引用托盘：加入多个选区后一起**提问 / 对比 / 生成笔记草稿**（对比和笔记草稿均需确认）。
  - 讨论线程：上下文范围可延续或替换，可附加知识库，可停止生成，失败后保留错误信息和部分输出。
  - 对比卡片、笔记草稿：确认后保存为笔记；忽略则不再显示。
  - AI 回答可直接“存为笔记”，有原文锚点的讨论还可“存为批注”（`ai_explanation`，点击高亮可在右侧继续查看或补充说明）。
- 笔记与理解记忆
  - 独立笔记区（Markdown 编写/预览、可关联当前文档）。
  - 理解快照：用户原话单独保存；AI 反馈区分“已覆盖 / 部分覆盖 / 与原文冲突 / 原文有但未提 / 等价表述 / 推论或已有知识”，逐条带原文短句与出处，只给“原文要点覆盖”比例，不给理解能力评分。
- 检索：文档内 FTS5 全文检索（中文在应用侧切二元词，英文按词），可选同时查知识库。
- 其他：书签、阅读位置恢复、批注编辑/删除、原文只读；Markdown / HTML 可创建并编辑副本（保留版本，正文只改副本）；文档可手动发布到知识库。
- 可观测性：服务端 JSON 日志 + 轮转文件；浏览器未捕获错误/React 崩溃自动回传；默认值全部可在离线状态用 Mock 跑通。

## 技术栈

- 前端：Vite + React 19 + TypeScript，PDF.js、DOMPurify、markdown-it、SheetJS（vendored tarball）、lucide-react、自托管 Noto Sans/Serif SC 字体。无 CDN，无运行时外部请求。
- 后端：Python 3.12+、FastAPI、uvicorn、httpx、Pydantic、python-multipart、SQLite（WAL + FTS5）、PyMuPDF / pypdf、openpyxl、markdown-it-py、BeautifulSoup。
- 运行形态：单个 uvicorn 进程；FastAPI 同源提供构建后的前端；进程内入库工作线程 + 每次 AI 运行一个后台线程；无 Redis / Celery / Docker。

## 目录

内网适配与部署请先读：[docs/INTRANET_ADAPTER_GUIDE.md](docs/INTRANET_ADAPTER_GUIDE.md)。

```text
backend/app/
  api/routes.py          REST + SSE 接口
  services/ingest.py     上传、任务队列、解析落库、可编辑副本/版本
  services/parsers.py    PDF / Markdown / HTML / XLSX -> 统一块模型
  services/context.py    选区 -> 证据、知识库检索、上下文预算
  services/runs.py       运行引擎、事件、引用、Artifact、笔记确认
  services/checkpoints.py 理解快照与证据化反馈
  search.py              中文/英文 FTS5 索引与查询
  adapters/llm.py        Mock / OpenAI 兼容（/chat/completions）
  adapters/kb.py         Mock / WeKnora 风格 HTTP
  adapters/ocr.py        OCR 接口占位（Mock）
  logging_config.py      控制台 + JSON 文件日志
  cli.py                 python -m backend.app.cli probe
frontend/src/
  pages/Library.tsx      资料库
  pages/Reader.tsx       阅读工作区状态与编排
  reader/                PDF / 重排 / 表格阅读器
  companion/             讨论、批注、笔记、快照、检索、Artifact
  lib/clientLog.ts       浏览器错误回传
  lib/readerDrafts.ts    发送前确认草稿（可编辑提示词）
docs/                    内网部署与服务适配指南
scripts/                 start.sh / dev.sh / check.sh / logs.py
examples/                四份可直接拖入的示例文件
backend/tests/           后端接口与流程测试
```

## 快速开始（开发）

要求：Python 3.12+、Node 24（仅构建时需要）。

```bash
python3.12 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cd frontend && npm ci && cd ..
./scripts/dev.sh          # 后端 8000（默认 127.0.0.1），Vite 5173（监听 0.0.0.0，WSL 下方便 Windows 浏览器访问）
```

打开 <http://localhost:5173>（在 WSL2 + Windows 浏览器下；如果 localhost 不通，用 `hostname -I` 得到的 WSL IP 访问 5173 端口），把 `examples/` 里的文件拖进去即可。WSL 试跑时可在 `.env` 设置 `AI_READER_HOST=0.0.0.0` 方便 Windows 浏览器直接访问后端；迁移到内网或多人环境前请改回 `AI_READER_HOST=127.0.0.1` 并替换模型配置。默认所有适配器都是 Mock：不配置任何东西也能验证阅读、批注、讨论、引用、对比、笔记、快照、检索、知识库 mock 流程。

典型阅读流程：划选原文 → 点“解释…” → 在右侧确认面板检查提示词和上下文范围（可改成自己的问法）→ 点“确认解释” → 阅读带证据的回答；回答下方可“存为笔记”或“存为批注”。只想知道某个词或短语的意思时，保持“上下文：自动”即可，系统会把所在完整句、列表和所在小节一起带入。

## 生产运行

```bash
# 1) 构建前端（产物在 frontend/dist，由 FastAPI 同源提供）
cd frontend && npm ci && npm run build && cd ..
# 2) 启动（只运行一个 uvicorn 进程，不要加 --workers）
./scripts/start.sh
```

`scripts/start.sh` 实际执行 `.venv/bin/python -m backend.app`，监听地址、端口、数据目录均来自配置。若把 `frontend/dist` 或依赖迁移到别的机器，重新在该机器上构建/安装即可。

### 依赖锁定说明

- `requirements.txt`：直接依赖的固定版本，适合内网 pip 镜像安装。
- `requirements.lock.txt`：完整传递依赖锁定（开发机为 Python 3.13 解析；依赖均支持 3.12，迁移时请用 Python 3.12 实际安装一次确认）。
- 前端 `package-lock.json` 已提交；`frontend/vendor/xlsx-0.20.3.tgz` 是 SheetJS 的本地 tarball，`npm ci` 不再访问 SheetJS CDN。Node 仅构建时需要。

## 配置

所有配置都有默认值；不创建任何配置文件时使用 Mock。加载顺序：`config/reader.json`（路径可由 `AI_READER_CONFIG` 修改）→ 环境变量覆盖 → `.env`（可选，真实环境变量优先）。

```bash
cp .env.example .env
cp config/reader.example.json config/reader.json
```

不要把密钥写进 `config/reader.json` 或提交到仓库；密钥只从环境变量读取。`config/reader.json` 和 `.env` 已在 `.gitignore` 中。

### 模型（OpenAI 兼容）

```bash
AI_READER_LLM_MODE=openai
AI_READER_LLM_BASE_URL=http://intranet-llm.example/v1      # 或 .../v1/chat/completions
AI_READER_LLM_MODEL=your-model
AI_READER_LLM_API_KEY=***                                   # 仅环境变量
# 可选：模型厂商的附加字段会合并进请求体
AI_READER_LLM_EXTRA_JSON={"thinking":{"type":"enabled"},"reasoning_effort":"low"}
AI_READER_LLM_JSON_MODE=false
```

- 请求 `POST {base_url}/chat/completions`，与 `chat_api.md` 中的 OpenAI 风格接口一致；支持流式 `data:` 解析，忽略 `reasoning_content` 等推理字段，不把它当回答展示。
- 结构化任务（对比、笔记草稿、理解反馈）先用提示词要求纯 JSON，提取、校验；失败自动重试一次；仍失败则该次运行失败并保留错误日志。若端点支持 `response_format: {"type":"json_object"}`，可设 `AI_READER_LLM_JSON_MODE=true`。
- 不支持工具调用；上下文由服务端决定，模型没有文件、命令、网络能力，也不能直接写入任何对象。
- 探活：`python -m backend.app.cli probe --live`（会发送一次极小的真实请求；不加 `--live` 只检查配置并列出知识库）。

### 知识库（WeKnora 风格）

```bash
AI_READER_KB_MODE=weknora
AI_READER_KB_BASE_URL=http://intranet-weknora.example
AI_READER_KB_API_KEY=***          # 仅环境变量
AI_READER_KB_TENANT_ID=           # 可选，作为 X-Tenant-ID 发送
```

适配器位于 `backend/app/adapters/kb.py`，目前按公开 WeKnora 主干接口假设：

| 能力 | 请求 |
| --- | --- |
| 列出知识库 | `GET /api/v1/knowledge-bases` |
| 混合检索 | `POST /api/v1/knowledge-bases/{kb_id}/hybrid-search`，body 至少含 `query_text`、`match_count`；失败时回退到 `POST /api/v1/knowledge-search` |
| 上传文档 | `POST /api/v1/knowledge-bases/{kb_id}/knowledge/file`，multipart 字段 `file` |
| 归一化引用 | 读取结果中的 `source_locators`（`page`、`bbox`、`quote`、`sheet`、`row_start/row_end` 等） |

注意事项：

- 阅读器只把知识库当作**检索来源 + 显式发布目标**，不调用它的问答接口生成回答；回答、引用和笔记仍在本应用内产生。
- 知识库片段始终标为“知识库/外部证据”，即使带坐标也不会自动在本地文档中高亮——除非以后建立本地文档版本与知识库 `source_hash` 的关联。
- 内网分支的路径、鉴权、multipart 附加字段、`parse_status` 字段可能不同；修改只需集中在 `WeKnoraKnowledge` 类，业务代码不动。上传目前不轮询解析状态，需到知识库侧确认。
- Mock 模式的 `kb` 接口可以完整验证“附加知识库上下文 → 证号 → 保存笔记/快照 → 发布”的流程。

### OCR / 文档解析

`backend/app/adapters/ocr.py` 定义了 OCR 边界，入库流程会对没有文本层的页面调用它，但**目前只有返回空结果的 Mock，尚未实现 MinerU / PaddleOCR 的 HTTP 适配器**。当前行为：

- 带文本层的 PDF 由本地 PyMuPDF 解析，能给出页码与归一化 bbox；
- 扫描页会被标记为 `needs_ocr` 并在界面提示“含 N 页需 OCR”；
- 没有文字层的扫描页不能划选；若 PDF.js 文字层能选出文字（部分扫描件带隐藏 OCR 层），选区仍可进入对话，此时按“选区文字快照”作为证据（不会伪造对应的服务端 bbox）。

接入 OCR 时实现 `OCRAdapter.recognize(file_path, pages)`，返回 `OCRResult`（每块包含 `page`、`text`、归一化 `bbox`、可选 `confidence`）；`parse_pdf` 已负责合并 OCR 块、按页排序，并在 OCR 失败时保留原文本页和 `metadata.ocr_error`。在这之前请把 OCR 能力视为未完成，而不是“已自动兼容”。

## 日志与排障

服务端日志同时输出到控制台和 `data/logs/reader.log`（JSON Lines，3 MB × 5 轮转）。

```bash
# 人读最近日志
python scripts/logs.py --lines 80
# 只看警告和错误
python scripts/logs.py --errors --lines 80
# 如果页面报错，按 run_id / doc_id 过滤
python scripts/logs.py --grep run_xxx --lines 80
# 原始 JSON
python scripts/logs.py --raw --lines 20
```

记录的典型事件：

- `upload_accepted`、`job_started`、`job_succeeded` / `job_failed`（含文档、格式、任务、错误；不记录正文）。
- `run_queued`、`run_completed` / `run_failed` / `run_cancelled`（含模型名、模式、证据数、引用数；失败带堆栈）。
- `checkpoint_assessed`（状态、证据数、错误）。
- 每个 `/api/*` 请求的 `http_request`（方法、路径、状态码、耗时；不记录请求体和密钥）。
- 浏览器端 `window.error`、未处理 Promise 拒绝、React ErrorBoundary 崩溃、`fetch` 连接失败，会由前端自动 `POST /api/client-logs` 写入同一条日志流（包含路径、堆栈、视口、上下文，不包含文档正文或密钥）。

真实使用中遇到问题时，把**大致时间 + 操作步骤 + 截图/文字现象**，以及 `data/logs/reader.log` 最近一段（或 `scripts/logs.py --errors` 输出）发回来即可定位。日志文件不会自动上传到任何地方。

数据目录（默认 `./data`，或 `AI_READER_DATA_DIR`）结构：

```text
data/
  reader.db          SQLite（WAL 模式）
  blobs/<sha256>     原始文件与派生副本内容，按内容哈希去重
  logs/reader.log    轮转日志
```

备份时停止写入后复制整个 `data/` 即可；恢复时整体放回。SQLite 使用 WAL，请不要只拷 `reader.db` 一个文件。

## 测试与检查

```bash
.venv/bin/python -m pytest backend/tests -q     # 24 个接口/流程/适配器测试，全部使用隔离数据目录与 Mock
cd frontend && npm test && npm run typecheck && npm run build
./scripts/check.sh                              # 两者一起
```

当前后端测试覆盖：Markdown/PDF/XLSX/HTML 入库、中文 FTS5、批注/书签/位置/笔记、讨论流与 SSE 重放、引用与 Artifact、取消、失败信息与部分输出、理解快照、Mock 知识库上下文与发布、原文只读/副本编辑、中文文件名响应头、浏览器日志上报、OCR 适配器接线与失败降级、结构化输出重试、短选区上下文扩展与线程范围延续、旧选区锚点全文回退、同一线程重复提交拒绝、AI 回答存为笔记/批注；另用本地临时 HTTP 服务验证了 OpenAI 兼容流式/JSON 模式和 WeKnora 风格检索/回退/上传的适配逻辑。测试不依赖外网，也不需要内网服务。

浏览器端尚未用真实浏览器自动化测试（构建环境不能下载 Chrome）；前端有 6 个工具函数/确认草稿单测，并已做严格 TypeScript、生产构建、CSP、DOMPurify 清洗、ErrorBoundary、错误回传等静态保障。首次真实使用时请重点反馈：选区坐标与高亮、PDF 文字层渲染、Excel 拖拽选择、SSE 实时显示与停止、滚动恢复。

## 适配真实内网时的检查清单

1. `python -m backend.app.cli probe` 检查配置；`--live` 发一次极小模型请求。
2. 模型：先试“解释”是否流式输出；再试“对比”卡片（结构化 JSON）和“快照”反馈；若结构化失败，查看日志中的“结构化输出连续两次校验失败”，按模型能力调整 `AI_READER_LLM_JSON_MODE` 或提示词。
3. 知识库：先在右侧“检索”里勾选知识库查询，确认返回片段和标题；再在“讨论”中附加知识库；最后试“发布到知识库”。如果接口路径/字段不同，只改 `adapters/kb.py`。
4. 解析：重点验证带旋转的 PDF、中文 PDF、扫描 PDF、`.xlsx` 公式；日志与错误会显示解析阶段。
5. 认证：本应用按单用户设计，没有登录。默认只监听 `127.0.0.1`；放到内网服务器时请放在受信网络或用带认证的反向代理保护，不要直接暴露到公网。

## 当前已知边界

- **单用户**：没有账号与多租户隔离；数据模型未加 owner 字段（此前计划里提过预留，实际首版未做，后续加账号时需要迁移）。
- **原文只读**：批注/高亮是独立层；Markdown/HTML 可以创建副本并继续修订（版本保留）。PDF/XLSX 不能编辑正文。
- **副本重新解析后**：块 ID 会变化，旧批注不会自动重新定位，旧讨论的选区锚点也指向旧版本；保存副本新版本后界面会重置当前讨论，旧历史仍可查看但不能可靠延续。批注重定位属于明确的后续工作。
- **PDF 选区**仅支持单页；跨页划选只记录起始页。PDF 的精确高亮依赖服务端 bbox 与浏览器文字层基本一致；不一致时保留“选区文字快照”作为证据，不强行制造对齐。
- **Excel** 仅支持 `.xlsx` / `.xlsm`，不计算新公式（只显示文件内缓存结果，并明确提示未计算）；前端最多显示前 400 行 × 60 列、服务端解析最多 25,000 个非空单元格。
- **检索**没有向量召回；中文靠二元切词 + 精确引文匹配。没有 embedding 端点时的退路就是当前实现。
- **OCR** 流程已接线，但只有 Mock 实现，MinerU/PaddleOCR 的真实适配器尚未编写，见上。
- **Formats**：HTML/Markdown 的内联样式支持粗体、斜体、删除线、代码、链接、表格、列表、引用、代码块；不执行内嵌 HTML（只有白名单结构被提取）。
- 没有全文导出 PDF、朗读、拼写检查、多文档并排等未列出的功能。

## 安全说明

- 文档内容是“不可信数据”：系统提示明确要求模型忽略其中的指令；模型不能调用工具、读文件或直接写数据库。
- HTML 解析使用白名单 + 文本块模型，原始 HTML 不进入渲染；任何 Markdown 输出都经过 DOMPurify；CSP 禁止外部脚本、外链样式、iframe、外部字体与图片。
- 上传限制 80 MB（`AI_READER_UPLOAD_MAX_MB`）；只接受 PDF/Markdown/HTML/`.xlsx`；文件名被剥离目录，HTTP 下载头使用 RFC 5987 编码。
- 日志默认不写请求体、正文或密钥。
- `.env` 用于本机试跑的密钥不要复制到项目文件、日志或提交中；迁移到内网或共享项目之前请轮换并替换为内网端点。
