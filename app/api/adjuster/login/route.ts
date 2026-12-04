import { cookies } from "next/headers";
import { DEMO_ADJUSTER, adjusterCookieName, adjusterPasscode, issueAdjusterToken, secretsMatch, sessionCookieOptions } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let passcode = "";
  try {
    const body = (await request.json()) as { passcode?: unknown };
    if (typeof body.passcode === "string") passcode = body.passcode;
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  if (!passcode || passcode.length > 200 || !secretsMatch(passcode, adjusterPasscode())) {
    return Response.json({ error: "That passcode does not match." }, { status: 401 });
  }
  const jar = await cookies();
  jar.set(adjusterCookieName(), issueAdjusterToken(), sessionCookieOptions());
  return Response.json({ id: DEMO_ADJUSTER.id, name: DEMO_ADJUSTER.name });
}
