import type { ActivityDay } from '../components/ActivityHeatmap'

/** One local day from `/api/history`: its books in logged order, chapters ascending. */
export interface HistoryDay {
  date: string
  chapters: number
  /** `pass` is which read of the book in its cycle, 1 for the first. */
  books: { book: string; chapters: number[]; pass?: number }[]
}

export interface HistoryPage {
  days: HistoryDay[]
  /** Pass back as `before` for the next page; null once the first chapter is loaded. */
  next_before: string | null
  /** Every book read in any cycle, in Bible order. */
  books: string[]
  /** Chapters per day behind every page, oldest first. */
  activity: ActivityDay[]
}

/** One pass of one cycle through a book, from `/api/history?book=`. Days newest first. */
export interface ReadThrough {
  cycle: number
  pass: number
  chapters: number
  days: { date: string; chapters: number[] }[]
}

export interface HistoryMonth {
  key: string
  label: string
  chapters: number
  days: HistoryDay[]
}

/** Consecutive runs become ranges, the rest a list: [4, 5] → "4–5", [1, 23] → "1, 23". */
export function formatChapters(chapters: number[]): string {
  const runs: string[] = []
  for (let i = 0; i < chapters.length; i++) {
    const start = chapters[i]
    while (chapters[i + 1] === chapters[i] + 1) i++
    runs.push(start === chapters[i] ? `${start}` : `${start}–${chapters[i]}`)
  }
  return runs.join(', ')
}

/** A `YYYY-MM-DD` as that local calendar day — `new Date(iso)` would read it as UTC midnight. */
export function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Newest-first days under their month. Pages are whole months, so no month splits across two. */
export function groupByMonth(days: HistoryDay[]): HistoryMonth[] {
  const months: HistoryMonth[] = []
  for (const day of days) {
    const key = day.date.slice(0, 7)
    let month = months.at(-1)
    if (month?.key !== key) {
      month = {
        key,
        label: parseLocalDate(day.date).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
        chapters: 0,
        days: [],
      }
      months.push(month)
    }
    month.chapters += day.chapters
    month.days.push(day)
  }
  return months
}

/** A book's chapters per day across its read-throughs, oldest first like `HistoryPage.activity`. */
export function bookActivity(readThroughs: ReadThrough[]): ActivityDay[] {
  const byDay = new Map<string, number>()
  for (const { date, chapters } of readThroughs.flatMap(r => r.days)) {
    byDay.set(date, (byDay.get(date) ?? 0) + chapters.length)
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([logged_at, chapters]) => ({ logged_at, chapters }))
}

/** "Dec 3 – 9, 2026", or just the one date when both ends match. */
export function formatDateRange(first: string, last: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .formatRange(parseLocalDate(first), parseLocalDate(last))
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** `YYYY-MM` moved by `delta` months: ('2026-01', -1) → '2025-12'. */
export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** One calendar cell: a blank before the 1st, or a day carrying its chapter count if read. */
export type CalendarCell = { date: string; day: number; chapters?: number } | null

/** A month's cells for a Monday-first grid, leading blanks included. */
export function calendarCells(key: string, readDays: Map<string, number>): CalendarCell[] {
  const [y, m] = key.split('-').map(Number)
  const blanks = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const length = new Date(y, m, 0).getDate()
  const cells: CalendarCell[] = Array(blanks).fill(null)
  for (let day = 1; day <= length; day++) {
    const date = `${key}-${String(day).padStart(2, '0')}`
    cells.push({ date, day, chapters: readDays.get(date) })
  }
  return cells
}
