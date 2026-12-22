"""What a reader's logged chapters add up to: activity, stats and rhythm.

Every function here takes `(user_id, tz_offset)` and returns plain data. Callers do not
hold a cursor, a connection or a transaction — this module opens and releases its own.

`tz_offset` is minutes east of UTC (`-getTimezoneOffset()` on the client).
"""

from datetime import date, datetime, timezone, timedelta
from db import db_cursor


# The one rule every query below depends on.
#
# `logged_at` is TIMESTAMPTZ. Casting one to ::date, or running EXTRACT on it, resolves it
# in the *session* timezone first — so `tz_offset` would land on top of wherever the server
# happens to think it is, silently reshaping the heatmap, streaks and rhythm for any session
# that isn't UTC. Pinning to UTC makes the offset the only shift that applies.
#
# Interpolated rather than retyped so the rule has exactly one definition. It consumes the
# named parameter `tz`, which is why every query in this module binds by name: the fragment
# can then appear as many times as a query needs it without any positional bookkeeping.
LOCAL_TS = "((logged_at AT TIME ZONE 'UTC') + INTERVAL '1 minute' * %(tz)s)"

# Narrows chapter_progress to one of the user's cycles by number, or leaves it whole when
# `cycle` is None. Consumes the named parameters `user` and `cycle`.
IN_CYCLE = """(%(cycle)s::numeric IS NULL OR cycle_id IN (
    SELECT cycle_id FROM reading_cycles
    WHERE user_id = %(user)s AND cycle_number = %(cycle)s::numeric))"""

RECENT_WINDOW_DAYS = 90

# Rhythm-only: a burst of submissions with no gap over SESSION_GAP_SECONDS between them is
# one continuous logging session, whether that's a single request or many fired back-to-back
# (a bulk import fires lots of small requests in a few seconds, not one giant one). A session
# that totals BULK_SESSION_CHAPTERS or more is catch-up/import logging, not log-as-you-read,
# so it's excluded from rhythm — only that session, not its whole calendar day, so a real
# reading burst logged the same day still counts. Doesn't touch activity, streaks or stats:
# those should reflect everything that was actually logged.
#
# SESSION_GAP_SECONDS is 5 minutes, not 1: two submissions a couple of minutes apart still
# aren't far enough apart to have had a chapter read in between, so they're the same burst
# even if the requests themselves were seconds apart. Validated against a real account where
# a 154- and an 1824-chapter import both landed as single sessions, and a later 17+20-chapter
# pair 123 seconds apart correctly merged into one 37-chapter bulk session instead of hiding
# as two sub-threshold ones — while every other real session in that account's history (all
# well under 30 chapters, spread across dozens of days) stayed untouched by the wider window.
SESSION_GAP_SECONDS = 300
BULK_SESSION_CHAPTERS = 30

# `logged_at` is shared exactly across every row a single request inserts (one NOW() per
# statement), so grouping by it recovers each original submission. new_session flags the
# start of a run (first event, or a gap past SESSION_GAP_SECONDS); a running SUM of that flag
# turns those runs into session ids without a recursive query.
BULK_SESSION_CTE = f"""
    bulk_logged_at AS (
        SELECT logged_at FROM (
            SELECT logged_at, SUM(chapters) OVER (PARTITION BY session_id) AS session_chapters
            FROM (
                SELECT logged_at, chapters,
                       SUM(new_session) OVER (ORDER BY logged_at) AS session_id
                FROM (
                    SELECT logged_at, COUNT(*) AS chapters,
                           CASE
                               WHEN LAG(logged_at) OVER (ORDER BY logged_at) IS NULL
                                 OR logged_at - LAG(logged_at) OVER (ORDER BY logged_at)
                                      > INTERVAL '{SESSION_GAP_SECONDS} seconds'
                               THEN 1 ELSE 0
                           END AS new_session
                    FROM chapter_progress
                    WHERE user_id = %(user)s
                    GROUP BY logged_at
                ) events
            ) sessioned
        ) totals
        WHERE session_chapters >= {BULK_SESSION_CHAPTERS}
    )
"""


