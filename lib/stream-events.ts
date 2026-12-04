import type { TraceReceipt, TraceView } from "./trace-status";
import type { Claim } from "./types";
import type { PublicStep } from "./tool-status";

export type LiveToolStatus = PublicStep["status"] | "running";

export type StreamEvent =
  | { type: "status"; phase: "thinking" }
  | {
      type: "tool";
      id: string;
      name: string;
      label: string;
      status: LiveToolStatus;
      detail: string;
      emphasis?: PublicStep["emphasis"];
    }
  | { type: "reply_start" }
  | { type: "delta"; text: string }
  | { type: "reset" }
  | { type: "replace"; text: string; note?: string }
  | { type: "trace"; trace: TraceView }
  | { type: "done"; reply: string; claim: Claim | null; steps: PublicStep[]; trace?: TraceReceipt }
  | { type: "error"; message: string };
