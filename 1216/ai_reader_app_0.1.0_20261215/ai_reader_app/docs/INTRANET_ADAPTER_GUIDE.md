# AI Reader 内网部署与服务适配指南

> 适用版本：0.1.0  
> 目标环境：仅能访问内网服务的内网 Linux 服务器（Python 3.12、Node 24、pip 镜像源、npm 源），不要求 Docker / Redis / Celery。  
> 本文档说明：如何部署压缩包、如何把内网模型 / 知识库 / MinerU / PaddleOCR 接入现有适配层、需要改哪些文件、如何验收和排障。

---

## 1. 交付包内容与边界

压缩包顶层目录为 `ai_reader_app/`，包含：

| 路径 | 说明 |
| --- | --- |
| `backend/` | FastAPI 后端、SQLite、解析、运行引擎、适配器、测试 |
| `frontend/src/`、`frontend/public/`、`frontend/vendor/` | 前端源码、自托管 PDF.js 资源、SheetJS 本地 tarball |
| `frontend/dist/` | **已构建好的生产前端**，FastAPI 会直接同源提供 |
| `frontend/package.json`、`package-lock.json` | 重新构建前端时使用 |
| `requirements.txt` / `requirements.lock.txt` | Python 直接依赖 / 完整传递依赖锁定 |
| `examples/` | 可直接上传的 Markdown / HTML / PDF / XLSX 示例 |
| `scripts/` | `start.sh`、`dev.sh`、`check.sh`、`logs.py` |
| `config/reader.example.json`、`.env.example` | 配置模板 |
| `docs/INTRANET_ADAPTER_GUIDE.md` | 本文档 |
| `README.md` | 功能、接口、测试与已知边界 |

**压缩包不包含**：`.env`（含本机模型密钥）、`config/reader.json`、`data/`（SQLite、文件、日志）、`.venv/`、`frontend/node_modules/`、缓存目录。这些都是本机或运行时数据，需要在内网重新生成/配置。

运行形态：

```text
浏览器
  │  同源 HTTP + 静态文件 + SSE
  ▼
FastAPI（单个 uvicorn 进程）
  ├─ 资料库/批注/笔记/快照/知识库 REST API
  ├─ 进程内入库工作线程（SQLite jobs 表 + 租约）
  ├─ 每次 AI 运行一个后台线程（事件写入 run_events，SSE 按序号重放）
  ├─ 适配器：LLM / Knowledge / OCR → mock 或真实 HTTP 服务
  └─ SQLite（WAL + FTS5）+ data/blobs + data/logs
```

> 只运行 **1 个 uvicorn 进程**。入库 worker 和运行 worker 都在进程内；不要使用 `--workers N`。一个进程足够个人使用，也避免重复 worker 与 SQLite 写竞争。

---

## 2. 内网部署步骤

### 2.1 准备 Python 环境

```bash
cd ai_reader_app
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
# 如果内网镜像完全可用，也可使用完整锁定：
# .venv/bin/pip install -r requirements.lock.txt
```

- `requirements.txt` 是直接依赖的固定版本；`requirements.lock.txt` 由开发机解析生成，内网请以 Python 3.12 实际安装结果为准。
- 需要的内网 pip 包：`fastapi`、`uvicorn[standard]`、`httpx`、`pydantic`、`python-multipart`、`pymupdf`、`pypdf`、`openpyxl`、`markdown-it-py`、`beautifulsoup4` 及其传递依赖。
- 不需要系统级 OCR/PDF 工具链；PDF 解析由 PyMuPDF 的 wheel 完成。

### 2.2 配置

```bash
cp .env.example .env
cp config/reader.example.json config/reader.json
chmod 600 .env
```

- `.env` 由 `python-dotenv` 自动加载（未安装时可用 export 环境变量）；**真实环境变量优先于 `.env`**。
- 密钥只放在 `.env` 或 systemd/容器环境变量里，不写进 `config/reader.json`，不提交到版本库。
- `config/reader.json` 只放非敏感结构：模式、地址、模型名、超时、附加请求字段、知识库默认配置等。若 `AI_READER_CONFIG` 指向的文件不存在，程序使用内置默认值（全部 Mock）。

### 2.3 前端

交付包已包含 `frontend/dist/`，可以直接启动。只有修改前端后才需要：

```bash
cd frontend
npm ci          # 使用 package-lock.json；xlsx 来自本地 vendor/，不访问 CDN
npm run build
cd ..
```

- Node 只在构建时需要；运行时不依赖 Node。
- 若内网 npm 源不能解析 `file:vendor/xlsx-0.20.3.tgz`，确认 `frontend/vendor/xlsx-0.20.3.tgz` 随包存在即可。
- 不要把 CDN 引入项目；PDF.js worker、CMaps、标准字体、WASM、字体、图标均已本地打包。

### 2.4 启动与验收

```bash
./scripts/start.sh          # 等价于 .venv/bin/python -m backend.app，监听 .env 的 AI_READER_HOST:AI_READER_PORT
# 或前台调试：
.venv/bin/python -m backend.app
```

启动后：

```bash
curl -s http://127.0.0.1:8000/api/health
.venv/bin/python -m backend.app.cli probe          # 检查配置，不需要真实调用
.venv/bin/python -m backend.app.cli probe --live   # 发一次极小模型请求 + 列出知识库
```

健康检查响应示例：

```json
{"status":"ok","adapters":{"llm":{"mode":"openai","model":"..."},"knowledge":{"mode":"weknora"},"ocr":{"mode":"mock"}},"data_dir":"..."}
```

