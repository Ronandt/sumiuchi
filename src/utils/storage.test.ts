import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  clearHistory,
  flushHistory,
  loadHistory,
  loadPersonalBests,
  loadSettings,
  migrateCategoryId,
  saveRunResult,
} from './storage';
import type { RunResult } from '../types';

//local storage for test env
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

const best = (kpm: number) => ({ kpm, wpm: kpm / 5, accuracy: 100, timestamp: 0 });

describe('category id migration (news/hard/abyss → popular/advanced/esoteric)', () => {
  beforeEach(() => store.clear());
  //legacy lol
  it('maps old ids and leaves current ones alone', () => {
    expect(migrateCategoryId('news')).toBe('popular');
    expect(migrateCategoryId('hard')).toBe('advanced');
    expect(migrateCategoryId('abyss')).toBe('esoteric');
    expect(migrateCategoryId('literature')).toBe('literature');
    expect(migrateCategoryId('words')).toBe('words');
  });

  it('migrates saved history entries', () => {
    store.set(
      'sumiuchi_history_v1',
      JSON.stringify([{ id: 'a', category: 'abyss' }, { id: 'b', category: 'everyday' }])
    );
    expect(loadHistory().map((r) => r.category)).toEqual(['esoteric', 'everyday']);
  });

  it('re-keys personal bests and keeps the higher score when old and new collide', () => {
    store.set(
      'sumiuchi_bests_v1',
      JSON.stringify({
        'hard:60s': best(400),
        'advanced:60s': best(350),
        'news:30s': best(300),
        overall: best(400),
      })
    );
    const bests = loadPersonalBests();
    expect(Object.keys(bests).sort()).toEqual(['advanced:60s', 'overall', 'popular:30s']);
    expect(bests['advanced:60s'].kpm).toBe(400);
  });

  it('skips corrupted history and bests entries without wiping valid rows, and ignores prototype keys', () => {
    expect(migrateCategoryId('toString')).toBe('toString');
    expect(migrateCategoryId('constructor')).toBe('constructor');

    store.set(
      'sumiuchi_history_v1',
      JSON.stringify([null, 42, { bad: true }, { id: 'ok', category: 'abyss' }])
    );
    const loadedHistory = loadHistory();
    expect(loadedHistory).toHaveLength(1);
    expect(loadedHistory[0].id).toBe('ok');
    expect(loadedHistory[0].category).toBe('esoteric');

    store.set(
      'sumiuchi_bests_v1',
      JSON.stringify({
        'bad:30s': null,
        'everyday:30s': best(320),
        'nan:30s': { kpm: 'oops' },
      })
    );
    const loadedBests = loadPersonalBests();
    expect(Object.keys(loadedBests)).toEqual(['everyday:30s']);
    expect(loadedBests['everyday:30s'].kpm).toBe(320);
  });
});

describe('default settings', () => {
  beforeEach(() => store.clear());

  it('defaults showKana, showRomaji, strictIme, and mixCustomIntoAll to false', () => {
    expect(DEFAULT_SETTINGS.showKana).toBe(false);
    expect(DEFAULT_SETTINGS.showRomaji).toBe(false);
    expect(DEFAULT_SETTINGS.strictIme).toBe(false);
    expect(DEFAULT_SETTINGS.mixCustomIntoAll).toBe(false);
    const loaded = loadSettings();
    expect(loaded.showKana).toBe(false);
    expect(loaded.showRomaji).toBe(false);
    expect(loaded.strictIme).toBe(false);
    expect(loaded.mixCustomIntoAll).toBe(false);
  });
});

describe('new best', () => {
  beforeEach(() => {
    clearHistory();
    store.clear();
  });
  const run = (kpm: number): RunResult => ({
    id: String(kpm), timestamp: kpm, category: 'everyday', modeLabel: '30s', kpm, wpm: kpm / 5, accuracy: 100,
    correctKeystrokes: 0, mistypes: 0, sentencesCompleted: 0, maxStreak: 0, durationSeconds: 30, kpmHistory: [], mistypedKana: {},
  });

  it('does not stamp the first run in a mode, only runs that beat a previous one', () => {
    expect(saveRunResult(run(200)).isNewBest).toBe(false);
    expect(saveRunResult(run(180)).isNewBest).toBe(false);
    expect(saveRunResult(run(200)).isNewBest).toBe(false);
    expect(saveRunResult(run(230)).isNewBest).toBe(true);
    expect(loadPersonalBests()['everyday:30s'].kpm).toBe(230);
  });

  it('still saves personal bests and trims history when localStorage hits quota', () => {
    const bigSentence = { id: 's1', category: 'everyday' as const, text: 'x'.repeat(400), kana: 'x'.repeat(400), difficulty: 1 as const };
    const existing = Array.from({ length: 15 }, (_, i) => ({ ...run(100 + i), id: `old-${i}`, sentences: [bigSentence] }));
    store.set('sumiuchi_history_v1', JSON.stringify(existing));

    const origSetItem = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => {
      if (k === 'sumiuchi_history_v1' && v.length > 4000) {
        throw new Error('QuotaExceededError');
      }
      origSetItem(k, v);
    };
    try {
      const saved = saveRunResult({ ...run(350), id: 'new-best', sentences: [bigSentence] });
      expect(loadPersonalBests()['everyday:30s'].kpm).toBe(350);
      expect(saved.history[0].id).toBe('new-best');
      flushHistory();
      expect(loadHistory()[0].id).toBe('new-best');
    } finally {
      localStorage.setItem = origSetItem;
    }
  });

  it('keeps 500 runs and drops sentence lists past the newest 250', () => {
    const sentence = { id: 's1', category: 'everyday' as const, text: '本', kana: 'ほん', difficulty: 1 as const };
    const existing = Array.from({ length: 520 }, (_, i) => ({ ...run(100), id: `old-${i}`, sentences: [sentence] }));
    store.set('sumiuchi_history_v1', JSON.stringify(existing));

    const { history } = saveRunResult({ ...run(100), id: 'new', sentences: [sentence] });
    expect(history).toHaveLength(500);
    expect(history[0].id).toBe('new');
    expect(history[249].sentences).toHaveLength(1);
    expect(history[250].sentences).toBeUndefined();
    flushHistory();
    expect(loadHistory()).toHaveLength(500);
  });

  it('defers the history write and keeps runs another tab saved meanwhile', () => {
    const mine = saveRunResult({ ...run(100), id: 'mine', timestamp: 300 }, []);
    expect(mine.history.map((r) => r.id)).toEqual(['mine']);
    expect(store.get('sumiuchi_history_v1')).toBeUndefined();
    expect(loadHistory()[0].id).toBe('mine');

    store.set('sumiuchi_history_v1', JSON.stringify([{ ...run(90), id: 'other-tab', timestamp: 200 }]));
    flushHistory();
    expect(loadHistory().map((r) => r.id)).toEqual(['mine', 'other-tab']);
  });
});
