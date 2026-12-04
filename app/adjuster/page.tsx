import { AdjusterDesk } from "../../components/adjuster/Desk";
import { currentAdjuster } from "../../lib/adjuster-session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Covey adjuster desk",
  description: "Human adjuster queue for Covey claims. The intake agent does not approve or deny.",
};

export default async function AdjusterPage() {
  const adjuster = await currentAdjuster();
  const demoPasscode = process.env.ADJUSTER_PASSCODE?.trim() ? null : "covey-demo";
  return <AdjusterDesk initialAdjuster={adjuster} demoPasscode={demoPasscode} />;
}