# ── Activity ──────────────────────────────────────────────────────────────────

def _activity(cur, user_id: int, tz_offset: int, cycle: int | None = None) -> list[dict]:
    cur.execute(f"""
        SELECT {LOCAL_TS}::date AS local_date, COUNT(*) AS chapters
        FROM chapter_progress
        WHERE user_id = %(user)s AND {IN_CYCLE}
        GROUP BY local_date
        ORDER BY local_date
    """, {'tz': tz_offset, 'user': user_id, 'cycle': cycle})
    return [
        {'logged_at': r['local_date'].isoformat(), 'chapters': r['chapters']}
        for r in cur.fetchall()
    ]


def activity(user_id: int, tz_offset: int) -> list[dict]:
    """Chapters per local day across all history — one entry per day that has any."""
    with db_cursor() as (_conn, cur):
        return _activity(cur, user_id, tz_offset)


# ── Stats ─────────────────────────────────────────────────────────────────────

def _stats(cur, user_id: int, tz_offset: int) -> dict:
    local_now = datetime.now(timezone.utc) + timedelta(minutes=tz_offset)
    local_today = local_now.date()
    today_start_utc = datetime(local_today.year, local_today.month, local_today.day,
                               tzinfo=timezone.utc) - timedelta(minutes=tz_offset)
    today_end_utc = today_start_utc + timedelta(days=1)
    week_start_date = local_today - timedelta(days=local_today.weekday())
    week_start_utc = datetime(week_start_date.year, week_start_date.month, week_start_date.day,
                              tzinfo=timezone.utc) - timedelta(minutes=tz_offset)
    seven_days_ago = datetime.now(timezone.utc) - timedelta(days=7)

    cur.execute(f"""
        SELECT
            COUNT(*) AS total_chapters,
            COUNT(DISTINCT {LOCAL_TS}::date) AS total_days,
            COUNT(*) FILTER (
                WHERE logged_at >= %(today_start)s AND logged_at < %(today_end)s
            ) AS chapters_today,
            COUNT(*) FILTER (WHERE logged_at >= %(week_start)s) AS chapters_this_week,
            COUNT(*) FILTER (WHERE logged_at >= %(seven_days_ago)s) AS chapters_last_7_days
        FROM chapter_progress
        WHERE user_id = %(user)s
    """, {
        'tz': tz_offset, 'user': user_id,
        'today_start': today_start_utc, 'today_end': today_end_utc,
        'week_start': week_start_utc, 'seven_days_ago': seven_days_ago,
    })
    agg = cur.fetchone()

    # Consecutive local days collapse to a constant when you subtract the row number from
    # the date, so grouping by that constant gives one group per streak.
    cur.execute(f"""
        WITH local_dates AS (
            SELECT DISTINCT {LOCAL_TS}::date AS read_date
            FROM chapter_progress WHERE user_id = %(user)s
        ),
        dates AS (
            SELECT read_date,
                   (read_date - (ROW_NUMBER() OVER (ORDER BY read_date) || ' days')::interval)::date AS grp
            FROM local_dates
        ),
        streaks AS (
            SELECT COUNT(*) AS length, MIN(read_date) AS first_day, MAX(read_date) AS last_day
            FROM dates GROUP BY grp
        ),
        -- Yesterday still counts: a streak is only broken once a whole day passes.
        current_streak AS (
            SELECT length, first_day FROM streaks
            WHERE last_day >= %(today)s - INTERVAL '1 day'
            ORDER BY last_day DESC LIMIT 1
        )
        SELECT
            (SELECT MAX(length) FROM streaks) AS best_streak,
            (SELECT length FROM current_streak) AS current_streak,
            (SELECT first_day FROM current_streak) AS current_streak_start
    """, {'tz': tz_offset, 'user': user_id, 'today': local_today})
    streak_row = cur.fetchone()

    # The last 7 days' chapters that moved the active cycle forward: the k-th chapter of a
    # pass counts only once k beats every earlier pass of that book. A reread of a finished
    # book counts nothing, so the finish estimate isn't sped up by it.
    cur.execute("""
        WITH pass_rows AS (
            SELECT book_id, pass_number, logged_at,
                   ROW_NUMBER() OVER (PARTITION BY book_id, pass_number
                                      ORDER BY logged_at, chapter_number) AS nth
            FROM chapter_progress
            WHERE user_id = %(user)s AND cycle_id = (
                SELECT cycle_id FROM reading_cycles WHERE user_id = %(user)s
                ORDER BY cycle_number DESC LIMIT 1)
        )
        SELECT COUNT(*) AS n FROM pass_rows r
        WHERE r.logged_at >= %(seven_days_ago)s
          AND r.nth > COALESCE((SELECT COUNT(*) FROM pass_rows e
                                WHERE e.book_id = r.book_id AND e.pass_number < r.pass_number
                                GROUP BY e.pass_number ORDER BY 1 DESC LIMIT 1), 0)
    """, {'user': user_id, 'seven_days_ago': seven_days_ago})
    progress_row = cur.fetchone()

    return {
        'total_chapters': int(agg['total_chapters']),
        'total_days': int(agg['total_days']),
        'best_streak': int(streak_row['best_streak'] or 0),
        'current_streak': int(streak_row['current_streak'] or 0),
        # The local date the current streak began (YYYY-MM-DD), or None with no streak.
        'current_streak_start': streak_row['current_streak_start'] and streak_row['current_streak_start'].isoformat(),
        'chapters_today': int(agg['chapters_today']),
        'chapters_this_week': int(agg['chapters_this_week']),
        'chapters_last_7_days': int(agg['chapters_last_7_days']),
        'progress_chapters_last_7_days': int(progress_row['n']),
    }


