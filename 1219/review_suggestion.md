# A2A Server 实现评审与改进建议

> 评审对象：Python 3.12 + 官方 a2a-sdk 1.4.0 + `opencode run` CLI（内含自建 agent 与 ONES MCP）的 A2A 服务端
> 协议基线：A2A Specification v1.0.0 / v1.0.1（权威定义 `specification/a2a.proto`）
> 评审日期：2026-12-19
> 总体结论：架构分层正确（厚 SDK 薄自研），协议面继承 SDK 合规性；风险集中在执行层（子进程生命周期）、多轮语义、并发持久化与错误语义。

---

## 风险总览

| 优先级 | 风险 | 影响 | 建议章节 |
|---|---|---|---|
| P0 | 多轮对话 / `INPUT_REQUIRED` 续跑语义断裂 | 规范级功能缺失，客户端续聊拿到无上下文回答 | §1 |
| P0 | CancelTask 不杀子进程 / 状态被覆写 | 任务"已取消"但仍在消耗模型与 ONES 配额 | §2 |
| P1 | 子进程冷启动 × 阻塞语义导致延迟放大 | 同步客户端超时、体验差 | §3 |
| P1 | JSON 任务存储并发写冲突、重启残留脏状态 | 任务状态丢失 / 永久 WORKING | §4 |
| P1 | 错误语义：越权访问泄露任务存在性 | 信息泄露，违反规范 MUST NOT | §5 |
| P2 | 事件流映射语义不纯（产出混入 Message） | 客户端解析歧义，违反规范 SHOULD NOT | §6 |
| P2 | 提示注入面：远程输入直达持有写权限的 agent | ONES 数据被越权写入 | §7 |
| P2 | 规模扩展瓶颈 | 水平扩展受阻 | §8 |

---

## §1（P0）多轮对话与 INPUT_REQUIRED：历史重放方案

### 问题

`opencode run --pure` 每次冷启动，opencode 侧会话状态不延续。而 A2A 的 `INPUT_REQUIRED` / `AUTH_REQUIRED` 中断语义要求：客户端携带同一 `taskId` + `contextId` 再次 SendMessage 时，agent 能基于既有上下文继续。若续跑时只转发最新一条消息，agent 会丢失全部前文。

### 建议

**1. 续跑时完整重放历史。** 从 TaskStore 取出该 task 的 `history`（客户端消息 + agent 状态消息），按时间序拼进 prompt 头部，再附最新用户消息：

```python
def build_prompt_with_history(task: Task, new_message: Message) -> str:
    lines: list[str] = []
    for msg in task.history or []:
        role = "用户" if msg.role == "ROLE_USER" else "助手"
        text = "".join(p.text for p in msg.parts if hasattr(p, "text") and p.text)
        if text:
            lines.append(f"[{role}] {text}")
    new_text = "".join(p.text for p in new_message.parts if hasattr(p, "text") and p.text)
    lines.append(f"[用户] {new_text}")
    return "\n\n".join(lines)
```

注意 `historyLength` 语义：它只控制**返回给客户端**的历史条数，不应影响你内部重放的完整性（内部建议全量重放，配合 §8 的长度截断策略防爆 token）。

**2. 中断态入口守卫。** 收到带 `taskId` 的消息时先校验状态机：

- task 不存在 → `TaskNotFoundError`（-32001）
- task 在终态（COMPLETED/FAILED/CANCELED/REJECTED）→ `UnsupportedOperationError`（-32004）
- `contextId` 与 task 上的不一致 → 必须拒绝（规范 MUST）
- 仅在 `INPUT_REQUIRED` / `AUTH_REQUIRED` / 非终态下允许续跑

**3. 验收测试。** 写一个三连测：发起任务 → agent 进入 INPUT_REQUIRED（要求补充项目编号）→ 客户端带同 taskId 补料 → 断言最终 Artifact 内容同时体现了首轮与补充输入。

---

## §2（P0）CancelTask：进程句柄注册表 + 状态覆写守卫

### 问题

CancelTask 只改任务状态而不终止 `opencode run` 子进程，会导致：任务显示已取消但模型调用和 ONES 写入仍在发生；且子进程返回后可能把状态从 CANCELED 覆写为 COMPLETED。

### 建议

**1. 建立进程注册表，取消即杀进程。**

```python
class ProcessRegistry:
    def __init__(self) -> None:
        self._procs: dict[str, asyncio.subprocess.Process] = {}
        self._lock = asyncio.Lock()

    async def register(self, task_id: str, proc: asyncio.subprocess.Process) -> None:
        async with self._lock:
            self._procs[task_id] = proc

    async def kill(self, task_id: str) -> bool:
        async with self._lock:
            proc = self._procs.pop(task_id, None)
        if proc is None or proc.returncode is not None:
            return False
        proc.kill()
        try:
            await asyncio.wait_for(proc.wait(), timeout=5)
        except asyncio.TimeoutError:
            pass  # kill 后 5 秒未退出视为已终止，避免僵尸
        return True

    async def unregister(self, task_id: str) -> None:
        async with self._lock:
            self._procs.pop(task_id, None)
```

