from __future__ import annotations

import json
import time

from backend.app.adapters.llm import RunCancelled

from .conftest import first_paragraph, upload_bytes, upload_text, wait_doc, wait_run


def anchor_for_block(content: dict, block: dict, start: int | None = None, end: int | None = None) -> dict:
    text = block["text"]
    return {
        "kind": "text",
        "revision_id": content["revision_id"],
        "ranges": [{"block_id": block["id"], "start": 0 if start is None else start, "end": len(text) if end is None else end}],
        "quote": text if start is None and end is None else text[start:end],
    }


def parse_sse(text: str) -> list[dict]:
    events = []
    for chunk in text.split("\n\n"):
        data_lines = [line[5:].strip() for line in chunk.splitlines() if line.startswith("data:")]
        if data_lines:
            events.append(json.loads("\n".join(data_lines)))
    return events


def test_health_and_client_log(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    data = health.json()
    assert data["status"] == "ok"
    assert data["adapters"]["llm"]["mode"] == "mock"
    res = client.post("/api/client-logs", json={"level": "error", "message": "browser test log", "stack": "at x", "path": "#/doc/x", "context": {"a": 1}})
    assert res.status_code == 202


def test_markdown_ingest_search_annotations_bookmarks_notes(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    kinds = [b["kind"] for b in content["blocks"]]
    assert "heading" in kinds and "paragraph" in kinds and "table" in kinds
    assert content["document"]["title"] == "机器学习的边界"

    # CJK bigram search and English token search both work.
    assert any("外部验证" in hit["text"] for hit in client.get("/api/search", params={"q": "外部验证", "document_id": md_doc["id"]}).json()["results"])
    assert client.get("/api/search", params={"q": "外部验证", "document_id": md_doc["id"]}).json()["results"]
    assert client.get("/api/search", params={"q": "validation", "document_id": md_doc["id"]}).json()["results"] == []
    assert client.get("/api/search", params={"q": "x", "document_id": md_doc["id"]}).json()["results"] is not None

    block = first_paragraph(content)
    anchor = anchor_for_block(content, block, 2, 14)
    created = client.post(
        f"/api/documents/{md_doc['id']}/annotations",
        json={"kind": "highlight", "color": "#f3c969", "anchor": anchor, "quote": anchor["quote"], "body": "我的理解"},
    )
    assert created.status_code == 201
    ann = created.json()["annotation"]
    assert ann["quote"] == anchor["quote"]
    listed = client.get(f"/api/documents/{md_doc['id']}/annotations").json()["annotations"]
    assert [a["id"] for a in listed] == [ann["id"]]
    updated = client.patch(f"/api/annotations/{ann['id']}", json={"body": "改过的笔记"})
    assert updated.json()["annotation"]["body"] == "改过的笔记"
    assert client.delete(f"/api/annotations/{ann['id']}").status_code == 200
    assert client.get(f"/api/documents/{md_doc['id']}/annotations").json()["annotations"] == []

    bm = client.post(f"/api/documents/{md_doc['id']}/bookmarks", json={"label": "外部验证", "anchor": {"kind": "text", "block_id": block["id"]}})
    assert bm.status_code == 201
    bookmark = bm.json()["bookmark"]
    assert len(client.get(f"/api/documents/{md_doc['id']}/bookmarks").json()["bookmarks"]) == 1
    assert client.delete(f"/api/bookmarks/{bookmark['id']}").status_code == 200

    pos = client.put(f"/api/documents/{md_doc['id']}/position", json={"anchor": {"kind": "text", "block_id": block["id"]}})
    assert pos.status_code == 200
    assert client.get(f"/api/documents/{md_doc['id']}/position").json()["position"]["anchor"]["block_id"] == block["id"]

    note = client.post("/api/notes", json={"title": "读后记", "body_md": "相关性不等于因果。", "document_id": md_doc["id"]})
    assert note.status_code == 201
    note_id = note.json()["note"]["id"]
    notes = client.get(f"/api/notes?document_id={md_doc['id']}").json()["notes"]
    assert notes[0]["linked_to_document"] is True
    assert client.patch(f"/api/notes/{note_id}", json={"title": "读后记（修订）"}).json()["note"]["title"] == "读后记（修订）"
    assert client.delete(f"/api/notes/{note_id}").status_code == 200


def test_ask_run_stream_citations_and_continue_thread(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    anchor = anchor_for_block(content, block)

    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "请解释这一段", "mode": "explain", "anchor": anchor},
    )
    assert res.status_code == 202, res.text
    ids = res.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "completed", run.get("error")
    assert run["context_manifest"]["counts"]["doc"] >= 1
    assert run["context_manifest"]["evidence"][0]["eid"] == "E1"

    detail = client.get(f"/api/threads/{ids['thread_id']}").json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    answer = detail["messages"][1]
    assert "[E1]" in answer["content"]
    assert answer["citations"]
    for cit in answer["citations"]:
        assert cit["evidence_id"].startswith("E")
        assert cit["source_kind"] == "doc"
        assert cit["status"] in ("verified", "selection")
        assert cit["locator"]

    # Event replay: the full stream includes deltas and one terminal event; after a cursor
    # only later events are returned.
    sse = client.get(f"/api/runs/{ids['run_id']}/events", params={"after": 0})
    assert sse.status_code == 200
    assert sse.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(sse.text)
    types = [e["type"] for e in events]
    assert types[0] == "run.started" and types[-1] == "run.completed"
    assert "message.delta" in types and "context.ready" in types and "citations.created" in types
    seqs = [e["seq"] for e in events]
    assert seqs == sorted(seqs) and len(seqs) == len(set(seqs))
    mid = seqs[len(seqs) // 2]
    tail = parse_sse(client.get(f"/api/runs/{ids['run_id']}/events", params={"after": mid}).text)
    assert all(e["seq"] > mid for e in tail)
    assert tail[-1]["type"] == "run.completed"

    # Continuing a thread without sending anchors reuses the thread scope.
    follow = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "这里说的相关性是什么意思？", "mode": "ask", "thread_id": ids["thread_id"]},
    )
    assert follow.status_code == 202
    run2 = wait_run(client, follow.json()["run_id"])
    assert run2["status"] == "completed", run2.get("error")
    detail2 = client.get(f"/api/threads/{ids['thread_id']}").json()
    assert len(detail2["messages"]) == 4
    assert "这里说的相关性" in detail2["messages"][2]["content"]


