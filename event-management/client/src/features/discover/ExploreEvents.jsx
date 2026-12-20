import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import Pagination from '../../components/ui/Pagination'
import { indianLocations } from '../../lib/constants'
import { getTodayRangeIndia, getWeekendRangeIndia } from '../../lib/format'
import { useSeo } from '../../lib/seo'
import { PublicLayout } from '../../shared/layouts'
import { Button, Checkbox, EmptyState, Input, Select, Skeleton } from '../../shared/ui'
import { PublicEventStub } from './PublicEventStub'
import {
  getPublicCategories,
  getPublicEvents,
  getSavedEvents,
  toggleSavedEvent,
} from './api'

const GUEST_SAVED_KEY = 'tickety_saved_events'

function readGuestSaved() {
  try {
    const raw = localStorage.getItem(GUEST_SAVED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function ExploreEvents({ embedded = false }) {
  const { user } = useAuth()
  useSeo({
    title: 'Browse Events',
    description:
      'Filter upcoming events across India by city, date, price, free entry, popularity, and category on Tickety.',
    canonicalPath: '/events',
  })
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [guestSavedIds, setGuestSavedIds] = useState(() => readGuestSaved())
  const urlQueryTerm = searchParams.get('q') || ''
  const [draftState, setDraftState] = useState({ base: urlQueryTerm, value: urlQueryTerm })
  const searchDraft = draftState.base === urlQueryTerm ? draftState.value : urlQueryTerm

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const clean = searchDraft.trim()
      if (clean === urlQueryTerm) return
      const next = new URLSearchParams(searchParams)
      if (clean) next.set('q', clean)
      else next.delete('q')
      next.set('page', '1')
      setSearchParams(next)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchDraft, urlQueryTerm, searchParams, setSearchParams])

  const paramsObj = Object.fromEntries(
    [...searchParams.entries()].filter(([key]) => key !== 'saved'),
  )
  const savedOnly = searchParams.get('saved') === 'true'
  const query = searchParams.toString()

  const categoriesQuery = useQuery({
    queryKey: ['public-categories'],
    queryFn: async () => (await getPublicCategories()).data.data || [],
    staleTime: 5 * 60 * 1000,
  })

  const eventsQuery = useQuery({
    queryKey: ['public-events', query],
    queryFn: async () => (await getPublicEvents(paramsObj)).data,
    placeholderData: keepPreviousData,
  })

  const savedQuery = useQuery({
    queryKey: ['saved-events', user?._id || 'guest'],
    queryFn: async () => (await getSavedEvents()).data.data,
    enabled: Boolean(user),
  })

  useEffect(() => {
    localStorage.setItem(GUEST_SAVED_KEY, JSON.stringify(guestSavedIds))
  }, [guestSavedIds])

  const saveMutation = useMutation({
    mutationFn: (publicId) => toggleSavedEvent(publicId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['saved-events'] })
    },
  })

  const categories = categoriesQuery.data || []
  const rawEvents = useMemo(() => eventsQuery.data?.data || [], [eventsQuery.data])
  const pagination = eventsQuery.data?.pagination || { page: 1, totalPages: 1, total: 0 }
  const loading = eventsQuery.isLoading
  const error = eventsQuery.error
    ? eventsQuery.error.response?.data?.message ||
      'Unable to load events. Check your connection and try again.'
    : ''

  const savedIds = useMemo(() => {
    if (user && savedQuery.data?.savedPublicIds) {
      return new Set(savedQuery.data.savedPublicIds)
    }
    return new Set(guestSavedIds)
  }, [user, savedQuery.data, guestSavedIds])

  const displayedEvents = useMemo(() => {
    if (!savedOnly) return rawEvents
    if (
      user &&
      savedQuery.data?.data?.length &&
      !searchParams.get('q') &&
      !searchParams.get('city') &&
      !searchParams.get('category')
    ) {
      return savedQuery.data.data
    }
    return rawEvents.filter((event) => savedIds.has(event.publicId))
  }, [savedOnly, rawEvents, savedIds, user, savedQuery.data, searchParams])

  const allCities = useMemo(
    () => [...new Set(Object.values(indianLocations).flat())].sort((a, b) => a.localeCompare(b)),
    [],
  )

  function updateFilter(key, value) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    next.set('page', '1')
    setSearchParams(next)
  }

  function applyDatePreset(range) {
    const next = new URLSearchParams(searchParams)
    if (range) {
      next.set('from', range.from)
      next.set('to', range.to)
    } else {
      next.delete('from')
      next.delete('to')
    }
    next.set('page', '1')
    setSearchParams(next)
  }

  function handleToggleSave(publicId) {
    if (user) {
      saveMutation.mutate(publicId)
      return
    }
    setGuestSavedIds((prev) =>
      prev.includes(publicId) ? prev.filter((id) => id !== publicId) : [...prev, publicId],
    )
  }

  function resetFilters() {
    setDraftState({ base: '', value: '' })
    setSearchParams({})
  }

  const todayRange = getTodayRangeIndia()
  const weekendRange = getWeekendRangeIndia()
  const currentFrom = searchParams.get('from') || ''
  const currentTo = searchParams.get('to') || ''
  const isToday = currentFrom === todayRange.from && currentTo === todayRange.to
  const isWeekend = currentFrom === weekendRange.from && currentTo === weekendRange.to
  const isFreeOnly =
    searchParams.get('freeOnly') === 'true' || searchParams.get('maxPrice') === '0'

  const body = (
    <section className={embedded ? 'mx-auto max-w-6xl py-2' : 'mx-auto max-w-6xl px-5 py-10'}>
      <p className="text-xs font-bold tracking-[0.18em] text-[var(--text-muted)] uppercase">
        Discover across India
      </p>
        <h1 className="font-display-wide mt-2 text-4xl font-extrabold tracking-tight md:text-5xl">
          Find your next <span className="text-[var(--color-accent)]">event stub.</span>
        </h1>
        <p className="mt-2 max-w-xl text-sm text-[var(--text-muted)]">
          Filter by city, date, price range, free entry, popularity, or category—synced directly
          with the URL.
        </p>

        {/* Quick Chips: Today, This Weekend, Free Only, Saved */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyDatePreset(isToday ? null : todayRange)}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              isToday
                ? 'bg-[#14121A] text-[var(--color-marigold)]'
                : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--color-accent)]'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => applyDatePreset(isWeekend ? null : weekendRange)}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              isWeekend
                ? 'bg-[#14121A] text-[var(--color-marigold)]'
                : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--color-accent)]'
            }`}
          >
            This weekend
          </button>
          <button
            type="button"
            onClick={() => updateFilter('freeOnly', isFreeOnly ? '' : 'true')}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              isFreeOnly
                ? 'bg-[var(--color-success)] text-[#FFFFFF]'
                : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--color-success)]'
            }`}
          >
            Free only
          </button>
          <button
            type="button"
            onClick={() => updateFilter('saved', savedOnly ? '' : 'true')}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              savedOnly
                ? 'bg-[var(--color-accent)] text-[#FFFFFF]'
                : 'border border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--color-accent)]'
            }`}
          >
            Saved events ({savedIds.size})
          </button>
          {query && (
            <button
              type="button"
              onClick={resetFilters}
              className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--color-accent)] hover:underline"
            >
              Reset all
            </button>
          )}
        </div>

        {/* URL-Synced Filters Grid */}
        <section
          className="mt-5 grid gap-3 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 shadow-[var(--shadow-soft)] sm:grid-cols-2 lg:grid-cols-5"
          aria-label="Filter public events"
        >
          <Input
            aria-label="Search events and cities"
            placeholder="Search title, venue, tags..."
            value={searchDraft}
            onChange={(event) =>
              setDraftState({ base: urlQueryTerm, value: event.target.value })
            }
          />
          <Select
            aria-label="Filter by category"
            value={searchParams.get('category') || ''}
            onChange={(event) => updateFilter('category', event.target.value)}
          >
            <option value="">All categories</option>
            {categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </Select>
          <div>
            <Input
              aria-label="Filter by city"
              list="discover-cities"
              placeholder="City, e.g. Hyderabad"
              value={searchParams.get('city') || ''}
              onChange={(event) => updateFilter('city', event.target.value)}
            />
            <datalist id="discover-cities">
              {allCities.map((city) => (
                <option key={city} value={city} />
              ))}
            </datalist>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              aria-label="Events from date"
              type="date"
              value={currentFrom}
              onChange={(event) => updateFilter('from', event.target.value)}
            />
            <Input
              aria-label="Events through date"
              type="date"
              value={currentTo}
              onChange={(event) => updateFilter('to', event.target.value)}
            />
          </div>
          <Select
            aria-label="Sort public events"
            value={searchParams.get('sort') || ''}
            onChange={(event) => updateFilter('sort', event.target.value)}
          >
            <option value="">Sort: Soonest</option>
            <option value="popular">Sort: Popular</option>
            <option value="price">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
            <option value="newest">Newly listed</option>
            <option value="date-desc">Latest dates</option>
          </Select>
          <Input
            aria-label="Filter by state"
            placeholder="State"
            value={searchParams.get('state') || ''}
            onChange={(event) => updateFilter('state', event.target.value)}
          />
          <Input
            aria-label="Minimum ticket price"
            type="number"
            min="0"
            placeholder="Min price (₹)"
            value={searchParams.get('minPrice') || ''}
            onChange={(event) => updateFilter('minPrice', event.target.value)}
          />
          <Input
            aria-label="Maximum ticket price"
            type="number"
            min="0"
            placeholder="Max price (₹)"
            value={searchParams.get('maxPrice') || ''}
            onChange={(event) => updateFilter('maxPrice', event.target.value)}
          />
          <div className="flex items-center sm:col-span-2">
            <Checkbox
              label="Seats available only"
              checked={searchParams.get('available') === 'true'}
              onChange={(event) => updateFilter('available', event.target.checked ? 'true' : '')}
            />
          </div>
        </section>

        {error && (
          <p
            className="mt-6 rounded-[12px] border border-[var(--color-danger)]/35 bg-[var(--color-danger)]/10 px-4 py-3 text-sm font-semibold text-[var(--color-danger)]"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="mt-8">
          {loading ? (
            <Skeleton variant="card" count={6} />
          ) : displayedEvents.length ? (
            <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-label="Upcoming events">
              {displayedEvents.map((event) => (
                <PublicEventStub
                  key={event._id}
                  event={event}
                  saved={savedIds.has(event.publicId)}
                  onToggleSave={handleToggleSave}
                  linkPrefix={embedded || user?.role === 'customer' ? '/customer/events' : '/public/events'}
                />
              ))}
            </section>
          ) : (
            <EmptyState
              title={savedOnly ? 'No saved events match these filters' : 'No upcoming events found'}
              description="Try clearing a filter or picking another Indian city."
              action={<Button onClick={resetFilters}>Clear filters</Button>}
            />
          )}
        </div>

        {!loading && !savedOnly && rawEvents.length > 0 && (
          <Pagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            onChange={(page) => {
              const next = new URLSearchParams(searchParams)
              next.set('page', String(page))
              setSearchParams(next)
            }}
          />
        )}
      </section>
  )

  return embedded ? body : <PublicLayout>{body}</PublicLayout>
}

export default ExploreEvents
