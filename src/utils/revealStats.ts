import type { RunResult } from '../types';

export interface RevealCount {
  vocab: string;
  furigana: string;
  count: number;
  level: number | null;
}

interface RevealCountAccumulator extends Omit<RevealCount, 'level'> {
  readingCounts: Map<string, number>;
  mostCommonReadingCount: number;
  level: number | null;
}

export function getRevealCounts(history: readonly RunResult[]): RevealCount[] {
  const counts = new Map<string, RevealCountAccumulator>();

  for (const run of history) {
    const reveals = Array.isArray(run.reveals) ? run.reveals : [];
    if (reveals.length === 0) continue;

    const sentenceLevels = new Map(
      (run.sentences ?? []).map((sentence) => [sentence.text, sentence.difficulty] as const)
    );

    for (const reveal of reveals) {
      if (!reveal.vocab || !reveal.furigana) continue;

      let entry = counts.get(reveal.vocab);
      if (!entry) {
        entry = {
          vocab: reveal.vocab,
          furigana: reveal.furigana,
          count: 0,
          readingCounts: new Map(),
          mostCommonReadingCount: 0,
          level: null,
        };
        counts.set(reveal.vocab, entry);
      }

      entry.count++;
      const readingCount = (entry.readingCounts.get(reveal.furigana) ?? 0) + 1;
      entry.readingCounts.set(reveal.furigana, readingCount);
      if (readingCount > entry.mostCommonReadingCount) {
        entry.furigana = reveal.furigana;
        entry.mostCommonReadingCount = readingCount;
      }

      const level = reveal.difficulty ?? sentenceLevels.get(reveal.sentenceText);
      if (level !== undefined && (entry.level === null || level < entry.level)) {
        entry.level = level;
      }
    }
  }

  const result: RevealCount[] = [];
  for (const entry of counts.values()) {
    result.push({
      vocab: entry.vocab,
      furigana: entry.furigana,
      count: entry.count,
      level: entry.level,
    });
  }
  return result.sort((a, b) => b.count - a.count);
}
