# External Sandbox 源码分析：AI Agent 原生的执行边界、交互协议与实现细节

> 研究对象：Prime Radiant 的 `external-sandbox` 项目族。本文基于固定提交的原始源码，分析它为什么不是普通的“Agent 容器”，而是一套把 **Agent 控制面留在宿主、把工具执行面送入 Linux guest** 的可替换执行架构。
>
> 阅读方式：文中“协议要求”“源码实现”和“设计判断”分开表述；代码块均来自对应仓库，省略处用注释标明。本文是静态源码分析，没有在当前 Windows 环境启动 v86、Apple Container 或 QEMU，也不把仓库中的 conformance 测试描述成本机已通过的测试结果。

![External Sandbox 核心架构](assets/external-sandbox-core.png)

## 一、研究范围与结论

### 1.1 源码快照

| 模块 | 固定提交 / 版本 | 本文重点 |
|---|---|---|
| `external-sandbox` | `0681c98a08b2bbdbd9f59fa5bef21c38caccbccf` | revision 1 协议、conformance runner、Claude Code / Codex 接入 |
| `external-sandbox-pi` | `91cfc06408fdf3c235446ee38d42694126e19a73` | Pi 七个工具重定向、guest 文件操作、流式 Bash |
| `external-sandbox-container` | `c4a9412ea3bb2e7890b784f42ff74339d115facb`，Release 0.2.0 | Apple Container、私有 guest channel、代理与凭据策略 |
| `external-sandbox-quicksand` | `5c79da9e3e10aff6352b2062312129fd471ee9c2`，Release 0.2.0 | QEMU VM、virtio-serial、9p、guestfwd |
| `external-sandbox-v86` | `4134917381e7a239ffedf89553724e6dde389141`，Release 0.4.0 | Node.js / TypeScript、v86 WebAssembly、Alpine、网络内存防护 |

项目主页明确将协议、三种实现、共享 UI 和 Pi 扩展拆成独立仓库；客户端以相同 HTTP / WebSocket 协议访问 v86、Apple Container 或 Quicksand 后端。[external-sandbox](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fprime-radiant-inc%2Fexternal-sandbox&text=External%20Sandbox%20provides%20a%20common%20interface%20for%20running%20commands%20and%20working%20with%20files%20inside%20isolated%20Linux%20environments. "citation")

### 1.2 一句话结论

**这套项目的 Agent 原生性，不在于“让模型自己决定是否安全”，而在于把模型产生的工具意图转换成可验证、可流式观察、可取消、可限制资源的远程执行协议，再由 guest、挂载和网络代理强制执行边界。**

它同时解决了两个通常被混在一起的问题：

1. **Agent 如何稳定地使用计算机**：统一工具语义、fresh shell、路径映射、流式输出、stdin、取消、错误和输出截断。
2. **Agent 不应该怎样影响宿主**：独立 Linux guest、显式挂载、默认无网络、最小环境、进程组终止、托管代理和宿主侧凭据替换。

因此，真正值得复用的是一组相互咬合的契约，而不是某个 VM 技术。

---

## 二、核心思想：把“思考”与“产生副作用”拆开

### 2.1 控制面为什么留在宿主

Coding harness 负责模型请求、会话历史、工具 schema、系统提示、重试和 UI。把这些全部塞进 guest 看似省事，实际会带来三个问题：

- guest 需要持有模型密钥和用户配置，扩大敏感信息暴露面；
- 模型循环、执行日志和前端事件流与工作区生命周期耦合，难以恢复；
- 每种 Agent 都要重新解决 UI、持久化和升级问题。

External Sandbox 选择保留成熟 harness，只替换它产生副作用的工具。模型仍在宿主“思考”，但 `bash/read/edit/write/...` 在 guest 中执行。这使安全边界落在确定的系统调用和网络路径上，而不是提示词上。

### 2.2 执行面为什么需要统一协议

如果每个 harness 都直接调用 Docker、QEMU 或 v86，会出现三套路径映射、输出格式和取消逻辑。项目把后端差异压缩到同一个可观察协议之后：

```text
Agent / 扩展
    │ 工具调用
    ▼
POST /exec        —— 有界、一次性、缓冲结果
WS /exec/ws       —— 单命令、双向流式、stdin / cancel
WS /codex         —— 多路进程与文件系统会话
    │
    ▼
v86 / Apple Container / Quicksand QEMU
```

