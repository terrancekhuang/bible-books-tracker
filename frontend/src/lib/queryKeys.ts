// Central query-key factory — every cache key in the app is defined here, so
// mutations invalidate by calling a function rather than retyping a key array.
export const queryKeys = {
  books: () => ['books'] as const,
  currentUser: () => ['auth', 'me'] as const,
  cycles: () => ['cycles'] as const,
  // The dashboard is keyed by timezone offset, so writes invalidate by prefix to
  // catch every offset variant at once rather than guessing the active one.
  dashboardAll: () => ['dashboard'] as const,
  dashboard: (tzOffset: number) => ['dashboard', tzOffset] as const,
  // Same prefix arrangement for /api/rhythm, which groups by the reader's local weekday and hour.
  rhythmAll: () => ['rhythm'] as const,
  rhythm: (tzOffset: number) => ['rhythm', tzOffset] as const,
  // And for /api/history, which groups by the reader's local day.
  historyAll: () => ['history'] as const,
  history: (tzOffset: number, cycle: number | null = null) => ['history', tzOffset, { cycle }] as const,
  bookHistory: (tzOffset: number, book: string) => ['history', tzOffset, 'book', book] as const,
} as const
