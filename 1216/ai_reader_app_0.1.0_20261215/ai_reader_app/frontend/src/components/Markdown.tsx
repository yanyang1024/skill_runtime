import React, { useMemo } from "react";
import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

function withCitations(source: string): string {
  // Turn [E1] markers into ordinary markdown links so markdown-it renders them
  // as safe anchors, then DOMPurify cleans the result like any other content.
  return (source || "").replace(/\[(E\d+)\](?!\()/g, "[$1](#cite-$1)");
}

export function renderMarkdown(source: string): string {
  const html = md.render(withCitations(source || ""));
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

interface MarkdownProps {
  source: string;
  className?: string;
  onCitation?: (eid: string) => void;
}

export function MarkdownView({ source, className, onCitation }: MarkdownProps) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  return (
    <div
      className={`md ${className || ""}`}
      onClick={(event) => {
        const target = event.target as HTMLElement | null;
        const anchor = target?.closest("a") as HTMLAnchorElement | null;
        if (!anchor) return;
        const href = anchor.getAttribute("href") || "";
        if (href.startsWith("#cite-")) {
          event.preventDefault();
          onCitation?.(href.slice(6));
        } else if (/^https?:\/\//i.test(href)) {
          event.preventDefault();
          window.open(href, "_blank", "noopener,noreferrer");
        }
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
