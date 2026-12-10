# 星轮 WebUI：页面交互与真实接口适配

> 文档版本：1.0.0  
> 适用源码：`stellar-loop-webui`  
> 目标读者：前端、后端、智多星平台侧、测试与资产治理 Owner  
> 当前状态：前端 Demo 使用本地 Mock 状态，不依赖后端，不会修改真实平台资产。

## 1. 文档目的与边界

本文同时描述两类内容：

1. **当前 Demo 已实现的页面和交互**，用于确认产品体验与验收范围。
2. **建议的真实接口契约**，用于把 `src/store.tsx` 中的本地状态和 `src/data.ts`、`src/distribution-data.ts` 中的演示数据替换为真实服务。

本文中的 URL、请求体和响应体是前后端对接建议，并不表示公司已经存在同名接口。路径可以调整，但以下业务约束不建议改变：

- 夜间任务只生成候选，未经 Owner 确认不得直接覆盖资产。
- Agent 文档中的 `permission.skill` 是技能引用的绑定真值，不以 `agents.json` 或前端选择状态替代。
- 受限 Agent 的用户组授权与 Skill 分发是两个独立步骤；新建 Agent、修改用户组均不自动分发 Skill。
- RD 公共 Skill 全域可用，不需要个人库扇出。
- 个人库 Skill 只向目标 Agent 的用户组成员分发；同名公共版保持不变，成员使用个人库这份。
- 覆盖前逐成员归档，归档失败则跳过；Owner 固定版本和不可采集成员不覆盖。
- 文件更新与运行时生效分开表达，星轮不代替平台重启实例。

## 2. 当前 Demo 技术与数据位置

- React 19、TypeScript、Vite 7、React Router。
- 路由入口：`src/App.tsx`。
- 全局 Mock 状态与动作：`src/store.tsx`。
- 候选、资产、记忆、夜间任务 Mock：`src/data.ts`。
- 用户组、Skill 可达性和分发任务 Mock：`src/distribution-data.ts`。
- 分发中心：`src/pages/Distribution.tsx`。
- 分发向导弹窗：`src/components/FanoutDialog.tsx`。
- 类型定义：`src/types.ts`。
- 页面样式：`src/index.css`、`src/distribution.css`。

### 2.1 Demo 的有意简化

以下内容是 Mock 简化，不应直接固化到真实后端：

- 刷新浏览器后，所有新增、编辑、采纳和分发结果恢复为初始 Mock。
- 全局搜索实际只搜索候选与资产；输入框中的“会话”是后续扩展能力。
- 原始会话、原始日志、上传文件内容均不连接平台。
- 版本历史、使用信号、通知数量、部分统计数字为静态演示值。
- `MEMORY.md` 预览是静态文档，新增记忆后不会立即重新生成。
- Agent 工作室当前面向个人 Agent；RD Agent 的完整编辑器可复用交互，但需要独立权限与版本流。
- `rd-research-copilot` 与 `td2-sop-assistant` 当前共用一组可达性演示数据；真实实现必须以 `agentId` 隔离用户组、Skill 矩阵和任务。
- 分发弹窗中的 Agent 名称、Owner 和不可采集成员说明是 Mock 文案；真实实现必须来自预检接口，不能硬编码。

## 3. 信息架构与页面交互

### 3.1 路由总览

| 路由 | 页面 | 主要用户目标 | 写入动作 |
|---|---|---|---|
| `/` | 星轨总览 | 了解今晨候选、资产健康和夜间结果 | 打开候选、页面跳转 |
| `/iterations` | 迭代中心 | 筛选候选、查看证据、采纳或关闭、手动迭代 | 新建候选、采纳、关闭 |
| `/memory` | 我的记忆 | 维护生效记忆并处理推荐 | 新增、编辑、启停、全局开关 |
| `/assets` | 我的资产 | 管理 Owner 的 Agent 与 Skill | 编辑说明、上传版本、创建迭代、进入分发 |
| `/distribution` | 授权与分发 | 按 Agent 管理用户组和 Skill 可达性 | 更新用户组、同步状态、批量分发 |
| `/agent-studio` | Agent 工作室 | 维护个人 Agent OpenCode 文档 | 保存草稿、校验、发布、导出 |
| `/night` | 夜间观测 | 追溯夜间流程、输入输出和异常 | 只读展开、导出报告 |

