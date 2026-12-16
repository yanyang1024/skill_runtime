from __future__ import annotations

import json
import re
import time
from abc import ABC, abstractmethod
from collections.abc import Callable, Iterator
from typing import Any

import httpx

from ..config import Settings


class LLMError(RuntimeError):
    pass


class RunCancelled(RuntimeError):
    pass


class LLMAdapter(ABC):
    name: str = "llm"

    @abstractmethod
    def stream(self, messages: list[dict[str, str]], cancel_check: Callable[[], bool]) -> Iterator[str]:
        raise NotImplementedError

    @abstractmethod
    def complete_json(self, messages: list[dict[str, str]], task: str) -> str:
        raise NotImplementedError


def extract_json(text: str) -> dict[str, Any]:
    """Parse JSON even when a model wraps it in a code fence or adds a short prefix."""
    cleaned = (text or "").strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.I)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        value = json.loads(cleaned)
        if isinstance(value, dict):
            return value
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        value = json.loads(cleaned[start : end + 1])
        if isinstance(value, dict):
            return value
    raise LLMError("模型没有返回合法的 JSON 对象")


_EVIDENCE_RE = re.compile(
    r"\[(E\d+)\]\s*([^\n]*)\n(?:来源：[^\n]*\n)?(?:位置：[^\n]*\n)?内容：\n([\s\S]*?)(?=\n\n\[E\d+\]|\n\n请|\Z)"
)


def _parse_evidence(prompt: str) -> list[dict[str, str]]:
    found: list[dict[str, str]] = []
    for match in _EVIDENCE_RE.finditer(prompt):
        found.append({"id": match.group(1), "title": match.group(2).strip(), "text": match.group(3).strip()})
    return found