协议明确只定义外部可观察行为，不规定实现语言、内部传输或沙盒技术；revision 1 没有 wire-level 版本协商字段。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=9&text=The%20specification%20describes%20observable%20behavior%20only. "citation")

**设计判断**：这是一种“执行后端作为可替换基础设施”的思路。上层 Agent 不需要知道 guest 是 WebAssembly、容器还是 VM，但仍能通过 `/health` 获知后端、默认 cwd 和挂载事实。

### 2.3 安全不是单一开关，而是五层边界

| 边界 | 项目中的机制 | 不应误解为 |
|---|---|---|
| 命令边界 | guest 内 `/bin/bash -c` 或字面 `argv` | 宿主 shell 过滤所有危险命令 |
| 文件边界 | 显式 ro/rw mount；guest 文件系统 | 可写挂载是虚拟副本 |
| 网络边界 | 默认无网；可选 allow-list proxy | guest 自由配置 HTTP_PROXY 就安全 |
| 凭据边界 | 最小环境、secret 名称剥离、代理侧替换 | 已允许的上游绝不回显秘密 |
| 资源边界 | 超时、输出、并发、队列、VM CPU / 内存 | 已通过完整 DoS 或内核逃逸审计 |

---

## 三、核心交互模式一：发现、路径映射与 fresh shell

### 3.1 先发现环境，再让模型行动

`GET /health` 返回 `backend`、`architecture`、`shell`、`defaultCwd`、`activeCommands` 和 `mounts`；`GET /mounts` 提供同一挂载事实。Mount 同时包含宿主路径、guest 路径、ro/rw 模式和可选路径别名。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=46&text=%60GET%20%2Fhealth%60 "citation")

这不是普通健康检查，而是 Agent 的“环境引导”：

1. 确认 guest 已 ready；
2. 找到默认工作目录；
3. 将宿主 cwd 映射到 guest cwd；
4. 把真实挂载、Linux 环境和 shell 语义写回系统提示；
5. 后续所有路径均以 guest 路径解释。

Pi 扩展在 `connect()` 中完成 health、cwd 映射和 `$HOME` 探测，而不是假定 `/workspace` 永远存在。源码位置：`pi-sandbox-src/src/index.ts:57-70`。[index](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Findex.ts&text=const%20health%20%3D%20await%20client.health()%3B "citation")

### 3.2 fresh shell 是协议语义，不是实现偶然

每次 `POST /exec` 都启动新 shell：guest 文件保留，但 `cd` 和 shell 变量不跨请求保留。协议默认超时 30 秒、最大 300 秒；默认总输出上限 4 MiB、最大 16 MiB；请求体最大 256 KiB；guest agent 最多接收 16 个并发进程。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=89&text=Every%20request%20starts%20a%20fresh%20shell "citation")

这会直接改变 Agent 的使用方式：

```bash
# 错误：依赖上一个工具调用留下的 cd / 变量
cd /mnt/project
npm test

# 正确：把一次任务所需状态放进同一个脚本
cd /mnt/project && npm test
```

Pi 扩展把这一事实明确注入系统提示，避免模型将工具当成持久交互终端。它还在 Bash definition 中关闭 session environment 暴露，防止上层暗示不存在的环境继承。[index](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Findex.ts&text=Each%20bash%20command%20starts%20a%20fresh%20shell "citation")

### 3.3 非零退出不是传输失败

协议把三层结果分开：

- HTTP 200：执行请求成功被处理；
- `exitCode / signal / timedOut / outputLimitExceeded`：程序执行结果；
- HTTP 4xx / 5xx：请求校验、访问拒绝、并发耗尽或后端失败。

所以 `exit 7` 仍是 HTTP 200。对 Agent 而言，这很重要：测试失败是应该被读取和修复的正常结果，而不是网络异常。

---

## 四、核心交互模式二：流式执行是一个小型状态机

### 4.1 为什么需要 `/exec/ws`

缓冲 API 适合短命令，但 coding Agent 经常遇到安装依赖、编译、测试和交互式输入。`/exec/ws` 将一次 WebSocket 连接绑定到一个进程，事件顺序为：

