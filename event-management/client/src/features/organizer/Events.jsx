import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import Loader from '../../components/ui/Loader'
import Pagination from '../../components/ui/Pagination'
import Toast from '../../components/ui/Toast'
import { eventTypes } from '../../lib/constants'
import { duplicateEvent, getEvents, searchEvents } from './api'
import EventCard from './EventCard'

const statuses = ['', 'draft', 'published', 'ongoing', 'completed', 'cancelled', 'archived']
const categories = ['', ...eventTypes.map(([value]) => value)]

function Events() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const [searchInput, setSearchInput] = useState(searchParams.get('q') || '')
  const [toast, setToast] = useState(() => location.state?.toast || '')
  const queryString = searchParams.toString()

  const duplicateMutation = useMutation({
    mutationFn: (id) => duplicateEvent(id),
    onSuccess: (response) => {
      setToast(response.data.message || 'Event duplicated as a draft.')
      queryClient.invalidateQueries({ queryKey: ['organizer-events'] })
    },
    onError: (err) => {
      setToast(err.response?.data?.message || 'Unable to duplicate event.')
    },
  })

  useEffect(() => {
    const timer = setTimeout(() => {
      const nextParams = new URLSearchParams(searchParams)
      if (searchInput.trim()) nextParams.set('q', searchInput.trim())
      else nextParams.delete('q')
      nextParams.set('page', '1')
      if (nextParams.toString() !== queryString) setSearchParams(nextParams)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchInput, queryString, searchParams, setSearchParams])

  const params = Object.fromEntries(searchParams.entries())
  const eventsQuery = useQuery({
    queryKey: ['organizer-events', queryString],
    queryFn: async () =>
      (params.q ? await searchEvents(params) : await getEvents(params)).data,
    placeholderData: keepPreviousData,
  })

  const events = eventsQuery.data?.data || []
  const pagination = eventsQuery.data?.pagination || {
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  }
  const loading = eventsQuery.isLoading
  const errorToast = eventsQuery.error?.response?.data?.message || ''

  function updateFilter(name, value) {
    const nextParams = new URLSearchParams(searchParams)
    if (value) nextParams.set(name, value)
    else nextParams.delete(name)
    nextParams.set('page', '1')
    setSearchParams(nextParams)
  }

  function changePage(page) {
    updateFilter('page', String(page))
  }

  return (
    <main className="page-shell events-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Planning</p>
          <h1>Events</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link className="button secondary-button" to="/scanner">
            QR Scanner
          </Link>
          <Link className="button secondary-button" to="/organizer/coupons">
            Coupons
          </Link>
          <Link className="button secondary-button" to="/organizer/staff">
            Gate Staff
          </Link>
          <Link className="button" to="/events/new">
            Create event
          </Link>
        </div>
      </div>
      <section className="event-toolbar" aria-label="Event filters">
        <input
          aria-label="Search events"
          placeholder="Search events..."
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <select
          aria-label="Filter by status"
          value={searchParams.get('status') || ''}
          onChange={(event) => updateFilter('status', event.target.value)}
        >
          {statuses.map((status) => (
            <option key={status} value={status}>
              {status || 'All statuses'}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          value={searchParams.get('category') || ''}
          onChange={(event) => updateFilter('category', event.target.value)}
        >
          {categories.map((category) => (
            <option key={category} value={category}>
              {category || 'All categories'}
            </option>
          ))}
        </select>
        <input
          aria-label="Filter from date"
          type="datetime-local"
          value={searchParams.get('from') || ''}
          onChange={(event) => updateFilter('from', event.target.value)}
        />
        <input
          aria-label="Filter to date"
          type="datetime-local"
          value={searchParams.get('to') || ''}
          onChange={(event) => updateFilter('to', event.target.value)}
        />
        <select
          aria-label="Sort events"
          value={searchParams.get('sort') || '-createdAt'}
          onChange={(event) => updateFilter('sort', event.target.value)}
        >
          <option value="-createdAt">Newest</option>
          <option value="startDate">Soonest</option>
          <option value="-startDate">Latest date</option>
          <option value="title">Title A-Z</option>
        </select>
      </section>
      {(toast || errorToast) && (
        <Toast message={toast || errorToast} tone={errorToast ? 'error' : 'success'} />
      )}
      {loading ? (
        <div className="event-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <div className="skeleton-card" key={index}>
              <Loader />
            </div>
          ))}
        </div>
      ) : events.length ? (
        <div className="event-grid">
          {events.map((event) => (
            <EventCard
              key={event._id}
              event={event}
              onDuplicate={(eventId) => duplicateMutation.mutate(eventId)}
              duplicating={duplicateMutation.isPending && duplicateMutation.variables === event._id}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <h2>No events found</h2>
          <p>Try changing the filters or create your first event.</p>
          <Link className="button" to="/events/new">
            Create event
          </Link>
        </div>
      )}
      {!loading && events.length > 0 && (
        <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={changePage} />
      )}
    </main>
  )
}

export default Events
