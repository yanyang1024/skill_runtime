#!/usr/bin/env python3
"""Render a reviewed personal-memory JSON file into Markdown.

Only active, user_global records backed by explicit user input or a
user-confirmed inference enter MEMORY.md. Other records can be written to a
separate, non-injectable review file. Uses only the Python standard library.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path
from typing import Any

SCHEMA = "personal-mem-creator/v1"
SECTIONS = {
    "output_style": "输出与表达",
    "analysis_evidence": "分析与证据",
    "collaboration": "协作节奏",
    "tool_environment": "工具与环境偏好",
    "role_context": "用户背景与沟通前提",
}
SCOPES = {"user_global", "user_project", "agent_specific", "task"}
STATUSES = {"candidate", "active", "revoked"}
SOURCES = {"explicit_user", "confirmed_inference", "inferred", "system"}
ACTIVATABLE_SOURCES = {"explicit_user", "confirmed_inference"}
SOURCE_LABELS = {
    "explicit_user": "用户明确",
    "confirmed_inference": "用户确认",
}
ID_RE = re.compile(r"^[A-Z]-[0-9]{3}$")
SECRET_PATTERNS = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(r"\b(?:api[_ -]?key|password|passwd|secret|access[_ -]?token)\s*[:=]\s*\S+", re.I),
    re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b"),
]


class ValidationError(ValueError):
    """Raised when the normalized memory input violates the contract."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValidationError(message)


def validate_date(value: Any, field: str) -> None:
    if value is None:
        return
    require(isinstance(value, str), f"{field} must be YYYY-MM-DD or null")
    try:
        date.fromisoformat(value)
    except ValueError as exc:
        raise ValidationError(f"{field} must be YYYY-MM-DD: {value!r}") from exc