```text
client                         server
  │ start                        │
  │─────────────────────────────▶│
  │ started(processId)           │
  │◀─────────────────────────────│
  │ stdout / stderr(base64)      │  （可持续交错）
  │◀─────────────────────────────│
  │ stdin(id, base64)            │
  │─────────────────────────────▶│
  │ stdin_ack(id)                │
  │◀─────────────────────────────│
  │ stdin_eof / cancel           │
  │─────────────────────────────▶│
  │ exit(...)                    │
  │◀─────────────────────────────│  唯一成功终态
```

关键规则包括：输出使用 canonical base64，stdout 与 stderr 不合并；stdin ID 严格递增；`stdin_ack` 只表示已排队，不表示程序已消费；断连取消进程组；没有 `exit` 的关闭即使 close code 是 1000 也算失败。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=126&text=Each%20connection%20runs%20exactly%20one%20command. "citation")

### 4.2 客户端不是简单转发，而是协议校验器

Pi 的 `SandboxClient` 做了严格 URL 校验、禁止重定向、canonical base64 校验、事件顺序检查、退出状态检查、输出上限和 abort/cancel。它不会把服务端异常解释为空输出。

下面这段实现体现了一个重要的背压选择：一次只发送一个 stdin chunk，等 `stdin_ack` 后才继续，同时接收输出。

```ts
// pi-sandbox-src/src/client.ts:235-246（节选）
const pumpStdin = () => {
  if (settled || !started || inputDone || pendingId !== null || stdin === undefined) return;
  if (offset >= stdin.length) {
    inputDone = true;
    send({ type: "stdin_eof" });
    return;
  }
  const chunk = stdin.subarray(offset, offset + STDIN_CHUNK_BYTES);
  offset += chunk.length;
  pendingId = nextId++;
  send({ type: "stdin", id: pendingId, data: chunk.toString("base64") });
};
```

源码还设置 `maxPayload`、关闭 WebSocket 压缩、不跟随重定向，并在本地 deadline 之外再防一个“不响应的服务端”。[client](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Fclient.ts&text=const%20pumpStdin%20%3D%20()%20%3D%3E%20%7B "citation")

**设计判断**：流式协议的价值不只是“终端字逐字出现”。它把背压、取消、终态和失败语义变成机器可处理的事件，是可靠 Agent 交互的基础。

---

## 五、核心交互模式三：`/codex` 多路会话与文件系统

`/exec/ws` 是“一连接一进程”；`/codex` 则是“一连接多进程、多文件操作”的 JSON-RPC-shaped 会话：

- `initialize` → `initialized` 后才能发普通请求；
- 响应通过 `id` 关联，可与 notification 交错，不能按到达位置匹配；
- `process/start` 接收字面 `argv`，不经过宿主 shell；
- 不支持 PTY、resume、非空 `shellSnapshot` 等能力；
- 进程输出带序号，支持有界 replay，淘汰必须被报告；
- 文件系统覆盖 read/write/truncate、metadata、目录、copy/remove/walk、snapshot 和 `apply_patch` 所需操作；
- 关闭连接终止其活动进程并释放 snapshots，但不要求销毁 VM。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=154&text=%60%2Fcodex%60%20carries%20JSON-RPC-shaped%20messages "citation")

### 环境默认拒绝，而不是默认继承

无 `envPolicy` 时进程得到空环境；即使选择继承，也只继承 guest defaults，绝不隐式继承宿主变量。默认还会丢弃名称包含 `key`、`secret`、`token` 的变量，并始终剥离一组 Codex / Node 认证变量。[PROTOCOL](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FPROTOCOL.md&line=211&text=With%20no%20policy%2C%20the%20process%20starts%20with%20an%20empty%20environment. "citation")

这是一种“凭据不进入执行面”的默认姿态。不过名称过滤只是纵深防御，不应替代真正的 secret broker。

---

## 六、Agent 适配层：复用 harness 心智模型，而不是发明另一套工具

### 6.1 Pi：七个工具统一进入 guest

Pi 扩展定义 `read/bash/edit/write/grep/find/ls` 七个沙盒工具。关键不是简单把命令前缀改成 `docker exec`，而是复用 Pi 自己的 tool definition 工厂，仅替换底层 operations：

```ts
// pi-sandbox-src/src/index.ts:100-115（节选）
const read = createReadToolDefinition("/");
pi.registerTool({
  ...read,
  async execute(id, params, signal, onUpdate, ctx) {
    return withSandbox(signal, (rt, signal) => {
      const fs = new GuestFs(rt.client, rt.cwd, signal);
      const tool = createReadToolDefinition(rt.cwd, {
        operations: {
          readFile: (path) => fs.readFile(path),
          access: (path) => fs.access(path),
          detectImageMimeType: (path) => fs.imageMimeType(path),
        },
      });
      return tool.execute(id, { ...params, path: guestPath(params.path, rt) },
        signal, onUpdate, guestContext(ctx, rt));
    });
  },
});
```

