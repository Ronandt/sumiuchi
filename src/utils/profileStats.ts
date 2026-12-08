import type { RunResult } from '../types';
import {
  getBestKey,
  loadHistory,
  loadPersonalBests,
  mergePersonalBests,
  type PersonalBest,
  type PersonalBestsMap,
} from './storage';

const PROFILE_KEY = 'sumiuchi_profile_v1';
const MAX_SYNCED_REVEALS = 1000;

export interface SyncedRevealEntry {
  count: number;
  level: number | null;
}

export type SyncedRevealsMap = Record<string, SyncedRevealEntry>;

export interface ProfileStats {
  version: 1;
  totalChars: number;
  totalRuns: number;
  bestKpm: number;
  bestWpm: number;
  kpmSum: number;
  wpmSum: number;
  updatedAt: number;
  bests?: PersonalBestsMap;
  reveals?: SyncedRevealsMap;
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

function minLevel(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

function capRevealsMap(map: SyncedRevealsMap): SyncedRevealsMap {
  const entries = Object.entries(map);
  if (entries.length <= MAX_SYNCED_REVEALS) return map;
  entries.sort((a, b) => b[1].count - a[1].count);
  return Object.fromEntries(entries.slice(0, MAX_SYNCED_REVEALS));
}

export function mergeSyncedReveals(
  a?: SyncedRevealsMap,
  b?: SyncedRevealsMap
): SyncedRevealsMap | undefined {
  if (!a && !b) return undefined;
  const out: SyncedRevealsMap = {};
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [key, entry] of Object.entries(src)) {
      if (!key.includes('\t') || !entry || typeof entry.count !== 'number' || entry.count <= 0) continue;
      const lvl =
        typeof entry.level === 'number' && Number.isInteger(entry.level) && entry.level >= 0 && entry.level <= 6
          ? entry.level
          : null;
      const prev = out[key];
      if (!prev) {
        out[key] = { count: Math.floor(entry.count), level: lvl };
      } else {
        out[key] = {
          count: Math.max(prev.count, Math.floor(entry.count)),
          level: minLevel(prev.level, lvl),
        };
      }
    }
  }
  return Object.keys(out).length > 0 ? capRevealsMap(out) : undefined;
}

export function buildSyncedRevealsFromHistory(history: readonly RunResult[]): SyncedRevealsMap {
  const out: SyncedRevealsMap = {};
  for (const run of history) {
    const reveals = Array.isArray(run.reveals) ? run.reveals : [];
    if (reveals.length === 0) continue;
    const sentenceLevels = new Map(
      (run.sentences ?? []).map((s) => [s.text, s.difficulty] as const)
    );
    for (const r of reveals) {
      if (!r.vocab || !r.furigana) continue;
      const key = `${r.vocab}\t${r.furigana}`;
      const lvl = r.difficulty ?? sentenceLevels.get(r.sentenceText) ?? null;
      const prev = out[key];
      if (!prev) out[key] = { count: 1, level: lvl };
      else out[key] = { count: prev.count + 1, level: minLevel(prev.level, lvl) };
    }
  }
  return capRevealsMap(out);
}