- 默认监听 `127.0.0.1:8000`；内网服务器需要被其他机器访问时，在可信网络内把 `AI_READER_HOST` 设为 `0.0.0.0`，前面最好有带认证的反向代理（应用本身没有登录）。
- 如果使用 Nginx 反向代理：需要 `proxy_buffering off` 或尊重后端已发送的 `X-Accel-Buffering: no`，并设置足够的 `proxy_read_timeout`（AI 长回答）与 `client_max_body_size`（默认上传上限 80 MB，可通过 `AI_READER_UPLOAD_MAX_MB` 调整）。

### 2.5 数据目录、备份与日志

默认 `AI_READER_DATA_DIR=./data`：

```text
data/
  reader.db          SQLite（WAL 模式）
  blobs/<sha256>     原文与副本内容（内容寻址，去重）
  logs/reader.log    结构化 JSON 日志（3 MB × 5 轮转）
```

- 备份：停止写入后复制整个 `data/` 目录；恢复时整体放回。**不要只复制 `reader.db` 一个文件**（WAL 模式有 `-wal`/`-shm`）。
- 当前版本数据库结构使用 `CREATE TABLE IF NOT EXISTS` 初始化，**没有增量迁移框架**。内网二次开发若修改表结构/新增列，请自行加迁移语句，或在测试环境删除 `data/reader.db` 重新初始化；生产数据请先备份。
- 日志排障：

```bash
python scripts/logs.py --errors --lines 80
python scripts/logs.py --grep <run_id或doc_id> --lines 80
```

---

## 3. 适配层总览

所有外部服务都通过 `backend/app/adapters/` 中的接口接入，业务代码不直接依赖厂商响应格式。

| 适配器 | 接口/实现 | 选择方式 | 关键文件 |
| --- | --- | --- | --- |
| 模型（LLM） | `LLMAdapter`：`MockLLM`、`OpenAICompatibleLLM` | `AI_READER_LLM_MODE=mock\|openai` | `backend/app/adapters/llm.py` |
| 知识库 | `KnowledgeAdapter`：`MockKnowledge`、`WeKnoraKnowledge` | `AI_READER_KB_MODE=mock\|weknora` | `backend/app/adapters/kb.py` |
| OCR / 版面 | `OCRAdapter`：`MockOCR`（真实适配器待实现） | `AI_READER_OCR_MODE=mock` | `backend/app/adapters/ocr.py` |
| 文档解析 | `parse_document(...) -> ParseResult` | 本地实现（可替换/扩展） | `backend/app/services/parsers.py` |

适配原则：

1. **先规范化为应用自己的模型，再进入业务逻辑**：LLM 输出仍是文本/JSON，KB 结果是 `{kb_id, kb_name, knowledge_id, title, content, score, locator}`，OCR 结果是 `OCRResult.blocks`。
2. **失败要显式**：模型失败 → run 状态 `failed` 并写 `run.failed` 事件；KB 失败 → 在上下文警告中显示；OCR 失败 → 保留可读文本页并写 `metadata.ocr_error`。不要静默伪造数据。
3. **前端/数据库不出现厂商原始响应**：若内网分支字段不同，只改适配器，不改 `services/`、`api/`、前端。

### 3.1 配置加载与优先级

`backend/app/config.py`：

```
内置默认值（mock）
  → config/reader.json（可用 AI_READER_CONFIG 指定路径）
  → 环境变量 / .env
```

配置/环境变量完整列表见 `.env.example` 与 `Settings` 字段。常见项：

| 变量 | 说明 |
| --- | --- |
| `AI_READER_DATA_DIR` | 运行数据目录，默认 `./data` |
| `AI_READER_HOST` / `AI_READER_PORT` | 监听地址 / 端口 |
| `AI_READER_LOG_LEVEL` | `INFO`、`DEBUG` 等 |
| `AI_READER_UPLOAD_MAX_MB` | 上传大小上限，默认 80 |
| `AI_READER_LLM_MODE` | `mock` / `openai` |
| `AI_READER_LLM_BASE_URL` | OpenAI 兼容地址，如 `http://host/v1` 或完整 `.../chat/completions` |
| `AI_READER_LLM_MODEL` | 模型名 |
| `AI_READER_LLM_API_KEY` | 仅环境变量；`reader.json` 只写 `api_key_env` 名称 |
| `AI_READER_LLM_EXTRA_JSON` | 合并进请求体的厂商附加字段（JSON） |
| `AI_READER_LLM_JSON_MODE` | 是否对结构化任务附加 `response_format: {"type":"json_object"}` |
| `AI_READER_LLM_TIMEOUT` | 读超时秒数 |
| `AI_READER_KB_MODE` | `mock` / `weknora` |
| `AI_READER_KB_BASE_URL`、`AI_READER_KB_API_KEY`、`AI_READER_KB_TENANT_ID` | 知识库服务 |
| `AI_READER_OCR_MODE`、`AI_READER_OCR_BASE_URL` | OCR 适配器选择（真实适配器接入时使用） |

---

## 4. 模型（OpenAI 兼容）适配

### 4.1 现状

`OpenAICompatibleLLM` 位于 `backend/app/adapters/llm.py`：

