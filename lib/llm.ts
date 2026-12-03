export type ChatCompletion = {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        type?: string;
        function: { name: string; arguments: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: { message?: string };
};

export function buildChatBody(input: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...input };
  if (process.env.LLM_THINKING_OFF === "true") body.thinking = false;
  return body;
}

function redact(message: string): string {
  const key = process.env.LLM_API_KEY;
  if (key && key.length > 0) return message.split(key).join("[redacted]");
  return message;
}

export function llmConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY) && process.env.EVAL_FORCE_DETERMINISTIC !== "true";
}

export function llmModel(): string {
  return process.env.LLM_MODEL || "gpt-4o-mini";
}

/** Read assistant text from a string or from OpenAI-style content parts. */
export function assistantText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      const record = part as { text?: unknown; content?: unknown };
      if (typeof record.text === "string") return record.text;
      if (typeof record.content === "string") return record.content;
      return "";
    })
    .filter((part) => part.trim().length > 0)
    .join("\n")
    .trim();
}

export async function chatComplete(input: Record<string, unknown>): Promise<ChatCompletion> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error("LLM_API_KEY is not set");
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const timeout = Number(process.env.LLM_TIMEOUT_MS || 120000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number.isFinite(timeout) ? timeout : 120000);
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildChatBody(input)),
    });
    const json = (await response.json().catch(() => ({}))) as ChatCompletion;
    if (!response.ok) {
      const message = json.error?.message || `LLM HTTP ${response.status}`;
      throw new Error(redact(message));
    }
    return json;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("The model request timed out.");
    }
    throw new Error(redact(error instanceof Error ? error.message : "LLM request failed"));
  } finally {
    clearTimeout(timer);
  }
}
