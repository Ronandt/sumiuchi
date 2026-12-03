import type { RunResult } from '../types';
import { loadHistory } from './storage';

const PROFILE_KEY = 'sumiuchi_profile_v1';

export interface ProfileStats {
  version: 1;
  totalChars: number;
  totalRuns: number;
  bestKpm: number;
  bestWpm: number;
  kpmSum: number;
  wpmSum: number;
  updatedAt: number;
}

//xp is correct keystrokes, so a run's gain is its totalChars delta
export interface XpGain {
  runId: string;
  fromChars: number;
  toChars: number;
}

export interface LevelProgress {
  level: number;
  currentFloor: number;
  nextTarget: number;
  charsIntoLevel: number;
  charsForNext: number;
  ratio: number;
}

export const EMPTY_PROFILE: ProfileStats = {
  version: 1,
  totalChars: 0,
  totalRuns: 0,
  bestKpm: 0,
  bestWpm: 0,
  kpmSum: 0,
  wpmSum: 0,
  updatedAt: 0,
};

//gentle quadratic curve: lv.2 at 150 chars, lv.3 at 600, lv.5 at 2400, lv.10 at 12150
const LEVEL_STEP = 150;

export function charsForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level)) - 1;
  return n * n * LEVEL_STEP;
}

export function computeLevel(totalChars: number): LevelProgress {
  const safe = Math.max(0, Math.floor(totalChars));
  const level = Math.floor(Math.sqrt(safe / LEVEL_STEP)) + 1;
  const currentFloor = charsForLevel(level);
  const nextTarget = charsForLevel(level + 1);
  const span = Math.max(1, nextTarget - currentFloor);
  const charsIntoLevel = safe - currentFloor;
  return {
    level,
    currentFloor,
    nextTarget,
    charsIntoLevel,
    charsForNext: Math.max(0, nextTarget - safe),
    ratio: Math.min(1, charsIntoLevel / span),
  };
}

export function getAverageKpm(stats: ProfileStats): number {
  return stats.totalRuns > 0 ? Math.round(stats.kpmSum / stats.totalRuns) : 0;
}

export function getAverageWpm(stats: ProfileStats): number {
  return stats.totalRuns > 0 ? Math.round(stats.wpmSum / stats.totalRuns) : 0;
}

export function recordPartialCharsInProfile(stats: ProfileStats, chars: number): ProfileStats {
  const delta = Math.max(0, Math.floor(chars));
  if (delta === 0) return stats;
  return {
    ...stats,
    totalChars: stats.totalChars + delta,
    updatedAt: Math.max(Date.now(), stats.updatedAt),
  };
}

export function recordRunInProfile(stats: ProfileStats, run: RunResult): ProfileStats {
  return {
    version: 1,
    totalChars: stats.totalChars + Math.max(0, run.correctKeystrokes),
    totalRuns: stats.totalRuns + 1,
    bestKpm: Math.max(stats.bestKpm, run.kpm),
    bestWpm: Math.max(stats.bestWpm, run.wpm),
    kpmSum: stats.kpmSum + run.kpm,
    wpmSum: stats.wpmSum + run.wpm,
    updatedAt: Math.max(Date.now(), stats.updatedAt),
  };
}

//conflict-free convergent merge for multi-device drive sync
export function mergeProfileStats(local: ProfileStats, remote: ProfileStats): ProfileStats {
  let kpmSum: number;
  let wpmSum: number;
  if (remote.totalRuns > local.totalRuns) {
    kpmSum = remote.kpmSum;
    wpmSum = remote.wpmSum;
  } else if (local.totalRuns > remote.totalRuns) {
    kpmSum = local.kpmSum;
    wpmSum = local.wpmSum;
  } else if (remote.updatedAt > local.updatedAt) {
    kpmSum = remote.kpmSum;
    wpmSum = remote.wpmSum;
  } else if (local.updatedAt > remote.updatedAt) {
    kpmSum = local.kpmSum;
    wpmSum = local.wpmSum;
  } else {
    kpmSum = Math.max(local.kpmSum, remote.kpmSum);
    wpmSum = Math.max(local.wpmSum, remote.wpmSum);
  }

  return {
    version: 1,
    totalChars: Math.max(local.totalChars, remote.totalChars),
    totalRuns: Math.max(local.totalRuns, remote.totalRuns),
    bestKpm: Math.max(local.bestKpm, remote.bestKpm),
    bestWpm: Math.max(local.bestWpm, remote.bestWpm),
    kpmSum,
    wpmSum,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}

export function normalizeProfileStats(raw: unknown): ProfileStats {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_PROFILE };
  const p = raw as Partial<ProfileStats>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    version: 1,
    totalChars: Math.floor(num(p.totalChars)),
    totalRuns: Math.floor(num(p.totalRuns)),
    bestKpm: Math.round(num(p.bestKpm)),
    bestWpm: Math.round(num(p.bestWpm)),
    kpmSum: Math.round(num(p.kpmSum)),
    wpmSum: Math.round(num(p.wpmSum)),
    updatedAt: Math.floor(num(p.updatedAt)),
  };
}

export function loadProfileStats(): ProfileStats {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      return normalizeProfileStats(JSON.parse(raw));
    }
    //retrieves local history
    const history = loadHistory();
    if (history.length > 0) {
      let seeded: ProfileStats = { ...EMPTY_PROFILE };
      for (const run of history) {
        seeded = recordRunInProfile(seeded, run);
      }
      saveProfileStats(seeded);
      return seeded;
    }
  } catch {
    //ignore 
  }
  return { ...EMPTY_PROFILE };
}

export function saveProfileStats(stats: ProfileStats): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(stats));
  } catch {
    //ignore
  }
}
