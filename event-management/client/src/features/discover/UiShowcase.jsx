import { useState } from 'react'
import { PublicLayout } from '../../shared/layouts'
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Drawer,
  Dropdown,
  EmptyState,
  IconButton,
  Input,
  Modal,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  ThemeToggle,
  TicketCard,
  Toast,
  formatInr,
} from '../../shared/ui'

const TOKEN_SWATCHES = [
  { name: 'Paper', token: '--color-paper', hex: '#FBF7F0' },
  { name: 'Ink', token: '--color-ink', hex: '#14121A' },
  { name: 'Accent', token: '--color-accent', hex: '#F2542D' },
  { name: 'Marigold', token: '--color-marigold', hex: '#FFB400' },
  { name: 'Blue', token: '--color-blue', hex: '#2B59FF' },
  { name: 'Success', token: '--color-success', hex: '#1F9D55' },
  { name: 'Danger', token: '--color-danger', hex: '#D93025' },
]

const SAMPLE_BOOKINGS = [
  {
    id: '1',
    ref: 'EVT-2026-000101',
    city: 'Bengaluru',
    seats: 2,
    total: 2998,
    status: 'confirmed',
  },
  { id: '2', ref: 'EVT-2026-000102', city: 'Hyderabad', seats: 4, total: 4800, status: 'pending' },
  { id: '3', ref: 'EVT-2026-000103', city: 'Mumbai', seats: 1, total: 1499, status: 'confirmed' },
  { id: '4', ref: 'EVT-2026-000104', city: 'Pune', seats: 3, total: 3597, status: 'cancelled' },
]

