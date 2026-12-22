import { useMemo } from 'react'
import { useInfiniteQuery, useQuery, queryOptions } from '@tanstack/react-query'
import { useAuth } from './AuthContext'
import { fetchJson, UnauthorizedError } from './api'
import { queryKeys } from './queryKeys'
import type { Book, Stats } from './trackerLogic'
import type { RhythmData } from './rhythmLogic'
import type { HistoryPage, ReadThrough } from './historyLogic'
import type { ActivityDay } from '../components/ActivityHeatmap'

/** The nav-bar slice of a user — all `/api/dashboard` embeds, and all NavBar needs. */
interface CurrentUser {
  name: string | null
  picture_url: string | null
}

/** `/auth/me` returns more than the dashboard's embedded user; Profile shows the rest. */
interface AuthUser extends CurrentUser {
  user_id: number
  email: string
}

/** The whole `/api/dashboard` payload — stats, heatmap, weekly goal and nav-bar user in one request. */
export interface DashboardData {
  stats: Stats
  activity: ActivityDay[]
  weekly_goal: number
  user: CurrentUser
}

/** One reading cycle with its aggregate progress, from `/api/cycles`. */
export interface Cycle {
  cycle_id: number
  cycle_number: number
  chapters_read: number
  total_chapters: number
  books_complete: number
}

/** fetchJson swallows failures into a result object; queries need a throw instead. */
async function getJson<T>(url: string, logout: () => void): Promise<T> {
  const result = await fetchJson<T>(url, logout)
  if (result.ok) return result.data
  if (result.unauthorized) throw new UnauthorizedError()
  throw new Error(`Failed to fetch ${url}`)
}

/** Fills in the two fields the API may omit, so consumers never guard for them. */
function normalizeBook(item: Book): Book {
  return {
    ...item,
    chapters_read_list: item.chapters_read_list || [],
    last_read_at: item.last_read_at ?? null,
  }
}

export function booksQueryOptions({ logout }: { logout: () => void }) {
  return queryOptions({
    queryKey: queryKeys.books(),
    queryFn: async (): Promise<Book[]> => {
      const books = await getJson<Book[]>('/api/books', logout)
      return books.map(normalizeBook)
    },
  })
}

// Named for the data, not the page — every page reuses these rather than
// defining queries of its own.

export function useBooksQuery() {
  const { logout } = useAuth()
  return useQuery(booksQueryOptions({ logout }))
}

export function useCurrentUserQuery() {
  const { jwt, logout } = useAuth()
  return useQuery({
    queryKey: queryKeys.currentUser(),
    queryFn: () => getJson<AuthUser>('/auth/me', logout),
    // A visitor has no account to describe; the other reads all answer signed out.
    enabled: !!jwt,
  })
}

/**
 * Minutes east of UTC, stable for the session.
 * Shared so the dashboard query and the writes that invalidate it can't key off
 * two different offsets.
 */
export function useTzOffset(): number {
  return useMemo(() => -new Date().getTimezoneOffset(), [])
}

export function useDashboardQuery() {
  const { logout } = useAuth()
  const tzOffset = useTzOffset()
  return useQuery({
    queryKey: queryKeys.dashboard(tzOffset),
    queryFn: () => getJson<DashboardData>(`/api/dashboard?tz_offset=${tzOffset}`, logout),
  })
}

export function useCyclesQuery() {
  const { logout } = useAuth()
  return useQuery({
    queryKey: queryKeys.cycles(),
    queryFn: () => getJson<Cycle[]>('/api/cycles', logout),
  })
}

/** Both time windows arrive in one payload, so the Profile toggle never refetches. */
export function useRhythmQuery() {
  const { logout } = useAuth()
  const tzOffset = useTzOffset()
  return useQuery({
    queryKey: queryKeys.rhythm(tzOffset),
    queryFn: () => getJson<RhythmData>(`/api/rhythm?tz_offset=${tzOffset}`, logout),
  })
}

/**
 * Every logged chapter by local day, a page of whole months at a time. Profile's Recent
 * Reading reads the first page of the same cache the History page pages through. `cycle` narrows it to one cycle number.
 */
export function useHistoryQuery(cycle: number | null = null) {
  const { logout } = useAuth()
  const tzOffset = useTzOffset()
  return useInfiniteQuery({
    queryKey: queryKeys.history(tzOffset, cycle),
    queryFn: ({ pageParam }) => getJson<HistoryPage>(
      `/api/history?tz_offset=${tzOffset}${pageParam ? `&before=${pageParam}` : ''}${cycle ? `&cycle=${cycle}` : ''}`, logout),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.next_before,
  })
}

/** One book's whole history, grouped by read-through. Idle until a book is chosen. */
export function useBookHistoryQuery(book: string | null) {
  const { logout } = useAuth()
  const tzOffset = useTzOffset()
  return useQuery({
    queryKey: queryKeys.bookHistory(tzOffset, book ?? ''),
    queryFn: () => getJson<{ read_throughs: ReadThrough[] }>(
      `/api/history?tz_offset=${tzOffset}&book=${encodeURIComponent(book!)}`, logout),
    enabled: !!book,
  })
}