export function recordRunInProfile(stats: ProfileStats, run: RunResult): ProfileStats {
  const bestEntry: PersonalBest = {
    kpm: run.kpm,
    wpm: run.wpm,
    accuracy: run.accuracy,
    timestamp: run.timestamp,
  };
  const nextBests = stats.bests ? { ...stats.bests } : undefined;
  if (nextBests) {
    const modeKey = getBestKey(run.category, run.modeLabel);
    if (!Object.hasOwn(nextBests, modeKey) || run.kpm > nextBests[modeKey].kpm) {
      nextBests[modeKey] = bestEntry;
    }
    if (!Object.hasOwn(nextBests, 'overall') || run.kpm > nextBests['overall'].kpm) {
      nextBests['overall'] = bestEntry;
    }
  }

  let nextReveals = stats.reveals;
  if (Array.isArray(run.reveals) && run.reveals.length > 0) {
    const updated: SyncedRevealsMap = { ...(stats.reveals ?? {}) };
    const sentenceLevels = new Map((run.sentences ?? []).map((s) => [s.text, s.difficulty] as const));
    for (const r of run.reveals) {
      if (!r.vocab || !r.furigana) continue;
      const key = `${r.vocab}\t${r.furigana}`;
      const lvl = r.difficulty ?? sentenceLevels.get(r.sentenceText) ?? null;
      const prev = updated[key];
      updated[key] = prev
        ? { count: prev.count + 1, level: minLevel(prev.level, lvl) }
        : { count: 1, level: lvl };
    }
    nextReveals = capRevealsMap(updated);
  }

  return {
    version: 1,
    totalChars: stats.totalChars + Math.max(0, run.correctKeystrokes),
    totalRuns: stats.totalRuns + 1,
    bestKpm: Math.max(stats.bestKpm, run.kpm),
    bestWpm: Math.max(stats.bestWpm, run.wpm),
    kpmSum: stats.kpmSum + run.kpm,
    wpmSum: stats.wpmSum + run.wpm,
    updatedAt: Math.max(Date.now(), stats.updatedAt),
    ...(nextBests && Object.keys(nextBests).length > 0 ? { bests: nextBests } : {}),
    ...(nextReveals && Object.keys(nextReveals).length > 0 ? { reveals: nextReveals } : {}),
  };
}

//fold local bests & history reveals into profile before a Drive sync
export function enrichProfileForSync(
  stats: ProfileStats,
  localBests: PersonalBestsMap = loadPersonalBests(),
  localHistory: readonly RunResult[] = loadHistory()
): ProfileStats {
  const mergedBests = mergePersonalBests(stats.bests ?? {}, localBests);
  const historyReveals = buildSyncedRevealsFromHistory(localHistory);
  const mergedReveals = mergeSyncedReveals(stats.reveals, historyReveals);
  return {
    ...stats,
    ...(Object.keys(mergedBests).length > 0 ? { bests: mergedBests } : {}),
    ...(mergedReveals ? { reveals: mergedReveals } : {}),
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

  const mergedBests =
    local.bests || remote.bests
      ? mergePersonalBests(local.bests ?? {}, remote.bests ?? {})
      : undefined;
  const mergedReveals = mergeSyncedReveals(local.reveals, remote.reveals);

  return {
    version: 1,
    totalChars: Math.max(local.totalChars, remote.totalChars),
    totalRuns: Math.max(local.totalRuns, remote.totalRuns),
    bestKpm: Math.max(local.bestKpm, remote.bestKpm),
    bestWpm: Math.max(local.bestWpm, remote.bestWpm),
    kpmSum,
    wpmSum,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    ...(mergedBests && Object.keys(mergedBests).length > 0 ? { bests: mergedBests } : {}),
    ...(mergedReveals ? { reveals: mergedReveals } : {}),
  };
}

export function normalizeProfileStats(raw: unknown): ProfileStats {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_PROFILE };
  const p = raw as Partial<ProfileStats>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const bests =
    p.bests && typeof p.bests === 'object' && !Array.isArray(p.bests)
      ? mergePersonalBests({}, p.bests)
      : undefined;
  const reveals =
    p.reveals && typeof p.reveals === 'object' && !Array.isArray(p.reveals)
      ? mergeSyncedReveals(p.reveals)
      : undefined;
  return {
    version: 1,
    totalChars: Math.floor(num(p.totalChars)),
    totalRuns: Math.floor(num(p.totalRuns)),
    bestKpm: Math.round(num(p.bestKpm)),
    bestWpm: Math.round(num(p.bestWpm)),
    kpmSum: Math.round(num(p.kpmSum)),
    wpmSum: Math.round(num(p.wpmSum)),
    updatedAt: Math.floor(num(p.updatedAt)),
    ...(bests && Object.keys(bests).length > 0 ? { bests } : {}),
    ...(reveals ? { reveals } : {}),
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
