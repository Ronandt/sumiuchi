import type { BookChapter, SentenceItem } from '../types';
import {
  CURRENT_BOOK_KEY,
  bookMetaOf,
  createIdbBookStore,
  createLocalStorageBookStore,
  createMigratingBookStore,
  type BookMeta,
  type BookStore,
} from './bookStore';

export type { BookMeta, BookStore } from './bookStore';
export { bookMetaOf } from './bookStore';

export const MAX_SAVED_BOOKS = 5;

//saved EPUB book stored in IndexedDB so Sequential practice continues where you stopped
export interface SavedBook {
  version: 1;
  id?: string;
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
  //missing on books imported before chapters were kept
  chapters?: BookChapter[];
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
const POSITIONS_MAP_KEY = 'sumiuchi_book_positions_v1';
const ACTIVE_BOOK_ID_KEY = 'sumiuchi_active_book_id_v1';
const ID_PREFIX = 'book-';

export type CustomSource = 'text' | 'book';

export type LoadBookResult =
  | { ok: true; book: SavedBook | null }
  | { ok: false; error: unknown };

export type LoadBooksResult =
  | { ok: true; books: BookMeta[]; activeMeta: BookMeta | null; activeBook: SavedBook | null }
  | { ok: false; error: unknown };

export function bookIdOf(book: Pick<SavedBook, 'id'>): string {
  return book.id ?? CURRENT_BOOK_KEY;
}

function loadPositionsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(POSITIONS_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function savePositionsMap(map: Record<string, number>): void {
  try {
    localStorage.setItem(POSITIONS_MAP_KEY, JSON.stringify(map));
  } catch {
    //ignore storage errors
  }
}

function getSavedActiveBookId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_BOOK_ID_KEY);
  } catch {
    return null;
  }
}

export function saveActiveBookId(id: string | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_BOOK_ID_KEY, id);
    else localStorage.removeItem(ACTIVE_BOOK_ID_KEY);
  } catch {
    //ignore storage errors
  }
}

async function readMetas(): Promise<BookMeta[]> {
  if (activeStore.getAllMeta) return activeStore.getAllMeta();
  if (activeStore.getAll) return (await activeStore.getAll()).map((b) => bookMetaOf(b));
  const single = await activeStore.get();
  return single ? [bookMetaOf(single)] : [];
}

async function readBody(id: string): Promise<SavedBook | null> {
  if (activeStore.getById) return activeStore.getById(id);
  if (activeStore.getAll) return (await activeStore.getAll()).find((b) => bookIdOf(b) === id) ?? null;
  const single = await activeStore.get();
  return single && bookIdOf(single) === id ? single : null;
}

