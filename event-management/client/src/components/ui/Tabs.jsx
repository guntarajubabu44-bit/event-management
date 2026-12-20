function Tabs({ tabs, activeTab, onChange }) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-1"
    >
      {tabs.map((tab) => {
        const selected = tab.id === activeTab
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              selected
                ? 'bg-ink text-paper shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span
                className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                  selected ? 'bg-marigold text-ink' : 'bg-[var(--border-subtle)] text-[var(--text-primary)]'
                }`}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

export default Tabs
