import type { CategoryId, SentenceItem, SessionMode, UserSettings } from '../types';
import { normalizeKana } from '../engine/typingEngine';
import { classifySentence } from '../engine/difficulty';
import { getSentencesByCategory } from '../data/sentences';
import { generateWordAssortments, type WordLevel } from '../data/words';
import { getCachedSentencesForCategory } from '../utils/packLoader';
import { balancedShuffle } from '../utils/queueShuffle';

export const WORDS_PER_LINE = 9;

export function getModeLabel(mode: SessionMode, customCount = 0): string {
  if (mode.type === 'time') return `${mode.seconds}s`;
  if (mode.type === 'sentences') return `${mode.count}文`;
  if (mode.type === 'words') return `${mode.count}語`;
  if (mode.type === 'all') return customCount > 0 ? `${customCount}文` : 'すべて';
  return 'エンドレス';
}

export function normalizeModeForCategory(category: CategoryId, mode: SessionMode): SessionMode {
  if (category === 'custom' && (mode.type === 'sentences' || mode.type === 'words')) {
    return { type: 'all' };
  }
  if (category !== 'custom' && mode.type === 'all') {
    return category === 'words' ? { type: 'time', seconds: 15 } : { type: 'sentences', count: 1 };
  }
  if (category === 'words' && mode.type === 'sentences') return { type: 'time', seconds: 15 };
  if (category !== 'words' && mode.type === 'words') return { type: 'sentences', count: 1 };
  return mode;
}

export function getWordModeLineCount(mode: SessionMode): number | null {
  return mode.type === 'words' ? Math.ceil(mode.count / WORDS_PER_LINE) : null;
}

//true when the line at queueIndex is the last one a fixed-length run will show
export function isLastLine(mode: SessionMode, queueIndex: number, customLineCount: number): boolean {
  const wordLines = getWordModeLineCount(mode);
  if (wordLines !== null && queueIndex >= wordLines - 1) return true;
  return mode.type === 'all' && queueIndex >= customLineCount - 1;
}

//a whole book can be the custom pool, and every queue build used to reclassify each line
const customCategoryCache = new WeakMap<SentenceItem, CategoryId>();

function customCategoryOf(s: SentenceItem): CategoryId {
  let cat = customCategoryCache.get(s);
  if (cat === undefined) {
    cat = classifySentence(s.text, s.rubyWords?.length ?? 0, false, s.nameWords).category;
    customCategoryCache.set(s, cat);
  }
  return cat;
}

export function filterCustomForCategory(category: CategoryId, customPool: SentenceItem[]): SentenceItem[] {
  if (customPool.length === 0 || category === 'words' || category === 'custom') return [];
  if (category === 'all') return customPool;
  if (category === 'beginner') return customPool.filter((s) => s.difficulty === 0);
  return customPool.filter((s) => customCategoryOf(s) === category);
}

export function blendCustomIntoPool(basePool: SentenceItem[], customPool: SentenceItem[]): SentenceItem[] {
  if (customPool.length === 0) return basePool;
  const seen = new Set(basePool.map((s) => s.text));
  const uniqueCustom = customPool.filter((s) => !seen.has(s.text));
  if (uniqueCustom.length === 0) return basePool;
  // cap custom share at ~18% so a 500-page epub doesn't hijack the whole queue
  const cap = Math.min(uniqueCustom.length, Math.max(15, Math.round(basePool.length * 0.18)));
  const sampled = uniqueCustom.length <= cap ? uniqueCustom : balancedShuffle(uniqueCustom).slice(0, cap);
  return [...basePool, ...sampled];
}

export function shuffleList<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const typeable = (includePunctuation: boolean) => (s: SentenceItem) =>
  normalizeKana(s.kana, includePunctuation).length > 0;

//typeable base lines, plus matching custom lines when mixing is on
export function buildSentencePool(
  category: CategoryId,
  basePool: SentenceItem[],
  customSentences: SentenceItem[],
  includePunctuation: boolean,
  mixCustomIntoAll: boolean
): SentenceItem[] {
  const validBase = basePool.filter(typeable(includePunctuation));
  if (!mixCustomIntoAll || category === 'custom' || category === 'words') return validBase;
  const matchingCustom = filterCustomForCategory(category, customSentences.filter(typeable(includePunctuation)));
  return matchingCustom.length > 0 ? blendCustomIntoPool(validBase, matchingCustom) : validBase;
}

export function shuffleForCategory(
  category: CategoryId,
  pool: SentenceItem[],
  initialRecentLevels?: number[]
): SentenceItem[] {
  return balancedShuffle(pool, {
    maxConsecutiveLevel: category === 'popular' ? 4 : 2,
    initialRecentLevels,
    levelWeights: category === 'popular' ? { 3: 0.35 } : undefined,
  });
}

export interface QueueOptions {
  includePunctuation: boolean;
  wordLevel?: WordLevel;
  //exact word count for words mode
  wordTotal?: number;
  recentLevels?: number[];
  mixCustomIntoAll?: boolean;
  customOrder?: UserSettings['customOrder'];
  //saved books draw their own continuation slices, so don't loop a single session draw onto itself
  loopShort?: boolean;
}

export function buildQueue(
  category: CategoryId,
  customSentences: SentenceItem[],
  {
    includePunctuation,
    wordLevel = 'all',
    wordTotal,
    recentLevels,
    mixCustomIntoAll = false,
    customOrder = 'sequential',
    loopShort = true,
  }: QueueOptions
): SentenceItem[] {
  if (category === 'words') {
    return generateWordAssortments(40, WORDS_PER_LINE, wordLevel, wordTotal);
  }
  const pool = buildSentencePool(
    category,
    getCachedSentencesForCategory(category, customSentences),
    customSentences,
    includePunctuation,
    mixCustomIntoAll
  );
  if (pool.length === 0) {
    return getSentencesByCategory('all').slice(0, 20);
  }
  if (category === 'custom') {
    const ordered = customOrder === 'shuffled' ? shuffleList(pool) : pool;
    if (!loopShort) return ordered;
    //loop if short so timed/endless runs don't starve
    const out: SentenceItem[] = [];
    while (out.length < Math.max(ordered.length, 25)) {
      out.push(...(out.length > 0 && customOrder === 'shuffled' ? shuffleList(pool) : ordered));
    }
    return out;
  }
  return shuffleForCategory(category, pool, recentLevels);
}

//first visit opens on a mid-length line rather than whatever the shuffle drew
export function preferMidLengthOpener(category: CategoryId, queue: SentenceItem[]): SentenceItem[] {
  if (category === 'custom' || category === 'words' || category === 'long') return queue;
  const idx = queue.findIndex((s) => s.text.length >= 30 && s.text.length <= 52);
  if (idx <= 0) return queue;
  const out = [...queue];
  [out[0], out[idx]] = [out[idx], out[0]];
  return out;
}
