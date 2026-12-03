import type { CategoryId, RunResult } from '../types';

export interface SpeedTrendPoint {
  run: RunResult;
  kpm: number;
  wpm: number;
  avgKpm: number;
  avgWpm: number;
}

export interface CategoryStat {
  category: CategoryId;
  runs: number;
  avgKpm: number;
  avgWpm: number;
  bestKpm: number;
  bestWpm: number;
  avgAccuracy: number;
  //average reveals per completed line; null when no lines or words mode
  revealsPerLine: number | null;
}

const NICE_STEPS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500, 1000, 2000];

export function computeNiceScale(rawMin: number, rawMax: number): [number, number, number] {
  const safeMax = Math.max(rawMax, 60);
  const safeMin = Math.max(0, Math.min(rawMin, safeMax));
  const paddedMin = Math.max(0, safeMin - 10);

  for (const step of NICE_STEPS) {
    const snap = step % 50 === 0 ? 50 : step % 25 === 0 ? 25 : step;
    const minTick = Math.max(0, Math.floor(paddedMin / snap) * snap);
    const maxTick = minTick + step * 2;
    if (maxTick >= safeMax) {
      return [minTick, minTick + step, maxTick];
    }
  }

  const fallbackStep = Math.ceil((safeMax - paddedMin) / 2 / 500) * 500 || 500;
  const minTick = Math.max(0, Math.floor(paddedMin / 500) * 500);
  return [minTick, minTick + fallbackStep, minTick + fallbackStep * 2];
}

//chronological trend (oldest -> newest) with trailing rolling average
export function buildSpeedTrend(
  history: readonly RunResult[],
  modeFilter: string = 'all',
  windowSize = 10
): SpeedTrendPoint[] {
  const filtered =
    modeFilter === 'all' ? history : history.filter((r) => r.modeLabel === modeFilter);
  //history is newest-first; walk oldest -> newest
  const chronological = [...filtered].reverse();
  const win = Math.max(1, windowSize);
  const points: SpeedTrendPoint[] = [];
  let kpmSum = 0;
  let wpmSum = 0;

  for (let i = 0; i < chronological.length; i++) {
    const run = chronological[i];
    kpmSum += run.kpm;
    wpmSum += run.wpm;
    if (i >= win) {
      kpmSum -= chronological[i - win].kpm;
      wpmSum -= chronological[i - win].wpm;
    }
    const count = Math.min(i + 1, win);
    points.push({
      run,
      kpm: run.kpm,
      wpm: run.wpm,
      avgKpm: Math.round(kpmSum / count),
      avgWpm: Math.round(wpmSum / count),
    });
  }

  return points;
}

const MODE_ORDER = ['15s', '30s', '60s', '120s', '1文', '5文', '10文', '20文', '10語', '25語', '50語', '100語', 'すべて', 'エンドレス'];

//mode labels that have at least 2 runs (worth plotting a trend for)
export function getTrendModeOptions(history: readonly RunResult[]): string[] {
  const counts = new Map<string, number>();
  for (const run of history) {
    counts.set(run.modeLabel, (counts.get(run.modeLabel) ?? 0) + 1);
  }
  const eligible = [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .map(([label]) => label);

  return eligible.sort((a, b) => {
    const ia = MODE_ORDER.indexOf(a);
    const ib = MODE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

const CATEGORY_ORDER: CategoryId[] = [
  'beginner',
  'everyday',
  'popular',
  'literature',
  'advanced',
  'long',
  'esoteric',
  'all',
  'words',
  'custom',
];

export function getCategoryBreakdown(history: readonly RunResult[]): CategoryStat[] {
  const buckets = new Map<
    CategoryId,
    {
      runs: number;
      kpmSum: number;
      wpmSum: number;
      bestKpm: number;
      bestWpm: number;
      accSum: number;
      reveals: number;
      lines: number;
    }
  >();

  for (const run of history) {
    let b = buckets.get(run.category);
    if (!b) {
      b = {
        runs: 0,
        kpmSum: 0,
        wpmSum: 0,
        bestKpm: 0,
        bestWpm: 0,
        accSum: 0,
        reveals: 0,
        lines: 0,
      };
      buckets.set(run.category, b);
    }
    b.runs++;
    b.kpmSum += run.kpm;
    b.wpmSum += run.wpm;
    if (run.kpm > b.bestKpm) {
      b.bestKpm = run.kpm;
      b.bestWpm = run.wpm;
    }
    b.accSum += run.accuracy;
    //only count runs that actually tracked reveals (excludes legacy pre-reveal runs and word-mode runs)
    if (Array.isArray(run.reveals) && run.category !== 'words' && !/^\d+語$/.test(run.modeLabel)) {
      b.reveals += run.reveals.length;
      b.lines += Math.max(0, run.sentencesCompleted);
    }
  }

  const out: CategoryStat[] = [];
  for (const cat of CATEGORY_ORDER) {
    const b = buckets.get(cat);
    if (!b) continue;
    out.push({
      category: cat,
      runs: b.runs,
      avgKpm: Math.round(b.kpmSum / b.runs),
      avgWpm: Math.round(b.wpmSum / b.runs),
      bestKpm: b.bestKpm,
      bestWpm: b.bestWpm,
      avgAccuracy: Math.round(b.accSum / b.runs),
      revealsPerLine: b.lines === 0 ? null : Math.round((b.reveals / b.lines) * 10) / 10,
    });
  }
  return out;
}
