#!/usr/bin/env python3
"""Single-shot, read-only Linux server health snapshot using only the stdlib."""

import sys

sys.dont_write_bytecode = True

import argparse
import csv
import glob
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
from datetime import datetime, timezone

SCHEMA_VERSION = 1
MAX_READ_BYTES = 65536
NETWORK_FILESYSTEMS = {
    "9p", "afs", "ceph", "cephfs", "cifs", "davfs", "fuse.rclone",
    "fuse.sshfs", "glusterfs", "lustre", "ncpfs", "nfs", "nfs4",
    "smb3", "smbfs",
}
PSEUDO_FILESYSTEMS = {
    "autofs", "binfmt_misc", "bpf", "cgroup", "cgroup2", "configfs",
    "debugfs", "devpts", "devtmpfs", "efivarfs", "fusectl", "hugetlbfs",
    "mqueue", "nsfs", "proc", "pstore", "rpc_pipefs", "securityfs",
    "selinuxfs", "sysfs", "tracefs",
}
LOCAL_FILESYSTEMS = {
    "btrfs", "exfat", "ext2", "ext3", "ext4", "f2fs", "jfs", "ntfs",
    "ntfs3", "reiserfs", "vfat", "xfs", "zfs",
}
IMPORTANT_TMPFS = {"/dev/shm", "/run", "/run/lock", "/tmp"}


def read_text(path, limit=MAX_READ_BYTES):
    with open(path, "rb") as handle:
        data = handle.read(limit + 1)
    if len(data) > limit:
        raise ValueError("file exceeds read limit")
    return data.decode("utf-8", errors="replace")


def number(value):
    try:
        value = value.strip()
        if not value or value.upper() in {"N/A", "[N/A]", "NOT AVAILABLE"}:
            return None
        return float(value)
    except (AttributeError, TypeError, ValueError):
        return None


def percent(part, whole):
    if part is None or whole is None or whole <= 0:
        return None
    return round(part * 100.0 / whole, 2)


def unavailable(reason):
    return {"available": False, "reason": reason}


def parse_meminfo(text):
    values = {}
    for line in text.splitlines():
        fields = line.split()
        if len(fields) < 2 or not fields[0].endswith(":"):
            continue
        try:
            value = int(fields[1])
        except ValueError:
            continue
        key = fields[0][:-1]
        if len(fields) >= 3 and fields[2].lower() == "kb":
            value *= 1024
        values[key] = value
    return values


def collect_memory(proc_root):
    path = proc_root / "meminfo"
    if not path.exists():
        return unavailable("procfs meminfo is unavailable on this platform")
    try:
        values = parse_meminfo(read_text(path))
        total = values.get("MemTotal")
        available = values.get("MemAvailable")
        if total is None or available is None:
            return unavailable("MemTotal or MemAvailable is missing")
        used = max(0, total - available)
        swap_total = values.get("SwapTotal", 0)
        swap_free = values.get("SwapFree", 0)
        swap_used = max(0, swap_total - swap_free)
        return {
            "available": True,
            "total_bytes": total,
            "available_bytes": available,
            "used_bytes": used,
            "used_percent": percent(used, total),
            "swap_total_bytes": swap_total,
            "swap_used_bytes": swap_used,
            "swap_used_percent": percent(swap_used, swap_total),
            "buffers_bytes": values.get("Buffers"),
            "cached_bytes": values.get("Cached"),
        }
    except (OSError, ValueError) as exc:
        return unavailable("memory collection failed: " + str(exc))


def parse_cpu_times(text):
    cpus = {}
    for line in text.splitlines():
        fields = line.split()
        if not fields or not fields[0].startswith("cpu"):
            continue
        try:
            ticks = [int(value) for value in fields[1:]]
        except ValueError:
            continue
        if len(ticks) < 4:
            continue
        idle = ticks[3] + (ticks[4] if len(ticks) > 4 else 0)
        cpus[fields[0]] = {"total": sum(ticks), "idle": idle}
    return cpus


