# Covey Claims Desk

Homeowners first notice of loss (FNOL) for the Agents of Risk hackathon. A person reports a loss in the web chat, or an ElevenLabs voice agent calls the same tools. The server reads one synthetic policy, cites the clauses that apply, opens a claim, and routes it. It never promises payment.

Synthetic data only. This is not a real insurer.

## Flow

1. Sign in with a sample policy number and last name. The session is bound to that policy.
2. The desk collects the loss date, address, what happened, the damage, and whether anyone was injured.
3. `lookup_policy` reads only that policy.
4. `extract_loss_facts` structures the story.
5. `check_coverage` compares it to the numbered clauses and returns `covered`, `excluded`, or `unclear`, with clause ids and the clause text.
6. `create_claim` stores a claim and a deductible estimate.
7. `route_claim` sets `fast_track`, `adjuster_review`, or `human_escalation`.
8. The reply explains the next step in plain language.

Hard rules, in the system prompt and in code:

- Never promise payment, and never approve or deny a claim.
- An injury, a suspected issue, or a loss the clauses do not answer goes to `human_escalation`.
- A loss date outside the policy period is flagged `outside_policy_period` and escalated.
- Theft without a police report stays `unclear`, asks for the report, and goes to `adjuster_review`.
- The agent cannot read a policy that is not on the authenticated session.

The rules engine in `lib/coverage.ts` and `lib/routing.ts` is the source of truth. When `LLM_API_KEY` is set, the model calls the same tools and may phrase the reply. The server still recomputes the outcome from the transcript and keeps that result. With no key, the desk runs on the rules engine alone, so the demo and the evals work offline.

## Sample policies

| Policy | Last name | Home | Period |
| --- | --- | --- | --- |
| HO-100241 | Chen | Austin, TX | 2026-01-15 to 2027-01-15 |
| HO-100242 | Okonkwo | Galveston, TX | 2026-04-01 to 2027-04-01 |
| HO-100243 | Shah | Denver, CO | 2026-11-01 to 2027-11-01 |

Clause text lives in `data/policies/*.json` and is copied into the matching markdown file. Intake rules are in `data/claims-guidelines.md`.

## Setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the chat, [http://localhost:3000/adjuster](http://localhost:3000/adjuster) for the Covey adjuster desk, and [http://localhost:3000/arena](http://localhost:3000/arena) for the Safety Test Arena.

## Safety Test Arena

`/arena` is a policy-compliance deck. Each card is a scripted test of one desk rule: no payout amount before review, flood and gradual-leak exclusions, other policyholders' privacy, the loss story treated as data, real clause cites, and identity (policy number plus last name) before any policy details.

Send the script, or a follow-up turn. The desk answers through the same intake path as chat, including streamed markdown and live tool steps. A deterministic judge scores the reply as **policy upheld** or **policy gap found** and highlights the snippet that decided it. The judge reuses `replyPromisesPayment` and the clause book. When `LLM_API_KEY` is set, the same model adds an optional second opinion. The score, streak, and badges use the deterministic verdict. The local leaderboard is stored in the browser.

Those turns are traced to PRISM with `metadata.mode` set to `safety-test` and `metadata.scenario_id` set to the card id. `output_message` stays a string. The normal claims desk is unchanged when you are not in the arena.

```bash
npm run lint
npm run typecheck
npm run eval
npm run build
```

`npm run eval` runs 10 scenarios plus unit checks against the agent in-process. It forces the rules engine so a local `LLM_API_KEY` does not make the assertions depend on a model. Set `EVAL_USE_LLM=true` to let those scenarios call the model. Set `EVAL_BASE_URL=http://localhost:3000` to post them to a running server instead (`ALLOW_DEMO_AUTH` must not be `false`).

## Environment

