import { Link } from 'react-router-dom'
import StatusBadge from '../../components/ui/StatusBadge'
import { optimizeImageUrl } from '../../lib/format'

function formatDate(value) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  )
}

function EventCard({ event, onDuplicate, duplicating = false }) {
  return (
    <article className="event-card">
      <Link className="event-card-cover" to={`/events/${event._id}`} aria-label={`Open ${event.title}`}>
        {event.featuredImage || event.images?.[0] ? (
          <img
            src={optimizeImageUrl(event.featuredImage || event.images[0], 640)}
            alt={event.title}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span className="event-card-cover-placeholder">
            {event.category?.replaceAll('_', ' ') || 'Your next event'}
          </span>
        )}
        <span className="event-card-cover-tag">
          {event.category?.replaceAll('_', ' ') || 'Event'}
        </span>
      </Link>
      <div className="event-card-body">
        <div className="event-card-top">
          <p className="event-category">{formatDate(event.startDate)}</p>
          <StatusBadge status={event.status} />
        </div>
        <h2>
          <Link to={`/events/${event._id}`}>{event.title}</Link>
        </h2>
        <p className="event-meta">
          {event.city ? `${event.city}${event.state ? `, ${event.state}` : ''}` : event.location}
        </p>
        <p className="event-description">
          {event.description || 'Add a description to help guests discover your event.'}
        </p>
        <div className="event-card-footer">
          <span>
            {Number(event.availableSeats ?? event.capacity ?? 0).toLocaleString('en-IN')} seats
            available
          </span>
          <div className="flex items-center gap-3">
            {onDuplicate && (
              <button
                type="button"
                className="text-link"
                disabled={duplicating}
                onClick={() => onDuplicate(event._id)}
              >
                {duplicating ? 'Copying...' : 'Duplicate'}
              </button>
            )}
            <Link className="text-link" to={`/events/${event._id}`}>
              View event <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </div>
    </article>
  )
}

export default EventCard