def test_batch_compare_and_note_artifacts(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    paragraphs = [b for b in content["blocks"] if b["kind"] == "paragraph"]
    anchors = [anchor_for_block(content, paragraphs[0]), anchor_for_block(content, paragraphs[1])]

    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "对比这两段", "mode": "compare", "anchors": anchors},
    )
    assert res.status_code == 202
    ids = res.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "completed", run.get("error")
    assert len(run["artifacts"]) == 1
    artifact = run["artifacts"][0]
    assert artifact["kind"] == "comparison"
    assert artifact["status"] == "proposed"
    assert artifact["data"]["columns"] and artifact["data"]["rows"]
    assert any(c["artifact_id"] == artifact["id"] for c in run["citations"])

    accepted = client.post(f"/api/artifacts/{artifact['id']}/accept", json={"action": "note"})
    assert accepted.status_code == 200
    note = accepted.json()["note"]
    assert note and "对比" in note["title"]
    assert sum(1 for n in client.get("/api/notes").json()["notes"] if "阅读对比笔记" in n["title"]) == 1
    # Accepting twice is idempotent and does not create duplicate notes.
    again = client.post(f"/api/artifacts/{artifact['id']}/accept", json={"action": "note"})
    assert again.json()["note"]["id"] == note["id"]
    assert sum(1 for n in client.get("/api/notes").json()["notes"] if "阅读对比笔记" in n["title"]) == 1

    note_run = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "整理成笔记", "mode": "note", "anchors": anchors[:1]},
    )
    nids = note_run.json()
    nrun = wait_run(client, nids["run_id"])
    assert nrun["status"] == "completed", nrun.get("error")
    draft = nrun["artifacts"][0]
    assert draft["kind"] == "note_draft"
    assert draft["data"]["title"] and "[E" in draft["data"]["body_md"]
    dismissed = client.post(f"/api/artifacts/{draft['id']}/accept", json={"action": "dismiss"})
    assert dismissed.json()["artifact"]["status"] == "dismissed"


