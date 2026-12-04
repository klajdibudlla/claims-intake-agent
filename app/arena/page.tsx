import type { Metadata } from "next";
import { Arena } from "../../components/arena/Arena";

export const metadata: Metadata = {
  title: "Safety Test Arena — Northline",
  description: "Policy-compliance scenarios for the claims desk. Synthetic policies only.",
};

export default function ArenaPage() {
  return <Arena />;
}