- 请求：`POST {base_url}/chat/completions`（若 `base_url` 已以 `/chat/completions` 结尾则直接使用）；`base_url` 以 `/v1` 结尾时会拼接 `/chat/completions`。
- 鉴权：`Authorization: Bearer {AI_READER_LLM_API_KEY}`（未设 key 时不发送）。
- 请求体：`{"model": ..., "messages": [...], "stream": true/false}`，再合并 `llm.extra_body` / `AI_READER_LLM_EXTRA_JSON`。
- 流式解析：读取 `text/event-stream` 的 `data:` 行；只取 `choices[0].delta.content`（或非流式 `message.content`），**忽略 `reasoning_content` / `reasoning`**，不把思维链当回答展示。
- 非流式若服务端不支持 SSE：当前 `stream` 调用会从 JSON 响应 `choices[0].message.content` 取值。
- 结构化任务（对比、笔记草稿、理解反馈）调用 `complete_json(messages, task)`：
  - `AI_READER_LLM_JSON_MODE=true` 时附加 `response_format: {"type":"json_object"}`；
  - 服务层 `_complete_structured`（`services/runs.py`）与 `checkpoints.py` 会做 JSON 提取、Pydantic 校验，并自动修复重试一次；
  - 连续两次失败 → 该次运行/反馈失败并记录日志（不会缓存错误结果）。

### 4.2 内网接入步骤

1. 在 `config/reader.json` 设置 `llm.mode: "openai"`、`base_url`、`model`、`api_key_env`、`timeout`，需要时设 `extra_body`、`json_mode`。
2. 在 `.env` 设置模型密钥。
3. 运行 `python -m backend.app.cli probe --live` 确认 `probe_reply` 有文本且 `checks.llm == "ok"`。
4. 在 UI 中依次验证：
   - 划选一段 → “解释…” → 修改/保留提示词 → “确认解释”：应看到 SSE 增量、阶段条、引用。
   - 批量选择两段 → “对比…” → “确认对比”：应生成对比卡片（结构化 JSON）。
   - 划选一段写理解快照：应返回分类反馈。
5. 若内网网关的路径或鉴权不同，修改 `OpenAICompatibleLLM.url` / `_headers` / `_payload` 即可；不要改 `services/runs.py` 里的业务约定。

### 4.3 常见模型差异

| 现象 | 处理 |
| --- | --- |
| 端点 404/405 | 核对 `AI_READER_LLM_BASE_URL` 是否含 `/v1` 或完整 `/chat/completions`；先用 curl 验证实际路径 |
| 额外字段被拒（如 `thinking`、`reasoning_effort`） | 厂商字段只放在 `extra_body` / `AI_READER_LLM_EXTRA_JSON`，不同模型不同配置；不支持就不要填 |
| 流式返回非 SSE JSON | 当前代码支持从非流式 JSON 取完整内容，但不会逐字流式；必要时把 `supports_stream` 类逻辑做在适配器里 |
| 模型输出 ```json 代码围栏 | `extract_json` 已剥离围栏并提取第一个 `{...}`；仍建议结构化任务加 `json_mode` |
| 思考字段占满 token、content 为空 | 适配器不展示 reasoning；调低 reasoning effort 或改用非思考模型；必要时设 `max_tokens` 类字段（经 `extra_body`） |
| 长回答超时 | 增大 `AI_READER_LLM_TIMEOUT` 与反向代理读超时；当前读超时只作用于 HTTP 读取 |
| 上下文过长 | 调整 `services/context.py` 顶部 `MAX_EVIDENCE_ITEMS`、`MAX_ITEM_CHARS`、`MAX_TOTAL_CHARS`（默认 14 条、2600 字/条、18000 字总计）；不要靠无限放大上下文解决 |

提示词版本集中在 `services/runs.py`（`SYSTEM_QA`、`SYSTEM_COMPARE`、`SYSTEM_NOTE`、`PROMPT_VERSION`）与 `services/checkpoints.py`（`SYSTEM_ASSESS`）。修改提示词后建议更新 `PROMPT_VERSION` 并记录到日志/数据库的 `runs.prompt_version`，便于对比效果。

---

## 5. 知识库适配（WeKnora 风格）

### 5.1 应用侧契约

`KnowledgeAdapter`（`backend/app/adapters/kb.py`）：

```python
class KnowledgeAdapter:
    def list_collections(self) -> list[KnowledgeBaseInfo]: ...
    def search(self, query: str, kb_ids: list[str], limit: int = 4) -> list[dict]: ...
    def upload(self, kb_id: str, filename: str, content: bytes, media_type: str) -> dict: ...
```

`search` 返回的每条已归一化结果：

```python
{
  "kb_id": "...", "kb_name": "...", "knowledge_id": "...",
  "title": "片段标题/文档名", "content": "片段正文",
  "score": 0.87,
  "locator": {
    "kind": "kb", "chunk_id": "...", "knowledge_id": "...",
    # 可选（WeKnora source_locators 映射后）：
    "page": 3, "bbox": [x0, y0, x1, y1], "quote": "...",
    "sheet": "...", "row_start": 1, "row_end": 2, "source_hash": "..."
  }
}
```

调用链：

- 附件知识库：`RunRequest.kb_ids` → `services/runs.py` → `services/context.py:build_evidence` → `kb.search()`，追加为 `E#` 证据，`source="kb"`。
- 知识库证据在回答里显示为“知识库/外部证据”标签；**即使带坐标，也不会自动在本地原文上高亮**，因为当前没有把知识库 `source_hash` 与本地文档版本关联。只有本地原文证据才提供原文跳转。
- 知识库片段若未能进入 `[E#]` 引用，就不会出现在回答引用列表；上下文清单仍显示它是否被带入。
- UI 的“检索”面板调用 `GET /api/kb/search`；“讨论”输入框的知识库 chips 决定 `kb_ids`；“发布到知识库”调用 `POST /api/documents/{id}/publish`。

