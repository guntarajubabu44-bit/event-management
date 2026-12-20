import { Link } from 'react-router-dom'
import { PublicLayout } from '../../shared/layouts'
import { Button, EmptyState } from '../../shared/ui'

function NotFound() {
  return (
    <PublicLayout>
      <main className="mx-auto max-w-2xl px-5 py-16">
        <EmptyState
          icon="404"
          title="Page not found"
          description="The event or page you requested could not be located. Check the address or explore live events across India."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/">
                <Button variant="primary">Go to Home</Button>
              </Link>
              <Link to="/explore">
                <Button variant="secondary">Explore events</Button>
              </Link>
            </div>
          }
        />
      </main>
    </PublicLayout>
  )
}

export default NotFound
