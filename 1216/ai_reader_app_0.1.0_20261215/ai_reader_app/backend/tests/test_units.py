from __future__ import annotations

import json

import pytest

from backend.app.adapters.ocr import OCRResult
from backend.app.domain.schemas import NoteDraftResult
from backend.app.services.parsers import parse_document
from backend.app.services.runs import RunFailure, _complete_structured


class FakeOCR:
    def recognize(self, file_path: str, pages=None):
        return OCRResult(
            text="扫描页上的字",
            blocks=[
                {"page": 1, "text": "扫描页上的第一段。", "bbox": [0.1, 0.2, 0.8, 0.3], "confidence": 0.93},
                {"page": 1, "text": "扫描页上的第二段。", "bbox": [0.1, 0.4, 0.7, 0.5], "confidence": 0.88},
            ],
            confidence=0.9,
        )


def test_ocr_adapter_blocks_are_wired_into_pdf_parse(tmp_path):
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page(width=400, height=600)
    page.draw_rect(pymupdf.Rect(40, 40, 360, 560), color=(0, 0, 0), fill=(0.9, 0.9, 0.9))
    path = tmp_path / "scan-blob"
    path.write_bytes(doc.tobytes())
    doc.close()

    result = parse_document(path, "pdf", "scan.pdf", ocr=FakeOCR())
    assert result.metadata["ocr_applied_pages"] == [1]
    assert result.metadata["ocr_pages"] == []
    assert [b["text"] for b in result.blocks] == ["扫描页上的第一段。", "扫描页上的第二段。"]
    first = result.blocks[0]
    assert first["page"] == 1 and first["bbox"] == [0.1, 0.2, 0.8, 0.3]
    assert first["meta"]["ocr"] is True and first["meta"]["confidence"] == 0.93


def test_ocr_failure_does_not_break_text_pages(tmp_path):
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page(width=400, height=600)
    page.insert_text((50, 80), "There is real text on this page.", fontsize=12)
    doc.new_page(width=400, height=600).draw_rect(pymupdf.Rect(30, 30, 370, 570), fill=(0.9, 0.9, 0.9))
    path = tmp_path / "pdf-blob"
    path.write_bytes(doc.tobytes())
    doc.close()

    class BrokenOCR:
        def recognize(self, file_path: str, pages=None):
            assert pages == [2]
            raise RuntimeError("ocr service down")

    result = parse_document(path, "pdf", "mixed.pdf", ocr=BrokenOCR())
    assert result.blocks and "real text" in result.blocks[0]["text"]
    assert result.metadata.get("ocr_pages") == [2]
    assert "ocr service down" in result.metadata.get("ocr_error", "")


class FlakyLLM:
    def __init__(self):
        self.calls = 0
        self.prompts = []

    def complete_json(self, messages, task):
        self.calls += 1
        self.prompts.append(messages)
        if self.calls == 1:
            return "这不是 JSON"
        return json.dumps({"title": "重试后的草稿", "body_md": "正文 [E1]"}, ensure_ascii=False)


def test_structured_output_retries_once_then_succeeds():
    llm = FlakyLLM()
    messages = [{"role": "system", "content": "只输出 JSON"}, {"role": "user", "content": "整理笔记"}]
    data = _complete_structured(llm, messages, "note", NoteDraftResult, lambda: False)
    assert data["title"] == "重试后的草稿"
    assert llm.calls == 2
    # The second attempt carries the failed output and an explicit repair instruction.
    assert len(llm.prompts[1]) == len(messages) + 2
    assert "上一次输出不符合要求" in llm.prompts[1][-1]["content"]


def test_structured_output_fails_after_two_invalid_attempts():
    class AlwaysBroken:
        def __init__(self):
            self.calls = 0

        def complete_json(self, messages, task):
            self.calls += 1
            return "not json"

    llm = AlwaysBroken()
    with pytest.raises(RunFailure):
        _complete_structured(llm, [{"role": "user", "content": "x"}], "compare", NoteDraftResult, lambda: False)
    assert llm.calls == 2


