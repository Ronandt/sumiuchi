import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadHistory, loadPersonalBests, loadSettings, migrateCategoryId, saveRunResult } from './storage';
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
  beforeEach(() => store.clear());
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
});
