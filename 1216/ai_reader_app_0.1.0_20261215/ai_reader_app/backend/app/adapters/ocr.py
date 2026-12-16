from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class OCRResult:
    text: str
    blocks: list[dict[str, Any]] = field(default_factory=list)
    confidence: float | None = None


class OCRAdapter:
    """OCR/document-layout service boundary.

    Local text-PDF extraction works without this adapter. Scanned pages and
    complex layouts are sent here after an HTTP adapter is connected to the
    intranet MinerU / PaddleOCR service, or handled by a mock during development.
    """

    provider = "mock"

    def recognize(self, file_path: str, *, pages: list[int] | None = None) -> OCRResult:
        return OCRResult(text="", blocks=[], confidence=None)


class MockOCR(OCRAdapter):
    pass


def make_ocr(settings: Any) -> OCRAdapter:
    # Kept as a factory so a real HTTP implementation can be selected by config.
    return MockOCR()
