# 有界只读排障命令

仅在脚本结果不足以回答问题时使用。优先把命令交给用户手动执行；所有命令都不加 sudo，不使用交互界面，不持续运行。

## 内存与负载

```bash
free -h
uptime
vmstat 1 2
```

`vmstat 1 2` 固定两次采样。第二次才反映采样间隔；不要用第一次判断瞬时压力。

## 进程

```bash
ps -eo pid,ppid,stat,etime,rss,comm --sort=-rss | head -n 16
ps -eo pid,ppid,stat,etime,comm | awk '$3 ~ /^Z/ {print}' | head -n 51
```

僵尸进程已经退出。记录其 PPID 和父进程，检查父进程是否调用 `wait()`／`waitpid()`、是否正确处理 `SIGCHLD`。不要 kill 僵尸 PID；是否重启父进程由用户评估。

`D` 状态通常表示不可中断睡眠，可能与存储或内核等待有关。单次出现不能证明故障，应结合持续时间、PSI 和磁盘只读状态。

## 存储

```bash
df -hT /
df -i /
findmnt -rn -o TARGET,SOURCE,FSTYPE,OPTIONS
```

只对明确的本地挂载点执行 `df`，避免卡在有问题的网络盘上。不要默认执行 `du -sh /*`、`find /` 或交互式 `ncdu`；定位大文件前先由用户指定目录并评估遍历成本。

## GPU

```bash
nvidia-smi --query-gpu=index,name,temperature.gpu,utilization.gpu,utilization.memory,memory.total,memory.used,memory.free,power.draw,power.limit --format=csv,noheader,nounits
nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory --format=csv,noheader,nounits
```

只执行一次，不加 `-l`，不用 `watch`。`utilization.gpu` 高而显存、温度正常通常只是忙；显存占用需结合具体进程和任务判断。

## systemd 与日志

```bash
systemctl --failed --no-legend --no-pager --plain
journalctl -n 100 --no-pager -p warning
systemctl status <unit> --no-pager --full
```

日志命令固定最多 100 条，不加 `-f`。无权限读取时报告权限不足，不要改用 sudo。`systemctl status` 只用于查看，不执行 start/stop/restart/reload。
