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

/**
 * POST one trace to PRISM and wait for the response.
 * No-ops when PRISMTRACE_API_KEY is missing. Never logs the key.
 * Tool calls are attached as steps in metadata because a separate
 * trajectory endpoint was not specified for this project.
 */
export async function emitTrace(trace: PrismTrace): Promise<void> {
  const apiKey = process.env.PRISMTRACE_API_KEY;
  if (!apiKey) return;

  const body: Record<string, unknown> = {
    project_id: projectId(),
    model: trace.model,
    input_messages: trace.inputMessages,
    output_message: trace.outputMessage,
    latency_ms: trace.latencyMs,
    session_id: trace.sessionId,
    agent_id: agentId(trace.agentId),
    metadata: {
      tool_calls: trace.toolCalls ?? [],
      note: "Each tool call is a step in metadata.tool_calls. A separate PRISM trajectory endpoint was not documented for this app, so steps ride on the trace payload.",
      ...(trace.extra ?? {}),
    },
  };
  if (trace.promptTokens !== undefined) body.prompt_tokens = trace.promptTokens;
  if (trace.completionTokens !== undefined) body.completion_tokens = trace.completionTokens;
  if (trace.totalTokens !== undefined) body.total_tokens = trace.totalTokens;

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
