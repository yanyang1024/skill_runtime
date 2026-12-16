#!/usr/bin/env bash
# Linux 多场景只读巡检：无 sudo、无交互、整个场景有总超时。
# 仅读取系统状态；不删除文件、不终止业务进程、不修改配置。

set -euo pipefail

export LC_ALL=C
export LANG=C
export PAGER=cat
export SYSTEMD_PAGER=cat
export SYSTEMD_COLORS=0
export NO_COLOR=1

SCRIPT_PATH=${BASH_SOURCE[0]}
ORIGINAL_ARGS=("$@")

usage() {
  cat <<'EOF'
用法：bash linux-ops.sh <场景> [位置参数...]

场景：
  memory  [超时秒=15] [TopN=10]
          内存/Swap 总览、vmstat、RSS TopN、cgroup 内存、OOM 线索

  process [超时秒=15] [TopN=10]
          CPU/RSS TopN、进程状态统计、僵尸进程、D 状态进程

  disk    [目录=/var] [超时秒=30] [TopN=15] [大文件MiB=500]
          容量/inode、一级目录占用 TopN、大文件 TopN；不跨文件系统

  health  [路径=/] [超时秒=20] [采样次数=3] [间隔秒=1]
          基础信息、负载、内存、目标文件系统、vmstat、PSI、失败服务；
          若已安装 mpstat/iostat，也会执行有限次数采样

  network [超时秒=10] [端口=0]
          地址、路由、套接字、网卡统计；端口 0 表示全部监听端口和已建立连接，
          指定端口则只查看该端口的监听与连接

  logs    [超时秒=10] [行数=50] [服务单元=-]
          默认读取本次启动的严重日志和内核异常线索；
          服务单元例如 ssh.service，"-" 表示不指定服务

示例：
  bash linux-ops.sh memory 15 10
  bash linux-ops.sh process 15 10
  bash linux-ops.sh disk /var 30 15 500
  bash linux-ops.sh health / 20 3 1
  bash linux-ops.sh network 10 22
  bash linux-ops.sh logs 10 50 ssh.service

说明：
  * 所有路径、数字均按位置传参；超时是整个场景的总时限。
  * 超时退出码通常为 124；参数错误退出码为 2；缺少必需命令退出码为 1。
  * 不使用 sudo。普通用户无法读取的项目会跳过或显示权限错误。
  * du/find 全目录树扫描可能产生读 I/O，并被总超时终止。
EOF
}

die() {
  printf '错误：%s\n' "$1" >&2
  exit 2
}

section() {
  printf '\n===== %s =====\n' "$1"
}

need() {
  local cmd
  for cmd in "$@"; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      printf '错误：缺少必需命令：%s\n' "$cmd" >&2
      exit 1
    fi
  done
}

