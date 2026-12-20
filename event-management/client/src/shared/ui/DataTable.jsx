import { useMemo, useState } from 'react'
import { Button } from './Button'
import { EmptyState, Skeleton } from './Display'
import { Input } from './FormFields'
import { cx } from './utils'

export function DataTable({
  columns = [],
  rows = [],
  rowKey = '_id',
  loading = false,
  searchable = true,
  searchPlaceholder = 'Filter table rows...',
  pageSize = 8,
  emptyTitle = 'No matching records',
  emptyDescription = 'Adjust your search or create a new item.',
  emptyAction,
  className,
}) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState('')
  const [sortDir, setSortDir] = useState('asc')
  const [page, setPage] = useState(1)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((row) =>
      columns.some((col) => {
        const val = typeof col.accessor === 'function' ? col.accessor(row) : row?.[col.key]
        return String(val ?? '')
          .toLowerCase()
          .includes(q)
      }),
    )
  }, [rows, columns, search])

  const sorted = useMemo(() => {
    if (!sortKey) return filtered
    const col = columns.find((c) => c.key === sortKey)
    return [...filtered].sort((a, b) => {
      const av = typeof col?.accessor === 'function' ? col.accessor(a) : a?.[sortKey]
      const bv = typeof col?.accessor === 'function' ? col.accessor(b) : b?.[sortKey]
      if (av === bv) return 0
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av
      }
      const cmp = String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true })
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [filtered, columns, sortKey, sortDir])

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visibleRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  function toggleSort(key) {
    setPage(1)
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir('asc')
    } else if (sortDir === 'asc') {
      setSortDir('desc')
    } else {
      setSortKey('')
    }
  }

  return (
    <div className={cx('space-y-3', className)}>
      {searchable && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="w-full max-w-xs">
            <Input
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          </div>
          <span className="tabular-nums text-xs font-medium text-[var(--text-muted)]">
            {sorted.length} record{sorted.length === 1 ? '' : 's'}
          </span>
        </div>
      )}

      {loading ? (
        <Skeleton variant="table" count={4} />
      ) : visibleRows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      ) : (
        <div className="overflow-x-auto rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[var(--shadow-soft)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-quiet)]">
                {columns.map((col) => {
                  const isSorted = sortKey === col.key
                  const ariaSort = col.sortable
                    ? isSorted
                      ? sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                    : undefined
                  return (
                    <th
                      key={col.key}
                      scope="col"
                      aria-sort={ariaSort}
                      className="px-4 py-3 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase"
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex cursor-pointer items-center gap-1.5 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-blue)]"
                        >
                          <span>{col.label}</span>
                          <span aria-hidden="true">
                            {isSorted ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
                          </span>
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, idx) => (
                <tr
                  key={row?.[rowKey] ?? idx}
                  className="border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-[var(--surface-quiet)]/60"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cx(
                        'px-4 py-3 align-middle text-[var(--text-primary)]',
                        col.numeric && 'tabular-nums',
                      )}
                    >
                      {col.render ? col.render(row) : row?.[col.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <Button
            size="sm"
            variant="secondary"
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span className="tabular-nums text-xs font-semibold text-[var(--text-muted)]">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  )
}
