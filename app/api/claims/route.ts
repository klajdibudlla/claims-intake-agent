import { listClaims } from "../../../lib/claims-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ claims: listClaims() });
}
