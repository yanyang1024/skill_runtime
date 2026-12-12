# 页面交互与 Mock API 内网适配说明

本文面向将当前前端 Mock 替换为内网真实服务的开发者。路由、数据类型和交互以现有源码为准；**当前仓库没有真实后端**，下文的 REST 地址是建议适配契约，不是已上线接口。

## 1. 页面与主要交互

全局侧栏按角色显示入口；顶栏支持资产/候选搜索、通知和演示身份切换。无权限路由由 `RoleGate` 拦截，不能只依赖导航隐藏。

| 页面 | 路由 | 主要交互与数据边界 |
| --- | --- | --- |
| 星轨总览 | `/` | 待处理/通知 Tab、通知确认、候选卡片与详情、夜间环节跳转、资产入口；候选只在确认后进入下一流程。 |
| 迭代中心 | `/iterations` | 类型/状态/关键词筛选，队列与看板切换，新建手动迭代；候选详情查看 diff、证据和版本，可修改摘要后采纳或关闭。 |
| 记忆与文档 | `/memory` | 记忆筛选、新增、编辑、启停，候选确认，记忆总开关，JSON/Markdown/`MEMORY.md` 本地下载；仅当前工号可见记忆。 |
| 资产中心 | `/assets` | 类型与关键词筛选，打开资产抽屉；详情含**概览、正文、版本、使用信号、变更审计**五个 Tab，可进入迭代或分发流程。 |
| 授权与分发 | `/distribution` | 选择 Agent，手工/CSV 编辑用户组，增量或覆盖并二次确认；Skill 按缺装/旧版/全部成员预览后分发，查看任务结果。 |
| Agent 工作室 | `/agent-studio` | 个人 Agent 编辑/预览、按工号保存草稿、技能许可同步到 frontmatter、校验、演示发布、文档导出。这里的草稿独立于资产正文 Mock Store。 |
| 使用情况 | `/usage` | 当前角色可见资产的调用次数和未修复错误，只读。 |
| 夜间观测 | `/night` | 展开主链环节、查看异常归因、跳转候选、导出运行报告；原始日志按钮仅提示未连接。 |

### 四角色边界

- **User（普通用户）**：读写本人个人记忆、个人资产和个人 Agent；不能进入迭代治理、分发或他人 RD/个人资产。
- **Owner（资产 Owner）**：管理本人个人与 RD 资产，个人正文直接发布，RD 正文送审；可创建迭代和管理分发，但不能代替 Admin 审核。
- **Admin（平台管理员）**：可见全部资产，审核 RD 待审版本；直写正文或执行回退时必须填写非空原因，成功后才生成新版本。
- **Leader（领导）**：只读查看 RD 资产正文、版本、diff、下载、审计及使用视图；无记忆、候选、编辑、送审、审核、直写、回退或分发权限。

## 2. 本阶段资产正文闭环

### 编辑 → 草稿 → 校验 → 预览 → 写入

1. **编辑**：第一次真实修改才创建草稿，键为 `employeeId + assetId`。自动编辑使用 `saved=false`，只更新当前工号草稿，不生成版本，也不刷草稿审计。
2. **显式保存**：`saved=true` 更新 `savedContent`；成功后追加 `draft` 审计。正文 Tab 的“保存草稿”不产生版本。
3. **校验**：对最新正文执行 frontmatter、正文结构、Skill/Agent 必需章节和敏感值检查，保存 `AssetValidation` 与 `contentHash`；正文改变后旧校验失效。
4. **写入预览**：固定 `baseVersionId`、当前版本、目标 patch、正文、校验和逐行 diff。Admin 直写/回退在此填写原因。原因在保存失败、校验失败、冲突、权限错误、未找到和重试时保留；资产或身份切换会清理。
5. **提交前复核**：再次显式保存并校验。预览过期、基础版本变化、正文变化、校验失效、权限丢失或来源失效时禁止确认；保留原因不代表旧预览仍可写。
6. **写入动作**：个人资产由 User/Owner 发布；Owner 的 RD 资产创建待审版本；Admin 直写立即发布。发布和直写保证每个资产只有一个 `current`，RD 送审不改变当前版本。

### 审核、回退、diff、下载与审计

