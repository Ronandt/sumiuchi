import type { RunResult } from '../types';
import type { SyncedRevealsMap } from './profileStats';

export interface RevealCount {
  vocab: string;
  furigana: string;
  count: number;
  level: number | null;
}

export function getRevealCounts(
  history: readonly RunResult[],
  synced?: SyncedRevealsMap
): RevealCount[] {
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

  if (synced) {
    for (const [key, s] of Object.entries(synced)) {
      const tab = key.indexOf('\t');
      if (tab <= 0 || tab >= key.length - 1 || !s || s.count <= 0) continue;
      const vocab = key.slice(0, tab);
      const furigana = key.slice(tab + 1);
      const existing = counts.get(key);
      if (!existing) {
        counts.set(key, { vocab, furigana, count: s.count, level: s.level });
      } else {
        existing.count = Math.max(existing.count, s.count);
        if (s.level !== null && (existing.level === null || s.level < existing.level)) {
          existing.level = s.level;
        }
      }
    }
  }

  return Array.from(counts.values()).sort((a, b) => b.count - a.count);
}
