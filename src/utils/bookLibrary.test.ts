import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SentenceItem } from '../types';
import {
  advanceBookPosition,
  bookIdOf,
  bookIndexFromId,
  createBook,
  deleteBook,
  deleteBookById,
  getSavedCustomSourceHint,
  loadBook,
  loadBookById,
  loadBooksWithStatus,
  loadBookWithStatus,
  loadCustomSource,
  MAX_SAVED_BOOKS,
  resetBookPosition,
  resetBookStore,
  saveBook,
  saveCustomSource,
  sessionSentences,
  setBookPosition,
  setBookStore,
  updateBookSettings,
} from './bookLibrary';
import {
  createIdbBookStore,
  createLocalStorageBookStore,
  createMemoryBookStore,
  createMigratingBookStore,
  LEGACY_BOOK_KEY,
  type BookStore,
} from './bookStore';

const POSITION_KEY = 'sumiuchi_book_position_v1';
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
  configurable: true,
});

const sentences: SentenceItem[] = Array.from({ length: 10 }, (_, i) => ({
  id: `epub-${i}`,
  category: 'custom',
  text: `文${i}です。`,
  kana: `ぶん${i}です。`,
  difficulty: 1,
  ...(i === 3 ? { nameWords: ['田中'], rubyWords: ['躊躇'] } : {}),
}));
const indices = (items: SentenceItem[]) => items.map((s) => bookIndexFromId(s.id));

describe('bookLibrary', () => {
  beforeEach(() => {
    store.clear();
    setBookStore(createMemoryBookStore());
  });

  afterEach(() => {
    resetBookStore();
  });

  it('Sequential: draws the next N from the saved position and wraps at the end', () => {
    const book = createBook('本', sentences, 'sequential', 4);
    expect(indices(sessionSentences(book))).toEqual([0, 1, 2, 3]);
    book.position = 8;
    expect(indices(sessionSentences(book))).toEqual([8, 9, 0, 1]);
  });

  it('Shuffled: draws from the whole book, not just the opening', () => {
    const book = createBook('本', sentences, 'shuffled', 4);
    const seen = new Set<number | null>();
    for (let i = 0; i < 50; i++) indices(sessionSentences(book)).forEach((n) => seen.add(n));
    expect(seen.size).toBe(10);
    expect(sessionSentences(book)).toHaveLength(4);
  });

  it('per-session 0 means the whole book', () => {
    expect(sessionSentences(createBook('本', sentences, 'sequential', 0))).toHaveLength(10);
  });

  it('round-trips through storage, keeping text, readings, level and furigana lists', async () => {
    expect(await saveBook(createBook('歌行燈', sentences, 'sequential', 100))).toBe(true);
    const book = (await loadBook())!;
    const third = sessionSentences(book)[3];
    expect(book.title).toBe('歌行燈');
    expect(third).toMatchObject({
      text: '文3です。',
      kana: 'ぶん3です。',
      source: '歌行燈',
      nameWords: ['田中'],
      rubyWords: ['躊躇'],
    });
  });

  it('remembers progress across reloads and can start over', async () => {
    await saveBook(createBook('本', sentences, 'sequential', 3));
    advanceBookPosition(5, 10);
    expect((await loadBook())!.position).toBe(6);
    expect(indices(sessionSentences((await loadBook())!))).toEqual([6, 7, 8]);
    advanceBookPosition(9, 10);
    expect((await loadBook())!.position).toBe(0);
    advanceBookPosition(4, 10);
    resetBookPosition();
    expect((await loadBook())!.position).toBe(0);
  });

  it('jumps to an exact sentence, wrapping out-of-range positions into the book', async () => {
    await saveBook(createBook('本', sentences, 'sequential', 3));
    expect(setBookPosition(7, 10)).toBe(7);
    expect(indices(sessionSentences((await loadBook())!))).toEqual([7, 8, 9]);
    expect(setBookPosition(12, 10)).toBe(2);
    expect(setBookPosition(-1, 10)).toBe(9);
    expect((await loadBook())!.position).toBe(9);
  });

  it('custom source is "book" only when a saved book exists', async () => {
    saveCustomSource('book');
    expect(getSavedCustomSourceHint()).toBe('book');
    expect(await loadCustomSource()).toBe('text');
    await saveBook(createBook('本', sentences, 'sequential', 3));
    expect(await loadCustomSource()).toBe('book');
  });

  it('changes order / per-session without re-importing, keeping progress', async () => {
    await saveBook(createBook('本', sentences, 'sequential', 3));
    advanceBookPosition(4, 10);
    const updated = await updateBookSettings((await loadBook())!, 'shuffled', 5);
    expect(updated).toMatchObject({ order: 'shuffled', perSession: 5 });
    const reloaded = (await loadBook())!;
    expect(reloaded).toMatchObject({ order: 'shuffled', perSession: 5, position: 5 });
    expect(sessionSentences(reloaded)).toHaveLength(5);
  });

  it('removes the book and its progress, falling back to pasted text', async () => {
    await saveBook(createBook('本', sentences, 'sequential', 3));
    saveCustomSource('book');
    advanceBookPosition(2, 10);
    await deleteBook();
    expect(await loadBook()).toBeNull();
    expect(await loadCustomSource()).toBe('text');
    // a later import starts fresh at sentence 1
    await saveBook(createBook('別の本', sentences, 'sequential', 3));
    expect((await loadBook())!.position).toBe(0);
  });

  it('ignores non-book, empty, and negative sentence ids', () => {
    expect(bookIndexFromId('bg-01')).toBeNull();
    expect(bookIndexFromId('book-')).toBeNull();
    expect(bookIndexFromId('book--1')).toBeNull();
    expect(bookIndexFromId('book-0')).toBe(0);
    expect(bookIndexFromId('book-12')).toBe(12);
  });
});