### 5.2 当前 WeKnora 适配逻辑

`WeKnoraKnowledge` 按公开 WeKnora 主干接口实现（内网 fork 可能不同）：

| 能力 | 默认请求 | 认证/头 |
| --- | --- | --- |
| 列知识库 | `GET /api/v1/knowledge-bases` | `Authorization: Bearer {AI_READER_KB_API_KEY}`；`X-Tenant-ID: {AI_READER_KB_TENANT_ID}`（如设置） |
| 单库混合检索 | `POST /api/v1/knowledge-bases/{kb_id}/hybrid-search`，JSON：`query_text`、`match_count`、`disable_keywords_match:false`、`disable_vector_match:false` | 同上 |
| 跨库回退 | 单库调用失败时 `POST /api/v1/knowledge-search`，JSON：`query`、`knowledge_base_ids:[kb_id]`、`match_count` | 同上 |
| 上传文件 | `POST /api/v1/knowledge-bases/{kb_id}/knowledge/file`，multipart 字段 `file` | 同上 |

响应解包：`_unwrap` 会取 `data` 字段（若存在）；列表兼容 `data` 为数组或 `{items|knowledge_bases|list}`；结果兼容 `data` 为数组或 `{items|results|list}`。命中项优先读取 `source_locators[0]` 的 `page`、`bbox`、`quote`、`sheet`、`row_start/row_end`、`source_hash`，也兼容顶层 `page/bbox/sheet/row_*`。

### 5.3 内网 fork 适配步骤

1. 先用 curl 对内网服务确认：
   - 列库实际的 URL、响应外层结构、知识库 ID/名称字段；
   - 检索 URL、是否必须传阈值/模型 ID/rerank 配置、`match_count` 最大值；
   - 上传 URL 是否需要额外表单字段（metadata、parser 配置、渠道等）、返回体里知识 ID 与解析状态字段；
   - 鉴权是 Bearer、`X-API-Key` 还是其他；租户头是否需要。
2. 对照上面表格，优先只改动这些点：
   - `WeKnoraKnowledge._headers()`：鉴权/租户头；
   - `_request()`：错误处理与响应外层（若 `data` 不在顶层，改 `_unwrap`）；
   - `list_collections()`：列表外层与字段映射；
   - `search()`：请求体字段、检索路径、结果列表字段；
   - `_normalize_hit()`：标题、正文、分数、locator 映射；
   - `upload()`：multipart 字段与返回字段（`id`/`knowledge_id`、`parse_status`/`status`）。
3. 用 `python -m backend.app.cli probe --live` 列出知识库；再在 UI“检索”里勾选知识库搜索，确认标题/片段/分数出现。
4. 验收顺序：列库 → 文档内检索 + 知识库检索 → 讨论附加知识库并提问（确认上下文计数 `kb >= 1`、回答中有“知识库/外部证据”）→ 发布文档到知识库 → 到知识库侧确认解析状态。

### 5.4 还没实现的点（适配时注意）

- **上传后不轮询解析状态**：`upload()` 只返回提交结果，`POST /documents/{id}/publish` 返回 `link.status`；知识库侧处理完成情况需在知识库查看或后续增加轮询任务。
- **没有本地文档与知识库知识条的关联表逻辑**：`kb_links` 只保存发布记录；搜索返回的 `source_locators` 只用于展示/未来回跳，当前不触发本地高亮。
- **多知识库**：`WeKnoraKnowledge.search` 逐个库调用 `hybrid-search`，失败时回退 `knowledge-search`；若内网只支持一次跨库检索，可直接改写为一次 `knowledge-search`。
- **错误可见性**：知识库错误在 `context.manifest.warnings` 里出现，不会让整次运行失败（仍可用本地原文回答）；如果业务要求知识库失败即失败，可在 `context.py` 的 `except` 中改为抛出。

---

## 6. OCR / 版面解析适配（MinerU / PaddleOCR）

### 6.1 现状与数据流

- 本地文本 PDF：`services/parsers.py:parse_pdf` 用 PyMuPDF 抽取每个 block 的文本、页码与归一化 bbox；没有文本层的页面会标记 `needs_ocr`。
- 扫描/混合 PDF：`parse_pdf` 收集 `ocr_needed` 页，调用传入的 `ocr.recognize(str(path), pages=ocr_needed)`；当前 `make_ocr()` 返回 `MockOCR`（返回空结果），所以 OCR 功能在交付包里尚未生效。
- OCR 块合并规则：`parse_pdf` 对 `OCRResult.blocks` 逐块读取 `kind`（默认 `paragraph`）、`level`、`text`、`page`（1 起始，必须属于请求的无文本页）、`bbox`（长度 ≥ 4，自动 clamp 到 0..1）、`confidence`；标记 `meta.ocr=true`、`meta.source="ocr"`，按页码稳定排序；应用成功的页从 `metadata.ocr_pages` 移除并写入 `metadata.ocr_applied_pages`。OCR 抛错时写 `metadata.ocr_error`，保留其他可读页，不使整份文档失败。
- 仍有非空页被标成 `needs_ocr`？检查 OCR 返回的 `page` 是否从 1 开始且等于 `pages` 参数中的页码；否则该块会被忽略。

```python
# backend/app/adapters/ocr.py
@dataclass
class OCRResult:
    text: str
    blocks: list[dict] = field(default_factory=list)  # {kind, level, text, page, bbox, confidence}
    confidence: float | None = None

class OCRAdapter:
    def recognize(self, file_path: str, *, pages: list[int] | None = None) -> OCRResult:
        ...
```

