import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBooksQuery, useDashboardQuery } from './lib/queries'
import { useUpdateWeeklyGoal } from './lib/useDashboardMutations'
import { useMarkNext, useTrackerMutations } from './lib/useTrackerMutations'
import { FlameIcon, CalendarIcon, CategoryIcon, PencilIcon, BookOpenIcon, SwapIcon, ArrowRightIcon } from './components/Icons'
import Skeleton from './components/Skeleton'
import ActivityHeatmap from './components/ActivityHeatmap'
import DashboardEntryRow from './components/DashboardEntryRow'
import MarkReadButton from './components/MarkReadButton'
import LeafDivider from './components/LeafDivider'
import LeafSectionLabel from './components/LeafSectionLabel'
import LeafMarginaliaItem from './components/LeafMarginaliaItem'
import NavBar from './components/NavBar'
import SignInNudge from './components/SignInNudge'
import ReadingRhythm from './components/ReadingRhythm'
import { useTooltip } from './lib/useTooltip'
import { parseLocalDate } from './lib/historyLogic'
import { TOTAL_CHAPTERS, TOTAL_BOOKS, bestRead, calculateOverallProgress, calculateProgress, nextChapter, percent, type Book } from './lib/trackerLogic'
import { CATEGORY_ORDER, CLOTH, GILT } from './lib/volumesTokens'
import { leafSurfaceStyle } from './lib/leafSurface'

const primaryText = 'var(--color-ink)'
const dimText = 'rgba(35,31,26,0.55)'
const trackBg = 'rgba(35,31,26,0.1)'

const progressLabelStyle: CSSProperties = { margin: '14px 0 0', fontSize: 12, letterSpacing: '0.14em', color: 'rgba(35,31,26,0.72)' }

// The Old/New Testament rows aren't a "volume" with a single cloth colour of their own —
// they lean on the leaf's other two accents instead: the red rule for the Old Testament,
// gilt for the New.
const TESTAMENT_RULE: Record<string, string> = {
  'Old Testament': 'var(--color-leaf-red)',
  'New Testament': GILT,
}

// There's no single volume backing the whole Dashboard, so the leaf's ornamental top edge
// is gilt rather than a cloth colour.
const LEAF_STYLE: CSSProperties = {
  padding: 'clamp(24px, 4vw, 52px)',
  ...leafSurfaceStyle(GILT),
}

function sumChapters(books: Book[]): number {
  return books.reduce((s, b) => s + b.num_chapters, 0)
}

