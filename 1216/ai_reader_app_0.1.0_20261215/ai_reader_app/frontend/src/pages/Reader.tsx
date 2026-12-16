import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  FileText,
  Highlighter,
  Lightbulb,
  ListTree,
  Loader2,
  MessageCircleQuestion,
  MessageSquare,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Search,
  Send,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { api, del, patch, post, put, waitForJob } from "../lib/api";
import type {
  Anchor,
  Annotation,
  Artifact,
  Assessment,
  Block,
  Bookmark,
  Checkpoint,
  Citation,
  ContentResponse,
  ContextManifest,
  Doc,
  ContextScope,
  KbCollection,
  LiveRun,
  Locator,
  Message,
  Note,
  PromptDraft,
  RunInfo,
  RunMode,
  SelectionState,
  StageState,
  ThreadDetail,
  ThreadSummary,
} from "../types";
import { FORMAT_LABEL, formatBytes, isEditableFormat, truncate } from "../lib/utils";
import { buildCompareDraft, buildExplainDraft, buildNoteDraft } from "../lib/readerDrafts";
import { Modal } from "../components/Modal";
import { MarkdownView } from "../components/Markdown";
import { ReflowReader } from "../reader/ReflowReader";
import { PdfReader } from "../reader/PdfReader";
import { SheetReader } from "../reader/SheetReader";
import { DiscussionPanel } from "../companion/DiscussionPanel";
import { AnnotationsPanel } from "../companion/AnnotationsPanel";
import { NotesPanel } from "../companion/NotesPanel";
import { CheckpointsPanel } from "../companion/CheckpointsPanel";
import { SearchPanel } from "../companion/SearchPanel";

type RightTab = "discuss" | "annotations" | "notes" | "checkpoints" | "search";
type ModalState =
  | { type: "note"; anchor: Anchor; quote: string }
  | { type: "checkpoint"; anchor: Anchor; quote: string }
  | { type: "bookmark" }
  | { type: "source"; text: string }
  | { type: "publish" }
  | null;

interface ReaderProps {
  docId: string;
  onBack: () => void;
  onOpenDoc: (id: string) => void;
}

const SSE_EVENTS = [
  "run.started",
  "stage",
  "context.ready",
  "message.delta",
  "message.completed",
  "citations.created",
  "artifact.created",
  "run.completed",
  "run.failed",
  "run.cancelled",
];

function anchorKey(anchor: Anchor): string {
  return JSON.stringify(anchor);
}

function anchorToLocator(anchor: Anchor | null | undefined): Locator | null {
  if (!anchor) return null;
  if (anchor.kind === "pdf" && anchor.page) return { kind: "pdf", page: anchor.page, rects: anchor.rects || [] };
  if (anchor.kind === "sheet") return { kind: "sheet", sheet: anchor.sheet || "", range: anchor.range || anchor.cell };
  if (anchor.kind === "text") {
    const blockId = anchor.ranges?.[0]?.block_id || anchor.block_ids?.[0];
    if (blockId) return { kind: "text", block_id: blockId };
  }
  return null;
}

function locatorForSearchHit(hit: any): Locator | null {
  if (hit.page && hit.bbox) return { kind: "pdf", page: hit.page, rects: [hit.bbox], block_id: hit.id };
  if (hit.sheet) return { kind: "sheet", sheet: hit.sheet, range: hit.cell_range || undefined };
  if (hit.id) return { kind: "text", block_id: hit.id };
  return null;
}

function jobLabel(stage?: string): string {
  switch (stage) {
    case "queued":
    case "starting":
      return "排队等待解析";
    case "parsing":
      return "正在解析文档结构与位置";
    case "indexing":
      return "正在建立检索索引";
    default:
      return "正在处理文档";
  }
}

