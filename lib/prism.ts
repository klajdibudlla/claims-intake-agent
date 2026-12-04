import type { TraceReceipt, TraceSending, TraceTool } from "./trace-status";

export type PrismTrace = {
  model: string;
  inputMessages: unknown[];
  outputMessage: unknown;
  latencyMs: number;
  sessionId: string;
  agentId?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  toolCalls?: unknown[];
  extra?: Record<string, unknown>;
};

function projectId(): string {
  return process.env.PRISMTRACE_PROJECT_ID || "aea99a94-9ca7-45c5-9b70-6738cdd741c3";
}

function host(): string {
  return (process.env.PRISMTRACE_HOST || "https://api.prism.blockconvey.com").replace(/\/$/, "");
}

function agentId(explicit?: string): string {
  return explicit || process.env.AGENT_ID || "claims-intake-v1";
}

/** PRISM scores output_message as text. A {role, content} wrapper is unwrapped; other objects become JSON. */
export function traceText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "role" in value && "content" in value) {
    return traceText((value as { content: unknown }).content);
  }
  if (value === undefined || value === null) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function traceMessages(messages: unknown[]): Array<{ role: string; content: string }> {
  if (!Array.isArray(messages)) return [];
  return messages.map((message) => {
    if (!message || typeof message !== "object") {
      return { role: "user", content: traceText(message) };
    }
    const record = message as { role?: unknown; content?: unknown };
    const role = typeof record.role === "string" && record.role.trim() ? record.role : "user";
    return { role, content: traceText(record.content) };
  });
}

function wholeCount(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.round(value));
}

/**
 * Body for POST /api/traces.
 * output_message is a string. Token counts use token_count_input and token_count_output.
 * Tool steps stay on metadata.tool_calls.
 */
export function buildTraceBody(trace: PrismTrace): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    tool_calls: trace.toolCalls ?? [],
    note: "Each tool call is a step in metadata.tool_calls. A separate PRISM trajectory endpoint was not documented for this app, so steps ride on the trace payload.",
    ...(trace.extra ?? {}),
  };
  const totalTokens = wholeCount(trace.totalTokens);
  if (totalTokens !== undefined) metadata.total_tokens = totalTokens;

  const body: Record<string, unknown> = {
    project_id: projectId(),
    model: trace.model,
    input_messages: traceMessages(trace.inputMessages),
    output_message: traceText(trace.outputMessage),
    latency_ms: wholeCount(trace.latencyMs) ?? 0,
    session_id: trace.sessionId,
    agent_id: agentId(trace.agentId),
    metadata,
  };
  const inputTokens = wholeCount(trace.promptTokens);
  const outputTokens = wholeCount(trace.completionTokens);
  if (inputTokens !== undefined) body.token_count_input = inputTokens;
  if (outputTokens !== undefined) body.token_count_output = outputTokens;
  return body;
}

const TAG_SKIP = new Set(["note", "reply_source", "tool_calls", "total_tokens"]);

function publicTools(toolCalls: unknown[] | undefined): TraceTool[] {
  if (!Array.isArray(toolCalls)) return [];
  return toolCalls.slice(0, 24).map((call) => {
    if (!call || typeof call !== "object") return { name: "tool", durationMs: null };
    const record = call as { tool?: unknown; name?: unknown; durationMs?: unknown };
    const rawName = typeof record.tool === "string" ? record.tool : typeof record.name === "string" ? record.name : "tool";
    const name = rawName.trim().slice(0, 80) || "tool";
    const duration = record.durationMs;
    const durationMs = typeof duration === "number" && Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : null;
    return { name, durationMs };
  });
}

function publicTags(extra: Record<string, unknown> | undefined, apiKey: string): Record<string, string> {
  if (!extra) return {};
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(extra)) {
    if (TAG_SKIP.has(key) || /key|secret|token|password|authorization|cookie/i.test(key)) continue;
    if (typeof value === "string") {
      const text = value.trim();
      if (!text || text.length > 80 || text.includes(apiKey)) continue;
      tags[key] = text;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      tags[key] = String(value);
    } else if (typeof value === "boolean") {
      tags[key] = value ? "true" : "false";
    }
  }
  return tags;
}

function replySourceOf(extra: Record<string, unknown> | undefined): string | null {
  const value = extra?.reply_source;
  if (typeof value !== "string") return null;
  const text = value.trim().slice(0, 40);
  return text || null;
}

function wholeToken(value: number | undefined): number | null {
  const count = wholeCount(value);
  return count === undefined ? null : count;
}

