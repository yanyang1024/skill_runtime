from __future__ import annotations

import json
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from ..config import Settings


class KBError(RuntimeError):
    pass


@dataclass
class KnowledgeBaseInfo:
    id: str
    name: str
    description: str = ""
    provider: str = "mock"


class KnowledgeAdapter(ABC):
    provider: str = "mock"

    @abstractmethod
    def list_collections(self) -> list[KnowledgeBaseInfo]:
        raise NotImplementedError

    @abstractmethod
    def search(self, query: str, kb_ids: list[str], limit: int = 4) -> list[dict[str, Any]]:
        """Return normalized external evidence items.

        Each item: kb_id, kb_name, knowledge_id, title, content, score, locator.
        """
        raise NotImplementedError

    def upload(self, kb_id: str, filename: str, content: bytes, media_type: str) -> dict[str, Any]:
        raise KBError("当前知识库适配器不支持上传")


class MockKnowledge(KnowledgeAdapter):
    provider = "mock"

    def list_collections(self) -> list[KnowledgeBaseInfo]:
        return [
            KnowledgeBaseInfo("mock-general", "示例知识库（Mock）", "未连接内网知识库时用于验证检索与引用流程"),
            KnowledgeBaseInfo("mock-methods", "方法资料库（Mock）", "示例：研究方法与写作规范"),
        ]

    def search(self, query: str, kb_ids: list[str], limit: int = 4) -> list[dict[str, Any]]:
        if not kb_ids:
            return []
        kb_names = {item.id: item.name for item in self.list_collections()}
        base = [
            {
                "kb_id": kb_ids[0],
                "kb_name": kb_names.get(kb_ids[0], "示例知识库（Mock）"),
                "knowledge_id": "mock-knowledge-1",
                "title": "知识库示例片段：如何带着问题阅读",
                "content": "带着问题阅读时，先明确自己想弄懂什么，再把原文中的关键句与自己的问题对应起来；遇到不一致的地方，先标记出来，而不是立刻用已有印象覆盖原文。（模拟知识库片段）",
                "score": 0.93,
                "locator": {"kind": "kb", "chunk_id": "mock-chunk-1"},
            },
            {
                "kb_id": kb_ids[-1],
                "kb_name": kb_names.get(kb_ids[-1], "示例知识库（Mock）"),
                "knowledge_id": "mock-knowledge-2",
                "title": "知识库示例片段：区分原文事实与个人推论",
                "content": "阅读记录中最好把原文陈述、自己的推论与外部知识分开。评价理解时，应指出每一条判断对应的原文依据，并保留不确定性。（模拟知识库片段）",
                "score": 0.87,
                "locator": {"kind": "kb", "chunk_id": "mock-chunk-2"},
            },
        ]
        # A tiny query-aware touch makes the mock feel less static during demos.
        if any(word in query for word in ("评估", "理解", "偏离", "正确")):
            base[1]["score"] = 0.97
            base.insert(0, base.pop(1))
        return base[:limit]

    def upload(self, kb_id: str, filename: str, content: bytes, media_type: str) -> dict[str, Any]:
        return {
            "knowledge_id": f"mock-upload-{abs(hash((kb_id, filename, len(content)))) % 1000000}",
            "status": "completed",
            "title": filename,
            "kb_id": kb_id,
        }


def _unwrap(payload: Any) -> Any:
    if isinstance(payload, dict) and "data" in payload:
        return payload["data"]
    return payload


