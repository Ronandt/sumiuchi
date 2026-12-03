import type { SentenceItem } from '../types';
import {
  createIdbBookStore,
  createLocalStorageBookStore,
  createMigratingBookStore,
  type BookStore,
} from './bookStore';

export type { BookStore } from './bookStore';

//the most recently imported EPUB saved so it survives reloads and so Sequential
//practice continues where you stopped
export interface SavedBook {
  version: 1;
  title: string;
  order: 'sequential' | 'shuffled';
  //no of sentences drawn per session (NOTE TO SELF: 0 = ALL)
  perSession: number;
  //index of the next sentence to type (Sequential)
  position: number;
  //monotonic write timestamp so newer fallback copies win over stale primary copies
  savedAt?: number;
  //every typeable sentence in book order, stored compactly
  sentences: CompactSentence[];
}

//t = text, k = kana, d = difficulty, r = rubyWords, n = nameWords
interface CompactSentence {
  t: string;
  k: string;
  d: SentenceItem['difficulty'];
  r?: string[];
  n?: string[];
}

const SOURCE_KEY = 'sumiuchi_custom_source_v1';
//stored separately so saving progress doesn't rewrite the whole book
const POSITION_KEY = 'sumiuchi_book_position_v1';
const ID_PREFIX = 'book-';

export type CustomSource = 'text' | 'book';

export type LoadBookResult =
  | { ok: true; book: SavedBook | null }
  | { ok: false; error: unknown };

function createDefaultBookStore(): BookStore {
  return createMigratingBookStore(createIdbBookStore(), createLocalStorageBookStore());
}

let activeStore: BookStore = createDefaultBookStore();
let bookOpQueue: Promise<unknown> = Promise.resolve();
let lastSavedAt = 0;

function nextSavedAt(): number {
  const now = Date.now();
  lastSavedAt = now > lastSavedAt ? now : lastSavedAt + 1;
  return lastSavedAt;
}

