import type { BookChapter } from '../types';
import type { SavedBook } from './bookLibrary';

export interface BookMeta {
  id: string;
  title: string;
  order: SavedBook['order'];
  perSession: number;
  position: number;
  savedAt?: number;
  total: number;
  chapters?: BookChapter[];
}

//storage-agnostic persistence contract for EPUB books (IndexedDB, localStorage fallback, or in-memory for tests)
export interface BookStore {
  get(): Promise<SavedBook | null>;
  set(book: SavedBook): Promise<boolean>;
  delete(): Promise<void>;
  //optional multi-book shelf operations (implemented by IndexedDB & memory stores)
  getAll?(): Promise<SavedBook[]>;
  getAllMeta?(): Promise<BookMeta[]>;
  getById?(key: string): Promise<SavedBook | null>;
  put?(key: string, book: SavedBook): Promise<boolean>;
  remove?(key: string): Promise<void>;
}

const DEFAULT_DB_NAME = 'sumiuchi_books_v1';
const DEFAULT_STORE_NAME = 'books';
const DEFAULT_META_STORE_NAME = 'book_meta';
const DB_VERSION = 2;
export const CURRENT_BOOK_KEY = 'current';
export const LEGACY_BOOK_KEY = 'sumiuchi_book_v1';

export function isValidSavedBook(raw: unknown): raw is SavedBook {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const book = raw as Partial<SavedBook>;
  return book.version === 1 && Array.isArray(book.sentences) && book.sentences.length > 0;
}

export function bookMetaOf(book: SavedBook, key?: string): BookMeta {
  return {
    id: book.id ?? key ?? CURRENT_BOOK_KEY,
    title: book.title,
    order: book.order,
    perSession: book.perSession,
    position: book.position,
    ...(book.savedAt !== undefined ? { savedAt: book.savedAt } : {}),
    total: book.sentences.length,
    ...(book.chapters?.length ? { chapters: book.chapters } : {}),
  };
}

function isValidBookMeta(raw: unknown): raw is BookMeta {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const m = raw as Partial<BookMeta>;
  return typeof m.id === 'string' && typeof m.title === 'string' && typeof m.total === 'number' && m.total > 0;
}

const bySavedAtDesc = (a: { savedAt?: number }, b: { savedAt?: number }) => (b.savedAt ?? 0) - (a.savedAt ?? 0);
const withId = (book: SavedBook, key = CURRENT_BOOK_KEY): SavedBook => (book.id ? book : { ...book, id: key });