describe('BookStore migration & fallback', () => {
  beforeEach(() => store.clear());
  afterEach(() => resetBookStore());

  it('silently migrates a legacy localStorage book into the primary store and frees localStorage', async () => {
    const legacyBook = createBook('旧保存の本', sentences, 'sequential', 5);
    store.set(LEGACY_BOOK_KEY, JSON.stringify(legacyBook));

    const primary = createMemoryBookStore();
    const fallback = createLocalStorageBookStore();
    setBookStore(createMigratingBookStore(primary, fallback));

    const loaded = await loadBook();
    expect(loaded?.title).toBe('旧保存の本');
    expect((await primary.get())?.title).toBe('旧保存の本');
    expect(store.has(LEGACY_BOOK_KEY)).toBe(false);
  });

  it('falls back to localStorage when primary (IndexedDB) is unavailable or throws', async () => {
    const brokenPrimary: BookStore = {
      async get() {
        throw new Error('IndexedDB blocked');
      },
      async set() {
        throw new Error('IndexedDB blocked');
      },
      async delete() {
        throw new Error('IndexedDB blocked');
      },
    };
    const fallback = createLocalStorageBookStore();
    setBookStore(createMigratingBookStore(brokenPrimary, fallback));

    const book = createBook('フォールバック本', sentences, 'sequential', 4);
    expect(await saveBook(book)).toBe(true);
    expect(store.has(LEGACY_BOOK_KEY)).toBe(true);
    expect((await loadBook())?.title).toBe('フォールバック本');

    await deleteBook();
    expect(await loadBook()).toBeNull();
    expect(store.has(LEGACY_BOOK_KEY)).toBe(false);
  });

  it('clears stale legacy localStorage entries when writing to primary succeeds', async () => {
    store.set(LEGACY_BOOK_KEY, JSON.stringify(createBook('古い本', sentences, 'sequential', 2)));
    const primary = createMemoryBookStore();
    const fallback = createLocalStorageBookStore();
    setBookStore(createMigratingBookStore(primary, fallback));

    expect(await saveBook(createBook('新しい本', sentences, 'shuffled', 6))).toBe(true);
    expect(store.has(LEGACY_BOOK_KEY)).toBe(false);
    expect((await loadBook())?.title).toBe('新しい本');
  });

  it('keeps resetBookPosition(0) when updateBookSettings finishes asynchronously', async () => {
    const backing = createMemoryBookStore();
    let releaseSet: (() => void) | null = null;
    let delayNextSet = false;
    const slowStore: BookStore = {
      get: () => backing.get(),
      set: async (book) => {
        if (delayNextSet) {
          delayNextSet = false;
          await new Promise<void>((resolve) => {
            releaseSet = resolve;
          });
        }
        return backing.set(book);
      },
      delete: () => backing.delete(),
    };
    setBookStore(slowStore);

    await saveBook(createBook('本', sentences, 'sequential', 3));
    advanceBookPosition(4, 10);
    const loaded = (await loadBook())!;
    expect(loaded.position).toBe(5);

    delayNextSet = true;
    const settingsPromise = updateBookSettings(loaded, 'shuffled', 6);
    resetBookPosition();
    await Promise.resolve();
    releaseSet!();
    await settingsPromise;

    const reloaded = (await loadBook())!;
    expect(reloaded.position).toBe(0);
    expect(reloaded.order).toBe('shuffled');
    expect(reloaded.perSession).toBe(6);
  });

  it('preserves typing progress made while a slow saveBook is still in flight', async () => {
    const backing = createMemoryBookStore();
    let releaseSet: (() => void) | null = null;
    const slowStore: BookStore = {
      get: () => backing.get(),
      set: async (book) => {
        await new Promise<void>((resolve) => {
          releaseSet = resolve;
        });
        return backing.set(book);
      },
      delete: () => backing.delete(),
    };
    setBookStore(slowStore);

    const savePromise = saveBook(createBook('大きい本', sentences, 'sequential', 5));
    advanceBookPosition(0, 10);
    advanceBookPosition(1, 10);
    await Promise.resolve();
    releaseSet!();
    expect(await savePromise).toBe(true);

    expect((await loadBook())!.position).toBe(2);
  });

  it('distinguishes a primary read error from an empty store via loadBookWithStatus', async () => {
    const failingPrimary: BookStore = {
      async get() {
        throw new Error('IndexedDB transient read error');
      },
      async set() {
        return false;
      },
      async delete() {},
    };
    setBookStore(createMigratingBookStore(failingPrimary, createLocalStorageBookStore()));

    const errResult = await loadBookWithStatus();
    expect(errResult.ok).toBe(false);

    setBookStore(createMigratingBookStore(createMemoryBookStore(), createLocalStorageBookStore()));
    const emptyResult = await loadBookWithStatus();
    expect(emptyResult).toEqual({ ok: true, book: null });
  });

  it('loads the newer fallback book instead of a stale primary copy and migrates it back', async () => {
    const backing = createMemoryBookStore();
    let failWrites = false;
    const flakyPrimary: BookStore = {
      get: () => backing.get(),
      set: async (book) => {
        if (failWrites) throw new Error('IndexedDB write failed');
        return backing.set(book);
      },
      delete: async () => {
        if (failWrites) throw new Error('IndexedDB delete failed');
        return backing.delete();
      },
    };
    const fallback = createLocalStorageBookStore();
    setBookStore(createMigratingBookStore(flakyPrimary, fallback));

    expect(await saveBook(createBook('古い本', sentences, 'sequential', 3))).toBe(true);
    expect((await backing.get())?.title).toBe('古い本');

    //both primary set and delete fail -> newer book lives in fallback while older book remains in primary
    failWrites = true;
    expect(await saveBook(createBook('新しい本', sentences, 'shuffled', 5))).toBe(true);
    expect((await backing.get())?.title).toBe('古い本');
    expect(store.has(LEGACY_BOOK_KEY)).toBe(true);

    //once primary recovers, newer fallback copy wins and migrates back into primary
    failWrites = false;
    const loaded = await loadBook();
    expect(loaded?.title).toBe('新しい本');
    expect((await backing.get())?.title).toBe('新しい本');
    expect(store.has(LEGACY_BOOK_KEY)).toBe(false);
  });

  it('clears primary copy immediately when a fallback save succeeds and primary delete works', async () => {
    const backing = createMemoryBookStore();
    let failSet = false;
    const partialPrimary: BookStore = {
      get: () => backing.get(),
      set: async (book) => {
        if (failSet) throw new Error('QuotaExceededError');
        return backing.set(book);
      },
      delete: () => backing.delete(),
    };
    setBookStore(createMigratingBookStore(partialPrimary, createLocalStorageBookStore()));

    expect(await saveBook(createBook('古い本', sentences, 'sequential', 3))).toBe(true);
    failSet = true;
    expect(await saveBook(createBook('フォールバック本', sentences, 'sequential', 3))).toBe(true);
    expect(await backing.get()).toBeNull();
    expect((await loadBook())?.title).toBe('フォールバック本');
  });

  it('serializes a slow delete before a quick re-import so the new book and source stick', async () => {
    const backing = createMemoryBookStore();
    let releaseDelete: (() => void) | null = null;
    const slowDeleteStore: BookStore = {
      get: () => backing.get(),
      set: (book) => backing.set(book),
      delete: async () => {
        await new Promise<void>((resolve) => {
          releaseDelete = resolve;
        });
        return backing.delete();
      },
    };
    setBookStore(slowDeleteStore);

    await saveBook(createBook('削除する本', sentences, 'sequential', 3));
    saveCustomSource('book');

    const delPromise = deleteBook();
    expect(getSavedCustomSourceHint()).toBe('text');

    const savePromise = saveBook(createBook('すぐ入れた本', sentences, 'sequential', 4));
    saveCustomSource('book');

    await Promise.resolve();
    releaseDelete!();
    await Promise.all([delPromise, savePromise]);

    expect(getSavedCustomSourceHint()).toBe('book');
    expect(await loadCustomSource()).toBe('book');
    expect((await loadBook())?.title).toBe('すぐ入れた本');
  });

  it('closes a late IndexedDB connection if open succeeds after onblocked already rejected', async () => {
    const originalIndexedDB = globalThis.indexedDB;
    const fakeClose = vi.fn();
    const fakeDb = {
      close: fakeClose,
      onversionchange: null as (() => void) | null,
      objectStoreNames: { contains: () => true },
    };
    const fakeReq: {
      result: typeof fakeDb;
      error: Error | null;
      onupgradeneeded: (() => void) | null;
      onsuccess: (() => void) | null;
      onerror: (() => void) | null;
      onblocked: (() => void) | null;
    } = {
      result: fakeDb,
      error: null,
      onupgradeneeded: null,
      onsuccess: null,
      onerror: null,
      onblocked: null,
    };

    Object.defineProperty(globalThis, 'indexedDB', {
      value: {
        open: () => fakeReq,
      },
      configurable: true,
    });

    try {
      const idbStore = createIdbBookStore('test_db', 'books');
      const getPromise = idbStore.get();
      fakeReq.onblocked?.();
      await expect(getPromise).rejects.toThrow('IndexedDB open blocked');

      //if the other tab closes later and onsuccess fires, the orphaned connection must be closed
      fakeReq.onsuccess?.();
      expect(fakeClose).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIndexedDB,
        configurable: true,
      });
    }
  });
});