### 6.2 坐标与页面方向约定（最关键）

- `page`：1-based，与 PDF 阅读顺序一致。
- `bbox`：`[x0, y0, x1, y1]`，归一化到 **0..1**，原点在**渲染后页面的左上角**（旋转后的方向，例如 `/Rotate 90` 的横向页面按横向坐标）。
- 宽度/高度：用该页渲染图的宽高（像素）或 PDF 页面旋转后 `width/height`（points）作为分母；只要一致即可。
- 旋转/裁剪 PDF：MinerU / PaddleOCR 返回的坐标若基于未旋转页面，需按页面旋转矩阵转换后再归一化；否则前端 PDF.js 文字层上的高亮会错位。
- `bbox` 缺失或整页级 bbox：不要伪造行级定位。没有 bbox 的块前端会显示为页级证据（引用跳转到页，但不能精确高亮）；若要精确高亮，优先选择能返回行/块坐标的服务或组合 PaddleOCR 行框。

### 6.3 接入 MinerU（两种路线）

> 不同 MinerU 版本 / 内网封装的服务接口字段差异较大，请以实际响应为准。下面给出规范化和接入点，不假定某版本的字段名。

**路线 A（推荐，若 MinerU 返回版面块 + 坐标）：实现 OCRAdapter，对无文本页调用 MinerU**

1. 在 `adapters/ocr.py` 新建 `MinerUOCR(OCRAdapter)`：
   - `recognize(file_path, pages=...)`：将 PDF 文件（或按页渲染的 PNG，取决于服务接受的形式）POST 到内网 MinerU 接口，解析其返回。
   - 典型返回可能是 JSON / Markdown / `content_list` 风格条目：每条含类型（文本/标题/表格/图片等）、文本、页码（注意 0-based 还是 1-based）、bbox 或多边形。需要按下面规则映射：
     - `page = page_idx + 1`（若为 0-based）；
     - 多边形/四点框 → 取最小外接矩形 `[minx, miny, maxx, maxy]` → 除以该页渲染宽高归一到 0..1；
     - `type=title/heading` → `kind="heading"`、`level` 按层级；`text/paragraph` → `kind="paragraph"`；表格若无法映射为本地 `table` 块的行列结构，可先输出 `kind="table"` 并保留文本/markdown；图片可忽略（除非返回 OCR 文本）；
     - 每条附 `confidence`（若接口有）；没有就省略。
   - 只返回 `pages` 中请求的无文本页的块；其他页忽略。
2. 在 `make_ocr(settings)` 中当 `AI_READER_OCR_MODE=mineru` 时返回该适配器（当前 `Settings` 已有 `ocr_mode`/`ocr_base_url`，如需 token/更多字段可在 `config.py` 添加环境变量）。
3. 用一份纯扫描 PDF 和一个混合 PDF（文字页 + 扫描页）测试：检查 `doc.metadata.ocr_applied_pages`、`ocr_pages`、前端高亮与引用。
4. 注意：MinerU 若把整份扫描 PDF 又转成 Markdown 而没有原生 PDF 坐标，按路线 B 或仅输出页级块。

**路线 B（替换/扩展整份文档解析器，不局限于 OCR 页）**

如果 MinerU 对整份 PDF 的版面/标题/表格识别都比本地 PyMuPDF 明显更好，可以新建自己的 `parse_pdf_with_mineru(path, filename) -> ParseResult`，在 `parse_document` 的 `fmt == "pdf"` 分支中优先调用，失败再回退本地 `parse_pdf`。它返回：

```python
ParseResult(
  title="...",
  pages=[{"page": 1, "width": 595.0, "height": 842.0, "rotation": 0.0}, ...],
  blocks=[{"kind": "heading|paragraph|list_item|quote|code|table|cell",
           "level": 0, "text": "...", "inline_runs": [],
           "page": 1, "bbox": [x0, y0, x1, y1],   # 归一化
           "meta": {"source": "mineru", ...}}, ...],
  metadata={"source_format": "pdf", "outline": [...], "ocr_pages": []},
)
```

前端 PDF.js 仍然直接渲染原始 PDF 文件；解析结果只用于 AI 证据、检索、高亮层。因此 **ParseResult 的 bbox 必须与 PDF.js 页面坐标一致**。只替换文本块而不替换页面时，也要保证 `pages` 的页码和宽高与 PDF 实际渲染一致。

### 6.4 接入 PaddleOCR

PaddleOCR 服务通常按图片返回检测/识别结果（字段名随版本、封装而变：可能是 `rec_texts` / `rec_scores` / `dt_polys` 或 `rec_polys`，也可能是嵌套 `result` 列表）。建议实现 `PaddleOCRAdapter`：

1. 用 PyMuPDF 打开 `file_path`，对 `pages` 中每页按 144–200 DPI 渲染 PNG（`page.get_pixmap(dpi=...).tobytes("png")`），确保旋转方向与 PDF.js 渲染一致（如有旋转，使用 `page.get_pixmap(matrix=..., ...)` 或按页面旋转后尺寸渲染）。
2. 把每页图片 POST 给内网 PaddleOCR 服务（FORM 字段名、是否需要 base64、批量还是单图以实际接口为准；请求/响应解析都放在适配器内部）。
3. 解析返回的文本行/段：
   - 文本：`rec_text` / `text` / 识别结果字段；
   - 置信度：`rec_score` / `score`；
   - 框：`dt_polys` / `rec_polys` 的 4 点多边形 → 最小外接矩形（像素）→ 除以本页渲染图 `pix.width/height` 得到 0..1 bbox；
   - `page` 使用请求的 1-based 页码；
   - 可合并过短行或按块/段组织（不要过度合并，避免长块高亮跨多栏）。