- **审核**：Admin 可批准或驳回；驳回必须填写非空原因。批准要求待审版本的 `parentId` 仍是当前版本，重复处理返回 `already_decided`，过期批准返回 `conflict`。
- **回退**：只能从 `superseded` 或 `rejected` 版本创建。以当前版本为 parent 生成**新的 patch 版本**，正文必须等于来源版本；不改写、删除或复活历史记录。Admin 回退直接生效，其他可写角色按 RD 流程送审。
- **版本 diff**：任意选择两个真实版本，在前端按行计算新增、删除和保留行；审核 diff 以待审版本的 parent 为基准。
- **下载**：正文和版本下载由浏览器 Blob 生成，内容逐字来自所选记录，不代表已接入远端文件服务。
- **审计**：显式草稿保存、提交、批准、驳回、直写、回退写入对应事件。已授权操作的校验、冲突、重复处理、缺少原因等失败写入 `failure`，并复用本次 `requestId`；失败不得改变版本链。不可见或越权调用不得借失败审计写入他人资产，也不得泄露提交正文；所有返回状态仍按最新 principal 过滤。

## 3. Mock Store 与建议 REST API 对照

真实返回结构优先复用 `src/types.ts`、`src/domain/assetContent.ts` 和 `src/domain/assetWorkflow.ts` 中的 `Asset`、`AssetVersion`、`AssetDraft`、`AssetValidation`、`AssetAudit`、`AssetWriteResult`。路径可随内网网关加统一前缀。

| 现有 Mock / 页面入口 | 建议真实接口 | 适配说明 |
| --- | --- | --- |
| `assets`、`assetItems` | `GET /api/assets`、`GET /api/assets/{assetId}` | 列表按服务端 principal 过滤；摘要、版本、SHA 由当前版本投影。 |
| `assetVersions` | `GET /api/assets/{assetId}/versions` | 返回完整版本链；单版本正文可用 `GET /api/versions/{versionId}`。 |
| `assetDrafts` | `GET /api/assets/{assetId}/draft` | 服务端按 SSO 工号与资产读取，不能由客户端任意指定他人工号。 |
| `saveAssetDraft` | `PUT /api/assets/{assetId}/draft` | 提交 `content`、`saved`、`baseVersionId`、`requestId`；返回 `AssetDraft`。 |
| `rebaseAssetDraft` | `POST /api/assets/{assetId}/draft/rebase` | 保留本地正文，把草稿基础版本更新为服务端当前版本，并清空旧校验。 |
| `validateAssetDraft` | `POST /api/assets/{assetId}/validate` | 提交正文和 `baseVersionId`，返回 `AssetValidation`；服务端必须重新校验。 |
| `submitAssetContent`（`source: 'content'`） | `POST /api/assets/{assetId}/submit` | 提交 `content`、`baseVersionId`、`summary`、`directReason`、`requestId`；返回 `AssetWriteResult`。 |
| `submitAssetContent`（`source: 'restore'`） | `POST /api/assets/{assetId}/restore` | 额外提交 `restoreSourceVersionId`；服务端核对来源状态、资产归属和正文一致性。 |
| `reviewAsset` | `POST /api/versions/{versionId}/review` | 提交 `decision`、`reason`、`requestId`；在事务中检查 Admin、待审状态和 parent。 |
| `assetAudits` | `GET /api/assets/{assetId}/audits` | 按时间倒序或游标返回；只含调用者可见资产，失败摘要不放正文。 |
| 正文/版本本地下载 | `GET /api/versions/{versionId}/content` | 可返回 Markdown 文本；接入后仍需权限校验，下载不应要求写权限。 |
| `candidates`、`openCandidate` | `GET /api/candidates`、`GET /api/candidates/{candidateId}` | 候选、证据和 diff 均按归属与角色过滤。 |
| `createManualIteration` | `POST /api/candidates` | 提交资产、目标摘要和验收说明；服务端重新判断 Owner 权限。 |
| `decideCandidate` | `POST /api/candidates/{candidateId}/decision` | 提交 `accepted/dismissed` 和修改后摘要；记忆采纳在服务端同事务落库。 |
| `memories` | `GET /api/memories` | 仅返回当前工号记忆。 |
| `addMemory` | `POST /api/memories` | 创建偏好/事实/陷阱及适用范围。 |
| `updateMemory`、`toggleMemory` | `PATCH /api/memories/{memoryId}` | 更新正文或 `active`，服务端校验归属。 |
| 记忆 JSON/Markdown/`MEMORY.md` | `GET /api/memory-document?format=md|json` | 可继续前端生成；若要求跨端一致，应由服务端导出同一快照。 |
| `distributionSkills`、`distributionTasks` | `GET /api/distribution/skills`、`GET /api/distribution/tasks` | 对应成员状态、覆盖范围和任务台账。 |
| `updateAllowedUsers` | `PUT /api/agents/{agentId}/allowed-users` | 提交增量/覆盖后的工号名单及确认信息；授权与 Skill 分发分开处理。 |
| `completeFanout` | `POST /api/distribution-tasks` | 提交 Skill、目标 Agent、范围和成员预览版本；返回任务 ID 与逐成员回执。 |
| 分发页“同步最新状态” | `POST /api/distribution/sync` | 当前为本地计时器；真实同步应由服务端采集 registry/个人库状态。 |
| Agent 工作室本地草稿 | `GET/PUT /api/personal-agent/draft`、`POST /api/personal-agent/validate`、`POST /api/personal-agent/publish` | 当前不在资产 Store 内；接入时应统一草稿、校验、发布和版本口径。 |
| `workbenchItems`、`acknowledgeWorkbench` | `GET /api/workbench/items`、`POST /api/workbench/items/{itemId}/ack` | 确认记录绑定当前工号。 |
| `nightTasks`、使用信号 | `GET /api/night-runs/latest`、`GET /api/usage` | 替代静态运行报告与只读 Mock 指标。 |

