import { describe, expect, it } from 'vitest';
import type { SentenceItem } from '../types';
import { createEngineState } from '../engine/typingEngine';
import { buildRunResult, countImeCommit, countKeystroke, emptyCounters } from './counters';
import { buildQueue, isLastLine, normalizeModeForCategory, preferMidLengthOpener } from './queue';

const line = (text: string, i = 0): SentenceItem => ({ id: `t${i}`, category: 'custom', text, kana: text, difficulty: 1 });

describe('countKeystroke', () => {
  it('builds a streak on hits and resets it on a miss, tallying the missed kana', () => {
    let c = emptyCounters();
    c = countKeystroke(c, true, 'か', false);
    c = countKeystroke(c, true, 'か', false);
    c = countKeystroke(c, false, 'き', false);
    c = countKeystroke(c, true, 'き', true);
    expect(c).toMatchObject({ correctKeystrokes: 3, mistypes: 1, streak: 1, maxStreak: 2, sentencesCompleted: 1 });
    expect(c.mistypedKana).toEqual({ き: 1 });
  });

  it('does not mutate the previous counters', () => {
    const prev = emptyCounters();
    countKeystroke(prev, false, 'あ', false);
    expect(prev.mistypedKana).toEqual({});
  });
});

describe('countImeCommit', () => {
  it('adds keystroke and mistyped-kana deltas from the engine', () => {
    const prev = createEngineState(line('あいう'), true);
    const next = { ...prev, correctKeystrokes: prev.correctKeystrokes + 4, mistypedKana: { い: 2 } };
    const c = countImeCommit(emptyCounters(), prev, next, 2, 1, false);
    expect(c).toMatchObject({ correctKeystrokes: 4, mistypes: 1, streak: 0 });
    expect(c.mistypedKana).toEqual({ い: 2 });
  });
});

describe('buildRunResult', () => {
  it('computes kpm, floors accuracy and dedupes typed lines', () => {
    const counters = { ...emptyCounters(), correctKeystrokes: 283, mistypes: 1 };
    const r = buildRunResult({
      counters,
      category: 'custom',
      mode: { type: 'time', seconds: 60 },
      customLineCount: 0,
      startedAt: 1_000,
      now: 61_000,
      kpmSamples: [100],
      typedSentences: [line('あ'), line('あ'), line('い', 1)],
      reveals: [],
    });
    expect(r.kpm).toBe(283);
    expect(r.accuracy).toBe(99);
    expect(r.modeLabel).toBe('60s');
    expect(r.kpmHistory).toEqual([100, 283]);
    expect(r.sentences?.map((s) => s.text)).toEqual(['あ', 'い']);
  });

  it('labels a custom run stopped early by the lines actually done', () => {
    const base = {
      counters: { ...emptyCounters(), correctKeystrokes: 40, sentencesCompleted: 3 },
      category: 'custom' as const,
      mode: { type: 'all' as const },
      customLineCount: 20,
      startedAt: 1_000,
      now: 31_000,
      kpmSamples: [],
      typedSentences: [],
      reveals: [],
    };
    expect(buildRunResult(base).modeLabel).toBe('20文');
    expect(buildRunResult({ ...base, endedEarly: true }).modeLabel).toBe('3文');
  });
});

describe('queue helpers', () => {
  it('normalizes modes per category', () => {
    expect(normalizeModeForCategory('custom', { type: 'sentences', count: 5 })).toEqual({ type: 'all' });
    expect(normalizeModeForCategory('everyday', { type: 'all' })).toEqual({ type: 'sentences', count: 1 });
    expect(normalizeModeForCategory('words', { type: 'all' })).toEqual({ type: 'time', seconds: 15 });
  });

  it('knows the last line of fixed-length runs', () => {
    expect(isLastLine({ type: 'all' }, 2, 3)).toBe(true);
    expect(isLastLine({ type: 'all' }, 1, 3)).toBe(false);
    expect(isLastLine({ type: 'words', count: 25 }, 2, 0)).toBe(true);
    expect(isLastLine({ type: 'endless' }, 99, 3)).toBe(false);
  });

  it('loops short custom text in order so timed runs never starve', () => {
    const q = buildQueue('custom', [line('あ', 0), line('い', 1)], { includePunctuation: true });
    expect(q.length).toBeGreaterThanOrEqual(25);
    expect(q.slice(0, 4).map((s) => s.text)).toEqual(['あ', 'い', 'あ', 'い']);
  });

  it('opens on a mid-length line without mutating the queue', () => {
    const long = 'あ'.repeat(40);
    const q = [line('い'), line(long, 1)];
    expect(preferMidLengthOpener('everyday', q)[0].text).toBe(long);
    expect(q[0].text).toBe('い');
    expect(preferMidLengthOpener('custom', q)).toBe(q);
  });
});