4. 返回 `OCRResult(text="\n".join(...), blocks=[...], confidence=平均置信度)`。
5. 内网 PaddleOCR 若只返回整页纯文本、没有框：只能作为页级纯文本回退，不能提供精确高亮；建议保留行框。

### 6.5 OCR 验收清单

- 纯文本 PDF：不应触发 OCR 请求（`ocr_needed=[]`）。
- 扫描页无 OCR 时：上传成功，`metadata.ocr_pages` 非空，界面显示“含 N 页需 OCR”，不崩溃。
- OCR 成功：块有 `page`、0..1 的 `bbox`；前端能选中/高亮/引用回跳；回答中的引用有页内矩形。
- OCR 失败：日志 `pdf_parser_fallback`/解析错误信息可见；文字页仍可读；不会让整份文档解析失败。
- 旋转页、双栏页、中英文混排页：至少抽查 2 页高亮位置；如偏移，先排查旋转方向与渲染 DPI/分母。

---

## 7. 应用内部逻辑与数据模型（适配时需保持的不变量）

### 7.1 核心数据表（SQLite）

| 表 | 作用 | 关键不变量 |
| --- | --- | --- |
| `documents` / `revisions` / `blobs` | 文档、版本、内容哈希 | 原文不可变；副本编辑生成新 revision；`blobs` 内容寻址 |
| `pages` / `blocks` | 解析后的页与块 | 块 ID 属于特定 revision；锚点绑定 block_id + 偏移/引用文 |
| `block_fts` | FTS5 索引（应用侧中文二元切词） | 随 revision 重建 |
| `jobs` | 入库/副本任务 | 状态 `queued/running/succeeded/failed`；启动时回收中断任务 |
| `threads` / `messages` / `runs` / `run_events` | 讨论、消息、运行、SSE 事件 | 每个 thread 同时最多一个活跃 run（部分唯一索引）；终态事件与 run 终态在同一事务写入 |
| `artifacts` / `citations` | 对比卡片、笔记草稿与引用 | 结构化结果先为 `proposed`，确认后才写 `note_entries` |
| `annotations` / `bookmarks` / `reading_positions` / `note_entries` / `note_links` | 批注、书签、位置、笔记 | AI 解释存为批注时 kind 为 `ai_explanation`、created_by 为 `ai` |
| `checkpoints` / `assessments` | 理解快照与证据化反馈 | 用户原话与 AI 反馈分表保存，反馈不覆盖原话 |
| `kb_links` | 文档发布到知识库的记录 | 同一文档+知识库 upsert，不重复创建 |

### 7.2 锚点（Anchor）格式

- `text`：`{kind:"text", revision_id, ranges:[{block_id,start,end}], quote?}`，可附带 `block_ids`（表格整块选区）。
- `pdf`：`{kind:"pdf", revision_id, page, rects:[[x0,y0,x1,y1],...], quote}`，坐标为归一化 0..1。
- `sheet`：`{kind:"sheet", revision_id, sheet, range:"A1:C3", quote}`。
- 位置锚点（书签/恢复位置）可以是简化形式：`pdf` + `page`、`text` + `block_ids`、`sheet` + `cell`。

**副本编辑后的已知限制**：新 revision 会生成新的 block ID，旧批注/旧讨论 anchor 不会自动迁移；前端保存新版本后会重置当前讨论与选区。此时旧线程继续发问会触发“选区无法定位，自动改为全文检索”的回退（并写入上下文警告）。若要完整支持批注迁移，需要在 `services/ingest.py` 的 revision 激活路径中按 quote/指纹重定位 annotation，再写回 `anchor` 与 `revision_id`。

### 7.3 上下文组装（`services/context.py`）

`build_evidence(conn, doc, anchors=..., include_document=..., question=..., kb_ids=..., context_scope=...)`：

1. 解析选区为文档证据：`text` 按 block 偏移取精确片段；`pdf` 按选区矩形与页面块 bbox 重叠（以及归一化 quote 匹配），无法匹配时保留“选区文字快照”；`sheet` 按工作表与区域取单元格块。
2. 上下文范围：
   - `selection`：仅选区；
   - `neighbors`：选区块前后各 1 块（PDF 1 块）；
   - `section`：短选区/部分选区保留所在完整块在文档顺序中的位置，向前直到最近标题，向后到下一个标题前，最多 3 前 + 7 后 / 3200 字；
   - `auto`：短选区（归一化 quote ≤ 48 字符）用 `section`，否则 `neighbors`；批量 3 个以上选区不扩展。
3. `include_document` 或“无有效选区”时，用 FTS5 按问题检索文档，并用开头正文补足；如果锚点来自旧 revision 无法定位，也会回退到全文检索并写 warning。
4. 追加 `kb_ids` 的知识库证据（`source="kb"`）。
5. 去重、排序、按条数/字数截断，分配 `E1..En`。
6. 上下文清单（manifest）连同每条实际发送的文本、定位器、计数、警告一并存入 `runs.context_manifest`；前端“本次附带了 N 条证据”可展开核对。

不要绕过 `build_evidence` 直接把整篇文档拼进提示词；这会破坏引用编号与可追溯性，也会触发 token 预算问题。