def cpu_usage_between(before, after):
    total_delta = after["total"] - before["total"]
    idle_delta = after["idle"] - before["idle"]
    if total_delta <= 0:
        return None
    busy = max(0, total_delta - idle_delta)
    return percent(busy, total_delta)


def collect_cpu(proc_root, sample_ms):
    path = proc_root / "stat"
    if not path.exists():
        return unavailable("procfs stat is unavailable on this platform")
    try:
        before = parse_cpu_times(read_text(path))
        if "cpu" not in before:
            return unavailable("aggregate CPU counters are missing")
        time.sleep(sample_ms / 1000.0)
        after = parse_cpu_times(read_text(path))
        result = {
            "available": True,
            "sample_ms": sample_ms,
            "used_percent": cpu_usage_between(before["cpu"], after["cpu"]),
            "logical_cpu_count": os.cpu_count() or max(1, len(after) - 1),
        }
        try:
            load1, load5, load15 = os.getloadavg()
            result["load_average"] = {"1m": load1, "5m": load5, "15m": load15}
            result["load15_per_cpu"] = round(load15 / result["logical_cpu_count"], 3)
        except (AttributeError, OSError):
            result["load_average"] = None
        return result
    except (OSError, ValueError) as exc:
        return unavailable("CPU collection failed: " + str(exc))


def parse_pressure(text):
    result = {}
    for line in text.splitlines():
        fields = line.split()
        if not fields:
            continue
        values = {}
        for field in fields[1:]:
            if "=" not in field:
                continue
            key, value = field.split("=", 1)
            values[key] = number(value) if key != "total" else int(value)
        result[fields[0]] = values
    return result


def collect_pressure(proc_root):
    resources = {}
    for name in ("cpu", "memory", "io"):
        path = proc_root / "pressure" / name
        if not path.exists():
            resources[name] = unavailable("PSI is not exposed by this kernel/platform")
            continue
        try:
            resources[name] = {"available": True, **parse_pressure(read_text(path))}
        except (OSError, ValueError) as exc:
            resources[name] = unavailable(str(exc))
    return {
        "available": any(item.get("available") for item in resources.values()),
        "resources": resources,
    }


def unescape_mount(value):
    return (value.replace("\\040", " ").replace("\\011", "\t")
            .replace("\\012", "\n").replace("\\134", "\\"))


def parse_mountinfo(text):
    mounts = []
    for line in text.splitlines():
        fields = line.split()
        if "-" not in fields or len(fields) < 10:
            continue
        separator = fields.index("-")
        if separator < 6 or len(fields) < separator + 3:
            continue
        mounts.append({
            "device_number": fields[2],
            "mount_point": unescape_mount(fields[4]),
            "options": fields[5].split(","),
            "filesystem": fields[separator + 1],
            "source": unescape_mount(fields[separator + 2]),
        })
    return mounts


def select_mounts(mounts, extra_mounts=None, include_network=False):
    extra_mounts = set(extra_mounts or [])
    selected = []
    skipped_network = []
    seen_devices = set()
    seen_paths = set()
    ordered = sorted(mounts, key=lambda item: (
        item["mount_point"] != "/", len(item["mount_point"]), item["mount_point"]
    ))
    for mount in ordered:
        path = mount["mount_point"]
        filesystem = mount["filesystem"].lower()
        if path in seen_paths:
            continue
        if filesystem in NETWORK_FILESYSTEMS and not include_network:
            skipped_network.append(path)
            continue
        is_tmpfs = filesystem in {"tmpfs", "ramfs"} and path in IMPORTANT_TMPFS
        is_root = path == "/" and filesystem not in PSEUDO_FILESYSTEMS
        if not (filesystem in LOCAL_FILESYSTEMS or is_tmpfs or is_root or path in extra_mounts):
            continue
        if filesystem in PSEUDO_FILESYSTEMS and path not in extra_mounts:
            continue
        device = mount["device_number"]
        if device in seen_devices and path not in extra_mounts:
            continue
        seen_devices.add(device)
        seen_paths.add(path)
        selected.append(mount)
    return selected, skipped_network