def stats(user_id: int, tz_offset: int) -> dict:
    """Streaks and totals, all measured against the reader's local calendar."""
    with db_cursor() as (_conn, cur):
        return _stats(cur, user_id, tz_offset)


# ── Rhythm ────────────────────────────────────────────────────────────────────

# Which part of the day each local hour belongs to. Night wraps midnight, so it's the
# fallback rather than a range: hours 22-23 and 0-4 both land there.
_PARTS_OF_DAY = (
    ('morning', range(5, 12)),
    ('afternoon', range(12, 17)),
    ('evening', range(17, 22)),
)


def part_of_day(hour: int) -> str:
    for name, hours in _PARTS_OF_DAY:
        if hour in hours:
            return name
    return 'night'


def _empty_window() -> dict:
    return {
        'by_weekday': [0] * 7,
        'by_part_of_day': {'morning': 0, 'afternoon': 0, 'evening': 0, 'night': 0},
        'total_chapters': 0,
        'distinct_days': 0,
    }


def _rhythm(cur, user_id: int, tz_offset: int) -> dict:
    recent_cutoff_utc = datetime.now(timezone.utc) - timedelta(days=RECENT_WINDOW_DAYS)

    # This month, in the reader's local calendar — always a subset of last_90_days (at most
    # 31 days), which is itself a subset of all_time, so membership only ever adds windows.
    local_today = (datetime.now(timezone.utc) + timedelta(minutes=tz_offset)).date()
    month_start_utc = datetime(local_today.year, local_today.month, 1,
                                tzinfo=timezone.utc) - timedelta(minutes=tz_offset)

    params = {
        'tz': tz_offset, 'user': user_id,
        'cutoff': recent_cutoff_utc, 'month_start': month_start_utc,
    }
    windows = {
        'all_time': _empty_window(),
        'last_90_days': _empty_window(),
        'this_month': _empty_window(),
    }

    # Grouping by (weekday, hour, recent, this_month) caps this at 7 * 24 * 4 rows, so one
    # scan serves all three windows and the bucketing happens over a handful of rows in Python.
    cur.execute(f"""
        WITH {BULK_SESSION_CTE}
        SELECT EXTRACT(ISODOW FROM {LOCAL_TS})::int AS weekday,
               EXTRACT(HOUR  FROM {LOCAL_TS})::int  AS hour,
               (logged_at >= %(cutoff)s)            AS recent,
               (logged_at >= %(month_start)s)       AS this_month,
               COUNT(*)                             AS chapters
        FROM chapter_progress
        WHERE user_id = %(user)s
          AND logged_at NOT IN (SELECT logged_at FROM bulk_logged_at)
        GROUP BY weekday, hour, recent, this_month
    """, params)

    for row in cur.fetchall():
        chapters = int(row['chapters'])
        part = part_of_day(int(row['hour']))
        # ISODOW is Monday=1..Sunday=7, so weekday-1 indexes a Monday-first list directly.
        weekday_index = int(row['weekday']) - 1
        targets = (
            [windows['all_time']]
            + ([windows['last_90_days']] if row['recent'] else [])
            + ([windows['this_month']] if row['this_month'] else [])
        )
        for target in targets:
            target['by_weekday'][weekday_index] += chapters
            target['by_part_of_day'][part] += chapters
            target['total_chapters'] += chapters

    # Distinct local dates, not row counts — a 10-chapter day is one day. Kept separate
    # because it can't be summed out of the grouped counts above. Same bulk-session exclusion
    # as above, so a day that was only ever a catch-up dump doesn't count as a reading day.
    cur.execute(f"""
        WITH {BULK_SESSION_CTE}
        SELECT COUNT(DISTINCT {LOCAL_TS}::date) AS all_days,
               COUNT(DISTINCT {LOCAL_TS}::date)
                   FILTER (WHERE logged_at >= %(cutoff)s) AS recent_days,
               COUNT(DISTINCT {LOCAL_TS}::date)
                   FILTER (WHERE logged_at >= %(month_start)s) AS month_days
        FROM chapter_progress
        WHERE user_id = %(user)s
          AND logged_at NOT IN (SELECT logged_at FROM bulk_logged_at)
    """, params)
    days = cur.fetchone()
    windows['all_time']['distinct_days'] = int(days['all_days'] or 0)
    windows['last_90_days']['distinct_days'] = int(days['recent_days'] or 0)
    windows['this_month']['distinct_days'] = int(days['month_days'] or 0)

    return windows


