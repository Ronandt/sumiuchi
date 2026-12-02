import type { SentenceItem } from '../types';

export interface BalancedShuffleOptions {
  maxConsecutiveLevel?: number;
  initialRecentLevels?: number[];
  preserveOrder?: boolean;
  levelWeights?: Partial<Record<number, number>>;
}

function fisherYates<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

//prevents long streaks of the same difficulty to give more variation
export function balancedShuffle(
  items: SentenceItem[],
  options: BalancedShuffleOptions = {}
): SentenceItem[] {
  if (options.preserveOrder) {
    return [...items];
  }
  if (items.length <= 1) {
    return [...items];
  }

  const maxConsecutive = Math.max(1, options.maxConsecutiveLevel ?? 2);
  const recentLevels: number[] = (options.initialRecentLevels ?? []).slice(-maxConsecutive);

  //group difficulty 
  //note: Fisher-Yates shuffled
  const buckets = new Map<number, SentenceItem[]>();
  for (const item of items) {
    let bucket = buckets.get(item.difficulty);
    if (!bucket) {
      bucket = [];
      buckets.set(item.difficulty, bucket);
    }
    bucket.push(item);
  }
  for (const [level, bucket] of buckets.entries()) {
    buckets.set(level, fisherYates(bucket));
  }

  const result: SentenceItem[] = [];
  let lastSource: string | undefined;

  while (result.length < items.length) {
    const nonEmpty: Array<[number, SentenceItem[]]> = [];
    for (const entry of buckets.entries()) {
      if (entry[1].length > 0) nonEmpty.push(entry);
    }
    if (nonEmpty.length === 0) break;

    let blockedLevel: number | undefined;
    if (recentLevels.length >= maxConsecutive) {
      const tail = recentLevels.slice(-maxConsecutive);
      if (tail.every((lvl) => lvl === tail[0])) {
        blockedLevel = tail[0];
      }
    }

    const eligible =
      blockedLevel !== undefined
        ? nonEmpty.filter(([lvl]) => lvl !== blockedLevel)
        : nonEmpty;
    const pool = eligible.length > 0 ? eligible : nonEmpty;

    //sqrt-dampened weighting to spread difficulty
    let totalWeight = 0;
    const weights = pool.map(([lvl, bucket]) => {
      const w = Math.sqrt(bucket.length) * (options.levelWeights?.[lvl] ?? 1);
      totalWeight += w;
      return w;
    });

    let chosenIdx = pool.length - 1;
    if (totalWeight > 0) {
      let r = Math.random() * totalWeight;
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] <= 0) continue;
        chosenIdx = i;
        r -= weights[i];
        if (r < 0) break;
      }
    } else {
      chosenIdx = Math.floor(Math.random() * pool.length);
    }

    const [, chosenBucket] = pool[chosenIdx];

    //avoid back-to-back same source
    if (lastSource && chosenBucket.length > 1) {
      const topIdx = chosenBucket.length - 1;
      if (chosenBucket[topIdx].source === lastSource) {
        for (let i = topIdx - 1; i >= 0; i--) {
          if (chosenBucket[i].source !== lastSource) {
            [chosenBucket[topIdx], chosenBucket[i]] = [chosenBucket[i], chosenBucket[topIdx]];
            break;
          }
        }
      }
    }

    const picked = chosenBucket.pop()!;
    result.push(picked);
    lastSource = picked.source;
    recentLevels.push(picked.difficulty);
    if (recentLevels.length > maxConsecutive) {
      recentLevels.shift();
    }
  }

  return result;
}
