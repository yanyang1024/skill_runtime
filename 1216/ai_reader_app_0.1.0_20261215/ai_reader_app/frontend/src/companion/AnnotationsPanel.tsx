import React, { useState } from "react";
import { Highlighter, MapPin, MessageSquareText, Save, Trash2 } from "lucide-react";
import type { Annotation } from "../types";
import { formatDate, truncate } from "../lib/utils";

interface Props {
  annotations: Annotation[];
  activeAnnotationId: string | null;
  onJump: (annotation: Annotation) => void;
  onUpdate: (id: string, patch: { body?: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const KIND_LABEL: Record<string, string> = {
  highlight: "高亮",
  underline: "划线",
  note: "笔记",
  question: "问题",
  ai_explanation: "AI 解释",
};

export function AnnotationsPanel({ annotations, activeAnnotationId, onJump, onUpdate, onDelete }: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  if (!annotations.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><Highlighter size={20} /></div>
        <h4>还没有批注</h4>
        <p>划选一段原文，点“笔记”写下你的想法，或把 AI 的解释保存为批注。高亮会留在原文对应位置。</p>
      </div>
    );
  }

  return (
    <div className="card-list">
      {annotations.map((ann) => {
        const draft = drafts[ann.id] ?? ann.body;
        const dirty = draft !== ann.body;
        const active = activeAnnotationId === ann.id;
        return (
          <article key={ann.id} className={`annotation-card ${active ? "active" : ""}`}>
            <header className="annotation-head">
              <span className="ann-kind" style={{ background: ann.kind === "highlight" ? ann.color : undefined }}>
                {ann.kind === "highlight" ? <Highlighter size={12} /> : ann.kind === "note" ? <MessageSquareText size={12} /> : <MapPin size={12} />}
                {KIND_LABEL[ann.kind] || ann.kind}
              </span>
              <span className="muted small">{ann.created_by === "ai" ? "AI 提议已保存 · " : ""}{formatDate(ann.created_at)}</span>
            </header>
            <blockquote className="ann-quote">{truncate(ann.quote || "（未记录原文引文）", 140)}</blockquote>
            <textarea
              className="ann-body"
              rows={3}
              value={draft}
              placeholder="写下你的理解、疑问或提醒…"
              onChange={(e) => setDrafts((prev) => ({ ...prev, [ann.id]: e.target.value }))}
            />
            <footer className="ann-actions">
              <button className="btn ghost small" onClick={() => onJump(ann)}><MapPin size={13} /> 定位原文</button>
              <span className="spacer" />
              {dirty && (
                <button
                  className="btn primary small"
                  disabled={savingId === ann.id}
                  onClick={async () => {
                    setSavingId(ann.id);
                    try {
                      await onUpdate(ann.id, { body: draft });
                    } finally {
                      setSavingId(null);
                    }
                  }}
                >
                  <Save size={13} /> {savingId === ann.id ? "保存中…" : "保存"}
                </button>
              )}
              <button
                className="btn danger-ghost small"
                onClick={() => {
                  if (window.confirm("删除这条批注？此操作不可撤销。")) onDelete(ann.id);
                }}
              >
                <Trash2 size={13} />
              </button>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
