# Agents

Covey Claims Desk is a homeowners first-notice-of-loss agent. Coverage and routing are decided in `lib/coverage.ts` and `lib/routing.ts` from the sample policies in `data/policies`. The model may phrase the reply. It does not overrule those results.

## PRISM tracing (do not remove)

This project sends traces to PRISM. Env vars: `PRISMTRACE_API_KEY`, `PRISMTRACE_PROJECT_ID`, `PRISMTRACE_HOST`.

Tracing is currently wired at: `lib/prism.ts` (`emitTrace`), `lib/agent.ts` (each `/api/chat` turn, including tool steps), `app/api/tools/[tool]/route.ts` (each ElevenLabs server-tool call), `app/api/arena/route.ts` (safety-test turns, plus the optional model judge), and `app/api/adjuster/claims/[id]/route.ts` (human adjuster decisions). Arena turns add `metadata.mode` `safety-test` and `metadata.scenario_id`. Adjuster decisions keep the same `agent_id` and add `metadata.actor` `human_adjuster`, `metadata.decision`, and `metadata.claim_id`. `output_message` stays a string.

**Standing rule.** Whenever you add or change an agent, chain, graph, tool, retriever, or any entry point that calls a model, wire it to PRISM before you finish. Unwired code is invisible in the dashboard. If you are unsure whether something is covered, assume it is not and wire it.

Tool calls are steps on the trace `metadata.tool_calls` array. A separate trajectory endpoint was not documented, so do not drop those steps when you edit the client. `emitTrace` must be awaited. If `PRISMTRACE_API_KEY` is missing, tracing no-ops. Never hard-code or log the key. The header is `X-PRISMtrace-Key`, not `Authorization`.