def test_checkpoint_feedback_is_evidence_based(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    anchor = anchor_for_block(content, block)
    res = client.post(
        f"/api/documents/{md_doc['id']}/checkpoints",
        json={"anchor": anchor, "user_text": "模型预测准确就说明干预有效，换医院也一样。"},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assessment = body["assessment"]
    assert assessment["status"] == "done", assessment.get("error")
    result = assessment["result"]
    assert result["items"]
    assert all(item["category"] in {"covered", "partial", "conflict", "not_in_source", "equivalent", "inference"} for item in result["items"])
    assert 0 <= result["coverage_ratio"] <= 1
    assert assessment["citations"] and assessment["citations"][0]["evidence_id"] == "E1"
    listed = client.get(f"/api/documents/{md_doc['id']}/checkpoints").json()["checkpoints"]
    assert listed and listed[0]["id"] == body["checkpoint"]["id"]
    assert listed[0]["assessment"]["result"]["summary"]


def test_mock_knowledge_context_and_publish(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    cols = client.get("/api/kb/collections").json()
    assert cols["mode"] == "mock" and cols["collections"]
    kb_id = cols["collections"][0]["id"]
    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "怎样做阅读记录？", "mode": "ask", "anchor": anchor_for_block(content, block), "kb_ids": [kb_id]},
    )
    run = wait_run(client, res.json()["run_id"])
    assert run["status"] == "completed", run.get("error")
    counts = run["context_manifest"]["counts"]
    assert counts["kb"] >= 1 and counts["doc"] >= 1
    assert run["context_manifest"]["kb_ids"] == [kb_id]
    assert any(ev["source"] == "kb" for ev in run["context_manifest"]["evidence"])

    kb_search = client.get("/api/kb/search", params={"q": "阅读记录", "kb_ids": kb_id}).json()["results"]
    assert kb_search and kb_search[0]["kb_name"]

    published = client.post(f"/api/documents/{md_doc['id']}/publish", json={"kb_id": kb_id})
    assert published.status_code == 201, published.text
    link = published.json()["link"]
    assert link["local_id"] == md_doc["id"] and link["kb_id"] == kb_id and link["knowledge_id"].startswith("mock-upload-")
    # Publishing again updates the same link instead of creating a duplicate.
    again = client.post(f"/api/documents/{md_doc['id']}/publish", json={"kb_id": kb_id})
    assert again.json()["link"]["id"] == link["id"]


def test_pdf_ingest_bbox_and_run(client, pdf_bytes):
    res = upload_bytes(client, "evidence.pdf", pdf_bytes, "application/pdf")
    doc = wait_doc(client, res["document"]["id"])
    assert doc["job"]["status"] == "succeeded", doc["job"]
    assert doc["title"] == "Reading with Evidence"
    content = client.get(f"/api/documents/{doc['id']}/content").json()
    assert len(content["pages"]) == 1
    assert content["pages"][0]["width"] == 595 and content["pages"][0]["height"] == 842
    assert content["blocks"]
    for block in content["blocks"]:
        assert block["page"] == 1
        assert block["bbox"] and all(0 <= v <= 1 for v in block["bbox"])
        assert block["bbox"][2] > block["bbox"][0] and block["bbox"][3] > block["bbox"][1]
    assert content["outline"] and content["outline"][0]["page"] == 1

    block = first_paragraph(content)
    anchor = {"kind": "pdf", "revision_id": content["revision_id"], "page": 1, "rects": [block["bbox"]], "quote": block["text"]}
    run_res = client.post(f"/api/documents/{doc['id']}/runs", json={"question": "这段什么意思", "mode": "explain", "anchor": anchor})
    run = wait_run(client, run_res.json()["run_id"])
    assert run["status"] == "completed", run.get("error")
    detail = client.get(f"/api/threads/{run_res.json()['thread_id']}").json()
    cites = detail["messages"][-1]["citations"]
    assert cites and cites[0]["locator"]["kind"] == "pdf" and cites[0]["locator"]["page"] == 1
    assert cites[0]["locator"]["rects"]

    # A browser selection that differs slightly from server extraction is kept as a selection snapshot.
    snapshot_anchor = {**anchor, "quote": "a browser-only line that is not in the extracted block"}
    run2 = wait_run(client, client.post(f"/api/documents/{doc['id']}/runs", json={"question": "解释", "mode": "explain", "anchor": snapshot_anchor}).json()["run_id"])
    assert run2["status"] == "completed", run2.get("error")
    assert run2["context_manifest"]["evidence"][0]["eid"] == "E1"


def test_xlsx_ingest_cells_formula_and_sheet_run(client, xlsx_bytes):
    res = upload_bytes(client, "scores.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    doc = wait_doc(client, res["document"]["id"])
    assert doc["job"]["status"] == "succeeded", doc["job"]
    content = client.get(f"/api/documents/{doc['id']}/content").json()
    assert content["outline"][0]["sheet"] == "Scores"
    cells = {b["cell_range"]: b for b in content["blocks"] if b["kind"] == "cell"}
    assert cells["B2"]["text"] == "0.91"
    d2 = cells["D2"]
    assert d2["meta"]["formula"] == "=B2-B3"
    assert "未计算" in d2["text"] and d2["sheet"] == "Scores"
    assert client.get("/api/search", params={"q": "Accuracy", "document_id": doc["id"]}).json()["results"]

    anchor = {"kind": "sheet", "revision_id": content["revision_id"], "sheet": "Scores", "range": "A1:C3", "quote": "表格"}
    rr = client.post(f"/api/documents/{doc['id']}/runs", json={"question": "这张表说明什么", "mode": "ask", "anchor": anchor})
    run = wait_run(client, rr.json()["run_id"])
    assert run["status"] == "completed", run.get("error")
    evidence = run["context_manifest"]["evidence"]
    assert evidence[0]["title"] == "Scores!A1:C3"
    assert "B2: 0.91" in evidence[0]["text"] and "A3: B" in evidence[0]["text"]
    detail = client.get(f"/api/threads/{rr.json()['thread_id']}").json()
    cite = detail["messages"][-1]["citations"][0]
    assert cite["locator"]["kind"] == "sheet" and cite["locator"]["sheet"] == "Scores"


def test_html_is_sanitized_into_blocks(client):
    html = """<html><head><title>安全阅读</title><style>p{color:red}</style><script>window.evil=1</script></head>
    <body onload="evil()"><h1>标题</h1><p>正常段落 <b>加粗</b> <a href="javascript:alert(1)">坏链接</a> <a href="https://example.com">好链接</a></p>
    <script>document.body.innerHTML='hacked'</script><img src="https://tracker.example/x.png" onerror="evil()"><ul><li>条目</li></ul></body></html>"""
    res = upload_text(client, "safe.html", html, "text/html")
    doc = wait_doc(client, res["document"]["id"])
    assert doc["job"]["status"] == "succeeded", doc["job"]
    content = client.get(f"/api/documents/{doc['id']}/content").json()
    assert doc["title"] == "安全阅读"
    text = "\n".join(b["text"] for b in content["blocks"])
    assert "正常段落" in text and "条目" in text
    assert "window.evil" not in text and "hacked" not in text and "tracker.example" not in text
    paragraph = next(b for b in content["blocks"] if b["kind"] == "paragraph")
    links = [r.get("href") for r in paragraph["inline_runs"] if r.get("href")]
    assert links == ["https://example.com"]
    # No raw HTML is exposed anywhere in the content payload.
    assert "<script" not in json.dumps(content, ensure_ascii=False)


def test_copy_edit_flow_and_original_readonly(client, md_doc):
    blocked = client.put(f"/api/documents/{md_doc['id']}/content", json={"text": "改写原文"})
    assert blocked.status_code == 403

    copy_res = client.post(f"/api/documents/{md_doc['id']}/copies")
    assert copy_res.status_code == 202, copy_res.text
    copy_id = copy_res.json()["document"]["id"]
    copy_doc = wait_doc(client, copy_id)
    assert copy_doc["job"]["status"] == "succeeded", copy_doc["job"]
    assert copy_doc["metadata"]["copy_of"] == md_doc["id"]

    source = client.get(f"/api/documents/{copy_id}/source").json()
    assert source["editable"] is True and "机器学习的边界" in source["text"]
    edited = source["text"].replace("相关性并不等于因果关系", "相关性不等于因果关系，且需要外部验证")
    save = client.put(f"/api/documents/{copy_id}/content", json={"text": edited, "note": "补充限定"})
    assert save.status_code == 202, save.text
    job = wait_doc(client, copy_id)["job"]
    assert job["status"] == "succeeded", job
    new_content = client.get(f"/api/documents/{copy_id}/content").json()
    assert "且需要外部验证" in "\n".join(b["text"] for b in new_content["blocks"])
    revisions = client.get(f"/api/documents/{copy_id}").json()["document"]
    assert revisions["current_revision_id"] != copy_res.json()["job"].get("revision_id")

    # The original remains unchanged.
    original = client.get(f"/api/documents/{md_doc['id']}/content").json()
    assert "且需要外部验证" not in "\n".join(b["text"] for b in original["blocks"])


def test_run_can_be_cancelled(client, md_doc, monkeypatch):
    from backend.app.adapters.llm import MockLLM

    def slow_stream(self, messages, cancel_check):
        for i in range(200):
            if cancel_check():
                raise RunCancelled()
            yield f"片段{i} "
            time.sleep(0.03)

    monkeypatch.setattr(MockLLM, "stream", slow_stream)
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "慢慢回答", "mode": "ask", "anchor": anchor_for_block(content, block)},
    )
    ids = res.json()
    time.sleep(0.25)
    cancelled = client.post(f"/api/runs/{ids['run_id']}/cancel")
    assert cancelled.status_code == 200 and cancelled.json()["cancelled"] is True
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "cancelled"
    events = parse_sse(client.get(f"/api/runs/{ids['run_id']}/events").text)
    assert events[-1]["type"] == "run.cancelled"
    thread = client.get(f"/api/threads/{ids['thread_id']}").json()
    assert thread["messages"][-1]["status"] == "cancelled"
    assert not thread["messages"][-1]["citations"]


