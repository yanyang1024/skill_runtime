export type DocFormat = "pdf" | "md" | "html" | "xlsx";
export type RunMode = "ask" | "explain" | "compare" | "note";
export type ContextScope = "auto" | "selection" | "neighbors" | "section";

export interface PromptDraft {
  id: string;
  mode: Exclude<RunMode, "ask">;
  title: string;
  prompt: string;
  confirmLabel: string;
  needsBatch: boolean;
}

export interface Job {
  id: string;
  document_id?: string;
  status: "queued" | "running" | "succeeded" | "failed";
  stage: string;
  progress: number;
  error?: string | null;
}

export interface Doc {
  id: string;
  title: string;
  format: DocFormat;
  filename: string;
  size: number;
  current_revision_id: string | null;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
  job?: Job | null;
  has_content: boolean;
}

export interface PageInfo {
  page: number;
  width: number;
  height: number;
  rotation: number;
  needs_ocr?: boolean;
}

export interface InlineRun {
  start: number;
  end: number;
  styles?: string[];
  href?: string | null;
}

export interface Block {
  id: string;
  revision_id: string;
  ordinal: number;
  kind: string;
  level: number;
  text: string;
  inline_runs: InlineRun[];
  page: number | null;
  bbox: number[] | null;
  sheet: string | null;
  cell_range: string | null;
  meta: Record<string, any>;
}

export interface OutlineItem {
  level: number;
  title: string;
  page?: number;
  block_id?: string;
  sheet?: string;
}

export interface ContentResponse {
  document: Doc;
  revision_id: string | null;
  pages: PageInfo[];
  blocks: Block[];
  outline: OutlineItem[];
}

export interface Locator {
  kind: "text" | "pdf" | "sheet" | "kb";
  block_id?: string | null;
  page?: number;
  rects?: number[][];
  start?: number;
  end?: number;
  sheet?: string;
  range?: string;
  chunk_id?: string;
}

export interface Citation {
  id: string;
  run_id?: string | null;
  message_id?: string | null;
  artifact_id?: string | null;
  checkpoint_id?: string | null;
  marker?: string | null;
  evidence_id: string;
  source_kind: "doc" | "kb";
  title: string;
  quote: string;
  locator: Locator;
  status: string;
}

export interface AnchorRange {
  block_id: string;
  start: number;
  end: number;
}

export interface Anchor {
  kind: "text" | "pdf" | "sheet";
  revision_id?: string;
  ranges?: AnchorRange[];
  page?: number;
  rects?: number[][];
  sheet?: string;
  range?: string;
  cell?: string;
  quote?: string;
  block_ids?: string[];
}

export interface SelectionState {
  anchor: Anchor;
  quote: string;
  rect: { left: number; top: number; right: number; bottom: number };
}

export interface Annotation {
  id: string;
  document_id: string;
  revision_id: string;
  kind: string;
  color: string;
  anchor: Anchor;
  quote: string;
  body: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Bookmark {
  id: string;
  label: string;
  anchor: Anchor;
  created_at: string;
}

export interface NoteLink {
  id: string;
  note_id: string;
  target_type: string;
  target_id: string;
  locator: Record<string, any>;
}

export interface Note {
  id: string;
  title: string;
  body_md: string;
  created_at: string;
  updated_at: string;
  links: NoteLink[];
  linked_to_document?: boolean;
}

export interface Message {
  id: string;
  thread_id: string;
  role: "user" | "assistant";
  content: string;
  run_id: string | null;
  status: string;
  created_at: string;
  citations?: Citation[];
  run_error?: string | null;
  run_status?: string | null;
}

export interface Artifact {
  id: string;
  run_id: string;
  thread_id: string;
  document_id: string;
  kind: "comparison" | "note_draft" | string;
  data: Record<string, any>;
  status: "proposed" | "accepted" | "dismissed";
  created_at: string;
}

export interface RunInfo {
  id: string;
  status: string;
  mode: string;
  error?: string | null;
  context_manifest?: {
    evidence?: Array<{
      eid: string;
      source: string;
      title: string;
      snippet?: string;
      locator?: Locator;
    }>;
    counts?: { doc: number; kb: number; total: number; chars: number };
    warnings?: string[];
    kb_ids?: string[];
  };
}

export interface ThreadSummary {
  id: string;
  document_id: string;
  title: string;
  anchor: Anchor | null;
  scope: { anchors?: Anchor[]; include_document?: boolean; kb_ids?: string[]; mode?: string; context_scope?: ContextScope };
  updated_at: string;
  last_message?: string;
  message_count?: number;
}

export interface ThreadDetail {
  thread: ThreadSummary;
  messages: Message[];
  artifacts: Artifact[];
  runs: RunInfo[];
}

export interface ContextManifest {
  counts: { doc: number; kb: number; total: number; chars: number };
  warnings: string[];
  evidence: Array<{ eid: string; source: string; title: string; snippet: string; locator: Locator; block_id?: string | null }>;
  kb_ids: string[];
}

export interface StageState {
  name: string;
  state: string;
  label: string;
}

export interface LiveRun {
  runId: string;
  threadId: string;
  assistantMessageId: string;
  mode: string;
  status: "streaming" | "completed" | "failed" | "cancelled";
  content: string;
  stages: Record<string, StageState>;
  context: ContextManifest | null;
  citations: Citation[];
  artifacts: Artifact[];
  error: string | null;
}

export interface AssessmentItem {
  category: "covered" | "partial" | "conflict" | "not_in_source" | "equivalent" | "inference";
  user_claim: string;
  source_quote: string;
  evidence_id: string;
  note: string;
}

export interface Assessment {
  id: string;
  checkpoint_id: string;
  status: "pending" | "done" | "failed";
  result: {
    summary?: string;
    items?: AssessmentItem[];
    coverage_ratio?: number;
    suggested_reread?: string[];
    limitations?: string;
  };
  error?: string | null;
  citations?: Citation[];
  model?: string;
}

export interface Checkpoint {
  id: string;
  document_id: string;
  revision_id: string;
  scope_anchor: Anchor;
  scope_quote: string;
  user_text: string;
  created_at: string;
  assessment?: Assessment | null;
}

export interface KbCollection {
  id: string;
  name: string;
  description: string;
  provider: string;
}

export interface KbSearchResult {
  kb_id: string;
  kb_name: string;
  knowledge_id: string;
  title: string;
  content: string;
  score: number;
  locator: Locator;
}
