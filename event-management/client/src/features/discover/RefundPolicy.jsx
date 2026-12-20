import { Link } from 'react-router-dom'
import { useSeo } from '../../lib/seo'

function RefundPolicy() {
  useSeo({
    title: 'Refund & Cancellation Policy',
    description: 'Cancellation windows, organizer cancellations, and refund timelines on Tickety.',
    canonicalPath: '/refund-policy',
  })

  return (
    <main className="min-h-screen bg-[var(--surface-page)] px-5 py-10 text-[var(--text-primary)]">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
          <Link className="font-display-wide text-2xl font-extrabold text-ink no-underline" to="/">
            tickety<span className="text-rani">.</span>
          </Link>
          <Link className="text-xs font-bold text-rani no-underline hover:underline" to="/explore">
            Explore events →
          </Link>
        </header>

        <article className="space-y-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-6 md:p-8">
          <p className="text-xs font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
            Legal Notice
          </p>
          <h1 className="font-display-wide text-3xl font-extrabold md:text-4xl">
            Refund &amp; Cancellation Policy
          </h1>
          <p className="rounded-lg border border-marigold/50 bg-marigold/15 px-4 py-3 text-xs font-semibold text-ink">
            Draft placeholder: replace the sections below with your reviewed legal text before
            launch.
          </p>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              1. Customer Cancellation Requests
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] Unpaid seat reservations can be cancelled directly from My
              Tickets. Paid bookings move to cancellation review under the specific policy published
              on each event page.
            </p>
          </section>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              2. Organizer Event Cancellations &amp; Takedowns
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] If an organizer cancels an event or an event is taken down by
              platform moderation, all active paid bookings are queued for full refund processing.
            </p>
          </section>
        </article>
      </div>
    </main>
  )
}

export default RefundPolicy
