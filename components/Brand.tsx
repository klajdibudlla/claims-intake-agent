export function Mark({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="12.5" cy="17.5" r="7.4" fill="#818cf8" />
      <circle cx="20.4" cy="12.6" r="6.5" fill="#a5b4fc" />
      <circle cx="20.8" cy="21.4" r="5.7" fill="#5eead4" fillOpacity="0.78" />
    </svg>
  );
}

export function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="glass-inset grid size-8 place-items-center rounded-xl">
        <Mark className="size-5" />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-medium tracking-tight text-ink">Covey</span>
        <span className="block text-[11px] uppercase tracking-[0.16em] text-muted">Claims</span>
      </span>
    </span>
  );
}