describe('saveBook position rollback on failure', () => {
  const failingStore: BookStore = {
    get: async () => null,
    set: async () => false,
    delete: async () => {},
  };

  beforeEach(() => store.clear());
  afterEach(() => resetBookStore());

  it('restores the previous book position when the new book cannot be stored', async () => {
    const backing = createMemoryBookStore();
    setBookStore(backing);
    const bookA = createBook('A', sentences, 'sequential', 0);
    await saveBook(bookA);
    advanceBookPosition(4, sentences.length);

    setBookStore({ ...failingStore, get: () => backing.get() });
    const ok = await saveBook(createBook('B', sentences, 'sequential', 0));
    expect(ok).toBe(false);

    const loaded = await loadBook();
    expect(loaded?.title).toBe('A');
    expect(loaded?.position).toBe(5);
  });

  it('removes the position when nothing was stored before a failed save', async () => {
    setBookStore(failingStore);
    expect(await saveBook(createBook('B', sentences, 'sequential', 0))).toBe(false);
    expect(store.has(POSITION_KEY)).toBe(false);
  });

  it('keeps typing progress made while the failed save was in flight', async () => {
    let release: (ok: boolean) => void = () => {};
    const started = new Promise<void>((resolveStarted) => {
      setBookStore({
        ...failingStore,
        set: () =>
          new Promise<boolean>((r) => {
            release = r;
            resolveStarted();
          }),
      });
    });
    const pending = saveBook(createBook('B', sentences, 'sequential', 0));
    advanceBookPosition(2, sentences.length);
    await started;
    release(false);
    expect(await pending).toBe(false);
    expect(store.get(POSITION_KEY)).toBe('3');
  });
});

