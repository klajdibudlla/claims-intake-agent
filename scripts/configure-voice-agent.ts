/**
 * Enable the voice-desk client events on the ElevenLabs agent.
 *
 * Dry-run unless you pass --apply. Requires ELEVENLABS_API_KEY and
 * NEXT_PUBLIC_ELEVENLABS_AGENT_ID (or ELEVENLABS_AGENT_ID). The key is read
 * from the environment and is not printed.
 *
 * The patch is the GET body with four edits: client events, end_call,
 * dynamic-variable placeholders, and a short prompt paragraph. Webhook tool
 * schemas are printed and not changed; add the two dynamic properties in the
 * console or extend this script after reading the live tool config.
 */

const EVENTS = [
  "audio",
  "interruption",
  "user_transcript",
  "agent_response",
  "agent_response_correction",
  "agent_tool_request",
  "agent_tool_response",
  "agent_tool_response_full_payload",
];

const PROMPT_LINE =
  "session_id and voice_session_token are the signed-in web session. Pass both on every tool call with holder_token. After route_claim succeeds, speak a short closing summary with the claim id, the coverage reading, and the next step, then call end_call. If the caller says goodbye, call end_call. Never promise payment.";

const END_CALL = {
  type: "system",
  name: "end_call",
  description: "End the call after route_claim and a short closing summary, or when the caller says goodbye.",
  params: { system_tool_type: "end_call" },
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  const agentId = (process.env.ELEVENLABS_AGENT_ID || process.env.NEXT_PUBLIC_ELEVENLABS_AGENT_ID || "").trim();
  if (!key || !agentId) {
    console.log("No ELEVENLABS_API_KEY or agent id in the environment. Nothing was sent.");
    console.log("Add the client events, end_call tool, dynamic variables, and prompt line described in README.md.");
    return;
  }

  const response = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${agentId}`, {
    headers: { "xi-api-key": key },
  });
  if (!response.ok) {
    console.error(`GET agent failed: HTTP ${response.status}`);
    process.exit(1);
  }
  const agent = (await response.json()) as { conversation_config?: unknown };
  const config = asRecord(agent.conversation_config);
  if (!config) {
    console.error("Agent has no conversation_config.");
    process.exit(1);
  }

  const conversation = asRecord(config.conversation) ?? {};
  const existing = Array.isArray(conversation.client_events)
    ? conversation.client_events.filter((item): item is string => typeof item === "string")
    : [];
  conversation.client_events = [...new Set([...existing, ...EVENTS])];
  config.conversation = conversation;

  const agentConfig = asRecord(config.agent) ?? {};
  const prompt = asRecord(agentConfig.prompt) ?? {};
  const tools = asRecord(prompt.built_in_tools) ?? {};
  tools.end_call = END_CALL;
  prompt.built_in_tools = tools;
  const currentPrompt = typeof prompt.prompt === "string" ? prompt.prompt : "";
  if (!currentPrompt.includes("voice_session_token")) {
    prompt.prompt = currentPrompt.trim() ? `${currentPrompt.trim()}\n\n${PROMPT_LINE}` : PROMPT_LINE;
  }
  agentConfig.prompt = prompt;

  const variables = asRecord(agentConfig.dynamic_variables) ?? {};
  const placeholders = asRecord(variables.dynamic_variable_placeholders) ?? {};
  if (!("session_id" in placeholders)) placeholders.session_id = "desk-session";
  if (!("voice_session_token" in placeholders)) placeholders.voice_session_token = "desk-token";
  variables.dynamic_variable_placeholders = placeholders;
  agentConfig.dynamic_variables = variables;
  config.agent = agentConfig;

  const toolIds = Array.isArray(prompt.tool_ids) ? prompt.tool_ids.filter((item): item is string => typeof item === "string") : [];
  console.log(`Agent ${agentId}`);
  console.log(`Client events: ${(conversation.client_events as string[]).join(", ")}`);
  console.log("end_call system tool: enabled");
  console.log("Dynamic placeholders: session_id, voice_session_token");
  console.log(`Prompt paragraph: ${currentPrompt.includes("voice_session_token") ? "already present" : "will append"}`);
  console.log(`Webhook tool ids (${toolIds.length}): ${toolIds.join(", ") || "(none on the prompt)"}`);
  console.log("Add session_id and voice_session_token dynamic properties on each webhook body. This script does not PATCH tool schemas.");

  if (!apply) {
    console.log("Dry run. Re-run with --apply to PATCH the agent.");
    return;
  }

  const patched = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${agentId}`, {
    method: "PATCH",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ conversation_config: config }),
  });
  if (!patched.ok) {
    console.error(`PATCH agent failed: HTTP ${patched.status}`);
    process.exit(1);
  }
  console.log("Agent updated.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