function getGreeting(): string {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

function formatDate(): string {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

// Finishing a book from Continue Reading: the row holds its gilt "Complete" state, then
// fades (the `row-retire` keyframe; reduced motion skips the fade) and frees its slot.
const COMPLETE_HOLD_MS = 1200
const COMPLETE_FADE_MS = 400

function byMostRecent(a: Book, b: Book): number {
  if (!a.last_read_at && !b.last_read_at) return 0
  if (!a.last_read_at) return 1
  if (!b.last_read_at) return -1
  return b.last_read_at.localeCompare(a.last_read_at)
}

const fadeUp = (delay: number): CSSProperties => ({
  animation: 'fade-slide-up 0.5s ease-out both',
  animationDelay: `${delay}ms`,
})

export default function Dashboard() {
  const navigate = useNavigate()

  const { data: books = [], isLoading: booksLoading, isError: booksError, refetch: refetchBooks } = useBooksQuery()
  const { data: dashboard, isLoading: dashboardLoading, isError: dashboardError, refetch: refetchDashboard } = useDashboardQuery()
  const { save: saveWeeklyGoal } = useUpdateWeeklyGoal()
  const { submit } = useTrackerMutations()
  const { markNext, markingBooks, markError } = useMarkNext(submit)
  // Books whose final chapter was just marked here, kept on Continue Reading until they fade.
  const [finishing, setFinishing] = useState<string[]>([])

  // Continue Reading is the one list ordered by most recent read, so a mark reorders it.
  // FLIP: after each commit, every row that moved slides from where it was, and a row
  // newly in the top three fades in. offsetTop ignores transforms, so a re-render
  // mid-slide doesn't restart it. The list is `position: relative` to be the offsetParent.
  const continueListRef = useRef<HTMLDivElement>(null)
  const rowTops = useRef<Map<string, number> | null>(null)
  useLayoutEffect(() => {
    const rows = [...(continueListRef.current?.querySelectorAll<HTMLElement>('[data-continue-row]') ?? [])]
    const previous = rowTops.current
    rowTops.current = new Map(rows.map(el => [el.dataset.continueRow!, el.offsetTop]))
    // Nothing to move from on the first rows painted (they get the leaf's fade-up), and
    // reduced motion gets no movement at all.
    if (!previous?.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const el of rows) {
      const before = previous.get(el.dataset.continueRow!)
      if (before === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' })
      else if (before !== el.offsetTop) el.animate([{ transform: `translateY(${before - el.offsetTop}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.16,1,0.3,1)' })
    }
  })
  const isInitialLoading = booksLoading || dashboardLoading
  const isError = booksError || dashboardError

  const [showRemaining, setShowRemaining] = useState(false)
  const [editingGoal, setEditingGoal] = useState(false)
  const [goalInput, setGoalInput] = useState('')
  const [goalError, setGoalError] = useState<string | null>(null)
  const editGoalTooltip = useTooltip('Edit goal')

  const stats = dashboard?.stats ?? null
  const streakStart = stats?.current_streak_start ? parseLocalDate(stats.current_streak_start) : null
  const streakTooltip = useTooltip(streakStart && `Since ${streakStart.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
    year: streakStart.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  })}`)
  const activity = dashboard?.activity ?? null
  const user = dashboard?.user ?? null

  const weeklyGoal = dashboard?.weekly_goal ?? 7

  const { totalRead } = useMemo(() => calculateOverallProgress(books), [books])
  const booksComplete = useMemo(() => books.filter(b => bestRead(b) >= b.num_chapters).length, [books])
  const hasAnyProgress = !isInitialLoading && totalRead > 0

  const startEditingGoal = () => { setGoalInput(String(weeklyGoal)); setGoalError(null); setEditingGoal(true) }
  const cancelEditingGoal = () => { setGoalError(null); setEditingGoal(false) }
  const saveGoal = async (val: string) => {
    const n = parseInt(val, 10)
    if (isNaN(n) || n <= 0 || n > 200) {
      setGoalError('Enter a number between 1 and 200.')
      return
    }
    setGoalError(null)
    setEditingGoal(false)
    // The mutation writes the new goal into the dashboard cache before the request
    // goes out and rolls it back itself on failure, so there's nothing to undo here.
    const saved = await saveWeeklyGoal(n)
    if (!saved) setGoalError("Couldn't save your goal — please try again.")
  }

  const inProgressBooks = useMemo(() => books
    .filter(b => b.chapters_read > 0 && b.chapters_read < b.num_chapters)
    .sort(byMostRecent), [books])
  const continueBooks = useMemo(() => books
    .filter(b => inProgressBooks.includes(b) || finishing.includes(b.name))
    .sort(byMostRecent)
    .slice(0, 3), [books, inProgressBooks, finishing])

  const markFromContinue = async (book: Book) => {
    const finishes = book.chapters_read === book.num_chapters - 1
    if (!finishes) { void markNext(book); return }
    const leave = () => setFinishing(f => f.filter(n => n !== book.name))
    setFinishing(f => [...f, book.name])
    // The hold starts at the tap, since the bar fills optimistically. A failed save rolls
    // the book back to in progress, so drop it from `finishing` at once or it would fade.
    const timer = window.setTimeout(leave, COMPLETE_HOLD_MS + COMPLETE_FADE_MS)
    if (!(await markNext(book))) { window.clearTimeout(timer); leave() }
  }

  const otRead = useMemo(() => books.filter(b => b.testament === 'Old Testament').reduce((s, b) => s + bestRead(b), 0), [books])
  const ntRead = useMemo(() => books.filter(b => b.testament === 'New Testament').reduce((s, b) => s + bestRead(b), 0), [books])
  const otTotal = useMemo(() => sumChapters(books.filter(b => b.testament === 'Old Testament')), [books])
  const ntTotal = useMemo(() => sumChapters(books.filter(b => b.testament === 'New Testament')), [books])

  const categoryProgress = useMemo(() => CATEGORY_ORDER.map(cat => {
    const booksInCategory = books.filter(b => b.category === cat)
    const catRead = booksInCategory.reduce((s, b) => s + bestRead(b), 0)
    const total = sumChapters(booksInCategory)
    return { cat, read: catRead, total, pct: total > 0 ? catRead / total : 0 }
  }), [books])

  const weekChapters = stats?.chapters_this_week ?? 0
  const atGoal = weekChapters >= weeklyGoal

  const firstName = user?.name?.split(' ')[0] ?? 'friend'

  return (
    <div className="min-h-screen pb-20 md:pb-0" style={{ background: 'var(--color-shelf)' }}>
      <NavBar pictureUrl={user?.picture_url} userName={user?.name} />
      <SignInNudge />

      {isError ? (
        <div className="max-w-3xl mx-auto w-full px-4 py-8 md:py-14">
          <section aria-label="Dashboard unavailable" style={LEAF_STYLE}>
            <p className="text-sm text-center" style={{ color: dimText }}>
              Could not load your dashboard.
            </p>
            <div className="flex justify-center mt-4">
              <button
                onClick={() => { refetchBooks(); refetchDashboard() }}
                className="text-xs font-semibold uppercase px-4 py-2 rounded-lg transition-colors"
                style={{ letterSpacing: '0.08em', color: 'var(--color-gilt)', border: '1px solid rgba(210,166,63,0.4)' }}
              >
                Try again
              </button>
            </div>
          </section>
        </div>
      ) : (
      <div className="max-w-3xl mx-auto w-full px-4 py-8 md:py-14">
        <section aria-label="Today's record" style={LEAF_STYLE}>

          {/* Head */}
          <div id="tour-dash-header" style={{ textAlign: 'center', marginBottom: 8 }}>
            <p className="vol-num" style={{ margin: 0, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: dimText, ...fadeUp(0) }}>
              {formatDate()}
            </p>
            <h1 className="slab" style={{ margin: '10px 0 0', fontSize: 'clamp(24px, 4vw, 38px)', color: primaryText, ...fadeUp(40) }}>
              {getGreeting()}, {firstName}.
            </h1>
            <div aria-hidden style={{ margin: '16px auto 0', width: 'min(320px, 55%)', ...fadeUp(70) }}>
              <div style={{ height: 2, background: 'var(--color-leaf-red)' }} />
              <div style={{ height: 1, marginTop: 3, background: 'var(--color-leaf-red)' }} />
            </div>
            {isInitialLoading ? (
              <div className="flex justify-center mt-4"><Skeleton className="h-4 w-72 max-w-full" /></div>
            ) : (
              hasAnyProgress ? (
                <button
                  type="button"
                  onClick={() => setShowRemaining(v => !v)}
                  className="transition-colors hover:opacity-80"
                  aria-label="Toggle between chapters/books complete and remaining"
                  style={{ ...progressLabelStyle, background: 'transparent', border: 'none', font: 'inherit', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, ...fadeUp(100) }}
                >
                  {showRemaining
                    ? `${(TOTAL_CHAPTERS - totalRead).toLocaleString()} of ${TOTAL_CHAPTERS.toLocaleString()} chapters left · ${TOTAL_BOOKS - booksComplete} of ${TOTAL_BOOKS} books left · ${percent(TOTAL_CHAPTERS - totalRead, TOTAL_CHAPTERS)}% left`
                    : `${totalRead.toLocaleString()} of ${TOTAL_CHAPTERS.toLocaleString()} chapters · ${booksComplete} of ${TOTAL_BOOKS} books · ${percent(totalRead, TOTAL_CHAPTERS)}%`}
                  <span style={{ display: 'inline-flex', opacity: 0.55, transform: showRemaining ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease, opacity 0.15s ease' }}>
                    <SwapIcon size={14} />
                  </span>
                </button>
              ) : (
                <p className="vol-num" style={{ ...progressLabelStyle, ...fadeUp(100) }}>
                  Nothing logged yet — open the Tracker to begin your first volume.
                </p>
              )
            )}
          </div>

          <LeafDivider />

          {/* Marginalia: streak, today, weekly goal */}
          <div className="flex flex-col md:flex-row" style={fadeUp(130)}>
            <LeafMarginaliaItem
              first
              icon={<FlameIcon size={17} />}
              label="Streak"
              value={isInitialLoading ? undefined : (
                <span onMouseEnter={streakTooltip.onMouseEnter} onMouseLeave={streakTooltip.onMouseLeave} style={streakStart ? { cursor: 'help' } : undefined}>
                  {stats?.current_streak ?? 0}d{streakTooltip.tooltip}
                </span>
              )}
            >
              {isInitialLoading ? <Skeleton className="h-7 w-14 mt-1.5" /> : undefined}
            </LeafMarginaliaItem>
            <LeafMarginaliaItem
              icon={<CalendarIcon size={17} />}
              label="Today"
              value={isInitialLoading ? undefined : `${stats?.chapters_today ?? 0} ch.`}
            >
              {isInitialLoading ? <Skeleton className="h-7 w-14 mt-1.5" /> : undefined}
            </LeafMarginaliaItem>

            <LeafMarginaliaItem
              id="tour-dash-weekly-goal"
              flexGrow={1.4}
              label={
                <span className="flex items-center gap-1.5">
                  Weekly Goal
                  {!editingGoal && !isInitialLoading && (
                    <>
                      <button
                        onClick={startEditingGoal}
                        onMouseEnter={editGoalTooltip.onMouseEnter}
                        onMouseLeave={editGoalTooltip.onMouseLeave}
                        className="p-0.5 rounded-md transition-colors"
                        style={{ color: dimText }}
                        aria-label="Edit weekly goal"
                      >
                        <PencilIcon size={14} />
                      </button>
                      {editGoalTooltip.tooltip}
                    </>
                  )}
                </span>
              }
            >
              {isInitialLoading ? (
                <Skeleton className="h-7 w-24 mt-1.5" />
              ) : editingGoal ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    type="number" min={1} max={200}
                    value={goalInput}
                    onChange={e => setGoalInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') saveGoal(goalInput)
                      if (e.key === 'Escape') cancelEditingGoal()
                    }}
                    autoFocus
                    className="w-16 px-2 py-1 rounded-lg outline-none text-sm text-center"
                    style={{
                      background: 'rgba(35,31,26,0.06)',
                      border: goalError ? '1px solid rgba(158,42,34,0.6)' : '1px solid rgba(35,31,26,0.25)',
                      color: primaryText,
                    }}
                  />
                  <button
                    onClick={() => saveGoal(goalInput)}
                    className="text-xs px-2 py-1 rounded-lg font-medium transition-colors"
                    style={{ background: 'rgba(35,31,26,0.1)', color: primaryText }}
                  >
                    Save
                  </button>
                </div>
              ) : (
                <span className="slab text-2xl mt-1 tabular-nums" style={{ color: primaryText }}>
                  {weekChapters}<span className="text-sm" style={{ color: dimText }}> / {weeklyGoal}</span>
                </span>
              )}

              {goalError && (
                <p className="text-xs mt-1" style={{ color: 'var(--color-leaf-red)' }} role="alert">{goalError}</p>
              )}
              {!isInitialLoading && !editingGoal && (
                <div className="w-full max-w-[160px] mt-2">
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: trackBg }}>
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{
                        width: `${Math.min((weekChapters / weeklyGoal) * 100, 100)}%`,
                        background: atGoal ? 'linear-gradient(90deg, rgba(80,200,140,0.85), rgba(100,225,165,0.9))' : GILT,
                      }}
                    />
                  </div>
                </div>
              )}
            </LeafMarginaliaItem>
          </div>

          <LeafDivider />

          {/* Activity */}
          <div style={fadeUp(160)}>
            <LeafSectionLabel>Reading Activity</LeafSectionLabel>
            <ActivityHeatmap activity={activity ?? []} />
          </div>

          <LeafDivider />

          {/* Continue reading */}
          <div id="tour-dash-continue" style={fadeUp(190)}>
            <LeafSectionLabel>Continue Reading</LeafSectionLabel>
            {continueBooks.length > 0 ? (
              <div ref={continueListRef} style={{ position: 'relative' }}>
                {continueBooks.map(book => {
                  // Null only for a finishing book, which shows "Complete" instead.
                  const next = nextChapter(book)
                  return (
                    <div
                      key={book.name}
                      data-continue-row={book.name}
                      className={next === null ? 'row-retire' : undefined}
                      style={next === null ? { animation: `row-retire ${COMPLETE_FADE_MS}ms ease ${COMPLETE_HOLD_MS}ms forwards` } : undefined}
                    >
                      <DashboardEntryRow
                        label={book.name}
                        detail={next === null ? 'Complete' : `Ch. ${next}`}
                        trailing={`${book.chapters_read} / ${book.num_chapters}`}
                        progress={calculateProgress(book) / 100}
                        ruleColor={next === null ? GILT : CLOTH[book.category]}
                        onClick={() => navigate('/tracker', { state: { selectBook: book.name } })}
                        action={next === null ? <span style={{ width: 32, flexShrink: 0 }} /> : (
                          <MarkReadButton
                            bookName={book.name}
                            chapter={next}
                            disabled={markingBooks.includes(book.name)}
                            onMark={() => markFromContinue(book)}
                          />
                        )}
                      />
                      {markError === book.name && (
                        <p className="text-xs mt-1" style={{ color: 'var(--color-leaf-red)' }} role="alert">
                          Couldn't save — please try again.
                        </p>
                      )}
                    </div>
                  )
                })}
                <div className="flex justify-center mt-3">
                  <button
                    onClick={() => navigate('/tracker', { state: { filterStatus: 'in_progress' } })}
                    className="text-xs font-medium hover:underline"
                    style={{ color: dimText }}
                  >
                    {inProgressBooks.length > continueBooks.length
                      ? `View all ${inProgressBooks.length} currently reading`
                      : 'View all currently reading'}{' '}
                    <ArrowRightIcon size={12} className="inline align-[-1.5px]" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-6 gap-2">
                <span style={{ color: dimText }}><BookOpenIcon size={32} weight="duotone" /></span>
                <p className="text-sm text-center" style={{ color: dimText }}>Start reading to see books here</p>
                <button
                  onClick={() => navigate('/tracker')}
                  className="text-xs font-medium hover:underline mt-1"
                  style={{ color: dimText }}
                >
                  Open Tracker <ArrowRightIcon size={12} className="inline align-[-1.5px]" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <LeafDivider />

          {/* Testament breakdown */}
          <div style={fadeUp(220)}>
            <LeafSectionLabel>Testament Progress</LeafSectionLabel>
            {[
              { label: 'Old Testament', read: otRead, total: otTotal },
              { label: 'New Testament', read: ntRead, total: ntTotal },
            ].map(({ label, read, total }) => (
              <DashboardEntryRow
                key={label}
                label={label}
                trailing={`${read.toLocaleString()} / ${total.toLocaleString()} · ${percent(read, total)}%`}
                progress={total > 0 ? read / total : 0}
                ruleColor={TESTAMENT_RULE[label]}
                onClick={() => navigate('/tracker', { state: { filterTestament: label } })}
              />
            ))}
          </div>

          <LeafDivider />

          {/* Category breakdown */}
          <div style={fadeUp(250)}>
            <LeafSectionLabel>Category Progress</LeafSectionLabel>
            {categoryProgress.map(({ cat, read, total, pct }) => (
              <DashboardEntryRow
                key={cat}
                icon={<CategoryIcon category={cat} size={16} />}
                label={cat}
                trailing={`${read} / ${total} · ${percent(read, total)}%`}
                progress={pct}
                ruleColor={CLOTH[cat]}
                onClick={() => navigate('/tracker', { state: { filterCategory: cat } })}
              />
            ))}
          </div>

          <LeafDivider />

          {/* Reading Rhythm */}
          <div style={fadeUp(280)}>
            <ReadingRhythm />
          </div>
        </section>

        <footer className="text-center text-sm py-4" style={{ color: 'rgba(242,236,221,0.55)', ...fadeUp(310) }}>
          Made by Terrance Huang
        </footer>
      </div>
      )}
    </div>
  )
}
