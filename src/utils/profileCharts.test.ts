import { describe, expect, it } from 'vitest';
import type { CategoryId, RunResult, WordReveal } from '../types';
import {
  buildSpeedTrend,
  getCategoryBreakdown,
  getTrendModeOptions,
} from './profileCharts';

function makeRun(
  id: string,
  overrides: Partial<RunResult> = {}
): RunResult {
  const kpm = overrides.kpm ?? 300;
  return {
    id,
    timestamp: Number(id),
    category: 'everyday',
    modeLabel: '30s',
    kpm,
    wpm: overrides.wpm ?? Math.round(kpm / 5),
    accuracy: 95,
    correctKeystrokes: 150,
    mistypes: 5,
    sentencesCompleted: 4,
    maxStreak: 40,
    durationSeconds: 30,
    kpmHistory: [],
    mistypedKana: {},
    ...overrides,
  };
}

const reveal = (vocab: string): WordReveal => ({
  sentenceText: `${vocab}。`,
  vocab,
  furigana: 'よみ',
});

describe('buildSpeedTrend', () => {
  it('orders oldest to newest and computes trailing rolling KPM & WPM averages', () => {
    //history is newest-first: 400 (newest), 300, 200 (oldest)
    const history = [
      makeRun('3', { kpm: 400, wpm: 80 }),
      makeRun('2', { kpm: 300, wpm: 60 }),
      makeRun('1', { kpm: 200, wpm: 40 }),
    ];

    const pts = buildSpeedTrend(history, 'all', 2);
    expect(pts.map((p) => [p.run.id, p.kpm, p.wpm, p.avgKpm, p.avgWpm])).toEqual([
      ['1', 200, 40, 200, 40],
      ['2', 300, 60, 250, 50],
      ['3', 400, 80, 350, 70],
    ]);
  });

  it('filters by modeLabel when requested', () => {
    const history = [
      makeRun('3', { modeLabel: '1文', kpm: 500 }),
      makeRun('2', { modeLabel: '30s', kpm: 320 }),
      makeRun('1', { modeLabel: '30s', kpm: 280 }),
    ];
    const pts = buildSpeedTrend(history, '30s', 10);
    expect(pts.map((p) => p.run.id)).toEqual(['1', '2']);
    expect(pts[1].avgKpm).toBe(300);
    expect(pts[1].avgWpm).toBe(60);
  });
});

describe('getTrendModeOptions', () => {
  it('returns only modes with at least 2 runs in standard order', () => {
    const history = [
      makeRun('5', { modeLabel: '1文' }),
      makeRun('4', { modeLabel: '30s' }),
      makeRun('3', { modeLabel: '60s' }),
      makeRun('2', { modeLabel: '1文' }),
      makeRun('1', { modeLabel: '30s' }),
    ];
    expect(getTrendModeOptions(history)).toEqual(['30s', '1文']);
  });
});

describe('getCategoryBreakdown', () => {
  it('aggregates avg/best KPM & WPM, accuracy, and reveals per line in curriculum order', () => {
    const history = [
      makeRun('4', {
        category: 'literature' as CategoryId,
        kpm: 250,
        wpm: 50,
        accuracy: 92,
        sentencesCompleted: 2,
        reveals: [reveal('憂鬱'), reveal('齟齬'), reveal('黎明')],
      }),
      makeRun('3', {
        category: 'everyday',
        kpm: 400,
        wpm: 80,
        accuracy: 98,
        sentencesCompleted: 5,
        reveals: [reveal('今日')],
      }),
      makeRun('2', {
        category: 'everyday',
        kpm: 300,
        wpm: 60,
        accuracy: 94,
        sentencesCompleted: 5,
        reveals: [],
      }),
      makeRun('1', {
        category: 'words',
        kpm: 450,
        wpm: 90,
        accuracy: 99,
        sentencesCompleted: 3,
      }),
    ];

    expect(getCategoryBreakdown(history)).toEqual([
      {
        category: 'everyday',
        runs: 2,
        avgKpm: 350,
        avgWpm: 70,
        bestKpm: 400,
        bestWpm: 80,
        avgAccuracy: 96,
        revealsPerLine: 0.1,
      },
      {
        category: 'literature',
        runs: 1,
        avgKpm: 250,
        avgWpm: 50,
        bestKpm: 250,
        bestWpm: 50,
        avgAccuracy: 92,
        revealsPerLine: 1.5,
      },
      {
        category: 'words',
        runs: 1,
        avgKpm: 450,
        avgWpm: 90,
        bestKpm: 450,
        bestWpm: 90,
        avgAccuracy: 99,
        revealsPerLine: null,
      },
    ]);
  });

  it('excludes legacy runs without reveals and word-mode runs from revealsPerLine', () => {
    const history = [
      //legacy run (no reveals property): 20 lines shouldn't dilute revealsPerLine
      makeRun('3', { category: 'everyday', sentencesCompleted: 20 }),
      //word-mode run saved under custom: shouldn't dilute revealsPerLine
      makeRun('2', { category: 'everyday', modeLabel: '25語', sentencesCompleted: 10, reveals: [] }),
      //tracked run: 2 reveals across 2 lines => 1.0
      makeRun('1', {
        category: 'everyday',
        sentencesCompleted: 2,
        reveals: [reveal('日本'), reveal('東京')],
      }),
    ];
    const [row] = getCategoryBreakdown(history);
    expect(row.runs).toBe(3);
    expect(row.revealsPerLine).toBe(1);
  });
});
