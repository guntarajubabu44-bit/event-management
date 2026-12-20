import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { indianLocations } from '../../lib/constants'
import { getTodayRangeIndia, getWeekendRangeIndia } from '../../lib/format'
import { useSeo } from '../../lib/seo'
import { PublicLayout } from '../../shared/layouts'
import { Avatar, Badge, Button, Card, EmptyState, Skeleton } from '../../shared/ui'
import { PublicEventStub } from './PublicEventStub'
import {
  getPublicCategories,
  getPublicEvents,
  getPublicOrganizers,
  getPublicSiteContent,
} from './api'

const defaultContent = {
  heroKicker: 'LIVE ACROSS INDIA',
  heroTitle: 'Find your next ticket.',
  heroSubtitle:
    'Discover concerts, workshops, comedy nights, and cultural gatherings near you—book seats with instant UPI or card confirmation.',
  announcement: '',
}

const featuredCities = [
  'Hyderabad',
  'Bengaluru',
  'Mumbai',
  'New Delhi',
  'Pune',
  'Chennai',
  'Jaipur',
  'Kolkata',
  'Goa',
]

function HomePage() {
  const { user } = useAuth()
  useSeo({
    title: 'Discover Events Across India',
    description:
      'Search concerts, workshops, comedy nights, and cultural gatherings across India with instant QR ticket stubs.',
    canonicalPath: '/',
  })
  const navigate = useNavigate()
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedCity, setSelectedCity] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [nearCityOverride, setNearCityOverride] = useState('')

  const nearCity =
    nearCityOverride || user?.location?.city || user?.city || 'Bengaluru'

  const todayRange = useMemo(() => getTodayRangeIndia(), [])
  const weekendRange = useMemo(() => getWeekendRangeIndia(), [])

  const contentQuery = useQuery({
    queryKey: ['public-site-content'],
    queryFn: async () => (await getPublicSiteContent()).data.data,
    staleTime: 60 * 1000,
  })
  const categoriesQuery = useQuery({
    queryKey: ['public-categories'],
    queryFn: async () => (await getPublicCategories()).data.data || [],
    staleTime: 5 * 60 * 1000,
  })
  const trendingQuery = useQuery({
    queryKey: ['public-events', 'home-trending'],
    queryFn: async () => (await getPublicEvents({ limit: 3, sort: 'popular' })).data.data || [],
  })
  const weekendQuery = useQuery({
    queryKey: ['public-events', 'home-weekend', weekendRange.from, weekendRange.to],
    queryFn: async () =>
      (
        await getPublicEvents({
          limit: 3,
          from: weekendRange.from,
          to: weekendRange.to,
        })
      ).data.data || [],
  })
  const nearQuery = useQuery({
    queryKey: ['public-events', 'home-near', nearCity],
    queryFn: async () =>
      (await getPublicEvents({ limit: 3, city: nearCity })).data.data || [],
  })
  const organizersQuery = useQuery({
    queryKey: ['public-organizers'],
    queryFn: async () => (await getPublicOrganizers({ limit: 6 })).data.data || [],
    staleTime: 60 * 1000,
  })

  const content = { ...defaultContent, ...(contentQuery.data || {}) }
  const categories = categoriesQuery.data || []
  const trendingEvents = useMemo(() => trendingQuery.data || [], [trendingQuery.data])
  const weekendEvents = useMemo(() => weekendQuery.data || [], [weekendQuery.data])
  const nearEvents = useMemo(() => nearQuery.data || [], [nearQuery.data])
  const featuredOrganizers = useMemo(() => organizersQuery.data || [], [organizersQuery.data])

  const allCities = useMemo(() => {
    const liveCities = [...trendingEvents, ...nearEvents].map((ev) => ev.city).filter(Boolean)
    const stateCities = Object.values(indianLocations).flat()
    return [...new Set([...featuredCities, ...liveCities, ...stateCities])].sort((a, b) =>
      a.localeCompare(b),
    )
  }, [trendingEvents, nearEvents])

  function handleSearchSubmit(e) {
    e.preventDefault()
    const params = new URLSearchParams()
    if (searchTerm.trim()) params.set('q', searchTerm.trim())
    if (selectedCity) params.set('city', selectedCity)
    if (selectedDate) {
      params.set('from', selectedDate)
      params.set('to', selectedDate)
    }
    navigate(`/events${params.toString() ? `?${params.toString()}` : ''}`)
  }

  function goToExploreWithParams(extra) {
    const params = new URLSearchParams(extra)
    if (selectedCity) params.set('city', selectedCity)
    if (searchTerm.trim()) params.set('q', searchTerm.trim())
    navigate(`/events?${params.toString()}`)
  }

  return (
    <PublicLayout>
      {content.announcement && (
        <div
          className="bg-[var(--color-marigold)] px-4 py-2 text-center text-xs font-bold tracking-wide text-[#14121A]"
          role="status"
        >
          {content.announcement}
        </div>
      )}

      {/* Hero with Keyword + City + Date Search */}
      <section className="mx-auto mt-6 max-w-6xl px-5">
        <div className="overflow-hidden rounded-[20px] border border-[var(--border-strong)] bg-[#14121A] text-[#FBF7F0] shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--color-marigold)] px-5 py-2 text-[11px] font-extrabold tracking-[0.2em] text-[#14121A] uppercase">
            <span>{content.heroKicker}</span>
            <span>INSTANT STUBS · VERIFIED ORGANIZERS</span>
          </div>

          <div className="p-6 md:p-10">
            <h1 className="font-display-wide max-w-3xl text-4xl leading-[0.98] font-extrabold tracking-tight text-[#FBF7F0] md:text-6xl">
              {content.heroTitle}
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#FBF7F0]/80 md:text-base">
              {content.heroSubtitle}
            </p>

            <form
              onSubmit={handleSearchSubmit}
              className="mt-7 grid gap-2.5 rounded-[16px] border border-white/15 bg-white/10 p-2.5 md:grid-cols-[1.4fr_1fr_0.9fr_auto]"
              aria-label="Search upcoming events"
            >
              <input
                type="search"
                aria-label="Search events by name, venue, or keyword"
                placeholder="Search concerts, comedy, workshops..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="min-w-0 rounded-[12px] bg-[#FBF7F0] px-4 py-3 text-sm font-medium text-[#14121A] placeholder:text-[#5A5568] focus-visible:outline-2 focus-visible:outline-[var(--color-marigold)]"
              />
              <select
                aria-label="Pick a city"
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="min-w-0 rounded-[12px] bg-[#FBF7F0] px-4 py-3 text-sm font-medium text-[#14121A] focus-visible:outline-2 focus-visible:outline-[var(--color-marigold)]"
              >
                <option value="">All cities in India</option>
                {allCities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Pick a date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-w-0 rounded-[12px] bg-[#FBF7F0] px-4 py-3 text-sm font-medium text-[#14121A] focus-visible:outline-2 focus-visible:outline-[var(--color-marigold)]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="lg" fullWidth>
                  Find tickets →
                </Button>
                {(searchTerm || selectedCity || selectedDate) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="w-full text-[#FBF7F0] hover:bg-white/15 md:w-auto"
                    onClick={() => {
                      setSearchTerm('')
                      setSelectedCity('')
                      setSelectedDate('')
                    }}
                  >
                    Clear search
                  </Button>
                )}
              </div>
            </form>

            {/* Quick Date Chips */}
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] font-bold tracking-widest text-[var(--color-marigold)] uppercase">
                Quick filters:
              </span>
              <button
                type="button"
                onClick={() => goToExploreWithParams(todayRange)}
                className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-[#FBF7F0] transition hover:border-[var(--color-marigold)] hover:bg-[var(--color-marigold)] hover:text-[#14121A]"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => goToExploreWithParams(weekendRange)}
                className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-[#FBF7F0] transition hover:border-[var(--color-marigold)] hover:bg-[var(--color-marigold)] hover:text-[#14121A]"
              >
                This weekend
              </button>
              <button
                type="button"
                onClick={() => goToExploreWithParams({ freeOnly: 'true' })}
                className="cursor-pointer rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-[#FBF7F0] transition hover:border-[var(--color-marigold)] hover:bg-[var(--color-marigold)] hover:text-[#14121A]"
              >
                Free events
              </button>
              <Link
                to="/explore"
                className="rounded-full border border-white/25 px-3.5 py-1.5 text-xs font-semibold text-[#FBF7F0] no-underline transition hover:border-[var(--color-marigold)]"
              >
                All upcoming
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Category Chips */}
      <section className="mx-auto mt-10 max-w-6xl px-5" aria-label="Browse by category">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.16em] text-[var(--text-muted)] uppercase">
              Categories
            </p>
            <h2 className="font-display-wide mt-1 text-2xl font-extrabold">Pick your vibe</h2>
          </div>
          <Link
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
            to="/events"
          >
            View all →
          </Link>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          {categories.map((cat) => (
            <Link
              key={cat.slug || cat._id}
              to={`/events?category=${encodeURIComponent(cat.slug)}`}
              className="rounded-[12px] border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] no-underline shadow-[var(--shadow-soft)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]"
            >
              {cat.name}
            </Link>
          ))}
        </div>
      </section>

      {/* Trending Events (TicketCard) */}
      <section className="mx-auto mt-12 max-w-6xl px-5" aria-label="Trending events">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <Badge variant="accent">Hot Tickets</Badge>
            <h2 className="font-display-wide mt-1.5 text-2xl font-extrabold md:text-3xl">
              Trending now
            </h2>
          </div>
          <Link
            to="/events?sort=popular"
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            See all trending →
          </Link>
        </div>

        <div className="mt-6">
          {trendingQuery.isLoading ? (
            <Skeleton variant="card" count={3} />
          ) : trendingEvents.length ? (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {trendingEvents.map((event) => (
                <PublicEventStub key={event._id} event={event} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No upcoming published events yet"
              description="Check back soon or browse upcoming schedules across India."
              action={
                <Link to="/events">
                  <Button>Browse events</Button>
                </Link>
              }
            />
          )}
        </div>
      </section>

      {/* This Weekend */}
      <section className="mx-auto mt-12 max-w-6xl px-5" aria-label="Events this weekend">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <Badge variant="marigold">Sat &amp; Sun · IST</Badge>
            <h2 className="font-display-wide mt-1.5 text-2xl font-extrabold md:text-3xl">
              This weekend
            </h2>
          </div>
          <Link
            to={`/events?from=${weekendRange.from}&to=${weekendRange.to}`}
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            Explore weekend plans →
          </Link>
        </div>

        <div className="mt-6">
          {weekendQuery.isLoading ? (
            <Skeleton variant="card" count={3} />
          ) : weekendEvents.length ? (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {weekendEvents.map((event) => (
                <PublicEventStub key={event._id} event={event} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No events listed for this weekend yet"
              description="Try exploring next week or switching cities below."
              action={
                <Link to="/events">
                  <Button variant="secondary">Browse upcoming dates</Button>
                </Link>
              }
            />
          )}
        </div>
      </section>

      {/* Near You */}
      <section className="mx-auto mt-12 max-w-6xl px-5" aria-label="Events near you">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <Badge variant="blue">Local Picks</Badge>
            <h2 className="font-display-wide mt-1.5 text-2xl font-extrabold md:text-3xl">
              Near you · {nearCity}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {['Bengaluru', 'Hyderabad', 'Mumbai', 'Pune'].map((cityName) => (
              <button
                key={cityName}
                type="button"
                onClick={() => setNearCityOverride(cityName)}
                className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  nearCity === cityName
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[#FFFFFF]'
                    : 'border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cityName}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6">
          {nearQuery.isLoading ? (
            <Skeleton variant="card" count={3} />
          ) : nearEvents.length ? (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {nearEvents.map((event) => (
                <PublicEventStub key={event._id} event={event} />
              ))}
            </div>
          ) : (
            <EmptyState
              title={`No upcoming events listed in ${nearCity}`}
              description="Switch your city pill above or search across all Indian cities."
              action={
                <Link to="/events">
                  <Button variant="secondary">Explore all cities</Button>
                </Link>
              }
            />
          )}
        </div>
      </section>

      {/* Featured Organizers */}
      <section className="mx-auto mt-12 max-w-6xl px-5 pb-16" aria-label="Featured organizers">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <Badge variant="success">Verified Hosts</Badge>
            <h2 className="font-display-wide mt-1.5 text-2xl font-extrabold md:text-3xl">
              Featured organizers
            </h2>
          </div>
          <Link
            to="/register"
            className="text-xs font-bold text-[var(--color-accent)] no-underline hover:underline"
          >
            Host your event →
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {organizersQuery.isLoading ? (
            <Skeleton variant="card" count={3} />
          ) : featuredOrganizers.length ? (
            featuredOrganizers.map((org) => (
              <Card key={org._id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-5">
                <div className="flex min-w-0 items-center gap-3.5">
                  <Avatar name={org.name} size="lg" status="active" />
                  <div className="min-w-0">
                    <h3 className="font-display-wide truncate text-base font-bold text-[var(--text-primary)]">
                      {org.name}
                    </h3>
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      {org.cities?.length ? org.cities.join(', ') : org.city || 'India'}
                    </p>
                    <p className="tabular-nums mt-1 text-xs font-semibold text-[var(--color-success)]">
                      {org.upcomingEventsCount} upcoming event
                      {org.upcomingEventsCount === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <Link to={`/events?organizer=${org._id}`}>
                  <Button size="sm" variant="secondary">
                    Events
                  </Button>
                </Link>
              </Card>
            ))
          ) : (
            <Card variant="quiet" className="sm:col-span-2 lg:col-span-3">
              <p className="text-sm text-[var(--text-muted)]">
                Featured organizers appear here once approved events are live.
              </p>
            </Card>
          )}
        </div>
      </section>
    </PublicLayout>
  )
}

export default HomePage