def collect_storage(proc_root, extra_mounts=None, include_network=False):
    path = proc_root / "self" / "mountinfo"
    if not path.exists():
        return unavailable("procfs mountinfo is unavailable on this platform")
    if not hasattr(os, "statvfs"):
        return unavailable("statvfs is unavailable on this platform")
    try:
        mounts = parse_mountinfo(read_text(path, limit=1024 * 1024))
    except (OSError, ValueError) as exc:
        return unavailable("mount table collection failed: " + str(exc))
    selected, skipped_network = select_mounts(mounts, extra_mounts, include_network)
    results = []
    errors = []
    for mount in selected:
        mount_path = mount["mount_point"]
        try:
            stat = os.statvfs(mount_path)
            block_size = stat.f_frsize or stat.f_bsize
            total = stat.f_blocks * block_size
            free = stat.f_bfree * block_size
            available = stat.f_bavail * block_size
            used = max(0, total - free)
            inode_total = stat.f_files
            inode_used = max(0, stat.f_files - stat.f_ffree) if stat.f_files else 0
            results.append({
                "available": True,
                "mount_point": mount_path,
                "filesystem": mount["filesystem"],
                "read_only": "ro" in mount["options"],
                "total_bytes": total,
                "used_bytes": used,
                "available_bytes": available,
                "used_percent": percent(used, used + available),
                "inode_total": inode_total,
                "inode_used": inode_used,
                "inode_used_percent": percent(inode_used, inode_total),
            })
        except OSError as exc:
            errors.append({"mount_point": mount_path, "error": str(exc)})
            results.append({
                "available": False,
                "mount_point": mount_path,
                "filesystem": mount["filesystem"],
                "error": str(exc),
            })
    return {
        "available": any(item.get("available") for item in results),
        "mounts": results,
        "skipped_network_count": len(skipped_network),
        "skipped_network_mounts": skipped_network[:10],
        "errors": errors,
    }


def collect_processes(proc_root, top=5):
    if not proc_root.exists():
        return unavailable("procfs is unavailable on this platform")
    try:
        uptime = float(read_text(proc_root / "uptime").split()[0])
    except (OSError, ValueError, IndexError):
        uptime = None
    try:
        clock_ticks = os.sysconf("SC_CLK_TCK")
    except (AttributeError, OSError, ValueError):
        clock_ticks = 100
    try:
        page_size = os.sysconf("SC_PAGE_SIZE")
    except (AttributeError, OSError, ValueError):
        page_size = 4096

    processes = []
    read_errors = 0
    try:
        entries = os.scandir(proc_root)
    except OSError as exc:
        return unavailable("process enumeration failed: " + str(exc))
    with entries:
        for entry in entries:
            if not entry.name.isdigit():
                continue
            try:
                text = read_text(Path(entry.path) / "stat", limit=16384)
                left = text.find("(")
                right = text.rfind(")")
                if left < 0 or right <= left:
                    continue
                fields = text[right + 2:].split()
                if len(fields) < 22:
                    continue
                start_ticks = int(fields[19])
                elapsed = None
                if uptime is not None:
                    elapsed = max(0, round(uptime - start_ticks / clock_ticks, 1))
                processes.append({
                    "pid": int(entry.name),
                    "ppid": int(fields[1]),
                    "name": text[left + 1:right],
                    "state": fields[0],
                    "rss_bytes": max(0, int(fields[21])) * page_size,
                    "elapsed_seconds": elapsed,
                })
            except (FileNotFoundError, ProcessLookupError):
                continue
            except (OSError, ValueError, IndexError):
                read_errors += 1

    by_pid = {item["pid"]: item for item in processes}
    state_counts = {}
    for item in processes:
        state_counts[item["state"]] = state_counts.get(item["state"], 0) + 1

    def public_process(item):
        return {
            "pid": item["pid"],
            "ppid": item["ppid"],
            "name": item["name"],
            "state": item["state"],
            "rss_bytes": item["rss_bytes"],
            "elapsed_seconds": item["elapsed_seconds"],
        }

    zombies = []
    uninterruptible = []
    for item in processes:
        if item["state"] == "Z":
            parent = by_pid.get(item["ppid"])
            row = public_process(item)
            row["parent_name"] = parent["name"] if parent else None
            zombies.append(row)
        elif item["state"] == "D":
            uninterruptible.append(public_process(item))
    zombies.sort(key=lambda item: item["elapsed_seconds"] or 0, reverse=True)
    uninterruptible.sort(key=lambda item: item["elapsed_seconds"] or 0, reverse=True)
    top_memory = sorted(processes, key=lambda item: item["rss_bytes"], reverse=True)[:top]
    return {
        "available": True,
        "total": len(processes),
        "state_counts": dict(sorted(state_counts.items())),
        "top_memory": [public_process(item) for item in top_memory],
        "zombie_count": len(zombies),
        "zombies": zombies[:50],
        "zombies_truncated": max(0, len(zombies) - 50),
        "uninterruptible_count": len(uninterruptible),
        "uninterruptible": uninterruptible[:20],
        "uninterruptible_truncated": max(0, len(uninterruptible) - 20),
        "read_error_count": read_errors,
    }


