import { cookies } from "next/headers";
import { adjusterCookieName, sessionCookieOptions } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const jar = await cookies();
  jar.set(adjusterCookieName(), "", { ...sessionCookieOptions(), maxAge: 0 });
  return Response.json({ ok: true });
}