export function createIdbBookStore(
  dbName = DEFAULT_DB_NAME,
  storeName = DEFAULT_STORE_NAME,
  metaStoreName = DEFAULT_META_STORE_NAME
): BookStore {
  let dbPromise: Promise<IDBDatabase> | null = null;

  const openDb = (): Promise<IDBDatabase> => {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB unavailable'));
    }
    if (dbPromise) return dbPromise;

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let req: IDBOpenDBRequest;
      try {
        req = indexedDB.open(dbName, DB_VERSION);
      } catch (err) {
        dbPromise = null;
        reject(err);
        return;
      }

      let settled = false;
      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        dbPromise = null;
        reject(err);
      };

      req.onupgradeneeded = () => {
        const db = req.result;
        const tx = req.transaction;
        const books = db.objectStoreNames.contains(storeName)
          ? tx?.objectStore(storeName)
          : db.createObjectStore(storeName);
        if (!db.objectStoreNames.contains(metaStoreName)) {
          const meta = db.createObjectStore(metaStoreName);
          //v1 -> v2: backfill meta for books already saved
          const cursorReq = books?.openCursor();
          if (cursorReq) {
            cursorReq.onsuccess = () => {
              const cursor = cursorReq.result;
              if (!cursor) return;
              if (isValidSavedBook(cursor.value)) {
                meta.put(bookMetaOf(cursor.value, String(cursor.key)), cursor.key);
              }
              cursor.continue();
            };
          }
        }
      };

      req.onsuccess = () => {
        const db = req.result;
        //if onblocked already rejected this open, close the late connection so it cannot block future upgrades
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      req.onerror = () => {
        fail(req.error ?? new Error('Failed to open IndexedDB'));
      };

      req.onblocked = () => {
        fail(new Error('IndexedDB open blocked'));
      };
    });

    return dbPromise;
  };

  return {
    async get(): Promise<SavedBook | null> {
      const db = await openDb();
      return new Promise<SavedBook | null>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(CURRENT_BOOK_KEY);
        req.onsuccess = () => {
          resolve(isValidSavedBook(req.result) ? req.result : null);
        };
        req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read aborted'));
      });
    },

    async set(book: SavedBook): Promise<boolean> {
      const db = await openDb();
      return new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction([storeName, metaStoreName], 'readwrite');
        tx.objectStore(storeName).put(book, CURRENT_BOOK_KEY);
        tx.objectStore(metaStoreName).put(bookMetaOf(book, CURRENT_BOOK_KEY), CURRENT_BOOK_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      });
    },

    async delete(): Promise<void> {
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction([storeName, metaStoreName], 'readwrite');
        tx.objectStore(storeName).delete(CURRENT_BOOK_KEY);
        tx.objectStore(metaStoreName).delete(CURRENT_BOOK_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB delete aborted'));
      });
    },

    async getAll(): Promise<SavedBook[]> {
      const db = await openDb();
      return new Promise<SavedBook[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const keysReq = store.getAllKeys();
        const valsReq = store.getAll();
        tx.oncomplete = () => {
          const keys = keysReq.result ?? [];
          const vals = valsReq.result ?? [];
          const books: SavedBook[] = [];
          for (let i = 0; i < vals.length; i++) {
            const raw = vals[i];
            if (!isValidSavedBook(raw)) continue;
            const key = String(keys[i] ?? raw.id ?? CURRENT_BOOK_KEY);
            books.push(raw.id ? raw : { ...raw, id: key });
          }
          books.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
          resolve(books);
        };
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB readAll failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB readAll aborted'));
      });
    },

    async getAllMeta(): Promise<BookMeta[]> {
      const db = await openDb();
      return new Promise<BookMeta[]>((resolve, reject) => {
        const tx = db.transaction(metaStoreName, 'readonly');
        const req = tx.objectStore(metaStoreName).getAll();
        tx.oncomplete = () => {
          const metas = (req.result ?? []).filter(isValidBookMeta);
          resolve(metas.sort(bySavedAtDesc));
        };
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB meta read failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB meta read aborted'));
      });
    },

    async getById(key: string): Promise<SavedBook | null> {
      const db = await openDb();
      return new Promise<SavedBook | null>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => {
          if (isValidSavedBook(req.result)) return resolve(withId(req.result, key));
          if (key === CURRENT_BOOK_KEY) return resolve(null);
          //set() keeps a book under 'current' even when it carries its own id
          const cur = store.get(CURRENT_BOOK_KEY);
          cur.onsuccess = () => resolve(isValidSavedBook(cur.result) && cur.result.id === key ? cur.result : null);
          cur.onerror = () => reject(cur.error ?? new Error('IndexedDB read failed'));
        };
        req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB read aborted'));
      });
    },

    async put(key: string, book: SavedBook): Promise<boolean> {
      const db = await openDb();
      return new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction([storeName, metaStoreName], 'readwrite');
        tx.objectStore(storeName).put(book, key);
        tx.objectStore(metaStoreName).put(bookMetaOf(book, key), key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      });
    },

    async remove(key: string): Promise<void> {
      const db = await openDb();
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction([storeName, metaStoreName], 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.objectStore(metaStoreName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB delete aborted'));
      });
    },
  };
}

export function createLocalStorageBookStore(key = LEGACY_BOOK_KEY): BookStore {
  return {
    async get(): Promise<SavedBook | null> {
      try {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return isValidSavedBook(parsed) ? parsed : null;
      } catch {
        return null;
      }
    },

    async set(book: SavedBook): Promise<boolean> {
      try {
        if (typeof localStorage === 'undefined') return false;
        localStorage.setItem(key, JSON.stringify(book));
        return true;
      } catch {
        return false;
      }
    },

    async delete(): Promise<void> {
      try {
        if (typeof localStorage === 'undefined') return;
        localStorage.removeItem(key);
      } catch {
        //ignore storage errors
      }
    },
  };
}

