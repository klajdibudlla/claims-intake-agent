export function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-ink">
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
          <path d="M12 3.2 20.2 20.2H3.8L12 3.2Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12 9.2v6.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-medium tracking-tight text-ink">Northline</span>
        <span className="block text-[11px] uppercase tracking-[0.16em] text-muted">Claims</span>
      </span>
    </span>
  );
}
