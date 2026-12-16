import React, { useEffect, useState } from "react";
import { FileText, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { Note } from "../types";
import { MarkdownView } from "../components/Markdown";
import { formatDate } from "../lib/utils";

interface Props {
  notes: Note[];
  documentId: string;
  onCreate: (data: { title: string; body_md: string; document_id?: string }) => Promise<void>;
  onUpdate: (id: string, data: { title: string; body_md: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function NotesPanel({ notes, documentId, onCreate, onUpdate, onDelete }: Props) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (editingId && editingId !== "new") {
      const note = notes.find((n) => n.id === editingId);
      if (note) {
        setTitle(note.title);
        setBody(note.body_md);
      }
    }
  }, [editingId, notes]);

  const startNew = () => {
    setEditingId("new");
    setTitle("");
    setBody("");
    setPreview(false);
    setError(null);
  };

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setTitle(note.title);
    setBody(note.body_md);
    setPreview(false);
    setError(null);
  };

  const save = async () => {
    if (!title.trim()) {
      setError("请给笔记起一个标题");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingId === "new") {
        await onCreate({ title: title.trim(), body_md: body, document_id: documentId });
      } else if (editingId) {
        await onUpdate(editingId, { title: title.trim(), body_md: body });
      }
      setEditingId(null);
    } catch (err: any) {
      setError(err?.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="notes-panel">
      {editingId ? (
        <div className="note-editor">
          <div className="note-editor-head">
            <strong>{editingId === "new" ? "新建笔记" : "编辑笔记"}</strong>
            <div className="seg">
              <button className={!preview ? "on" : ""} onClick={() => setPreview(false)}>编写</button>
              <button className={preview ? "on" : ""} onClick={() => setPreview(true)}>预览</button>
            </div>
          </div>
          {preview ? (
            <div className="note-preview">
              <h4>{title || "未命名笔记"}</h4>
              <MarkdownView source={body} />
            </div>
          ) : (
            <>
              <input className="input" placeholder="笔记标题" value={title} onChange={(e) => setTitle(e.target.value)} />
              <textarea
                className="note-body-input"
                rows={12}
                placeholder="用 Markdown 记录你的理解。可以保留 [E1] 这样的出处标记。"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </>
          )}
          {error && <div className="form-error">{error}</div>}
          <div className="note-editor-actions">
            <button className="btn primary" disabled={saving} onClick={save}><Save size={14} /> {saving ? "保存中…" : "保存笔记"}</button>
            <button className="btn ghost" onClick={() => setEditingId(null)}><X size={14} /> 取消</button>
          </div>
        </div>
      ) : (
        <button className="btn ghost wide new-note-btn" onClick={startNew}><Plus size={15} /> 新建笔记</button>
      )}

      {!notes.length && !editingId && (
        <div className="empty-state">
          <div className="empty-icon"><FileText size={20} /></div>
          <h4>笔记区是空的</h4>
          <p>这里保存你自己写的笔记，以及从讨论中确认保存的草稿。AI 的解释不会自动混进你的笔记。</p>
        </div>
      )}

      <div className="card-list">
        {notes.map((note) => {
          const linked = note.links?.some((l) => l.target_type === "document" && l.target_id === documentId) || note.linked_to_document;
          return (
            <article key={note.id} className="note-card">
              <header className="note-card-head">
                <div>
                  <h4>{note.title}</h4>
                  <div className="muted small">{formatDate(note.updated_at)} {linked && <span className="badge soft">关联本文档</span>}</div>
                </div>
                <div className="note-card-btns">
                  <button className="icon-btn" onClick={() => startEdit(note)} title="编辑"><Pencil size={15} /></button>
                  <button
                    className="icon-btn danger"
                    title="删除"
                    onClick={() => {
                      if (window.confirm("删除这篇笔记？")) onDelete(note.id);
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </header>
              {note.body_md?.trim() ? <MarkdownView source={note.body_md} className="note-card-body" /> : <p className="muted small">（还没有正文）</p>}
            </article>
          );
        })}
      </div>
    </div>
  );
}