这样保留原工具的参数 schema、结果形状、图片识别和模型使用习惯，同时让数据来自 guest。[index](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Findex.ts&text=const%20read%20%3D%20createReadToolDefinition(%22%2F%22)%3B "citation")

扩展还在 `tool_call` 上阻止七项之外的工具，包括其他扩展或 MCP 暴露的工具；沙盒不可用时工具失败，不回退到宿主执行。

```ts
// pi-sandbox-src/src/index.ts:205-225（节选）
const bash = createBashToolDefinition("/", { exposeSessionEnvironment: false });
pi.registerTool({
  ...bash,
  async execute(_id, params, signal, onUpdate) {
    return withSandbox(signal, (rt, signal) => runBashTool(rt, params, signal, onUpdate));
  },
});

pi.on("tool_call", (event) => {
  if (!SANDBOX_TOOLS.includes(event.toolName)) {
    return { block: true, reason: `${event.toolName} is not available: only tools that run in the sandbox are enabled.` };
  }
  return undefined;
});
```

这构成“默认拒绝未覆盖通道”的工具面策略。[index](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Findex.ts&text=Only%20the%20sandboxed%20tools%20may%20run "citation")

### 6.2 guest 文件 helper：数据不拼成 shell 源码

Pi 没有为每个文件操作设计新的网络端点，而是在 guest 内运行一个 Python helper。路径、正则、glob 和文件内容作为 JSON stdin 传输：

```ts
// pi-sandbox-src/src/guest.ts:214-229（节选）
export class GuestFs {
  // constructor 略
  async call<T>(op: string, fields: Record<string, unknown> = {}): Promise<T> {
    const request = Buffer.from(JSON.stringify({ op, ...fields }));
    const result = await this.client.exec(HELPER_COMMAND, {
      cwd: this.cwd, stdin: request, signal: this.signal,
    });
    // 校验 JSON 回复并映射错误
  }
}
```

helper 使用二进制读写、base64、有界文件传输、`rg --json` 和明确错误码；`rg` 的 stderr 进入临时文件，避免 warning 洪泛阻塞 stdout。[guest](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Fguest.ts&text=small%20Python%20helper%20in%20the%20guest%20with%20a%20JSON%20request%20on%20stdin "citation")

**设计细节**：命令字符串仍然是固定的 helper 程序；模型提供的路径和内容不是 shell 源码。这消除了适配层自己引入命令注入的风险，但不代替 guest 隔离。

### 6.3 输出截断必须考虑“模型能否再读取完整日志”

普通宿主工具常把完整输出写到宿主 `/tmp`，再给模型路径。但在此外部执行模型中，模型的 `read` 只能访问 guest，因此这种提示会指向一个它无法读取的位置。

Pi 扩展将完整日志保存到 guest 的 `/tmp/pi-bash-*.log`：

```ts
// pi-sandbox-src/src/shell.ts:52-61（节选）
async function saveInGuest(runtime: Runtime, output: Buffer) {
  const path = `/tmp/pi-bash-${randomUUID()}.log`;
  try {
    // 用新请求；原命令的 signal 可能已经 aborted。
    await new GuestFs(runtime.client, runtime.cwd).writeFile(path, output);
    return { path };
  } catch (error) {
    return { problem: `Full output could not be saved in the sandbox: ${(error as Error).message}` };
  }
}
```

预览使用尾部截断，结构化结果另有 1 MiB 上限；完整日志路径必须存在于 guest。[shell](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fpi-sandbox-src%2Fsrc%2Fshell.ts&text=Output%20is%20bounded%20on%20the%20host%3B%20when%20it%20is%20truncated%2C%20the%20full%20output%20is%20saved "citation")

这看似只是日志处理，实际体现了 Agent 原生设计的重要原则：**错误和恢复材料必须位于 Agent 实际可访问的环境内。**

### 6.4 Claude Code：只覆盖 Bash，不能宣称全工具隔离

Claude Code 的 shell prefix 非常克制：接收完整命令作为参数，不在宿主 `eval`，再交给 Python WebSocket client：

