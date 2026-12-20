import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import QueryError from '../../components/ui/QueryError'
import { getPaymentsConfig } from '../checkout/api'
import { getApiHealth } from './api'

const findings = [
  {
    priority: 'P0',
    title: 'Protect customer and financial data',
    detail: 'Admin APIs are guarded server-side. Customer profile reads are audited; exact location is limited to the audited profile view.',
    href: '/admin/security',
    link: 'Review access controls',
  },
  {
    priority: 'P1',
    title: 'Manage customers from one workspace',
    detail: 'Search, status filters, sorting, pagination, customer profiles, booking history, payment history, and session-revoking account suspension are available.',
    href: '/admin/customers',
    link: 'Open customer management',
  },
  {
    priority: 'P1',
    title: 'Verify UPI and gateway transactions',
    detail: 'Razorpay order/signature verification and signed, deduplicated webhooks are already integrated. Manual UPI references remain pending until reviewed.',
    href: '/admin/bookings',
    link: 'Open payment operations',
  },
  {
    priority: 'P1',
    title: 'Use location only with customer consent',
    detail: 'Customers can maintain an address and explicitly request GPS once. Admin analytics use consented location aggregates and do not run background tracking.',
    href: '/admin/customers',
    link: 'Review location analytics',
  },
]

function StatusCard({ label, value, detail }) {
  const isHealthy = ['connected', 'active', 'enabled'].includes(String(value).toLowerCase())
  return (
    <article className="admin-readiness-status">
      <span>{label}</span>
      <strong className={isHealthy ? 'is-healthy' : 'is-pending'}>{value || 'Unknown'}</strong>
      {detail ? <small>{detail}</small> : null}
    </article>
  )
}

function AdminReadiness() {
  const healthQuery = useQuery({
    queryKey: ['admin-readiness-health'],
    queryFn: async () => {
      const response = await getApiHealth()
      if (!response.data?.data) throw new Error('The API did not return health details.')
      return response.data.data
    },
    refetchInterval: 30_000,
  })
  const paymentsQuery = useQuery({
    queryKey: ['admin-readiness-payment-config'],
    queryFn: async () => (await getPaymentsConfig()).data.data,
    refetchInterval: 60_000,
  })
  const health = healthQuery.data

  return (
    <section className="page admin-readiness-page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Tickety · Admin-only review</p>
          <h1>Platform analysis &amp; improvement plan</h1>
          <p className="page-sub">
            A project-specific review of the live platform, existing admin capabilities, privacy controls, and remaining launch configuration.
          </p>
        </div>
      </div>

      <section className="panel admin-readiness-live">
        <div className="tickety-panel-heading">
          <div>
            <p className="eyebrow">Live checks · refresh every 30 seconds</p>
            <h2>Service and payment readiness</h2>
          </div>
          <span className={`health-pill ${health?.status === 'ok' ? 'health-pill-ok' : 'health-pill-warn'}`}>
            {healthQuery.isLoading ? 'Checking' : health?.status || 'Unavailable'}
          </span>
        </div>
        {healthQuery.isLoading ? <Loader label="Checking live platform status" /> : null}
        {healthQuery.isError ? <QueryError query={healthQuery} label="Live API health is unavailable." /> : null}
        {paymentsQuery.isError ? <QueryError query={paymentsQuery} label="Unable to check payment gateway configuration." /> : null}
        {health && (
          <div className="admin-readiness-grid">
            <StatusCard label="MongoDB" value={health.database} detail={health.databaseLatencyMs == null ? 'Ping latency unavailable' : `${health.databaseLatencyMs} ms ping`} />
            <StatusCard label="Realtime updates" value={health.realtime} />
            <StatusCard label="Razorpay checkout" value={paymentsQuery.data ? (paymentsQuery.data.razorpayEnabled ? 'Enabled' : 'Not configured') : 'Checking'} detail="Provider test/live credentials are managed by the server environment." />
            <StatusCard label="API process" value="Active" detail={`${Math.floor((health.uptimeSeconds || 0) / 3600)}h ${Math.floor(((health.uptimeSeconds || 0) % 3600) / 60)}m uptime`} />
          </div>
        )}
      </section>

      <section className="admin-readiness-findings">
        <div className="page-head">
          <div>
            <p className="eyebrow">Findings from the codebase audit</p>
            <h2>Implemented controls and workflows</h2>
          </div>
        </div>
        <div className="admin-readiness-cards">
          {findings.map((finding) => (
            <article className="panel admin-readiness-finding" key={finding.title}>
              <span className="readiness-priority">{finding.priority}</span>
              <h3>{finding.title}</h3>
              <p>{finding.detail}</p>
              <Link to={finding.href}>{finding.link} <span aria-hidden="true">→</span></Link>
            </article>
          ))}
        </div>
      </section>

      <section className="panel admin-readiness-next">
        <p className="eyebrow">Prioritized next steps</p>
        <h2>Configuration still required</h2>
        <ol>
          <li><strong>Existing customer IDs:</strong> run <code>npm --prefix server run migrate:customer-ids</code> against the intended MongoDB database.</li>
          <li><strong>Interactive map:</strong> select a map tile provider and configure its key and privacy terms before sending any location data to map services.</li>
          <li><strong>Payment launch:</strong> verify Razorpay test credentials, webhook secret, callback URL, and provider-side UPI eligibility before accepting live payments.</li>
        </ol>
        <p className="settings-note">No customer/payment demo records are used for these checks. The service badges above come from the running API.</p>
      </section>

      <section className="panel admin-readiness-references">
        <p className="eyebrow">Research references</p>
        <h2>Security and accessibility basis</h2>
        <ul>
          <li><a href="https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html" target="_blank" rel="noreferrer">OWASP Authorization Cheat Sheet</a> — least privilege and server-side authorization checks.</li>
          <li><a href="https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html" target="_blank" rel="noreferrer">OWASP Logging Cheat Sheet</a> — attributable audit records and sensitive-data-safe logging.</li>
          <li><a href="https://www.w3.org/WAI/WCAG22/Understanding/reflow.html" target="_blank" rel="noreferrer">WCAG 2.2 Reflow</a> — responsive content at narrow viewport widths.</li>
        </ul>
      </section>
    </section>
  )
}

export default AdminReadiness