在 a2a-sdk 的 CancelTask 路径（自定义 `AgentExecutor.cancel` 或 RequestHandler 钩子）里调用 `registry.kill(task_id)`，再把状态置为 `TASK_STATE_CANCELED`。

**2. 防状态覆写守卫。** 子进程事件循环在每次落状态前先检查终态：

```python
TERMINAL = {"TASK_STATE_COMPLETED", "TASK_STATE_FAILED",
            "TASK_STATE_CANCELED", "TASK_STATE_REJECTED"}

async def set_status_guarded(store: TaskStore, task_id: str, ...):
    current = await store.get(task_id)
    if current and current.status.state in TERMINAL:
        return  # 已被取消/失败，禁止覆写
    await store.update(task_id, ...)
```

**3. 进程组杀法。** Windows 下 `proc.kill()` 只杀父进程；若 opencode 派生孙进程，建议用 `CREATE_NEW_PROCESS_GROUP` 创建 + `taskkill /T /F /PID` 终止（或 Linux 下 `start_new_session=True` + `os.killpg`）。

---

## §3（P1）冷启动延迟：引导客户端走流式/异步路径

### 问题

SDK 默认 `returnImmediately=false`，SendMessage 阻塞至终态。`opencode run` 冷启动（进程拉起 + MCP 握手 + 模型首 token）数秒起步，同步调用方体验差。

### 建议

1. **Agent Card 声明并文档化推荐路径**：`capabilities.streaming: true`，在 `description` 或文档 URL 中明确「长任务请用 SendStreamingMessage 或 SendMessage + returnImmediately=true + GetTask 轮询」。
2. **尊重 `returnImmediately`**：SDK 的 DefaultRequestHandler 已支持，确认你的 Executor 在该标志为 true 时立即以 `TASK_STATE_SUBMITTED`/`WORKING` 返回，后台继续执行。
3. **给子进程加总超时**（防悬挂）：

```python
try:
    async with asyncio.timeout(300):  # 单任务 5 分钟上限，按业务调
        async for line in proc.stdout:
            ...
except TimeoutError:
    await registry.kill(task_id)
    await set_status_guarded(store, task_id, "TASK_STATE_FAILED", ...)
```

4. **压测一次冷启动**：分别测量进程拉起、MCP 握手、首 token 的耗时分布，写进部署文档，作为客户端超时配置依据。

---

## §4（P1）JSON 任务存储：并发安全与重启恢复

### 问题

「读全量-改-写回」的 tasks.json 在并发任务下会丢更新；进程重启后残留的 `TASK_STATE_WORKING` 任务永远"工作中"。

### 建议

**1. 写入串行化 + 原子落盘。**

```python
class JsonTaskStore:
    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = asyncio.Lock()

    async def save(self, task: Task) -> None:
        async with self._lock:           # 读-改-写全程持锁
            data = self._read_all()
            data[task.id] = task_to_dict(task)
            tmp = self._path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False))
            tmp.replace(self._path)      # 原子替换，防半写文件
```

**2. 重启恢复清扫（startup sweep）。** 服务启动时把所有非终态任务置为 FAILED：

```python
async def recover_orphans(store: JsonTaskStore) -> None:
    for task in await store.list_all():
        if task.status.state not in TERMINAL:
            await store.mark_failed(
                task.id,
                reason="server restarted; execution process lost",
            )
```

因为子进程随主进程死亡，恢复语义只能是"失败"，不要假装能续跑。

**3. 替代方案（中期）**：每任务一个文件（`state/tasks/{taskId}.json`）天然避免整文件锁竞争；或直接换 SQLite（标准库 `sqlite3`，WAL 模式），零新增基础设施。

---

## §5（P1）错误语义：越权 = 不存在

### 规范要求

规范 §3.3.2：服务端 **MUST NOT** 区分「不存在」与「无权限」——两者都回 `TaskNotFoundError`（JSON-RPC -32001 / HTTP 404），防止任务 ID 可探测。

### 建议

1. **所有 task 访问路径统一走一个鉴权检查函数**：

```python
async def get_task_visible(store, task_id: str, caller: Principal) -> Task:
    task = await store.get(task_id)
    if task is None or task.metadata.get("owner") != caller.identity:
        raise TaskNotFoundError(message="Task not found")  # 不区分两种原因
    return task
```

GetTask / CancelTask / SubscribeToTask / push 配置方法全部走它，不要出现任何一路径返回 403。

2. **ListTasks 按调用方过滤**：建任务时把 caller 身份写入内部存储（不要写进 wire 的 `metadata`，防泄露），列表时 `WHERE owner = caller`——这是规范 §13.1 的强制要求。

