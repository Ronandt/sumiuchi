import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BookChapter, SentenceItem } from '../types';
import {
  MAX_SAVED_BOOKS,
  advanceBookPosition,
  bookIdOf,
  bookIndexFromId,
  bookMetaOf,
  createBook,
  deleteBookById,
  getSavedCustomSourceHint,
  loadBook,
  loadBookById,
  loadBooksWithStatus,
  saveActiveBookId,
  saveBook,
  saveCustomSource,
  sessionSentences,
  setBookPosition,
  updateBookSettings,
  type BookMeta,
  type SavedBook,
} from '../utils/bookLibrary';
import type { EpubImportOptions, EpubImportResult } from '../utils/epubImporter';
import { customTextNeedsReadings, parseCustomText, parseCustomTextAsync } from '../data/customParser';
import { loadCustomSentences, loadCustomText, saveCustomSentences, saveCustomText } from '../utils/storage';

export type BookOrder = SavedBook['order'];

export interface BookInfo {
  id: string;
  title: string;
  position: number;
  total: number;
  order: BookOrder;
  perSession: number;
  chapters?: BookChapter[];
}

function describeBook(meta: BookMeta | null): BookInfo | null {
  if (!meta) return null;
  const { id, title, position, total, order, perSession, chapters } = meta;
  return { id, title, position, total, order, perSession, ...(chapters ? { chapters } : {}) };
}

const toMeta = (book: SavedBook | BookMeta): BookMeta => ('sentences' in book ? bookMetaOf(book) : book);

//cached parse, or a sync parse that skips kanji lines until readings are rebuilt
function loadTextSentences(): { sentences: SentenceItem[]; cached: boolean } {
  const cached = loadCustomSentences();
  if (cached) return { sentences: cached, cached: true };
  const raw = loadCustomText();
  return { sentences: raw ? parseCustomText(raw) : [], cached: false };
}

//what became ready in the background, for the caller to start a run with if it's idle
export type SourceReady =
  | { source: 'book'; sentences: SentenceItem[] }
  | { source: 'text'; sentences: SentenceItem[] };

/* the custom category's lines: pasted text or a saved epub book.
   the book loads from indexeddb after mount; any user action on the book bumps mutationRef so a
   late load is ignored instead of clobbering it. */
