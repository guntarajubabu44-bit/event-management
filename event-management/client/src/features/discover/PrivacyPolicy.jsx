import { Link } from 'react-router-dom'
import { useSeo } from '../../lib/seo'

function PrivacyPolicy() {
  useSeo({
    title: 'Privacy Policy',
    description: 'Tickety Privacy Policy covering account data, bookings, payments, and account deletion.',
    canonicalPath: '/privacy',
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
          <h1 className="font-display-wide text-3xl font-extrabold md:text-4xl">Privacy Policy</h1>
          <p className="rounded-lg border border-marigold/50 bg-marigold/15 px-4 py-3 text-xs font-semibold text-ink">
            Draft placeholder: replace the sections below with your reviewed legal text before
            launch.
          </p>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              1. Information We Collect
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] Tickety collects the contact, booking, payment reference, and
              event attendance details necessary to issue passes and communicate gate updates.
            </p>
          </section>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              2. Marketing Consent &amp; Preferences
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] Promotional event alerts are only sent when you opt in during
              registration or enable marketing consent inside Settings. Transactional booking passes
              and security notices remain active while an account exists.
            </p>
          </section>
          <section className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="font-display-wide text-lg font-bold text-[var(--text-primary)]">
              3. Account Deletion &amp; Data Retention
            </h2>
            <p>
              [LEGAL TEXT PLACEHOLDER] You may permanently delete your account from Settings. Active
              unpaid seat holds are released immediately and personal profile identifiers are removed,
              while non-personal accounting ledgers may be retained as required by Indian tax law.
            </p>
          </section>
        </article>
      </div>
    </main>
  )
}

export default PrivacyPolicy
