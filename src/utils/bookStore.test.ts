import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { SavedBook } from './bookLibrary';
import { createIdbBookStore } from './bookStore';

const book = (id: string, title: string, n: number, savedAt: number): SavedBook => ({
  version: 1,
  id,
  title,
  order: 'sequential',
  perSession: 5,
  position: 1,
  savedAt,
  sentences: Array.from({ length: n }, (_, i) => ({ t: `文${i}`, k: `ぶん${i}`, d: 0 })),
});

let dbSeq = 0;
const freshDbName = () => `books_test_${++dbSeq}`;

function openV1(name: string, books: SavedBook[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('books');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('books', 'readwrite');
      for (const b of books) tx.objectStore('books').put(b, b.id);
      //pre-shelf copy under 'current', no id
      tx.objectStore('books').put({ ...book('x', '昔の本', 2, 1), id: undefined }, 'current');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

describe('IndexedDB book store', () => {
  it('builds meta records for books saved in the v1 single-store layout', async () => {
    const name = freshDbName();
    await openV1(name, [book('b-1', '一冊目', 3, 10), book('b-2', '二冊目', 7, 20)]);

    const store = createIdbBookStore(name);
    const metas = await store.getAllMeta!();
    expect(metas).toEqual([
      { id: 'b-2', title: '二冊目', order: 'sequential', perSession: 5, position: 1, savedAt: 20, total: 7 },
      { id: 'b-1', title: '一冊目', order: 'sequential', perSession: 5, position: 1, savedAt: 10, total: 3 },
      { id: 'current', title: '昔の本', order: 'sequential', perSession: 5, position: 1, savedAt: 1, total: 2 },
    ]);
    expect((await store.getById!('b-1'))?.sentences).toHaveLength(3);
    expect((await store.getById!('current'))?.id).toBe('current');
    expect(await store.getById!('nope')).toBeNull();
  });

  it('keeps meta records in step with put, set and remove', async () => {
    const store = createIdbBookStore(freshDbName());
    await store.put!('b-1', book('b-1', '一冊目', 3, 10));
    await store.put!('b-2', book('b-2', '二冊目', 4, 20));
    await store.put!('b-1', { ...book('b-1', '一冊目', 6, 30), order: 'shuffled' });
    await store.set(book('c', '単体', 2, 5));
    await store.remove!('b-2');

    const metas = await store.getAllMeta!();
    expect(metas.map((m) => [m.id, m.total, m.order])).toEqual([
      ['b-1', 6, 'shuffled'],
      ['c', 2, 'sequential'],
    ]);
    expect((await store.getById!('c'))?.title).toBe('単体');
    await store.delete();
    expect((await store.getAllMeta!()).map((m) => m.id)).toEqual(['b-1']);
  });
});
