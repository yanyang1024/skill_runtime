from __future__ import annotations

import io
import os
import shutil
import tempfile
import time
from pathlib import Path

import pytest

# Configure the app before importing it. Tests always use local mocks and an
# isolated data directory.
_TEST_DATA = Path(tempfile.mkdtemp(prefix="ai_reader_tests_"))
os.environ["AI_READER_DATA_DIR"] = str(_TEST_DATA)
os.environ["AI_READER_LLM_MODE"] = "mock"
os.environ["AI_READER_KB_MODE"] = "mock"
os.environ["AI_READER_OCR_MODE"] = "mock"
os.environ["AI_READER_CONFIG"] = str(_TEST_DATA / "missing-config.json")
os.environ["AI_READER_LOG_LEVEL"] = "INFO"

from fastapi.testclient import TestClient  # noqa: E402

from backend.app.config import get_settings  # noqa: E402

get_settings.cache_clear()
from backend.app.main import app  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="session", autouse=True)
def _cleanup():
    yield
    shutil.rmtree(_TEST_DATA, ignore_errors=True)


def wait_doc(client: TestClient, doc_id: str, timeout: float = 12.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        doc = client.get(f"/api/documents/{doc_id}").json()["document"]
        job = doc.get("job") or {}
        if job.get("status") in ("succeeded", "failed"):
            return doc
        time.sleep(0.08)
    raise AssertionError(f"document {doc_id} did not finish processing")


def wait_run(client: TestClient, run_id: str, timeout: float = 12.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        if run["status"] in ("completed", "failed", "cancelled"):
            return run
        time.sleep(0.08)
    raise AssertionError(f"run {run_id} did not finish")


def upload_text(client: TestClient, filename: str, text: str, mime: str = "text/plain") -> dict:
    return upload_bytes(client, filename, text.encode("utf-8"), mime)


def upload_bytes(client: TestClient, filename: str, data: bytes, mime: str = "application/octet-stream") -> dict:
    res = client.post("/api/documents", files={"file": (filename, data, mime)})
    assert res.status_code == 202, res.text
    return res.json()


@pytest.fixture()
def md_doc(client):
    content = """# 机器学习的边界

机器学习系统会从数据中寻找规律，但**相关性并不等于因果关系**。在医学筛查中，一个模型预测得准，不代表干预它能降低发病率。

## 为什么需要外部验证

如果一个模型只在训练数据所在医院表现良好，换一家医院后可能失效。因此，外部验证是判断模型能否推广的重要步骤。

阅读时应当区分：原文陈述、作者的推论，以及读者自己带入的经验。

| 指标 | 含义 |
| --- | --- |
| 准确率 | 预测正确的比例 |
| 外部验证 | 换一个环境重新检验 |
"""
    res = upload_text(client, "ml.md", content, "text/markdown")
    doc = wait_doc(client, res["document"]["id"])
    assert doc["job"]["status"] == "succeeded", doc["job"]
    return doc


@pytest.fixture()
def pdf_bytes():
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 80), "Reading with Evidence", fontsize=20)
    page.insert_text((60, 130), "A model that predicts well is not automatically a model worth intervening on.", fontsize=12)
    page.insert_text((60, 160), "External validation checks whether a model still works in another hospital.", fontsize=12)
    page.insert_text((60, 190), "Correlation is not causation, and a good score is not a causal claim.", fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


@pytest.fixture()
def xlsx_bytes():
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.title = "Scores"
    ws.append(["Hospital", "Accuracy", "Action"])
    ws.append(["A", 0.91, "screen"])
    ws.append(["B", 0.72, "review"])
    ws["D1"] = "Delta"
    ws["D2"] = "=B2-B3"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def first_paragraph(content: dict) -> dict:
    return next(b for b in content["blocks"] if b["kind"] == "paragraph")
