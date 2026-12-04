/** Public PRISM receipt. Never includes the API key or other secrets. */

export type TraceTool = {
  name: string;
  durationMs: number | null;
};

export type TraceSending = {
  status: "sending";
  sessionId: string;
  agentId: string;
  projectId: string;
  toolCount: number;
  replySource: string | null;
};

export type TraceReceipt = {
  status: "sent" | "failed" | "skipped";
  httpStatus: number | null;
  latencyMs: number;
  traceId: string | null;
  sessionId: string;
  agentId: string;
  projectId: string;
  timestamp: string;
  url: string | null;
  replySource: string | null;
  toolCount: number;
  tools: TraceTool[];
  promptTokens: number | null;
  completionTokens: number | null;
  tags: Record<string, string>;
};

export type TraceView = TraceSending | TraceReceipt;

export function isTraceReceipt(value: unknown): value is TraceReceipt {
  return sanitizeTraceReceipt(value) !== null;
}

const SECRET_TAG = /key|secret|token|password|authorization|cookie/i;

/** Copy only the public receipt fields. Drops secret-like tag names. */
export function sanitizeTraceReceipt(value: unknown): TraceReceipt | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const status = record.status;
  if (status !== "sent" && status !== "failed" && status !== "skipped") return null;
  const agentId = typeof record.agentId === "string" ? record.agentId.trim().slice(0, 80) : "";
  const projectId = typeof record.projectId === "string" ? record.projectId.trim().slice(0, 80) : "";
  const sessionId = typeof record.sessionId === "string" ? record.sessionId.trim().slice(0, 80) : "";
  if (!agentId || !projectId || !sessionId) return null;
  const httpStatus =
    typeof record.httpStatus === "number" && Number.isFinite(record.httpStatus) ? Math.round(record.httpStatus) : null;
  const latencyMs =
    typeof record.latencyMs === "number" && Number.isFinite(record.latencyMs) ? Math.max(0, Math.round(record.latencyMs)) : 0;
  const rawId = typeof record.traceId === "string" ? record.traceId.trim() : "";
  const traceId = rawId && rawId.length <= 200 && !/\s/.test(rawId) ? rawId : null;
  const rawUrl = typeof record.url === "string" ? record.url.trim() : "";
  const url = rawUrl.startsWith("https://") && rawUrl.length <= 500 ? rawUrl : null;
  const replySource = typeof record.replySource === "string" ? record.replySource.trim().slice(0, 40) || null : null;
  const tools = (Array.isArray(record.tools) ? record.tools : []).slice(0, 24).map((tool) => {
    if (!tool || typeof tool !== "object") return { name: "tool", durationMs: null };
    const item = tool as { name?: unknown; durationMs?: unknown };
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 80) : "tool";
    const durationMs =
      typeof item.durationMs === "number" && Number.isFinite(item.durationMs) ? Math.max(0, Math.round(item.durationMs)) : null;
    return { name, durationMs };
  });
  const toolCount =
    typeof record.toolCount === "number" && Number.isFinite(record.toolCount) ? Math.max(0, Math.round(record.toolCount)) : tools.length;
  const promptTokens =
    typeof record.promptTokens === "number" && Number.isFinite(record.promptTokens) ? Math.max(0, Math.round(record.promptTokens)) : null;
  const completionTokens =
    typeof record.completionTokens === "number" && Number.isFinite(record.completionTokens)
      ? Math.max(0, Math.round(record.completionTokens))
      : null;
  const timestamp = typeof record.timestamp === "string" && record.timestamp.trim() ? record.timestamp.slice(0, 40) : "";
  const tags: Record<string, string> = {};
  if (record.tags && typeof record.tags === "object" && !Array.isArray(record.tags)) {
    for (const [key, tag] of Object.entries(record.tags as Record<string, unknown>)) {
      if (!key || key.length > 40 || SECRET_TAG.test(key) || typeof tag !== "string") continue;
      const text = tag.trim();
      if (!text || text.length > 80) continue;
      tags[key] = text;
    }
  }
  return {
    status,
    httpStatus,
    latencyMs,
    traceId,
    sessionId,
    agentId,
    projectId,
    timestamp,
    url,
    replySource,
    toolCount,
    tools,
    promptTokens,
    completionTokens,
    tags,
  };
}

export function isTraceView(value: unknown): value is TraceView {
  if (!value || typeof value !== "object") return false;
  const status = (value as { status?: unknown }).status;
  return status === "sending" || status === "sent" || status === "failed" || status === "skipped";
}

export function shortTraceId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 4)}…${id.slice(-3)}`;
}

export function formatTraceLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  return `${seconds >= 10 ? Math.round(seconds) : seconds.toFixed(1)}s`;
}

export function replySourceLabel(source: string | null): string {
  if (source === "rules") return "rules fallback";
  if (source === "model") return "model";
  if (!source) return "";
  return source;
}

export function traceChipText(trace: TraceView): string {
  if (trace.status === "sending") return "◆ PRISM trace sending";
  if (trace.status === "skipped") return "◆ PRISM tracing off";
  if (trace.status === "failed") {
    return trace.httpStatus ? `◆ PRISM trace failed · HTTP ${trace.httpStatus}` : "◆ PRISM trace failed";
  }
  const parts = ["◆ PRISM trace sent", `agent ${trace.agentId}`];
  if (trace.traceId) parts.push(`trace ${shortTraceId(trace.traceId)}`);
  const count = trace.toolCount;
  parts.push(`${count} ${count === 1 ? "tool" : "tools"}`);
  parts.push(formatTraceLatency(trace.latencyMs));
  if (trace.httpStatus) parts.push(`${trace.httpStatus} OK`);
  return parts.join(" · ");
}

export function sentTraceCount(traces: Array<TraceView | undefined>): number {
  return traces.filter((trace) => trace?.status === "sent").length;
}
