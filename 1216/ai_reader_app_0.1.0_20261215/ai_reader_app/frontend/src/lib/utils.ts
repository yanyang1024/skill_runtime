import type { Anchor, AssessmentItem } from "../types";

export function formatDate(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function truncate(text: string, n: number): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  return clean.length > n ? clean.slice(0, n) + "…" : clean;
}

export function anchorLabel(anchor: Anchor | null | undefined): string {
  if (!anchor) return "未指定范围";
  if (anchor.quote) return truncate(anchor.quote, 46);
  if (anchor.kind === "pdf") return `第 ${anchor.page || "?"} 页选区`;
  if (anchor.kind === "sheet") return `${anchor.sheet || "工作表"} ${anchor.range || anchor.cell || ""}`;
  const ids = anchor.ranges?.map((r) => r.block_id) || anchor.block_ids || [];
  return ids.length > 1 ? `${ids.length} 个段落` : "原文选区";
}

export const FORMAT_LABEL: Record<string, string> = { pdf: "PDF", md: "Markdown", html: "HTML", xlsx: "Excel" };

export const categoryMeta: Record<AssessmentItem["category"], { label: string; tone: string }> = {
  covered: { label: "已覆盖", tone: "ok" },
  partial: { label: "部分覆盖", tone: "warn" },
  conflict: { label: "与原文冲突", tone: "bad" },
  not_in_source: { label: "原文有、复述未提", tone: "info" },
  equivalent: { label: "等价表述", tone: "ok" },
  inference: { label: "推论 / 已有知识", tone: "neutral" },
};

export function activeAnchorForLocation(anchor: Anchor): Anchor {
  return anchor;
}

export function isEditableFormat(format: string): boolean {
  return format === "md" || format === "html";
}


export function explainPromptFor(quote: string): string {
  const clean = (quote || "").replace(/\s+/g, " ").trim();
  const looksLikeTerm = clean.length > 0 && clean.length <= 48 && !/[。！？.!?；;：:]/.test(clean);
  if (looksLikeTerm) {
    return `请解释「${clean}」在这段原文中的含义，说明它在当前句子或列表里具体指什么，并指出理解它需要的上下文。先用一两句话说明，再给出依据；不要脱离上下文泛泛介绍。`;
  }
  return "请解释这段内容：先用直白的话说明原文在讲什么，再指出关键概念、限定条件以及它与上下文的关系。";
}
