import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { compactMoney } from '../../lib/format'
import { Badge, Button, Card, EmptyState, Skeleton, StatCard, formatInr } from '../../shared/ui'
import { exportOrganizerEarningsCsvBlob, getOrganizerEarnings } from './api'

export default function OrganizerEarnings() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  const earningsQuery = useQuery({
    queryKey: ['organizer-earnings', from, to],
    queryFn: async () =>
      (await getOrganizerEarnings({ from: from || undefined, to: to || undefined })).data.data,
  })

  const report = earningsQuery.data || {
    summary: {
      currency: 'INR',
      grossSales: 0,
      platformFee: 0,
      gstAmount: 0,
      refundedAmount: 0,
      netEarnings: 0,
      transactionCount: 0,
    },
    byEvent: [],
    transactions: [],
  }

  async function handleExportCsv() {
    setExporting(true)
    setError('')
    try {
      const response = await exportOrganizerEarningsCsvBlob({
        from: from || undefined,
        to: to || undefined,
      })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-organizer-earnings-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to export earnings CSV.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-5 py-8 text-[var(--text-primary)]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--color-accent)] uppercase">
            Organizer Finance
          </p>
          <h1 className="font-display-wide mt-1 text-3xl font-extrabold tracking-tight md:text-4xl">
            Payouts &amp; Earnings Report
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Track verified ticket revenue, platform convenience fees, 18% GST deductions, refunds,
            and net payouts across your events.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            aria-label="Filter earnings from date"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs"
          />
          <input
            aria-label="Filter earnings to date"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2 text-xs"
          />
          <Button type="button" loading={exporting} onClick={handleExportCsv}>
            Export CSV Report
          </Button>
        </div>
      </div>

      {(error || earningsQuery.error) && (
        <div
          className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger)]/10 px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
          role="alert"
        >
          {error || earningsQuery.error?.response?.data?.message || 'Unable to load earnings report.'}
        </div>
      )}

      {earningsQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <Skeleton key={n} variant="card" className="h-28" />
          ))}
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="Payout KPIs">
          <StatCard
            label="Gross Ticket Sales"
            value={formatInr(report.summary.grossSales)}
            hint={`${report.summary.transactionCount} verified txns`}
          />
          <StatCard
            label="Platform Fees"
            value={formatInr(report.summary.platformFee)}
            hint="Commission & service fee"
          />
          <StatCard
            label="GST (18%)"
            value={formatInr(report.summary.gstAmount)}
            hint="Tax on platform fee"
          />
          <StatCard
            label="Refunded"
            value={formatInr(report.summary.refundedAmount)}
            hint="Policy cancellations"
          />
          <StatCard
            label="Net Earnings"
            value={formatInr(report.summary.netEarnings)}
            hint="Payable to organizer"
          />
        </section>
      )}

      {/* Per-Event Recharts Breakdown */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display-wide text-xl font-bold">Gross vs Net Payout by Event</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Side-by-side comparison after platform fee and 18% GST deductions.
            </p>
          </div>
          <Badge tone="success">INR Settlement</Badge>
        </div>

        {report.byEvent.length === 0 ? (
          <EmptyState
            title="No settled earnings yet"
            description="Verified payments from ticket sales will appear here with itemized fees and GST."
            actionLabel="View my events"
            actionHref="/events"
          />
        ) : (
          <>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.byEvent.slice(0, 8)} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis
                    dataKey="title"
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => (v.length > 16 ? `${v.slice(0, 16)}…` : v)}
                  />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={compactMoney} />
                  <Tooltip formatter={(val) => formatInr(val)} />
                  <Legend />
                  <Bar dataKey="grossSales" name="Gross Sales" fill="#2B59FF" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="netPayout" name="Net Payout" fill="#1F9D55" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="py-2.5 pr-3">Event</th>
                    <th className="py-2.5 px-3">Txns</th>
                    <th className="py-2.5 px-3">Gross Sales</th>
                    <th className="py-2.5 px-3">Platform Fee</th>
                    <th className="py-2.5 px-3">GST (18%)</th>
                    <th className="py-2.5 px-3">Refunds</th>
                    <th className="py-2.5 pl-3">Net Payout</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byEvent.map((ev) => (
                    <tr key={ev.eventId} className="border-b border-[var(--border-subtle)]/60">
                      <td className="py-3 pr-3 font-semibold">{ev.title}</td>
                      <td className="py-3 px-3 tabular-nums">{ev.transactions}</td>
                      <td className="py-3 px-3 tabular-nums">{formatInr(ev.grossSales)}</td>
                      <td className="py-3 px-3 text-[var(--text-muted)] tabular-nums">
                        − {formatInr(ev.platformFee)}
                      </td>
                      <td className="py-3 px-3 text-[var(--text-muted)] tabular-nums">
                        − {formatInr(ev.gstAmount)}
                      </td>
                      <td className="py-3 px-3 text-[var(--color-danger)] tabular-nums">
                        − {formatInr(ev.refundedAmount)}
                      </td>
                      <td className="py-3 pl-3 font-extrabold text-[var(--color-success)] tabular-nums">
                        {formatInr(ev.netPayout)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Settlement Ledger */}
      {report.transactions.length > 0 && (
        <Card padding="lg" className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">Recent Settlement Ledger</h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3">Payment ID</th>
                  <th className="py-2.5 px-3">Booking</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Method</th>
                  <th className="py-2.5 px-3">Gross</th>
                  <th className="py-2.5 px-3">Fee + GST</th>
                  <th className="py-2.5 px-3">Net</th>
                  <th className="py-2.5 pl-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {report.transactions.map((txn) => (
                  <tr key={txn.paymentId} className="border-b border-[var(--border-subtle)]/60">
                    <td className="py-2.5 pr-3 font-mono">{txn.paymentId}</td>
                    <td className="py-2.5 px-3 font-mono">{txn.bookingRef}</td>
                    <td className="py-2.5 px-3">{txn.eventTitle}</td>
                    <td className="py-2.5 px-3 uppercase">{txn.method}</td>
                    <td className="py-2.5 px-3 tabular-nums">{formatInr(txn.grossAmount)}</td>
                    <td className="py-2.5 px-3 text-[var(--text-muted)] tabular-nums">
                      {formatInr(Number(txn.platformFee) + Number(txn.gstAmount))}
                    </td>
                    <td className="py-2.5 px-3 font-bold tabular-nums">{formatInr(txn.netAmount)}</td>
                    <td className="py-2.5 pl-3">
                      <Badge tone={txn.status === 'refunded' ? 'danger' : 'success'}>
                        {txn.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </main>
  )
}
