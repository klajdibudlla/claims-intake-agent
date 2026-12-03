export function DeskSkeleton() {
  return (
    <div className="flex h-dvh" aria-busy="true">
      <p className="sr-only">Opening the desk</p>
      <div className="hidden w-[272px] shrink-0 flex-col gap-3 border-r border-white/10 bg-sidebar p-4 lg:flex">
        <div className="h-8 w-32 animate-pulse rounded-lg bg-white/5" />
        <div className="mt-2 h-11 animate-pulse rounded-xl bg-white/5" />
        <div className="mt-6 h-12 animate-pulse rounded-xl bg-white/5" />
        <div className="h-12 animate-pulse rounded-xl bg-white/5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-14 border-b border-white/10" />
        <div className="mx-auto mt-16 w-full max-w-[640px] space-y-3 px-6">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-white/5" />
          <div className="h-4 w-full animate-pulse rounded bg-white/5" />
          <div className="h-4 w-4/5 animate-pulse rounded bg-white/5" />
          <div className="mt-6 h-16 animate-pulse rounded-2xl bg-white/5" />
          <div className="h-16 animate-pulse rounded-2xl bg-white/5" />
        </div>
      </div>
    </div>
  );
}
