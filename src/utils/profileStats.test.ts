import { beforeEach, describe, expect, it } from 'vitest';
import type { RunResult } from '../types';
import {
  computeLevel,
  EMPTY_PROFILE,
  enrichProfileForSync,
  getAverageKpm,
  getAverageWpm,
  loadProfileStats,
  mergeProfileStats,
  recordPartialCharsInProfile,
  recordRunInProfile,
  saveProfileStats,
} from './profileStats';
import { savePersonalBests, saveRunResult } from './storage';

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

function fakeRun(overrides: Partial<RunResult> = {}): RunResult {
  return {
    id: 'r1',
    timestamp: 1000,
    category: 'all',
    modeLabel: '60s',
    kpm: 300,
    wpm: 60,
    accuracy: 98,
    correctKeystrokes: 200,
    mistypes: 4,
    sentencesCompleted: 5,
    maxStreak: 40,
    durationSeconds: 60,
    kpmHistory: [300],
    mistypedKana: {},
    ...overrides,
  };
}

describe('profileStats', () => {
  beforeEach(() => store.clear());

  it('computes levels smoothly from total characters', () => {
    expect(computeLevel(0).level).toBe(1);
    expect(computeLevel(149).level).toBe(1);
    expect(computeLevel(150).level).toBe(2);
    expect(computeLevel(600).level).toBe(3);
    expect(computeLevel(2400).level).toBe(5);
  });

  it('records runs and updates bests and rolling averages', () => {
    let stats = recordRunInProfile(EMPTY_PROFILE, fakeRun({ kpm: 300, wpm: 60, correctKeystrokes: 200 }));
    stats = recordRunInProfile(stats, fakeRun({ kpm: 400, wpm: 80, correctKeystrokes: 350 }));
    expect(stats.totalChars).toBe(550);
    expect(stats.totalRuns).toBe(2);
    expect(stats.bestKpm).toBe(400);
    expect(stats.bestWpm).toBe(80);
    expect(getAverageKpm(stats)).toBe(350);
    expect(getAverageWpm(stats)).toBe(70);
  });

  it('merges local and remote profiles without losing progress', () => {
    const local = {
      ...EMPTY_PROFILE,
      totalChars: 1200,
      totalRuns: 5,
      bestKpm: 420,
      bestWpm: 84,
      kpmSum: 1750,
      wpmSum: 350,
      updatedAt: 2000,
    };
    const remote = {
      ...EMPTY_PROFILE,
      totalChars: 2000,
      totalRuns: 8,
      bestKpm: 390,
      bestWpm: 78,
      kpmSum: 2640,
      wpmSum: 528,
      updatedAt: 1500,
    };
    const merged = mergeProfileStats(local, remote);
    expect(merged.totalChars).toBe(2000);
    expect(merged.totalRuns).toBe(8);
    expect(merged.bestKpm).toBe(420);
    expect(merged.bestWpm).toBe(84);
    expect(getAverageKpm(merged)).toBe(330);
  });

  it('merges convergently when totalRuns are equal using updatedAt and deterministic tie-breaks', () => {
    const older = {
      ...EMPTY_PROFILE,
      totalChars: 1000,
      totalRuns: 5,
      bestKpm: 350,
      bestWpm: 70,
      kpmSum: 1500,
      wpmSum: 300,
      updatedAt: 1000,
    };
    const newer = {
      ...EMPTY_PROFILE,
      totalChars: 1050,
      totalRuns: 5,
      bestKpm: 360,
      bestWpm: 72,
      kpmSum: 1600,
      wpmSum: 320,
      updatedAt: 2000,
    };
    expect(mergeProfileStats(older, newer)).toEqual(mergeProfileStats(newer, older));
    expect(mergeProfileStats(older, newer).kpmSum).toBe(1600);

    const sameTsA = { ...older, updatedAt: 2000, kpmSum: 1550, wpmSum: 310 };
    const sameTsB = { ...older, updatedAt: 2000, kpmSum: 1620, wpmSum: 324 };
    expect(mergeProfileStats(sameTsA, sameTsB)).toEqual(mergeProfileStats(sameTsB, sameTsA));
  });

  it('banks partial chars on restart without altering run count or bests', () => {
    const base = recordRunInProfile(EMPTY_PROFILE, fakeRun({ kpm: 300, wpm: 60, correctKeystrokes: 100 }));
    const next = recordPartialCharsInProfile(base, 85);
    expect(next.totalChars).toBe(185);
    expect(next.totalRuns).toBe(1);
    expect(next.bestWpm).toBe(60);
    expect(getAverageWpm(next)).toBe(60);
  });

  it('persists and reloads profile stats from localStorage', () => {
    const saved = recordRunInProfile(EMPTY_PROFILE, fakeRun({ correctKeystrokes: 450, kpm: 320, wpm: 64 }));
    saveProfileStats(saved);
    const loaded = loadProfileStats();
    expect(loaded.totalChars).toBe(450);
    expect(loaded.bestWpm).toBe(64);
  });

  it('merges synced personal bests and reveals conflict-free across devices', () => {
    const local = {
      ...EMPTY_PROFILE,
      totalRuns: 2,
      bests: {
        'everyday:30s': { kpm: 320, wpm: 64, accuracy: 97, timestamp: 1000 },
        'words:60s': { kpm: 250, wpm: 50, accuracy: 95, timestamp: 1000 },
      },
      reveals: {
        '日本\tにほん': { count: 3, level: 2 },
        '猫\tねこ': { count: 1, level: null },
      },
    };
    const remote = {
      ...EMPTY_PROFILE,
      totalRuns: 3,
      bests: {
        'everyday:30s': { kpm: 350, wpm: 70, accuracy: 99, timestamp: 2000 },
        'literary:60s': { kpm: 290, wpm: 58, accuracy: 96, timestamp: 2000 },
      },
      reveals: {
        '日本\tにほん': { count: 5, level: 1 },
        '猫\tねこ': { count: 1, level: 0 },
        '学校\tがっこう': { count: 2, level: 2 },
      },
    };

    const merged = mergeProfileStats(local, remote);
    expect(merged).toEqual(mergeProfileStats(remote, local));
    expect(merged.bests?.['everyday:30s'].kpm).toBe(350);
    expect(merged.bests?.['words:60s'].kpm).toBe(250);
    expect(merged.bests?.['literary:60s'].kpm).toBe(290);
    expect(merged.reveals?.['日本\tにほん']).toEqual({ count: 5, level: 1 });
    expect(merged.reveals?.['猫\tねこ']).toEqual({ count: 1, level: 0 });
    expect(merged.reveals?.['学校\tがっこう']).toEqual({ count: 2, level: 2 });
  });

  it('enriches profile for Drive sync from local bests and run history reveals', () => {
    savePersonalBests({
      'everyday:30s': { kpm: 310, wpm: 62, accuracy: 98, timestamp: 1500 },
    });
    saveRunResult(
      fakeRun({
        reveals: [
          { sentenceText: '日本を読む。', vocab: '日本', furigana: 'にほん', difficulty: 2 },
          { sentenceText: '日本を読む。', vocab: '日本', furigana: 'にほん', difficulty: 2 },
        ],
      })
    );

    const enriched = enrichProfileForSync(EMPTY_PROFILE);
    expect(enriched.bests?.['everyday:30s'].kpm).toBe(310);
    expect(enriched.reveals?.['日本\tにほん']).toEqual({ count: 2, level: 2 });
  });
});