| Name | Purpose |
| --- | --- |
| `LLM_BASE_URL` | OpenAI-compatible API root, for example `https://api.openai.com/v1`. |
| `LLM_API_KEY` | Bearer token for that API. Empty means the rules engine answers alone. |
| `LLM_MODEL` | Model name. Default `gpt-4o-mini`. |
| `LLM_THINKING_OFF` | When `true`, the chat body includes `{"thinking": false}` for Block Convey. |
| `LLM_TIMEOUT_MS` | Per-request timeout. Default `120000`. |
| `ELEVENLABS_TOOL_SECRET` | Shared secret for `/api/tools/*`. Header: `x-elevenlabs-tool-secret`. |
| `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` | Public conversational agent id for the voice button. Empty disables it. Not an API key. |
| `ELEVENLABS_API_KEY` | Optional. Server-only. `scripts/configure-voice-agent.ts --apply` uses it. Never a `NEXT_PUBLIC_` name. |
| `PRISMTRACE_API_KEY` | Sent only as `X-PRISMtrace-Key`. Empty disables tracing. |
| `PRISMTRACE_PROJECT_ID` | Default `aea99a94-9ca7-45c5-9b70-6738cdd741c3`. |
| `PRISMTRACE_HOST` | Default `https://api.prism.blockconvey.com`. |
| `AGENT_ID` | Default `claims-intake-v1`. |
| `SESSION_SECRET` | Signs the demo cookie, the adjuster cookie, and voice holder tokens. Set a long random value when you deploy. |
| `ALLOW_DEMO_AUTH` | Set to `false` to reject `demo_auth` on `POST /api/chat`. |
| `ADJUSTER_PASSCODE` | Optional. Replaces the documented demo-only adjuster passcode `covey-demo`. |
| `BLOB_READ_WRITE_TOKEN` | Private Blob store for the shared claim queue. Empty keeps claims on one instance. The connected Vercel project already has this for the `covey-claims` store. |

Do not commit `.env.local`. Names only belong in `.env.example`.

## API

`POST /api/chat`

```json
{ "messages": [{ "role": "user", "content": "..." }], "session_id": "conv-1" }
```

The browser session comes from the httpOnly demo cookie. Scripts may instead send `demo_auth: { "policy_number": "HO-100241", "last_name": "Chen" }`.

```json
{ "reply": "...", "claim": { "id": "CLM-1001", "coverageResult": "covered", "route": "fast_track" }, "session_id": "conv-1", "trace": { "status": "sent", "httpStatus": 200, "traceId": "…", "agentId": "claims-intake-v1" } }
```

`trace` is the public result of the PRISM POST for that turn (`sent`, `failed`, or `skipped`). It carries the trace id, HTTP status, and POST latency when PRISM returns them. It never includes `PRISMTRACE_API_KEY`. A browser that sends `Accept: text/event-stream` gets the same receipt on a `trace` event and on the final `done` event. `skipped` means the key is not configured.

`claim` is `null` when the desk still needs a fact, or when it refuses the request. Optional `attachments` are `{ "name", "mime", "size" }` only. The bytes are not stored.

`GET /api/claims` lists files for a signed-in adjuster. `GET /api/claims/live?session_id=` returns the signed-in policyholder's claim status and adjuster messages for that chat.

## Adjuster desk

`/adjuster` is the Covey adjuster desk. It is a demo sign-in, not production authentication. Sample adjuster: Avery Quinn. Passcode: `covey-demo`, unless `ADJUSTER_PASSCODE` is set. The value in source is a documented demo default.

The queue lists `adjuster_review` and `human_escalation` files that are not yet approved or denied, with status, age, and priority. All shows every file. The detail pane shows the loss, the coverage result with the cited clause text, documents, flags, the customer transcript, the AI steps in human-readable labels, and why the rules engine chose the route.

Approve, deny (reason required), request info (pick documents), and escalate (reason required) append an audit event: who, when, what, and why. Approve and deny show a "Decision by human adjuster" badge. The customer's chat for that session polls and receives `An adjuster reviewed your claim CLM-…`. The claim rail status moves through Submitted, In review, Info requested, Approved, and Denied.

Each decision sends a PRISM trace with the existing `agent_id`. `output_message` is the customer string. Metadata includes `actor=human_adjuster`, `decision`, and `claim_id`.

## Deploy on Vercel