### 7.4 运行引擎与 SSE 事件契约（`services/runs.py`）

事件类型（持久化在 `run_events`，`seq` 单调递增，SSE `id:` 即 seq，支持 `after`/`Last-Event-ID` 重放）：

```
run.started
stage                 {name, state: running|completed, label}
context.ready         {counts:{doc,kb,total,chars}, warnings:[], evidence:[...], kb_ids:[]}
message.delta         {delta}
message.completed     {message_id, content}
citations.created     {citations:[...]}
artifact.created      {artifact:{id,kind:"comparison"|"note_draft",data,...}}
run.completed / run.failed {error} / run.cancelled {partial}
```

- 取消：`POST /api/runs/{id}/cancel` 把状态改为 `cancelling`（不直接终态）；worker 在下一个 chunk/阶段检查后，把状态改为 `cancelled` 并**在同一事务**写入 `run.cancelled` 事件，避免 SSE 提前结束漏掉终态事件。
- 流式/结构化模式：`ask`/`explain` 流式文本；`compare`/`note` 调 `complete_json` 生成 Artifact；`note_draft`/`comparison` 需用户确认（`POST /api/artifacts/{id}/accept`）才生成笔记，`dismiss` 忽略。
- 失败：`run.failed` 事件、`runs.error`、助手消息 `status=failed` 与部分输出都会保留；`get_thread_detail` 给消息附带 `run_error` 供前端显示。
- 并发：同一 thread 有活跃 run 时，新的 `POST /api/documents/{id}/runs` 返回 **409**（数据库部分唯一索引兜底），前端也有 runLock 防止双击。
- 重启：启动时 `recover_runs` 把 `queued/running/cancelling` 的 run 标记 failed 并补 `run.failed` 事件；入库任务回到队列。

前端 `pages/Reader.tsx` 的 `openStream` 直接依赖上述事件名与 payload 字段；如果内网改动事件结构，需要同步修改前端 `SSE_EVENTS` 和事件分支（以及 Artifact 组件）。

### 7.5 提示词与确认交互

- 前端 `lib/readerDrafts.ts` 与 `lib/utils.ts:explainPromptFor` 生成“发送前确认”的草稿（可编辑提示词、上下文范围选择、确认按钮）。
- 解释 / 对比 / 生成笔记草稿在点击后不会立即发请求；只有用户在右侧点“确认解释 / 确认对比 / 确认生成笔记”才调用 `POST /api/documents/{id}/runs`。
- 后端不依赖前端是否确认；若接入其他前端，仍应发送 `context_scope`（可选 `auto/selection/neighbors/section`）和 `question`，并遵守“结构化结果先 proposed 后确认”的约定。

### 7.6 主要 API 分组

- 文档：`POST /api/documents`、`GET /api/documents`、`GET /api/documents/{id}`、`GET /api/documents/{id}/content`、`GET /api/documents/{id}/file`、`GET /api/documents/{id}/source`、`PUT /api/documents/{id}/content`、`POST /api/documents/{id}/copies`、`GET /api/jobs/{id}`
- 搜索：`GET /api/search?q=&document_id=`
- 批注/书签/位置：`GET/POST /api/documents/{id}/annotations`、`PATCH/DELETE /api/annotations/{id}`、`GET/POST /api/documents/{id}/bookmarks`、`DELETE /api/bookmarks/{id}`、`GET/PUT /api/documents/{id}/position`
- 笔记：`GET/POST /api/notes`、`PATCH/DELETE /api/notes/{id}`
- 讨论/运行：`GET /api/documents/{id}/threads`、`GET/DELETE /api/threads/{id}`、`POST /api/documents/{id}/runs`、`GET /api/runs/{id}`、`GET /api/runs/{id}/events`、`POST /api/runs/{id}/cancel`、`POST /api/artifacts/{id}/accept`、`POST /api/messages/{id}/save`
- 快照：`POST/GET /api/documents/{id}/checkpoints`
- 知识库：`GET /api/kb/collections`、`GET /api/kb/search?q=&kb_ids=...`、`POST /api/documents/{id}/publish`
- 诊断：`GET /api/health`、`POST /api/client-logs`

---

## 8. 排障手册

