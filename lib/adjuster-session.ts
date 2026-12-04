import { cookies } from "next/headers";
import { adjusterCookieName, readAdjusterToken } from "./auth";

export async function currentAdjuster(): Promise<{ id: string; name: string } | null> {
  const jar = await cookies();
  return readAdjusterToken(jar.get(adjusterCookieName())?.value);
}