class WeKnoraKnowledge(KnowledgeAdapter):
    """Maps the reader's knowledge contract onto WeKnora-style HTTP endpoints.

    Public WeKnora main-branch paths are used as defaults. An intranet fork can
    subclass this adapter or adjust endpoint paths without touching product logic.
    """

    provider = "weknora"

    def __init__(self, settings: Settings):
        self.base_url = settings.kb_base_url.rstrip("/")
        self.api_key = settings.kb_api_key
        self.tenant_id = settings.kb_tenant_id
        self.timeout = settings.kb_timeout
        if not self.base_url:
            raise KBError("已选择 weknora 模式，但没有配置 AI_READER_KB_BASE_URL")
        self._collections: list[KnowledgeBaseInfo] | None = None

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.tenant_id:
            headers["X-Tenant-ID"] = self.tenant_id
        return headers

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        url = path if path.startswith("http") else self.base_url + path
        try:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.request(method, url, headers=self._headers(), **kwargs)
                if response.status_code >= 400:
                    raise KBError(f"知识库接口返回 {response.status_code}: {response.text[:500]}")
                return _unwrap(response.json())
        except KBError:
            raise
        except httpx.HTTPError as exc:
            raise KBError(f"无法连接知识库: {exc}") from exc
        except ValueError as exc:
            raise KBError("知识库返回了非 JSON 内容") from exc

    def list_collections(self) -> list[KnowledgeBaseInfo]:
        if self._collections is not None:
            return self._collections
        data = self._request("GET", "/api/v1/knowledge-bases")
        if isinstance(data, dict):
            data = data.get("items") or data.get("knowledge_bases") or data.get("list") or []
        out: list[KnowledgeBaseInfo] = []
        for item in data or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            out.append(
                KnowledgeBaseInfo(
                    id=str(item["id"]),
                    name=str(item.get("name") or item.get("id")),
                    description=str(item.get("description") or ""),
                    provider=self.provider,
                )
            )
        self._collections = out
        return out

    def _normalize_hit(self, hit: dict[str, Any], kb_id: str, kb_name: str) -> dict[str, Any]:
        locator: dict[str, Any] = {"kind": "kb", "chunk_id": hit.get("id"), "knowledge_id": hit.get("knowledge_id")}
        source_locators = hit.get("source_locators") or []
        if isinstance(source_locators, list) and source_locators:
            first = source_locators[0] or {}
            locator = {
                "kind": "kb",
                "chunk_id": hit.get("id"),
                "knowledge_id": hit.get("knowledge_id"),
                "page": first.get("page"),
                "bbox": first.get("bbox"),
                "quote": first.get("quote"),
                "sheet": first.get("sheet"),
                "row_start": first.get("row_start"),
                "row_end": first.get("row_end"),
                "source_hash": first.get("source_hash"),
            }
        elif any(key in hit for key in ("page", "bbox", "sheet")):
            locator.update({key: hit.get(key) for key in ("page", "bbox", "sheet", "row_start", "row_end") if hit.get(key) is not None})
        return {
            "kb_id": kb_id,
            "kb_name": kb_name,
            "knowledge_id": str(hit.get("knowledge_id") or ""),
            "title": str(hit.get("knowledge_title") or hit.get("knowledge_filename") or hit.get("title") or "知识库片段"),
            "content": str(hit.get("content") or hit.get("matched_content") or ""),
            "score": float(hit.get("score") or 0.0),
            "locator": locator,
        }

    def search(self, query: str, kb_ids: list[str], limit: int = 4) -> list[dict[str, Any]]:
        if not kb_ids:
            return []
        collections: dict[str, str] = {}
        try:
            collections = {c.id: c.name for c in self.list_collections()}
        except KBError:
            collections = {}
        results: list[dict[str, Any]] = []
        per_kb = max(limit, 3)
        for kb_id in kb_ids:
            params = {
                "query_text": query,
                "match_count": per_kb,
                "disable_keywords_match": False,
                "disable_vector_match": False,
            }
            try:
                data = self._request("POST", f"/api/v1/knowledge-bases/{kb_id}/hybrid-search", json=params)
            except KBError:
                # Some forks expose only the cross-KB search endpoint.
                data = self._request(
                    "POST",
                    "/api/v1/knowledge-search",
                    json={"query": query, "knowledge_base_ids": [kb_id], "match_count": per_kb},
                )
            if isinstance(data, dict):
                data = data.get("items") or data.get("results") or data.get("list") or []
            for hit in data or []:
                if isinstance(hit, dict):
                    results.append(self._normalize_hit(hit, kb_id, collections.get(kb_id, kb_id)))
        results.sort(key=lambda item: item["score"], reverse=True)
        return results[:limit]

    def upload(self, kb_id: str, filename: str, content: bytes, media_type: str) -> dict[str, Any]:
        # WeKnora-style multipart upload. The intranet fork may expect extra metadata fields.
        files = {"file": (filename, content, media_type or "application/octet-stream")}
        data = self._request("POST", f"/api/v1/knowledge-bases/{kb_id}/knowledge/file", files=files)
        if isinstance(data, list):
            data = data[0] if data else {}
        if not isinstance(data, dict):
            data = {}
        return {
            "knowledge_id": str(data.get("id") or data.get("knowledge_id") or ""),
            "status": str(data.get("parse_status") or data.get("status") or "submitted"),
            "title": str(data.get("title") or filename),
            "kb_id": kb_id,
        }


def make_kb(settings: Settings) -> KnowledgeAdapter:
    if settings.kb_mode == "weknora":
        return WeKnoraKnowledge(settings)
    return MockKnowledge()