def rhythm(user_id: int, tz_offset: int) -> dict:
    """When the reader reads: chapters by local weekday and part of day, for three windows.

    All three windows come back in one payload so the Reading Rhythm toggle can switch between
    them without a refetch. `logged_at` records when a chapter was *logged*, not when it was
    read — the weekday signal survives batched logging, the part-of-day signal is softer.
    """
    with db_cursor() as (_conn, cur):
        return _rhythm(cur, user_id, tz_offset)


# ── History ───────────────────────────────────────────────────────────────────

# A page holds whole local months — never half a month, so a month header's totals are
# always final — reaching back until it covers at least this many reading days.
HISTORY_PAGE_DAYS = 30


def _history(cur, user_id: int, tz_offset: int, before: date | None, cycle: int | None) -> dict:
    params = {'tz': tz_offset, 'user': user_id, 'before': before, 'cycle': cycle,
              'page': HISTORY_PAGE_DAYS}
    before_clause = f"(%(before)s::date IS NULL OR {LOCAL_TS}::date < %(before)s::date)"

    # The month holding the page's oldest day. None when fewer days than a page remain,
    # which also means nothing older is left.
    cur.execute(f"""
        SELECT DATE_TRUNC('month', d)::date AS floor FROM (
            SELECT DISTINCT {LOCAL_TS}::date AS d
            FROM chapter_progress
            WHERE user_id = %(user)s AND {IN_CYCLE} AND {before_clause}
        ) days
        ORDER BY d DESC OFFSET %(page)s - 1 LIMIT 1
    """, params)
    row = cur.fetchone()
    params['floor'] = row['floor'] if row else None

    cur.execute(f"""
        SELECT {LOCAL_TS}::date AS day, b.name AS book, cp.pass_number, COUNT(*) AS chapters,
               ARRAY_AGG(DISTINCT cp.chapter_number ORDER BY cp.chapter_number) AS chapter_list
        FROM chapter_progress cp
        JOIN bible_books b ON b.book_id = cp.book_id
        WHERE cp.user_id = %(user)s AND {IN_CYCLE} AND {before_clause}
          AND (%(floor)s::date IS NULL OR {LOCAL_TS}::date >= %(floor)s::date)
        GROUP BY day, b.name, cp.pass_number
        ORDER BY day DESC, MIN(cp.logged_at)
    """, params)

    days: list[dict] = []
    for r in cur.fetchall():
        day = r['day'].isoformat()
        if not days or days[-1]['date'] != day:
            days.append({'date': day, 'chapters': 0, 'books': []})
        days[-1]['chapters'] += int(r['chapters'])
        days[-1]['books'].append({'book': r['book'], 'chapters': r['chapter_list'],
                                  'pass': r['pass_number']})

    next_before = None
    if params['floor']:
        cur.execute(f"""
            SELECT 1 FROM chapter_progress
            WHERE user_id = %(user)s AND {IN_CYCLE} AND {LOCAL_TS}::date < %(floor)s::date LIMIT 1
        """, params)
        if cur.fetchone():
            next_before = params['floor'].isoformat()

    cur.execute("""
        SELECT name FROM bible_books
        WHERE book_id IN (SELECT book_id FROM chapter_progress WHERE user_id = %(user)s)
        ORDER BY book_id
    """, params)
    books = [r['name'] for r in cur.fetchall()]

    return {'days': days, 'next_before': next_before, 'books': books,
            'activity': _activity(cur, user_id, tz_offset, cycle)}


