import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import StatusBadge from '../../components/ui/StatusBadge'
import { compactMoney, rupees } from '../../lib/format'
import { exportAdminReportsCsvBlob, getAdminReports } from './api'

function AdminReports() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [exportingType, setExportingType] = useState('')
  const [error, setError] = useState('')

  const reportQuery = useQuery({
    queryKey: ['admin-reports', from, to],
    queryFn: async () =>
      (await getAdminReports({ from: from || undefined, to: to || undefined })).data.data,
  })

  const report = reportQuery.data || {
    summary: {
      grossRevenue: 0,
      platformCommission: 0,
      organizerNet: 0,
      netSettlement: 0,
      refundedAmount: 0,
      refundCount: 0,
      verifiedPaymentsCount: 0,
      totalBookingsInRange: 0,
      totalTicketsSold: 0,
    },
    paymentMethods: [],
    eventBreakdown: [],
  }

  async function handleExport(type) {
    setExportingType(type)
    setError('')
    try {
      const response = await exportAdminReportsCsvBlob({
        type,
        from: from || undefined,
        to: to || undefined,
      })
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `tickety-${type}-report-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to download CSV report.')
    } finally {
      setExportingType('')
    }
  }

  const s = report.summary

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Revenue &amp; Intelligence</p>
          <h1>Financial Reports &amp; Data Export</h1>
          <p className="page-sub">
            Reconcile gross collections, commission revenue, refunds, event occupancy, and export formula-safe CSV datasets.
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={Boolean(exportingType)}
            onClick={() => handleExport('events')}
          >
            {exportingType === 'events' ? 'Exporting...' : 'Export Events CSV'}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={Boolean(exportingType)}
            onClick={() => handleExport('payments')}
          >
            {exportingType === 'payments' ? 'Exporting...' : 'Export Payments CSV'}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={Boolean(exportingType)}
            onClick={() => handleExport('users')}
          >
            {exportingType === 'users' ? 'Exporting...' : 'Export Users CSV'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="notice error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="history-filters">
        <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        {(from || to) && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setFrom('')
              setTo('')
            }}
          >
            Clear dates
          </button>
        )}
      </div>

      {reportQuery.isLoading ? (
        <Loader label="Computing financial reports" />
      ) : reportQuery.isError ? (
        <QueryError query={reportQuery} label="Unable to load financial reports." />
      ) : (
        <>
          <div className="customer-metrics">
            <article>
              <span>Gross verified revenue</span>
              <strong>{rupees(s.grossRevenue)}</strong>
            </article>
            <article>
              <span>Platform commission</span>
              <strong>{rupees(s.platformCommission)}</strong>
            </article>
            <article>
              <span>Organizer net share</span>
              <strong>{rupees(s.organizerNet)}</strong>
            </article>
            <article>
              <span>Refunded ({s.refundCount})</span>
              <strong>{rupees(s.refundedAmount)}</strong>
            </article>
            <article>
              <span>Net settlement</span>
              <strong>{rupees(s.netSettlement)}</strong>
            </article>
            <article>
              <span>Tickets sold ({s.totalBookingsInRange} orders)</span>
              <strong>{s.totalTicketsSold}</strong>
            </article>
          </div>

          <section className="panel">
            <div className="tickety-panel-heading">
              <div>
                <p className="eyebrow">Payment Channels</p>
                <h2>Verified Collections by Method</h2>
              </div>
            </div>
            {report.paymentMethods.length === 0 ? (
              <div className="empty-inline mt-3">No verified payments in this date range.</div>
            ) : (
              <div className="admin-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.paymentMethods}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E0EF" />
                    <XAxis dataKey="method" />
                    <YAxis tickFormatter={compactMoney} />
                    <Tooltip formatter={(value) => rupees(value)} />
                    <Bar dataKey="amount" fill="#C2185B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="tickety-panel-heading mb-4">
              <div>
                <p className="eyebrow">Event Performance Ledger</p>
                <h2>Occupancy, Check-In Turnout &amp; Revenue</h2>
              </div>
            </div>
            {report.eventBreakdown.length === 0 ? (
              <div className="empty-box">No events available for reporting.</div>
            ) : (
              <div className="attendee-table-wrap">
                <table className="attendee-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Status</th>
                      <th>Occupancy</th>
                      <th>Check-in Turnout</th>
                      <th>Gross Revenue</th>
                      <th>Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.eventBreakdown.map((ev) => (
                      <tr key={ev._id}>
                        <td>
                          <strong>{ev.title}</strong>
                          <div className="cell-sub">
                            {ev.city} · {ev.category}
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={ev.status} />
                        </td>
                        <td>
                          <strong>{ev.occupancyRate}%</strong>
                          <div className="cell-sub">
                            {ev.bookedSeats} booked / {ev.capacity} cap
                          </div>
                        </td>
                        <td>
                          <strong>{ev.attendanceRate}%</strong>
                          <div className="cell-sub">
                            {ev.checkedInCount} / {ev.ticketsIssued} tickets
                          </div>
                        </td>
                        <td>{rupees(ev.grossRevenue)}</td>
                        <td>{rupees(ev.commission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}

export default AdminReports