### 3.2 全局交互

- 左侧导航显示待裁决候选数量；移动端通过菜单按钮打开抽屉导航。
- 顶部搜索支持候选和资产，选择候选打开裁决抽屉，选择资产跳转 `/assets?open={assetId}`。
- `/` 快捷键聚焦搜索；弹层通过关闭按钮或 `Esc` 退出。
- 通知入口分别跳转迭代中心和夜间观测。
- 个人菜单进入 Agent 工作室。
- 所有真实写入应提供 loading、成功反馈、失败反馈和防重复提交。
- Toast 只用于结果提示；关键回执必须同时留在页面或任务详情中，不能只显示短暂 Toast。

### 3.3 星轨总览

**展示内容**

- 待裁决候选总数及 Skill、记忆、Agent 分类数量。
- Owner 资产数、健康资产数、生效记忆数、夜间采集摘要。
- 最多三条今晨候选、夜间主链摘要、资产脉搏。

**交互**

- “开始今日裁决”打开第一条待处理候选。
- “全部候选”进入迭代中心。
- 夜间环节跳转 `/night?task={taskKey}` 并展开对应节点。
- 资产卡片跳转资产详情。
- 候选全部处理后显示空状态，主按钮禁用。

### 3.4 迭代中心与候选裁决

**列表与筛选**

- 类型：全部、Skill、记忆、Agent。
- 状态：全部、待裁决、已采纳、已关闭。
- 支持标题和资产名搜索、队列视图、看板视图、空结果清除筛选。

**手动迭代**

1. 选择 Owner 资产。
2. 填写“想解决什么问题”。
3. 填写“期望修改或验收标准”。
4. 两项均为必填；成功后创建待处理候选并打开详情。

**候选详情**

- 查看候选说明、指标、变更前后对比、证据与归因、版本信息。
- “改一下再采纳”当前编辑候选说明；真实接口可同时支持修改提议内容，但必须保留原始 AI 提议和 Owner 修订版本。
- 采纳前二次确认；关闭前二次确认。
- 采纳记忆后进入生效记忆；采纳 Agent 草稿后进入工作室；Skill 候选进入审核或验证，不等于直接发布。
- 已处理候选只读展示处理结果。

### 3.5 我的记忆

- 在“我的记忆、推荐队列、记忆文档”三个页签间切换。
- 按偏好、事实、陷阱筛选。
- 新增记忆至少 6 个字，并设置类型和适用范围。
- 编辑已有记忆，或单独启停某条记忆。
- 顶部开关控制是否向 Agent 提供记忆；它与单条记忆开关是两个层级。
- 采纳推荐候选后加入记忆列表。
- 导出 Markdown、JSON 和 `MEMORY.md`。
- 隐私说明明确“候选不等于记忆”和敏感信息默认过滤。

### 3.6 我的资产

- 按全部、Skill、Agent 筛选，按名称或说明搜索。
- 资产抽屉包含概览、版本历史、使用信号。
- 编辑资产说明；创建手动迭代；上传新版本。
- 个人 Agent 进入工作室，RD Agent 进入授权与分发。
- Skill 详情可发起用户组分发。
- 上传版本的真实流程必须等待服务端解析、权限校验、病毒或敏感信息扫描、版本写入后再显示成功；当前 Demo 只读取文件名。

### 3.7 授权与分发

**Agent 选择**

- 仅展示当前 Owner 可治理的 Agent。
- 全域 Agent 使用 `"*": "allow"` 时展示全域说明，不展示个人库扇出。
- 受限 Agent 展示用户组、绑定真值、Skill 可达性和任务台账。

**用户组管理**

