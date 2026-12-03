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

function createDefaultBookStore(): BookStore {
  return createMigratingBookStore(createIdbBookStore(), createLocalStorageBookStore());
}

let activeStore: BookStore = createDefaultBookStore();

export function setBookStore(store: BookStore): void {
  activeStore = store;
}

export function resetBookStore(): void {
  activeStore = createDefaultBookStore();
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
export async function saveBook(book: SavedBook): Promise<boolean> {
  let wroteBook = false;
  try {
    wroteBook = await activeStore.set(book);
    if (!wroteBook) return false;
    localStorage.setItem(POSITION_KEY, String(book.position));
    return true;
  } catch {
    if (wroteBook) {
      try {
        localStorage.removeItem(POSITION_KEY);
      } catch {
        //ignore
      }
    }
    return false;
  }
}

export async function loadBook(): Promise<SavedBook | null> {
  try {
    const book = await activeStore.get();
    if (!book || book.version !== 1 || !Array.isArray(book.sentences) || book.sentences.length === 0) {
      return null;
    }
    const rawPos = localStorage.getItem(POSITION_KEY);
    const pos = rawPos !== null && rawPos !== '' ? Number(rawPos) : book.position;
    return {
      ...book,
      position: Number.isInteger(pos) && pos >= 0 ? pos % book.sentences.length : 0,
    };
  } catch {
    return null;
  }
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
export function sessionSentences(book: SavedBook, random: () => number = Math.random): SentenceItem[] {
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
  const start = ((book.position % total) + total) % total;
  return Array.from({ length: count }, (_, k) => toSentenceItem(book, (start + k) % total));
}

export function advanceBookPosition(index: number, total: number): void {
  try {
    localStorage.setItem(POSITION_KEY, String((index + 1) % Math.max(1, total)));
  } catch {
    // ignore storage errors
  }
}

export function resetBookPosition(): void {
  try {
    localStorage.setItem(POSITION_KEY, '0');
  } catch {
    // ignore
  }
}

export async function updateBookSettings(
  book: SavedBook,
  order: SavedBook['order'],
  perSession: number
): Promise<SavedBook> {
  if (book.order === order && book.perSession === perSession) return book;
  const updated: SavedBook = { ...book, order, perSession };
  await saveBook(updated);
  return updated;
}

export async function deleteBook(): Promise<void> {
  try {
    await activeStore.delete();
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(POSITION_KEY);
    localStorage.setItem(SOURCE_KEY, 'text');
  } catch {
    // ignore
  }
}
