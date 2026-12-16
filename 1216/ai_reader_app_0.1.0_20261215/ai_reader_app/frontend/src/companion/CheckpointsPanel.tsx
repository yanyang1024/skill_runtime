import React from "react";
import { BrainCircuit, RefreshCw, TriangleAlert } from "lucide-react";
import type { Citation, Checkpoint } from "../types";
import { CitationChips } from "./ArtifactCard";
import { categoryMeta, formatDate, truncate } from "../lib/utils";

interface Props {
  checkpoints: Checkpoint[];
  onJumpCitation: (citation: Citation) => void;
  onRetry: (checkpoint: Checkpoint) => void;
}

export function CheckpointsPanel({ checkpoints, onJumpCitation, onRetry }: Props) {
  if (!checkpoints.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><BrainCircuit size={20} /></div>
        <h4>写下你的理解，再让原文来对照</h4>
        <p>划选一小节原文，点“快照”，用自己的话复述。系统会把你的复述与所选原文分条对照：覆盖了什么、哪里冲突、原文没提但可能属于推论的部分。</p>
        <p className="muted small">它不是考试分数，也不替你做最终判断；AI 反馈和你的原话始终分开保存。</p>
      </div>
    );
  }
  return (
    <div className="card-list">
      {checkpoints.map((cp) => {
        const asm = cp.assessment;
        const result = asm?.result || {};
        const ratio = typeof result.coverage_ratio === "number" ? Math.max(0, Math.min(1, result.coverage_ratio)) : null;
        const citations = asm?.citations || [];
        return (
          <article key={cp.id} className="checkpoint-card">
            <header className="checkpoint-head">
              <span className="cp-label"><BrainCircuit size={14} /> 理解快照</span>
              <span className="muted small">{formatDate(cp.created_at)}</span>
            </header>
            <blockquote className="cp-scope">{truncate(cp.scope_quote || "（未记录范围引文）", 150)}</blockquote>
            <div className="cp-section">
              <div className="cp-section-label">我的复述</div>
              <p className="cp-recall">{cp.user_text}</p>
            </div>

            {!asm && <div className="muted small">暂无反馈。</div>}
            {asm?.status === "pending" && <div className="muted small">正在对照原文…</div>}
            {asm?.status === "failed" && (
              <div className="run-error"><TriangleAlert size={14} /> 反馈生成失败：{asm.error || "未知错误"}</div>
            )}
            {asm?.status === "done" && (
              <div className="cp-feedback">
                {result.summary && <p className="cp-summary">{result.summary}</p>}
                {ratio !== null && (
                  <div className="coverage">
                    <div className="coverage-head">
                      <span>原文要点覆盖</span>
                      <strong>{Math.round(ratio * 100)}%</strong>
                    </div>
                    <div className="coverage-bar"><div style={{ width: `${ratio * 100}%` }} /></div>
                    <div className="muted tiny">仅指所选范围的要点覆盖，不是理解能力评分。</div>
                  </div>
                )}
                <div className="feedback-items">
                  {(result.items || []).map((item, i) => {
                    const meta = categoryMeta[item.category] || { label: item.category, tone: "neutral" };
                    return (
                      <div key={i} className={`feedback-item tone-${meta.tone}`}>
                        <span className={`fb-badge tone-${meta.tone}`}>{meta.label}</span>
                        {item.user_claim && <div className="fb-claim">你的复述：{item.user_claim}</div>}
                        {item.note && <p>{item.note}</p>}
                        {item.source_quote && (
                          <div className="fb-source">
                            <span className="muted tiny">原文</span>
                            <blockquote>{item.source_quote}</blockquote>
                            {item.evidence_id && (
                              <button
                                className="cite-inline"
                                onClick={() => {
                                  const c = citations.find((x) => x.evidence_id === item.evidence_id);
                                  if (c) onJumpCitation(c);
                                }}
                              >
                                {item.evidence_id}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <CitationChips citations={citations} onCitation={onJumpCitation} compact />
                {result.limitations && <p className="cp-limits">局限：{result.limitations}</p>}
              </div>
            )}
            <footer className="cp-actions">
              <button className="btn ghost small" onClick={() => onRetry(cp)}><RefreshCw size={13} /> 就这个范围再写一次</button>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