def test_openai_compatible_adapter_stream_and_json_mode(tmp_path):
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from backend.app.adapters.llm import OpenAICompatibleLLM
    from backend.app.config import Settings

    seen: list[dict] = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length))
            seen.append(
                {
                    "path": self.path,
                    "auth": self.headers.get("Authorization"),
                    "body": body,
                }
            )
            if body.get("stream"):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                chunks = [
                    {"choices": [{"delta": {"reasoning_content": "不应展示的内部推理"}}]},
                    {"choices": [{"delta": {"content": "你好"}}]},
                    {"choices": [{"delta": {"content": "世界"}}]},
                    {"choices": [{"delta": {}, "finish_reason": "stop"}]},
                ]
                for item in chunks:
                    self.wfile.write(f"data: {json.dumps(item, ensure_ascii=False)}\n\n".encode("utf-8"))
                    self.wfile.flush()
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
            else:
                payload = json.dumps({"choices": [{"message": {"content": '{"title":"T","body_md":"B"}'}}]}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        port = server.server_address[1]
        settings = Settings(
            data_dir=tmp_path,
            config_file=tmp_path / "none.json",
            llm_mode="openai",
            llm_base_url=f"http://127.0.0.1:{port}/v1",
            llm_model="probe-model",
            llm_api_key="test-secret",
            llm_extra_body={"thinking": {"type": "enabled"}, "reasoning_effort": "low"},
            llm_timeout=5,
            llm_json_mode=True,
        )
        llm = OpenAICompatibleLLM(settings)
        chunks = list(llm.stream([{"role": "user", "content": "hi"}], lambda: False))
        assert "".join(chunks) == "你好世界"  # reasoning_content is not shown as the answer

        raw = llm.complete_json([{"role": "user", "content": "json"}], "note")
        assert json.loads(raw)["title"] == "T"

        assert len(seen) == 2
        first, second = seen
        assert first["path"] == "/v1/chat/completions"
        assert first["auth"] == "Bearer test-secret"
        assert first["body"]["model"] == "probe-model"
        assert first["body"]["stream"] is True
        assert first["body"]["thinking"] == {"type": "enabled"}
        assert first["body"]["reasoning_effort"] == "low"
        assert second["body"]["stream"] is False
        assert second["body"]["response_format"] == {"type": "json_object"}
    finally:
        server.shutdown()
        server.server_close()


def test_openai_adapter_requires_base_url_and_model(tmp_path):
    from backend.app.adapters.llm import LLMError, OpenAICompatibleLLM
    from backend.app.config import Settings

    with pytest.raises(LLMError):
        OpenAICompatibleLLM(Settings(data_dir=tmp_path, config_file=tmp_path / "x", llm_mode="openai", llm_base_url="", llm_model="m"))
    with pytest.raises(LLMError):
        OpenAICompatibleLLM(Settings(data_dir=tmp_path, config_file=tmp_path / "x", llm_mode="openai", llm_base_url="http://x/v1", llm_model=""))


def test_weknora_adapter_normalizes_search_upload_and_fallback(tmp_path):
    import threading
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from backend.app.adapters.kb import WeKnoraKnowledge
    from backend.app.config import Settings

    calls: list[dict] = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _send(self, status: int, payload: dict):
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            calls.append({"method": "GET", "path": self.path, "auth": self.headers.get("Authorization"), "tenant": self.headers.get("X-Tenant-ID")})
            if self.path == "/api/v1/knowledge-bases":
                self._send(200, {"success": True, "data": [{"id": "kb1", "name": "内网库", "description": "demo"}]})
            else:
                self._send(404, {"success": False})

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw = self.rfile.read(length) if length else b""
            calls.append({"method": "POST", "path": self.path, "content_type": self.headers.get("Content-Type", ""), "size": len(raw)})
            if self.path == "/api/v1/knowledge-bases/kb1/hybrid-search":
                body = json.loads(raw)
                calls[-1]["body"] = body
                self._send(
                    200,
                    {
                        "success": True,
                        "data": [
                            {
                                "id": "chunk-1",
                                "content": "这是知识库片段",
                                "knowledge_id": "knowledge-1",
                                "knowledge_title": "外部资料.pdf",
                                "score": 0.87,
                                "source_locators": [
                                    {"type": "pdf", "page": 3, "bbox": [0.1, 0.2, 0.6, 0.3], "quote": "片段原文", "source_hash": "abc"}
                                ],
                            }
                        ],
                    },
                )
            elif self.path == "/api/v1/knowledge-bases/kb2/hybrid-search":
                self._send(404, {"success": False})
            elif self.path == "/api/v1/knowledge-search":
                body = json.loads(raw)
                calls[-1]["body"] = body
                self._send(200, {"success": True, "data": [{"id": "chunk-2", "content": "跨库片段", "knowledge_title": "另一份资料", "score": 0.5, "knowledge_base_id": "kb2"}]})
            elif self.path == "/api/v1/knowledge-bases/kb1/knowledge/file":
                assert "multipart/form-data" in self.headers.get("Content-Type", "")
                self._send(200, {"success": True, "data": {"id": "kn-9", "parse_status": "pending", "title": "上传文档.md"}})
            else:
                self._send(404, {"success": False})

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        port = server.server_address[1]
        settings = Settings(
            data_dir=tmp_path,
            config_file=tmp_path / "none.json",
            kb_mode="weknora",
            kb_base_url=f"http://127.0.0.1:{port}",
            kb_api_key="kb-secret",
            kb_tenant_id="10000",
            kb_timeout=5,
        )
        kb = WeKnoraKnowledge(settings)
        cols = kb.list_collections()
        assert [c.id for c in cols] == ["kb1"] and cols[0].name == "内网库"

        results = kb.search("问题", ["kb1"], limit=2)
        hybrid_calls = [c for c in calls if c["path"] == "/api/v1/knowledge-bases/kb1/hybrid-search"]
        assert hybrid_calls and hybrid_calls[-1]["body"]["query_text"] == "问题" and hybrid_calls[-1]["body"]["match_count"] >= 2
        assert len(results) == 1
        hit = results[0]
        assert hit["title"] == "外部资料.pdf" and hit["content"] == "这是知识库片段"
        assert hit["locator"]["page"] == 3 and hit["locator"]["bbox"] == [0.1, 0.2, 0.6, 0.3]
        assert hit["locator"]["quote"] == "片段原文" and hit["locator"]["source_hash"] == "abc"
        assert hit["kb_name"] == "内网库"

        fallback = kb.search("问题", ["kb2"], limit=2)
        assert len(fallback) == 1 and fallback[0]["content"] == "跨库片段"
        cross_calls = [c for c in calls if c["path"] == "/api/v1/knowledge-search"]
        assert cross_calls and cross_calls[-1]["body"]["knowledge_base_ids"] == ["kb2"], cross_calls

        upload = kb.upload("kb1", "上传文档.md", b"# hello", "text/markdown")
        assert upload["knowledge_id"] == "kn-9" and upload["status"] == "pending"

        get_call = next(c for c in calls if c["method"] == "GET")
        assert get_call["auth"] == "Bearer kb-secret" and get_call["tenant"] == "10000"
    finally:
        server.shutdown()
        server.server_close()
