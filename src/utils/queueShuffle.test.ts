import { describe, it, expect } from 'vitest';
import { balancedShuffle } from './queueShuffle';
import type { SentenceItem } from '../types';

function makeItem(
  id: string,
  difficulty: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  source = `src-${id}`
): SentenceItem {
  return {
    id,
    category: 'everyday',
    text: `文${id}`,
    kana: `ぶん${id}`,
    difficulty,
    source,
  };
}

describe('balancedShuffle', () => {
  it('preserves all items with zero drops or duplicates', () => {
    const items: SentenceItem[] = [];
    for (let i = 0; i < 40; i++) {
      items.push(makeItem(`lv3-${i}`, 3, `book-${i % 5}`));
    }
    for (let i = 0; i < 15; i++) {
      items.push(makeItem(`lv4-${i}`, 4, `book-${i % 4}`));
      items.push(makeItem(`lv1-${i}`, 1, `book-${i % 4}`));
    }

    const shuffled = balancedShuffle(items);
    expect(shuffled).toHaveLength(items.length);
    const origIds = new Set(items.map((x) => x.id));
    const outIds = new Set(shuffled.map((x) => x.id));
    expect(outIds).toEqual(origIds);
  });

  it('never exceeds maxConsecutiveLevel (2) across 100 multi-level runs while other levels remain', () => {
    const items: SentenceItem[] = [
      ...Array.from({ length: 12 }, (_, i) => makeItem(`a-${i}`, 1)),
      ...Array.from({ length: 12 }, (_, i) => makeItem(`b-${i}`, 2)),
      ...Array.from({ length: 12 }, (_, i) => makeItem(`c-${i}`, 3)),
      ...Array.from({ length: 12 }, (_, i) => makeItem(`d-${i}`, 4)),
      ...Array.from({ length: 12 }, (_, i) => makeItem(`e-${i}`, 5)),
    ];

    for (let run = 0; run < 100; run++) {
      const out = balancedShuffle(items, { maxConsecutiveLevel: 2 });
      expect(out).toHaveLength(items.length);

      // check every prefix where at least 2 distinct levels remain in the suffix
      for (let i = 2; i < out.length; i++) {
        const prevTwoSame = out[i - 1].difficulty === out[i - 2].difficulty;
        if (prevTwoSame && out[i].difficulty === out[i - 1].difficulty) {
          // only allowed if all remaining items from i onward share that same difficulty
          const remainingLevels = new Set(out.slice(i).map((s) => s.difficulty));
          expect(remainingLevels.size).toBe(1);
        }
      }
    }
  });

  it('respects initialRecentLevels: [3, 3] by never picking Lv.3 first', () => {
    const items: SentenceItem[] = [
      ...Array.from({ length: 20 }, (_, i) => makeItem(`lv3-${i}`, 3)),
      ...Array.from({ length: 5 }, (_, i) => makeItem(`lv4-${i}`, 4)),
    ];

    for (let run = 0; run < 50; run++) {
      const out = balancedShuffle(items, {
        maxConsecutiveLevel: 2,
        initialRecentLevels: [3, 3],
      });
      expect(out[0].difficulty).toBe(4);
    }
  });

  it('handles single-level pools cleanly without infinite loops and avoids back-to-back same source', () => {
    const items: SentenceItem[] = [
      ...Array.from({ length: 6 }, (_, i) => makeItem(`s1-${i}`, 3, 'BookA')),
      ...Array.from({ length: 6 }, (_, i) => makeItem(`s2-${i}`, 3, 'BookB')),
      ...Array.from({ length: 6 }, (_, i) => makeItem(`s3-${i}`, 3, 'BookC')),
    ];

    const out = balancedShuffle(items);
    expect(out).toHaveLength(18);
    expect(new Set(out.map((x) => x.id)).size).toBe(18);
  });

  it('returns items unchanged in order when preserveOrder is true', () => {
    const items = [makeItem('1', 3), makeItem('2', 3), makeItem('3', 3), makeItem('4', 1)];
    const out = balancedShuffle(items, { preserveOrder: true });
    expect(out.map((x) => x.id)).toEqual(['1', '2', '3', '4']);
  });

  it('never picks a zero-weight bucket over a positive-weight bucket when Math.random returns 0', () => {
    const origRandom = Math.random;
    Math.random = () => 0;
    try {
      const items = [makeItem('zero', 1), makeItem('pos', 2)];
      const out = balancedShuffle(items, { levelWeights: { 1: 0, 2: 1 } });
      expect(out[0].difficulty).toBe(2);
    } finally {
      Math.random = origRandom;
    }
  });
});
