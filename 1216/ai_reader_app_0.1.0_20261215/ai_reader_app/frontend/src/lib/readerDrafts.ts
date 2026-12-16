import type { PromptDraft } from "../types";
import { explainPromptFor } from "./utils";

let sequence = 0;

function draft(mode: PromptDraft["mode"], title: string, prompt: string, confirmLabel: string): PromptDraft {
  sequence += 1;
  return {
    id: `${Date.now()}-${sequence}`,
    mode,
    title,
    prompt,
    confirmLabel,
    needsBatch: true,
  };
}

export function buildExplainDraft(quote: string): PromptDraft {
  return draft("explain", "解释所选内容", explainPromptFor(quote), "确认解释");
}

export function buildCompareDraft(): PromptDraft {
  return draft(
    "compare",
    "对比所选内容",
    "请对比这些选区的内容：先说明它们各自在讲什么，再指出相同点、差异以及彼此的联系。每一条判断都标明依据。",
    "确认对比",
  );
}

export function buildNoteDraft(): PromptDraft {
  return draft(
    "note",
    "生成笔记草稿",
    "请根据这些选区生成一份便于复习和修改的笔记草稿，区分原文陈述与推论，并为关键内容标明依据。",
    "确认生成笔记",
  );
}