function UiShowcase() {
  const [activeTab, setActiveTab] = useState('passes')
  const [tornStub, setTornStub] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState('')
  const [agree, setAgree] = useState(true)

  return (
    <PublicLayout>
      <main className="mx-auto max-w-6xl space-y-10 px-5 py-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
          <div>
            <Badge variant="marigold">Design System · /dev/ui</Badge>
            <h1 className="font-display-wide mt-2 text-3xl font-extrabold tracking-tight md:text-4xl">
              Tickety &ldquo;Ticket Stub&rdquo; UI Kit
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[var(--text-muted)]">
              Tokens (`Bricolage Grotesque` + `Inter`, tabular numerals, warm paper `#FBF7F0`, warm
              ink `#14121A`, vermilion `#F2542D`), accessible overlays, layouts, and signature
              tear-off stubs. Press{' '}
              <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-xs">Ctrl+K</kbd>{' '}
              anytime.
            </p>
          </div>
          <ThemeToggle />
        </header>

        {/* 1. Tokens */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">1. Color Tokens &amp; Typography</h2>
          <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {TOKEN_SWATCHES.map((swatch) => (
              <Card key={swatch.name} className="p-3">
                <div
                  className="mb-2.5 h-12 w-full rounded-[10px] border border-[var(--border-strong)]"
                  style={{ backgroundColor: `var(${swatch.token})` }}
                />
                <strong className="block text-xs font-bold">{swatch.name}</strong>
                <span className="tabular-nums block font-mono text-[11px] text-[var(--text-muted)]">
                  {swatch.hex}
                </span>
              </Card>
            ))}
          </div>
        </section>

        {/* 2. Signature TicketCard */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">2. Signature &lt;TicketCard /&gt;</h2>
          <div className="max-w-2xl">
            <TicketCard
              eyebrow="Admit Two · Bengaluru"
              title="Monsoon Indie Poster Festival"
              badge="Confirmed"
              stubLeftLabel="When"
              stubLeftValue="Sat · 24 Oct · 19:00 IST"
              stubCenterLabel="Pass Code"
              stubCenterValue="TCK-84A2F1"
              stubRightLabel="Total Paid"
              stubRightValue={formatInr(2998, 0)}
              actionLabel={tornStub ? 'Reset stub' : 'Tear off stub'}
              actionVariant="ink"
              onAction={() => setTornStub((v) => !v)}
              torn={tornStub}
              statusBanner="HMAC QR Verified · Gates open 18:00 IST"
            >
              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                Perforated divider with edge cutouts and `≤ 220ms` stub tear motion respecting{' '}
                <code>prefers-reduced-motion</code>.
              </p>
            </TicketCard>
          </div>
        </section>

        {/* 3. StatCards, Badges, Avatars */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">3. Metrics, Badges &amp; Avatars</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Gross Volume"
              value={formatInr(482900, 0)}
              delta="+18.4%"
              hint="Settled across UPI & cards"
              icon="₹"
            />
            <StatCard
              label="Tickets Issued"
              value="1,428"
              delta="94% Checked In"
              deltaTone="blue"
              hint="Signed QR passes active"
              icon="🎟"
            />
            <StatCard
              label="Refund Queue"
              value="3"
              delta="Action due"
              deltaTone="danger"
              hint="Pending manual review"
              icon="↶"
            />
          </div>
          <Card className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">Neutral</Badge>
              <Badge variant="accent">Primary</Badge>
              <Badge variant="marigold">Highlight</Badge>
              <Badge variant="blue">Data</Badge>
              <Badge variant="success">Verified</Badge>
              <Badge variant="danger">Suspended</Badge>
              <Badge variant="ink">Vip Pass</Badge>
            </div>
            <div className="flex items-center gap-3">
              <Avatar name="Ananya Nair" size="sm" status="active" />
              <Avatar name="Raju Gunta" size="md" status="active" />
              <Avatar name="Vikram Iyer" size="lg" status="offline" />
            </div>
          </Card>
        </section>

        {/* 4. Buttons, Dropdown, Tabs, Overlays */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">
            4. Actions, Tabs &amp; Accessible Overlays
          </h2>
          <Card className="space-y-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" onClick={() => setModalOpen(true)}>
                Open Modal
              </Button>
              <Button variant="ink" onClick={() => setDrawerOpen(true)}>
                Open Drawer
              </Button>
              <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
                Open Confirm Dialog
              </Button>
              <Button
                variant="success"
                onClick={() => setToastMessage('Ticket stub confirmed and saved.')}
              >
                Show Toast
              </Button>
              <Button variant="danger" loading>
                Processing
              </Button>
              <IconButton label="Quick add event" variant="secondary">
                <span aria-hidden="true">+</span>
              </IconButton>
              <Dropdown
                trigger={(props) => (
                  <Button variant="secondary" {...props}>
                    Actions ▾
                  </Button>
                )}
                items={[
                  {
                    label: 'Duplicate event',
                    shortcut: 'D',
                    onSelect: () => setToastMessage('Duplicated'),
                  },
                  {
                    label: 'Download CSV',
                    shortcut: 'E',
                    onSelect: () => setToastMessage('Export started'),
                  },
                  { label: 'Archive event', tone: 'danger', onSelect: () => setConfirmOpen(true) },
                ]}
              />
            </div>

            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              tabs={[
                { key: 'passes', label: 'Ticket Passes', count: 4 },
                { key: 'skeletons', label: 'Skeletons' },
                { key: 'empty', label: 'Empty State' },
              ]}
            />

            {activeTab === 'skeletons' && <Skeleton variant="card" count={3} />}
            {activeTab === 'empty' && (
              <EmptyState
                title="No bookings match this filter"
                description="Clear the city filter or explore upcoming live gatherings across India."
                action={<Button onClick={() => setActiveTab('passes')}>Reset view</Button>}
              />
            )}
          </Card>
        </section>

        {/* 5. Form Controls */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">5. Form Controls</h2>
          <Card className="grid gap-4 md:grid-cols-2">
            <Input
              label="Attendee name"
              placeholder="Ananya Nair"
              hint="Printed on your entry pass"
              required
            />
            <Select
              label="City"
              options={['Bengaluru', 'Hyderabad', 'Mumbai', 'Pune', 'New Delhi']}
            />
            <div className="md:col-span-2">
              <Textarea
                label="Stage notes or special requirements"
                placeholder="Wheelchair ramp access near Gate B..."
              />
            </div>
            <div className="md:col-span-2">
              <Checkbox
                label="Send SMS & email entry pass reminders"
                description="Delivered 24 hours before event check-in"
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
              />
            </div>
          </Card>
        </section>

        {/* 6. DataTable */}
        <section className="space-y-4">
          <h2 className="font-display-wide text-xl font-bold">
            6. Sortable &amp; Filterable DataTable
          </h2>
          <DataTable
            rowKey="id"
            pageSize={3}
            rows={SAMPLE_BOOKINGS}
            columns={[
              { key: 'ref', label: 'Booking Ref', sortable: true },
              { key: 'city', label: 'City', sortable: true },
              { key: 'seats', label: 'Seats', sortable: true, numeric: true },
              {
                key: 'total',
                label: 'Amount',
                sortable: true,
                numeric: true,
                render: (row) => formatInr(row.total, 0),
              },
              {
                key: 'status',
                label: 'Status',
                render: (row) => (
                  <Badge
                    variant={
                      row.status === 'confirmed'
                        ? 'success'
                        : row.status === 'cancelled'
                          ? 'danger'
                          : 'marigold'
                    }
                  >
                    {row.status}
                  </Badge>
                ),
              },
            ]}
          />
        </section>
      </main>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Verify Ticket Pass"
        description="Accessible modal with Escape closing, scroll lock, and Tab focus trap."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Close
            </Button>
            <Button onClick={() => setModalOpen(false)}>Done</Button>
          </>
        }
      >
        <p className="text-sm text-[var(--text-muted)]">
          Press <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-xs">Tab</kbd>{' '}
          to cycle controls inside the dialog or{' '}
          <kbd className="rounded bg-[var(--surface-quiet)] px-1.5 py-0.5 text-xs">Esc</kbd> to
          dismiss and restore focus.
        </p>
      </Modal>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Event Filters"
        side="right"
      >
        <div className="space-y-4">
          <Select label="Category" options={['All', 'Concert', 'Comedy', 'Workshop']} />
          <Input label="Max price (INR)" type="number" placeholder="1500" />
          <Button className="w-full" onClick={() => setDrawerOpen(false)}>
            Apply filters
          </Button>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmOpen}
        title="Archive event?"
        message="This moves the event out of public listings while keeping all existing bookings intact."
        confirmLabel="Archive"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          setToastMessage('Event archived.')
        }}
      />

      <Toast message={toastMessage} tone="success" onDismiss={() => setToastMessage('')} />
    </PublicLayout>
  )
}

export default UiShowcase
