import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { api } from "../lib/api";
import type { Doc } from "../types";
import { FORMAT_LABEL, formatBytes, formatDate } from "../lib/utils";

interface Props {
  onOpenDoc: (id: string) => void;
}

const FORMAT_ICONS: Record<string, any> = { pdf: FileText, md: FileText, html: FileCode2, xlsx: FileSpreadsheet };

function jobBadge(doc: Doc) {
  const job = doc.job;
  if (!job) return null;
  if (job.status === "queued" || job.status === "running") {
    return <span className="doc-status processing"><Loader2 size={12} className="spin" /> {job.status === "queued" ? "排队中" : "解析中"}</span>;
  }
  if (job.status === "failed") return <span className="doc-status failed"><AlertTriangle size={12} /> 解析失败</span>;
  return <span className="doc-status ready"><CheckCircle2 size={12} /> 可阅读</span>;
}

export function Library({ onOpenDoc }: Props) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [adapters, setAdapters] = useState<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ documents: Doc[] }>("/api/documents");
      setDocs(res.documents);
      setError(null);
      return res.documents;
    } catch (err: any) {
      setError(err?.message || "无法加载资料库");
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    api<{ adapters: any }>("/api/health")
      .then((res) => setAdapters(res.adapters))
      .catch(() => undefined);
  }, [refresh]);

  useEffect(() => {
    const pending = docs.some((d) => d.job && (d.job.status === "queued" || d.job.status === "running"));
    if (!pending) return;
    const timer = window.setInterval(() => void refresh(), 800);
    return () => window.clearInterval(timer);
  }, [docs, refresh]);

  const uploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length || uploading) return;
    setUploading(true);
    setError(null);
    const uploaded: Doc[] = [];
    const failures: string[] = [];
    for (const file of list) {
      try {
        const form = new FormData();
        form.append("file", file, file.name);
        const res = await api<{ document: Doc }>("/api/documents", { method: "POST", body: form });
        uploaded.push(res.document);
      } catch (err: any) {
        failures.push(`${file.name}：${err?.message || "上传失败"}`);
      }
    }
    await refresh();
    setUploading(false);
    if (failures.length) setError(failures.join("；"));
    if (uploaded.length === 1 && !failures.length) onOpenDoc(uploaded[0].id);
  };

  const mockAll = adapters && adapters.llm?.mode === "mock" && adapters.knowledge?.mode === "mock";

  return (
    <div className="library-page">
      <header className="library-head">
        <div className="brand">
          <div className="brand-mark"><BookOpen size={22} /></div>
          <div>
            <h1>AI Reader</h1>
            <p>把原文、解释与笔记放在同一个阅读现场</p>
          </div>
        </div>
        <div className="adapter-pills">
          {adapters && (
            <>
              <span className={`adapter-pill ${adapters.llm?.mode === "mock" ? "mock" : "real"}`}>
                <Sparkles size={12} /> 模型：{adapters.llm?.mode === "mock" ? "Mock 模拟" : adapters.llm?.model || "OpenAI 兼容"}
              </span>
              <span className={`adapter-pill ${adapters.knowledge?.mode === "mock" ? "mock" : "real"}`}>
                <Database size={12} /> 知识库：{adapters.knowledge?.mode === "mock" ? "Mock 模拟" : "WeKnora 适配"}
              </span>
            </>
          )}
        </div>
      </header>

      <main className="library-main">
        <section
          className={`dropzone ${dragOver ? "drag" : ""} ${uploading ? "busy" : ""}`}
          onDragEnter={(e) => {
            e.preventDefault();
            dragDepth.current += 1;
            setDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            dragDepth.current -= 1;
            if (dragDepth.current <= 0) {
              dragDepth.current = 0;
              setDragOver(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepth.current = 0;
            setDragOver(false);
            void uploadFiles(e.dataTransfer.files);
          }}
          onClick={() => !uploading && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
          }}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.md,.markdown,.html,.htm,.xlsx,.xlsm"
            hidden
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.files) void uploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="dropzone-icon">{uploading ? <Loader2 size={28} className="spin" /> : <UploadCloud size={28} />}</div>
          <h2>{uploading ? "正在导入…" : "把文档拖到这里，或点击选择"}</h2>
          <p>支持 PDF、Markdown、HTML、Excel（.xlsx）。原文只读保留；需要修改时再创建可编辑副本。</p>
          <div className="dropzone-formats">
            <span>PDF</span><span>Markdown</span><span>HTML</span><span>Excel .xlsx</span>
          </div>
        </section>

        {mockAll && (
          <div className="mock-banner">
            <Sparkles size={15} />
            <span>当前模型与知识库均为 Mock，所有阅读、批注和 AI 流程都可在离线状态下验证；在服务端配置后即可切换为内网真实端点。</span>
          </div>
        )}
        {error && <div className="form-error library-error">{error}</div>}

        <section className="library-list">
          <div className="section-head">
            <h3>资料库</h3>
            <span className="muted small">{docs.length} 份文档</span>
          </div>
          {loading && <div className="library-empty"><Loader2 className="spin" size={18} /> 正在读取资料库…</div>}
          {!loading && docs.length === 0 && (
            <div className="library-empty">
              <BookOpen size={26} />
              <h4>还没有文档</h4>
              <p>从上面拖入一份 PDF 或 Markdown，读完一小节后试着划选、提问，再写下你的理解快照。</p>
            </div>
          )}
          <div className="doc-grid">
            {docs.map((doc) => {
              const Icon = FORMAT_ICONS[doc.format] || FileText;
              const job = doc.job;
              const pending = job && (job.status === "queued" || job.status === "running");
              return (
                <article key={doc.id} className={`doc-card ${pending ? "pending" : ""}`} onClick={() => onOpenDoc(doc.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpenDoc(doc.id)}>
                  <div className="doc-card-top">
                    <div className={`doc-icon fmt-${doc.format}`}><Icon size={22} /></div>
                    {jobBadge(doc)}
                  </div>
                  <h4 title={doc.title}>{doc.title}</h4>
                  <div className="doc-card-meta">
                    <span className={`fmt-badge fmt-${doc.format}`}>{FORMAT_LABEL[doc.format] || doc.format}</span>
                    {doc.metadata?.copy_of && <span className="badge soft">副本</span>}
                    <span>{formatBytes(doc.size)}</span>
                    <span><Clock size={11} /> {formatDate(doc.updated_at)}</span>
                  </div>
                  {pending && (
                    <div className="doc-progress">
                      <div style={{ width: `${Math.max(8, Math.round((job?.progress || 0) * 100))}%` }} />
                    </div>
                  )}
                  {job?.status === "failed" && <p className="doc-error">{job.error || "解析失败"}</p>}
                </article>
              );
            })}
          </div>
        </section>
      </main>
      <footer className="library-foot">本地优先 · 原文不离开你的部署环境 · 自托管 PDF.js / 字体 / 图标</footer>
    </div>
  );
}