export function createMemoryBookStore(initial: SavedBook | null = null): BookStore {
  const map = new Map<string, SavedBook>();
  if (initial) map.set(initial.id ?? CURRENT_BOOK_KEY, structuredClone(initial));
  return {
    async get(): Promise<SavedBook | null> {
      const direct = map.get(CURRENT_BOOK_KEY);
      if (direct) return structuredClone(direct);
      const first = [...map.values()].sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
      return first ? structuredClone(first) : null;
    },
    async set(book: SavedBook): Promise<boolean> {
      map.set(CURRENT_BOOK_KEY, structuredClone(book));
      return true;
    },
    async delete(): Promise<void> {
      map.delete(CURRENT_BOOK_KEY);
    },
    async getAll(): Promise<SavedBook[]> {
      return [...map.entries()]
        .map(([k, v]) => structuredClone(v.id ? v : { ...v, id: k }))
        .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
    },
    async getAllMeta(): Promise<BookMeta[]> {
      return [...map.entries()].map(([k, v]) => bookMetaOf(v, k)).sort(bySavedAtDesc);
    },
    async getById(key: string): Promise<SavedBook | null> {
      const direct = map.get(key);
      if (direct) return structuredClone(withId(direct, key));
      const current = map.get(CURRENT_BOOK_KEY);
      return current?.id === key ? structuredClone(current) : null;
    },
    async put(key: string, book: SavedBook): Promise<boolean> {
      map.set(key, structuredClone(book));
      return true;
    },
    async remove(key: string): Promise<void> {
      map.delete(key);
    },
  };
}

