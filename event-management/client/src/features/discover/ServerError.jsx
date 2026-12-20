import { Link } from 'react-router-dom'
import { PublicLayout } from '../../shared/layouts'
import { Badge, Button, Card } from '../../shared/ui'

function ServerError() {
  return (
    <PublicLayout>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex min-h-[65vh] max-w-2xl items-center justify-center px-5 py-12"
      >
        <Card variant="elevated" className="w-full space-y-5 p-8 text-center">
          <div className="flex items-center justify-center gap-2">
            <Badge variant="danger">500 · Unexpected Error</Badge>
          </div>

          <h1 className="font-display-wide text-3xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Something stalled behind the counter
          </h1>

          <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--text-muted)]">
            We recorded this issue automatically. No bookings or payments were altered. Try
            reloading the page or returning home.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload page
            </Button>
            <Link to="/">
              <Button variant="secondary">Return home</Button>
            </Link>
          </div>
        </Card>
      </main>
    </PublicLayout>
  )
}

export default ServerError
