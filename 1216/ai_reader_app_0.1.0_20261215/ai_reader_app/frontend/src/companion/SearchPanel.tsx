import React, { useState } from "react";
import { CornerDownRight, Database, Search } from "lucide-react";
import { api } from "../lib/api";
import type { KbCollection, KbSearchResult, Locator } from "../types";
import { truncate } from "../lib/utils";

interface DocHit {
  id: string;
  document_title: string;
  kind: string;
  page: number | null;
  bbox: number[] | null;
  sheet: string | null;
  cell_range: string | null;
  snippet: string;
  text: string;
}

interface Props {
  documentId: string;
  kbCollections: KbCollection[];
  selectedKbIds: string[];
  onToggleKb: (id: string) => void;
  onJumpLocator: (locator: Locator) => void;
}

export function SearchPanel({ documentId, kbCollections, selectedKbIds, onToggleKb, onJumpLocator }: Props) {
  const [query, setQuery] = useState("");
  const [docHits, setDocHits] = useState<DocHit[] | null>(null);
  const [kbHits, setKbHits] = useState<KbSearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q, document_id: documentId, limit: "8" });
      const docRes = await api<{ results: DocHit[] }>(`/api/search?${params.toString()}`);
      setDocHits(docRes.results);
      if (selectedKbIds.length) {
        const kbParams = new URLSearchParams({ q, kb_ids: selectedKbIds.join(","), limit: "4" });
        const kbRes = await api<{ results: KbSearchResult[] }>(`/api/kb/search?${kbParams.toString()}`);
        setKbHits(kbRes.results);
      } else {
        setKbHits([]);
      }
    } catch (err: any) {
      setError(err?.message || "检索失败");
    } finally {
      setLoading(false);
    }
  };

  const jump = (hit: DocHit) => {
    if (hit.page && hit.bbox) {
      onJumpLocator({ kind: "pdf", page: hit.page, rects: [hit.bbox], block_id: hit.id });
    } else if (hit.sheet) {
      onJumpLocator({ kind: "sheet", sheet: hit.sheet, range: hit.cell_range || undefined, block_id: hit.id });
    } else {
      onJumpLocator({ kind: "text", block_id: hit.id });
    }
  };

  return (
    <div className="search-panel">
      <div className="search-form">
        <div className="search-input-wrap">
          <Search size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") run();
            }}
            placeholder="在本文档中查找…"
          />
        </div>
        <button className="btn primary" disabled={loading || !query.trim()} onClick={run}>{loading ? "检索中…" : "检索"}</button>
      </div>

      {kbCollections.length > 0 && (
        <div className="search-kb-row">
          <span className="kb-label"><Database size={12} /> 同时查知识库</span>
          {kbCollections.map((col) => (
            <label key={col.id} className={`kb-chip ${selectedKbIds.includes(col.id) ? "on" : ""}`}>
              <input type="checkbox" checked={selectedKbIds.includes(col.id)} onChange={() => onToggleKb(col.id)} />
              {col.name}
            </label>
          ))}
        </div>
      )}
      {error && <div className="form-error">{error}</div>}

      {docHits === null && !loading && (
        <div className="empty-state">
          <div className="empty-icon"><Search size={20} /></div>
          <h4>回到原文找依据</h4>
          <p>这里是全文检索，不是让模型凭印象回答。中文按词组建立索引，结果会直接定位到原文位置。</p>
        </div>
      )}

      {docHits !== null && (
        <div className="search-results">
          <div className="result-section-title">本文档 · {docHits.length} 条结果</div>
          {docHits.length === 0 && <div className="muted small">没有找到匹配内容。可以换一个更短或更具体的关键词。</div>}
          {docHits.map((hit) => (
            <button key={hit.id} className="result-card" onClick={() => jump(hit)}>
              <div className="result-meta">
                <span className="result-kind">{hit.kind === "heading" ? "标题" : hit.kind === "cell" ? "单元格" : "正文"}</span>
                {hit.page && <span>第 {hit.page} 页</span>}
                {hit.sheet && <span>{hit.sheet} {hit.cell_range}</span>}
                <CornerDownRight size={13} />
              </div>
              <p>{hit.snippet}</p>
            </button>
          ))}

          {kbHits !== null && selectedKbIds.length > 0 && (
            <>
              <div className="result-section-title kb"><Database size={13} /> 知识库 · {kbHits.length} 条结果</div>
              {kbHits.length === 0 && <div className="muted small">知识库没有返回片段。</div>}
              {kbHits.map((hit, i) => (
                <div key={`${hit.knowledge_id}-${i}`} className="result-card kb-result">
                  <div className="result-meta">
                    <span className="result-kind kb">知识库</span>
                    <span>{hit.kb_name}</span>
                    <span className="score">score {Number(hit.score || 0).toFixed(2)}</span>
                  </div>
                  <strong>{hit.title}</strong>
                  <p>{truncate(hit.content, 220)}</p>
                  <div className="muted tiny">外部证据：没有关联到本地原文版本时，只展示片段，不伪装成可高亮原文。</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