def run_bounded(command, timeout):
    return subprocess.run(
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=timeout,
        check=False,
        shell=False,
        env={"PATH": os.environ.get("PATH", ""), "LC_ALL": "C"},
    )


def parse_csv_rows(text):
    return [
        row for row in csv.reader(text.splitlines(), skipinitialspace=True)
        if row and any(cell.strip() for cell in row)
    ]


def collect_nvidia():
    executable = shutil.which("nvidia-smi")
    if not executable:
        return unavailable("nvidia-smi was not found")
    fields = (
        "index,name,uuid,temperature.gpu,utilization.gpu,utilization.memory,"
        "memory.total,memory.used,memory.free,power.draw,power.limit"
    )
    try:
        completed = run_bounded([
            executable, "--query-gpu=" + fields, "--format=csv,noheader,nounits"
        ], timeout=3)
    except subprocess.TimeoutExpired:
        return unavailable("nvidia-smi GPU query timed out after 3 seconds")
    except OSError as exc:
        return unavailable("nvidia-smi could not run: " + str(exc))
    if completed.returncode != 0:
        return unavailable("nvidia-smi failed: " + completed.stderr.strip()[:300])

    gpus = []
    uuid_to_index = {}
    for row in parse_csv_rows(completed.stdout):
        if len(row) < 11:
            continue
        index = int(number(row[0]) or 0)
        uuid = row[2].strip()
        uuid_to_index[uuid] = index
        gpus.append({
            "index": index,
            "name": row[1].strip(),
            "temperature_c": number(row[3]),
            "utilization_percent": number(row[4]),
            "memory_controller_utilization_percent": number(row[5]),
            "memory_total_bytes": int(number(row[6]) * 1024 * 1024) if number(row[6]) is not None else None,
            "memory_used_bytes": int(number(row[7]) * 1024 * 1024) if number(row[7]) is not None else None,
            "memory_free_bytes": int(number(row[8]) * 1024 * 1024) if number(row[8]) is not None else None,
            "power_draw_watts": number(row[9]),
            "power_limit_watts": number(row[10]),
            "processes": [],
        })
    result = {"available": True, "gpus": gpus, "errors": []}
    try:
        process_query = run_bounded([
            executable,
            "--query-compute-apps=gpu_uuid,pid,process_name,used_memory",
            "--format=csv,noheader,nounits",
        ], timeout=3)
        if process_query.returncode == 0:
            by_index = {gpu["index"]: gpu for gpu in gpus}
            for row in parse_csv_rows(process_query.stdout):
                if len(row) < 4:
                    continue
                index = uuid_to_index.get(row[0].strip())
                if index not in by_index:
                    continue
                memory_mib = number(row[3])
                by_index[index]["processes"].append({
                    "pid": int(number(row[1]) or 0),
                    "name": Path(row[2].strip()).name,
                    "used_memory_bytes": int(memory_mib * 1024 * 1024) if memory_mib is not None else None,
                })
        else:
            result["errors"].append("GPU process query failed: " + process_query.stderr.strip()[:300])
    except subprocess.TimeoutExpired:
        result["errors"].append("nvidia-smi process query timed out after 3 seconds")
    except OSError as exc:
        result["errors"].append("GPU process query failed: " + str(exc))
    return result


