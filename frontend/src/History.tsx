import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import NavBar from './components/NavBar'
import HistoryCalendar from './components/HistoryCalendar'
import { BookDayRow, HistoryDayRow, HistoryEmpty, HistoryError, HistorySkeleton } from './components/HistoryDays'
import { useBookHistoryQuery, useCurrentUserQuery, useCyclesQuery, useHistoryQuery } from './lib/queries'
import { bookActivity, formatDateRange, groupByMonth, parseLocalDate, plural } from './lib/historyLogic'
import { leafSurfaceStyle } from './lib/leafSurface'
import { GILT } from './lib/volumesTokens'

const dimText = 'rgba(35,31,26,0.7)'
// How far the window can scroll from a picked day before the selection lets go.
const CLEAR_DISTANCE = 220
// 16px text, or iPhones zoom the page when the dropdown opens.
const selectStyle = { minHeight: 36, minWidth: 0, padding: '0 8px', fontSize: 16, color: 'var(--color-ink)', background: 'transparent', border: '1px solid rgba(35,31,26,0.2)' } as const
const leafPad = 'clamp(24px, 4vw, 52px)'

export default function History() {
  const { data: user } = useCurrentUserQuery()
  // `?book=` and `?cycle=` narrow the page, alone or together.
  const [params, setParams] = useSearchParams()
  const book = params.get('book') || null
  const cycle = Number.parseInt(params.get('cycle') ?? '', 10) || null
  const location = useLocation()
  const navigate = useNavigate()
  const fromTracker = !!(location.state as { fromTracker?: boolean } | null)?.fromTracker
  const bookHistory = useBookHistoryQuery(book)
  const { data, isPending, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = useHistoryQuery(cycle)
  // The whole history names the books on offer, so the list holds still while a cycle loads.
  const { data: allHistory } = useHistoryQuery()
  const { data: cycles = [] } = useCyclesQuery()
  const readThroughs = (bookHistory.data?.read_throughs ?? []).filter(r => !cycle || r.cycle === cycle)
  const activity = book ? bookActivity(readThroughs) : data?.pages[0].activity ?? []
  const totalChapters = activity.reduce((n, a) => n + a.chapters, 0)
  const readBooks = allHistory?.pages[0].books ?? []
  const months = data ? groupByMonth(data.pages.flatMap(p => p.days)) : []

  // The picked day, how far the reader has scrolled off it (0–1), and a tick so
  // picking the same day again scrolls back to it.
  const [sel, setSel] = useState<string | null>(null)
  const [fade, setFade] = useState(0)
  const [jump, setJump] = useState(0)
  const dim = 0.3 + 0.7 * fade
  const headRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)

  // The title and date pill stick just under the nav bar, so × and the calendar stay in reach.
  // Once stuck, its top edge is pinned 1px inside the observer's inset, so it reads as not fully visible.
  // Compare with that same 1px of slack: at fractional device pixel ratios (Android) the stuck top lands a hair past nav.
  useLayoutEffect(() => {
    const head = headRef.current!
    const nav = document.querySelector('header')?.offsetHeight ?? 0
    head.style.top = `${nav}px`
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(entry.intersectionRatio < 1 && entry.boundingClientRect.top <= nav + 1),
      { rootMargin: `${-nav - 1}px 0px 0px 0px`, threshold: 1 },
    )
    observer.observe(head)
    return () => observer.disconnect()
  }, [])

  function choose(filter: 'book' | 'cycle', value: string) {
    setSel(null)
    const next = new URLSearchParams(params)
    if (value) next.set(filter, value)
    else next.delete(filter)
    // Replaced, not pushed, so Back leaves the page rather than stepping through filters.
    setParams(next, { replace: true, state: location.state })
  }

  async function pick(date: string) {
    // A single book is loaded whole. Otherwise pages are whole months, newest first: keep loading until the oldest loaded day reaches the pick.
    let result = { data, hasNextPage, isFetchNextPageError: false }
    while (!book && result.hasNextPage && !result.isFetchNextPageError && (result.data?.pages.at(-1)?.days.at(-1)?.date ?? '') > date) {
      result = await fetchNextPage()
    }
    setFade(0)
    setSel(date)
    setJump(j => j + 1)
  }

  // Bring the picked day to just under the sticky nav bar and title, or as high as the page allows,
  // then fade the dimming out as the reader scrolls away and clear it at CLEAR_DISTANCE.
  useLayoutEffect(() => {
    if (!sel) return
    const row = document.querySelector(`[data-day="${sel}"]`)
    if (!row) return
    const head = headRef.current!
    const covered = parseFloat(head.style.top) + head.offsetHeight
    const max = document.documentElement.scrollHeight - window.innerHeight
    const target = Math.max(0, Math.min(row.getBoundingClientRect().top + window.scrollY - covered - 8, max))
    window.scrollTo({ top: target, behavior: 'smooth' })

    // While the smooth scroll runs, scroll events are ours; it's settled after 150ms of quiet.
    let anchor = target
    let settling = true
    let timer = setTimeout(settle, 150)
    function settle() {
      settling = false
      anchor = window.scrollY
    }
    // ponytail: re-renders the list every scroll frame while a day is picked; rAF-throttle if it janks
    function onScroll() {
      if (settling) {
        clearTimeout(timer)
        timer = setTimeout(settle, 150)
        return
      }
      const dist = Math.abs(window.scrollY - anchor)
      if (dist >= CLEAR_DISTANCE) setSel(null)
      else setFade(dist / CLEAR_DISTANCE)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      clearTimeout(timer)
      window.removeEventListener('scroll', onScroll)
    }
  }, [sel, jump])

  useEffect(() => {
    if (!sel) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel])

  // While a day is picked, everything but it and its own heading dims.
  const headingStyle = (holdsPick: boolean): CSSProperties => ({
    display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 12px', paddingBottom: 6, borderBottom: '2px solid var(--color-ink)',
    transition: 'opacity 0.2s', opacity: !sel || holdsPick ? 1 : dim,
  })
  const rowStyle = (date: string): CSSProperties => ({
    padding: '12px 8px', margin: '0 -8px', borderRadius: 4, transition: 'opacity 0.2s, background 0.2s',
    opacity: !sel || date === sel ? 1 : dim,
    background: date === sel ? 'rgba(210,166,63,0.2)' : 'transparent',
  })

  return (
    <div className="min-h-screen pb-20 md:pb-0" style={{ background: 'var(--color-shelf)' }}>
      <NavBar pictureUrl={user?.picture_url} userName={user?.name} />

      <div className="max-w-3xl mx-auto w-full px-4 py-4 md:py-10">
        <Link
          to={fromTracker ? '/tracker' : '/profile'}
          // Going back, rather than to a fresh Tracker, reopens the book it was left on.
          onClick={e => { if (fromTracker) { e.preventDefault(); navigate(-1) } }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold"
          style={{ minHeight: 44, color: 'rgba(242,236,221,0.85)' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          {fromTracker ? 'Tracker' : 'Profile'}
        </Link>

        <section aria-label="Reading history" style={{ position: 'relative', marginTop: 4, padding: leafPad, ...leafSurfaceStyle(GILT) }}>
          <div
            ref={headRef}
            style={{
              position: 'sticky', zIndex: 10, margin: `-16px calc(-1 * ${leafPad}) 0`, padding: `16px ${leafPad} 0`,
              // Unstuck it shows the leaf through; stuck it needs its own paper to cover the rows.
              background: stuck ? 'repeating-linear-gradient(0deg, rgba(35,31,26,0.032) 0 1px, transparent 1px 4px), var(--color-leaf)' : 'transparent',
              boxShadow: stuck ? '0 10px 12px -10px rgba(35,31,26,0.35)' : 'none',
            }}
          >
            <div className="flex justify-between items-start gap-3">
              <div>
                <h1 className="slab" style={{ margin: 0, fontSize: 24 }}>Reading History</h1>
                {totalChapters > 0 && (
                  <p style={{ margin: '6px 0 0', fontSize: 13, color: dimText }}>
                    {plural(totalChapters, 'chapter')} across {plural(activity.length, 'day')}
                  </p>
                )}
              </div>
              {activity.length > 0 && <HistoryCalendar activity={activity} selected={sel} onPick={pick} />}
            </div>

            {/* Height is held even when empty, so picking a day never shifts the list under the scroll. */}
            <div className="flex items-center gap-2" style={{ minHeight: 52 }}>
              {(readBooks.length > 0 || book) && (
                <select
                  aria-label="Book"
                  value={book ?? ''}
                  onChange={e => choose('book', e.target.value)}
                  className="rounded-lg"
                  style={selectStyle}
                >
                  <option value="">All books</option>
                  {/* An unread book can be open too, from its pass in the Tracker. */}
                  {book && !readBooks.includes(book) && <option value={book}>{book}</option>}
                  {readBooks.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
              )}
              {(cycles.length > 1 || cycle) && (
                <select
                  aria-label="Cycle"
                  value={cycle ?? ''}
                  onChange={e => choose('cycle', e.target.value)}
                  className="rounded-lg"
                  style={selectStyle}
                >
                  <option value="">All cycles</option>
                  {cycle && !cycles.some(c => c.cycle_number === cycle) && <option value={cycle}>Cycle {cycle}</option>}
                  {cycles.map(c => c.cycle_number).sort((a, b) => b - a).map(n => <option key={n} value={n}>Cycle {n}</option>)}
                </select>
              )}
              {sel && (
                <span className="inline-flex items-center rounded-full shrink-0 whitespace-nowrap" style={{ gap: 2, paddingLeft: 10, background: 'rgba(210,166,63,0.22)', fontSize: 12, fontWeight: 600 }}>
                  {parseLocalDate(sel).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  <button type="button" onClick={() => setSel(null)} aria-label="Clear date" className="flex items-center justify-center" style={{ width: 28, height: 28, color: 'var(--color-ink)' }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </span>
              )}
            </div>
          </div>

          {book ? (
            !bookHistory.data ? (
              <div style={{ marginTop: 12 }}>
                {bookHistory.isPending ? <HistorySkeleton rows={6} /> : <HistoryError onRetry={() => bookHistory.refetch()} />}
              </div>
            ) : readThroughs.length === 0 ? (
              <div style={{ marginTop: 12 }}><HistoryEmpty book={book} cycle={cycle} /></div>
            ) : (
              readThroughs.map((r, i) => (
                <div key={`${r.cycle}-${r.pass}`} style={{ marginTop: i === 0 ? 12 : 24 }}>
                  <div style={headingStyle(r.days.some(d => d.date === sel))}>
                    <h2 className="slab" style={{ margin: 0, fontSize: 16, whiteSpace: 'nowrap' }}>Cycle {r.cycle} · Pass {r.pass}</h2>
                    <span style={{ fontSize: 12, color: dimText, whiteSpace: 'nowrap' }}>
                      {formatDateRange(r.days.at(-1)!.date, r.days[0].date)} · {r.chapters} ch
                    </span>
                  </div>
                  {r.days.map(d => <BookDayRow key={d.date} day={d} style={rowStyle(d.date)} />)}
                </div>
              ))
            )
          ) : !data ? (
            <div style={{ marginTop: 12 }}>
              {isPending ? <HistorySkeleton rows={6} /> : <HistoryError onRetry={() => refetch()} />}
            </div>
          ) : months.length === 0 ? (
            <div style={{ marginTop: 12 }}><HistoryEmpty cycle={cycle} /></div>
          ) : (
            <>
              {months.map((m, i) => (
                <div key={m.key} style={{ marginTop: i === 0 ? 12 : 24 }}>
                  <div style={headingStyle(!!sel?.startsWith(m.key))}>
                    <h2 className="slab" style={{ margin: 0, fontSize: 16 }}>{m.label}</h2>
                    <span style={{ fontSize: 12, color: dimText }}>{m.chapters} ch · {plural(m.days.length, 'day')}</span>
                  </div>
                  {m.days.map(d => <HistoryDayRow key={d.date} day={d} style={rowStyle(d.date)} />)}
                </div>
              ))}

              {hasNextPage && (
                <button
                  type="button"
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="block w-full text-xs font-semibold uppercase rounded-lg transition-colors disabled:opacity-50"
                  style={{ minHeight: 44, marginTop: 22, letterSpacing: '0.08em', color: 'var(--color-ink)', border: '1px solid rgba(35,31,26,0.3)' }}
                >
                  {isFetchingNextPage ? 'Loading…' : 'Load older'}
                </button>
              )}
              {isFetchNextPageError && !isFetchingNextPage && (
                <p className="text-xs text-center mt-2" style={{ color: 'var(--color-leaf-red)' }} role="alert">
                  Couldn't load older reading — please try again.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
