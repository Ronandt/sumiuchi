import { normalizeKana } from '../engine/typingEngine';
import { katakanaToHiragana, type KuromojiTokenizer } from './kuromoji';

export const ALLOWED_TEXT_RE = /^[ぁ-んゔァ-ヶー一-鿿々、。！？「」・]+$/;
export const VALID_KANA_RE = /^[ぁ-ろわを-ゔー、。！？「」・]+$/;
export const KANA_ONLY_RE = /^[ぁ-ゔー、。！？「」・]+$/;
export const KATAKANA_ONLY_RE = /^[ァ-ヶー]+$/;
export const KANJI_RE = /[一-鿿㐀-䶿豈-﫿々]/;
export const KANJI_GLOBAL_RE = /[一-鿿㐀-䶿豈-﫿々]+/g;

//engine types ascii letters/digits literally (full-width ones get folded by normalizeKana)
const ALNUM = 'A-Za-z0-9０-９Ａ-Ｚａ-ｚ';
const ALNUM_ONLY_RE = new RegExp(`^[${ALNUM}]+$`);
const VALID_KANA_ALNUM_RE = new RegExp(`^[\\u3041-\\u308D\\u308F\\u3092-\\u3094ー、。！？「」・${ALNUM}]+$`);

export interface ReadingOptions {
  allowAlnum?: boolean;
}

//kuromoji reading for a run of text, or null if any token has no usable reading
export function readTokens(
  text: string,
  tokenizer: KuromojiTokenizer,
  { allowAlnum = false }: ReadingOptions = {}
): { kana: string; nameWords: string[] } | null {
  const parts: string[] = [];
  const nameWords = new Set<string>();

  for (const tok of tokenizer.tokenize(text)) {
    const surf = tok.surface_form;
    if (KANA_ONLY_RE.test(surf)) {
      parts.push(surf);
    } else if (KATAKANA_ONLY_RE.test(surf)) {
      parts.push(katakanaToHiragana(surf));
    } else if (allowAlnum && ALNUM_ONLY_RE.test(surf)) {
      parts.push(surf);
    } else {
      if (!tok.reading || tok.reading === '*') return null;
      const hira = katakanaToHiragana(tok.reading);
      if (!VALID_KANA_RE.test(hira)) return null;
      parts.push(hira);
      if (tok.pos === '名詞' && tok.pos_detail_1 === '固有名詞') {
        for (const run of surf.match(KANJI_GLOBAL_RE) ?? []) nameWords.add(run);
      }
    }
  }

  return { kana: parts.join(''), nameWords: Array.from(nameWords) };
}

export function isTypeableReading(kana: string, { allowAlnum = false }: ReadingOptions = {}): boolean {
  const re = allowAlnum ? VALID_KANA_ALNUM_RE : VALID_KANA_RE;
  return re.test(kana) && normalizeKana(kana, false).length > 0;
}
