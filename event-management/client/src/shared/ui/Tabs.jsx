import { useRef } from 'react'
import { cx } from './utils'

export function Tabs({ tabs = [], activeKey, onChange, ariaLabel = 'Sections', className }) {
  const tabRefs = useRef([])

  function handleKeyDown(event, idx) {
    if (!tabs.length) return
    let nextIdx = null
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length
    else if (event.key === 'Home') nextIdx = 0
    else if (event.key === 'End') nextIdx = tabs.length - 1

    if (nextIdx !== null) {
      event.preventDefault()
      const target = tabs[nextIdx]
      onChange?.(target.key)
      tabRefs.current[nextIdx]?.focus()
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cx(
        'inline-flex flex-wrap gap-1.5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-quiet)] p-1',
        className,
      )}
    >
      {tabs.map((tab, idx) => {
        const active = tab.key === activeKey
        return (
          <button
            key={tab.key}
            ref={(el) => {
              tabRefs.current[idx] = el
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange?.(tab.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cx(
              'inline-flex cursor-pointer items-center gap-2 rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-blue)]',
              active
                ? 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-[var(--shadow-soft)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]',
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={cx(
                  'tabular-nums rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                  active
                    ? 'bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                    : 'bg-[var(--surface-card)] text-[var(--text-muted)]',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
