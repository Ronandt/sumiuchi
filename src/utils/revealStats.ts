import type { RunResult } from '../types';

export interface RevealCount {
  vocab: string;
  furigana: string;
  count: number;
  level: number | null;
}

export function getRevealCounts(history: readonly RunResult[]): RevealCount[] {
  const counts = new Map<string, RevealCount>();

  for (const run of history) {
    const reveals = Array.isArray(run.reveals) ? run.reveals : [];
    if (reveals.length === 0) continue;

    const sentenceLevels = new Map(
      (run.sentences ?? []).map((sentence) => [sentence.text, sentence.difficulty] as const)
    );

    for (const reveal of reveals) {
      if (!reveal.vocab || !reveal.furigana) continue;

      const key = `${reveal.vocab}\t${reveal.furigana}`;
      let entry = counts.get(key);
      if (!entry) {
        entry = {
          vocab: reveal.vocab,
          furigana: reveal.furigana,
          count: 0,
          level: null,
        };
        counts.set(key, entry);
      }

      entry.count++;

      const level = reveal.difficulty ?? sentenceLevels.get(reveal.sentenceText);
      if (level !== undefined && (entry.level === null || level < entry.level)) {
        entry.level = level;
      }
    }
  }

  return Array.from(counts.values()).sort((a, b) => b.count - a.count);
}