| 现象 | 排查 |
| --- | --- |
| 页面打不开/静态资源 404 | 确认 `frontend/dist/index.html` 存在且 FastAPI 进程启动时 dist 已存在（先 build 再启动/重启）；`/assets/*` 和 `/pdfjs/*` 是否 200 |
| 模型 401/403 | 检查 `.env` 变量名与 `config/reader.json` 的 `api_key_env` 是否一致；是否网关需要额外头（在适配器 `_headers` 加） |
| 模型 404 | `AI_READER_LLM_BASE_URL` 是 `.../v1` 还是完整 `.../chat/completions`；先用 curl 验证 |
| 模型返回空 + 有 reasoning | 适配器只取 `content`；降低思考强度、确认模型支持 `stream`，或关闭 `thinking` 等附加字段 |
| 结构化任务失败“连续两次校验失败” | 查看 `data/logs/reader.log` 的 `run_failed` 堆栈；开启/关闭 `AI_READER_LLM_JSON_MODE`；检查模型是否把 JSON 包在代码围栏或附解释文字（`extract_json` 会尽量剥离） |
| 知识库列表为空/502 | `python -m backend.app.cli probe` 查看 `checks.knowledge`；确认 URL 前缀、鉴权、租户头；知识库失败不影响本地问答（只进 warnings） |
| 知识库上传字段不匹配 | 在 `adapters/kb.py:upload` 调整 multipart 字段；curl 先对 `/knowledge/file` 验证 |
| 扫描 PDF 没有字 | 目前 OCR 为 Mock，无真实 OCR 适配器；查看文档 metadata `ocr_pages`；接入第 6 节适配器后再试 |
| 高亮偏移 | 对比 `pages` 宽高/旋转、解析 bbox 原点（必须左上）、PDF 页面旋转处理、OCR 返回归一化分母；先在纯文本页验证 |
| 选中短词后回答“依据不足” | 确认“上下文”选择为“自动/所在小节”；检查“本次附带了 N 条证据”是否包含所在段落与小节；把选区扩大或勾选“同时检索全文” |
| 继续追问旧讨论提示选区定位失败 | 复制副本被重新解析后旧 block ID 失效；新开会话，或让自动全文回退生效（warning 可见） |
| 页面 SSE 不实时、结束后才出现 | 反向代理缓冲：Nginx `proxy_buffering off`/`proxy_http_version 1.1`/`proxy_read_timeout`；应用已设 `X-Accel-Buffering: no` |
| 同一讨论报 409“正在生成” | 同一 thread 只允许一个活跃 run；等当前完成或点停止；如果服务异常中断，重启会回收；否则删除/归档该线程或等其失败结束 |
| 多个 worker 下任务反复/锁库 | 只运行一个 uvicorn 进程 |
| 中文文件名下载失败 | 已用 RFC 5987 `filename*`；若自建代理改写头，请保留 UTF-8 编码形式 |
| 启动报 CSV/编码等错误 | 数据目录权限；`.env` 如有中文请 UTF-8 保存；查看控制台 traceback 与 `data/logs/reader.log` |
| 升级后字段缺失 | 当前无迁移框架；备份并删除旧 `data/reader.db` 重新初始化，或手写迁移 |

调试日志：`data/logs/reader.log` 是 JSON Lines；一个请求/事件一行。浏览器异常由 `lib/clientLog.ts` 自动回传为 `client_log`，不包含文档正文或密钥。`scripts/logs.py` 支持 `--errors`、`--grep`、`--lines N`、`--raw`。

---

## 9. 测试与发布前验收

```bash
./scripts/check.sh
# 或分开：
.venv/bin/python -m pytest backend/tests -q
cd frontend && npm test && npm run typecheck && npm run build
```

当前自动化测试覆盖（24 个后端测试 + 6 个前端单测）：

- 四种格式入库、中文 FTS5、批注/书签/位置/笔记、PDF bbox/旋转、Excel 公式、HTML 清洗；
- 讨论 SSE 重放、取消、失败错误与部分输出、双重提交拒绝、结构化输出重试、短选区上下文扩展与线程范围延续、旧锚点回退、AI 回答存为笔记/批注；
- Mock 知识库上下文/发布、OpenAI 兼容适配器（临时 HTTP 服务模拟流式 + JSON 模式）、WeKnora 风格检索/回退/上传归一化、OCR 适配器接线与失败降级；
- 副本编辑、原文只读、中文文件名响应头、浏览器日志上报。

**接入真实服务后的手工验收顺序**（每完成一项再继续下一项，避免同时改多个适配器）：

1. `probe` 不带 `--live`：配置/模式正确；`--live`：模型有回复、知识库列表可见。
2. 上传 `examples/reading-with-evidence.md`：检查解析、阅读、FTS、划选、解释确认面板、引用回跳、存为笔记/批注。
3. 上传 `examples/evidence.pdf`：检查页渲染、文字层选择、bbox 高亮、引用跳页；如有扫描 PDF，再测 OCR 适配器。
4. 上传 `examples/attention-checklist.html` 与 `examples/table-metrics.xlsx`：检查清洗/表格选择/公式提示。
5. 知识库检索、讨论附加知识库、发布文档。
6. 创建副本 → 编辑正文 → 保存新版本 → 旧线程/旧批注行为（已知限制）与新讨论。
7. 重启服务：入库任务恢复、进行中的 run 标记失败并留下日志；数据仍在。
8. 用无外网的环境验证页面没有外部请求（浏览器 Network 面板仅本机/内网服务），日志中无密钥。

---

## 10. 明确的已知边界

- 单用户、无登录；默认只读原文，批注存独立层；Markdown/HTML 仅可编辑副本。
- 副本编辑后的批注自动重定位未实现；旧 anchor 发问会回退全文检索并记录 warning。
- PDF 选区目前只支持单页；跨页划选只记录起始页。
- Excel 仅 `.xlsx`/`.xlsm`；服务端最多解析 25,000 个非空单元格，前端最多显示 400 行 × 60 列；不计算公式（显示缓存值并提示未计算）。
- 检索无向量召回，中文使用应用侧二元切词 + 精确文本匹配；上下文主要依赖选区、所在小节和 FTS。
- 知识库上传不轮询解析状态；`source_locators` 暂不映射到本地高亮。
- OCR 流程已接好但真实 MinerU/PaddleOCR 适配器尚未实现；`settings.ocr_mode` 目前仅返回 Mock。
- 同一 thread 仅一个活跃 run；服务崩溃/重启会中断生成，不会断点续写模型输出（可重试）。
- 前端浏览器端到端自动化测试尚未在构建环境执行（无法下载浏览器）；当前靠类型检查、构建、后端/适配器测试与真实 API 验证。
- 运行过程中若修改 `frontend/src` 需重新构建 `dist`，否则 FastAPI 仍提供旧的 `dist`。