function receiptBase(trace: PrismTrace, apiKey: string): Omit<TraceReceipt, "status" | "httpStatus" | "latencyMs" | "traceId" | "url" | "timestamp"> {
  const tools = publicTools(trace.toolCalls);
  return {
    sessionId: trace.sessionId,
    agentId: agentId(trace.agentId),
    projectId: projectId(),
    replySource: replySourceOf(trace.extra),
    toolCount: tools.length,
    tools,
    promptTokens: wholeToken(trace.promptTokens),
    completionTokens: wholeToken(trace.completionTokens),
    tags: publicTags(trace.extra, apiKey),
  };
}

function sendingPreview(trace: PrismTrace): TraceSending {
  return {
    status: "sending",
    sessionId: trace.sessionId,
    agentId: agentId(trace.agentId),
    projectId: projectId(),
    toolCount: publicTools(trace.toolCalls).length,
    replySource: replySourceOf(trace.extra),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readTraceId(value: unknown, apiKey: string, depth = 0): string | null {
  const record = asRecord(value);
  if (!record || depth > 3) return null;
  for (const key of ["id", "trace_id", "traceId"]) {
    const found = record[key];
    if (typeof found !== "string") continue;
    const text = found.trim();
    if (!text || text.length > 200 || text.includes(apiKey) || /\s/.test(text)) continue;
    return text;
  }
  for (const key of ["data", "trace", "result"]) {
    const nested = readTraceId(record[key], apiKey, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function readTraceUrl(value: unknown, apiKey: string, depth = 0): string | null {
  const record = asRecord(value);
  if (!record || depth > 3) return null;
  for (const key of ["url", "trace_url", "traceUrl", "dashboard_url", "html_url"]) {
    const found = record[key];
    if (typeof found !== "string") continue;
    const text = found.trim();
    if (!text.startsWith("https://") || text.length > 500 || text.includes(apiKey)) continue;
    return text;
  }
  for (const key of ["data", "trace", "result"]) {
    const nested = readTraceUrl(record[key], apiKey, depth + 1);
    if (nested) return nested;
  }
  return null;
}

async function readPrismPayload(response: Response, apiKey: string): Promise<{ id: string | null; url: string | null }> {
  let text = "";
  try {
    text = await response.text();
  } catch {
    return { id: null, url: null };
  }
  if (text.length > 65536) text = text.slice(0, 65536);
  try {
    const parsed: unknown = JSON.parse(text);
    return { id: readTraceId(parsed, apiKey), url: readTraceUrl(parsed, apiKey) };
  } catch {
    return { id: null, url: null };
  }
}

/**
 * POST one trace to PRISM and wait for the response.
 * No-ops when PRISMTRACE_API_KEY is missing. Never logs the key.
 * The receipt is safe to send to the browser: status, ids, and timing only.
 * Tool calls are attached as steps in metadata because a separate
 * trajectory endpoint was not specified for this project.
 */
export async function emitTrace(
  trace: PrismTrace,
  hooks?: { onSending?: (preview: TraceSending) => void },
): Promise<TraceReceipt> {
  const apiKey = process.env.PRISMTRACE_API_KEY;
  const base = receiptBase(trace, apiKey ?? "");
  const timestamp = () => new Date().toISOString();
  if (!apiKey) {
    return { ...base, status: "skipped", httpStatus: null, latencyMs: 0, traceId: null, url: null, timestamp: timestamp() };
  }

  try {
    hooks?.onSending?.(sendingPreview(trace));
  } catch {
    // The caller has gone. The POST still happens.
  }

  const body = buildTraceBody(trace);
  const started = Date.now();
  try {
    const response = await fetch(`${host()}/api/traces`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-PRISMtrace-Key": apiKey,
      },
      body: JSON.stringify(body),
    });
    const payload = await readPrismPayload(response, apiKey);
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      console.error(`PRISM trace failed: HTTP ${response.status}`);
      return {
        ...base,
        status: "failed",
        httpStatus: response.status,
        latencyMs,
        traceId: payload.id,
        url: payload.url,
        timestamp: timestamp(),
      };
    }
    return {
      ...base,
      status: "sent",
      httpStatus: response.status,
      latencyMs,
      traceId: payload.id,
      url: payload.url,
      timestamp: timestamp(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "network error";
    console.error(`PRISM trace failed: ${message}`);
    return {
      ...base,
      status: "failed",
      httpStatus: null,
      latencyMs: Date.now() - started,
      traceId: null,
      url: null,
      timestamp: timestamp(),
    };
  }
}
