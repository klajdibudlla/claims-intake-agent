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

/**
 * POST one trace to PRISM and wait for the response.
 * No-ops when PRISMTRACE_API_KEY is missing. Never logs the key.
 * Tool calls are attached as steps in metadata because a separate
 * trajectory endpoint was not specified for this project.
 */
export async function emitTrace(trace: PrismTrace): Promise<void> {
  const apiKey = process.env.PRISMTRACE_API_KEY;
  if (!apiKey) return;

  const body = buildTraceBody(trace);

  try {
    const response = await fetch(`${host()}/api/traces`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-PRISMtrace-Key": apiKey,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      console.error(`PRISM trace failed: HTTP ${response.status}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "network error";
    console.error(`PRISM trace failed: ${message}`);
  }
}