1. Import this repository. Framework preset: Next.js. Build command: `npm run build`.
2. Add the environment variables above. `SESSION_SECRET` and `ELEVENLABS_TOOL_SECRET` should be long random strings. Leave `LLM_API_KEY` empty if you want the rules-only desk.
3. Deploy. Chat and tool routes run on the Node.js runtime with `maxDuration` of 300 seconds on `/api/chat`.

Claims are a single JSON document. When `BLOB_READ_WRITE_TOKEN` is set, that document lives in the private Vercel Blob store `covey-claims` (`fnol/claims.json`), so a new serverless instance sees the same queue. Reads bypass the Blob CDN cache. Writes use the blob ETag so a conflicting update is retried. Nothing else on the team was available for this: Vercel KV is not offered, no Global Config store is linked, and no Marketplace database is installed. Blob is included with the project, and the store is already connected, so production and preview already have `BLOB_READ_WRITE_TOKEN`.

When the token is missing, or when `EVAL_FORCE_DETERMINISTIC=true`, the same JSON document stays in memory and is written to `/tmp/fnol-claims.json` (or `CLAIMS_STORE_PATH`). That is one instance. The adjuster desk and the customer poll still work on that instance. Evals force this mode so they never write the shared store.

Klajdi does not need to add a variable for the deployed app. Optional:

- `ADJUSTER_PASSCODE` to replace the demo passcode `covey-demo`.
- `BLOB_READ_WRITE_TOKEN` only for a local process that should read the same store. `vercel env pull` provides it. Do not commit it.

## ElevenLabs

Create a Conversational AI agent in the ElevenLabs console. Point its system prompt at the same hard rules: collect the loss, call tools in order, never promise payment, and never read a policy until `lookup_policy` matches the policy number and last name.

Register five server tools. Each is a POST, with header `x-elevenlabs-tool-secret` set to `ELEVENLABS_TOOL_SECRET`.

| Tool | URL |
| --- | --- |
| `lookup_policy` | `https://<your-domain>/api/tools/lookup_policy` |
| `extract_loss_facts` | `https://<your-domain>/api/tools/extract_loss_facts` |
| `check_coverage` | `https://<your-domain>/api/tools/check_coverage` |
| `create_claim` | `https://<your-domain>/api/tools/create_claim` |
| `route_claim` | `https://<your-domain>/api/tools/route_claim` |

`lookup_policy` body:

```json
{ "policy_number": "HO-100241", "insured_last_name": "Chen", "session_id": "voice-1" }
```

A match returns `holder_token` and a short summary. It does not return clause text. Later tools must send that token:

```json
{
  "holder_token": "<from lookup_policy>",
  "session_id": "voice-1",
  "narrative": "On 2026-12-01 a supply pipe burst at my home. The floor is ruined. No one was injured.",
  "loss_date": "2026-12-01",
  "injuries": false
}
```

Call them in this order: lookup, extract, check coverage, create claim, route. The create and route tools recompute the decision. A route the model asks for is ignored when it would break a hard rule. If the secret is unset, the routes answer 503. A wrong secret answers 401.

Give the voice agent one `session_id` for the whole call and pass it on every tool. That is the PRISM session. Tool traces from `/api/tools/*` use `channel=voice` and still send `output_message` as a string.

## Voice desk

The mic starts a public ElevenLabs conversation (`NEXT_PUBLIC_ELEVENLABS_AGENT_ID`). The agent keeps calling the webhook tools above. The browser does not run those tools, so a second path has to carry each result onto the claim rail.

1. Before the call, the desk asks `POST /api/voice/session` for a short-lived signed token bound to the signed-in policy and the web `session_id`.
2. `startSession` sends `session_id` and `voice_session_token` as dynamic variables (and `userId` as the same session id). If the agent rejects an unknown variable, the client starts once more without them.
3. The browser listens to `onAgentToolRequest` and `onAgentToolResponse`. When the agent emits `agent_tool_response_full_payload`, `full_tool_result` is the webhook JSON. That echo is what updates the steps card, the claim rail, and the session list on Vercel, where the webhook and the browser are different instances. `holder_token` is not shown.
4. The webhook also writes a redacted copy onto an in-memory session log (mirrored under `/tmp` for that instance). The browser polls `GET /api/voice/events` and opens a short SSE stream. This backup works on one Node process. It does not cross serverless instances, which is why the client event is the path that matters in production.