describe('multi-book shelf', () => {
  beforeEach(() => {
    store.clear();
    setBookStore(createMemoryBookStore());
  });
  afterEach(() => resetBookStore());

  it('stores multiple books with independent bookmarks and caps the shelf at MAX_SAVED_BOOKS', async () => {
    const ids: string[] = [];
    for (let i = 1; i <= MAX_SAVED_BOOKS + 2; i++) {
      const b = createBook(`本${i}`, sentences, 'sequential', 5);
      expect(await saveBook(b)).toBe(true);
      const id = bookIdOf(b);
      ids.push(id);
      setBookPosition(i % sentences.length, sentences.length, id);
    }

    const res = await loadBooksWithStatus();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.books).toHaveLength(MAX_SAVED_BOOKS);
    //newest first, oldest two evicted
    expect(res.books.map((b) => b.title)).toEqual(['本7', '本6', '本5', '本4', '本3']);
    expect(res.activeBook?.title).toBe('本7');
    //each surviving book kept its own bookmark
    expect(res.books.map((b) => b.position)).toEqual([7, 6, 5, 4, 3]);
  });

  it('replaces an existing book with the same title instead of duplicating it', async () => {
    const a = createBook('吾輩は猫である', sentences, 'sequential', 5);
    await saveBook(a);
    const b = createBook('坊っちゃん', sentences, 'sequential', 5);
    await saveBook(b);
    const a2 = createBook('吾輩は猫である', sentences.slice(0, 5), 'shuffled', 3);
    await saveBook(a2);

    const res = await loadBooksWithStatus();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.books).toHaveLength(2);
    expect(res.books.map((x) => x.title)).toEqual(['吾輩は猫である', '坊っちゃん']);
    expect(res.books[0].total).toBe(5);
  });

  it('deleteBookById removes only that book and promotes the next remaining book', async () => {
    const a = createBook('一冊目', sentences, 'sequential', 5);
    await saveBook(a);
    setBookPosition(3, sentences.length, bookIdOf(a));

    const b = createBook('二冊目', sentences, 'sequential', 5);
    await saveBook(b);
    setBookPosition(6, sentences.length, bookIdOf(b));

    await deleteBookById(bookIdOf(b), a);
    const res = await loadBooksWithStatus();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.books).toHaveLength(1);
    expect(res.activeBook?.title).toBe('一冊目');
    expect(res.activeBook?.position).toBe(3);
  });

  it('createBook respects an initial startAt and clamps it to valid bounds', () => {
    const book = createBook('開始位置テスト', sentences, 'sequential', 5, [], 4);
    expect(book.position).toBe(4);
    const clampedHigh = createBook('上限テスト', sentences, 'sequential', 5, [], 999);
    expect(clampedHigh.position).toBe(sentences.length - 1);
    const clampedLow = createBook('下限テスト', sentences, 'sequential', 5, [], -3);
    expect(clampedLow.position).toBe(0);
  });
});