function isUsableBody(b: SavedBook | null): b is SavedBook {
  return !!b && b.version === 1 && Array.isArray(b.sentences) && b.sentences.length > 0;
}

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
  perSession: number,
  chapters: BookChapter[] = [],
  startAt = 0
): SavedBook {
  const savedAt = nextSavedAt();
  const position =
    sentences.length > 0 && Number.isFinite(startAt)
      ? Math.min(Math.max(0, Math.floor(startAt)), sentences.length - 1)
      : 0;
  return {
    version: 1,
    id: `b-${savedAt}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    order,
    perSession,
    position,
    savedAt,
    sentences: sentences.map((s) => ({
      t: s.text,
      k: s.kana,
      d: s.difficulty,
      ...(s.rubyWords?.length ? { r: s.rubyWords } : {}),
      ...(s.nameWords?.length ? { n: s.nameWords } : {}),
    })),
    ...(chapters.length > 1 ? { chapters } : {}),
  };
}

//returns false if both IndexedDB and localStorage fallback fail (e.g. quota exceeded)
//prune: false skips the shelf cleanup (reads every book) when only an existing book's settings changed
export function saveBook(
  book: SavedBook,
  options: { writePosition?: boolean; prune?: boolean } = {}
): Promise<boolean> {
  const { writePosition = true, prune = true } = options;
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
  const id = bookIdOf(stamped);
  if (writePosition) {
    saveActiveBookId(id);
    const map = loadPositionsMap();
    map[id] = stamped.position;
    savePositionsMap(map);
  }
  return enqueueBookOp(async () => {
    let ok = false;
    try {
      ok = activeStore.put ? await activeStore.put(id, stamped) : await activeStore.set(stamped);
    } catch {
      ok = false;
    }
    if (ok && prune && (activeStore.getAllMeta || activeStore.getAll) && activeStore.remove) {
      //evict older duplicate-title copies and cap the shelf at MAX_SAVED_BOOKS
      try {
        const all = await readMetas();
        const toRemove = new Set<string>();
        const kept: BookMeta[] = [];
        for (const existing of all) {
          const eid = existing.id;
          if (eid === id) {
            kept.push(existing);
            continue;
          }
          if (existing.title === stamped.title) {
            toRemove.add(eid);
            continue;
          }
          kept.push(existing);
        }
        for (const extra of kept.slice(MAX_SAVED_BOOKS)) {
          toRemove.add(extra.id);
        }
        if (toRemove.size > 0) {
          const map = loadPositionsMap();
          for (const rid of toRemove) {
            await activeStore.remove(rid).catch(() => {});
            delete map[rid];
          }
          savePositionsMap(map);
        }
      } catch {
        //non-fatal shelf pruning error
      }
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

interface PositionContext {
  activeId: string | null;
  positionsMap: Record<string, number>;
  legacyPos: number | null;
}

function readPositionContext(): PositionContext {
  const rawPos = localStorage.getItem(POSITION_KEY);
  const parsedPos = rawPos !== null && rawPos !== '' ? Number(rawPos) : NaN;
  return {
    activeId: getSavedActiveBookId(),
    positionsMap: loadPositionsMap(),
    legacyPos: Number.isInteger(parsedPos) && parsedPos >= 0 ? parsedPos : null,
  };
}

function resolvePosition(id: string, total: number, stored: number, ctx: PositionContext): number {
  let pos: number | undefined = ctx.positionsMap[id];
  if (pos === undefined && (id === ctx.activeId || ctx.activeId === null) && ctx.legacyPos !== null) {
    pos = ctx.legacyPos;
  }
  return pos !== undefined && Number.isInteger(pos) && pos >= 0 ? pos % total : stored % total;
}

function hydrateBody(body: SavedBook, id: string, ctx: PositionContext): SavedBook {
  return { ...body, id, position: resolvePosition(id, body.sentences.length, body.position, ctx) };
}

export function loadBooksWithStatus(options: { loadActive?: boolean } = {}): Promise<LoadBooksResult> {
  const { loadActive = true } = options;
  return enqueueBookOp(async (): Promise<LoadBooksResult> => {
    try {
      const metas = (await readMetas()).filter((m) => m.total > 0);
      const ctx = readPositionContext();
      let books = metas.map((m) => ({ ...m, position: resolvePosition(m.id, m.total, m.position, ctx) }));
      const pickActive = () =>
        (ctx.activeId ? books.find((b) => b.id === ctx.activeId) : null) ?? books[0] ?? null;
      let activeMeta = pickActive();
      let activeBook: SavedBook | null = null;
      while (loadActive && activeMeta) {
        const body = await readBody(activeMeta.id);
        if (isUsableBody(body)) {
          activeBook = hydrateBody(body, activeMeta.id, ctx);
          break;
        }
        //meta without a body: skip it
        const missing = activeMeta.id;
        books = books.filter((b) => b.id !== missing);
        activeMeta = pickActive();
      }
      return { ok: true, books, activeMeta, activeBook };
    } catch (error) {
      return { ok: false, error };
    }
  });
}

export function loadBookById(id: string): Promise<SavedBook | null> {
  return enqueueBookOp(async () => {
    try {
      const body = await readBody(id);
      return isUsableBody(body) ? hydrateBody(body, id, readPositionContext()) : null;
    } catch {
      return null;
    }
  });
}

export function loadBookWithStatus(): Promise<LoadBookResult> {
  return loadBooksWithStatus().then((res) =>
    res.ok ? { ok: true, book: res.activeBook } : { ok: false, error: res.error }
  );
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
export function setBookPosition(position: number, total: number, bookId?: string): number {
  const size = Math.max(1, Math.floor(total));
  const pos = ((Math.floor(position) % size) + size) % size;
  try {
    localStorage.setItem(POSITION_KEY, String(pos));
    const targetId = bookId ?? getSavedActiveBookId();
    if (targetId) {
      const map = loadPositionsMap();
      map[targetId] = pos;
      savePositionsMap(map);
    }
  } catch {
    // ignore storage errors
  }
  return pos;
}

export function advanceBookPosition(index: number, total: number, bookId?: string): void {
  setBookPosition(index + 1, total, bookId);
}

export function resetBookPosition(bookId?: string): void {
  setBookPosition(0, 1, bookId);
}

export async function updateBookSettings(
  book: SavedBook,
  order: SavedBook['order'],
  perSession: number
): Promise<SavedBook> {
  if (book.order === order && book.perSession === perSession) return book;
  const updated: SavedBook = { ...book, order, perSession };
  //settings-only save must not overwrite POSITION_KEY (which may be reset or advanced concurrently)
  await saveBook(updated, { writePosition: false, prune: false });
  return updated;
}

export function deleteBookById(
  id: string,
  nextActive?: Pick<SavedBook, 'id' | 'position'> | null
): Promise<void> {
  try {
    const map = loadPositionsMap();
    delete map[id];
    savePositionsMap(map);
    if (nextActive) {
      const nextId = bookIdOf(nextActive);
      saveActiveBookId(nextId);
      localStorage.setItem(POSITION_KEY, String(nextActive.position));
    } else if (getSavedActiveBookId() === id || !nextActive) {
      localStorage.removeItem(POSITION_KEY);
      saveActiveBookId(null);
      localStorage.setItem(SOURCE_KEY, 'text');
    }
  } catch {
    // ignore
  }
  return enqueueBookOp(async () => {
    try {
      if (activeStore.remove) await activeStore.remove(id);
      else await activeStore.delete();
    } catch {
      // ignore
    }
  });
}

export function deleteBook(): Promise<void> {
  //clear localStorage keys synchronously so a slow IDB delete can never undo a subsequent import
  const activeId = getSavedActiveBookId();
  try {
    localStorage.removeItem(POSITION_KEY);
    saveActiveBookId(null);
    if (activeId) {
      const map = loadPositionsMap();
      delete map[activeId];
      savePositionsMap(map);
    }
    localStorage.setItem(SOURCE_KEY, 'text');
  } catch {
    // ignore
  }
  return enqueueBookOp(async () => {
    try {
      if (activeId && activeStore.remove) await activeStore.remove(activeId);
      await activeStore.delete();
    } catch {
      // ignore
    }
  });
}