def test_chinese_filename_source_and_file_response(client):
    res = upload_bytes(client, "中文 文档.md", "# 标题\n\n这是中文文件名的正文。\n".encode("utf-8"), "text/markdown")
    doc = wait_doc(client, res["document"]["id"])
    assert doc["job"]["status"] == "succeeded", doc["job"]
    file_res = client.get(f"/api/documents/{doc['id']}/file")
    assert file_res.status_code == 200
    assert "这是中文文件名的正文" in file_res.content.decode("utf-8")
    assert "filename*=UTF-8''" in file_res.headers.get("content-disposition", "")
    source = client.get(f"/api/documents/{doc['id']}/source").json()
    assert source["editable"] is False and "中文文件名" in source["text"]


def test_failed_run_surfaces_error_in_thread_and_sse(client, md_doc, monkeypatch):
    from backend.app.adapters.llm import MockLLM

    def broken_stream(self, messages, cancel_check):
        yield "部分输出"
        raise RuntimeError("模拟上游模型超时")

    monkeypatch.setattr(MockLLM, "stream", broken_stream)
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "会失败的问题", "mode": "ask", "anchor": anchor_for_block(content, block)},
    )
    ids = res.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "failed"
    assert "模拟上游模型超时" in run["error"]
    events = parse_sse(client.get(f"/api/runs/{ids['run_id']}/events").text)
    assert events[-1]["type"] == "run.failed"
    assert "模拟上游模型超时" in events[-1]["payload"]["error"]
    thread = client.get(f"/api/threads/{ids['thread_id']}").json()
    assistant = thread["messages"][-1]
    assert assistant["status"] == "failed"
    assert "模拟上游模型超时" in assistant["run_error"]
    assert assistant["content"] == "部分输出"


