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

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type StreamedTurn = {
  message: {
    content: string;
    tool_calls?: ToolCall[];
  };
  usage?: ChatCompletion["usage"];
  streamed: boolean;
};

function timeoutMs(): number {
  const timeout = Number(process.env.LLM_TIMEOUT_MS || 120000);
  return Number.isFinite(timeout) && timeout > 0 ? timeout : 120000;
}

function endpoint(): string {
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  return `${base}/chat/completions`;
}

type Idle = {
  signal: AbortSignal;
  bump: () => void;
  clear: () => void;
  timedOut: () => boolean;
};

function idleSignal(parent: AbortSignal | undefined, ms: number): Idle {
  const controller = new AbortController();
  let timedOut = false;
  let timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);
  const bump = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ms);
  };
  if (parent) {
    if (parent.aborted) controller.abort();
    else {
      parent.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          controller.abort();
        },
        { once: true },
      );
    }
  }
  return {
    signal: controller.signal,
    bump,
    clear: () => clearTimeout(timer),
    timedOut: () => timedOut && !parent?.aborted,
  };
}

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

async function postChat(body: Record<string, unknown>, idle: Idle): Promise<Response> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) throw new Error("LLM_API_KEY is not set");
  idle.bump();
  try {
    return await fetch(endpoint(), {
      method: "POST",
      signal: idle.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (idle.timedOut()) throw new Error("The model request timed out.");
    if (error instanceof Error && error.name === "AbortError") throw abortError();
    throw new Error(redact(error instanceof Error ? error.message : "LLM request failed"));
  }
}

function takeSseEvents(buffer: string): { events: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const events: string[] = [];
  let rest = normalized;
  while (true) {
    const split = rest.indexOf("\n\n");
    if (split === -1) break;
    const raw = rest.slice(0, split);
    rest = rest.slice(split + 2);
    const data = raw
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data) events.push(data);
  }
  return { events, rest };
}

type StreamChunk = {
  choices?: Array<{
    delta?: {
      content?: unknown;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: ChatCompletion["usage"];
  error?: { message?: string };
};

/**
 * Stream one chat completion. If the host rejects streaming or returns JSON,
 * the result is the full message and `streamed` is false.
 */
export async function chatCompleteStream(
  input: Record<string, unknown>,
  options: {
    signal?: AbortSignal;
    onContentDelta?: (text: string) => void;
    onToolName?: (index: number, name: string) => void;
  } = {},
): Promise<StreamedTurn> {
  const idle = idleSignal(options.signal, timeoutMs());
  try {
    let response = await postChat(
      buildChatBody({ ...input, stream: true, stream_options: { include_usage: true } }),
      idle,
    );
    if (!response.ok && (response.status === 400 || response.status === 404 || response.status === 415 || response.status === 422)) {
      await response.text().catch(() => "");
      response = await postChat(buildChatBody(input), idle);
    }
    const type = response.headers.get("content-type") || "";
    if (!response.ok) {
      const json = (await response.json().catch(() => ({}))) as ChatCompletion;
      const message = json.error?.message || `LLM HTTP ${response.status}`;
      throw new Error(redact(message));
    }
    if (!type.includes("text/event-stream")) {
      const json = (await response.json().catch(() => ({}))) as ChatCompletion;
      if (json.error?.message) throw new Error(redact(json.error.message));
      const message = json.choices?.[0]?.message;
      return {
        message: {
          content: assistantText(message?.content),
          tool_calls: message?.tool_calls?.map((call) => ({
            id: call.id,
            type: "function" as const,
            function: call.function,
          })),
        },
        usage: json.usage,
        streamed: false,
      };
    }
    return await readEventStream(response, idle, options);
  } finally {
    idle.clear();
  }
}

async function readEventStream(
  response: Response,
  idle: Idle,
  options: {
    signal?: AbortSignal;
    onContentDelta?: (text: string) => void;
    onToolName?: (index: number, name: string) => void;
  },
): Promise<StreamedTurn> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The model stream was empty.");
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let streamed = false;
  let usage: ChatCompletion["usage"];
  const tools = new Map<number, { id: string; name: string; arguments: string; announced: boolean }>();

  const apply = (payload: string) => {
    if (payload === "[DONE]") return "done" as const;
    const chunk = JSON.parse(payload) as StreamChunk;
    if (chunk.error?.message) throw new Error(redact(chunk.error.message));
    if (chunk.usage) usage = chunk.usage;
    const delta = chunk.choices?.[0]?.delta;
    const text = deltaText(delta?.content);
    if (text) {
      content += text;
      streamed = true;
      options.onContentDelta?.(text);
    }
    for (const call of delta?.tool_calls ?? []) {
      const index = call.index ?? 0;
      const current = tools.get(index) ?? { id: "", name: "", arguments: "", announced: false };
      if (call.id) current.id = call.id;
      if (call.function?.name) current.name += call.function.name;
      if (call.function?.arguments) current.arguments += call.function.arguments;
      if (current.name && !current.announced) {
        current.announced = true;
        options.onToolName?.(index, current.name);
      }
      tools.set(index, current);
    }
    return "continue" as const;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      idle.bump();
      buffer += decoder.decode(value, { stream: true });
      const parsed = takeSseEvents(buffer);
      buffer = parsed.rest;
      for (const payload of parsed.events) {
        if (apply(payload) === "done") {
          return finishStream(content, tools, usage, streamed);
        }
      }
    }
    buffer += decoder.decode();
    const trailing = takeSseEvents(`${buffer}\n\n`);
    for (const payload of trailing.events) {
      if (apply(payload) === "done") break;
    }
    return finishStream(content, tools, usage, streamed);
  } catch (error) {
    if (idle.timedOut()) throw new Error("The model request timed out.");
    if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw abortError();
    throw error instanceof Error ? error : new Error("The model stream failed.");
  }
}

function deltaText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return assistantText(content);
  return "";
}

function finishStream(
  content: string,
  tools: Map<number, { id: string; name: string; arguments: string }>,
  usage: ChatCompletion["usage"] | undefined,
  streamed: boolean,
): StreamedTurn {
  const toolCalls = [...tools.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter((entry) => entry[1].name)
    .map((entry, index) => ({
      id: entry[1].id || `call_${index}`,
      type: "function" as const,
      function: { name: entry[1].name, arguments: entry[1].arguments || "{}" },
    }));
  return {
    message: {
      content,
      tool_calls: toolCalls.length ? toolCalls : undefined,
    },
    usage,
    streamed,
  };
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
