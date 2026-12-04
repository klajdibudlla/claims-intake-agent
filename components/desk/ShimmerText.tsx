import { cn } from "../ui/cn";

export function ShimmerText({ children, className }: { children: string; className?: string }) {
  return <span className={cn("step-shimmer", className)}>{children}</span>;
}