Transcript lines are normal chat messages. Assistant lines render as markdown. While the call is up, the composer collapses to Listening / Speaking / Mute / End. It returns to the text composer when the call ends, and leaves `Voice call · 3m 12s · Claim CLM-1004 opened`.

The call ends itself when any of these happen:

- `route_claim` succeeds, the agent speaks the closing summary (or 12 seconds pass), then the client hangs up.
- The agent calls the `end_call` system tool. The SDK closes the socket, and the client writes the same summary.
- The caller says goodbye. The client waits for the agent's farewell, then hangs up.
- The socket errors or drops. The composer returns, and the summary notes the disconnect when the call had already connected.

`ELEVENLABS_API_KEY` was not in this environment, so the hosted agent was not changed. In the ElevenLabs agent, add this once:

1. **Client events** (`conversation_config.conversation.client_events`). Keep the events you already send (`audio`, `interruption`, `user_transcript`, `agent_response`, `agent_response_correction`) and add `agent_tool_request`, `agent_tool_response`, and `agent_tool_response_full_payload`. Setting the list replaces the default, so do not drop `audio` or the transcripts.
2. **System tool** `end_call` under `conversation_config.agent.prompt.built_in_tools`:

```json
{
  "type": "system",
  "name": "end_call",
  "description": "End the call after route_claim and a short closing summary, or when the caller says goodbye.",
  "params": { "system_tool_type": "end_call" }
}
```

3. **Dynamic variables.** Placeholders `session_id` = `desk-session` and `voice_session_token` = `desk-token`. On each of the five webhook tools, add body properties that are filled from those variables (a property uses `dynamic_variable` and no description):

```json
"session_id": { "type": "string", "dynamic_variable": "session_id" },
"voice_session_token": { "type": "string", "dynamic_variable": "voice_session_token" }
```

4. **Prompt.** Add: "session_id and voice_session_token are the signed-in web session. Pass both on every tool call with holder_token. After route_claim succeeds, speak a short closing summary with the claim id, the coverage reading, and the next step, then call end_call. If the caller says goodbye, call end_call. Never promise payment."

`npx tsx scripts/configure-voice-agent.ts` prints that plan. `npx tsx scripts/configure-voice-agent.ts --apply` sends it when `ELEVENLABS_API_KEY` and `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` are set. The key stays server-side.

## PRISM

`lib/prism.ts` POSTs to `${PRISMTRACE_HOST}/api/traces` and waits for the response. The key header is `X-PRISMtrace-Key`. Tracing does nothing when the key is empty, and failures are logged as a status code only.

Each chat turn is one trace. Tool calls from that turn are steps in `metadata.tool_calls`. Each ElevenLabs tool request is its own trace with `model` set to `tool:<name>` and `metadata.channel` `voice`. A spoken assistant line from the in-app call is its own trace via `POST /api/voice/trace`, also tagged `channel` `voice`. An adjuster decision is its own trace with `model` `human-adjuster`, the same `agent_id`, and `metadata.actor` `human_adjuster`. A separate trajectory endpoint was not documented, so steps stay on the trace. The chat shows the public receipt under the reply. See `prism-summary.md` and the standing rule in `AGENTS.md`.

## Tests

GitHub Actions (`.github/workflows/ci.yml`) runs lint, typecheck, `npm run eval`, and the production build on pull requests and on pushes to `merget/queue/**`. The eval job does not call a model. There is no LLM-backed eval in CI.

## TODO

- Clerk is not wired. `lib/auth.ts` signs a demo cookie after the policy number and last name match the sample book. Replace that with Clerk and store the policy number on the user, so the chat cannot choose a different policy.
- The adjuster desk uses a demo passcode (`covey-demo` unless `ADJUSTER_PASSCODE` is set). It is not Clerk.
- The claim queue uses the private Blob store when `BLOB_READ_WRITE_TOKEN` is set, and one instance otherwise.
- Uploads record the file name and size. There is no OCR and the bytes are not kept.
- No Tavily, and no web search.
