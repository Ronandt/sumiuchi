//tokenizer side of the epub import; runs in epub.worker.ts so the dictionary never blocks the page
import type { SentenceItem } from '../types';
import { normalizeKana } from '../engine/typingEngine';
import { classifySentence } from '../engine/difficulty';
import { katakanaToHiragana, type KuromojiTokenizer } from './kuromoji';
import {
  ALLOWED_TEXT_RE,
  KANJI_GLOBAL_RE,
  KANJI_RE,
  VALID_KANA_RE,
  readTokens,
} from './japaneseReading';

export type RawSpan = { base: string; rt: string | null };

//every sentence the length sliders can reach gets read once; filters then run on the cached list
export const EPUB_MIN_LEN = 8;
export const EPUB_MAX_LEN = 150;

export interface EpubCandidate extends SentenceItem {
  //has katakana ruby over kanji (ateji like 本気 → マジ), dropped when skipAteji is on
  ateji: boolean;
  //index into the extraction's chapterTitles, -1 before the first chapter
  chapter: number;
}

const KATA_IN_RUBY_RE = /[ァ-ヶー]/;
const PUNCT_STRIP_RE = /[^、。！？「」・]/g;

export function spansText(spans: RawSpan[]): string {
  let plain = '';
  for (const sp of spans) plain += sp.base;
  return plain;
}

//cheap checks that need no tokenizer, so out-of-range lines never cross to the worker
export function isCandidateText(plain: string): boolean {
  if (plain.length < EPUB_MIN_LEN || plain.length > EPUB_MAX_LEN) return false;
  const lastChar = plain[plain.length - 1];
  if (lastChar !== '。' && lastChar !== '！' && lastChar !== '？') return false;
  if (!ALLOWED_TEXT_RE.test(plain)) return false;
  return (plain.match(/「/g) ?? []).length === (plain.match(/」/g) ?? []).length;
}

const SMALL_TO_LARGE_KANA: Record<string, string> = {
  ゃ: 'や',
  ゅ: 'ゆ',
  ょ: 'よ',
  っ: 'つ',
  ぁ: 'あ',
  ぃ: 'い',
  ぅ: 'う',
  ぇ: 'え',
  ぉ: 'お',
};

function widenSmallKana(kana: string): string {
  let out = '';
  for (const ch of kana) {
    out += SMALL_TO_LARGE_KANA[ch] ?? ch;
  }
  return out;
}

// ANOTHER EXCEPTION: fixes 並字ルビ はんじよう to はんじょう) when kuromoji's reading only differs by small-kana size
function normalizeLargeKanaRuby(
  base: string,
  rtHira: string,
  tokenizer: KuromojiTokenizer
): string {
  if (!/[やゆよつあいうえお]/.test(rtHira)) return rtHira;
  const kuromojiHira = readTokens(base, tokenizer)?.kana;
  if (
    kuromojiHira &&
    kuromojiHira !== rtHira &&
    widenSmallKana(kuromojiHira) === rtHira
  ) {
    return kuromojiHira;
  }
  return rtHira;
}

// true when a 2+ kanji word has a non dictionary reading (invented names or whatever rubbish) (skips single kanji)
function hasUnusualReading(base: string, rubyReading: string, tokenizer: KuromojiTokenizer): boolean {
  if ((base.match(/[一-鿿々]/g) ?? []).length < 2) return false;
  const dictReading = readTokens(base, tokenizer)?.kana;
  return dictReading !== undefined && dictReading !== rubyReading;
}

export function buildCandidate(
  sentSpans: RawSpan[],
  tokenizer: KuromojiTokenizer,
  title: string,
  chapter = -1
): EpubCandidate | null {
  const plain = spansText(sentSpans);
  if (!isCandidateText(plain)) return null;

  const rubyWordsSet = new Set<string>(); // words the book printed furigana for
  const nameWordsSet = new Set<string>(); // proper nouns
  let rubyCount = 0;
  let ateji = false;
  const kanaParts: string[] = [];

  for (const sp of sentSpans) {
    if (sp.rt !== null) {
      if (KATA_IN_RUBY_RE.test(sp.rt) && KANJI_RE.test(sp.base)) ateji = true;
      const rawRtHira = katakanaToHiragana(sp.rt);
      if (!VALID_KANA_RE.test(rawRtHira)) {
        return null;
      }
      const rtHira = normalizeLargeKanaRuby(sp.base, rawRtHira, tokenizer);
      kanaParts.push(rtHira);
      rubyCount += 1;
      const kanjiRuns = sp.base.match(KANJI_GLOBAL_RE);
      if (kanjiRuns) {
        for (const run of kanjiRuns) rubyWordsSet.add(run);
      }
      // non-dictionary nonsensical readings 鈴夏 = すずか can't be guessed so show them under names furigana
      if (hasUnusualReading(sp.base, rtHira, tokenizer)) {
        nameWordsSet.add(sp.base);
      }
    } else {
      const read = readTokens(sp.base, tokenizer);
      if (!read) return null;
      kanaParts.push(read.kana);
      for (const name of read.nameWords) nameWordsSet.add(name);
    }
  }

  const kana = kanaParts.join('');
  if (!VALID_KANA_RE.test(kana)) return null;
  if (plain.replace(PUNCT_STRIP_RE, '') !== kana.replace(PUNCT_STRIP_RE, '')) return null;
  if (normalizeKana(kana, true).length === 0) return null;

  const item: EpubCandidate = {
    id: '',
    category: 'custom',
    text: plain,
    kana,
    difficulty: classifySentence(plain, rubyCount).difficulty,
    source: title,
    ateji,
    chapter,
  };

  if (rubyWordsSet.size > 0) {
    item.rubyWords = Array.from(rubyWordsSet);
  }
  if (nameWordsSet.size > 0) {
    item.nameWords = Array.from(nameWordsSet);
  }

  return item;
}