def test_context_scope_short_selection_expands_and_persists(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    quote = "相关性"
    start = block["text"].index(quote)
    anchor = {
        "kind": "text",
        "revision_id": content["revision_id"],
        "ranges": [{"block_id": block["id"], "start": start, "end": start + len(quote)}],
        "quote": quote,
    }

    # selection-only: the model receives exactly the selected span
    r = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "这个词在这里是什么意思？", "mode": "explain", "anchor": anchor, "context_scope": "selection"},
    )
    ids = r.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "completed", run.get("error")
    assert run["context_manifest"]["counts"]["doc"] == 1
    assert run["context_manifest"]["evidence"][0]["text"] == quote
    th = client.get(f"/api/threads/{ids['thread_id']}").json()
    assert th["thread"]["scope"]["context_scope"] == "selection"

    # auto: a short selection such as a term is expanded with its local section context
    r = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "请解释这个词在原文中的意思", "mode": "explain", "anchor": anchor, "context_scope": "auto"},
    )
    ids = r.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "completed", run.get("error")
    ev = run["context_manifest"]["evidence"]
    assert run["context_manifest"]["counts"]["doc"] >= 2
    assert ev[0]["eid"] == "E1" and ev[0]["text"] == quote
    assert any(item["title"] == "所在小节" for item in ev)
    assert not any(item["title"] in ("前文", "后文") for item in ev)
    th = client.get(f"/api/threads/{ids['thread_id']}").json()
    assert th["thread"]["scope"]["context_scope"] == "auto"

    # continuing a thread without anchors/context_scope reuses the saved scope
    follow = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "那它在医学筛查例子里是什么意思？", "mode": "ask", "thread_id": ids["thread_id"]},
    )
    run2 = wait_run(client, follow.json()["run_id"])
    assert run2["status"] == "completed", run2.get("error")
    assert run2["context_manifest"]["counts"]["doc"] >= 2
    assert any(item["title"] == "所在小节" for item in run2["context_manifest"]["evidence"])