3. **permissions.json 的矩阵映射**：token → scopes（如 `ones:read` / `ones:write` / `a2a:tasks:cancel`），入口校验 scope 决定可调用的方法/技能，实例级归属检查决定可操作的 task。两层分开，互不替代。

4. **验证一次 push 能力错误**：若 `capabilities.pushNotifications` 未声明 true，调 push 配置方法必须回 `PushNotificationNotSupportedError`（-32003），联调时断言一次。

---

## §6（P2）事件流映射：产出归 Artifact，沟通归 Message

### 规范红线

- "Messages SHOULD NOT be used to deliver task outputs"——最终交付物必须落成 Artifact。
- SubscribeToTask 的流**首帧必须是当前 Task 对象**，之后才允许 status/artifact 事件（防 GetTask 与订阅之间的信息丢失）。
- 流在任务到达终态时关闭；v1 没有 `final` 字段，不要自行添加。

### 建议映射表（opencode JSON 事件 → A2A 事件）

| opencode 事件 | A2A 事件 | 说明 |
|---|---|---|
| 思考/进度类 text（"正在查询…"） | `TaskStatusUpdateEvent`（status.message） | 过程性沟通 |
| tool_use（调 ONES MCP） | `TaskStatusUpdateEvent` + metadata 标注工具名 | 可选，供客户端展示进度 |
| 正文 text 增量 | `TaskArtifactUpdateEvent`（同一 `artifactId`，`append: true`） | 产出分片 |
| 正文结束 | `TaskArtifactUpdateEvent`（`lastChunk: true`） | 封片 |
| run 结束 | `TaskStatusUpdateEvent`（终态）后关流 | 终态由协议关流表达 |

```python
# 分片示例
{"artifactUpdate": {
    "taskId": task_id, "contextId": ctx,
    "artifact": {"artifactId": "result", "parts": [{"text": chunk}]},
    "append": True, "lastChunk": False}}
```

注意：服务端发出的 Message 必须带 `contextId`（proto 注释级约束：server message must provide `context_id`，建了 task 才带 `taskId`）。

---

## §7（P2）提示注入：软约束 + 硬约束双层防线

### 问题

远程 A2A 调用方的自然语言原样进入持有 ONES **写入**能力的 agent。`.opencode/agents/ones_a2a.md` 的受限说明是提示词级软约束，可被注入绕过。

### 建议

1. **硬约束下沉到 opencode.json**：对 `ones_a2a` agent 配置工具级 allow-list——只放行 ONES MCP 的查询类工具；写操作（创建/修改工单等）默认禁用，需要写入的走单独的 `ones_a2a_write` agent + 更高权限 scope 的 token。
2. **token 分级**：permissions.json 里 `ones:read` 与 `ones:write` 分开授权，服务端按 caller scope 决定本次子进程注入只读 token 还是读写 token，并选择对应 agent。
3. **入站清洗**：对 Part.text 做长度上限与明显注入模式（"ignore previous instructions" 类）的日志标记（不必硬拦，但留审计痕迹）。
4. **审计日志**：每次子进程调用记录 caller identity、taskId、注入的 token scope、opencode 的 tool_use 清单，供事后追溯。

---

## §8（P2）规模扩展路径（预案，不必现在做）

触发条件：并发任务 >20、需要多实例、或任务时长 >30 分钟。

1. **存储**：tasks.json → SQLite（WAL）→ Postgres；identities/permissions 同理。
2. **执行**：子进程直连 → 任务队列（如 arq/dramatiq + Redis）+ worker 池；子进程并发上限用 `asyncio.Semaphore` 先做限流。
3. **历史重放长度**：当 history 拼 prompt 超过模型上下文 60% 时，先做摘要压缩再重放。
4. **多实例**：届时任务状态已中心化，A2A 层无状态化，前置负载均衡即可；注意 `tenant` 字段可作为多实例路由的天然载体。

---

## 附：落地检查清单

- [ ] 续跑重放 history，三连测通过（§1）
- [ ] 状态机守卫：终态拒绝、contextId 一致性校验（§1）
- [ ] ProcessRegistry：CancelTask 杀进程、防覆写、进程组终止（§2）
- [ ] 子进程总超时 + 冷启动耗时测量文档化（§3）
- [ ] 任务存储加锁 + 原子写 + 重启清扫（§4）
- [ ] 越权访问统一回 TaskNotFound；ListTasks 按 caller 过滤（§5）
- [ ] push 未声明时回 -32003 的联调断言（§5）
- [ ] 事件映射：产出走 Artifact、分片 append/lastChunk、订阅首帧为 Task（§6）
- [ ] opencode.json 工具 allow-list + token 读写分级（§7）
- [ ] 审计日志覆盖 caller/taskId/scope/tool_use（§7）
