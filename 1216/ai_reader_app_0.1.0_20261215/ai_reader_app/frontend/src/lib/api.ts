import { reportClientLog } from "./clientLog";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch (err) {
    reportClientLog("warn", `请求失败：${path}`, err instanceof Error ? err.stack || "" : "", { kind: "fetch_failed", method: init.method || "GET" });
    throw new ApiError(0, "无法连接到服务，请确认后端正在运行");
  }
  const text = await response.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    let detail = data && typeof data === "object" ? data.detail : data;
    if (typeof detail !== "string") detail = detail ? JSON.stringify(detail) : `请求失败 (${response.status})`;
    throw new ApiError(response.status, detail);
  }
  return data as T;
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
}

export function put<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: "PUT", body: JSON.stringify(body ?? {}) });
}

export function patch<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, { method: "PATCH", body: JSON.stringify(body ?? {}) });
}

export function del<T>(path: string): Promise<T> {
  return api<T>(path, { method: "DELETE" });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForJob(jobId: string, onTick?: (job: any) => void, timeoutMs = 120000): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await api<{ job: any }>(`/api/jobs/${jobId}`);
    if (onTick) onTick(res.job);
    if (res.job.status === "succeeded" || res.job.status === "failed") return res.job;
    await sleep(350);
  }
  throw new ApiError(0, "任务处理超时");
}