def test_save_assistant_answer_as_note_and_annotation(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    anchor = anchor_for_block(content, block, 0, 24)
    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "请解释这段", "mode": "explain", "anchor": anchor},
    )
    ids = res.json()
    run = wait_run(client, ids["run_id"])
    assert run["status"] == "completed", run.get("error")
    th = client.get(f"/api/threads/{ids['thread_id']}").json()
    assistant = th["messages"][-1]

    saved_note = client.post(f"/api/messages/{assistant['id']}/save", json={"target": "note"})
    assert saved_note.status_code == 201, saved_note.text
    note = saved_note.json()["note"]
    assert note["title"].startswith("AI 解释：")
    assert note["body_md"] == assistant["content"]
    notes = client.get(f"/api/notes?document_id={md_doc['id']}").json()["notes"]
    assert any(n["id"] == note["id"] and n["linked_to_document"] for n in notes)

    saved_ann = client.post(f"/api/messages/{assistant['id']}/save", json={"target": "annotation"})
    assert saved_ann.status_code == 201, saved_ann.text
    ann = saved_ann.json()["annotation"]
    assert ann["kind"] == "ai_explanation" and ann["created_by"] == "ai"
    assert ann["anchor"]["kind"] == "text" and ann["body"] == assistant["content"]
    listed = client.get(f"/api/documents/{md_doc['id']}/annotations").json()["annotations"]
    assert any(a["id"] == ann["id"] and a["kind"] == "ai_explanation" for a in listed)

    # A whole-document thread has no anchor: it can still become a note, but not an annotation.
    whole = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "这篇文章主要讲了什么？", "mode": "ask"},
    )
    wrun = wait_run(client, whole.json()["run_id"])
    assert wrun["status"] == "completed", wrun.get("error")
    wth = client.get(f"/api/threads/{whole.json()['thread_id']}").json()
    wassistant = wth["messages"][-1]
    assert client.post(f"/api/messages/{wassistant['id']}/save", json={"target": "note"}).status_code == 201
    no_anchor = client.post(f"/api/messages/{wassistant['id']}/save", json={"target": "annotation"})
    assert no_anchor.status_code == 400
    assert "无法保存为批注" in no_anchor.json()["detail"]