def collect_amd(sys_root):
    pattern = str(sys_root / "class" / "drm" / "card[0-9]*" / "device" / "gpu_busy_percent")
    gpus = []
    errors = []
    for busy_path in sorted(glob.glob(pattern)):
        device = Path(busy_path).parent
        try:
            vendor = read_text(device / "vendor", limit=64).strip().lower()
            if vendor != "0x1002":
                continue
            total_text = read_text(device / "mem_info_vram_total", limit=64).strip()
            used_text = read_text(device / "mem_info_vram_used", limit=64).strip()
            total = int(total_text)
            used = int(used_text)
            temperature = None
            temperature_paths = glob.glob(str(device / "hwmon" / "hwmon*" / "temp1_input"))
            if temperature_paths:
                raw_temperature = number(read_text(temperature_paths[0], limit=64))
                temperature = raw_temperature / 1000 if raw_temperature is not None else None
            gpus.append({
                "name": device.parent.name,
                "utilization_percent": number(read_text(busy_path, limit=64)),
                "memory_total_bytes": total,
                "memory_used_bytes": used,
                "memory_used_percent": percent(used, total),
                "temperature_c": temperature,
            })
        except (OSError, ValueError) as exc:
            errors.append(str(exc))
    if not gpus:
        result = unavailable("no readable AMD GPU sysfs metrics were found")
    else:
        result = {"available": True, "gpus": gpus}
    result["errors"] = errors
    return result


def collect_gpu(sys_root):
    nvidia = collect_nvidia()
    amd = collect_amd(sys_root)
    return {
        "available": bool(nvidia.get("available") or amd.get("available")),
        "nvidia": nvidia,
        "amd": amd,
    }


def collect_systemd():
    executable = shutil.which("systemctl")
    if not executable:
        return unavailable("systemctl was not found")
    try:
        completed = run_bounded([
            executable, "--failed", "--no-legend", "--no-pager", "--plain"
        ], timeout=2)
    except subprocess.TimeoutExpired:
        return unavailable("systemctl --failed timed out after 2 seconds")
    except OSError as exc:
        return unavailable("systemctl could not run: " + str(exc))
    if completed.returncode != 0:
        return unavailable("systemctl --failed failed: " + completed.stderr.strip()[:300])
    units = []
    for line in completed.stdout.splitlines():
        fields = line.split()
        if fields and fields[0] != "0":
            units.append(fields[0])
    return {
        "available": True,
        "failed_count": len(units),
        "failed_units": units[:50],
        "truncated": max(0, len(units) - 50),
    }


