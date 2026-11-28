import { describe, expect, it } from 'vitest';
import { kanjiFillPercent, splitMorae, splitReadingPerKanji } from './kanjiProgress';

describe('splitMorae', () => {
  it('joins small kana into the previous mora', () => {
    expect(splitMorae('しょくぎょう').map((m) => m.text)).toEqual(['しょ', 'く', 'ぎょ', 'う']);
  });
});

describe('splitReadingPerKanji', () => {
  it.each([
    ['てきせいしょくぎょう', 4, [2, 2, 2, 2]], //適性職業
    ['しゃしん', 2, [1, 2]], //写真
    ['がっこう', 2, [2, 2]], //学校
    ['にほん', 2, [1, 2]], //日本 
    ['とうきょう', 2, [2, 2]], //東京
    ['けいざい', 2, [2, 2]], //経済
    ['こころざし', 1, [5]], //志
  ])('%s over %i kanji', (kana, count, sizes) => {
    expect(splitReadingPerKanji(kana, count)).toEqual(sizes);
  });

  it('gives up when there are fewer morae than kanji', () => {
    expect(splitReadingPerKanji('きょ', 2)).toBeNull();
  });
});

describe('kanjiFillPercent', () => {
  it('ends exactly at a kanji edge once its reading is typed (適性 of 適性職業)', () => {
    expect(kanjiFillPercent('てきせいしょくぎょう', 4, 4)).toBe(50);
  });

  it('fills partway through the kanji being typed', () => {
    expect(kanjiFillPercent('てきせいしょくぎょう', 1, 4)).toBe(13);
  });

  it('handles digraph readings (写 = しゃ)', () => {
    expect(kanjiFillPercent('しゃしん', 2, 2)).toBe(50);
  });

  it('is 0 before typing and 100 when complete', () => {
    expect(kanjiFillPercent('がっこう', 0, 2)).toBe(0);
    expect(kanjiFillPercent('がっこう', 4, 2)).toBe(100);
  });

  it('falls back to proportional by mora when the split fails', () => {
    expect(kanjiFillPercent('きょ', 1, 2)).toBe(0);
  });
});
