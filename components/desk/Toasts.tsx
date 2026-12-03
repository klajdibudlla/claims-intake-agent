import { X } from "lucide-react";
import type { ToastItem } from "./model";

export function Toasts({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex justify-center px-4">
      <div className="flex w-full max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="animate-toast pointer-events-auto rounded-2xl border border-white/10 bg-elevated/95 px-3 py-2.5 shadow-[0_16px_50px_rgba(0,0,0,0.4)] backdrop-blur"
        >
          <div className="flex items-start gap-2">
            <span
              className={`mt-1.5 size-1.5 shrink-0 rounded-full ${toast.tone === "err" ? "bg-rose-300" : "bg-emerald-300"}`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{toast.title}</p>
              {toast.detail ? <p className="text-[12px] leading-5 text-muted">{toast.detail}</p> : null}
            </div>
            <button
              type="button"
              className="rounded-md p-1 text-muted hover:text-ink"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      ))}
      </div>
    </div>
  );
}
