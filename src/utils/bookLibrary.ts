import type { SentenceItem } from '../types';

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

const BOOK_KEY = 'sumiuchi_book_v1';
const SOURCE_KEY = 'sumiuchi_custom_source_v1';
//stored separately so saving progress doesn't rewrite the whole book
const POSITION_KEY = 'sumiuchi_book_position_v1';
const ID_PREFIX = 'book-';

export type CustomSource = 'text' | 'book';

export function loadCustomSource(): CustomSource {
  try {
    return localStorage.getItem(SOURCE_KEY) === 'book' && loadBook() ? 'book' : 'text';
  } catch {
    return 'text';
  }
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

//returns false if edge cases like storage quota exceeded
export function saveBook(book: SavedBook): boolean {
  let wroteBook = false;
  try {
    localStorage.setItem(BOOK_KEY, JSON.stringify(book));
    wroteBook = true;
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

export function loadBook(): SavedBook | null {
  try {
    const raw = localStorage.getItem(BOOK_KEY);
    if (!raw) return null;
    const book = JSON.parse(raw) as SavedBook;
    if (book?.version !== 1 || !Array.isArray(book.sentences) || book.sentences.length === 0) {
      return null;
    }
    const pos = Number(localStorage.getItem(POSITION_KEY));
    book.position = Number.isInteger(pos) && pos >= 0 ? pos % book.sentences.length : 0;
    return book;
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


export function updateBookSettings(
  book: SavedBook,
  order: SavedBook['order'],
  perSession: number
): SavedBook {
  if (book.order === order && book.perSession === perSession) return book;
  const updated = { ...book, order, perSession };
  saveBook(updated);
  return updated;
}

export function deleteBook(): void {
  try {
    localStorage.removeItem(BOOK_KEY);
    localStorage.removeItem(POSITION_KEY);
    localStorage.setItem(SOURCE_KEY, 'text');
  } catch {
    // ignore 
  }
}
