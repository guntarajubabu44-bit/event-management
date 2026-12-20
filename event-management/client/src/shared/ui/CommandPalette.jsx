import { useEffect, useMemo, useState } from 'react'
import { Badge } from './Display'
import { Input } from './FormFields'
import { Modal } from './Overlays'
import { cx } from './utils'

export function CommandPalette({
  open: controlledOpen,
  onOpenChange,
  commands = [],
  remoteCommands = [],
  loading = false,
  onQueryChange,
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const open = controlledOpen ?? internalOpen
  const setOpen = (next) => {
    if (onOpenChange) onOpenChange(next)
    else setInternalOpen(next)
    if (!next) {
      setQuery('')
      setActiveIndex(0)
      onQueryChange?.('')
    }
  }

  useEffect(() => {
    const handleGlobalKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(!open)
      }
    }
    window.addEventListener('keydown', handleGlobalKey)
    return () => window.removeEventListener('keydown', handleGlobalKey)
  })

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        (cmd.group || '').toLowerCase().includes(q) ||
        (cmd.keywords || '').toLowerCase().includes(q),
    )
  }, [commands, query])

  const combinedList = useMemo(() => {
    if (!remoteCommands.length) return filtered
    const seen = new Set(remoteCommands.map((c) => c.id))
    return [...remoteCommands, ...filtered.filter((c) => !seen.has(c.id))]
  }, [filtered, remoteCommands])

  const boundedIndex = combinedList.length ? Math.min(activeIndex, combinedList.length - 1) : 0

  function runCommand(cmd) {
    if (!cmd) return
    setOpen(false)
    cmd.onSelect?.()
  }

  function handleKeyDown(event) {
    if (!combinedList.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((boundedIndex + 1) % combinedList.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((boundedIndex - 1 + combinedList.length) % combinedList.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      runCommand(combinedList[boundedIndex])
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Quick Navigation"
      description="Jump to pages or run workspace actions (Ctrl+K)"
      size="md"
    >
      <div className="space-y-3" onKeyDown={handleKeyDown}>
        <Input
          aria-label="Search commands"
          placeholder="Type a page, role tool, or action..."
          value={query}
          onChange={(e) => {
            const val = e.target.value
            setQuery(val)
            setActiveIndex(0)
            onQueryChange?.(val)
          }}
        />
        {loading && (
          <p className="px-2 text-xs font-medium text-[var(--text-muted)]">
            Searching users, events, and orders...
          </p>
        )}
        <div
          role="listbox"
          aria-label="Available commands"
          className="max-h-72 space-y-1 overflow-y-auto"
        >
          {combinedList.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              No matching commands found.
            </p>
          ) : (
            combinedList.map((cmd, idx) => {
              const active = idx === boundedIndex
              return (
                <button
                  key={cmd.id || cmd.label}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runCommand(cmd)}
                  className={cx(
                    'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] px-3.5 py-2.5 text-left text-sm transition duration-150',
                    active
                      ? 'bg-[var(--color-accent)]/12 text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--surface-quiet)]',
                  )}
                >
                  <div>
                    <span className="font-semibold">{cmd.label}</span>
                    {cmd.subtitle && (
                      <span className="block text-xs text-[var(--text-muted)]">{cmd.subtitle}</span>
                    )}
                  </div>
                  {cmd.group && <Badge variant="neutral">{cmd.group}</Badge>}
                </button>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
