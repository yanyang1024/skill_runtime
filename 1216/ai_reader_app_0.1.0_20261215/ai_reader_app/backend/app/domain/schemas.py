from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class RunRequest(BaseModel):
    question: str = Field(min_length=1, max_length=8000)
    thread_id: str | None = None
    mode: Literal["ask", "explain", "compare", "note"] = "ask"
    anchor: dict[str, Any] | None = None
    anchors: list[dict[str, Any]] = Field(default_factory=list)
    include_document: bool | None = None
    kb_ids: list[str] | None = None
    context_scope: Literal["auto", "selection", "neighbors", "section"] | None = None


class AnnotationCreate(BaseModel):
    kind: Literal["highlight", "underline", "note", "question", "ai_explanation"] = "highlight"
    color: str = "#f3c969"
    anchor: dict[str, Any]
    quote: str = ""
    body: str = ""
    created_by: Literal["user", "ai"] = "user"
    source_artifact_id: str | None = None


class AnnotationUpdate(BaseModel):
    body: str | None = None
    color: str | None = None


class BookmarkCreate(BaseModel):
    label: str = Field(min_length=1, max_length=200)
    anchor: dict[str, Any] = Field(default_factory=dict)


class PositionUpdate(BaseModel):
    anchor: dict[str, Any] = Field(default_factory=dict)


class NoteCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body_md: str = ""
    document_id: str | None = None
    locator: dict[str, Any] = Field(default_factory=dict)


class NoteUpdate(BaseModel):
    title: str | None = None
    body_md: str | None = None


class CheckpointCreate(BaseModel):
    anchor: dict[str, Any]
    user_text: str = Field(min_length=1, max_length=12000)


class ArtifactAction(BaseModel):
    action: Literal["note", "dismiss"]


class CopyEditRequest(BaseModel):
    text: str = Field(min_length=0, max_length=5_000_000)
    note: str | None = None


class PublishRequest(BaseModel):
    kb_id: str


class MessageSaveRequest(BaseModel):
    target: Literal["note", "annotation"]


class ClientLogEntry(BaseModel):
    level: Literal["error", "warn", "info"] = "error"
    message: str = Field(min_length=1, max_length=4000)
    stack: str = Field(default="", max_length=10000)
    path: str = Field(default="", max_length=1000)
    context: dict[str, Any] = Field(default_factory=dict)


class AssessmentItem(BaseModel):
    category: Literal["covered", "partial", "conflict", "not_in_source", "equivalent", "inference"]
    user_claim: str = ""
    source_quote: str = ""
    evidence_id: str = ""
    note: str = ""


class AssessmentResult(BaseModel):
    summary: str = ""
    items: list[AssessmentItem] = Field(default_factory=list)
    coverage_ratio: float = 0.0
    suggested_reread: list[str] = Field(default_factory=list)
    limitations: str = ""


class ComparisonResult(BaseModel):
    summary: str = ""
    columns: list[str] = Field(default_factory=list)
    rows: list[dict[str, Any]] = Field(default_factory=list)


class NoteDraftResult(BaseModel):
    title: str
    body_md: str