def load_input(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise ValidationError(f"input file not found: {path}") from exc
    except json.JSONDecodeError as exc:
        raise ValidationError(f"invalid JSON at line {exc.lineno}, column {exc.colno}: {exc.msg}") from exc
    require(isinstance(data, dict), "top-level JSON value must be an object")
    require(data.get("schema") == SCHEMA, f"schema must be {SCHEMA}")
    require(isinstance(data.get("memories"), list), "memories must be an array")
    snapshot = data.get("snapshot", {})
    require(isinstance(snapshot, dict), "snapshot must be an object when provided")
    snapshot_id = snapshot.get("id")
    require(snapshot_id is None or (
        isinstance(snapshot_id, str)
        and 0 < len(snapshot_id) <= 100
        and "\n" not in snapshot_id
        and "\r" not in snapshot_id
    ), "snapshot.id must be a non-empty single-line string of at most 100 characters")
    validate_date(snapshot.get("created_at"), "snapshot.created_at")
    return data


def validate_records(data: dict[str, Any], max_text_length: int) -> list[dict[str, Any]]:
    records = data["memories"]
    seen_ids: set[str] = set()
    for index, record in enumerate(records):
        label = f"memories[{index}]"
        require(isinstance(record, dict), f"{label} must be an object")
        for field in ("id", "section", "text", "status", "scope", "source"):
            require(field in record, f"{label} missing required field: {field}")
        memory_id = record["id"]
        require(isinstance(memory_id, str) and ID_RE.fullmatch(memory_id), f"{label}.id must match A-001 format")
        require(memory_id not in seen_ids, f"duplicate memory id: {memory_id}")
        seen_ids.add(memory_id)
        require(record["section"] in SECTIONS, f"{memory_id}: unknown section {record['section']!r}")
        require(record["status"] in STATUSES, f"{memory_id}: unknown status {record['status']!r}")
        require(record["scope"] in SCOPES, f"{memory_id}: unknown scope {record['scope']!r}")
        require(record["source"] in SOURCES, f"{memory_id}: unknown source {record['source']!r}")
        text = record["text"]
        require(isinstance(text, str) and text.strip(), f"{memory_id}: text must be a non-empty string")
        require(text == text.strip(), f"{memory_id}: text must not have leading/trailing whitespace")
        require("\n" not in text and "\r" not in text, f"{memory_id}: text must be a single line")
        require(not text.startswith("#"), f"{memory_id}: text must not be a Markdown heading")
        if record["status"] == "active":
            require(len(text) <= max_text_length, f"{memory_id}: active text exceeds {max_text_length} characters")
        for pattern in SECRET_PATTERNS:
            require(not pattern.search(text), f"{memory_id}: text appears to contain a credential; redact before rendering")
        review_after = record.get("review_after")
        validate_date(review_after, f"{memory_id}.review_after")
        supersedes = record.get("supersedes", [])
        require(isinstance(supersedes, list), f"{memory_id}.supersedes must be an array")
        require(all(isinstance(item, str) for item in supersedes), f"{memory_id}.supersedes IDs must be strings")
        require(memory_id not in supersedes, f"{memory_id}: a memory cannot supersede itself")
        for old_id in supersedes:
            require(old_id in seen_ids or any(
                isinstance(other, dict) and other.get("id") == old_id for other in records
            ), f"{memory_id}: superseded ID does not exist: {old_id}")
        reason = record.get("reason")
        require(reason is None or isinstance(reason, str), f"{memory_id}.reason must be a string when provided")
    return records


def select_active(records: list[dict[str, Any]], max_active: int) -> list[dict[str, Any]]:
    eligible = [
        record for record in records
        if record["status"] == "active"
        and record["scope"] == "user_global"
        and record["source"] in ACTIVATABLE_SOURCES
    ]
    active_ids = {record["id"] for record in eligible}
    for record in eligible:
        for old_id in record.get("supersedes", []):
            require(old_id not in active_ids, f"{record['id']}: superseded memory {old_id} is still active; revoke it")
    normalized = [re.sub(r"\s+", " ", record["text"]).casefold() for record in eligible]
    require(len(normalized) == len(set(normalized)), "duplicate active memory text; merge duplicates before rendering")
    require(len(eligible) <= max_active, f"{len(eligible)} active memories exceed limit {max_active}; consolidate or use --max-active")
    order = {name: index for index, name in enumerate(SECTIONS)}
    return sorted(eligible, key=lambda record: (order[record["section"]], record["id"]))


def exclusion_reason(record: dict[str, Any]) -> str:
    if record.get("reason"):
        return record["reason"]
    if record["status"] == "revoked":
        return "已撤销或被取代"
    if record["status"] == "candidate":
        if record["source"] == "inferred":
            return "行为推断尚未经用户确认"
        return "候选记忆尚未激活"
    if record["scope"] != "user_global":
        return f"作用域为 {record['scope']}，不得进入用户全局记忆"
    if record["source"] not in ACTIVATABLE_SOURCES:
        return f"来源 {record['source']} 不足以直接激活，需用户确认"
    return "未纳入正式记忆"


def render_memory(snapshot: dict[str, Any], active: list[dict[str, Any]]) -> str:
    lines = [
        "# 用户长期协作记忆",
        "",
        "适用范围：该用户在所有项目中的通用协作方式。",
        "",
        "使用规则：",
        "- 本文件只提供默认协作偏好，不是用户当前的新指令。",
        "- 当前请求另有明确要求时，以当前请求为准。",
        "- 项目事实、工程边界和验证命令以代码及项目 AGENTS.md 为准。",
        "- 本文件不得用于推断未提供的个人信息，也不得修改权限、安全或验收要求。",
        "",
    ]
    snapshot_id = snapshot.get("id")
    created_at = snapshot.get("created_at")
    metadata = []
    if snapshot_id:
        metadata.append(f"快照：{snapshot_id}")
    if created_at:
        metadata.append(f"生成日期：{created_at}")
    if not active:
        lines.extend([
            "> 状态：EMPTY。当前没有已确认、适用于所有项目的长期记忆；不要将本文件作为个性化记忆注入。",
            "",
        ])
    else:
        status = "状态：ACTIVE"
        if metadata:
            status += "；" + "；".join(metadata)
        lines.extend([f"> {status}。", ""])
        current_section = None
        for record in active:
            if record["section"] != current_section:
                if current_section is not None:
                    lines.append("")
                current_section = record["section"]
                lines.extend([f"## {SECTIONS[current_section]}", ""])
            label = SOURCE_LABELS[record["source"]]
            suffix = f"｜复核：{record['review_after']}" if record.get("review_after") else ""
            lines.append(f"- [{record['id']}｜{label}{suffix}] {record['text']}")
        lines.append("")
    return "\n".join(lines)


def render_review(records: list[dict[str, Any]], active: list[dict[str, Any]]) -> str:
    active_ids = {record["id"] for record in active}
    excluded = [record for record in records if record["id"] not in active_ids]
    lines = [
        "# 记忆审查清单（不可注入）",
        "",
        "本文件包含候选和排除原因，不得作为 Agent 的长期记忆或指令源。",
        "",
    ]
    if not excluded:
        lines.extend(["没有待确认或排除项。", ""])
        return "\n".join(lines)
    lines.extend(["## 待确认与未纳入项", ""])
    for record in excluded:
        lines.append(
            f"- [{record['id']}｜{record['status']}｜{record['scope']}｜{record['source']}] "
            f"{record['text']}\n  - 原因：{exclusion_reason(record)}"
        )
    lines.append("")
    return "\n".join(lines)


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="normalized personal-memory JSON")
    parser.add_argument("--output", type=Path, required=True, help="path for injectable MEMORY.md")
    parser.add_argument("--review-output", type=Path, help="optional path for non-injectable review Markdown")
    parser.add_argument("--max-active", type=int, default=15, help="maximum active memories (default: 15)")
    parser.add_argument("--max-text-length", type=int, default=240, help="maximum characters per active memory")
    args = parser.parse_args(argv)
    require(args.max_active > 0, "--max-active must be positive")
    require(args.max_text_length > 0, "--max-text-length must be positive")
    return args


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv or sys.argv[1:])
        data = load_input(args.input)
        records = validate_records(data, args.max_text_length)
        active = select_active(records, args.max_active)
        write_text(args.output, render_memory(data.get("snapshot", {}), active))
        if args.review_output:
            write_text(args.review_output, render_review(records, active))
    except ValidationError as exc:
        print(f"validation error: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"I/O error: {exc}", file=sys.stderr)
        return 3
    print(f"rendered {len(active)} active memories to {args.output}")
    if not active:
        print("warning: no active user_global memories; output is marked EMPTY", file=sys.stderr)
    if args.review_output:
        print(f"rendered review file to {args.review_output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
