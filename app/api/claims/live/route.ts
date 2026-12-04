import { cookies } from "next/headers";
import { claimsForSession } from "../../../../lib/claims-store";
import { toPublicClaim } from "../../../../lib/claim-public";
import { readSessionToken, sessionCookieName } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const jar = await cookies();
  const session = readSessionToken(jar.get(sessionCookieName())?.value);
  if (!session) return Response.json({ error: "Sign in with your policy number and last name." }, { status: 401 });
  const sessionId = new URL(request.url).searchParams.get("session_id")?.trim() ?? "";
  if (!sessionId || sessionId.length > 80) return Response.json({ claims: [], updates: [] });
  const claims = await claimsForSession(sessionId, session.policyNumber);
  const updates = claims.flatMap((claim) =>
    claim.updates.map((update) => ({
      id: update.id,
      claimId: claim.id,
      at: update.at,
      text: update.text,
      ...(update.trace ? { trace: update.trace } : {}),
    })),
  );
  return Response.json({
    claims: claims.map(toPublicClaim),
    updates,
  });
}
