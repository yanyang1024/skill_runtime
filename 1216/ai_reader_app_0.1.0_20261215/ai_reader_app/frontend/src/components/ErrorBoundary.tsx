import React from "react";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { reportClientLog } from "../lib/clientLog";

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportClientLog("error", `界面崩溃：${error.message}`, error.stack || "", {
      kind: "react.error_boundary",
      componentStack: info.componentStack || "",
    });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash-screen">
        <div className="crash-card">
          <div className="crash-icon"><TriangleAlert size={22} /></div>
          <h2>界面遇到了一个错误</h2>
          <p>你的文档、批注和笔记仍保存在服务端。这个错误已经写入日志，可以刷新页面重试，或把 <code>data/logs/reader.log</code> 中的最近记录发给开发者。</p>
          <pre>{this.state.error.message}</pre>
          <div className="crash-actions">
            <button className="btn primary" onClick={() => window.location.reload()}>
              <RefreshCw size={15} /> 刷新页面
            </button>
            <button className="btn ghost" onClick={() => { window.location.hash = "#/"; window.location.reload(); }}>
              返回资料库
            </button>
          </div>
        </div>
      </div>
    );
  }
}