//tries primary (IndexedDB) first; migrates newer/legacy localStorage books into primary,
//clears stale primary copies on fallback saves, and rethrows primary errors when fallback is empty
export function createMigratingBookStore(primary: BookStore, fallback: BookStore): BookStore {
  return {
    async get(): Promise<SavedBook | null> {
      let fromPrimary: SavedBook | null = null;
      let primaryError: unknown = null;
      try {
        fromPrimary = await primary.get();
      } catch (err) {
        primaryError = err;
      }

      const fromFallback = await fallback.get();

      if (primaryError !== null) {
        if (fromFallback) return fromFallback;
        throw primaryError;
      }

      if (fromPrimary && fromFallback) {
        if ((fromFallback.savedAt ?? 0) > (fromPrimary.savedAt ?? 0)) {
          try {
            const migrated = await primary.set(fromFallback);
            if (migrated) await fallback.delete();
          } catch {
            //keep fallback copy if migration fails
          }
          return fromFallback;
        }
        await fallback.delete().catch(() => {});
        return fromPrimary;
      }

      if (fromPrimary) return fromPrimary;
      if (!fromFallback) return null;

      try {
        const migrated = await primary.set(fromFallback);
        if (migrated) await fallback.delete();
      } catch {
        //keep fallback copy intact if migration write fails
      }
      return fromFallback;
    },

    async set(book: SavedBook): Promise<boolean> {
      try {
        const ok = await primary.set(book);
        if (ok) {
          await fallback.delete();
          return true;
        }
      } catch {
        //fall through to localStorage fallback
      }
      const savedFallback = await fallback.set(book);
      if (savedFallback) {
        //best-effort removal so an older primary copy can't shadow the fallback save
        await primary.delete().catch(() => {});
      }
      return savedFallback;
    },

    async delete(): Promise<void> {
      await Promise.allSettled([primary.delete(), fallback.delete()]);
    },

    async getAll(): Promise<SavedBook[]> {
      let fromPrimary: SavedBook[] = [];
      let primaryError: unknown = null;
      try {
        if (primary.getAll) {
          fromPrimary = await primary.getAll();
        } else {
          const single = await primary.get();
          fromPrimary = single ? [single.id ? single : { ...single, id: CURRENT_BOOK_KEY }] : [];
        }
      } catch (err) {
        primaryError = err;
      }

      const fromFallback = await fallback.get();
      if (primaryError !== null) {
        if (fromFallback) {
          return [fromFallback.id ? fromFallback : { ...fromFallback, id: CURRENT_BOOK_KEY }];
        }
        throw primaryError;
      }

      if (fromFallback) {
        const fbId = fromFallback.id ?? CURRENT_BOOK_KEY;
        const fbBook = fromFallback.id ? fromFallback : { ...fromFallback, id: fbId };
        const existingIdx = fromPrimary.findIndex((b) => (b.id ?? CURRENT_BOOK_KEY) === fbId);
        const existing = existingIdx >= 0 ? fromPrimary[existingIdx] : null;
        if (!existing || (fbBook.savedAt ?? 0) > (existing.savedAt ?? 0)) {
          try {
            const migrated = primary.put
              ? await primary.put(fbId, fbBook)
              : await primary.set(fbBook);
            if (migrated) await fallback.delete();
          } catch {
            //keep fallback copy if migration fails
          }
          if (existingIdx >= 0) fromPrimary[existingIdx] = fbBook;
          else fromPrimary.unshift(fbBook);
        } else {
          await fallback.delete().catch(() => {});
        }
      }

      return fromPrimary.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
    },

    async getAllMeta(): Promise<BookMeta[]> {
      let fromPrimary: BookMeta[] = [];
      let primaryError: unknown = null;
      try {
        if (primary.getAllMeta) {
          fromPrimary = await primary.getAllMeta();
        } else if (primary.getAll) {
          fromPrimary = (await primary.getAll()).map((b) => bookMetaOf(b));
        } else {
          const single = await primary.get();
          fromPrimary = single ? [bookMetaOf(single)] : [];
        }
      } catch (err) {
        primaryError = err;
      }

      const fromFallback = await fallback.get();
      if (primaryError !== null) {
        if (fromFallback) return [bookMetaOf(fromFallback)];
        throw primaryError;
      }

      if (fromFallback) {
        const fbBook = withId(fromFallback);
        const fbMeta = bookMetaOf(fbBook);
        const existingIdx = fromPrimary.findIndex((m) => m.id === fbMeta.id);
        const existing = existingIdx >= 0 ? fromPrimary[existingIdx] : null;
        if (!existing || (fbMeta.savedAt ?? 0) > (existing.savedAt ?? 0)) {
          try {
            const migrated = primary.put
              ? await primary.put(fbMeta.id, fbBook)
              : await primary.set(fbBook);
            if (migrated) await fallback.delete();
          } catch {
            //keep fallback copy if migration fails
          }
          if (existingIdx >= 0) fromPrimary[existingIdx] = fbMeta;
          else fromPrimary.unshift(fbMeta);
        } else {
          await fallback.delete().catch(() => {});
        }
      }

      return fromPrimary.sort(bySavedAtDesc);
    },

    async getById(key: string): Promise<SavedBook | null> {
      let fromPrimary: SavedBook | null = null;
      let primaryError: unknown = null;
      try {
        if (primary.getById) {
          fromPrimary = await primary.getById(key);
        } else {
          const single = await primary.get();
          fromPrimary = single && (single.id ?? CURRENT_BOOK_KEY) === key ? withId(single) : null;
        }
      } catch (err) {
        primaryError = err;
      }
      //a newer fallback copy wins when its migration back into primary failed
      const fromFallback = await fallback.get();
      if (fromFallback && (fromFallback.id ?? CURRENT_BOOK_KEY) === key) {
        if (!fromPrimary || (fromFallback.savedAt ?? 0) > (fromPrimary.savedAt ?? 0)) {
          return withId(fromFallback);
        }
      }
      if (primaryError !== null) throw primaryError;
      return fromPrimary;
    },

    async put(key: string, book: SavedBook): Promise<boolean> {
      try {
        const ok = primary.put ? await primary.put(key, book) : await primary.set(book);
        if (ok) {
          await fallback.delete();
          return true;
        }
      } catch {
        //fall through to localStorage fallback
      }
      const savedFallback = await fallback.set(book);
      if (savedFallback) {
        await (primary.remove ? primary.remove(key) : primary.delete()).catch(() => {});
      }
      return savedFallback;
    },

    async remove(key: string): Promise<void> {
      await Promise.allSettled([
        primary.remove ? primary.remove(key) : primary.delete(),
        fallback.delete(),
      ]);
    },
  };
}
