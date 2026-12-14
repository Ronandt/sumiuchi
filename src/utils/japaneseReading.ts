import { normalizeKana } from '../engine/typingEngine';
import { katakanaToHiragana, type KuromojiToken, type KuromojiTokenizer } from './kuromoji';
import { getReadingOverrides } from './readingOverrides';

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

function addNameWords(tok: KuromojiToken, nameWords: Set<string>): void {
  if (tok.pos !== '名詞' || tok.pos_detail_1 !== '固有名詞') return;
  for (const run of tok.surface_form.match(KANJI_GLOBAL_RE) ?? []) nameWords.add(run);
}

//longest run of whole tokens matching an override; never fires on part of a token (出来 inside 出来る)
function overrideAt(tokens: KuromojiToken[], start: number): { end: number; kana: string } | null {
  const { table, prefixes } = getReadingOverrides();
  if (table.size === 0) return null;
  //kuromoji splits numbers per digit, so 二日 must not fire inside 十二日
  const isNum = (i: number) => tokens[i]?.pos_detail_1 === '数';
  if (isNum(start) && isNum(start - 1)) return null;
  let surface = '';
  let best: { end: number; kana: string } | null = null;
  for (let j = start; j < tokens.length; j++) {
    surface += tokens[j].surface_form;
    if (!prefixes.has(surface)) break;
    const kana = table.get(surface);
    if (kana && !(isNum(j) && isNum(j + 1))) best = { end: j, kana };
  }
  return best;
}

//何 before a t/d/n sound is なん (何でもない, 何の話, 何という, 何なの); kuromoji only knows that when it
//keeps them as one word (何とも), so a lone 何 comes out なに. 何と何 (this and that) keeps なに
function readsNan(tokens: KuromojiToken[], i: number): boolean {
  const next = tokens[i + 1]?.surface_form ?? '';
  if (!/^[だでてとのなん]/.test(next)) return false;
  return !(next === 'と' && tokens[i + 2]?.surface_form.startsWith('何'));
}

//kuromoji reading for a run of text, or null if any token has no usable reading
export function readTokens(
  text: string,
  tokenizer: KuromojiTokenizer,
  { allowAlnum = false, overrides = true }: ReadingOptions & { overrides?: boolean } = {}
): { kana: string; nameWords: string[] } | null {
  const parts: string[] = [];
  const nameWords = new Set<string>();
  const tokens = tokenizer.tokenize(text);
  const readings = readingsWithCounters(tokens);

  for (let i = 0; i < tokens.length; i++) {
    const fix = overrides ? overrideAt(tokens, i) : null;
    if (fix) {
      parts.push(fix.kana);
      tokens.slice(i, fix.end + 1).forEach((t) => addNameWords(t, nameWords));
      i = fix.end;
      continue;
    }
    const tok = tokens[i];
    const reading = readings[i];
    const surf = tok.surface_form;
    if (surf === '不足' && i > 0 && tokens[i - 1].pos === '名詞') {
      //X不足 (カルシウム不足, 栄養不足) voices to ぶそく; standalone 〜が不足 stays ふそく
      parts.push('ぶそく');
    } else if (surf === '何' && reading === 'ナニ' && readsNan(tokens, i)) {
      parts.push('なん');
    } else if (surf === '何と' && tokens[i + 1]?.surface_form.startsWith('何')) {
      parts.push('なにと');
    } else if (KANA_ONLY_RE.test(surf)) {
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
      addNameWords(tok, nameWords);
    }
  }

  return { kana: parts.join(''), nameWords: Array.from(nameWords) };
}

export function isTypeableReading(kana: string, { allowAlnum = false }: ReadingOptions = {}): boolean {
  const re = allowAlnum ? VALID_KANA_ALNUM_RE : VALID_KANA_RE;
  return re.test(kana) && normalizeKana(kana, false).length > 0;
}