def evaluate(snapshot):
    warnings = []

    def add(severity, code, message, **subject):
        item = {"severity": severity, "code": code, "message": message}
        if subject:
            item["subject"] = subject
        warnings.append(item)

    memory = snapshot.get("memory", {})
    if memory.get("available"):
        used = memory.get("used_percent")
        if used is not None and used >= 95:
            add("critical", "memory_exhaustion", "Memory usage is at least 95%", used_percent=used)
        elif used is not None and used >= 90:
            add("warning", "memory_pressure", "Memory usage is at least 90%", used_percent=used)

    cpu = snapshot.get("cpu", {})
    load = cpu.get("load15_per_cpu")
    if load is not None and load > 2.0:
        add("critical", "sustained_cpu_saturation", "15-minute load exceeds two per logical CPU", load15_per_cpu=load)
    elif load is not None and load > 1.0:
        add("warning", "high_load", "15-minute load exceeds one per logical CPU", load15_per_cpu=load)

    for mount in snapshot.get("storage", {}).get("mounts", []):
        if not mount.get("available"):
            continue
        path = mount["mount_point"]
        for kind, value in (("disk", mount.get("used_percent")), ("inode", mount.get("inode_used_percent"))):
            if value is None:
                continue
            if value >= 95:
                add("critical", kind + "_exhaustion", kind + " usage is at least 95%", mount_point=path, used_percent=value)
            elif value >= 85:
                add("warning", kind + "_low", kind + " usage is at least 85%", mount_point=path, used_percent=value)
        if mount.get("read_only"):
            severity = "critical" if path == "/" else "warning"
            add(severity, "filesystem_read_only", "Filesystem is mounted read-only", mount_point=path)

    processes = snapshot.get("processes", {})
    old_zombies = [item for item in processes.get("zombies", [])
                   if item.get("elapsed_seconds") is not None and item["elapsed_seconds"] >= 60]
    if old_zombies:
        add("warning", "persistent_zombies", "Zombie processes older than 60 seconds require parent-process inspection",
            count=len(old_zombies), pids=[item["pid"] for item in old_zombies[:10]])
    old_blocked = [item for item in processes.get("uninterruptible", [])
                   if item.get("elapsed_seconds") is not None and item["elapsed_seconds"] >= 60]
    if old_blocked:
        add("warning", "persistent_uninterruptible", "Processes have remained in D state for at least 60 seconds",
            count=len(old_blocked), pids=[item["pid"] for item in old_blocked[:10]])

    gpu = snapshot.get("gpu", {})
    for vendor in ("nvidia", "amd"):
        for item in gpu.get(vendor, {}).get("gpus", []):
            temperature = item.get("temperature_c")
            if temperature is None:
                continue
            identity = {"vendor": vendor, "gpu": item.get("name"), "temperature_c": temperature}
            if temperature >= 90:
                add("critical", "gpu_temperature", "GPU temperature is at least 90 C", **identity)
            elif temperature >= 85:
                add("warning", "gpu_temperature", "GPU temperature is at least 85 C", **identity)

    systemd = snapshot.get("systemd", {})
    if systemd.get("failed_count"):
        add("warning", "systemd_failed_units", "systemd reports failed units",
            count=systemd["failed_count"], units=systemd.get("failed_units", [])[:10])

    snapshot["warnings"] = warnings
    if any(item["severity"] == "critical" for item in warnings):
        snapshot["status"] = "critical"
    elif warnings:
        snapshot["status"] = "warning"
    elif not any(snapshot.get(name, {}).get("available") for name in ("cpu", "memory", "storage")):
        snapshot["status"] = "unknown"
    else:
        snapshot["status"] = "ok"


def collect_errors(snapshot):
    errors = []
    for name, section in snapshot.items():
        if not isinstance(section, dict):
            continue
        if section.get("available") is False and section.get("reason"):
            errors.append({"collector": name, "error": section["reason"]})
        for error in section.get("errors", []):
            errors.append({"collector": name, "error": error})
    return errors


def human_bytes(value):
    if value is None:
        return "n/a"
    value = float(value)
    for unit in ("B", "KiB", "MiB", "GiB", "TiB", "PiB"):
        if abs(value) < 1024 or unit == "PiB":
            return f"{value:.1f} {unit}"
        value /= 1024
    return "n/a"


