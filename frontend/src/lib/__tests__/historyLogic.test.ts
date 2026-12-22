import { describe, it, expect } from 'vitest'
import { bookActivity, calendarCells, formatChapters, formatDateRange, groupByMonth, parseLocalDate, shiftMonth } from '../historyLogic'

describe('formatChapters', () => {
  it('collapses runs and lists the rest', () => {
    expect(formatChapters([4, 5])).toBe('4–5')
    expect(formatChapters([1, 23])).toBe('1, 23')
    expect(formatChapters([1, 2, 3, 7, 9, 10])).toBe('1–3, 7, 9–10')
    expect(formatChapters([3])).toBe('3')
  })
})

describe('parseLocalDate', () => {
  it('lands on the named day whatever the timezone', () => {
    const d = parseLocalDate('2026-10-01')
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 9, 1])
  })
})

describe('groupByMonth', () => {
  it('puts each day under its month with that month’s totals', () => {
    const day = (date: string, chapters: number) => ({ date, chapters, books: [] })
    const months = groupByMonth([day('2026-10-22', 3), day('2026-10-01', 1), day('2026-09-30', 2)])

    expect(months.map(m => [m.label, m.chapters, m.days.length])).toEqual([
      ['October 2026', 4, 2],
      ['September 2026', 2, 1],
    ])
  })
})

describe('bookActivity', () => {
  it('merges a day split across read-throughs and runs oldest first', () => {
    expect(bookActivity([
      { cycle: 2, pass: 2, chapters: 1, days: [{ date: '2026-10-05', chapters: [1] }] },
      { cycle: 2, pass: 1, chapters: 3, days: [{ date: '2026-10-05', chapters: [3] }, { date: '2026-10-04', chapters: [1, 2] }] },
    ])).toEqual([{ logged_at: '2026-10-04', chapters: 2 }, { logged_at: '2026-10-05', chapters: 2 }])
  })
})

describe('formatDateRange', () => {
  it('shares what both ends have in common', () => {
    // ICU pads the dash with thin spaces; which ones varies by version.
    const range = (a: string, b: string) => formatDateRange(a, b).replace(/\s/g, ' ')
    expect(range('2026-12-03', '2026-12-09')).toBe('Dec 3 – 9, 2026')
    expect(range('2025-12-03', '2026-01-09')).toBe('Dec 3, 2025 – Jan 9, 2026')
    expect(range('2026-12-03', '2026-12-03')).toBe('Dec 3, 2026')
  })
})

describe('shiftMonth', () => {
  it('crosses year boundaries both ways', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2025-12', 1)).toBe('2026-01')
    expect(shiftMonth('2026-10', -2)).toBe('2026-08')
  })
})

describe('calendarCells', () => {
  it('pads to Monday and marks read days', () => {
    const cells = calendarCells('2026-10', new Map([['2026-10-15', 5]]))
    expect(cells.slice(0, 3)).toEqual([null, null, null]) // Oct 1 2026 is a Thursday
    expect(cells.length).toBe(3 + 31)
    expect(cells[3 + 14]).toEqual({ date: '2026-10-15', day: 15, chapters: 5 })
    expect(cells[3]?.chapters).toBeUndefined()
  })

  it('knows month lengths, leap Februaries included', () => {
    expect(calendarCells('2028-02', new Map()).filter(Boolean).length).toBe(29)
    expect(calendarCells('2027-02', new Map()).filter(Boolean).length).toBe(28)
    expect(calendarCells('2026-06', new Map())[0]).toEqual({ date: '2026-06-01', day: 1, chapters: undefined }) // a Monday
  })
})
