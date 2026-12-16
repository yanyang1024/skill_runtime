# 输出约定与默认阈值

## 顶层字段

- `schema_version`：JSON 结构版本。
- `collected_at`：UTC ISO 8601 采集时间。
- `status`：`ok`、`warning`、`critical` 或 `unknown`。
- `warnings`：包含 `severity`、`code`、`message` 和相关对象。
- `collection`：耗时、采样间隔、选项和非致命错误。
- `cpu`、`memory`、`pressure`、`storage`、`processes`、`gpu`、`systemd`：各采集器结果。

`available: false` 表示未采集或无法采集，不表示指标为零。`errors` 中的非致命错误必须保留在最终报告的数据缺口中。

## 核心语义

- CPU 使用率来自两次 `/proc/stat` 读取，默认间隔 200 ms；只适合发现瞬时高占用。
- 内存使用率为 `(MemTotal - MemAvailable) / MemTotal`，不要改用 `MemFree`。
- 磁盘采用与 `df` 接近的 `used / (used + available)`；inode 单独计算。
- 默认跳过 NFS、CIFS、SSHFS、Ceph、GlusterFS、Lustre 等网络挂载，避免坏掉的网络盘让快照阻塞。
- 进程只读取 PID、PPID、名称、状态和 RSS，不读取可能含密钥的命令行参数。
- NVIDIA GPU 显存字段由 MiB 转为字节；AMD 显存字段直接来自 sysfs 字节值。
- 高 GPU utilization 不触发告警；GPU 温度和 systemd failed unit 会触发告警。

## 默认告警阈值

| 项目 | warning | critical |
|---|---:|---:|
| 内存使用率 | ≥ 90% | ≥ 95% |
| 磁盘或 inode 使用率 | ≥ 85% | ≥ 95% |
| 根文件系统只读 | — | 直接 critical |
| 其他本地文件系统只读 | 直接 warning | — |
| 15 分钟 load／逻辑 CPU 数 | > 1.0 | > 2.0 |
| 存在超过 60 秒的僵尸进程 | 直接 warning | — |
| 存在超过 60 秒的 D 状态进程 | 直接 warning | — |
| NVIDIA/AMD 温度 | ≥ 85°C | ≥ 90°C |
| systemd failed units | 任意数量均 warning | — |

阈值用于初诊，不代表所有业务的 SLO。训练任务长期占满 GPU、数据库使用较多内存或挂载点故意只读都可能是预期行为。

## 资源边界

脚本不驻留、不写历史、不访问网络、不遍历业务目录。主要成本是一次 `/proc` 进程枚举、两次 CPU 计数器读取、少量 sysfs/statvfs 读取，以及可选的短时 `nvidia-smi`／`systemctl` 单次调用。外部命令均有超时，且不使用 Shell。

持续趋势、告警通知和历史查询不属于本 Skill；需要时使用 Node Exporter、Prometheus、DCGM Exporter、Grafana 和 Alertmanager。