def format_text(snapshot):
    lines = [
        "STATUS  " + snapshot["status"].upper(),
        "TIME    " + snapshot["collected_at"],
    ]
    cpu = snapshot.get("cpu", {})
    if cpu.get("available"):
        lines.append(f"CPU     {cpu.get('used_percent')}% used; load15/CPU {cpu.get('load15_per_cpu', 'n/a')}")
    memory = snapshot.get("memory", {})
    if memory.get("available"):
        lines.append(
            f"RAM     {memory.get('used_percent')}% used; "
            f"available {human_bytes(memory.get('available_bytes'))}; "
            f"swap {human_bytes(memory.get('swap_used_bytes'))}"
        )
    for mount in snapshot.get("storage", {}).get("mounts", []):
        if mount.get("available"):
            lines.append(
                f"DISK    {mount['mount_point']}: {mount.get('used_percent')}% used; "
                f"available {human_bytes(mount.get('available_bytes'))}; "
                f"inodes {mount.get('inode_used_percent')}%"
            )
    processes = snapshot.get("processes", {})
    if processes.get("available"):
        lines.append(
            f"PROCS   {processes.get('total')} total; "
            f"{processes.get('zombie_count')} zombie; "
            f"{processes.get('uninterruptible_count')} D-state"
        )
    gpu = snapshot.get("gpu", {})
    for vendor in ("nvidia", "amd"):
        for item in gpu.get(vendor, {}).get("gpus", []):
            lines.append(
                f"GPU     {vendor} {item.get('name')}: {item.get('utilization_percent')}% util; "
                f"VRAM {human_bytes(item.get('memory_used_bytes'))}/"
                f"{human_bytes(item.get('memory_total_bytes'))}; temp {item.get('temperature_c')} C"
            )
    for warning in snapshot.get("warnings", []):
        lines.append(f"{warning['severity'].upper()}  {warning['code']}: {warning['message']}")
    for error in snapshot.get("collection", {}).get("errors", []):
        lines.append(f"DATA    {error['collector']}: {error['error']}")
    lines.append("ACTION  none; read-only snapshot")
    return "\n".join(lines) + "\n"


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--format", choices=("json", "text"), default="json")
    parser.add_argument("--sample-ms", type=int, default=200, help="CPU sample interval, 100-2000 ms")
    parser.add_argument("--top", type=int, default=5, help="Number of high-RSS processes, 1-20")
    parser.add_argument("--mount", action="append", default=[], help="Add an explicit local mount point; repeatable")
    parser.add_argument("--include-network", action="store_true", help="Also stat network mounts; may block on a failed mount")
    parser.add_argument("--no-gpu", action="store_true", help="Skip all GPU collection")
    parser.add_argument("--no-processes", action="store_true", help="Skip /proc process enumeration")
    parser.add_argument("--no-services", action="store_true", help="Skip systemctl --failed")
    args = parser.parse_args(argv)
    if not 100 <= args.sample_ms <= 2000:
        parser.error("--sample-ms must be between 100 and 2000")
    if not 1 <= args.top <= 20:
        parser.error("--top must be between 1 and 20")
    return args


def main(argv=None):
    args = parse_args(argv)
    started = time.perf_counter()
    proc_root = Path("/proc")
    sys_root = Path("/sys")
    snapshot = {
        "schema_version": SCHEMA_VERSION,
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "status": "unknown",
        "cpu": collect_cpu(proc_root, args.sample_ms),
        "memory": collect_memory(proc_root),
        "pressure": collect_pressure(proc_root),
        "storage": collect_storage(proc_root, args.mount, args.include_network),
    }
    if not args.no_processes:
        snapshot["processes"] = collect_processes(proc_root, args.top)
    if not args.no_gpu:
        snapshot["gpu"] = collect_gpu(sys_root)
    if not args.no_services:
        snapshot["systemd"] = collect_systemd()
    snapshot["collection"] = {
        "duration_ms": round((time.perf_counter() - started) * 1000, 1),
        "sample_ms": args.sample_ms,
        "network_mounts_included": args.include_network,
        "read_only": True,
        "errors": [],
    }
    evaluate(snapshot)
    snapshot["collection"]["errors"] = collect_errors(snapshot)
    if args.format == "text":
        sys.stdout.write(format_text(snapshot))
    else:
        sys.stdout.write(json.dumps(snapshot, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    if snapshot["status"] in {"warning", "critical"}:
        return 1
    if snapshot["status"] == "unknown":
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except BrokenPipeError:
        sys.exit(0)
    except Exception as exc:
        sys.stdout.write(json.dumps({
            "schema_version": SCHEMA_VERSION,
            "status": "unknown",
            "collection": {"read_only": True, "errors": [{"collector": "main", "error": str(exc)}]},
        }, ensure_ascii=False, indent=2) + "\n")
        sys.exit(2)
