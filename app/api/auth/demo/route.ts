import { cookies } from "next/headers";
import { issueSessionToken, readSessionToken, sessionCookieName, sessionCookieOptions } from "../../../../lib/auth";
import { authenticateHolder, getPolicy, publicPolicySummary } from "../../../../lib/policies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const jar = await cookies();
  const session = readSessionToken(jar.get(sessionCookieName())?.value);
  const policy = session ? getPolicy(session.policyNumber) : undefined;
  if (!policy) return Response.json({ error: "Sign in with your policy number and last name." }, { status: 401 });
  return Response.json(publicPolicySummary(policy));
}

export async function POST(request: Request) {
  let body: { policyNumber?: string; policy_number?: string; lastName?: string; last_name?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const auth = authenticateHolder(body.policyNumber || body.policy_number || "", body.lastName || body.last_name || "");
  if (!auth.ok) {
    return Response.json({ error: "That policy number and last name do not match." }, { status: 401 });
  }
  const jar = await cookies();
  jar.set(sessionCookieName(), issueSessionToken(auth.policy.policyNumber), sessionCookieOptions());
  return Response.json(publicPolicySummary(auth.policy));
}
