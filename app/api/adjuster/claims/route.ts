import { claimStoreMode, listClaims } from "../../../../lib/claims-store";
import { inAdjusterQueue } from "../../../../lib/claim-meta";
import { currentAdjuster } from "../../../../lib/adjuster-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const adjuster = await currentAdjuster();
  if (!adjuster) return Response.json({ error: "Sign in on the adjuster desk." }, { status: 401 });
  const scope = new URL(request.url).searchParams.get("scope") === "all" ? "all" : "queue";
  const claims = await listClaims();
  const visible = scope === "all" ? claims : claims.filter((claim) => inAdjusterQueue(claim));
  return Response.json({ mode: claimStoreMode(), scope, adjuster, claims: visible });
}
