import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Skeleton from './Skeleton'
import { formatChapters, parseLocalDate } from '../lib/historyLogic'
import type { HistoryDay, ReadThrough } from '../lib/historyLogic'
import { passLabel } from '../lib/trackerLogic'

// The pieces Profile's Recent Reading and the History page share: one day's row, and the
// loading, empty and error states each shows in that row's place.

const dimText = 'rgba(35,31,26,0.7)'
const rule = '1px solid rgba(182,169,142,0.6)'

const tagStyle = { padding: '3px 8px', borderRadius: 4, background: 'rgba(35,31,26,0.07)', fontSize: 13, fontWeight: 600 } as const

/** The row's frame: the date at left, tags in the middle, the day's chapter count at right. */
function DayRow({ date, under, chapters, style, children }: {
  date: string
  /** What sits under the day number: the weekday or month. */
  under: 'weekday' | 'month'
  chapters: number
  style?: CSSProperties
  children: ReactNode
}) {
  const d = parseLocalDate(date)
  return (
    <div data-day={date} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderBottom: rule, ...style }}>
      <div style={{ width: 40, flexShrink: 0, textAlign: 'center' }}>
        <div className="slab" style={{ fontSize: 20, lineHeight: 1 }}>{d.getDate()}</div>
        <div style={{ fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase', color: dimText, marginTop: 3 }}>
          {d.toLocaleDateString('en-US', { [under]: 'short' })}
        </div>
      </div>
      <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: 6 }}>{children}</div>
      <span style={{ fontSize: 12, color: dimText, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
        {chapters} ch
      </span>
    </div>
  )
}

/** One day of a single book's history. Its headings are read-throughs, so the row names the month. */
export function BookDayRow({ day, style }: { day: ReadThrough['days'][number]; style?: CSSProperties }) {
  return (
    <DayRow date={day.date} under="month" chapters={day.chapters.length} style={style}>
      <span style={tagStyle}>ch. {formatChapters(day.chapters)}</span>
    </DayRow>
  )
}

export function HistoryDayRow({ day, style }: { day: HistoryDay; style?: CSSProperties }) {
  return (
    <DayRow date={day.date} under="weekday" chapters={day.chapters} style={style}>
      {day.books.map(b => (
        <span key={`${b.book}-${b.pass ?? 1}`} style={tagStyle}>
          {b.book} {formatChapters(b.chapters)}
          {passLabel(b.pass) && <span style={{ fontWeight: 400, fontStyle: 'italic', color: dimText }}> · {passLabel(b.pass)}</span>}
        </span>
      ))}
    </DayRow>
  )
}

export function HistorySkeleton({ rows }: { rows: number }) {
  return (
    <div aria-busy="true" aria-label="Loading reading history">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderBottom: rule }}>
          <Skeleton className="h-9 w-10 shrink-0" />
          <Skeleton className="h-6 flex-1" />
        </div>
      ))}
    </div>
  )
}

export function HistoryEmpty({ book, cycle }: { book?: string | null; cycle?: number | null }) {
  return (
    <div className="text-center py-6">
      <p className="text-sm" style={{ color: dimText }}>No chapters {book && `of ${book} `}logged {cycle ? `in cycle ${cycle}` : 'yet'}</p>
      <Link
        to="/tracker"
        className="inline-block text-xs font-semibold uppercase mt-3 px-4 py-2 rounded-lg transition-colors"
        style={{ letterSpacing: '0.08em', color: 'var(--color-ink)', border: '1px solid rgba(35,31,26,0.3)' }}
      >
        Open the Tracker
      </Link>
    </div>
  )
}

export function HistoryError({ message = "Couldn't load your reading history.", onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div className="text-center py-6" role="alert">
      <p className="text-sm" style={{ color: dimText }}>{message}</p>
      <button
        onClick={onRetry}
        className="text-xs font-semibold uppercase mt-3 px-4 py-2 rounded-lg transition-colors"
        style={{ letterSpacing: '0.08em', color: 'var(--color-ink)', border: '1px solid rgba(35,31,26,0.3)' }}
      >
        Try again
      </button>
    </div>
  )
}