describe('lazy shelf loading', () => {
  function countingStore() {
    const inner = createMemoryBookStore();
    const reads = { all: 0, byId: [] as string[] };
    const counted: BookStore = {
      ...inner,
      getAll: () => {
        reads.all += 1;
        return inner.getAll!();
      },
      getById: (key) => {
        reads.byId.push(key);
        return inner.getById!(key);
      },
    };
    return { counted, reads };
  }

  beforeEach(() => store.clear());
  afterEach(() => resetBookStore());

  it('reads shelf metadata and only the active book body at startup', async () => {
    const { counted, reads } = countingStore();
    setBookStore(counted);
    const books = ['一', '二', '三'].map((t) => createBook(t, sentences, 'sequential', 3));
    for (const b of books) await saveBook(b);
    expect(reads.all).toBe(0);
    setBookPosition(4, sentences.length, bookIdOf(books[0]));

    const res = await loadBooksWithStatus();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.books.map((b) => [b.title, b.total])).toEqual([
      ['三', 10],
      ['二', 10],
      ['一', 10],
    ]);
    expect(res.books.find((b) => b.title === '一')?.position).toBe(4);
    expect(res.activeBook?.title).toBe('三');
    expect(reads.byId).toEqual([bookIdOf(books[2])]);
    expect(reads.all).toBe(0);

    reads.byId = [];
    const metaOnly = await loadBooksWithStatus({ loadActive: false });
    expect(metaOnly.ok && metaOnly.activeBook).toBe(null);
    expect(metaOnly.ok && metaOnly.activeMeta?.title).toBe('三');
    expect(reads.byId).toEqual([]);

    const other = await loadBookById(bookIdOf(books[0]));
    expect(other?.title).toBe('一');
    expect(other?.position).toBe(4);
    expect(other?.sentences).toHaveLength(10);
    expect(await loadBookById('missing')).toBeNull();
  });

  it('skips a shelf entry whose body is gone and activates the next book', async () => {
    const inner = createMemoryBookStore();
    const a = createBook('残る本', sentences, 'sequential', 3);
    const b = createBook('壊れた本', sentences, 'sequential', 3);
    setBookStore({ ...inner, getById: async (key) => (key === bookIdOf(b) ? null : inner.getById!(key)) });
    await saveBook(a);
    await saveBook(b);

    const res = await loadBooksWithStatus();
    expect(res.ok && res.activeBook?.title).toBe('残る本');
    expect(res.ok && res.books.map((m) => m.title)).toEqual(['残る本']);
  });

  it('prefers a newer fallback copy when loading a body by id', async () => {
    const primary = createMemoryBookStore();
    const book = createBook('本', sentences, 'sequential', 3);
    await primary.put!(bookIdOf(book), book);
    const newer = { ...book, title: '新しい版', savedAt: (book.savedAt ?? 0) + 10 };
    store.set(LEGACY_BOOK_KEY, JSON.stringify(newer));
    setBookStore(createMigratingBookStore(primary, createLocalStorageBookStore()));

    expect((await loadBookById(bookIdOf(book)))?.title).toBe('新しい版');
  });
});
