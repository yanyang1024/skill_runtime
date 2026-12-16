import React, { useEffect, useState } from "react";
import { Library } from "./pages/Library";
import { Reader } from "./pages/Reader";

function parseRoute(): string | null {
  const match = /^#\/doc\/([^/?#]+)/.exec(window.location.hash || "");
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [docId, setDocId] = useState<string | null>(() => parseRoute());

  useEffect(() => {
    const onHash = () => setDocId(parseRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const openDoc = (id: string) => {
    window.location.hash = `#/doc/${encodeURIComponent(id)}`;
  };
  const back = () => {
    window.location.hash = "#/";
  };

  if (docId) {
    return <Reader key={docId} docId={docId} onBack={back} onOpenDoc={openDoc} />;
  }
  return <Library onOpenDoc={openDoc} />;
}
