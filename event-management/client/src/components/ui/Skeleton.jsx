function Skeleton({ count = 3 }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3" aria-label="Loading content">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-72 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-5"
        >
          <div className="h-32 rounded-xl bg-[var(--border-subtle)]/60" />
          <div className="mt-4 h-4 w-2/3 rounded bg-[var(--border-subtle)]/70" />
          <div className="mt-2 h-3 w-1/2 rounded bg-[var(--border-subtle)]/50" />
        </div>
      ))}
    </div>
  )
}

export default Skeleton