//serialize async book store operations so an earlier delete/save never finishes after a newer mutation
function enqueueBookOp<T>(task: () => Promise<T>): Promise<T> {
  const next = bookOpQueue.then(task, task);
  bookOpQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function setBookStore(store: BookStore): void {
  activeStore = store;
  bookOpQueue = Promise.resolve();
}

export function resetBookStore(): void {
  activeStore = createDefaultBookStore();
  bookOpQueue = Promise.resolve();
}

//sync hint for first render (does not read or parse the book body)
export function getSavedCustomSourceHint(): CustomSource {
  try {
    return localStorage.getItem(SOURCE_KEY) === 'book' ? 'book' : 'text';
  } catch {
    return 'text';
  }
}

export async function loadCustomSource(): Promise<CustomSource> {
  if (getSavedCustomSourceHint() !== 'book') return 'text';
  return (await loadBook()) ? 'book' : 'text';
}

export function saveCustomSource(source: CustomSource): void {
  try {
    localStorage.setItem(SOURCE_KEY, source);
  } catch {
    //storage unavailable; session still works, just won't persist
  }
}

export function createBook(
  title: string,
  sentences: SentenceItem[],
  order: SavedBook['order'],
  perSession: number
): SavedBook {
  return {
    version: 1,
    title,
    order,
    perSession,
    position: 0,
    savedAt: nextSavedAt(),
    sentences: sentences.map((s) => ({
      t: s.text,
      k: s.kana,
      d: s.difficulty,
      ...(s.rubyWords?.length ? { r: s.rubyWords } : {}),
      ...(s.nameWords?.length ? { n: s.nameWords } : {}),
    })),
  };
}

//returns false if both IndexedDB and localStorage fallback fail (e.g. quota exceeded)
export function saveBook(
  book: SavedBook,
  options: { writePosition?: boolean } = {}
): Promise<boolean> {
  const { writePosition = true } = options;
  //write initial position synchronously before async IDB work so in-flight typing progress is never clobbered
  let previousPosition: string | null = null;
  let writtenPosition: string | null = null;
  if (writePosition) {
    try {
      previousPosition = localStorage.getItem(POSITION_KEY);
      writtenPosition = String(book.position);
      localStorage.setItem(POSITION_KEY, writtenPosition);
    } catch {
      writtenPosition = null;
    }
  }
  const stamped: SavedBook = { ...book, savedAt: nextSavedAt() };
  return enqueueBookOp(async () => {
    let ok = false;
    try {
      ok = await activeStore.set(stamped);
    } catch {
      ok = false;
    }
    if (!ok && writtenPosition !== null) {
      //the previously stored book is still the one on disk: give it back its own position,
      //unless typing progress has moved POSITION_KEY on since we wrote it
      try {
        if (localStorage.getItem(POSITION_KEY) === writtenPosition) {
          if (previousPosition === null) localStorage.removeItem(POSITION_KEY);
          else localStorage.setItem(POSITION_KEY, previousPosition);
        }
      } catch {
        //ignore storage errors
      }
    }
    return ok;
  });
}

export function loadBookWithStatus(): Promise<LoadBookResult> {
  return enqueueBookOp(async (): Promise<LoadBookResult> => {
    try {
      const book = await activeStore.get();
      if (!book || book.version !== 1 || !Array.isArray(book.sentences) || book.sentences.length === 0) {
        return { ok: true, book: null };
      }
      const rawPos = localStorage.getItem(POSITION_KEY);
      const pos = rawPos !== null && rawPos !== '' ? Number(rawPos) : book.position;
      return {
        ok: true,
        book: {
          ...book,
          position: Number.isInteger(pos) && pos >= 0 ? pos % book.sentences.length : 0,
        },
      };
    } catch (error) {
      return { ok: false, error };
    }
  });
}

export async function loadBook(): Promise<SavedBook | null> {
  const result = await loadBookWithStatus();
  return result.ok ? result.book : null;
}

export function toSentenceItem(book: SavedBook, index: number): SentenceItem {
  const s = book.sentences[index];
  return {
    id: `${ID_PREFIX}${index}`,
    category: 'custom',
    text: s.t,
    kana: s.k,
    difficulty: s.d,
    source: book.title,
    ...(s.r ? { rubyWords: s.r } : {}),
    ...(s.n ? { nameWords: s.n } : {}),
  };
}

export function bookIndexFromId(id: string): number | null {
  if (!id.startsWith(ID_PREFIX)) return null;
  const raw = id.slice(ID_PREFIX.length);
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// sequential picks up from saved position (wrapping at the end) and shuffled draws fresh
export function sessionSentences(
  book: SavedBook,
  random: () => number = Math.random,
  startAt: number = book.position
): SentenceItem[] {
  const total = book.sentences.length;
  const count = book.perSession > 0 ? Math.min(book.perSession, total) : total;
  if (book.order === 'shuffled') {
    const indices = Array.from({ length: total }, (_, i) => i);
    for (let i = total - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices.slice(0, count).map((i) => toSentenceItem(book, i));
  }
  const start = ((startAt % total) + total) % total;
  return Array.from({ length: count }, (_, k) => toSentenceItem(book, (start + k) % total));
}

//wraps out-of-range positions into the book, like sessionSentences does
export function setBookPosition(position: number, total: number): number {
  const size = Math.max(1, Math.floor(total));
  const pos = ((Math.floor(position) % size) + size) % size;
  try {
    localStorage.setItem(POSITION_KEY, String(pos));
  } catch {
    // ignore storage errors
  }
  return pos;
}

export function advanceBookPosition(index: number, total: number): void {
  setBookPosition(index + 1, total);
}

export function resetBookPosition(): void {
  setBookPosition(0, 1);
}

export async function updateBookSettings(
  book: SavedBook,
  order: SavedBook['order'],
  perSession: number
): Promise<SavedBook> {
  if (book.order === order && book.perSession === perSession) return book;
  const updated: SavedBook = { ...book, order, perSession };
  //settings-only save must not overwrite POSITION_KEY (which may be reset or advanced concurrently)
  await saveBook(updated, { writePosition: false });
  return updated;
}

export function deleteBook(): Promise<void> {
  //clear localStorage keys synchronously so a slow IDB delete can never undo a subsequent import
  try {
    localStorage.removeItem(POSITION_KEY);
    localStorage.setItem(SOURCE_KEY, 'text');
  } catch {
    // ignore
  }
  return enqueueBookOp(async () => {
    try {
      await activeStore.delete();
    } catch {
      // ignore
    }
  });
}