class MockLLM(LLMAdapter):
    """Deterministic local stand-in used by tests and first-run demos."""

    name = "mock-reader"

    def _answer(self, prompt: str) -> tuple[str, list[dict[str, str]]]:
        evidence = _parse_evidence(prompt)
        question = ""
        qmatch = re.search(r"问题：([^\n]+)", prompt)
        if qmatch:
            question = qmatch.group(1).strip()
        if not evidence:
            return (
                "所选内容不足以回答。可以扩大选择范围、附上更多段落，或把资料加入本次上下文后再问。",
                [],
            )
        first = evidence[0]
        excerpt = re.sub(r"\s+", " ", first["text"]).strip()
        if len(excerpt) > 180:
            excerpt = excerpt[:180] + "…"
        second = evidence[1] if len(evidence) > 1 else None
        lines = [
            "（模拟模型回答，用于在未连接内网模型时验证阅读流程。）",
            "",
            f"针对“{question or '所选内容'}”，可以先抓住原文这一段：",
            "",
            f"> {excerpt}",
            "",
            f"我的理解是：这段内容的核心意思需要结合上下文来把握，但它首先应当被当作作者在这一处的直接陈述来阅读，而不是脱离原文的自由联想 [{first['id']}]。",
        ]
        if "解释" in question or "什么意思" in question:
            lines = [
                "（模拟模型回答，用于在未连接内网模型时验证阅读流程。）",
                "",
                "先看原文依据：",
                "",
                f"> {excerpt}",
                "",
                f"可以用更直白的话理解为：作者在这里先给出一个关键判断，后面的论述都围绕它展开。阅读时可以追问：这个判断的依据是什么、它有没有例外。 [{first['id']}]",
            ]
        if second:
            excerpt2 = re.sub(r"\s+", " ", second["text"]).strip()
            if len(excerpt2) > 120:
                excerpt2 = excerpt2[:120] + "…"
            lines.extend(
                [
                    "",
                    f"把另一处放在一起看，可以互相补充：{excerpt2} [{second['id']}]",
                ]
            )
        lines.extend(["", "如果你愿意，可以继续追问“这里的依据是什么”，或把自己的理解写成一次快照。"])
        return "\n".join(lines), evidence

    def stream(self, messages: list[dict[str, str]], cancel_check: Callable[[], bool]) -> Iterator[str]:
        prompt = messages[-1]["content"] if messages else ""
        answer, _ = self._answer(prompt)
        # Chunk by short runs so the run/SSE UI is exercised without being slow.
        step = 7
        for i in range(0, len(answer), step):
            if cancel_check():
                raise RunCancelled()
            yield answer[i : i + step]
            time.sleep(0.018)

    def complete_json(self, messages: list[dict[str, str]], task: str) -> str:
        prompt = messages[-1]["content"] if messages else ""
        evidence = _parse_evidence(prompt)
        if task == "compare":
            columns = ["维度", "原文要点"]
            rows: list[dict[str, Any]] = []
            if evidence:
                for item in evidence[:6]:
                    snippet = re.sub(r"\s+", " ", item["text"]).strip()
                    if len(snippet) > 150:
                        snippet = snippet[:150] + "…"
                    rows.append({"维度": item["title"][:40], "原文要点": snippet, "evidence_ids": [item["id"]]})
            else:
                rows.append({"维度": "缺少依据", "原文要点": "没有可用的原文选区。", "evidence_ids": []})
            return json.dumps(
                {
                    "summary": "（模拟对比）下面按证据来源并列展示各自要点；把多段放在一起看，比只读单独一段更容易发现它们各自回答了问题的哪一部分。",
                    "columns": columns,
                    "rows": rows,
                },
                ensure_ascii=False,
            )
        if task == "note":
            title = "阅读笔记（模拟草稿）"
            body_parts = ["# 阅读笔记（模拟草稿）", "", "> 这是根据所选原文生成的草稿，请确认或修改后再保存。", ""]
            for item in evidence[:5]:
                snippet = re.sub(r"\s+", " ", item["text"]).strip()
                if len(snippet) > 220:
                    snippet = snippet[:220] + "…"
                body_parts.append(f"- {snippet} [{item['id']}]")
            if not evidence:
                body_parts.append("- 请选择要整理的原文范围。")
            return json.dumps({"title": title, "body_md": "\n".join(body_parts)}, ensure_ascii=False)
        if task == "assess":
            recall = ""
            m = re.search(r"我的复述：\n([\s\S]*?)(?:\n\n|\Z)", prompt)
            if m:
                recall = m.group(1).strip()
            first = evidence[0] if evidence else None
            items: list[dict[str, Any]] = []
            if first:
                quote = re.sub(r"\s+", " ", first["text"]).strip()[:80]
                items.append(
                    {
                        "category": "partial",
                        "user_claim": recall[:120],
                        "source_quote": quote,
                        "evidence_id": first["id"],
                        "note": "（模拟评估）你的复述覆盖了原文的部分内容，但还没有把原文的限定条件和上下文说清楚。",
                    }
                )
                if len(evidence) > 1:
                    items.append(
                        {
                            "category": "not_in_source",
                            "user_claim": "",
                            "source_quote": re.sub(r"\s+", " ", evidence[1]["text"]).strip()[:80],
                            "evidence_id": evidence[1]["id"],
                            "note": "（模拟评估）这一处原文要点在复述里没有出现，建议回读。",
                        }
                    )
            else:
                items.append(
                    {
                        "category": "not_in_source",
                        "user_claim": recall[:120],
                        "source_quote": "",
                        "evidence_id": "",
                        "note": "没有可用于核对的原文范围。",
                    }
                )
            coverage = 0.5 if first and len(evidence) > 1 else (0.6 if first else 0.0)
            return json.dumps(
                {
                    "summary": "（模拟评估）这是一次基于所选原文的对照，不是对理解能力的评分。重点看下面几类差异，再决定是否回读。",
                    "items": items,
                    "coverage_ratio": coverage,
                    "suggested_reread": [i["evidence_id"] for i in items if i["category"] in ("not_in_source", "partial")],
                    "limitations": "当前使用模拟模型，只展示流程与反馈结构；接入真实模型后仍需把反馈当作参考，并以原文为准。",
                },
                ensure_ascii=False,
            )
        return json.dumps({"summary": "（模拟结果）"}, ensure_ascii=False)