export function Reader({ docId, onBack, onOpenDoc }: ReaderProps) {
  const [content, setContent] = useState<ContentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] = useState<ThreadDetail | null>(null);
  const [live, setLive] = useState<LiveRun | null>(null);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [kbCollections, setKbCollections] = useState<KbCollection[]>([]);
  const [kbMode, setKbMode] = useState<string>("mock");
  const [selectedKbIds, setSelectedKbIds] = useState<string[]>([]);
  const [includeDocument, setIncludeDocument] = useState(false);
  const [contextScope, setContextScope] = useState<ContextScope>("auto");
  const [draft, setDraft] = useState<PromptDraft | null>(null);

  const [restorePosition, setRestorePosition] = useState<Anchor | null>(null);
  const positionRef = useRef<Anchor | null>(null);
  const savePositionTimer = useRef<number | null>(null);
  const positionLoadedRef = useRef(false);

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [batch, setBatch] = useState<Array<{ id: string; anchor: Anchor; quote: string }>>([]);
  const [jump, setJump] = useState<{ locator: Locator; nonce: number } | null>(null);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [tab, setTab] = useState<RightTab>("discuss");
  const [leftTab, setLeftTab] = useState<"outline" | "bookmarks">("outline");
  const [leftOpen, setLeftOpen] = useState(true);
  const [focusSignal, setFocusSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [modalText, setModalText] = useState("");
  const [modalTitle, setModalTitle] = useState("");
  const [modalKbId, setModalKbId] = useState("");
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const esRef = useRef<EventSource | null>(null);
  const runLockRef = useRef(false);
  const toastTimer = useRef<number | null>(null);

  const doc = content?.document || null;
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const refreshContent = useCallback(async () => {
    const c = await api<ContentResponse>(`/api/documents/${docId}/content`);
    setContent(c);
    return c;
  }, [docId]);

  const refreshAnnotations = useCallback(async () => {
    try {
      const res = await api<{ annotations: Annotation[] }>(`/api/documents/${docId}/annotations`);
      setAnnotations(res.annotations);
    } catch {
      /* keep the last good list */
    }
  }, [docId]);

  const refreshBookmarks = useCallback(async () => {
    try {
      const res = await api<{ bookmarks: Bookmark[] }>(`/api/documents/${docId}/bookmarks`);
      setBookmarks(res.bookmarks);
    } catch {
      /* ignore */
    }
  }, [docId]);

  const refreshThreads = useCallback(async () => {
    try {
      const res = await api<{ threads: ThreadSummary[] }>(`/api/documents/${docId}/threads`);
      setThreads(res.threads);
    } catch {
      /* ignore */
    }
  }, [docId]);

  const refreshNotes = useCallback(async () => {
    try {
      const res = await api<{ notes: Note[] }>(`/api/notes?document_id=${encodeURIComponent(docId)}`);
      setNotes(res.notes);
    } catch {
      /* ignore */
    }
  }, [docId]);

  const refreshCheckpoints = useCallback(async () => {
    try {
      const res = await api<{ checkpoints: Checkpoint[] }>(`/api/documents/${docId}/checkpoints`);
      setCheckpoints(res.checkpoints);
    } catch {
      /* ignore */
    }
  }, [docId]);

  const loadThread = useCallback(async (threadId: string) => {
    try {
      const detail = await api<ThreadDetail>(`/api/threads/${threadId}`);
      setThreadDetail(detail);
      setActiveThreadId(threadId);
      const scope = detail.thread.scope || {};
      setIncludeDocument(Boolean(scope.include_document));
      setSelectedKbIds(scope.kb_ids || []);
      setContextScope((scope.context_scope as ContextScope) || "auto");
      setBatch([]);
      setSelection(null);
      setDraft(null);
    } catch (err: any) {
      showToast(err?.message || "加载讨论失败");
    }
  }, [showToast]);

  // Reset and load everything when the document changes.
  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    setContent(null);
    setLoading(true);
    setError(null);
    setAnnotations([]);
    setBookmarks([]);
    setThreads([]);
    setActiveThreadId(null);
    setThreadDetail(null);
    setLive(null);
    setPendingQuestion(null);
    setNotes([]);
    setCheckpoints([]);
    setSelectedKbIds([]);
    setIncludeDocument(false);
    setContextScope("auto");
    setDraft(null);
    setSelection(null);
    setBatch([]);
    setJump(null);
    setActiveAnnotationId(null);
    setTab("discuss");
    setModal(null);
    setRestorePosition(null);
    positionRef.current = null;
    positionLoadedRef.current = false;
    runLockRef.current = false;

    const tick = async () => {
      try {
        const c = await api<ContentResponse>(`/api/documents/${docId}/content`);
        if (cancelled) return;
        setContent(c);
        const job = c.document.job;
        const pending = job && (job.status === "queued" || job.status === "running");
        if (pending) {
          timer = window.setTimeout(tick, 550);
          return;
        }
        setLoading(false);
        if (c.document.has_content && !positionLoadedRef.current) {
          positionLoadedRef.current = true;
          try {
            const posRes = await api<{ position: { anchor: Anchor } | null }>(`/api/documents/${docId}/position`);
            if (!cancelled) {
              setRestorePosition(posRes.position?.anchor || null);
              positionRef.current = posRes.position?.anchor || null;
            }
          } catch {
            /* no saved position */
          }
        }
      } catch (err: any) {
        if (cancelled) return;
        setError(err?.message || "加载文档失败");
        setLoading(false);
      }
    };
    void tick();

    void refreshAnnotations();
    void refreshBookmarks();
    void refreshThreads();
    void refreshNotes();
    void refreshCheckpoints();
    api<{ mode: string; collections: KbCollection[] }>("/api/kb/collections")
      .then((res) => {
        if (cancelled) return;
        setKbCollections(res.collections || []);
        setKbMode(res.mode || "mock");
      })
      .catch(() => {
        if (!cancelled) setKbCollections([]);
      });

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  // Clear the floating selection toolbar when clicking elsewhere.
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".selection-toolbar") || target?.closest(".modal")) return;
      setSelection(null);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const handlePositionChange = useCallback(
    (anchor: Anchor) => {
      positionRef.current = anchor;
      if (savePositionTimer.current) window.clearTimeout(savePositionTimer.current);
      savePositionTimer.current = window.setTimeout(() => {
        void put(`/api/documents/${docId}/position`, { anchor }).catch(() => undefined);
      }, 800);
    },
    [docId]
  );

  const jumpToLocator = useCallback(
    (locator: Locator | null) => {
      if (!locator) return;
      if (locator.kind === "kb") {
        showToast("这条依据来自外部知识库，没有对应的本地原文位置。");
        return;
      }
      setJump({ locator, nonce: Date.now() });
    },
    [showToast]
  );

  const handleCitation = useCallback(
    (citation: Citation) => {
      jumpToLocator(citation.locator);
    },
    [jumpToLocator]
  );

  const handleAnnotationClick = useCallback(
    (id: string) => {
      const ann = annotations.find((a) => a.id === id);
      setActiveAnnotationId(id);
      setTab("annotations");
      if (ann) {
        const loc = anchorToLocator(ann.anchor);
        if (loc) jumpToLocator(loc);
      }
    },
    [annotations, jumpToLocator]
  );

  const addBatch = useCallback((anchor: Anchor, quote: string, replace = false) => {
    setBatch((prev) => {
      if (replace) return [{ id: `${Date.now()}-${Math.random()}`, anchor, quote }];
      if (prev.some((item) => anchorKey(item.anchor) === anchorKey(anchor))) return prev;
      return [...prev, { id: `${Date.now()}-${Math.random()}`, anchor, quote }];
    });
  }, []);

  const handleSelect = useCallback((sel: SelectionState) => {
    setSelection(sel);
  }, []);

  const finishRun = useCallback(
    async (runId: string, threadId: string) => {
      try {
        const detail = await api<ThreadDetail>(`/api/threads/${threadId}`);
        setThreadDetail(detail);
        setActiveThreadId(threadId);
        setPendingQuestion(null);
        setLive((prev) => (prev && prev.runId === runId ? null : prev));
        const scope = detail.thread.scope || {};
        setIncludeDocument(Boolean(scope.include_document));
        setSelectedKbIds(scope.kb_ids || []);
        setContextScope((scope.context_scope as ContextScope) || "auto");
        setDraft(null);
        setBatch([]);
        setSelection(null);
        runLockRef.current = false;
        void refreshThreads();
      } catch (err: any) {
        setPendingQuestion(null);
        runLockRef.current = false;
        setLive((prev) =>
          prev && prev.runId === runId
            ? { ...prev, status: "failed", error: "回答已生成，但加载讨论失败：" + (err?.message || "未知错误") }
            : prev
        );
      }
    },
    [refreshThreads]
  );

  const openStream = useCallback(
    (runId: string, threadId: string) => {
      if (esRef.current) esRef.current.close();
      const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events?after=0`);
      esRef.current = es;
      const update = (updater: (prev: LiveRun) => LiveRun) => {
        setLive((prev) => (prev && prev.runId === runId ? updater(prev) : prev));
      };
      const finish = (status: LiveRun["status"], error?: string) => {
        if (esRef.current === es) {
          es.close();
          esRef.current = null;
        }
        update((prev) => ({ ...prev, status, error: error ?? prev.error }));
        void finishRun(runId, threadId);
      };
      SSE_EVENTS.forEach((type) => {
        es.addEventListener(type, (event) => {
          let data: any;
          try {
            data = JSON.parse((event as MessageEvent).data);
          } catch {
            return;
          }
          const payload = data.payload || {};
          if (type === "stage") {
            update((prev) => ({
              ...prev,
              stages: { ...prev.stages, [payload.name]: { name: payload.name, state: payload.state, label: payload.label } as StageState },
            }));
          } else if (type === "context.ready") {
            update((prev) => ({
              ...prev,
              context: {
                counts: payload.counts || { doc: 0, kb: 0, total: 0, chars: 0 },
                warnings: payload.warnings || [],
                evidence: payload.evidence || [],
                kb_ids: payload.kb_ids || [],
              } as ContextManifest,
            }));
          } else if (type === "message.delta") {
            update((prev) => ({ ...prev, content: prev.content + (payload.delta || "") }));
          } else if (type === "message.completed") {
            update((prev) => ({ ...prev, content: payload.content ?? prev.content }));
          } else if (type === "citations.created") {
            update((prev) => ({ ...prev, citations: payload.citations || [] }));
          } else if (type === "artifact.created") {
            update((prev) => ({ ...prev, artifacts: payload.artifact ? [...prev.artifacts.filter((a) => a.id !== payload.artifact.id), payload.artifact] : prev.artifacts }));
          } else if (type === "run.completed") {
            finish("completed");
          } else if (type === "run.failed") {
            finish("failed", payload.error || "模型运行失败");
          } else if (type === "run.cancelled") {
            finish("cancelled");
          }
        });
      });
    },
    [finishRun]
  );

  const startRun = useCallback(
    async (opts: { question: string; mode: RunMode; anchors?: Anchor[]; newThread?: boolean }): Promise<boolean> => {
      if (runLockRef.current || live?.status === "streaming") {
        showToast("请先等待当前回答完成，或点击停止生成后再开始新的讨论。");
        return false;
      }
      const anchors = opts.anchors ?? (batch.length ? batch.map((b) => b.anchor) : []);
      const useNewThread = Boolean(opts.newThread);
      const threadId = useNewThread ? undefined : activeThreadId || undefined;
      runLockRef.current = true;
      try {
        const res = await post<{ run_id: string; thread_id: string; assistant_message_id: string }>(`/api/documents/${docId}/runs`, {
          question: opts.question,
          mode: opts.mode,
          anchors,
          ...(threadId ? { thread_id: threadId } : {}),
          include_document: includeDocument,
          kb_ids: selectedKbIds,
          context_scope: contextScope,
        });
        if (useNewThread || !activeThreadId) {
          setActiveThreadId(res.thread_id);
          setThreadDetail(null);
        }
        setDraft(null);
        setPendingQuestion(opts.question.trim());
        setLive({
          runId: res.run_id,
          threadId: res.thread_id,
          assistantMessageId: res.assistant_message_id,
          mode: opts.mode,
          status: "streaming",
          content: "",
          stages: {},
          context: null,
          citations: [],
          artifacts: [],
          error: null,
        });
        setTab("discuss");
        openStream(res.run_id, res.thread_id);
        return true;
      } catch (err: any) {
        runLockRef.current = false;
        showToast(err?.message || "无法开始生成");
        return false;
      }
    },
    [activeThreadId, batch, contextScope, docId, includeDocument, live?.status, openStream, selectedKbIds, showToast]
  );

  const stopRun = useCallback(async () => {
    if (!live) return;
    try {
      await post(`/api/runs/${live.runId}/cancel`);
    } catch (err: any) {
      showToast(err?.message || "停止失败");
    }
  }, [live, showToast]);

  const handleSubmit = useCallback(
    async (question: string, mode: RunMode): Promise<boolean> => {
      const anchors = batch.length ? batch.map((b) => b.anchor) : undefined;
      if (mode !== "ask" && !anchors) {
        showToast("请先在原文中选择内容，再确认生成；也可以取消后直接输入问题。");
        return false;
      }
      return startRun({
        question,
        mode,
        anchors,
        newThread: mode !== "ask" ? true : undefined,
      });
    },
    [batch, showToast, startRun]
  );

  const handleSaveMessage = useCallback(
    async (msg: Message, target: "note" | "annotation") => {
      try {
        const res = await post<{ target: string; note: Note | null; annotation: Annotation | null }>(`/api/messages/${msg.id}/save`, { target });
        if (target === "note" && res.note) {
          await refreshNotes();
          showToast(res.note ? `已存为笔记《${res.note.title}》` : "已存为笔记");
          setTab("notes");
        } else if (res.annotation) {
          await refreshAnnotations();
          showToast("已存为原文批注，点开右侧“批注”可以查看或补充说明");
          setTab("annotations");
        }
      } catch (err: any) {
        showToast(err?.message || "保存失败");
      }
    },
    [refreshAnnotations, refreshNotes, showToast]
  );

  const onArtifactAction = useCallback(
    async (artifact: Artifact, action: "note" | "dismiss") => {
      try {
        const res = await post<{ artifact: Artifact; note: Note | null }>(`/api/artifacts/${artifact.id}/accept`, { action });
        if (action === "note") {
          showToast(res.note ? `已保存为笔记《${res.note.title}》` : "已保存为笔记");
          void refreshNotes();
          setTab("notes");
        } else {
          showToast("已忽略这张卡片");
        }
        if (live) {
          setLive((prev) => (prev ? { ...prev, artifacts: prev.artifacts.map((a) => (a.id === artifact.id ? res.artifact : a)) } : prev));
        }
        if (activeThreadId) {
          try {
            const detail = await api<ThreadDetail>(`/api/threads/${activeThreadId}`);
            setThreadDetail(detail);
          } catch {
            /* ignore */
          }
        }
      } catch (err: any) {
        showToast(err?.message || "操作失败");
      }
    },
    [activeThreadId, live, refreshNotes, showToast]
  );

  const closeModal = () => {
    if (modalBusy) return;
    setModal(null);
    setModalError(null);
  };

  const openNoteModal = (anchor: Anchor, quote: string) => {
    setModalText("");
    setModalError(null);
    setModal({ type: "note", anchor, quote });
  };

  const openCheckpointModal = (anchor: Anchor, quote: string) => {
    setModalText("");
    setModalError(null);
    setModal({ type: "checkpoint", anchor, quote });
  };

  const submitNoteModal = async () => {
    if (modal?.type !== "note") return;
    if (!modalText.trim()) {
      setModalError("写点什么再保存。");
      return;
    }
    setModalBusy(true);
    setModalError(null);
    try {
      await post(`/api/documents/${docId}/annotations`, {
        kind: "note",
        color: "#f3c969",
        anchor: modal.anchor,
        quote: modal.quote,
        body: modalText.trim(),
        created_by: "user",
      });
      await refreshAnnotations();
      setModal(null);
      setSelection(null);
      setTab("annotations");
      showToast("笔记已保存在原文位置");
    } catch (err: any) {
      setModalError(err?.message || "保存失败");
    } finally {
      setModalBusy(false);
    }
  };

  const submitCheckpointModal = async () => {
    if (modal?.type !== "checkpoint") return;
    if (!modalText.trim()) {
      setModalError("先用自己的话写下这段内容在讲什么。");
      return;
    }
    setModalBusy(true);
    setModalError(null);
    try {
      await post(`/api/documents/${docId}/checkpoints`, { anchor: modal.anchor, user_text: modalText.trim() });
      await refreshCheckpoints();
      setModal(null);
      setSelection(null);
      setTab("checkpoints");
      showToast("理解快照已保存，并已对照原文生成反馈");
    } catch (err: any) {
      setModalError(err?.message || "生成反馈失败");
    } finally {
      setModalBusy(false);
    }
  };

  const fallbackPositionAnchor = (): Anchor => {
    if (!content || !doc) return { kind: "text" };
    if (doc.format === "pdf") return { kind: "pdf", revision_id: content.revision_id || undefined, page: 1 };
    if (doc.format === "xlsx") {
      const firstSheet = content.outline?.[0]?.sheet || doc.metadata?.sheets?.[0]?.name || "";
      return { kind: "sheet", revision_id: content.revision_id || undefined, sheet: firstSheet, cell: "A1" };
    }
    const firstBlock = content.blocks.find((b) => b.kind !== "table") || content.blocks[0];
    return { kind: "text", revision_id: content.revision_id || undefined, block_ids: firstBlock ? [firstBlock.id] : [], quote: "" };
  };

  const submitBookmarkModal = async () => {
    if (!modalTitle.trim()) {
      setModalError("给书签起个名字。");
      return;
    }
    setModalBusy(true);
    setModalError(null);
    try {
      const current = positionRef.current;
      const anchor = current && Object.keys(current).length > 0 ? current : fallbackPositionAnchor();
      await post(`/api/documents/${docId}/bookmarks`, { label: modalTitle.trim(), anchor });
      await refreshBookmarks();
      setLeftTab("bookmarks");
      setLeftOpen(true);
      setModal(null);
      showToast("书签已添加");
    } catch (err: any) {
      setModalError(err?.message || "添加书签失败");
    } finally {
      setModalBusy(false);
    }
  };

  const openSourceEditor = async () => {
    if (!doc) return;
    try {
      const res = await api<{ text: string; editable: boolean }>(`/api/documents/${docId}/source`);
      if (!res.editable) {
        setModalError(null);
        showToast("原文只读。请先创建可编辑副本。");
        return;
      }
      setModalText(res.text);
      setModalError(null);
      setModal({ type: "source", text: res.text });
    } catch (err: any) {
      showToast(err?.message || "无法读取源文");
    }
  };

  const submitSourceModal = async () => {
    if (modal?.type !== "source") return;
    setModalBusy(true);
    setModalError(null);
    try {
      const res = await put<{ job: { id: string } }>(`/api/documents/${docId}/content`, { text: modalText });
      const job = await waitForJob(res.job.id);
      if (job.status === "failed") throw new Error(job.error || "保存后解析失败，副本仍保留上一版本");
      await refreshContent();
      await refreshAnnotations();
      // Block IDs change with each parsed revision, so old thread anchors no
      // longer point at the edited text. Start future discussions on the new revision.
      setActiveThreadId(null);
      setThreadDetail(null);
      setLive(null);
      setBatch([]);
      setJump(null);
      void refreshThreads();
      setModal(null);
      setSelection(null);
      setTab("discuss");
      showToast("副本已保存为新版本，后续讨论将基于新版本");
    } catch (err: any) {
      setModalError(err?.message || "保存失败");
    } finally {
      setModalBusy(false);
    }
  };

  const createCopy = async () => {
    try {
      const res = await post<{ document: Doc }>(`/api/documents/${docId}/copies`);
      showToast("已创建可编辑副本");
      onOpenDoc(res.document.id);
    } catch (err: any) {
      showToast(err?.message || "创建副本失败");
    }
  };

  const submitPublishModal = async () => {
    if (!modalKbId) {
      setModalError("请选择知识库。");
      return;
    }
    setModalBusy(true);
    setModalError(null);
    try {
      await post(`/api/documents/${docId}/publish`, { kb_id: modalKbId });
      setModal(null);
      showToast("已提交到知识库（请到知识库侧确认解析状态）");
    } catch (err: any) {
      setModalError(err?.message || "发布失败");
    } finally {
      setModalBusy(false);
    }
  };

  const handleSelectThread = (id: string) => {
    if (live?.status === "streaming") return;
    setDraft(null);
    void loadThread(id);
  };

  const handleNewThread = () => {
    if (live?.status === "streaming") return;
    setActiveThreadId(null);
    setThreadDetail(null);
    setIncludeDocument(false);
    setSelectedKbIds([]);
    setContextScope("auto");
    setDraft(null);
  };

  const removeBatchItem = (id: string) => {
    const next = batch.filter((item) => item.id !== id);
    setBatch(next);
    if (!next.length && draft?.needsBatch) setDraft(null);
  };

  const clearBatch = () => {
    setBatch([]);
    if (draft?.needsBatch) setDraft(null);
  };

  const useSelectionForAsk = () => {
    if (!selection) return;
    addBatch(selection.anchor, selection.quote);
    setSelection(null);
    setDraft(null);
    setTab("discuss");
    setFocusSignal((n) => n + 1);
  };

  const beginExplain = () => {
    if (!selection) return;
    const quote = selection.quote;
    addBatch(selection.anchor, quote);
    setSelection(null);
    setActiveAnnotationId(null);
    setContextScope("auto");
    setDraft(buildExplainDraft(quote));
    setTab("discuss");
    setFocusSignal((n) => n + 1);
  };

  const beginBatchCompare = () => {
    if (!batch.length) return;
    setSelection(null);
    setContextScope("auto");
    setDraft(buildCompareDraft());
    setTab("discuss");
    setFocusSignal((n) => n + 1);
  };

  const beginBatchNoteDraft = () => {
    if (!batch.length) return;
    setSelection(null);
    setContextScope("auto");
    setDraft(buildNoteDraft());
    setTab("discuss");
    setFocusSignal((n) => n + 1);
  };

  const outlineItems = content?.outline || [];

  const jumpOutline = (item: any) => {
    if (item.page && doc?.format === "pdf") {
      jumpToLocator({ kind: "pdf", page: item.page });
    } else if (item.sheet) {
      jumpToLocator({ kind: "sheet", sheet: item.sheet, range: "A1" });
    } else if (item.block_id) {
      jumpToLocator({ kind: "text", block_id: item.block_id });
    }
  };

  const handleSearchJump = (locator: Locator | null) => {
    if (locator) jumpToLocator(locator);
  };

  const renderReader = () => {
    if (!content || !doc) return null;
    if (!content.revision_id || !content.blocks.length && doc.format !== "pdf") {
      const job = doc.job;
      if (job && (job.status === "queued" || job.status === "running")) {
        return (
          <div className="processing-panel">
            <Loader2 size={28} className="spin" />
            <h3>{jobLabel(job.stage)}</h3>
            <p>{job.stage === "parsing" ? "文档解析完成后会自动显示，无需刷新页面。" : "正在准备可以检索和对话的原文结构。"}</p>
            <div className="progress-track"><div style={{ width: `${Math.round((job.progress || 0) * 100)}%` }} /></div>
          </div>
        );
      }
      return (
        <div className="reader-error">
          <strong>暂时无法阅读这份文档</strong>
          <p>{job?.error || "解析没有生成可读内容，请检查文件格式后重试。"}</p>
        </div>
      );
    }
    const common = {
      content,
      annotations,
      scrollRef,
      onSelect: handleSelect,
      onAnnotationClick: handleAnnotationClick,
      onPositionChange: handlePositionChange,
      restoreAnchor: restorePosition,
      jump,
      activeAnnotationId,
    };
    if (doc.format === "pdf") return <PdfReader docId={docId} {...common} />;
    if (doc.format === "xlsx") return <SheetReader docId={docId} {...common} />;
    return <ReflowReader {...common} />;
  };

  const meta = doc?.metadata || {};
  const isCopy = Boolean(meta.copy_of);
  const editable = doc ? isEditableFormat(doc.format) : false;
  const canCreateCopy = editable && !isCopy;
  const readingProgress = doc?.job?.status === "succeeded" ? 100 : Math.round((doc?.job?.progress || 0) * 100);

  if (loading && !content) {
    return (
      <div className="reader-shell loading-shell">
        <div className="reader-loading"><Loader2 className="spin" size={20} /> 正在打开文档…</div>
      </div>
    );
  }
  if (error && !content) {
    return (
      <div className="reader-shell">
        <header className="topbar"><button className="icon-btn" onClick={onBack}><ArrowLeft size={18} /></button><strong>打开失败</strong></header>
        <div className="reader-error"><strong>无法打开文档</strong><p>{error}</p><button className="btn primary" onClick={onBack}>返回资料库</button></div>
      </div>
    );
  }

  return (
    <div className="reader-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-btn" onClick={onBack} title="返回资料库"><ArrowLeft size={18} /></button>
          <button className="icon-btn hide-narrow" onClick={() => setLeftOpen((v) => !v)} title={leftOpen ? "收起侧栏" : "展开侧栏"}>
            {leftOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <div className="doc-heading">
            <h1 title={doc?.title}>{doc?.title || "未命名文档"}</h1>
            <div className="doc-sub">
              <span className={`fmt-badge fmt-${doc?.format}`}>{FORMAT_LABEL[doc?.format || ""] || doc?.format}</span>
              {isCopy && <span className="badge soft">可编辑副本</span>}
              {!isCopy && <span className="badge plain">原文只读</span>}
              <span className="muted small hide-narrow">{formatBytes(doc?.size || 0)}</span>
              {(meta.ocr_pages?.length || 0) > 0 && <span className="badge warn">含 {meta.ocr_pages.length} 页需 OCR</span>}
            </div>
          </div>
        </div>
        <div className="topbar-actions">
          <button
            className="btn ghost small hide-narrow"
            onClick={() => {
              const cur = positionRef.current;
              setModalTitle(cur?.kind === "pdf" && cur.page ? `第 ${cur.page} 页` : "");
              setModalError(null);
              setModal({ type: "bookmark" });
            }}
          >
            <BookmarkIcon size={15} /> 书签
          </button>
          {canCreateCopy && (
            <button className="btn ghost small" onClick={createCopy} title="创建可编辑副本，原文保持不变">
              <Copy size={15} /> 创建副本
            </button>
          )}
          {editable && isCopy && (
            <button className="btn ghost small" onClick={openSourceEditor}>
              <Pencil size={15} /> 编辑副本
            </button>
          )}
          {kbCollections.length > 0 && (
            <button
              className="btn ghost small hide-narrow"
              onClick={() => {
                setModalKbId(selectedKbIds[0] || kbCollections[0]?.id || "");
                setModalError(null);
                setModal({ type: "publish" });
              }}
              title="把当前文档提交到知识库"
            >
              <Database size={15} /> 发布到知识库
            </button>
          )}
        </div>
      </header>

      <div className="workspace">
        {leftOpen && (
          <aside className="left-rail">
            <div className="rail-tabs">
              <button className={leftTab === "outline" ? "active" : ""} onClick={() => setLeftTab("outline")}><ListTree size={14} /> 目录</button>
              <button className={leftTab === "bookmarks" ? "active" : ""} onClick={() => setLeftTab("bookmarks")}><BookmarkIcon size={14} /> 书签</button>
            </div>
            {leftTab === "outline" ? (
              <div className="outline-list">
                {outlineItems.length === 0 && <div className="muted small rail-empty">这份文档没有可提取的目录。可以用右侧“检索”定位内容。</div>}
                {outlineItems.map((item, i) => (
                  <button
                    key={i}
                    className={`outline-item level-${Math.min(item.level || 1, 4)}`}
                    onClick={() => jumpOutline(item)}
                    title={item.title}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            ) : (
              <div className="bookmark-list">
                {bookmarks.length === 0 && <div className="muted small rail-empty">还没有书签。读到重要位置时，点顶部的“书签”记下当前位置。</div>}
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="bookmark-item">
                    <button
                      className="bookmark-main"
                      onClick={() => {
                        const loc = anchorToLocator(bm.anchor);
                        if (loc) jumpToLocator(loc);
                      }}
                    >
                      <BookmarkIcon size={13} />
                      <span>{bm.label}</span>
                    </button>
                    <button
                      className="icon-btn tiny danger"
                      title="删除书签"
                      onClick={async () => {
                        try {
                          await del(`/api/bookmarks/${bm.id}`);
                          await refreshBookmarks();
                        } catch (err: any) {
                          showToast(err?.message || "删除失败");
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}

        <main className="reader-pane" ref={scrollRef}>
          {editable && isCopy && (
            <div className="copy-banner">
              <Copy size={14} />
              <span>这是可编辑副本：批注和笔记会自动保存；要改正文请点“编辑正文”，保存后会生成新版本，原文不会被改动。</span>
              <button className="btn ghost small" onClick={openSourceEditor}>
                <Pencil size={14} /> 编辑正文
              </button>
            </div>
          )}
          <div className={`reader-canvas format-${doc?.format}`}>{renderReader()}</div>
          {loading && content && <div className="reader-loading overlay"><Loader2 className="spin" size={18} /> 正在更新内容…</div>}
        </main>

        <aside className="companion">
          <nav className="companion-tabs" role="tablist">
            {([
              ["discuss", "讨论", MessageSquare, 0],
              ["annotations", "批注", Highlighter, annotations.length],
              ["notes", "笔记", FileText, notes.length],
              ["checkpoints", "快照", BrainCircuit, checkpoints.length],
              ["search", "检索", Search, 0],
            ] as Array<[RightTab, string, any, number]>).map(([key, label, Icon, count]) => (
              <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
                <Icon size={15} />
                <span>{label}</span>
                {count > 0 && <em>{count}</em>}
              </button>
            ))}
          </nav>
          <div className="companion-body">
            {tab === "discuss" && (
              <DiscussionPanel
                threads={threads}
                activeThreadId={activeThreadId}
                threadDetail={threadDetail}
                live={live}
                pendingQuestion={pendingQuestion}
                draft={draft}
                batchCount={batch.length}
                contextScope={contextScope}
                includeDocument={includeDocument}
                selectedKbIds={selectedKbIds}
                kbCollections={kbCollections}
                focusSignal={focusSignal}
                onSelectThread={handleSelectThread}
                onNewThread={handleNewThread}
                onSubmit={handleSubmit}
                onCancelDraft={() => setDraft(null)}
                onContextScopeChange={setContextScope}
                onStop={stopRun}
                onCitation={handleCitation}
                onArtifactAction={onArtifactAction}
                onSaveMessage={handleSaveMessage}
                onToggleKb={(id) => setSelectedKbIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                onIncludeDocument={setIncludeDocument}
              />
            )}
            {tab === "annotations" && (
              <AnnotationsPanel
                annotations={annotations}
                activeAnnotationId={activeAnnotationId}
                onJump={(ann) => {
                  const loc = anchorToLocator(ann.anchor);
                  setActiveAnnotationId(ann.id);
                  if (loc) jumpToLocator(loc);
                }}
                onUpdate={async (id, patchData) => {
                  try {
                    await patch(`/api/annotations/${id}`, patchData);
                    await refreshAnnotations();
                    showToast("批注已保存");
                  } catch (err: any) {
                    showToast(err?.message || "保存失败");
                  }
                }}
                onDelete={async (id) => {
                  try {
                    await del(`/api/annotations/${id}`);
                    if (activeAnnotationId === id) setActiveAnnotationId(null);
                    await refreshAnnotations();
                    showToast("批注已删除");
                  } catch (err: any) {
                    showToast(err?.message || "删除失败");
                  }
                }}
              />
            )}
            {tab === "notes" && (
              <NotesPanel
                notes={notes}
                documentId={docId}
                onCreate={async (data) => {
                  await post("/api/notes", data);
                  await refreshNotes();
                  showToast("笔记已创建");
                }}
                onUpdate={async (id, data) => {
                  await patch(`/api/notes/${id}`, data);
                  await refreshNotes();
                  showToast("笔记已保存");
                }}
                onDelete={async (id) => {
                  await del(`/api/notes/${id}`);
                  await refreshNotes();
                  showToast("笔记已删除");
                }}
              />
            )}
            {tab === "checkpoints" && (
              <CheckpointsPanel
                checkpoints={checkpoints}
                onJumpCitation={handleCitation}
                onRetry={(cp) => openCheckpointModal(cp.scope_anchor, cp.scope_quote)}
              />
            )}
            {tab === "search" && (
              <SearchPanel
                documentId={docId}
                kbCollections={kbCollections}
                selectedKbIds={selectedKbIds}
                onToggleKb={(id) => setSelectedKbIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
                onJumpLocator={handleSearchJump}
              />
            )}
          </div>
        </aside>
      </div>

      {selection && !modal && (
        <div
          className="selection-toolbar"
          style={{
            left: Math.max(12, Math.min(window.innerWidth - 310, (selection.rect.left + selection.rect.right) / 2 - 140)),
            top: selection.rect.top > 130 ? selection.rect.top - 52 : Math.min(window.innerHeight - 62, selection.rect.bottom + 10),
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button onClick={beginExplain} title="把选区放进上下文，先编辑提示词，确认后再生成解释"><Lightbulb size={15} /> 解释…</button>
          <button onClick={useSelectionForAsk} title="把选区放进上下文，在右侧输入问题后发送"><MessageCircleQuestion size={15} /> 提问</button>
          <button onClick={() => openNoteModal(selection.anchor, selection.quote)} title="在原文位置写一条笔记"><NotebookPen size={15} /> 笔记</button>
          <button onClick={() => openCheckpointModal(selection.anchor, selection.quote)} title="写下你的理解，与原文对照"><BrainCircuit size={15} /> 快照</button>
        </div>
      )}

      {batch.length > 0 && !modal && (
        <div className="batch-tray" style={{ left: window.innerWidth > 980 ? (leftOpen ? 254 : 24) : 16, right: 420, margin: "0 auto" }}>
          <div className="batch-info">
            <span className="batch-count">上下文 · {batch.length} 个选区</span>
            <div className="batch-chips">
              {batch.map((item) => (
                <span key={item.id} className="batch-chip" title={item.quote}>
                  {truncate(item.quote, 28)}
                  <button onClick={() => removeBatchItem(item.id)} title="移出上下文"><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>
          <div className="batch-actions">
            <button className="btn ghost small" onClick={() => { setDraft(null); setTab("discuss"); setFocusSignal((n) => n + 1); }} title="在右侧输入问题，发送前可以继续修改"><Send size={13} /> 提问</button>
            <button className="btn ghost small" onClick={beginBatchCompare} title="先把提示词放进输入框，确认后才会生成对比"><Table2 size={13} /> 对比…</button>
            <button className="btn ghost small" onClick={beginBatchNoteDraft} title="先把提示词放进输入框，确认后才会生成笔记草稿"><NotebookPen size={13} /> 生成笔记…</button>
            <button className="btn ghost small" onClick={clearBatch}>清空</button>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}

      {modal?.type === "note" && (
        <Modal
          title="在原文位置记笔记"
          onClose={closeModal}
          footer={
            <>
              <button className="btn ghost" onClick={closeModal} disabled={modalBusy}>取消</button>
              <button className="btn primary" onClick={submitNoteModal} disabled={modalBusy}>{modalBusy ? "保存中…" : "保存笔记"}</button>
            </>
          }
        >
          <blockquote className="modal-quote">{truncate(modal.quote, 220)}</blockquote>
          <textarea autoFocus className="modal-textarea" rows={6} placeholder="这里写你的理解、疑问或联想。它会和高亮一起留在原文位置。" value={modalText} onChange={(e) => setModalText(e.target.value)} />
          {modalError && <div className="form-error">{modalError}</div>}
        </Modal>
      )}

      {modal?.type === "checkpoint" && (
        <Modal
          title="理解快照：先写下你的理解"
          onClose={closeModal}
          width={580}
          footer={
            <>
              <button className="btn ghost" onClick={closeModal} disabled={modalBusy}>取消</button>
              <button className="btn primary" onClick={submitCheckpointModal} disabled={modalBusy}>{modalBusy ? "正在对照原文…" : "保存并对照原文"}</button>
            </>
          }
        >
          <blockquote className="modal-quote">{truncate(modal.quote, 260)}</blockquote>
          <p className="modal-hint">不要回看原文，用自己的话复述这一段在讲什么、为什么这样说。反馈只对照所选范围，不会给你打“理解能力分”，也不会改写你的原话。</p>
          <textarea autoFocus className="modal-textarea" rows={7} placeholder="我的理解是……" value={modalText} onChange={(e) => setModalText(e.target.value)} />
          {modalError && <div className="form-error">{modalError}</div>}
        </Modal>
      )}

      {modal?.type === "bookmark" && (
        <Modal
          title="添加书签"
          onClose={closeModal}
          footer={
            <>
              <button className="btn ghost" onClick={closeModal} disabled={modalBusy}>取消</button>
              <button className="btn primary" onClick={submitBookmarkModal} disabled={modalBusy}>{modalBusy ? "保存中…" : "添加书签"}</button>
            </>
          }
        >
          <p className="modal-hint">书签记录当前阅读位置。为它写一个以后看得懂的名字。</p>
          <input autoFocus className="input" placeholder="例如：第三章 外部验证的要点" value={modalTitle} onChange={(e) => setModalTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitBookmarkModal()} />
          {modalError && <div className="form-error">{modalError}</div>}
        </Modal>
      )}

      {modal?.type === "source" && (
        <Modal
          title="编辑副本源文"
          onClose={closeModal}
          width={860}
          footer={
            <>
              <button className="btn ghost" onClick={closeModal} disabled={modalBusy}>取消</button>
              <button className="btn primary" onClick={submitSourceModal} disabled={modalBusy}>{modalBusy ? "保存并解析中…" : "保存为新版本"}</button>
            </>
          }
        >
          <p className="modal-hint">这里修改的是副本，不会影响原始文档。保存后会生成新的版本并重新建立位置，原有批注会按原文指纹尝试重新定位。</p>
          <textarea
            className="source-editor"
            spellCheck={false}
            value={modalText}
            onChange={(e) => setModalText(e.target.value)}
          />
          {modalError && <div className="form-error">{modalError}</div>}
        </Modal>
      )}

      {modal?.type === "publish" && (
        <Modal
          title="发布到知识库"
          onClose={closeModal}
          footer={
            <>
              <button className="btn ghost" onClick={closeModal} disabled={modalBusy}>取消</button>
              <button className="btn primary" onClick={submitPublishModal} disabled={modalBusy}>{modalBusy ? "提交中…" : "提交文档"}</button>
            </>
          }
        >
          <p className="modal-hint">会把当前文档的当前版本上传到所选知识库；这是显式操作，不会自动同步。{kbMode === "mock" && " 当前知识库适配器处于 mock 模式，上传仅用于验证流程。"}</p>
          <select className="input" value={modalKbId} onChange={(e) => setModalKbId(e.target.value)}>
            {kbCollections.map((col) => (
              <option key={col.id} value={col.id}>{col.name}</option>
            ))}
          </select>
          {modalError && <div className="form-error">{modalError}</div>}
        </Modal>
      )}
    </div>
  );
}
