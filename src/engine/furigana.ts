import type { FuriganaPrefs, SentenceItem, TextSegment } from '../types';
import { segmentHasRareKanji, segmentMatchesWords } from './kanjiLevel';

export const DEFAULT_FURIGANA: FuriganaPrefs = { names: true, rare: false, all: false };
export const FURIGANA_OFF: FuriganaPrefs = { names: false, rare: false, all: false };

//true when any furigana is enabled (it reserves ruby line space)
export function isFuriganaOn(prefs: FuriganaPrefs): boolean {
  return prefs.all || prefs.names || prefs.rare;
}

//all = every kanji word, 
//names = proper nouns,
//rare = non-joyo + publisher ruby + other Japanese nonsense
export function shouldShowFurigana(
  seg: TextSegment,
  sentence: Pick<SentenceItem, 'nameWords' | 'rubyWords'>,
  prefs: FuriganaPrefs
): boolean {
  if (seg.kind !== 'kanji' || !seg.reading) return false;
  if (prefs.all) return true;
  if (prefs.names && segmentMatchesWords(seg, sentence.nameWords)) return true;
  if (prefs.rare && segmentHasRareKanji(seg, sentence.rubyWords)) return true;
  return false;
}

export type FuriganaOption = 'off' | 'names' | 'rare' | 'all';

export function isFuriganaOptionActive(prefs: FuriganaPrefs, option: FuriganaOption): boolean {
  if (option === 'off') return !isFuriganaOn(prefs);
  if (option === 'all') return prefs.all;
  return !prefs.all && prefs[option];
}

//names and rare stack (multiselect)
export function applyFuriganaOption(prefs: FuriganaPrefs, option: FuriganaOption): FuriganaPrefs {
  if (option === 'off') return { ...FURIGANA_OFF };
  if (option === 'all') return prefs.all ? { ...FURIGANA_OFF } : { names: false, rare: false, all: true };
  if (prefs.all) return { ...FURIGANA_OFF, [option]: true };
  return { ...prefs, [option]: !prefs[option] };
}

//reads saved setting
export function normalizeFurigana(raw: unknown): FuriganaPrefs {
  if (raw === 'off') return { ...FURIGANA_OFF };
  if (raw === 'all') return { names: false, rare: false, all: true };
  if (raw === 'names') return { names: true, rare: false, all: false };
  if (raw === 'rare') return { names: true, rare: true, all: false }; 
  if (raw && typeof raw === 'object') {
    const r = raw as Partial<Record<keyof FuriganaPrefs, unknown>>;
    return { names: r.names === true, rare: r.rare === true, all: r.all === true };
  }
  return { ...DEFAULT_FURIGANA };
}
