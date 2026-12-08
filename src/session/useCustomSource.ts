import { useCallback, useEffect, useRef, useState } from 'react';
import type { SentenceItem } from '../types';
import {
  MAX_SAVED_BOOKS,
  advanceBookPosition,
  bookIdOf,
  bookIndexFromId,
  createBook,
  deleteBookById,
  getSavedCustomSourceHint,
  loadBook,
  loadBooksWithStatus,
  saveActiveBookId,
  saveBook,
  saveCustomSource,
  sessionSentences,
  setBookPosition,
  updateBookSettings,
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
}

function describeBook(book: SavedBook | null): BookInfo | null {
  if (!book) return null;
  return {
    id: bookIdOf(book),
    title: book.title,
    position: book.position,
    total: book.sentences.length,
    order: book.order,
    perSession: book.perSession,
  };
}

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
  const savedBookRef = useRef<SavedBook | null>(null);
  const shelfRef = useRef<SavedBook[]>([]);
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

  const setBooks = useCallback((active: SavedBook | null, saved: SavedBook | null, shelf?: SavedBook[]) => {
    activeBookRef.current = active;
    savedBookRef.current = saved;
    if (shelf) shelfRef.current = shelf;
    setHasActiveBook(active !== null);
    setSavedBookInfo(describeBook(saved));
    setSavedBooks(shelfRef.current.map((b) => describeBook(b)!));
  }, []);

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

    loadBooksWithStatus().then((result) => {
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
      const bookIsActive = getSavedCustomSourceHint() === 'book';
      if (loaded && bookIsActive && pendingOrder && pendingOrder !== loaded.order) {
        const prev = loaded;
        loaded = { ...prev, order: pendingOrder };
        const lid = bookIdOf(loaded);
        shelf = shelf.map((b) => (bookIdOf(b) === lid ? loaded! : b));
        void updateBookSettings(prev, pendingOrder, prev.perSession);
      }

      if (!bookIsActive) {
        setBooks(activeBookRef.current, loaded, shelf);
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
    shelfRef.current = shelfRef.current.map((b) => (bookIdOf(b) === id ? book : b));
    setSavedBookInfo(describeBook(book));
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

  const applyBook = useCallback(
    (result: EpubImportResult, options: EpubImportOptions): SavedBook => {
      const book = createBook(result.title, result.sentences, options.order, options.maxSentences);
      supersedeLoad();
      //even if storage is blocked, this session still works in memory
      void saveBook(book);
      saveCustomSource('book');
      const nextShelf = [
        book,
        ...shelfRef.current.filter((b) => b.title !== book.title && bookIdOf(b) !== bookIdOf(book)),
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
      let book =
        (bookId ? shelfRef.current.find((b) => bookIdOf(b) === bookId) : null) ??
        activeBookRef.current ??
        savedBookRef.current ??
        (await loadBook());
      if (!book || mutationRef.current !== mutation) return null;
      const id = bookIdOf(book);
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
      const nextShelf = [book, ...shelfRef.current.filter((b) => bookIdOf(b) !== id)];
      setBooks(book, book, nextShelf);
      return book;
    },
    [supersedeLoad, setBooks]
  );

  //removes a book from the shelf; returns remaining active book (if switched) or pasted-text fallback
  const removeBook = useCallback(
    (bookId?: string): { nextBook: SavedBook | null; fallbackText: SentenceItem[] } => {
      supersedeLoad();
      const targetId =
        bookId ??
        (savedBookRef.current ? bookIdOf(savedBookRef.current) : null) ??
        (activeBookRef.current ? bookIdOf(activeBookRef.current) : null);
      const remaining = targetId
        ? shelfRef.current.filter((b) => bookIdOf(b) !== targetId)
        : [];
      const wasActive = activeBookRef.current !== null && bookIdOf(activeBookRef.current) === targetId;
      const nextSaved = remaining[0] ?? null;
      const nextActive = wasActive ? nextSaved : activeBookRef.current;

      if (targetId) {
        void deleteBookById(targetId, nextActive);
      }
      setBooks(nextActive, nextActive ?? nextSaved, remaining);

      if (nextActive) {
        const drawn = sessionSentences(nextActive);
        if (wasActive) setSentences(drawn);
        return { nextBook: wasActive ? nextActive : null, fallbackText: [] };
      }
      const text = loadTextSentences();
      setSentences(text.sentences);
      if (!text.cached) rebuildReadings();
      return { nextBook: null, fallbackText: text.sentences };
    },
    [supersedeLoad, setBooks, rebuildReadings]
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
      const nextShelf = shelfRef.current.map((b) => (bookIdOf(b) === id ? updated : b));
      setBooks(updated, updated, nextShelf);
      void updateBookSettings(prev, order, prev.perSession);
    },
    [setBooks]
  );

  //retry runs never use the book: drop the loading gate but let hydration still land
  const liftLoadingGate = useCallback(() => setHydrating(false), []);

  const getBookSentence = useCallback((index: number, bookId?: string) => {
    const target =
      (bookId ? shelfRef.current.find((b) => bookIdOf(b) === bookId) : null) ??
      activeBookRef.current ??
      savedBookRef.current;
    return target?.sentences[index]?.t ?? null;
  }, []);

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
    continueBook,
    removeBook,
    setBookOrder,
    liftLoadingGate,
    getBookSentence,
  };
}