1. 手工输入工号或上传 CSV。
2. 选择增量添加或覆盖名单。
3. 工号统一转大写并去重，格式为 `E` 加数字。
4. 存在无效行时默认阻断；Owner 可显式选择忽略无效行。
5. 预览新增、移除和最终人数。
6. 二次确认后提交。
7. Owner 自动保留；Owner 不能把 Agent 改成全域或组织域，只能提交明确工号列表。
8. 新增成员后，公共 Skill 直接可用；个人分发 Skill 标记为缺装，不自动扇出。

**Skill 可达性**

- 每个 Skill 来自当前 Agent 文档的 allow 列表。
- 展示提供方式、当前版本、SHA、成员覆盖、待处理人数。
- RD 公共 Skill 只展示全域说明，不提供个人库分发。
- 个人库分发和同名个人版优先 Skill 提供“向用户组分发”。
- “同步最新状态”重新采集用户组成员、个人库版本和公共快照状态。

**分发向导**

1. **选择范围**：仅缺装、仅旧版、全部成员。
2. **成员预览**：展示目标成员、当前状态、目标版本和自动排除原因。
3. **确认分发**：展示归档与覆盖风险，二次确认。
4. **结果回执**：展示任务号、成功、跳过、失败以及“文件已更新，运行时等待重启”。

**任务台账**

- 展示 Skill、Agent、任务号、范围、成功、跳过和时间。
- 展开任务查看归档、写入和运行时状态。
- 真实实现应支持任务轮询和逐成员回执，不应沿用 Demo 的固定延时完成方式。

### 3.8 Agent 工作室

- 编辑 OpenCode Markdown 文档，切换编辑和预览。
- 技能许可开关同步修改 frontmatter。
- 保存草稿后才能发布；文档变化后必须重新校验。
- 校验至少覆盖必需结构、技能许可、路由、证据编号和敏感信息。
- 导出文档。
- 发布前再次提示：个人 Agent 发布不触发用户组扇出。
- 版本轨道支持回到最近保存草稿或线上版本；真实实现必须防止静默覆盖未保存修改。

### 3.9 夜间观测

- 展示运行时间、会话、偏好候选、Skill 修订和 Agent 草稿摘要。
- 展开各环节查看输入依赖、输出、写入策略和运行标识。
- 异常节点可定位，复验失败的候选不得进入 Owner 裁决队列。
- 错误分型区分未修复、重试恢复、环境或输入问题。
- 导出运行报告；原始日志需要独立权限和脱敏接口。

## 4. 真实接口通用约定

### 4.1 基础约定

- 建议基础路径：`/api/v1`。
- 登录优先复用公司 SSO／网关会话；前端不得通过请求体指定当前 Owner 身份。
- 后端从登录态得到 `employeeId`，并逐个接口校验资产 Owner 或授权管理员权限。
- JSON 使用 UTF-8；文件上传使用 `multipart/form-data`。
- 时间使用 ISO 8601，例如 `2026-12-10T06:30:00+08:00`；显示格式由前端处理。
- 列表接口统一分页：`page`、`pageSize`，响应包含 `items`、`total`、`page`、`pageSize`。
- ID、工号、版本号、SHA 均使用字符串。
- 所有写接口支持 `Idempotency-Key` 请求头；用户组和分发还需要预览令牌。
- 文档、资产说明等并发写使用 `baseVersion` 或 `If-Match`，避免后提交覆盖先提交。

