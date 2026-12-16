type Level = "error" | "warn" | "info";

const recent = new Map<string, number>();

function clean(value: unknown, limit: number): string {
  return String(value ?? "").slice(0, limit);
}

export function reportClientLog(level: Level, message: string, stack = "", context: Record<string, unknown> = {}): void {
  const key = `${level}:${clean(message, 160)}`;
  const now = Date.now();
  const last = recent.get(key) || 0;
  if (now - last < 5000) return;
  recent.set(key, now);
  if (recent.size > 80) {
    const cutoff = now - 30000;
    for (const [k, t] of recent) if (t < cutoff) recent.delete(k);
  }
  if (level === "error") console.error("[ai-reader]", message, stack, context);
  else if (level === "warn") console.warn("[ai-reader]", message, context);
  const payload = {
    level,
    message: clean(message, 3500),
    stack: clean(stack, 9000),
    path: clean(window.location.hash || window.location.pathname, 900),
    context: {
      ...Object.fromEntries(Object.entries(context).map(([k, v]) => [k, clean(typeof v === "string" ? v : JSON.stringify(v), 800)])),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    },
  };
  try {
    // keepalive lets the report survive navigation; failures are deliberately ignored.
    void fetch("/api/client-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* logging must never break reading */
  }
}

export function installGlobalClientLogging(): void {
  window.addEventListener("error", (event) => {
    const err = event.error instanceof Error ? event.error : null;
    reportClientLog("error", err?.message || event.message || "window.error", err?.stack || "", {
      kind: "window.error",
      source: event.filename,
      line: event.lineno,
      column: event.colno,
    });
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "unhandledrejection";
    reportClientLog("error", `Unhandled rejection: ${message}`, reason instanceof Error ? reason.stack || "" : "", {
      kind: "unhandledrejection",
    });
  });
}