def history(user_id: int, tz_offset: int, before: date | None = None, cycle: int | None = None) -> dict:
    """Every logged chapter, newest local day first, one page of whole months at a time.

    Each day lists its books in the order they were first logged that day, each with its
    distinct chapters ascending and the pass they were read in — a book read twice in a
    day (reset in between) appears once per pass. `chapters` counts rows, like stats and activity do.
    Pass a page's `next_before` back as `before` for the next one; it's None on the last.
    `books` names every book read in any cycle, in Bible order, whatever the page.
    `activity` is the chapters per day behind every page. `cycle` narrows days and activity to
    that cycle number, but not `books`.
    """
    with db_cursor() as (_conn, cur):
        return _history(cur, user_id, tz_offset, before, cycle)


def book_history(user_id: int, tz_offset: int, book: str) -> dict:
    """One book's whole history as read-throughs: each pass of each cycle, newest first.

    Each read-through lists its local days newest first with that day's chapters ascending.
    A day split by a reset appears under both passes. A book never read has none.
    """
    with db_cursor() as (_conn, cur):
        cur.execute(f"""
            SELECT rc.cycle_number, cp.pass_number, {LOCAL_TS}::date AS day,
                   ARRAY_AGG(cp.chapter_number ORDER BY cp.chapter_number) AS chapter_list
            FROM chapter_progress cp
            JOIN bible_books b ON b.book_id = cp.book_id
            JOIN reading_cycles rc ON rc.cycle_id = cp.cycle_id
            WHERE cp.user_id = %(user)s AND b.name = %(book)s
            GROUP BY rc.cycle_number, cp.pass_number, day
            ORDER BY rc.cycle_number DESC, cp.pass_number DESC, day DESC
        """, {'tz': tz_offset, 'user': user_id, 'book': book})
        rows = cur.fetchall()

    read_throughs: list[dict] = []
    for r in rows:
        last = read_throughs[-1] if read_throughs else None
        if not last or (last['cycle'], last['pass']) != (r['cycle_number'], r['pass_number']):
            last = {'cycle': r['cycle_number'], 'pass': r['pass_number'], 'chapters': 0, 'days': []}
            read_throughs.append(last)
        last['chapters'] += len(r['chapter_list'])
        last['days'].append({'date': r['day'].isoformat(), 'chapters': r['chapter_list']})
    return {'read_throughs': read_throughs}


# ── Composite ─────────────────────────────────────────────────────────────────

def overview(user_id: int, tz_offset: int) -> dict:
    """Stats and activity together, over a single connection — what the Dashboard loads."""
    with db_cursor() as (_conn, cur):
        return {
            'stats': _stats(cur, user_id, tz_offset),
            'activity': _activity(cur, user_id, tz_offset),
        }
