import { beforeEach, describe, expect, it } from 'vitest';
import type { SentenceItem } from '../types';
import {
  advanceBookPosition,
  bookIndexFromId,
  createBook,
  deleteBook,
  loadBook,
  loadCustomSource,
  resetBookPosition,
  saveBook,
  saveCustomSource,
  sessionSentences,
  updateBookSettings,
} from './bookLibrary';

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
  beforeEach(() => store.clear());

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

  it('round-trips through storage, keeping text, readings, level and furigana lists', () => {
    expect(saveBook(createBook('歌行燈', sentences, 'sequential', 100))).toBe(true);
    const book = loadBook()!;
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

  it('remembers progress across reloads and can start over', () => {
    saveBook(createBook('本', sentences, 'sequential', 3));
    advanceBookPosition(5, 10);
    expect(loadBook()!.position).toBe(6);
    expect(indices(sessionSentences(loadBook()!))).toEqual([6, 7, 8]);
    advanceBookPosition(9, 10);
    expect(loadBook()!.position).toBe(0);
    advanceBookPosition(4, 10);
    resetBookPosition();
    expect(loadBook()!.position).toBe(0);
  });

  it('custom source is "book" only when a saved book exists', () => {
    saveCustomSource('book');
    expect(loadCustomSource()).toBe('text');
    saveBook(createBook('本', sentences, 'sequential', 3));
    expect(loadCustomSource()).toBe('book');
  });

  it('changes order / per-session without re-importing, keeping progress', () => {
    saveBook(createBook('本', sentences, 'sequential', 3));
    advanceBookPosition(4, 10);
    const updated = updateBookSettings(loadBook()!, 'shuffled', 5);
    expect(updated).toMatchObject({ order: 'shuffled', perSession: 5 });
    const reloaded = loadBook()!;
    expect(reloaded).toMatchObject({ order: 'shuffled', perSession: 5, position: 5 });
    expect(sessionSentences(reloaded)).toHaveLength(5);
  });

  it('removes the book and its progress, falling back to pasted text', () => {
    saveBook(createBook('本', sentences, 'sequential', 3));
    saveCustomSource('book');
    advanceBookPosition(2, 10);
    deleteBook();
    expect(loadBook()).toBeNull();
    expect(loadCustomSource()).toBe('text');
    // a later import starts fresh at sentence 1
    saveBook(createBook('別の本', sentences, 'sequential', 3));
    expect(loadBook()!.position).toBe(0);
  });

  it('ignores non-book, empty, and negative sentence ids', () => {
    expect(bookIndexFromId('bg-01')).toBeNull();
    expect(bookIndexFromId('book-')).toBeNull();
    expect(bookIndexFromId('book--1')).toBeNull();
    expect(bookIndexFromId('book-0')).toBe(0);
    expect(bookIndexFromId('book-12')).toBe(12);
  });
});