## 4. 统一写入契约

- **requestId**：每次写入尝试生成唯一 ID，版本、成功审计和失败审计共用当次 ID。当前 Mock 的每次 Store 调用生成新 ID；失败事件必须复用失败返回值。真实接口可用 `Idempotency-Key` 或请求体字段，重试的复用策略必须与服务端幂等记录一致。
- **时间**：请求与响应统一 ISO 8601 字符串，建议 UTC，例如 `2026-12-12T03:30:00.000Z`；显示时区只由前端格式化。
- **乐观锁**：提交、审核和回退都读取最新状态。`baseVersionId` 必须等于当前版本；审核批准要求 `target.parentId === current.id`。冲突返回 `conflict`，不得静默覆盖。
- **错误码映射**：`permission → 403`（不可见资源也可返回 404 防探测）、`not_found → 404`、`conflict → 409`、`validation → 422`、`reason_required → 422`、`already_decided → 409`。适配器把 HTTP 错误规范化为现有 `AssetWriteResult`。
- **版本不变式**：同一资产最多一个 `current`；发布/批准/直写在一个事务内把旧当前版本转为 `superseded`。`revision`、版本 ID 和实际 patch 应由服务端统一分配。
- **回退不变式**：回退始终新增版本，`parentId` 指向操作时当前版本，`restoreSourceVersionId` 指向历史来源；不得修改来源正文或历史状态。
- **草稿键**：数据库唯一键至少包含 `(employee_id, asset_id)`。正文、已保存快照、基础版本和校验均按该键隔离。
- **失败安全**：先鉴权再生成失败审计；不可见/越权请求不追加他人资产审计。失败摘要不写正文，响应中的版本和审计再次按当前 principal 过滤。

## 5. 替换 Mock 的最小接入顺序

1. **先建 API 适配层**：保持上述 TypeScript 类型，将 HTTP 状态码、错误体和分页结果转换为现有领域类型，避免把网关字段散落到组件。
2. **替换 Store 数据源**：用真实 assets、versions、drafts、audits 查询替换初始化和内存 ref。网络方法通常需要把 `AppContextValue` 的同步写接口改为 `Promise`，并在现有 `busy/failure/receipt` 路径中 `await`，不能只把函数改成异步而不改调用方。
3. **接入真实身份**：生产环境用 SSO principal 替代演示角色切换。前端角色仅用于展示，所有可见性、归属和写权限必须由服务端重算。
4. **接通写入事务**：草稿与审计、版本与审计、审核与当前版本切换、回退与版本链必须在服务端事务中完成；唯一当前版本和草稿键应有数据库约束。
5. **最后替换周边 Mock**：候选、记忆、分发、Agent 工作室、通知、夜间报告和使用指标按对照表逐项接入，保留现有只读/确认交互与错误提示。

真实 **SSO、ZIP 上传与封装、registry 采集、服务端审核、幂等和并发控制**均需服务端实现，不能由当前前端 Mock 宣称完成。内网依赖安装、离线构建和 Nginx 部署见 [linux-offline-build.md](./linux-offline-build.md)。
