import { describe, expect, it } from 'vitest';
import { WORD_BANK, generateWordAssortments, getWordsForLevel, type WordLevel } from './words';
import { createEngineState, processKeystroke } from '../engine/typingEngine';
import { alignTextToKana } from '../engine/textAlignment';
import { usesOnlyBeginnerKanji } from './beginnerKanji';

const LEVELS: WordLevel[] = ['all', 'beginner', 'easy', 'normal', 'hard'];

describe('WORD_BANK', () => {
  it('has no duplicate entries', () => {
    const counts = new Map<string, number>();
    for (const w of WORD_BANK) counts.set(w.text, (counts.get(w.text) ?? 0) + 1);
    const dupes = [...counts].filter(([, n]) => n > 1).map(([text]) => text);
    expect(dupes).toEqual([]);
  });

  it('every word can be typed start to finish and aligns to its text', () => {
    const broken: string[] = [];
    for (const w of WORD_BANK) {
      const item = {
        id: 'test',
        category: 'words' as const,
        text: w.text,
        kana: w.kana,
        difficulty: Math.max(1, w.difficulty) as 1,
      };
      let state = createEngineState(item, true);
      for (let guard = 0; !state.isComplete && guard < 200; guard++) {
        const key = state.remainingRomajiHint[0];
        if (!key) break;
        const result = processKeystroke(state, key);
        if (!result.accepted) break;
        state = result.state;
      }
      const aligned = alignTextToKana(w.text, w.kana, true)
        .map((seg) => seg.text)
        .join('');
      if (!state.isComplete || aligned !== w.text) broken.push(w.text);
    }
    expect(broken).toEqual([]);
  });

  it('beginner words only use grade 1–2 kanji', () => {
    const tooHard = WORD_BANK.filter(
      (w) => w.difficulty === 0 && !usesOnlyBeginnerKanji(w.text)
    ).map((w) => w.text);
    expect(tooHard).toEqual([]);
  });

  it.each(LEVELS)('level "%s" has a usable pool', (level) => {
    expect(getWordsForLevel(level).length).toBeGreaterThanOrEqual(100);
  });
});

describe('generateWordAssortments', () => {
  it('produces exactly totalWords words when requested', () => {
    for (const total of [10, 25, 50, 100]) {
      const lines = generateWordAssortments(0, 9, 'all', total);
      const words = lines.flatMap((l) => l.text.split('　'));
      expect(words).toHaveLength(total);
    }
  });

  it('only uses words from the selected level', () => {
    const allowed = new Set(getWordsForLevel('beginner').map((w) => w.text));
    const lines = generateWordAssortments(5, 9, 'beginner');
    for (const word of lines.flatMap((l) => l.text.split('　'))) {
      expect(allowed.has(word)).toBe(true);
    }
  });

  it('gives every line a unique id across batches', () => {
    const ids = [...generateWordAssortments(3), ...generateWordAssortments(3)].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