require_int() {
  local name=$1
  local value=$2
  local min=$3
  local max=$4

  if [[ ! $value =~ ^[0-9]+$ ]] || (( ${#value} > 9 )); then
    die "$name 必须是非负整数，当前值：$value"
  fi

  local number=$((10#$value))
  if (( number < min || number > max )); then
    die "$name 必须在 $min 到 $max 之间，当前值：$value"
  fi
}

arm_timeout() {
  local seconds=$1

  if [[ ${OPS_TIMEOUT_ACTIVE:-0} == 1 ]]; then
    return 0
  fi

  if ! command -v timeout >/dev/null 2>&1; then
    printf '错误：缺少 timeout，无法提供场景总超时。\n' >&2
    exit 1
  fi

  export OPS_TIMEOUT_ACTIVE=1
  exec timeout --signal=TERM --kill-after=2s "${seconds}s" \
    bash "$SCRIPT_PATH" "${ORIGINAL_ARGS[@]}"
}

memory_scenario() {
  (( $# <= 2 )) || die "memory 最多接受 2 个位置参数"
  local timeout_sec=${1:-15}
  local top_n=${2:-10}
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "TopN" "$top_n" 1 100
  arm_timeout "$timeout_sec"

  need free vmstat ps awk

  section "内存与 Swap"
  free -h

  section "关键内存指标"
  awk '/^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SwapTotal|SwapFree):/' \
    /proc/meminfo

  section "vmstat：第一行多为开机均值，第二行是当前采样"
  vmstat 1 2

  section "RSS 最高的进程（RSS 单位：KiB）"
  ps -eo pid,ppid,user,stat,pcpu,pmem,rss,etime,comm --sort=-rss \
    | awk -v n="$top_n" 'NR == 1 || NR <= n + 1'

  section "cgroup v2 内存（存在且可读时）"
  local file
  local found=0
  for file in memory.max memory.current memory.peak memory.events; do
    if [[ -r /sys/fs/cgroup/$file ]]; then
      found=1
      printf '\n[%s]\n' "$file"
      cat "/sys/fs/cgroup/$file"
    fi
  done
  if (( found == 0 )); then
    echo "没有可读取的 cgroup v2 内存文件"
  fi

  section "OOM 线索（当前用户可读的最近 500 条内核日志）"
  if command -v journalctl >/dev/null 2>&1; then
    journalctl -k -b -n 500 --no-pager 2>/dev/null \
      | awk 'tolower($0) ~ /(oom|out of memory|killed process)/' || true
  else
    echo "未安装 journalctl，跳过"
  fi
}

process_scenario() {
  (( $# <= 2 )) || die "process 最多接受 2 个位置参数"
  local timeout_sec=${1:-15}
  local top_n=${2:-10}
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "TopN" "$top_n" 1 100
  arm_timeout "$timeout_sec"

  need ps awk sort

  section "CPU 最高的进程"
  ps -eo pid,ppid,user,stat,pcpu,pmem,rss,etime,comm --sort=-pcpu \
    | awk -v n="$top_n" 'NR == 1 || NR <= n + 1'

  section "RSS 最高的进程（RSS 单位：KiB）"
  ps -eo pid,ppid,user,stat,pcpu,pmem,rss,etime,comm --sort=-rss \
    | awk -v n="$top_n" 'NR == 1 || NR <= n + 1'

  section "进程首状态统计"
  ps -eo stat= \
    | awk '{s=substr($1,1,1); count[s]++} END {for (s in count) printf "%8d %s\n", count[s], s}' \
    | sort -nr

  section "僵尸进程（STAT 以 Z 开头，需结合 PPID 查父进程）"
  ps -eo stat,pid,ppid,comm \
    | awk 'NR == 1 || $1 ~ /^Z/'

  section "不可中断睡眠进程（STAT 以 D 开头，常需继续查 I/O）"
  ps -eo stat,pid,ppid,wchan:24,comm \
    | awk 'NR == 1 || $1 ~ /^D/'
}

disk_scenario() {
  (( $# <= 4 )) || die "disk 最多接受 4 个位置参数"
  local input_path=${1:-/var}
  local timeout_sec=${2:-30}
  local top_n=${3:-15}
  local large_mb=${4:-500}
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "TopN" "$top_n" 1 100
  require_int "大文件MiB" "$large_mb" 0 1048576
  arm_timeout "$timeout_sec"

  need realpath df du find sort awk
  [[ -e $input_path ]] || die "目录不存在：$input_path"
  [[ -d $input_path ]] || die "不是目录：$input_path"
  local root
  root=$(realpath -e -- "$input_path")

  section "目标目录与文件系统"
  printf '目录：%s\n' "$root"
  df -hT -- "$root"
  printf '\n[inode]\n'
  df -ih -- "$root"

  section "全部文件系统（排除 tmpfs/devtmpfs）"
  df -hT -x tmpfs -x devtmpfs || true
  printf '\n[inode]\n'
  df -ih -x tmpfs -x devtmpfs || true

  section "一级目录占用 TopN（含目标目录自身，不跨文件系统）"
  du -x -h --max-depth=1 -- "$root" 2>/dev/null \
    | sort -hr \
    | awk -v n="$top_n" 'NR <= n' || true

  section "大文件 TopN（严格大于阈值，不跨文件系统）"
  local min_bytes=$((10#$large_mb * 1024 * 1024))
  find "$root" -xdev -type f -size "+${min_bytes}c" -printf '%s\t%p\n' 2>/dev/null \
    | sort -nr \
    | awk -F '\t' -v n="$top_n" \
      'NR <= n {printf "%.1f MiB\t%s\n", $1 / 1048576, $2}' || true
}

health_scenario() {
  (( $# <= 4 )) || die "health 最多接受 4 个位置参数"
  local input_path=${1:-/}
  local timeout_sec=${2:-20}
  local samples=${3:-3}
  local interval=${4:-1}
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "采样次数" "$samples" 2 20
  require_int "间隔秒" "$interval" 1 60
  arm_timeout "$timeout_sec"

  need realpath free vmstat df
  [[ -e $input_path ]] || die "路径不存在：$input_path"
  local root
  root=$(realpath -e -- "$input_path")

  section "基础信息"
  date -Is
  hostname
  uname -a
  if [[ -r /etc/os-release ]]; then
    cat /etc/os-release
  fi
  uptime
  if command -v nproc >/dev/null 2>&1; then
    printf '逻辑 CPU 数：'
    nproc
  fi

  section "内存"
  free -h

  section "目标路径所在文件系统"
  df -hT -- "$root"
  df -ih -- "$root"

  section "vmstat 有限采样"
  vmstat "$interval" "$samples"

  section "每核 CPU（安装 mpstat 时）"
  if command -v mpstat >/dev/null 2>&1; then
    mpstat -P ALL "$interval" "$samples"
  else
    echo "未安装 mpstat，跳过"
  fi

  section "磁盘 I/O（安装 iostat 时）"
  if command -v iostat >/dev/null 2>&1; then
    iostat -xz "$interval" "$samples"
  else
    echo "未安装 iostat，跳过"
  fi

  section "资源压力 PSI"
  local item
  local found=0
  for item in cpu memory io; do
    if [[ -r /proc/pressure/$item ]]; then
      found=1
      printf '\n[%s]\n' "$item"
      cat "/proc/pressure/$item"
    fi
  done
  if (( found == 0 )); then
    echo "没有可读取的 PSI 文件"
  fi

  section "失败的 systemd 服务"
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --failed --no-pager 2>&1 || true
  else
    echo "未安装 systemctl，跳过"
  fi

  section "内核错误与警告（最后 20 条）"
  if command -v dmesg >/dev/null 2>&1; then
    dmesg -T --level=err,warn 2>/dev/null | tail -n 20 || true
  else
    echo "未安装 dmesg，跳过"
  fi
}

network_scenario() {
  (( $# <= 2 )) || die "network 最多接受 2 个位置参数"
  local timeout_sec=${1:-10}
  local port=${2:-0}
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "端口" "$port" 0 65535
  arm_timeout "$timeout_sec"

  need ip ss

  section "网卡地址"
  ip -br addr

  section "路由"
  ip route

  section "套接字摘要"
  ss -s

  if (( 10#$port == 0 )); then
    section "全部监听端口"
    ss -lntup

    section "已建立的 TCP 连接"
    ss -antp state established
  else
    section "指定端口监听：$port"
    ss -lntup "sport = :$port"

    section "指定端口连接：$port"
    ss -antp "( dport = :$port or sport = :$port )"
  fi

  section "网卡收发与错误统计"
  ip -s link
}

logs_scenario() {
  (( $# <= 3 )) || die "logs 最多接受 3 个位置参数"
  local timeout_sec=${1:-10}
  local lines=${2:-50}
  local unit="-"
  if (( $# >= 3 )); then
    unit=$3
  fi
  require_int "超时秒" "$timeout_sec" 1 3600
  require_int "行数" "$lines" 1 1000
  arm_timeout "$timeout_sec"

  need awk

  if ! command -v journalctl >/dev/null 2>&1; then
    section "journalctl 不可用，尝试读取内核日志"
    if command -v dmesg >/dev/null 2>&1; then
      dmesg -T --level=err,warn 2>/dev/null | tail -n "$lines" || true
    else
      echo "journalctl 和 dmesg 均不可用"
    fi
    return 0
  fi

  if [[ $unit == - ]]; then
    section "本次启动的严重日志（err 及更严重）"
    journalctl -b -p err..alert -n "$lines" --no-pager 2>&1 || true
  else
    section "服务日志：$unit"
    journalctl -b -u "$unit" -n "$lines" --no-pager 2>&1 || true
  fi

  section "内核异常线索"
  journalctl -k -b -n "$lines" --no-pager 2>/dev/null \
    | awk 'tolower($0) ~ /(oom|out of memory|killed process|i\/o error|ext4.*error|xfs.*error|segfault)/' \
    || true
}

main() {
  if (( $# == 0 )); then
    usage
    exit 2
  fi

  local scenario=$1
  shift

  case "$scenario" in
    memory)  memory_scenario "$@" ;;
    process) process_scenario "$@" ;;
    disk)    disk_scenario "$@" ;;
    health)  health_scenario "$@" ;;
    network) network_scenario "$@" ;;
    logs)    logs_scenario "$@" ;;
    -h|--help|help) usage ;;
    *)
      usage >&2
      die "未知场景：$scenario"
      ;;
  esac
}

main "$@"
