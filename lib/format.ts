import type { Peril, Route } from "./types";

export function money(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "no estimate";
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export function perilLabel(peril: Peril): string {
  switch (peril) {
    case "sudden_pipe_burst":
      return "Sudden pipe burst";
    case "gradual_leak":
      return "Gradual leak";
    case "flood":
      return "Flood";
    case "wind_hail":
      return "Wind or hail";
    case "theft":
      return "Theft";
    case "fire":
      return "Fire";
    default:
      return "Other";
  }
}

export function routeLabel(route: Route): string {
  switch (route) {
    case "fast_track":
      return "Fast track";
    case "adjuster_review":
      return "Adjuster review";
    case "human_escalation":
      return "Human escalation";
  }
}
