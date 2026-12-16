import React, { useState } from "react";
import { BookmarkPlus, Check, Table2, X } from "lucide-react";
import type { Artifact, Citation } from "../types";
import { MarkdownView } from "../components/Markdown";

interface Props {
  artifact: Artifact;
  citations: Citation[];
  onCitation: (citation: Citation) => void;
  onAction: (artifact: Artifact, action: "note" | "dismiss") => Promise<void>;
}

export function CitationChips({
  citations,
  onCitation,
  compact = false,
}: {
  citations: Citation[];
  onCitation: (citation: Citation) => void;
  compact?: boolean;
}) {
  if (!citations?.length) return null;
  return (
    <div className={`citation-row ${compact ? "compact" : ""}`}>
      {citations.map((c) => (
        <button key={c.id || `${c.evidence_id}-${c.title}`} className={`citation-chip source-${c.source_kind}`} onClick={() => onCitation(c)} title={c.quote}>
          <span className="cite-id">{c.evidence_id}</span>
          <span className="cite-title">{c.source_kind === "kb" ? "知识库 · " : ""}{c.title}</span>
          {c.status === "selection" && <span className="cite-note">选区快照</span>}
        </button>
      ))}
    </div>
  );
}

export function ArtifactCard({ artifact, citations, onCitation, onAction }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const data = artifact.data || {};
  if (artifact.status === "dismissed") return null;
  const artifactCitations = citations.filter((c) => c.artifact_id === artifact.id);

  const run = async (action: "note" | "dismiss") => {
    setBusy(action);
    try {
      await onAction(artifact, action);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={`artifact-card artifact-${artifact.kind}`}>
      <header className="artifact-head">
        <span className="artifact-kind"><Table2 size={14} /> {artifact.kind === "comparison" ? "对比卡片" : "笔记草稿"}</span>
        {artifact.status === "accepted" && <span className="saved-badge"><Check size={13} /> 已保存为笔记</span>}
      </header>

      {artifact.kind === "comparison" && (
        <>
          {data.summary && <MarkdownView source={String(data.summary)} onCitation={(eid) => {
            const c = artifactCitations.find((x) => x.evidence_id === eid);
            if (c) onCitation(c);
          }} />}
          {Array.isArray(data.columns) && Array.isArray(data.rows) && (
            <div className="compare-table-wrap">
              <table className="compare-table">
                <thead>
                  <tr>
                    {data.columns.map((col: string) => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row: Record<string, any>, i: number) => (
                    <tr key={i}>
                      {data.columns.map((col: string) => (
                        <td key={col}>{String(row?.[col] ?? "")}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {artifact.kind === "note_draft" && (
        <div className="note-draft">
          <h4>{data.title || "未命名笔记"}</h4>
          <MarkdownView source={String(data.body_md || "")} onCitation={(eid) => {
            const c = artifactCitations.find((x) => x.evidence_id === eid);
            if (c) onCitation(c);
          }} />
        </div>
      )}

      <CitationChips citations={artifactCitations} onCitation={onCitation} compact />

      {artifact.status === "proposed" && (
        <footer className="artifact-actions">
          <button className="btn primary small" disabled={busy !== null} onClick={() => run("note")}>
            <BookmarkPlus size={14} /> {busy === "note" ? "保存中…" : "保存为笔记"}
          </button>
          <button className="btn ghost small" disabled={busy !== null} onClick={() => run("dismiss")}>
            <X size={14} /> 忽略
          </button>
        </footer>
      )}
    </section>
  );
}
