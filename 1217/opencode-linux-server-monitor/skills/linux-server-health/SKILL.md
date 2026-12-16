---
name: linux-server-health
description: 对 Linux 服务器执行只读、单次、低负载健康检查，覆盖 CPU/load/PSI、MemAvailable、Swap、本地磁盘容量与 inode、NVIDIA/AMD GPU、进程内存、僵尸进程、D 状态进程及失败的 systemd 单元。用户询问服务器健康、资源占用、内存或磁盘不足、GPU/显存占用、异常或僵尸进程、主机是否过载，以及需要在不安装依赖、不用 sudo、不修改系统的情况下排障时使用。
---

# Linux Server Health

使用随附脚本生成一次 JSON 快照，再基于证据报告。不要把手写 Shell 命令拼接成采集器。

## 执行

从项目根目录运行：

```bash
python3 .opencode/skills/linux-server-health/scripts/server_health.py
```

全局安装时运行：

```bash
python3 ~/.config/opencode/skills/linux-server-health/scripts/server_health.py
```

默认行为：JSON 输出；CPU 采样约 200 ms；最多 5 个高内存进程、50 个僵尸进程和 20 个 D 状态进程；跳过网络文件系统；不读进程命令行；不写文件；不需要 root；无第三方 Python 依赖。

退出码：`0` 为未发现告警，`1` 为存在 warning/critical，`2` 为核心采集不可用或运行错误。退出码为 `1` 时仍应读取完整 JSON。

## 解读顺序

1. 读取 `status`、`warnings`、`collection.errors`。
2. 检查相关采集器的 `available`；`false`、`partial`、超时和权限拒绝均不能当作零值。
3. 报告实测值和采集时间，说明这是单次快照而非历史趋势。
4. 需要更多证据时，读取 [read-only-runbook.md](references/read-only-runbook.md)，只建议其中有界且非交互的命令。由用户决定是否手动执行，不自行扩大权限。
5. 需要理解字段、阈值或退出码时，读取 [output-contract.md](references/output-contract.md)。

## 禁止事项

- 禁止 sudo/su、安装或升级软件、写配置、删文件、清日志、改内核参数、挂载、重启、杀进程、启动/停止/重启服务。
- 禁止交互式或持续命令，包括 top/htop/watch/less/more/vim、`nvidia-smi -l`、`journalctl -f`，以及未指定次数的 vmstat/iostat/mpstat/pidstat。
- 禁止默认遍历目录树或读取完整日志；不要用 `du`、`find /`、全量 `journalctl` 或大输出 `ps` 替代脚本。
- 禁止把高 GPU utilization 单独判定为异常，禁止直接 kill 僵尸 PID，禁止根据单次快照断言内存泄漏或根因。

## 报告格式

用简洁中文依次输出：

1. **结论**：`正常／有告警／严重／数据不足`，以及最重要的 1–3 个发现。
2. **资源快照**：CPU/load、可用内存与 Swap、达到阈值的挂载点、GPU/VRAM。
3. **进程检查**：高内存进程、僵尸及父进程、D 状态进程、失败服务；无数据时明确说明。
4. **告警与数据缺口**：逐项列出，区分权限不足、无硬件和真实异常。
5. **下一步**：只给只读检查或人工处置建议；明确写明“未修改系统、未终止进程、未重启服务”。