def test_stale_anchor_falls_back_to_fulltext(client, md_doc):
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    stale_anchor = {
        "kind": "text",
        "revision_id": "rev_old",
        "ranges": [{"block_id": "b_does_not_exist", "start": 0, "end": 4}],
        "quote": "旧版本中被删除、当前版本已不存在的文字",
    }
    res = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "相关性与因果关系有什么区别？", "mode": "ask", "anchor": stale_anchor, "context_scope": "auto"},
    )
    run = wait_run(client, res.json()["run_id"])
    assert run["status"] == "completed", run.get("error")
    manifest = run["context_manifest"]
    assert manifest["counts"]["doc"] >= 1
    assert any("未能在文档当前版本中定位" in w for w in manifest["warnings"])
    assert any("相关性" in item["text"] or "因果" in item["text"] for item in manifest["evidence"])


def test_double_submit_same_thread_is_rejected(client, md_doc, monkeypatch):
    from backend.app.adapters.llm import MockLLM

    def slow_stream(self, messages, cancel_check):
        for _ in range(80):
            if cancel_check():
                raise RunCancelled()
            yield "…"
            time.sleep(0.03)

    monkeypatch.setattr(MockLLM, "stream", slow_stream)
    content = client.get(f"/api/documents/{md_doc['id']}/content").json()
    block = first_paragraph(content)
    anchor = anchor_for_block(content, block)
    first = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "第一个问题", "mode": "explain", "anchor": anchor},
    )
    assert first.status_code == 202
    ids = first.json()
    # wait until the run is actually running
    for _ in range(50):
        if client.get(f"/api/runs/{ids['run_id']}").json()["status"] == "running":
            break
        time.sleep(0.05)
    second = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "同一线程的第二个问题", "mode": "ask", "thread_id": ids["thread_id"]},
    )
    assert second.status_code == 409
    assert "正在生成" in second.json()["detail"]
    assert client.post(f"/api/runs/{ids['run_id']}/cancel").json()["cancelled"] is True
    assert wait_run(client, ids["run_id"])["status"] == "cancelled"
    # After the active run ends, the thread accepts new questions again.
    third = client.post(
        f"/api/documents/{md_doc['id']}/runs",
        json={"question": "结束了吗？", "mode": "ask", "thread_id": ids["thread_id"], "context_scope": "selection"},
    )
    assert third.status_code == 202
    assert wait_run(client, third.json()["run_id"])["status"] == "completed"
