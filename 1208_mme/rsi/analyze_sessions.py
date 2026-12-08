from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "source_notes" / "ses_files"
OUT = ROOT / "analysis"
OUT.mkdir(exist_ok=True)

FILES = [
    SRC / "session-ses_105d.md",
    SRC / "session-ses_ec0f.md",
    SRC / "session-ses_f28f.md",
    SRC / "session-ses_f526_clean.md",
]

ERROR_RE = re.compile(
    r"(?:\berror\b|\bfailed\b|\bexception\b|\btraceback\b|could not|not found|"
    r"no such file|permission denied|timed? ?out|command not found|nonzero|exit code [1-9])",
    re.I,
)
PREFERENCE_RE = re.compile(
    r"(?:不要|不用|先别|先不要|必须|一定|默认|总是|以后|之后|请用|请按|按你的计划|"
    r"保留|不要急|先了解|先理解|直接|不要修改|不要删除|我希望|我需要|请你先)"
)


def clean_text(raw: bytes) -> str:
    text = raw.decode("utf-8")
    text = "".join(c for c in text if ord(c) >= 32 or c in "\n\r\t")
    return text.replace("\r\n", "\n").replace("\r", "\n")


def fenced_value(block: str, label: str, start: int = 0) -> str:
    pos = block.find(label, start)
    if pos < 0:
        return ""
    match = re.search(r"```(?:json)?\n(.*?)\n```", block[pos:], re.S)
    return match.group(1) if match else ""


def compact(text: str, limit: int = 700) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit] + ("…" if len(text) > limit else "")


def parse(path: Path) -> dict:
    text = clean_text(path.read_bytes())
    lines = text.splitlines()
    title = next((line[2:].strip() for line in lines if line.startswith("# ")), path.stem)
    session_id = re.search(r"\*\*Session ID:\*\*\s*(\S+)", text)
    created = re.search(r"\*\*Created:\*\*\s*(.+)", text)
    updated = re.search(r"\*\*Updated:\*\*\s*(.+)", text)
    header_re = re.compile(r"^## (User|Assistant)(?:\s+\((.*?)\))?\s*$", re.M)
    matches = list(header_re.finditer(text))
    messages = []
    tools = []
    for idx, match in enumerate(matches):
        start = match.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        block = text[start:end]
        role = match.group(1)
        header = match.group(2) or ""
        line_no = text.count("\n", 0, start) + 1
        body = block[match.end() - start :].strip("\n- \n")
        message = {
            "index": idx,
            "role": role,
            "header": header,
            "line": line_no,
            "text": compact(body, 1600),
        }
        messages.append(message)
        if role != "Assistant":
            continue
        for tool_match in re.finditer(r"\*\*Tool:\s*([^*\n]+?)\*\*", block):
            name = tool_match.group(1).strip()
            input_text = fenced_value(block, "**Input:**", tool_match.start())
            output_text = fenced_value(block, "**Output:**", tool_match.start())
            input_json = None
            try:
                input_json = json.loads(input_text) if input_text else None
            except json.JSONDecodeError:
                pass
            tool_line = text.count("\n", 0, start + tool_match.start()) + 1
            tools.append(
                {
                    "message_index": idx,
                    "line": tool_line,
                    "name": name,
                    "input": input_json if input_json is not None else compact(input_text, 500),
                    "input_raw": compact(input_text, 900),
                    "output": compact(output_text, 1200),
                    "error_candidate": bool(ERROR_RE.search(output_text)),
                }
            )

    user_messages = []
    for message in messages:
        if message["role"] == "User":
            user_messages.append(
                {
                    "index": message["index"],
                    "line": message["line"],
                    "text": message["text"],
                    "preference_candidate": bool(PREFERENCE_RE.search(message["text"])),
                }
            )

    tool_counts = Counter(t["name"] for t in tools)
    skill_counts = Counter()
    for tool in tools:
        if tool["name"] == "skill" and isinstance(tool["input"], dict):
            skill_counts[str(tool["input"].get("name", "unknown"))] += 1
        if tool["name"] == "bash" and isinstance(tool["input"], dict):
            command = str(tool["input"].get("command", ""))
            for skill in re.findall(r"skills/([A-Za-z0-9_.-]+)", command):
                skill_counts[skill] += 1

    return {
        "file": path.name,
        "title": title,
        "session_id": session_id.group(1) if session_id else "",
        "created": created.group(1).strip() if created else "",
        "updated": updated.group(1).strip() if updated else "",
        "line_count": len(lines),
        "message_counts": dict(Counter(m["role"] for m in messages)),
        "tool_call_count": len(tools),
        "tool_counts": dict(tool_counts.most_common()),
        "skill_counts": dict(skill_counts.most_common()),
        "error_candidate_count": sum(t["error_candidate"] for t in tools),
        "preference_candidate_count": sum(u["preference_candidate"] for u in user_messages),
        "user_messages": user_messages,
        "error_candidates": [t for t in tools if t["error_candidate"]],
        "tools": tools,
        "messages": messages,
    }


def main() -> None:
    results = [parse(path) for path in FILES]
    (OUT / "sessions_full.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    summaries = []
    for result in results:
        summary = {k: v for k, v in result.items() if k not in {"tools", "messages"}}
        summaries.append(summary)
    (OUT / "sessions_summary.json").write_text(
        json.dumps(summaries, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    for result in results:
        print("\n===", result["file"], "===")
        print(result["title"], result["session_id"])
        print("messages=", result["message_counts"], "tools=", result["tool_call_count"])
        print("tool_counts=", result["tool_counts"])
        print("skills=", result["skill_counts"])
        print("error_candidates=", result["error_candidate_count"], "preference_candidates=", result["preference_candidate_count"])
        print("users=")
        for user in result["user_messages"]:
            print(f"  L{user['line']} pref={user['preference_candidate']}: {compact(user['text'], 260)}")
        print("errors=")
        for error in result["error_candidates"][:8]:
            print(f"  L{error['line']} {error['name']}: {compact(error['output'], 240)}")


if __name__ == "__main__":
    main()