```sh
# external-sandbox/claude-code/claude-shell-prefix.sh
SCRIPT_DIR=$(CDPATH= cd -P "$(dirname "$0")" && pwd) || exit 125
exec uv run --quiet --script "$SCRIPT_DIR/external_sandbox_exec.py" "$@"
```

Python client 严格限制 loopback URL、禁用重定向、读取 mounts 并映射 cwd，然后将完整命令作为 JSON 发送。[claude-shell-prefix](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2Fclaude-code%2Fclaude-shell-prefix.sh&text=Claude%20supplies%20its%20complete%20shell%20command%20as%20one%20argument.%20Never%20evaluate%20it%20here. "citation")

但这个接入只替换 Bash。Claude Code 原生 Read/Edit 等仍可能操作宿主文件。因此其工具覆盖范围与 Pi 扩展不同，不能把“Bash 进 guest”写成“整个 Claude Code 已完全沙盒化”。

### 6.5 会话取消与宿主信任域

Pi 为每次操作建立 `AbortController`，跟踪活动操作；session shutdown 时全部 abort，沙盒连接失败时只让工具失败。需要注意：**扩展自身代码仍在宿主运行**。它阻止其他工具被模型调用，不等于把其他扩展的实现代码放进 VM；不可信扩展仍属于宿主供应链风险。

---

## 七、三种后端：同一协议，不同隔离与运维代价

| 维度 | v86 | Apple Container | Quicksand / QEMU |
|---|---|---|---|
| 服务端技术栈 | Node.js 22+、TypeScript、HTTP / WebSocket | Python 3.12+、asyncio、aiohttp | Python 3.12+、asyncio、aiohttp、Quicksand |
| guest | v86 WebAssembly x86 模拟器中的 32 位 Alpine | Apple Container Linux guest | QEMU 完整 Linux VM |
| guest 通道 | 专用 serial guest agent | 长度前缀 JSON 私有通道 | 专用 virtio-serial port |
| 工作区 | 9p 实时挂载 | bind mount，显式 ro/rw | virtio-9p，只读由 QEMU `readonly=on` 强制 |
| 默认网络 | 无网络设备；代理模式静态 DNS | `--network none` | `NetworkMode.NONE` |
| 代理路径 | 受控 v86 / Wisp 通道 | 宿主固定代理 relay | QEMU guestfwd + bridge |
| 优势 | 跨平台、易做协议与 UI 原型 | macOS 原生体验、启动与工具链直接 | VM 边界清晰、适合验证强隔离路径 |
| 主要限制 | 模拟性能、32 位 guest、Wisp 无接收背压 | 容器不等同 VM；平台绑定 | 镜像与 QEMU 运维更复杂 |

