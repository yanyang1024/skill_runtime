import { describe, expect, it } from "vitest";
import { anchorLabel, explainPromptFor, formatBytes, truncate, isEditableFormat } from "./utils";
import { buildCompareDraft, buildExplainDraft, buildNoteDraft } from "./readerDrafts";

describe("reader utilities", () => {
  it("formats byte sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
  });

  it("truncates whitespace and keeps a stable suffix", () => {
    expect(truncate("  相关性\n不等于  因果  ", 6)).toBe("相关性 不等…");
    expect(truncate("短文本", 10)).toBe("短文本");
  });

  it("labels anchors for the context tray", () => {
    expect(anchorLabel({ kind: "pdf", page: 3, quote: "一段原文" })).toBe("一段原文");
    expect(anchorLabel({ kind: "pdf", page: 3 })).toBe("第 3 页选区");
    expect(anchorLabel({ kind: "sheet", sheet: "Scores", range: "A1:B2" })).toBe("Scores A1:B2");
    expect(anchorLabel({ kind: "text", ranges: [{ block_id: "a", start: 0, end: 1 }, { block_id: "b", start: 0, end: 1 }] })).toBe("2 个段落");
  });

  it("builds an editable prompt that is aware of short terms", () => {
    const term = explainPromptFor("wire format");
    expect(term).toContain("「wire format」");
    expect(term).toContain("当前句子或列表");
    const sentence = explainPromptFor("相关性并不等于因果关系。在医学筛查中，预测准确不代表干预有效。");
    expect(sentence).toContain("请解释这段内容");
    expect(sentence).not.toContain("「");
  });

  it("only allows editing reflow formats", () => {
    expect(isEditableFormat("md")).toBe(true);
    expect(isEditableFormat("html")).toBe(true);
    expect(isEditableFormat("pdf")).toBe(false);
    expect(isEditableFormat("xlsx")).toBe(false);
  });
});


describe("pre-send confirmation drafts", () => {
  it("creates explicit, editable drafts for explain/compare/note", () => {
    const explain = buildExplainDraft("wire format");
    expect(explain.mode).toBe("explain");
    expect(explain.confirmLabel).toBe("确认解释");
    expect(explain.needsBatch).toBe(true);
    expect(explain.prompt).toContain("「wire format」");
    expect(explain.id).not.toBe(buildExplainDraft("wire format").id);

    const compare = buildCompareDraft();
    expect(compare.mode).toBe("compare");
    expect(compare.confirmLabel).toBe("确认对比");
    expect(compare.prompt).toContain("对比");

    const note = buildNoteDraft();
    expect(note.mode).toBe("note");
    expect(note.confirmLabel).toBe("确认生成笔记");
    expect(note.prompt).toContain("笔记草稿");
  });
});
