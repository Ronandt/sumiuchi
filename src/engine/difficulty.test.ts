import { describe, expect, it } from 'vitest';
import type { SentenceItem } from '../types';
import { classifySentence, isUncommonKanji } from './difficulty';

const packFiles = import.meta.glob<unknown>('../../public/packs/*.json', {
  eager: true,
  import: 'default',
});
const hasPacks = Object.keys(packFiles).length > 0;
const pack = (name: string) =>
  (packFiles[`../../public/packs/${name}.json`] ?? []) as SentenceItem[];

// lines whose stored level was tweaked after extraction
const HAND_EDITED = new Set([
  'pk-lt-0601', 'pk-lt-0602', // easy Advanced => Literature
  ...Array.from({ length: 10 }, (_, i) => `pk-ad-${String(551 + i).padStart(4, '0')}`), // name-only Esoteric → Advanced
]);
// EXCEPTION (as always): 鄴 (jis x 0212 place name) was counted as common by the old extractor, kept as is
const HAS_JIS_X0212 = /[鄴]/;

describe('isUncommonKanji (JIS Level 1 = common)', () => {
  it('treats everyday non-Jōyō kanji in JIS Level 1 as common', () => {
    for (const ch of '嘘噂噌嬉叩揃') expect(isUncommonKanji(ch), ch).toBe(false);
  });
  it('treats JIS Level 2 and rarer kanji as uncommon', () => {
    for (const ch of '呟淹躊躇鄴') expect(isUncommonKanji(ch), ch).toBe(true);
  });
  it('judges traditional glyph forms by their everyday form (吞気 = 呑気)', () => {
    for (const ch of '吞摑嚙蟬剝') expect(isUncommonKanji(ch), ch).toBe(false);
  });

  it('ignores kana, punctuation and 々', () => {
    for (const ch of 'あア、。々') expect(isUncommonKanji(ch), ch).toBe(false);
  });

  it('exempts the 8-word common-word allowlist from rare-kanji bumps while keeping rare compounds high', () => {
    expect(classifySentence('それはとても綺麗な花だった。').difficulty).toBeLessThanOrEqual(2);
    expect(classifySentence('綺麗な部屋だ。').difficulty).toBeLessThanOrEqual(3);
    expect(classifySentence('完璧な計画だ。').difficulty).toBeLessThanOrEqual(3);
    expect(classifySentence('嬉しい知らせを貰った。').difficulty).toBeLessThanOrEqual(2);
    expect(classifySentence('綺羅星のごとく現れた。').difficulty).toBeGreaterThanOrEqual(4);
  });

  it('floors familiar literary non-Jōyō words at Lv.3 without bumping them to Lv.5', () => {
    const haikyo = classifySentence('海岸にある廃墟で、クライマックスの舞台となる地下室の撮影が行われた。');
    expect(haikyo.difficulty).toBe(3);
    expect(haikyo.category).toBe('literature');
    // even a short light sentence with 廃墟 or 罠 never drops into Everyday (Lv.1-2)
    expect(classifySentence('古い廃墟だった。').difficulty).toBe(3);
    expect(classifySentence('それは罠だ。').difficulty).toBe(3);
  });

  it('recognizes CJK Extension A and Extension B kanji in isUncommonKanji and classifySentence', () => {
    expect(isUncommonKanji('𠮟')).toBe(false); // variant of JIS-1 叱
    expect(isUncommonKanji('𠮷')).toBe(true);
    expect(isUncommonKanji('㐀')).toBe(true);
    expect(classifySentence('𠮷野家で食べた。').difficulty).toBeGreaterThanOrEqual(4);
  });
});

describe.runIf(hasPacks)('classifySentence matches scripts/extract-corpus.py', () => {
  it.each(['everyday', 'literature', 'advanced', 'long', 'esoteric'])(
    'reproduces the stored level of every "%s" pack line',
    (name) => {
      // packs don't track ruby counts separately from names, so accept either rubyCount = 0 or >= 1
      const matches = (s: SentenceItem, rubyCount: number) => {
        const got = classifySentence(s.text, rubyCount, false, s.nameWords);
        return got.difficulty === s.difficulty && got.category === s.category;
      };
      const mismatches = pack(name)
        .filter((s) => !HAND_EDITED.has(s.id) && !HAS_JIS_X0212.test(s.text))
        .filter((s) => !matches(s, 0) && !matches(s, 1))
        .map((s) => {
          const got = classifySentence(s.text, 0, false, s.nameWords);
          return `${s.id} stored ${s.category}/${s.difficulty} got ${got.category}/${got.difficulty}: ${s.text}`;
        });
      expect(mismatches.slice(0, 10)).toEqual([]);
    }
  );
});