export function useCustomSource(onReady: (ready: SourceReady) => void) {
  const [boot] = useState(() => ({ rawText: loadCustomText(), sourceHint: getSavedCustomSourceHint() }));
  const [rawText, setRawText] = useState(boot.rawText);
  const [sentences, setSentences] = useState<SentenceItem[]>(() =>
    boot.sourceHint === 'book' ? [] : loadTextSentences().sentences
  );

  //activeBook: the book feeding the custom category. savedBook: currently selected book on the shelf
  const activeBookRef = useRef<SavedBook | null>(null);
  const savedBookRef = useRef<BookMeta | null>(null);
  const shelfRef = useRef<BookMeta[]>([]);
  const previewRef = useRef<SavedBook | null>(null);
  const previewReqIdRef = useRef<string | null>(null);
  const bodyLoadsRef = useRef(new Set<string>());
  const failedBodyIdsRef = useRef(new Set<string>());
  const [bodyTick, setBodyTick] = useState(0);
  const [hasActiveBook, setHasActiveBook] = useState(false);
  const [savedBookInfo, setSavedBookInfo] = useState<BookInfo | null>(null);
  const [savedBooks, setSavedBooks] = useState<BookInfo[]>([]);
  const mutationRef = useRef(0);

  const [hydrating, setHydrating] = useState(() => boot.sourceHint === 'book');
  //stays true until the load settles or is superseded, even if a retry run lifts the loading gate
  const hydratingRef = useRef(hydrating);
  //order picked while the book was still loading; applied once it arrives
  const pendingOrderRef = useRef<BookOrder | null>(null);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const setBooks = useCallback(
    (active: SavedBook | null, saved: SavedBook | BookMeta | null, shelf?: BookMeta[]) => {
      activeBookRef.current = active;
      savedBookRef.current = saved ? toMeta(saved) : null;
      if (shelf) shelfRef.current = shelf;
      if (active && previewRef.current && bookIdOf(previewRef.current) === bookIdOf(active)) {
        previewRef.current = null;
      }
      setHasActiveBook(active !== null);
      setSavedBookInfo(describeBook(savedBookRef.current));
      setSavedBooks(shelfRef.current.map((b) => describeBook(b)!));
    },
    []
  );

  const bodyFor = useCallback((id: string): SavedBook | null => {
    const active = activeBookRef.current;
    if (active && bookIdOf(active) === id) return active;
    const preview = previewRef.current;
    if (preview && bookIdOf(preview) === id) return preview;
    return null;
  }, []);

  const shelfMeta = (id: string) => shelfRef.current.find((m) => m.id === id) ?? null;

  //a user action on the book supersedes the pending load
  const supersedeLoad = useCallback(() => {
    mutationRef.current += 1;
    hydratingRef.current = false;
    pendingOrderRef.current = null;
    setHydrating(false);
    return mutationRef.current;
  }, []);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  //parsed cache missing (quota/older save) means kanji lines were skipped, so rebuild their readings
  const rebuildReadings = useCallback(() => {
    if (activeBookRef.current || getSavedCustomSourceHint() === 'book' || loadCustomSentences()) return;
    const raw = loadCustomText();
    if (!raw || !customTextNeedsReadings(raw)) return;
    parseCustomTextAsync(raw)
      .then((items) => {
        if (!mountedRef.current || items.length === 0 || activeBookRef.current || loadCustomText() !== raw) return;
        setSentences(items);
        saveCustomSentences(items);
        onReadyRef.current({ source: 'text', sentences: items });
      })
      .catch(() => undefined);
  }, []);

  useEffect(rebuildReadings, [rebuildReadings]);

  //hydrate the saved book (or migrate the legacy localStorage copy) once on mount
  useEffect(() => {
    let alive = true;
    const mutationAtStart = mutationRef.current;

    const fallBackToText = (allowRebuild: boolean) => {
      const text = loadTextSentences();
      setSentences(text.sentences);
      if (allowRebuild && !text.cached) rebuildReadings();
      onReadyRef.current({ source: 'text', sentences: text.sentences });
    };

    //pasted text active: the shelf only needs metadata
    const bookIsActive = getSavedCustomSourceHint() === 'book';
    loadBooksWithStatus({ loadActive: bookIsActive }).then((result) => {
      if (!alive || mutationRef.current !== mutationAtStart) return;
      hydratingRef.current = false;
      setHydrating(false);
      const pendingOrder = pendingOrderRef.current;
      pendingOrderRef.current = null;

      if (!result.ok) {
        //transient read error: leave the source key alone so a later reload can recover the book
        if (getSavedCustomSourceHint() === 'book') fallBackToText(false);
        return;
      }

      let shelf = result.books;
      let loaded = result.activeBook;
      if (loaded && bookIsActive && pendingOrder && pendingOrder !== loaded.order) {
        const prev = loaded;
        loaded = { ...prev, order: pendingOrder };
        const lid = bookIdOf(loaded);
        const meta = bookMetaOf(loaded);
        shelf = shelf.map((m) => (m.id === lid ? meta : m));
        void updateBookSettings(prev, pendingOrder, prev.perSession);
      }

      if (!bookIsActive) {
        setBooks(activeBookRef.current, result.activeMeta, shelf);
        return;
      }
      if (loaded) {
        setBooks(loaded, loaded, shelf);
        const drawn = sessionSentences(loaded);
        setSentences(drawn);
        onReadyRef.current({ source: 'book', sentences: drawn });
      } else {
        //only deactivate the book source when the store confirms no book exists
        setBooks(null, null, []);
        saveCustomSource('text');
        fallBackToText(true);
      }
    });

    return () => {
      alive = false;
    };
  }, [rebuildReadings, setBooks]);

  //fresh draw from the active book for a new run, or null when pasted text is active
  const drawBookSession = useCallback((): SentenceItem[] | null => {
    const book = activeBookRef.current;
    if (!book) return null;
    const drawn = sessionSentences(book);
    setSentences(drawn);
    return drawn;
  }, []);

  //next slice after the queue's last book line so timed/endless runs advance instead of looping
  const drawBookContinuation = useCallback((afterIndex: number | null): SentenceItem[] | null => {
    const book = activeBookRef.current;
    if (!book) return null;
    return sessionSentences(book, Math.random, afterIndex !== null ? afterIndex + 1 : book.position);
  }, []);

  const recordProgress = useCallback((sentence: SentenceItem) => {
    const book = activeBookRef.current;
    const index = bookIndexFromId(sentence.id);
    if (!book || index === null || book.order !== 'sequential') return;
    const id = bookIdOf(book);
    book.position = (index + 1) % book.sentences.length;
    advanceBookPosition(index, book.sentences.length, id);
    shelfRef.current = shelfRef.current.map((m) => (m.id === id ? { ...m, position: book.position } : m));
    setSavedBookInfo(describeBook(bookMetaOf(book)));
    setSavedBooks(shelfRef.current.map((b) => describeBook(b)!));
  }, []);

  const applyText = useCallback(
    (raw: string, parsed: SentenceItem[]) => {
      supersedeLoad();
      setBooks(null, savedBookRef.current);
      saveCustomSource('text');
      setRawText(raw);
      setSentences(parsed);
      saveCustomText(raw);
      saveCustomSentences(parsed);
    },
    [supersedeLoad, setBooks]
  );

  //saves a parsed book onto the shelf without interrupting the active typing run
  const saveBookToShelf = useCallback(
    (result: EpubImportResult, options: EpubImportOptions, startAt = 0, existingId?: string): SavedBook => {
      const created = createBook(
        result.title,
        result.sentences,
        options.order,
        options.maxSentences,
        result.chapters,
        startAt
      );
      const book = existingId ? { ...created, id: existingId } : created;
      const id = bookIdOf(book);
      failedBodyIdsRef.current.delete(id);
      void saveBook(book, { writePosition: false });
      const nextShelf = [
        bookMetaOf(book),
        ...shelfRef.current.filter((m) => m.title !== book.title && m.id !== id),
      ].slice(0, MAX_SAVED_BOOKS);
      setBooks(activeBookRef.current, savedBookRef.current ?? book, nextShelf);
      previewRef.current = book;
      return book;
    },
    [setBooks]
  );

  const applyBook = useCallback(
    (result: EpubImportResult, options: EpubImportOptions, startAt = 0): SavedBook => {
      const book = createBook(
        result.title,
        result.sentences,
        options.order,
        options.maxSentences,
        result.chapters,
        startAt
      );
      failedBodyIdsRef.current.delete(bookIdOf(book));
      supersedeLoad();
      //even if storage is blocked, this session still works in memory
      void saveBook(book);
      saveCustomSource('book');
      const nextShelf = [
        bookMetaOf(book),
        ...shelfRef.current.filter((m) => m.title !== book.title && m.id !== bookIdOf(book)),
      ].slice(0, MAX_SAVED_BOOKS);
      setBooks(book, book, nextShelf);
      return book;
    },
    [supersedeLoad, setBooks]
  );

  //null when a newer book action superseded this one while the book was loading
  const continueBook = useCallback(
    async (
      startAt: number | null,
      draw?: { order: BookOrder; perSession: number },
      bookId?: string
    ): Promise<SavedBook | null> => {
      const mutation = supersedeLoad();
      const active = activeBookRef.current;
      const targetId = bookId ?? (active ? bookIdOf(active) : null) ?? savedBookRef.current?.id ?? null;
      let book = targetId ? (bodyFor(targetId) ?? (await loadBookById(targetId))) : await loadBook();
      if (!book || mutationRef.current !== mutation) return null;
      const id = bookIdOf(book);
      //the shelf tracks the live bookmark; a cached body may predate it
      const meta = shelfMeta(id);
      if (meta && meta.position !== book.position) book = { ...book, position: meta.position };
      saveActiveBookId(id);
      if (startAt !== null) {
        book = { ...book, position: setBookPosition(startAt, book.sentences.length, id) };
      } else {
        setBookPosition(book.position, book.sentences.length, id);
      }
      if (draw) {
        const prev = book;
        book = { ...prev, order: draw.order, perSession: draw.perSession };
        void updateBookSettings(prev, draw.order, draw.perSession);
      }
      saveCustomSource('book');
      const nextShelf = [bookMetaOf(book), ...shelfRef.current.filter((m) => m.id !== id)];
      setBooks(book, book, nextShelf);
      return book;
    },
    [supersedeLoad, setBooks, bodyFor]
  );

  //null when a newer book action superseded it while the next book was loading
  const removeBook = useCallback(
    async (bookId?: string): Promise<{ nextBook: SavedBook | null; fallbackText: SentenceItem[] } | null> => {
      const mutation = supersedeLoad();
      const active = activeBookRef.current;
      const targetId = bookId ?? savedBookRef.current?.id ?? (active ? bookIdOf(active) : null);
      const remaining = targetId ? shelfRef.current.filter((m) => m.id !== targetId) : [];
      const wasActive = active !== null && bookIdOf(active) === targetId;
      const nextSaved = remaining[0] ?? null;
      const nextActiveMeta = wasActive ? nextSaved : active ? bookMetaOf(active) : null;

      if (targetId) {
        void deleteBookById(targetId, nextActiveMeta);
        failedBodyIdsRef.current.delete(targetId);
        if (previewRef.current && bookIdOf(previewRef.current) === targetId) previewRef.current = null;
      }

      let nextActive = wasActive ? null : active;
      if (wasActive && nextSaved) {
        setBooks(null, nextSaved, remaining);
        const body = bodyFor(nextSaved.id) ?? (await loadBookById(nextSaved.id));
        if (mutationRef.current !== mutation) return null;
        if (body) nextActive = { ...body, position: nextSaved.position };
        else saveCustomSource('text');
      }
      setBooks(nextActive, nextActive ?? nextSaved, remaining);

      if (nextActive) {
        if (wasActive) setSentences(sessionSentences(nextActive));
        return { nextBook: wasActive ? nextActive : null, fallbackText: [] };
      }
      const text = loadTextSentences();
      setSentences(text.sentences);
      if (!text.cached) rebuildReadings();
      return { nextBook: null, fallbackText: text.sentences };
    },
    [supersedeLoad, setBooks, rebuildReadings, bodyFor]
  );

  //persists order / perSession changes immediately for any shelf book without interrupting the active run
  const updateBookDraw = useCallback(
    (bookId: string, draw: { order: BookOrder; perSession: number }) => {
      const meta = shelfRef.current.find((m) => m.id === bookId);
      if (!meta || (meta.order === draw.order && meta.perSession === draw.perSession)) return;
      const nextShelf = shelfRef.current.map((m) =>
        m.id === bookId ? { ...m, order: draw.order, perSession: draw.perSession } : m
      );
      const active = activeBookRef.current;
      const nextActive =
        active && bookIdOf(active) === bookId ? { ...active, order: draw.order, perSession: draw.perSession } : active;
      const saved = savedBookRef.current;
      const nextSaved =
        saved && saved.id === bookId ? { ...saved, order: draw.order, perSession: draw.perSession } : saved;
      if (previewRef.current && bookIdOf(previewRef.current) === bookId) {
        previewRef.current = { ...previewRef.current, order: draw.order, perSession: draw.perSession };
      }
      setBooks(nextActive, nextSaved, nextShelf);
      const cached = bodyFor(bookId);
      if (cached) {
        void updateBookSettings({ ...cached, order: meta.order, perSession: meta.perSession }, draw.order, draw.perSession);
      } else {
        void loadBookById(bookId).then((loaded) => {
          if (loaded) void updateBookSettings(loaded, draw.order, draw.perSession);
        });
      }
    },
    [setBooks, bodyFor]
  );

  const setBookOrder = useCallback(
    (order: BookOrder) => {
      if (hydratingRef.current) {
        //no book in memory yet: hydration applies it to the loaded book
        pendingOrderRef.current = order;
        return;
      }
      const prev = activeBookRef.current;
      if (!prev) return;
      const id = bookIdOf(prev);
      const updated: SavedBook = { ...prev, order };
      mutationRef.current += 1;
      const nextShelf = shelfRef.current.map((m) => (m.id === id ? { ...m, order } : m));
      setBooks(updated, updated, nextShelf);
      void updateBookSettings(prev, order, prev.perSession);
    },
    [setBooks]
  );

  //retry runs never use the book: drop the loading gate but let hydration still land
  const liftLoadingGate = useCallback(() => setHydrating(false), []);

  const requestBody = useCallback((id: string) => {
    previewReqIdRef.current = id;
    if (bodyLoadsRef.current.has(id) || failedBodyIdsRef.current.has(id)) return;
    bodyLoadsRef.current.add(id);
    void loadBookById(id).then((book) => {
      bodyLoadsRef.current.delete(id);
      if (!mountedRef.current) return;
      if (!book) {
        failedBodyIdsRef.current.add(id);
        return;
      }
      if (previewReqIdRef.current !== id || bodyFor(id)) return;
      previewRef.current = book;
      setBodyTick((t) => t + 1);
    });
  }, [bodyFor]);

  //new identity when a preview body lands so the panel re-renders
  const getBookSentence = useMemo(() => {
    void bodyTick;
    return (index: number, bookId?: string): string | null => {
      const active = activeBookRef.current;
      const id = bookId ?? (active ? bookIdOf(active) : null) ?? savedBookRef.current?.id ?? null;
      if (!id) return null;
      const body = bodyFor(id);
      if (!body) {
        requestBody(id);
        return null;
      }
      return body.sentences[index]?.t ?? null;
    };
  }, [bodyTick, bodyFor, requestBody]);

  return {
    rawText,
    sentences,
    hydrating,
    hasActiveBook,
    activeBookInfo: hasActiveBook ? savedBookInfo : null,
    savedBookInfo,
    savedBooks,
    isBookActive: () => activeBookRef.current !== null,
    drawBookSession,
    drawBookContinuation,
    recordProgress,
    applyText,
    applyBook,
    saveBookToShelf,
    updateBookDraw,
    continueBook,
    removeBook,
    setBookOrder,
    liftLoadingGate,
    getBookSentence,
  };
}