### 4.2 统一错误体

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "当前版本已变化，请刷新后重试",
    "requestId": "req_01J...",
    "details": {
      "currentVersion": "v3.1.3",
      "submittedBaseVersion": "v3.1.2"
    }
  }
}
```

前端记录 `requestId`，展示可理解的 `message`，不要向用户暴露堆栈、内部路径或敏感配置。

## 5. 接口总表

| 模块 | 方法与路径 | 用途 |
|---|---|---|
| 初始化 | `GET /bootstrap` | 当前用户、待处理数量、系统状态和可选首页摘要 |
| 搜索 | `GET /search?q=&types=candidate,asset` | 全局搜索 |
| 候选 | `GET /candidates` | 类型、状态、关键字分页查询 |
| 候选 | `GET /candidates/{candidateId}` | 候选详情、证据、差异和版本 |
| 候选 | `POST /candidates` | 创建手动迭代 |
| 候选 | `POST /candidates/{candidateId}/decision` | 采纳或关闭 |
| 资产 | `GET /assets` | Owner 资产列表 |
| 资产 | `GET /assets/{assetId}` | 资产详情 |
| 资产 | `PATCH /assets/{assetId}` | 修改说明 |
| 资产 | `GET /assets/{assetId}/versions` | 版本历史 |
| 资产 | `POST /assets/{assetId}/versions` | 上传新版本 |
| 资产 | `GET /assets/{assetId}/usage-signals` | 使用与错误归因 |
| 记忆 | `GET /memories` | 记忆列表 |
| 记忆 | `POST /memories` | 新增并生效 |
| 记忆 | `PATCH /memories/{memoryId}` | 编辑、启停 |
| 记忆 | `GET /memory-document` | 获取生成的 MEMORY.md |
| 记忆 | `PUT /me/memory-setting` | 全局记忆开关 |
| 夜间 | `GET /night-runs/latest` | 最近一次运行摘要 |
| 夜间 | `GET /night-runs/{runId}/tasks` | 环节列表与输入输出 |
| 夜间 | `GET /night-runs/{runId}/report` | 下载报告 |
| Agent | `GET /agents?owner=me` | 当前 Owner 可治理 Agent |
| Agent | `GET /agents/{agentId}/document` | 获取文档、草稿和版本 |
| Agent | `PUT /agents/{agentId}/document` | 保存草稿 |
| Agent | `POST /agents/{agentId}/validate` | 服务端校验 |
| Agent | `POST /agents/{agentId}/publish` | 发布指定草稿 |
| 授权 | `GET /agents/{agentId}/distribution` | 授权、文档真值、Skill 矩阵和最近任务 |
| 授权 | `POST /agents/{agentId}/access-group/preview` | 用户组变化预检 |
| 授权 | `PUT /agents/{agentId}/access-group` | 确认用户组变化 |
| 分发 | `POST /agents/{agentId}/distribution/sync` | 重新采集状态 |
| 分发 | `POST /agents/{agentId}/skills/{skillId}/fanout/preview` | 分发预检 |
| 分发 | `POST /agents/{agentId}/skills/{skillId}/fanout` | 创建分发任务 |
| 分发 | `GET /agents/{agentId}/fanout-tasks` | 分发任务列表 |
| 分发 | `GET /fanout-tasks/{taskId}` | 任务汇总 |
| 分发 | `GET /fanout-tasks/{taskId}/receipts` | 逐成员回执 |
| 日志 | `GET /night-runs/{runId}/tasks/{taskKey}/logs` | 权限受控的脱敏日志 |

## 6. 关键接口契约

### 6.1 初始化与全局搜索

`GET /api/v1/bootstrap` 建议返回：

```json
{
  "currentUser": {
    "employeeId": "E925085",
    "name": "林默",
    "roles": ["asset_owner"]
  },
  "pendingCandidates": 5,
  "engine": {
    "status": "healthy",
    "lastRunId": "night_20261210",
    "nextRunAt": "2026-12-11T02:00:00+08:00"
  },
  "demoMode": false
}
```

全局搜索至少返回 `id`、`type`、`title`、`subtitle`、`route`。路由由后端按资源类型生成或由前端映射，不允许返回任意外部跳转 URL。

### 6.2 候选创建与裁决

创建手动迭代：

```http
POST /api/v1/candidates
Content-Type: application/json
Idempotency-Key: 8f14... 
```

```json
{
  "assetId": "a3",
  "summary": "查询失败时缺少可恢复提示",
  "proposedContent": "空参数先列出缺失项，超时保留上下文并给出恢复建议",
  "acceptanceCriteria": "覆盖空参数和超时两类测试"
}
```

裁决：

```json
{
  "decision": "accepted",
  "editedSummary": "保留术语原文，并在交付中列出待确认项",
  "editedProposedContent": null,
  "baseSnapshotId": "snap_20261210_0200",
  "confirmation": true
}
```

`decision` 仅允许 `accepted`、`dismissed`。成功响应应包含更新后的候选和后续资源，例如 `memoryId`、`agentDraftId` 或 `reviewTaskId`。若输入快照已漂移，返回 `409 VERSION_CONFLICT`，不得直接写入。

### 6.3 资产和版本上传

资产编辑请求：

```json
{
  "description": "面向不同读者重写技术资料并保留证据",
  "baseVersion": "v3.1.2"
}
```

上传建议分两步：

1. `POST /assets/{assetId}/versions` 上传包，返回 `uploadId`、解析结果、文件清单、校验结果和新版本号。
2. 前端展示校验结果，用户确认后调用 `POST /assets/{assetId}/versions/{versionId}/confirm`。

如果平台希望单接口完成，也必须在响应成功后才能显示“版本已创建”。文件限制建议包括单包不超过 10 MB、允许的路径和扩展名、禁止路径穿越、敏感信息扫描及 Owner 权限校验。

### 6.4 记忆

新增记忆：

```json
{
  "text": "交付数据分析结果时，优先给出结论，再补充口径。",
  "kind": "偏好",
  "scope": {
    "type": "all_owned_agents"
  },
  "active": true
}
```

编辑和启停统一使用 `PATCH /memories/{memoryId}`，请求只携带变化字段和 `baseUpdatedAt`。全局开关使用：

```json
{
  "enabled": true
}
```

`MEMORY.md` 应由后端根据生效记忆生成，并返回 `document`、`generatedAt`、`sourceRevision`，避免前端静态拼接与 Agent 实际读取内容不一致。

### 6.5 Agent 文档、校验与发布

文档响应至少包含：

```json
{
  "agentId": "personal-agent-E925085",
  "document": "---\ndescription: ...\n---\n",
  "draftRevision": 18,
  "publishedRevision": 16,
  "version": "v5",
  "updatedAt": "2026-12-10T08:42:00+08:00",
  "readOnly": false
}
```

保存草稿携带 `document` 和 `baseDraftRevision`。校验接口必须在服务端重新解析 frontmatter、路由和证据，不接受前端传入“20 项已通过”作为事实。

发布请求：

```json
{
  "draftRevision": 18,
  "validationId": "val_01J...",
  "confirmation": true
}
```

发布个人 Agent 不创建分发任务。受限 RD Agent 发布后，前端再引导用户进入可达性检查，由用户单独发起 Skill 分发。

### 6.6 授权与分发总览

`GET /api/v1/agents/{agentId}/distribution` 建议响应：

```json
{
  "agent": {
    "id": "rd-research-copilot",
    "name": "rd-research-copilot",
    "description": "研发知识检索与文档交付助手",
    "version": "v5.2.0",
    "sha": "c69d2a14",
    "restricted": true,
    "groupName": "研发知识协作组",
    "ownerEmployeeId": "E925085"
  },
  "permissionDocument": "permission:\n  skill:\n    \"*\": \"deny\"\n    \"common-data-query\": \"allow\"\n",
  "allowedUsers": ["E925085", "E920031"],
  "skills": [],
  "recentTasks": [],
  "collectedAt": "2026-12-10T11:48:00+08:00"
}
```

`skills` 必须由服务端解析当前 Agent 文档得到，前端不得自行增删绑定关系。

Skill 提供方式：

| 值 | 含义 | 是否允许个人库分发 |
|---|---|---|
| `public` | RD 公共快照全域可用 | 否 |
| `personal_dist` | RD 无同名公共 Skill，需要推送个人库 | 是 |
| `shadow_public` | RD 有同名公共版，但目标成员使用个人库这份 | 是 |

成员状态：

| 值 | 含义 | 默认分发范围 |
|---|---|---|
| `current` | 已是目标版本 | 仅全部成员校准可选 |
| `missing` | 个人库未安装 | 仅缺装、全部 |
| `outdated` | 已有旧版本 | 仅旧版、全部 |
| `modified` | 存在个人修改版 | 仅旧版、全部；覆盖前必须归档 |
| `uncollectable` | 状态不可采集 | 自动排除 |

### 6.7 用户组预览与确认

预检请求：

```json
{
  "mode": "merge",
  "employeeIds": ["E925085", "E920031", "E930001"],
  "ignoredInvalidValues": ["BAD-ID"],
  "baseRevision": 12
}
```

预检响应：

```json
{
  "previewToken": "grp_preview_01J...",
  "expiresAt": "2026-12-10T12:05:00+08:00",
  "effectiveUsers": ["E925085", "E920031", "E930001"],
  "addedUsers": ["E930001"],
  "removedUsers": [],
  "invalidValues": ["BAD-ID"],
  "ownerRetained": true,
  "autoDistribution": false,
  "revision": 12
}
```

确认请求：

```json
{
  "previewToken": "grp_preview_01J...",
  "confirmation": true
}
```

服务端必须重新校验预览令牌、用户组版本、Owner 权限和工号有效性。覆盖名单不会删除被移除成员的个人 Skill；新增成员也不触发自动分发。

### 6.8 状态同步

`POST /agents/{agentId}/distribution/sync` 返回 `202 Accepted` 和采集任务，或采集完成后的最新 `collectedAt`。前端在同步期间禁用重复同步，并在完成后重新获取 distribution 总览。

采集是只读操作。不可采集成员必须保留明确状态，不能按“缺装”处理，更不能直接写入。

### 6.9 分发预检

请求：

```json
{
  "scope": "missing",
  "targetVersion": "v3.1.2",
  "targetSha": "7392cbd7",
  "groupRevision": 13,
  "confirmationText": null
}
```

响应：

```json
{
  "previewToken": "fanout_preview_01J...",
  "expiresAt": "2026-12-10T12:05:00+08:00",
  "agentId": "rd-research-copilot",
  "skill": {
    "id": "dist-tech-doc",
    "name": "tech-doc-didactic-rewriter",
    "version": "v3.1.2",
    "sha": "7392cbd7",
    "sizeBytes": 333824,
    "mode": "personal_dist"
  },
  "scope": "missing",
  "targets": [
    {
      "employeeId": "E920031",
      "name": "陈晨",
      "state": "missing",
      "currentVersion": null,
      "targetVersion": "v3.1.2"
    }
  ],
  "exclusions": [
    {
      "employeeId": "E925085",
      "name": "林默",
      "reason": "owner_fixed"
    },
    {
      "employeeId": "E922014",
      "name": "韩一",
      "reason": "uncollectable"
    }
  ],
  "warnings": [
    "覆盖前逐成员归档，归档失败自动跳过",
    "文件更新后需要新会话或实例重启才能生效"
  ],
  "collectedAt": "2026-12-10T11:50:00+08:00"
}
```

同名公共版模式下必须额外返回明确警告：“RD 公共版保持不变；目标成员将使用个人库这份”。

### 6.10 创建分发任务与回执

请求：

```http
POST /api/v1/agents/rd-research-copilot/skills/dist-tech-doc/fanout
Idempotency-Key: 2b33...
```

```json
{
  "previewToken": "fanout_preview_01J...",
  "confirmation": true
}
```

响应使用 `202 Accepted`：

```json
{
  "task": {
    "id": "FN-20261210-019",
    "status": "queued",
    "success": 0,
    "skipped": 0,
    "failed": 0,
    "createdAt": "2026-12-10T11:52:00+08:00"
  }
}
```

任务查询：

```json
{
  "id": "FN-20261210-019",
  "agentId": "rd-research-copilot",
  "skillId": "dist-tech-doc",
  "skillName": "tech-doc-didactic-rewriter",
  "scope": "missing",
  "status": "completed",
  "success": 1,
  "skipped": 1,
  "failed": 0,
  "runtimeStatus": "pending_restart",
  "startedAt": "2026-12-10T11:52:01+08:00",
  "finishedAt": "2026-12-10T11:52:09+08:00"
}
```

逐成员回执：

```json
{
  "items": [
    {
      "employeeId": "E920031",
      "result": "success",
      "stage": "write",
      "archiveId": "arc_01J...",
      "fromVersion": null,
      "toVersion": "v3.1.2",
      "runtimeStatus": "pending_restart",
      "message": "个人库文件已更新"
    },
    {
      "employeeId": "E922014",
      "result": "skipped",
      "stage": "collect",
      "archiveId": null,
      "message": "状态不可采集，未执行写入"
    }
  ]
}
```

建议任务状态为 `queued`、`running`、`completed`、`attention`、`failed`。当前前端只有 `running`、`completed`、`attention` 三种展示样式，接入时可将 `queued` 映射到 `running`，将 `failed` 映射到 `attention`，或扩展 `DistributionTask` 类型增加独立样式。

## 7. 当前 Mock 动作到真实接口的替换表

| `src/store.tsx` 动作／状态 | 当前行为 | 真实接口替换点 |
|---|---|---|
| `candidates` | 本地数组 | `GET /candidates`，按筛选条件查询 |
| `activeCandidate` | 本地候选 ID | `GET /candidates/{id}` 获取完整详情 |
| `decideCandidate` | 450ms 后修改本地状态 | `POST /candidates/{id}/decision` |
| `createManualIteration` | 创建本地候选 | `POST /candidates` |
| `assets` | 本地数组 | `GET /assets` |
| `updateAsset` | 修改本地说明 | `PATCH /assets/{id}` |
| `memories` | 本地数组 | `GET /memories` |
| `addMemory` | 本地新增 | `POST /memories` |
| `updateMemory` | 本地编辑 | `PATCH /memories/{id}` |
| `toggleMemory` | 本地启停 | `PATCH /memories/{id}` |
| `distributionSkills` | 共享演示矩阵 | `GET /agents/{agentId}/distribution` |
| `allowedUsers` | 单组本地数组 | 按 `agentId` 获取，不跨 Agent 共用 |
| `updateAllowedUsers` | 直接替换本地名单 | 先 preview，再 `PUT /access-group` |
| `openFanout` | 打开本地弹窗 | 先拉最新 Skill 上下文，再请求 fanout preview |
| `completeFanout` | 900ms 后全部成功 | 创建任务并轮询 `GET /fanout-tasks/{id}` |
| `distributionTasks` | 本地台账 | `GET /agents/{agentId}/fanout-tasks` |
| Agent 文档保存 | 本地 `savedDocument` | `PUT /agents/{agentId}/document` |
| Agent 校验 | 前端字符串检查 | `POST /agents/{agentId}/validate` |
| Agent 发布 | 本地状态 | `POST /agents/{agentId}/publish` |

## 8. 前端适配建议

建议新增 API 层，而不是在页面组件中散落 `fetch`：

```text
src/
  api/
    client.ts          # fetch 封装、错误、超时、requestId、幂等键
    candidates.ts
    assets.ts
    memories.ts
    agents.ts
    distribution.ts
    contracts.ts       # 与服务端契约一致的 DTO
  store.tsx            # 保留页面共享状态，动作改为调用 API
  data.ts              # 仅 demoMode 使用
  distribution-data.ts # 仅 demoMode 使用
