import { Link } from 'react-router-dom'
import { useSeo } from '../../lib/seo'

function TermsPage() {
  useSeo({
    title: 'Terms of Service',
    description: 'Terms governing ticket purchases, organizer obligations, and platform usage on Tickety.',
    canonicalPath: '/terms',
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
            Terms of Service
          </h1>
          <p className="rounded-lg border border-marigold/50 bg-marigold/15 px-4 py-3 text-xs font-semibold text-ink">
            Draft placeholder: replace the sections below with your reviewed legal text before
            launch.
          </p>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              1. Ticket Reservations &amp; Entry
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] Reservation holds expire automatically if advance payment is
              not completed within the hold window. Signed QR passes are validated at entry gates by
              authorized organizer or staff accounts.
            </p>
          </section>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              2. Organizer Responsibilities
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] Organizers are responsible for accurate event schedules,
              pricing, capacity limits, and honoring refund commitments if an event is cancelled or
              materially altered.
            </p>
          </section>
        </article>
      </div>
    </main>
  )
}

export default TermsPage
