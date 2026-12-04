import { attachUpdateReceipt, commitDecision, getClaim } from "../../../../../lib/claims-store";
import { currentAdjuster } from "../../../../../lib/adjuster-session";
import { emitTrace } from "../../../../../lib/prism";
import type { AuditAction } from "../../../../../lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS: readonly AuditAction[] = ["approve", "deny", "request_info", "escalate"];

function isAction(value: unknown): value is AuditAction {
  return typeof value === "string" && ACTIONS.includes(value as AuditAction);
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const adjuster = await currentAdjuster();
  if (!adjuster) return Response.json({ error: "Sign in on the adjuster desk." }, { status: 401 });
  const { id } = await context.params;
  const claim = await getClaim(id);
  if (!claim) return Response.json({ error: "That claim is not on the desk." }, { status: 404 });
  return Response.json({ claim });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const adjuster = await currentAdjuster();
  if (!adjuster) return Response.json({ error: "Sign in on the adjuster desk." }, { status: 401 });
  const { id } = await context.params;
  let body: { action?: unknown; reason?: unknown; documents?: unknown };
  try {
    body = (await request.json()) as { action?: unknown; reason?: unknown; documents?: unknown };
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  if (!isAction(body.action)) return Response.json({ error: "Choose approve, deny, request info, or escalate." }, { status: 400 });
  const documents = Array.isArray(body.documents) ? body.documents.filter((item): item is string => typeof item === "string").slice(0, 8) : [];
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : "";
  const started = Date.now();
  const result = await commitDecision(id, { id: adjuster.id, name: adjuster.name }, {
    action: body.action,
    reason,
    documents,
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: 400 });

  const update = result.claim.updates[result.claim.updates.length - 1];
  const trace = await emitTrace({
    model: "human-adjuster",
    inputMessages: [{ role: "user", content: `Decision ${body.action} for ${result.claim.id}` }],
    outputMessage: update?.text ?? `${adjuster.name} recorded ${body.action} on ${result.claim.id}.`,
    latencyMs: Date.now() - started,
    sessionId: result.claim.sessionId || result.claim.id,
    extra: {
      actor: "human_adjuster",
      decision: body.action,
      claim_id: result.claim.id,
      reply_source: "human_adjuster",
    },
  });
  if (update) {
    update.trace = trace;
    try {
      await attachUpdateReceipt(result.claim.id, update.id, trace);
    } catch (error) {
      console.error(`PRISM receipt was not stored: ${error instanceof Error ? error.message : "error"}`);
    }
  }

  return Response.json({ claim: result.claim });
}