```

推荐顺序：

1. **P0：授权与分发**：按 `agentId` 隔离数据，完成用户组预览、分发预检、异步任务和逐成员回执。
2. **P1：候选、记忆、资产**：替换 Owner 高频写操作和并发校验。
3. **P1：Agent 工作室**：草稿版本、服务端校验和发布。
4. **P2：总览与夜间观测**：接入聚合统计、运行报告和日志权限。
5. 保留显式 `demoMode` 开关；生产环境默认关闭 Mock，接口失败时不得无提示回退到假数据。

所有页面需要补齐四种状态：首次加载、空数据、可重试错误、正常数据。写操作期间禁用重复提交，成功后以服务端返回数据更新页面。

## 9. 状态码与页面处理建议

| 状态码 | 场景 | 页面处理 |
|---|---|---|
| `400` | 请求格式错误 | 显示字段错误，保留用户输入 |
| `401` | 登录失效 | 跳转 SSO，不静默使用演示身份 |
| `403` | 非 Owner 或无权分发 | 禁用操作并说明权限，不重试 |
| `404` | 资产或任务不存在 | 返回列表并刷新 |
| `409` | 用户组、文档或快照版本冲突 | 提示刷新，展示版本差异 |
| `410` | 预览令牌过期 | 重新执行预检，不允许继续确认 |
| `412` | `If-Match` 失败 | 保留本地草稿，由用户决定合并 |
| `422` | 工号、文档或包校验失败 | 展示逐项校验结果 |
| `429` | 请求或同步过于频繁 | 遵守 `Retry-After`，禁止紧密重试 |
| `500/502/503` | 服务异常 | 显示 requestId 和重试入口，保留输入 |

## 10. 安全、隐私与审计要求

- 后端校验 Owner，不信任前端传入的 Owner、用户组范围或目标版本。
- 分发确认时必须重新校验 Agent 用户组、Skill 模式、目标 SHA 和预览快照。
- 用户组只能提交明确工号；前端正则只是体验校验，后端仍需校验目录中是否存在该员工。
- 归档成功后才能覆盖；归档失败只跳过对应成员，并记录原因。
- 任务台账和成员回执只反映真实执行结果，禁止前端预填“全部成功”。
- 原始会话和日志默认脱敏，按权限单独访问；候选列表优先使用工具级元数据和摘要。
- 不在记忆中保存密钥、敏感路径、个人敏感值或会话全文。
- 导出文件按权限生成，避免把其他用户组成员清单或个人信息暴露给非授权人员。
- 所有写操作记录操作者、时间、请求 ID、输入版本、目标版本和结果。

## 11. 联调验收清单

### 用户组

- [ ] 两个受限 Agent 的用户组和任务完全隔离。
- [ ] 全域 Agent 不出现个人库分发入口。
- [ ] 无效工号默认阻断，忽略无效行有明确确认。
- [ ] 增量与覆盖预览准确，Owner 永远保留。
- [ ] 新增成员的公共 Skill 为可用，个人 Skill 为缺装。
- [ ] 用户组变化不自动创建分发任务。

### Skill 分发

- [ ] 仅缺装、仅旧版、全部成员的预览人数正确。
- [ ] Owner 固定版本与不可采集成员被排除。
- [ ] 同名公共版保持不变，成员个人版提示准确。
- [ ] 归档失败安全跳过，其他成员可继续。
- [ ] 重复点击和请求重试不会创建重复任务。
- [ ] 预览过期、用户组变化、版本变化会阻断确认。
- [ ] 回执人数与逐成员结果一致，任务完成后覆盖状态刷新。
- [ ] 文件更新和运行时待重启分别展示。

### 其他模块

- [ ] 候选采纳有二次确认、快照校验和审计记录。
- [ ] 记忆单条开关与全局开关互不错误覆盖。
- [ ] Agent 文档修改后必须重新校验，冲突不丢草稿。
- [ ] 上传版本只有服务端确认后才显示成功。
- [ ] 夜间复验失败候选不会进入可采纳队列。

## 12. 内网部署

源码包不含 `node_modules`、本机缓存或预构建 `dist`。请使用包内 `README.md` 的内网 Linux 安装、构建和 Nginx SPA 配置说明。前端无外部字体、图片或 CDN 运行时依赖，构建后静态资源可在内网独立运行。
