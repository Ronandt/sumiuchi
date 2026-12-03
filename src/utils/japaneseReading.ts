import { normalizeKana } from '../engine/typingEngine';
import { katakanaToHiragana, type KuromojiToken, type KuromojiTokenizer } from './kuromoji';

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

const H_TO_P: Record<string, string> = { ハ: 'パ', ヒ: 'ピ', フ: 'プ', ヘ: 'ペ', ホ: 'ポ' };
const H_TO_B: Record<string, string> = { ハ: 'バ', ヒ: 'ビ', フ: 'ブ', ヘ: 'ベ', ホ: 'ボ' };
const ROW_KSTH = 'カキクケコサシスセソタチツテトハヒフヘホ';
const ROW_KH = 'カキクケコハヒフヘホ';
//counter initials each numeral geminates before (一回 いっかい, 六本 ろっぽん, but 六冊 ろくさつ)
const GEMINATES: Record<string, string> = {
  イチ: ROW_KSTH,
  ハチ: ROW_KSTH,
  ジュウ: ROW_KSTH,
  ロク: ROW_KH,
  ヒャク: ROW_KH,
};
//after ん these take p, not b (三分 さんぷん, 四泊 よんぱく)
const N_TO_P = new Set(['分', '泊', '発', '品', '編', '敗']);
const SAN_VOICED: Record<string, string> = { 階: 'ガイ', 軒: 'ゲン', 足: 'ゾク', 千: 'ゼン' };

//ipadic reads number+counter morpheme by morpheme (一週間 いちしゅうかん, 三本 さんほん)
function counterSoundChange(
  num: string,
  counterSurf: string,
  counter: string,
  standalone: boolean
): [string, string] {
  if (counterSurf === '人' && standalone && num === 'イチ') return ['ヒト', 'リ'];
  if (counterSurf === '人' && standalone && num === 'ニ') return ['フタ', 'リ'];
  if (num === 'ヨン' && (counterSurf === '人' || counterSurf === '時' || counterSurf === '年')) return ['ヨ', counter];
  if (num === 'キュウ' && counterSurf === '時') return ['ク', counter];

  const head = counter[0];
  const rest = counter.slice(1);
  if (GEMINATES[num]?.includes(head)) return [`${num.slice(0, -1)}ッ`, (H_TO_P[head] ?? head) + rest];
  if (num === 'サン' || num === 'ナン') {
    if (SAN_VOICED[counterSurf]) return [num, SAN_VOICED[counterSurf]];
    if (H_TO_B[head]) return [num, (N_TO_P.has(counterSurf) ? H_TO_P[head] : H_TO_B[head]) + rest];
  }
  if (num === 'ヨン' && N_TO_P.has(counterSurf) && H_TO_P[head]) return [num, H_TO_P[head] + rest];
  return [num, counter];
}

function readingsWithCounters(tokens: KuromojiToken[]): (string | undefined)[] {
  const readings = tokens.map((t) => t.reading);
  for (let i = 0; i + 1 < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];
    const num = readings[i];
    const counter = readings[i + 1];
    if (tok.pos_detail_1 !== '数' || !num || !counter || counter === '*') continue;
    const isCounter =
      next.pos_detail_2 === '助数詞' ||
      (next.pos_detail_1 === '数' && (next.surface_form === '百' || next.surface_form === '千'));
    if (!isCounter) continue;
    const standalone = i === 0 || tokens[i - 1].pos_detail_1 !== '数';
    [readings[i], readings[i + 1]] = counterSoundChange(num, next.surface_form, counter, standalone);
  }
  return readings;
}

//kuromoji reading for a run of text, or null if any token has no usable reading
export function readTokens(
  text: string,
  tokenizer: KuromojiTokenizer,
  { allowAlnum = false }: ReadingOptions = {}
): { kana: string; nameWords: string[] } | null {
  const parts: string[] = [];
  const nameWords = new Set<string>();
  const tokens = tokenizer.tokenize(text);
  const readings = readingsWithCounters(tokens);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const reading = readings[i];
    const surf = tok.surface_form;
    if (KANA_ONLY_RE.test(surf)) {
      parts.push(surf);
    } else if (KATAKANA_ONLY_RE.test(surf)) {
      parts.push(katakanaToHiragana(surf));
    } else if (allowAlnum && ALNUM_ONLY_RE.test(surf)) {
      parts.push(surf);
    } else {
      if (!reading || reading === '*') return null;
      const hira = katakanaToHiragana(reading);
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
