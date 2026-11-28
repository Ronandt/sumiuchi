import { describe, expect, it } from 'vitest';
import type { FuriganaPrefs, TextSegment } from '../types';
import {
  DEFAULT_FURIGANA,
  applyFuriganaOption,
  isFuriganaOn,
  isFuriganaOptionActive,
  normalizeFurigana,
  shouldShowFurigana,
} from './furigana';

const seg = (text: string, reading = 'よみ'): TextSegment => ({
  text,
  kind: 'kanji',
  kanaStart: 0,
  kanaEnd: reading.length,
  reading,
});
const sentence = { nameWords: ['武藤'], rubyWords: ['身嗜み'] };
const prefs = (names: boolean, rare: boolean, all = false): FuriganaPrefs => ({ names, rare, all });

describe('shouldShowFurigana', () => {
  const name = seg('武藤'); //name with common kanji
  const rareKanji = seg('躊躇');
  const publisherRuby = seg('身嗜み');
  const common = seg('学校');

  it('names only: just proper nouns', () => {
    const p = prefs(true, false);
    expect([name, rareKanji, publisherRuby, common].map((s) => shouldShowFurigana(s, sentence, p))).toEqual([
      true, false, false, false,
    ]);
  });

  it('rare only: rare kanji and publisher ruby, not names', () => {
    const p = prefs(false, true);
    expect([name, rareKanji, publisherRuby, common].map((s) => shouldShowFurigana(s, sentence, p))).toEqual([
      false, true, true, false,
    ]);
  });

  it('names + rare: both sets', () => {
    const p = prefs(true, true);
    expect([name, rareKanji, publisherRuby, common].map((s) => shouldShowFurigana(s, sentence, p))).toEqual([
      true, true, true, false,
    ]);
  });

  it('all: every kanji word; off: none', () => {
    expect(shouldShowFurigana(common, sentence, prefs(false, false, true))).toBe(true);
    expect(shouldShowFurigana(name, sentence, prefs(false, false))).toBe(false);
  });

  it('never shows furigana on kana segments or segments without a reading', () => {
    expect(shouldShowFurigana({ ...common, kind: 'kana' }, sentence, prefs(false, false, true))).toBe(false);
    expect(shouldShowFurigana({ ...common, reading: undefined }, sentence, prefs(false, false, true))).toBe(false);
  });
});

describe('picker behaviour', () => {
  it('Names and Rare toggle independently', () => {
    let p = applyFuriganaOption(prefs(false, false), 'names');
    expect(p).toEqual(prefs(true, false));
    p = applyFuriganaOption(p, 'rare');
    expect(p).toEqual(prefs(true, true));
    p = applyFuriganaOption(p, 'names');
    expect(p).toEqual(prefs(false, true));
  });

  it('All and Off are exclusive', () => {
    expect(applyFuriganaOption(prefs(true, true), 'all')).toEqual(prefs(false, false, true));
    expect(applyFuriganaOption(prefs(false, false, true), 'rare')).toEqual(prefs(false, true));
    expect(applyFuriganaOption(prefs(true, true), 'off')).toEqual(prefs(false, false));
  });

  it('active state matches the toggles', () => {
    expect(isFuriganaOptionActive(prefs(false, false), 'off')).toBe(true);
    expect(isFuriganaOptionActive(prefs(true, true), 'names')).toBe(true);
    expect(isFuriganaOptionActive(prefs(true, true), 'rare')).toBe(true);
    expect(isFuriganaOptionActive(prefs(true, false, true), 'names')).toBe(false);
    expect(isFuriganaOn(prefs(false, false))).toBe(false);
  });
});

describe('normalizeFurigana (saved settings)', () => {
  it('converts the old single-choice values', () => {
    expect(normalizeFurigana('off')).toEqual(prefs(false, false));
    expect(normalizeFurigana('names')).toEqual(prefs(true, false));
    expect(normalizeFurigana('rare')).toEqual(prefs(true, true));
    expect(normalizeFurigana('all')).toEqual(prefs(false, false, true));
  });

  it('reads the new object format and falls back to the default', () => {
    expect(normalizeFurigana({ names: false, rare: true, all: false })).toEqual(prefs(false, true));
    expect(normalizeFurigana(undefined)).toEqual(DEFAULT_FURIGANA);
    expect(normalizeFurigana(42)).toEqual(DEFAULT_FURIGANA);
  });
});