class OpenAICompatibleLLM(LLMAdapter):
    def __init__(self, settings: Settings):
        self.base_url = settings.llm_base_url.rstrip("/")
        self.model = settings.llm_model
        self.api_key = settings.llm_api_key
        self.extra_body = dict(settings.llm_extra_body or {})
        self.timeout = settings.llm_timeout
        self.json_mode = settings.llm_json_mode
        self.name = f"openai:{self.model}"
        if not self.base_url:
            raise LLMError("已选择 openai 模式，但没有配置 AI_READER_LLM_BASE_URL")
        if not self.model:
            raise LLMError("没有配置 AI_READER_LLM_MODEL")

    @property
    def url(self) -> str:
        if self.base_url.endswith("/chat/completions"):
            return self.base_url
        return self.base_url + "/chat/completions"

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _payload(self, messages: list[dict[str, str]], stream: bool, task: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"model": self.model, "messages": messages, "stream": stream}
        payload.update(self.extra_body)
        if task and self.json_mode:
            payload["response_format"] = {"type": "json_object"}
        return payload

    def _raise_for_status(self, response: httpx.Response) -> None:
        if response.status_code >= 400:
            body = response.read().decode("utf-8", "replace")[:1000]
            raise LLMError(f"模型端点返回 {response.status_code}: {body}")

    def stream(self, messages: list[dict[str, str]], cancel_check: Callable[[], bool]) -> Iterator[str]:
        payload = self._payload(messages, True)
        timeout = httpx.Timeout(connect=10.0, read=self.timeout, write=30.0, pool=10.0)
        try:
            with httpx.Client(timeout=timeout) as client:
                with client.stream("POST", self.url, headers=self._headers(), json=payload) as response:
                    self._raise_for_status(response)
                    content_type = response.headers.get("content-type", "")
                    if "text/event-stream" not in content_type:
                        raw = response.read()
                        try:
                            data = json.loads(raw.decode("utf-8", "replace"))
                            text = data["choices"][0]["message"]["content"] or ""
                        except Exception as exc:
                            raise LLMError("模型端点没有返回可解析的流式内容") from exc
                        if text:
                            yield text
                        return
                    for line in response.iter_lines():
                        if cancel_check():
                            raise RunCancelled()
                        if not line:
                            continue
                        line = line.strip()
                        if line.startswith(":"):
                            continue
                        if not line.startswith("data:"):
                            continue
                        data_text = line[5:].strip()
                        if data_text == "[DONE]":
                            break
                        try:
                            data = json.loads(data_text)
                        except json.JSONDecodeError:
                            continue
                        if data.get("error"):
                            raise LLMError(str(data["error"].get("message", data["error"])) if isinstance(data["error"], dict) else str(data["error"]))
                        choices = data.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or choices[0].get("message") or {}
                        # reasoning_content / reasoning is intentionally not shown as the answer.
                        text = delta.get("content")
                        if text:
                            yield text
        except RunCancelled:
            raise
        except LLMError:
            raise
        except httpx.TimeoutException as exc:
            raise LLMError("模型请求超时") from exc
        except httpx.HTTPError as exc:
            raise LLMError(f"无法连接模型端点: {exc}") from exc

    def complete_json(self, messages: list[dict[str, str]], task: str) -> str:
        payload = self._payload(messages, False, task)
        timeout = httpx.Timeout(connect=10.0, read=self.timeout, write=30.0, pool=10.0)
        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.post(self.url, headers=self._headers(), json=payload)
                self._raise_for_status(response)
                data = response.json()
                content = data["choices"][0]["message"].get("content") or ""
                return content
        except LLMError:
            raise
        except httpx.TimeoutException as exc:
            raise LLMError("模型请求超时") from exc
        except Exception as exc:
            if isinstance(exc, httpx.HTTPError):
                raise LLMError(f"无法连接模型端点: {exc}") from exc
            raise LLMError(f"模型响应解析失败: {exc}") from exc


def make_llm(settings: Settings) -> LLMAdapter:
    if settings.llm_mode == "openai":
        return OpenAICompatibleLLM(settings)
    return MockLLM()
