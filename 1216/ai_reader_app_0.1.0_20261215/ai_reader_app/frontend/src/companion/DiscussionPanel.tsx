import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Highlighter,
  History,
  Loader2,
  NotebookPen,
  Send,
  Sparkles,
  Square,
  X,
  XCircle,
} from "lucide-react";
import type {
  Artifact,
  Citation,
  ContextScope,
  KbCollection,
  LiveRun,
  Message,
  PromptDraft,
  RunMode,
  ThreadDetail,
  ThreadSummary,
} from "../types";
import { MarkdownView } from "../components/Markdown";
import { ArtifactCard, CitationChips } from "./ArtifactCard";

interface Props {
  threads: ThreadSummary[];
  activeThreadId: string | null;
  threadDetail: ThreadDetail | null;
  live: LiveRun | null;
  pendingQuestion: string | null;
  draft: PromptDraft | null;
  batchCount: number;
  contextScope: ContextScope;
  includeDocument: boolean;
  selectedKbIds: string[];
  kbCollections: KbCollection[];
  focusSignal: number;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onSubmit: (question: string, mode: RunMode) => Promise<boolean>;
  onCancelDraft: () => void;
  onContextScopeChange: (value: ContextScope) => void;
  onStop: () => void;
  onCitation: (citation: Citation) => void;
  onArtifactAction: (artifact: Artifact, action: "note" | "dismiss") => Promise<void>;
  onSaveMessage: (message: Message, target: "note" | "annotation") => Promise<void>;
  onToggleKb: (id: string) => void;
  onIncludeDocument: (value: boolean) => void;
}

function resolveMarker(citations: Citation[], eid: string): Citation | undefined {
  return citations.find((c) => c.evidence_id === eid);
}

function StageTimeline({ live }: { live: LiveRun }) {
  const stages = Object.values(live.stages);
  if (!stages.length) return null;
  return (
    <ul className="stage-list">
      {stages.map((stage) => (
        <li key={stage.name} className={`stage ${stage.state}`}>
          {stage.state === "running" ? <Loader2 size={13} className="spin" /> : stage.state === "completed" ? <CheckCircle2 size={13} /> : <Circle size={13} />}
          <span>{stage.label}</span>
        </li>
      ))}
    </ul>
  );
}

function ContextSummary({ live }: { live: LiveRun }) {
  const [open, setOpen] = useState(false);
  const ctx = live.context;
  if (!ctx) return null;
  const c = ctx.counts;
  return (
    <div className="context-box">
      <button className="context-toggle" onClick={() => setOpen((v) => !v)}>
        <BookOpen size={13} /> 本次附带了 {c.total} 条证据（原文 {c.doc} · 知识库 {c.kb} · 约 {c.chars} 字）
        <span className="context-caret">{open ? "收起" : "查看"}</span>
      </button>
      {open && (
        <div className="context-items">
          {ctx.evidence.map((ev) => (
            <div key={ev.eid} className="context-item">
              <div className="context-item-head">
                <span className="cite-id">{ev.eid}</span>
                <strong>{ev.title}</strong>
                <span className={`source-tag ${ev.source}`}>{ev.source === "kb" ? "知识库" : "原文"}</span>
              </div>
              <p>{ev.snippet}</p>
            </div>
          ))}
          {ctx.warnings.length > 0 && <div className="context-warning">{ctx.warnings.join("；")}</div>}
        </div>
      )}
    </div>
  );
}

function LiveBubble({
  live,
  pendingQuestion,
  onCitation,
  onArtifactAction,
}: {
  live: LiveRun;
  pendingQuestion: string | null;
  onCitation: (citation: Citation) => void;
  onArtifactAction: (artifact: Artifact, action: "note" | "dismiss") => Promise<void>;
}) {
  const isActive = live.status === "streaming";
  return (
    <div className="turn">
      {pendingQuestion && (
        <div className="bubble user">
          <div className="bubble-role">你</div>
          <div className="bubble-text">{pendingQuestion}</div>
        </div>
      )}
      <div className={`bubble assistant ${live.status}`}>
        <div className="bubble-role">
          <Sparkles size={13} /> 阅读助手
          {isActive && <span className="live-dot">生成中</span>}
          {live.status === "failed" && <span className="badge bad">失败</span>}
          {live.status === "cancelled" && <span className="badge neutral">已停止</span>}
        </div>
        {isActive && <StageTimeline live={live} />}
        <ContextSummary live={live} />
        {live.content && (
          <MarkdownView
            source={live.content}
            onCitation={(eid) => {
              const c = resolveMarker(live.citations, eid);
              if (c) onCitation(c);
            }}
          />
        )}
        {isActive && !live.content && live.status === "streaming" && (
          <div className="typing"><span /><span /><span /></div>
        )}
        <CitationChips citations={live.citations.filter((c) => !c.artifact_id)} onCitation={onCitation} />
        {live.artifacts.map((art) => (
          <ArtifactCard key={art.id} artifact={art} citations={live.citations} onCitation={onCitation} onAction={onArtifactAction} />
        ))}
        {live.error && (
          <div className="run-error">
            <XCircle size={15} /> {live.error}
          </div>
        )}
      </div>
    </div>
  );
}

