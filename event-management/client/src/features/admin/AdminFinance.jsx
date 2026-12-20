import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import { compactMoney, rupees } from '../../lib/format'
import { exportOrganizerEarningsCsvBlob, getOrganizerEarnings } from '../organizer/api'
import {
  exportAdminReportsCsvBlob,
  getAdminReports,
  getDashboardStats,
  getFinanceSettings,
  saveFinanceSettings,
} from './api'

function AdminFinance() {
  const queryClient = useQueryClient()
  const [commissionPercent, setCommissionPercent] = useState(null)
  const [gstPercent, setGstPercent] = useState(null)
  const [payoutSchedule, setPayoutSchedule] = useState(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dateParams = { from: from || undefined, to: to || undefined }
  const dashboardParams = from || to ? dateParams : { range: 'all' }

  const settingsQuery = useQuery({
    queryKey: ['admin-finance-settings'],
    queryFn: async () => (await getFinanceSettings()).data.data,
  })

  const statsQuery = useQuery({
    queryKey: ['dashboard-stats', 'admin', from, to],
    queryFn: async () => (await getDashboardStats(dashboardParams)).data.data,
    refetchInterval: 30_000,
  })

  const reportsQuery = useQuery({
    queryKey: ['admin-reports', 'finance', from, to],
    queryFn: async () => (await getAdminReports(dateParams)).data.data,
    refetchInterval: 30_000,
  })

  const payoutsQuery = useQuery({
    queryKey: ['admin-payouts', from, to],
    queryFn: async () => (await getOrganizerEarnings(dateParams)).data.data,
    refetchInterval: 30_000,
  })

  const mutation = useMutation({
    mutationFn: (payload) => saveFinanceSettings(payload),
    onSuccess: (response) => {
      setError('')
      setMessage(response.data.message || 'Platform finance settings saved.')
      queryClient.invalidateQueries({ queryKey: ['admin-finance-settings'] })
    },
    onError: (requestError) => {
      setMessage('')
      setError(requestError.response?.data?.message || 'Unable to save finance settings.')
    },
  })

  async function handleExport(kind) {
    setExporting(true)
    setError('')
    try {
      const response =
        kind === 'payouts'
          ? await exportOrganizerEarningsCsvBlob({ from: from || undefined, to: to || undefined })
          : await exportAdminReportsCsvBlob({ type: kind, from: from || undefined, to: to || undefined })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-finance-${kind}-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to export finance CSV.')
    } finally {
      setExporting(false)
    }
  }

  if (settingsQuery.isLoading) return <Loader label="Loading finance settings" />

  if (settingsQuery.isError) {
    return (
      <section className="page">
        <div className="page-head">
          <div>
            <p className="eyebrow">Revenue, GST &amp; Payouts</p>
            <h1>Finance &amp; Platform Settings</h1>
          </div>
        </div>
        <QueryError query={settingsQuery} label="Unable to load finance settings." />
      </section>
    )
  }

  const stats = statsQuery.data || {}
  const settings = settingsQuery.data || {}
  const reports = reportsQuery.data || { byCity: [], byCategory: [], monthly: [] }
  const payouts = payoutsQuery.data || { summary: {}, byEvent: [] }

  const effectiveCommission = Number(commissionPercent ?? settings.commissionPercent ?? 0)
  const effectiveGst = Number(gstPercent ?? settings.gstPercent ?? 18)
  const effectiveSchedule = payoutSchedule ?? settings.payoutSchedule ?? 'weekly'
  const payoutMetric = (value) => {
    if (payoutsQuery.isLoading) return 'Loading…'
    if (payoutsQuery.isError) return 'Unavailable'
    return rupees(value || 0)
  }

  return (
    <section className="page space-y-6">
      <div className="page-head">
        <div>
          <p className="eyebrow">Revenue, GST &amp; Payouts</p>
          <h1>Finance &amp; Commission Settings</h1>
          <p className="page-sub">
            Revenue breakdown by period, city, and category, refund totals, organizer payout ledger,
            and platform fee / GST rates. Live events refresh totals immediately; data also refreshes
            every 30 seconds.
          </p>
        </div>
        <div className="header-actions flex-wrap gap-2">
          <input
            type="date"
            aria-label="Finance from date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs"
          />
          <input
            type="date"
            aria-label="Finance to date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            className="button"
            disabled={exporting}
            onClick={() => handleExport('payouts')}
          >
            {exporting ? 'Exporting...' : 'Export Payouts CSV'}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={exporting}
            onClick={() => handleExport('cities')}
          >
            Export Cities CSV
          </button>
        </div>
      </div>

      {message ? (
        <div className="notice" role="status">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      {statsQuery.isError ? (
        <QueryError query={statsQuery} label="Unable to load refund queue statistics." />
      ) : null}
      {payoutsQuery.isError ? (
        <QueryError query={payoutsQuery} label="Unable to load payout totals." />
      ) : null}
      {reportsQuery.isError ? (
        <QueryError query={reportsQuery} label="Unable to load revenue breakdowns." />
      ) : null}

      <div className="customer-metrics">
        <article className="panel metric-card">
          <span>GMV (Gross paid collections)</span>
          <strong>{payoutMetric(payouts.summary?.grossSales)}</strong>
        </article>
        <article className="panel metric-card">
          <span>Platform fees + GST</span>
          <strong>
            {payoutMetric(Number(payouts.summary?.platformFee || 0) + Number(payouts.summary?.gstAmount || 0))}
          </strong>
        </article>
        <article className="panel metric-card">
          <span>Refunded volume</span>
          <strong>{payoutMetric(payouts.summary?.refundedAmount)}</strong>
        </article>
        <article className="panel metric-card">
          <span>Net organizer payouts</span>
          <strong>{payoutMetric(payouts.summary?.netEarnings)}</strong>
        </article>
      </div>

      {/* Platform Fees & GST Settings */}
      <form
        className="panel form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          mutation.mutate({
            commissionPercent: effectiveCommission,
            gstPercent: effectiveGst,
            payoutSchedule: effectiveSchedule,
          })
        }}
      >
        <div className="form-field-wide flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display-wide text-lg font-bold">
            Platform Fee, GST &amp; Payout Settings
          </h2>
          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <Link to="/admin/categories" className="text-rani hover:underline">
              Manage Categories &amp; Cities →
            </Link>
            <Link to="/admin/events" className="text-rani hover:underline">
              Manage Featured Events →
            </Link>
          </div>
        </div>

        <label>
          Platform commission (%)
          <input
            type="number"
            min="0"
            max="50"
            step="0.5"
            required
            value={commissionPercent ?? String(settings.commissionPercent ?? 0)}
            onChange={(e) => setCommissionPercent(e.target.value)}
          />
        </label>
        <label>
          GST rate on fees (%)
          <input
            type="number"
            min="0"
            max="50"
            step="0.5"
            required
            value={gstPercent ?? String(settings.gstPercent ?? 18)}
            onChange={(e) => setGstPercent(e.target.value)}
          />
        </label>
        <label>
          Organizer payout schedule
          <select
            value={effectiveSchedule}
            onChange={(e) => setPayoutSchedule(e.target.value)}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly ({settings.payoutSchedule || 'weekly'})</option>
            <option value="biweekly">Biweekly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <div className="event-form-actions">
          <button type="submit" className="button" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save finance & GST settings'}
          </button>
        </div>
      </form>

      {/* Revenue by Period Chart & City/Category Breakdown */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="panel space-y-4">
          <h2 className="font-display-wide text-lg font-bold">Revenue by Period</h2>
          {reportsQuery.isLoading ? (
            <div className="empty-inline">Loading monthly revenue…</div>
          ) : reportsQuery.isError ? null : reports.monthly?.length ? (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reports.monthly}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={compactMoney} />
                  <Tooltip formatter={(val) => rupees(val)} />
                  <Bar dataKey="revenue" name="Revenue" fill="#2B59FF" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="empty-inline">No monthly revenue data for selected range.</div>
          )}
        </section>

        <section className="panel space-y-4">
          <h2 className="font-display-wide text-lg font-bold">Revenue by City &amp; Category</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--text-muted)] uppercase">By City</h3>
              <ul className="space-y-1.5 text-xs">
                {(reports.byCity || []).slice(0, 6).map((c) => (
                  <li key={c.city} className="flex justify-between border-b border-[var(--border-subtle)] pb-1">
                    <span>{c.city}</span>
                    <strong>{rupees(c.revenue)}</strong>
                  </li>
                ))}
              </ul>
              {!reportsQuery.isLoading && !reportsQuery.isError && !reports.byCity?.length ? (
                <p className="empty-inline">No city revenue for this date range.</p>
              ) : null}
            </div>
            <div>
              <h3 className="mb-2 text-xs font-bold text-[var(--text-muted)] uppercase">
                By Category
              </h3>
              <ul className="space-y-1.5 text-xs">
                {(reports.byCategory || []).slice(0, 6).map((c) => (
                  <li
                    key={c.category}
                    className="flex justify-between border-b border-[var(--border-subtle)] pb-1"
                  >
                    <span className="capitalize">{c.category.replaceAll('_', ' ')}</span>
                    <strong>{rupees(c.revenue)}</strong>
                  </li>
                ))}
              </ul>
              {!reportsQuery.isLoading && !reportsQuery.isError && !reports.byCategory?.length ? (
                <p className="empty-inline">No category revenue for this date range.</p>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      {/* Payout Status by Event */}
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display-wide text-lg font-bold">Payout Status &amp; Settlement Breakdown</h2>
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            Schedule: {effectiveSchedule} · Refunds queued: {stats.pendingRefundRequests || 0}
          </span>
        </div>
        {payoutsQuery.isLoading ? (
          <div className="empty-inline">Loading payout breakdown…</div>
        ) : payoutsQuery.isError ? null : payouts.byEvent?.length ? (
          <div className="attendee-table-wrap">
            <table className="attendee-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Gross Sales</th>
                  <th>Platform Fee</th>
                  <th>GST ({effectiveGst}%)</th>
                  <th>Refunded</th>
                  <th>Net Payout</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payouts.byEvent.map((ev) => (
                  <tr key={ev.eventId}>
                    <td>
                      <strong>{ev.title}</strong>
                      <small>{ev.city || 'India'}</small>
                    </td>
                    <td>{rupees(ev.grossSales)}</td>
                    <td>{rupees(ev.platformFee)}</td>
                    <td>{rupees(ev.gstAmount)}</td>
                    <td>{rupees(ev.refundedAmount)}</td>
                    <td>
                      <strong>{rupees(ev.netPayout)}</strong>
                    </td>
                    <td>
                      {ev.netPayout > 0 ? 'Scheduled (' + effectiveSchedule + ')' : 'Settled / Zero'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-inline">No organizer payouts recorded in this date range.</div>
        )}
      </section>
    </section>
  )
}

export default AdminFinance
