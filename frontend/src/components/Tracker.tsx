import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useBooksQuery, useCurrentUserQuery } from '../lib/queries'
import { useMarkNext, useTrackerMutations } from '../lib/useTrackerMutations'
import { useConfirm } from '../lib/useConfirm'
import {
  parseChapters, splitAlreadyRead, formatChapterList, filterBooks, invalidChaptersMessage,
} from '../lib/trackerLogic'
import { CATEGORY_ORDER, CLOTH, ROMAN } from '../lib/volumesTokens'
import NavBar from './NavBar'
import SignInNudge from './SignInNudge'
import VolumeShelf from './VolumeShelf'
import ContentsLeaf from './ContentsLeaf'
import TrackerEntryLine, { type BookAction } from './TrackerEntryLine'
import { FILL_MS } from './SegmentedProgressBar'
import { ArrowLeftIcon } from './Icons'

const SHELF_BACKGROUND = [
  'repeating-linear-gradient(91deg, rgba(0,0,0,0.16) 0 2px, transparent 2px 9px)',
  'linear-gradient(180deg, #1D1813 0%, var(--color-shelf) 44%, #17120E 100%)',
].join(', ')

const STATUS_LABELS: Record<string, string> = { not_started: 'Not Started', in_progress: 'In Progress', complete: 'Finished', not_finished: 'Not Finished' };