v86 官方说明确认 Node.js 服务端、32 位 Alpine、9p 实时挂载、默认无网，以及命令在 VM 中运行。[external-sandbox-v86](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fprime-radiant-inc%2Fexternal-sandbox-v86&text=A%20Node.js%20HTTP%20JSON%20API%20that%20executes%20Bash%20commands%20inside%20a%20Linux%20VM%20running%20in%20v86%2FWebAssembly. "citation") Quicksand 官方说明确认 virtio-serial、9p 和默认移除 NIC / SMB relay / port forward。[external-sandbox-quicksand](kimi-cite://web?url=https%3A%2F%2Fgithub.com%2Fprime-radiant-inc%2Fexternal-sandbox-quicksand&text=The%20VM%20starts%20with%20Quicksand%27s%20NetworkMode.NONE "citation")

### 7.1 Apple Container：启动参数就是安全策略

```py
# container-src/.../backend.py:171-187（节选）
args = [self.container_bin, "run", "--rm", "--interactive", "--name", self.name,
        "--network", "none", "--cap-drop", "ALL", "--cpus", str(self.cpus),
        "--memory", f"{self.memory}M", "--progress", "none",
        "--env", "EXTERNAL_SANDBOX_CONTAINER_GUEST=1",
        "--entrypoint", "python3"]
for mount in self.mounts:
    for target in [mount.guestPath, *mount.preservedPaths]:
        spec = f"type=bind,source={mount.hostPath},target={target}"
        if mount.mode == "ro":
            spec += ",readonly"
        args += ["--mount", spec]
# 仅运行时 Python 模块只读挂入；项目不会因此被自动共享。
```

这里把无网、capability、CPU、内存和挂载收敛到一个可审查的启动命令。[backend](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fcontainer-src%2Fsrc%2Fexternal_sandbox_container%2Fbackend.py&text=%22--network%22%2C%20%22none%22%2C%20%22--cap-drop%22%2C%20%22ALL%22 "citation")

guest agent 使用调用方给出的 `env`，并创建新进程组：

```py
# container-src/.../guest_agent.py:78-95（节选）
if len(self.jobs) >= 16:
    raise RuntimeError("Too many concurrent processes")
# 不继承宿主或 agent 环境。
child = await asyncio.create_subprocess_exec(
    *argv, executable=executable, cwd=p["cwd"], env=p["env"],
    start_new_session=True,
    stdin=asyncio.subprocess.PIPE if p.get("stdin", True) else asyncio.subprocess.DEVNULL,
    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
)
```

`start_new_session=True` 让取消可以面向整个进程组，而不只是直接子进程。[guest_agent](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fcontainer-src%2Fsrc%2Fexternal_sandbox_container%2Fguest_agent.py&text=Environment%20replacement%20is%20intentional%3B%20never%20inherit%20the%20host%20or%20agent%20environment. "citation")

### 7.2 Quicksand：把 guest 通道与网络通道分开

```py
# quicksand-src/.../backend.py:196-221（节选）
args = ["-chardev", f"socket,path={socket_path},server=on,wait=off,id=rsagent",
        "-device", f"virtserialport,chardev=rsagent,name={AGENT_PORT_NAME}"]
# 只有启用代理时，才追加受限 NIC 和 guestfwd。
return factory(
    image=self.image, network_mode=NetworkMode.NONE,
    cpus=self.cpus, memory=f"{self.memory}M", accel=self.accel,
    extra_qemu_args=self.qemu_args(socket_path),
    mounts=[QuicksandMount(host=m.hostPath, guest=m.guestPath,
                           readonly=m.mode == "ro", type="9p") for m in self.mounts],
)
```

专用 agent port 不经过 guest 网络；代理启用时才增加 `restrict=on` 的 NIC 和唯一 guestfwd 通道。proxy bridge 让 guest 不能选择宿主目标，宿主固定连接策略代理。[backend](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fquicksand-src%2Fsrc%2Fexternal_sandbox_quicksand%2Fbackend.py&text=NONE%20removes%20Quicksand%27s%20default%20NIC%2C%20SMB%20relay%20and%20agent%20port%20forward. "citation")

### 7.3 背压也是隔离的一部分

三种实现都把输出、输入、WebSocket 或代理队列设为有界，并在超限或传输中断时终止进程或关闭通道。v86 还对 Wisp 无接收背压的问题设置每流与全局内存上限，超限停止 VM。

这说明资源治理不能只靠“命令最长 300 秒”。慢消费者、持续输出、stdin 洪泛、代理大响应和连接断开都可能造成内存增长；生产实现必须把背压和 fail-closed 视为安全机制。

---

## 八、托管网络与凭据代理：让 guest 请求能力，而不是持有秘密

### 8.1 策略匹配发生在宿主侧

代理按精确 origin、HTTP method 和 path 授权。只有请求头中的 placeholder 完全匹配时，才替换成宿主保存的真实 secret：

```py
# container-src/.../proxy_policy.py:296-314（节选）
def authorize(self, value: str, method: str, headers):
    url, origin, host, port = request_url(value)
    rule = self.rules.get(origin)
    if (rule is None or not METHOD.fullmatch(method) or method == "CONNECT"
            or (rule.methods is not None and method not in rule.methods)
            or (rule.paths is not None and (url.path or "/") not in rule.paths)):
        raise PolicyError()
    # header 名校验略
    if rule.credential_header:
        if outgoing.get(rule.credential_header) != rule.placeholder:
            raise PolicyError()
        outgoing[rule.credential_header] = rule.credential_value
    return rule, outgoing, host, port
```

代理解析 DNS 并检查目标 IP，且连接前再次确认规则对象仍然有效，降低 DNS rebinding、私网 SSRF 和策略更新竞态风险。[proxy_policy](kimi-cite://text?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fcontainer-src%2Fsrc%2Fexternal_sandbox_container%2Fproxy_policy.py&text=if%20outgoing.get(rule.credential_header)%20!%3D%20rule.placeholder%3A "citation")

### 8.2 TLS 代理的职责与限制

代理实现临时 CA、上游 TLS 验证、流式响应、重定向重新授权和跨 chunk 的 literal secret redaction。它试图避免秘密出现在 guest 可见响应或管理活动中。

但必须明确：**已被允许的上游仍可变换、编码或拆分并回显密钥，literal redaction 不是通用的数据防泄漏。** 更可靠的顺序是：最小权限 token、短生命周期、按 origin 绑定凭据、限制 method/path、审计与撤销。

---

## 九、Conformance：证明互操作，不证明安全隔离

项目用 Python / pytest 从公共端点黑盒测试不同实现，覆盖：

- discovery、请求校验、环境、cwd、fresh shell 和文件保留；
- 非零退出、二进制流、stdin / ack / EOF、取消与断连；
- Codex 初始化、字面 argv、环境策略、replay、进程与文件操作；
- 可选 browser、mounts、proxy 和 proxy-tls profiles；
- malformed base64、结果形状、提前关闭、乱序输出、RPC ID 不匹配等负向行为。

COVERAGE 明确说，测试并不穷举 CIDR/DNS、资源耗尽、调度竞态、环境策略和文件权限组合；绿色结果只覆盖所选 profile 和列出的检查，不是安全认证。[COVERAGE](kimi-cite://md-line?path=D%3A%2FKimiData%2Fkimi%2FWorkspaces%2Fproject_huaxiang%2Fexternal-sandbox%2FCOVERAGE.md&line=28&text=A%20green%20result%20is%20scoped%20to%20the%20selected%20profiles%20and%20listed%20checks%2C%20not%20a%20security%20certification. "citation")

这点对工程落地很重要：**协议兼容测试回答“客户端能否同样工作”，渗透测试与威胁建模回答“攻击者能否越界”，两者不可互相替代。**

---

## 十、原型的明确边界

1. **实验性质**：三种实现是实验原型，不能据此认定已经过敏感生产负载级安全审计。
2. **loopback 不是多租户认证**：Host、Origin、Fetch Metadata 和 browser token 主要防本地网页或跨站访问，不是远程用户 AuthN/RBAC。
3. **可写挂载会真实修改宿主**：没有 copy-on-write、提交审批或自动回滚语义。
4. **协议没有版本协商**：revision 1 是文档与测试契约名，线上升级需要自建 capability/version handshake。
5. **300 秒上限不适合长任务**：生产构建、测试和安装需要任务化、心跳、持久日志和恢复，而不是简单放大 timeout。
6. **不同 Agent 覆盖不同**：Pi 七工具与未覆盖工具阻断较完整；Claude shell prefix 只覆盖 Bash。
7. **扩展仍在宿主**：工具路由隔离不自动解决恶意扩展、依赖和 harness 本身的宿主权限。
8. **后端隔离强度不同**：v86、容器与 QEMU 不能因协议相同就被视为等价安全边界。

---

## 十一、最值得复用的十条设计原则

| 原则 | 落地问题 |
|---|---|
| 控制面与执行面分离 | 模型、会话和密钥在哪里？副作用在哪里？ |
| 协议先于后端 | 换容器或 microVM 时，Agent 是否需要重写？ |
| 环境可发现 | Agent 是否知道 cwd、mount、shell、网络和能力？ |
| fresh shell 明示 | 模型是否错误假设 `cd` 与变量跨调用存在？ |
| 流式事件有状态机 | started、output、ack、exit、disconnect 如何解释？ |
| 取消面向进程组 | 子进程、阻塞 stdin 和慢消费者能否一起停止？ |
| 所有缓冲有界 | stdout、stdin、RPC、WS、代理和 replay 是否有限额？ |
| 文件与日志在正确一侧 | 给模型的路径是否能被它的 read 工具访问？ |
| 网络默认 deny | guest 是否只能到策略代理，不能自由选择宿主目标？ |
| 测试与安全证明分开 | conformance 之外是否有逃逸、SSRF、资源与多租户测试？ |

**最终判断**：External Sandbox 的核心贡献是把 coding Agent 的“工具调用”从本地函数调用提升为一套可观察、可验证、可替换的远程执行协议。它最适合作为设计蓝本和协议起点；用于生产服务时，还需要身份、租户、版本、长任务、持久事件、快照恢复和完整安全审计。

后续的服务端落地架构、OpenCode / Pi 适配方式和前端事件模型，见配套文档 `coding-agent-server-sandbox-design.md`。
