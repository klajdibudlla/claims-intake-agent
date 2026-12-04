import { listClaims } from "../../../lib/claims-store";
import { currentAdjuster } from "../../../lib/adjuster-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const adjuster = await currentAdjuster();
  if (!adjuster) return Response.json({ error: "Sign in on the adjuster desk." }, { status: 401 });
  return Response.json({ claims: await listClaims() });
}