export function DiscussionPanel({
  threads,
  activeThreadId,
  threadDetail,
  live,
  pendingQuestion,
  draft,
  batchCount,
  contextScope,
  includeDocument,
  selectedKbIds,
  kbCollections,
  focusSignal,
  onSelectThread,
  onNewThread,
  onSubmit,
  onCancelDraft,
  onContextScopeChange,
  onStop,
  onCitation,
  onArtifactAction,
  onSaveMessage,
  onToggleKb,
  onIncludeDocument,
}: Props) {
  const [text, setText] = useState("");
  const [savingAction, setSavingAction] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastDraftId = useRef<string | null>(null);
  const activeThread = threads.find((t) => t.id === activeThreadId) || threadDetail?.thread || null;
  const threadAnchors = (threadDetail?.thread.scope.anchors || activeThread?.scope?.anchors || []).length;
  const busy = live !== null;
  const canAnnotate = Boolean(threadDetail?.thread.anchor || (threadDetail?.thread.scope.anchors || []).length);
  const draftBlocked = Boolean(draft?.needsBatch && batchCount === 0);

  useEffect(() => {
    if (focusSignal > 0) inputRef.current?.focus();
  }, [focusSignal]);

  // A new draft replaces the composer text with its editable prompt. Cancelling
  // or successfully sending it clears that prefilled text again.
  useEffect(() => {
    if (draft) {
      setText(draft.prompt);
      lastDraftId.current = draft.id;
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (lastDraftId.current) {
      lastDraftId.current = null;
      setText("");
    }
  }, [draft?.id]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [threadDetail?.messages.length, live?.content, live?.status]);

  const artifactsByRun = useMemo(() => {
    const map: Record<string, Artifact[]> = {};
    for (const art of threadDetail?.artifacts || []) {
      if (art.status === "dismissed") continue;
      (map[art.run_id] ||= []).push(art);
    }
    return map;
  }, [threadDetail?.artifacts]);

  const citationsForArtifact = (artifact: Artifact): Citation[] => {
    if (live?.artifacts.some((a) => a.id === artifact.id)) return live.citations;
    const allCits = (threadDetail?.messages || []).flatMap((m) => m.citations || []);
    return allCits.filter((c) => c.artifact_id === artifact.id);
  };

  const submit = async () => {
    const q = text.trim();
    if (!q || busy || draftBlocked) return;
    const ok = await onSubmit(q, draft?.mode || "ask");
    if (ok) setText("");
  };

  const saveMessage = async (msg: Message, target: "note" | "annotation") => {
    const key = `${msg.id}:${target}`;
    setSavingAction(key);
    try {
      await onSaveMessage(msg, target);
    } finally {
      setSavingAction(null);
    }
  };

  const scopeLabel = batchCount > 0
    ? `本次使用 ${batchCount} 个新选区`
    : threadAnchors > 0
      ? `沿用本讨论的 ${threadAnchors} 个选区`
      : "未选原文：将检索全文";

  return (
    <div className="discussion-panel">
      <div className="thread-bar">
        <History size={15} />
        <select
          value={activeThreadId || ""}
          onChange={(event) => {
            if (!event.target.value) onNewThread();
            else onSelectThread(event.target.value);
          }}
          aria-label="选择讨论"
        >
          <option value="">新讨论</option>
          {threads.map((t) => (
            <option key={t.id} value={t.id}>{t.title}</option>
          ))}
        </select>
        {activeThread && threads.some((t) => t.id === activeThreadId) && <span className="thread-count">{activeThread.message_count}</span>}
      </div>

      <div className="discussion-scroll" ref={listRef}>
        {!live && !threadDetail && (
          <div className="empty-state discuss-empty">
            <div className="empty-icon"><Sparkles size={20} /></div>
            <h4>先选上下文，再确认提示词</h4>
            <p>划选正文后，点“解释…”或“提问”把选区放进上下文；在下方修改提示词，确认后才会发送给模型。也可以不选内容，直接问整篇文档。</p>
            <ul>
              <li>短词或短语会自动带入所在小节，避免脱离上下文解释。</li>
              <li>批量加入多个选区后，可以一起对比或整理笔记草稿。</li>
              <li>回答下方可以把 AI 的解释另存为笔记，或存回原文批注。</li>
            </ul>
          </div>
        )}

        {threadDetail?.messages.map((msg) => {
          if (msg.role === "user") {
            return (
              <div className="turn" key={msg.id}>
                <div className="bubble user">
                  <div className="bubble-role">你</div>
                  <div className="bubble-text">{msg.content}</div>
                </div>
              </div>
            );
          }
          const cits = msg.citations || [];
          const arts = artifactsByRun[msg.run_id || ""] || [];
          if (!msg.content && !arts.length && msg.status === "streaming") return null;
          return (
            <div className="turn" key={msg.id}>
              <div className={`bubble assistant ${msg.status}`}>
                <div className="bubble-role">
                  <Sparkles size={13} /> 阅读助手
                  {msg.status === "failed" && <span className="badge bad">失败</span>}
                  {msg.status === "cancelled" && <span className="badge neutral">已停止</span>}
                </div>
                {msg.content && (
                  <MarkdownView
                    source={msg.content}
                    onCitation={(eid) => {
                      const c = resolveMarker(cits, eid);
                      if (c) onCitation(c);
                    }}
                  />
                )}
                <CitationChips citations={cits.filter((c) => !c.artifact_id)} onCitation={onCitation} />
                {arts.map((art) => (
                  <ArtifactCard key={art.id} artifact={art} citations={citationsForArtifact(art)} onCitation={onCitation} onAction={onArtifactAction} />
                ))}
                {msg.status === "failed" && msg.run_error && (
                  <div className="run-error"><XCircle size={15} /> {msg.run_error}</div>
                )}
                {msg.status === "done" && msg.content && (
                  <div className="msg-actions">
                    <button
                      disabled={savingAction !== null}
                      onClick={() => void saveMessage(msg, "note")}
                      title="把这条回答保存到右侧“笔记”，可继续编辑"
                    >
                      <NotebookPen size={13} /> {savingAction === `${msg.id}:note` ? "保存中…" : "存为笔记"}
                    </button>
                    {canAnnotate && (
                      <button
                        disabled={savingAction !== null}
                        onClick={() => void saveMessage(msg, "annotation")}
                        title="把这条回答存回这条讨论所绑定的原文选区，之后可点高亮再次查看"
                      >
                        <Highlighter size={13} /> {savingAction === `${msg.id}:annotation` ? "保存中…" : "存为批注"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {live && <LiveBubble live={live} pendingQuestion={pendingQuestion} onCitation={onCitation} onArtifactAction={onArtifactAction} />}
      </div>

      <div className="composer">
        {draft && (
          <div className={`draft-banner ${draftBlocked ? "blocked" : ""}`}>
            <div className="draft-copy">
              <div className="draft-title">
                <Sparkles size={13} /> {draft.title}
                <span className="draft-tag">发送前确认</span>
              </div>
              <div className="draft-hint">
                {draftBlocked
                  ? "请先在原文中选择内容；也可以取消后直接输入问题。"
                  : draft.needsBatch
                    ? `基于已选 ${batchCount} 个选区。先检查下方提示词和上下文，确认后才会调用模型生成。`
                    : "先检查下方提示词和上下文，确认后才会调用模型生成。"}
              </div>
            </div>
            <button className="draft-cancel" onClick={onCancelDraft} disabled={busy} title="取消这次生成">
              <X size={13} /> 取消
            </button>
          </div>
        )}

        <div className="composer-scope">
          <span className="scope-pill"><BookOpen size={12} /> {scopeLabel}</span>
          {(batchCount > 0 || threadAnchors > 0) && (
            <label className="scope-select-wrap" title="决定选区之外还带入多少原文。短词/短语在“自动”下会带入所在小节，避免脱离上下文。">
              <span>上下文</span>
              <select
                className="scope-select"
                value={contextScope}
                onChange={(e) => onContextScopeChange(e.target.value as ContextScope)}
                disabled={busy}
              >
                <option value="auto">自动（短选区带入小节）</option>
                <option value="section">所在小节</option>
                <option value="neighbors">前后范围</option>
                <option value="selection">仅选区</option>
              </select>
            </label>
          )}
          <label className="mini-check">
            <input type="checkbox" checked={includeDocument} onChange={(e) => onIncludeDocument(e.target.checked)} />
            同时检索全文
          </label>
        </div>
        {kbCollections.length > 0 && (
          <div className="composer-kb">
            <span className="kb-label">附加知识库</span>
            {kbCollections.map((col) => (
              <label key={col.id} className={`kb-chip ${selectedKbIds.includes(col.id) ? "on" : ""}`} title={col.description}>
                <input type="checkbox" checked={selectedKbIds.includes(col.id)} onChange={() => onToggleKb(col.id)} />
                {col.name}
              </label>
            ))}
          </div>
        )}
        <div className="composer-box">
          <textarea
            ref={inputRef}
            rows={draft ? 3 : 2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={
              busy
                ? "正在生成回答…"
                : draft
                  ? "可在这里修改提示词，确认后才会发送…"
                  : "针对选区提问，或直接输入关于文档的问题（Enter 发送，Shift+Enter 换行）"
            }
            disabled={busy}
          />
          {busy ? (
            <button className="send-btn stop" onClick={onStop} title="停止生成">
              <Square size={15} />
            </button>
          ) : draft ? (
            <button
              className="send-btn confirm"
              disabled={!text.trim() || draftBlocked}
              onClick={() => void submit()}
              title={draft.confirmLabel}
            >
              <Check size={15} /> {draft.confirmLabel}
            </button>
          ) : (
            <button className="send-btn" disabled={!text.trim()} onClick={() => void submit()} title="发送">
              <Send size={16} />
            </button>
          )}
        </div>
        <div className="composer-note">
          {draft ? "提示词可直接修改；Enter 确认发送，Shift+Enter 换行。" : "回答由内网模型基于所附证据生成；引用只表示出处，不替代你的判断。"}
        </div>
      </div>
    </div>
  );
}