export default function Tracker() {
  const { data: user } = useCurrentUserQuery();
  const { data: books = [], isError: booksError, refetch: refetchBooks } = useBooksQuery();

  const { pendingCount, isOnline, submit, undo, reset } = useTrackerMutations()
  const { markNext, markingBooks, markError } = useMarkNext(submit)

  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [selectedBookName, setSelectedBookName] = useState<string | null>(null)
  const selectedBook = books.find(b => b.name === selectedBookName) ?? null

  const [chaptersInput, setChaptersInput] = useState('');
  const confirm = useConfirm<BookAction>(selectedBookName);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  // Set only by Dashboard's testament-breakdown deep link — there's no dropdown for it,
  // since a testament cuts across multiple volumes and has no single volume to open.
  const [testamentFilter, setTestamentFilter] = useState('');
  const [openedFromNav, setOpenedFromNav] = useState(false);

  const chaptersInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const shelfAreaRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  // Search or status (or a testament deep-link) flattens the shelf: instead of one
  // volume's leaf, every matching book across all nine categories lists on one leaf.
  const flattened = search.trim() !== '' || filterStatus !== '' || testamentFilter !== '';

  const flatBooks = useMemo(
    () => filterBooks(books, { search, filterTestament: testamentFilter, filterStatus }),
    [books, search, testamentFilter, filterStatus]
  );
  const openVolumeBooks = useMemo(
    () => openCategory ? books.filter(b => b.category === openCategory) : [],
    [books, openCategory]
  );
  const visibleBooks = flattened ? flatBooks : openVolumeBooks;

  // Typing into search/status (or a testament deep-link) can flatten the leaf out from
  // under whatever was selected — drop a selection the moment it's no longer visible,
  // rather than leaving the entry line pointed at a book that isn't on the leaf anymore.
  useEffect(() => {
    if (selectedBookName && !visibleBooks.some(b => b.name === selectedBookName)) {
      setSelectedBookName(null);
      setChaptersInput('');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleBooks]);

  const openVolume = (category: string) => {
    setSearch(''); setFilterStatus(''); setTestamentFilter('');
    setOpenCategory(category);
    // A volume opens with nothing selected, except that opening the lifted spine from a
    // flattened view keeps its selected book selected.
    setSelectedBookName(selectedBook?.category === category ? selectedBook.name : null);
    setChaptersInput('');
    setOpenedFromNav(false);
  };

  // Lowers the open volume's spine back down — Escape, or a click anywhere off the
  // shelf/leaf, both go through here.
  const closeVolume = () => {
    setOpenCategory(null);
    setSelectedBookName(null);
    setChaptersInput('');
    setOpenedFromNav(false);
  };

  // Escape and a click off the shelf/leaf both step back one level: first the selected
  // book, then the open volume. A flattened view has no volume to close — its filter stays.
  const stepBack = () => {
    if (selectedBookName) {
      setSelectedBookName(null); setChaptersInput(''); setOpenedFromNav(false);
    } else if (!flattened && openCategory) {
      closeVolume();
    }
  };

  // Inside the shelf area, only a click off the book rows and the entry line counts — and
  // then only to deselect the book. Spines and rows handle their own clicks. A target that's
  // left the page was swapped out by its own click handler (Mark all → Confirm), so it was
  // handled, not clicked off.
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.isConnected) return;
      if (!shelfAreaRef.current?.contains(target) || (selectedBookName && !target.closest('[data-book], [data-keep-selection]'))) {
        stepBack();
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBookName, openCategory, flattened]);

  // replaceState below clears the browser's copy, but react-router keeps location.state, so
  // without this every books refetch (i.e. every log) would re-apply the Dashboard's request.
  const handledNavKey = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { selectBook?: string; fromHistory?: boolean; filterTestament?: string; filterCategory?: string; filterStatus?: string } | null;
    if (!state || handledNavKey.current === location.key) return;
    if (!state.selectBook) handledNavKey.current = location.key;

    if (state.filterCategory) {
      window.history.replaceState({}, '');
      openVolume(state.filterCategory);
      return;
    }
    if (state.filterTestament) {
      window.history.replaceState({}, '');
      setOpenCategory(null);
      setSearch(''); setFilterStatus('');
      setTestamentFilter(state.filterTestament);
      return;
    }
    if (state.filterStatus) {
      window.history.replaceState({}, '');
      setOpenCategory(null);
      setSearch(''); setTestamentFilter('');
      setFilterStatus(state.filterStatus);
      return;
    }

    if (!state.selectBook || books.length === 0) return;
    const book = books.find(b => b.name === state.selectBook);
    if (!book) return;
    window.history.replaceState({}, '');
    const t = setTimeout(() => {
      handledNavKey.current = location.key;
      setOpenCategory(book.category);
      setSelectedBookName(book.name);
      setOpenedFromNav(!state.fromHistory);
    }, 0)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books, location.state]);

  // Chapters whose write just landed, kept only for the length of the bar's fill animation
  // and scoped to the book they belong to, so switching book can't replay it elsewhere.
  const [justLogged, setJustLogged] = useState<{ book: string; chapters: number[] } | null>(null);
  const fillTimer = useRef<number | null>(null);
  useEffect(() => () => { if (fillTimer.current) window.clearTimeout(fillTimer.current); }, []);
  const loggingChapters = justLogged?.book === selectedBookName ? justLogged.chapters : undefined;

  const parsedChapters = selectedBook ? parseChapters(chaptersInput, selectedBook.num_chapters) : [];
  const inputIsInvalid = chaptersInput.trim() !== '' && parsedChapters.length === 0;
  // Chapters already logged are a server-side no-op, so only the new ones are submitted —
  // and when nothing is new, Submit is disabled rather than firing a write that does nothing.
  const { newChapters, alreadyRead } = splitAlreadyRead(parsedChapters, selectedBook?.chapters_read_list ?? []);
  const nothingNewToLog = parsedChapters.length > 0 && newChapters.length === 0;
  const canSubmit = newChapters.length > 0;

  const handleSubmit = async () => {
    if (!selectedBook || !canSubmit) return;
    const logged = newChapters;
    setChaptersInput('');
    // Hold the just-logged chapters apart from the solid fill while the bar wipes them in.
    // Submitting again mid-wipe restarts it on the new chapters rather than stacking.
    if (fillTimer.current) window.clearTimeout(fillTimer.current);
    setJustLogged({ book: selectedBook.name, chapters: logged });
    fillTimer.current = window.setTimeout(() => setJustLogged(null), FILL_MS);
    await submit(selectedBook, logged);
  };

  // Leaves the book in this page's own history entry first, so Back reopens it.
  const openHistory = (name: string) => {
    navigate(location.pathname, { replace: true, state: { selectBook: name, fromHistory: true } });
    navigate(`/history?book=${encodeURIComponent(name)}`, { state: { fromTracker: true } });
  };

  // Undo, Reset and Mark all each take two presses: the first arms the confirm strip, the
  // second (button, or the same key again) commits.
  const handleBookAction = async (action: BookAction) => {
    if (!selectedBook) return;
    // Nothing to undo or clear on an unread book, nothing left to mark on a finished one.
    // Undo on an empty later pass undoes the Reset that opened it.
    if (action === 'markall' ? selectedBook.chapters_read >= selectedBook.num_chapters
      : selectedBook.chapters_read === 0 && !(action === 'undo' && (selectedBook.pass_number ?? 1) > 1)) return;
    if (action === 'undo' && !isOnline) return;
    if (!confirm.confirmOrArm(action)) return;
    if (action === 'undo') await undo(selectedBook);
    else if (action === 'reset') await reset(selectedBook);
    else await submit(selectedBook, Array.from({ length: selectedBook.num_chapters }, (_, i) => i + 1));
  };

  useEffect(() => {
    if (!selectedBook) return;
    // The row's <li> holds its entry line too, so bring both into view.
    document.querySelector(`[data-book="${selectedBook.name}"]`)?.closest('li')?.scrollIntoView({ block: 'nearest' });
  }, [selectedBook]);

  const moveVolume = (step: number) => {
    if (flattened) return;
    const currentIndex = openCategory ? CATEGORY_ORDER.indexOf(openCategory as typeof CATEGORY_ORDER[number]) : -1;
    if (currentIndex === -1) {
      openVolume(CATEGORY_ORDER[step > 0 ? 0 : CATEGORY_ORDER.length - 1]);
      return;
    }
    const nextIndex = currentIndex + step;
    if (nextIndex >= 0 && nextIndex < CATEGORY_ORDER.length) openVolume(CATEGORY_ORDER[nextIndex]);
  };

  const moveEntry = (step: number) => {
    const currentIndex = selectedBook ? visibleBooks.findIndex(b => b.name === selectedBook.name) : -1;
    if (currentIndex === -1) {
      if (step > 0 && visibleBooks.length > 0) { setSelectedBookName(visibleBooks[0].name); setChaptersInput(''); }
      return;
    }
    const nextIndex = currentIndex + step;
    if (nextIndex >= 0 && nextIndex < visibleBooks.length) { setSelectedBookName(visibleBooks[nextIndex].name); setChaptersInput(''); }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';

      if (e.key === 'Escape') {
        if (confirm.armed) { confirm.cancel(); return; }
        if (target === searchInputRef.current) {
          setSearch(''); searchInputRef.current?.blur();
        } else if (target === chaptersInputRef.current) {
          chaptersInputRef.current?.blur();
        } else stepBack();
        return;
      }
      if (e.key === '/' && !isInput) { e.preventDefault(); searchInputRef.current?.focus(); return; }
      if (e.key === 'Tab' && !isInput && selectedBook) { e.preventDefault(); chaptersInputRef.current?.focus(); return; }
      // A focused button handles its own Enter.
      if (e.key === 'Enter' && !isInput && target.tagName !== 'BUTTON' && selectedBook) { e.preventDefault(); handleSubmit(); return; }
      const ACTION_KEY: Record<string, BookAction> = { U: 'undo', R: 'reset', A: 'markall' };
      if (e.key in ACTION_KEY && !isInput && selectedBook) {
        e.preventDefault();
        handleBookAction(ACTION_KEY[e.key]);
        return;
      }
      if (e.key === 'n' && !isInput && selectedBook) { e.preventDefault(); markNext(selectedBook); return; }
      if (e.key === 'i' && !isInput && selectedBook) { e.preventDefault(); chaptersInputRef.current?.focus(); return; }

      if (isInput) return;

      const VOLUME_STEP: Record<string, number> = { h: -1, l: 1, ArrowLeft: -1, ArrowRight: 1 };
      const ENTRY_STEP: Record<string, number> = { k: -1, j: 1, ArrowUp: -1, ArrowDown: 1 };

      if (e.key in VOLUME_STEP) { e.preventDefault(); moveVolume(VOLUME_STEP[e.key]); return; }
      if (e.key in ENTRY_STEP) { e.preventDefault(); moveEntry(ENTRY_STEP[e.key]); return; }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBook, visibleBooks, openCategory, flattened, confirm.armed, isOnline]);

  const openIndex = openCategory ? CATEGORY_ORDER.indexOf(openCategory as typeof CATEGORY_ORDER[number]) : -1;
  const leafCloth = openCategory ? CLOTH[openCategory] : 'var(--color-shelf-lit)';

  const leafSummary = (() => {
    if (visibleBooks.length === 0) {
      return flattened ? `No books match — try a different search or status` : '';
    }
    // The current pass, matching the rows beneath it.
    const read = visibleBooks.reduce((s, b) => s + b.chapters_read, 0);
    const total = visibleBooks.reduce((s, b) => s + b.num_chapters, 0);
    const pct = total ? Math.round((read / total) * 100) : 0;
    return `${visibleBooks.length} book${visibleBooks.length !== 1 ? 's' : ''} · ${read} of ${total} chapters · ${pct}%`;
  })();

  const leafHeading = flattened
    ? (search.trim() ? `Search: "${search.trim()}"` : [testamentFilter, STATUS_LABELS[filterStatus]].filter(Boolean).join(' · ') || 'Matching books')
    : (openCategory ?? '');

  return (
    <div className="flex flex-col min-h-screen" style={{ background: SHELF_BACKGROUND }}>
      {/* Status banners */}
      {!isOnline && (
        <div
          className="text-xs font-medium text-center py-1.5 px-4"
          style={{ background: 'var(--color-leaf)', color: 'var(--color-leaf-red)', borderBottom: '1px solid rgba(35,31,26,0.15)' }}
        >
          Offline{pendingCount > 0 ? ` — ${pendingCount} change${pendingCount > 1 ? 's' : ''} will sync when reconnected` : ''}
        </div>
      )}
      {isOnline && pendingCount > 0 && (
        <div
          className="text-xs font-medium text-center py-1.5 px-4"
          style={{ background: 'var(--color-leaf)', color: 'var(--color-ink)', borderBottom: '1px solid rgba(35,31,26,0.15)' }}
        >
          Syncing {pendingCount} pending change{pendingCount > 1 ? 's' : ''}…
        </div>
      )}

      <NavBar pictureUrl={user?.picture_url} userName={user?.name} />
      <SignInNudge />

      <div className="flex-1 pb-20 md:pb-10 px-4 md:px-6 py-6 mx-auto w-full" style={{ maxWidth: 1100 }}>
        {openedFromNav && (
          <button
            onClick={() => { setOpenedFromNav(false); navigate(-1); }}
            className="vol-num text-sm mb-3 inline-flex items-center gap-1.5"
            style={{ color: 'rgba(242,236,221,0.6)' }}
          >
            <ArrowLeftIcon size={14} aria-hidden="true" /> Back
          </button>
        )}

        {booksError ? (
          <div
            className="rounded-lg text-center"
            style={{ padding: 'clamp(24px, 4vw, 52px)', background: 'var(--color-leaf)', color: 'var(--color-ink)' }}
          >
            <p className="text-sm" style={{ color: 'rgba(35,31,26,0.55)' }}>Could not load your books.</p>
            <button
              onClick={() => refetchBooks()}
              className="text-xs font-semibold uppercase mt-4 px-4 py-2 rounded-lg transition-colors"
              style={{ letterSpacing: '0.08em', color: 'var(--color-gilt)', border: '1px solid rgba(210,166,63,0.4)' }}
            >
              Try again
            </button>
          </div>
        ) : (
        <>
        {/* Search + status control row */}
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search books… (/)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && flatBooks.length > 0) {
                e.preventDefault();
                setSelectedBookName(flatBooks[0].name);
                setChaptersInput('');
                searchInputRef.current?.blur();
              }
            }}
            className="vol-num text-sm px-3 py-2 flex-1 min-w-[10rem] rounded-md"
            style={{
              maxWidth: 320,
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(242,236,221,0.2)',
              color: 'var(--color-leaf)',
              outline: 'none',
            }}
          />
          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="vol-num text-xs px-2 py-2 rounded-md"
            style={{
              background: filterStatus ? 'rgba(210,166,63,0.18)' : 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(242,236,221,0.2)',
              color: filterStatus ? 'var(--color-gilt)' : 'rgba(242,236,221,0.6)',
            }}
          >
            <option value="">Status</option>
            {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {(search || filterStatus || testamentFilter) && (
            <button
              onClick={() => { setSearch(''); setFilterStatus(''); setTestamentFilter(''); }}
              className="vol-num text-xs px-2 py-1.5"
              style={{ color: 'var(--color-leaf-red)' }}
            >
              Clear
            </button>
          )}
        </div>

        <div id="tour-tracker-shelf-area" ref={shelfAreaRef}>
        <VolumeShelf
          books={books}
          liftedCategory={flattened ? selectedBook?.category ?? null : openCategory}
          flattened={flattened}
          testament={testamentFilter}
          onSelectCategory={(category) => (!flattened && category === openCategory ? closeVolume() : openVolume(category))}
        />

        {(openCategory || flattened) && (
          <ContentsLeaf
            heading={leafHeading}
            romanNumeral={!flattened && openIndex >= 0 ? ROMAN[openIndex + 1] : null}
            topBorder={leafCloth}
            books={visibleBooks}
            selectedBookName={selectedBookName}
            onSelectBook={(name) => {
              // Tapping the open book again folds its entry line away, same as a click-off.
              setSelectedBookName(name === selectedBookName ? null : name); setChaptersInput(''); setOpenedFromNav(false);
            }}
            summary={leafSummary}
            onMark={markNext}
            markingBooks={markingBooks}
            markError={markError}
            entry={selectedBook && (
              <TrackerEntryLine
                book={selectedBook}
                cloth={CLOTH[selectedBook.category]}
                chaptersInput={chaptersInput}
                onChaptersInputChange={setChaptersInput}
                inputRef={chaptersInputRef}
                inputIsInvalid={inputIsInvalid}
                invalidMessage={invalidChaptersMessage(selectedBook.name, selectedBook.num_chapters, chaptersInput)}
                nothingNewToLog={nothingNewToLog}
                alreadyReadMessage={`Already read — nothing new to log (${formatChapterList(alreadyRead)})`}
                newChapters={newChapters}
                canSubmit={canSubmit}
                onSubmit={handleSubmit}
                loggingChapters={loggingChapters}
                isOnline={isOnline}
                armed={confirm.armed}
                onAction={handleBookAction}
                onCancel={confirm.cancel}
                onOpenHistory={() => openHistory(selectedBook.name)}
              />
            )}
          />
        )}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
