import type { TextSegment } from '../types';
import { JAPANESE_PUNCTUATION_TEST_REGEX, getDigramKanaRomaji } from './romajiTable';
import { normalizeKana } from './typingEngine';
import { KANJI_FINAL_KANA, KANJI_INITIAL_KANA } from './kanjiEdges';

export type { TextSegment };

type TokenKind = 'kanji' | 'katakana' | 'hiragana' | 'alnum' | 'punctuation' | 'space' | 'other';

interface RawToken {
  text: string;
  kind: TokenKind;
  normalized: string;
}

const TYPED_PUNCTUATION_SET = new Set(['、', '。', '「', '」', '！', '？']);

//shown in the sentence but not typed so aligned like a word-boundary space
const DISPLAY_ONLY_SEPARATORS = new Set(['・']);

function isKanjiChar(ch: string): boolean {
  const code = ch.codePointAt(0);
  if (code === undefined) return false;
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x20000 && code <= 0x2a6df) ||
    ch === '々' ||
    ch === '〆'
  );
}

function isKatakanaChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x30a1 && code <= 0x30f6;
}

function isHiraganaChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x3041 && code <= 0x3096;
}

function isAlnumChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0xff10 && code <= 0xff19) ||
    (code >= 0xff21 && code <= 0xff3a) ||
    (code >= 0xff41 && code <= 0xff5a)
  );
}

function isWhitespaceChar(ch: string): boolean {
  return /\s/.test(ch);
}

function classifyChar(chars: readonly string[], idx: number, prevKind: TokenKind | null): TokenKind {
  const ch = chars[idx];
  if (isWhitespaceChar(ch) || DISPLAY_ONLY_SEPARATORS.has(ch)) return 'space';
  if (TYPED_PUNCTUATION_SET.has(ch)) return 'punctuation';

  //treat ヶ/ヵ as kanji when adjacent to kanji (cases like 一ヶ月, 三ヵ月)
  if (ch === 'ヶ' || ch === 'ヵ') {
    const prevIsKanji = prevKind === 'kanji';
    const nextIsKanji = idx + 1 < chars.length && isKanjiChar(chars[idx + 1]);
    if (prevIsKanji || nextIsKanji) {
      return 'kanji';
    }
    return 'katakana';
  }

  //long vowel mark e.g ー attaches to preceding katakana or hiragana run
  if (ch === 'ー') {
    if (prevKind === 'katakana') return 'katakana';
    if (prevKind === 'hiragana') return 'hiragana';
    return 'katakana';
  }

  if (isKanjiChar(ch)) return 'kanji';
  if (isKatakanaChar(ch)) return 'katakana';
  if (isHiraganaChar(ch)) return 'hiragana';
  if (isAlnumChar(ch)) return 'alnum';
  return 'other';
}

function tokenizeText(text: string): RawToken[] {
  const chars = Array.from(text);
  const tokens: RawToken[] = [];
  let i = 0;

  while (i < chars.length) {
    const prevKind = tokens.length > 0 ? tokens[tokens.length - 1].kind : null;
    const kind = classifyChar(chars, i, prevKind);

    if (kind === 'punctuation' || kind === 'other') {
      const ch = chars[i];
      tokens.push({ text: ch, kind, normalized: ch });
      i++;
      continue;
    }

    let j = i + 1;
    while (j < chars.length) {
      const nextKind = classifyChar(chars, j, kind);
      if (nextKind !== kind) break;
      j++;
    }

    const slice = chars.slice(i, j).join('');
    const normalized =
      kind === 'katakana' || kind === 'hiragana' || kind === 'alnum'
        ? normalizeKana(slice, true)
        : '';

    tokens.push({ text: slice, kind, normalized });
    i = j;
  }

  return tokens;
}

function variableLengthCost(charCount: number, kanaLen: number): number {
  if (kanaLen <= 0) return 1000;
  const minPreferred = charCount;
  const maxPreferred = charCount * 4;
  if (kanaLen >= minPreferred && kanaLen <= maxPreferred) {
    return Math.abs(kanaLen - charCount * 2.0) * 0.5;
  }
  if (kanaLen < minPreferred) {
    return 10 + (minPreferred - kanaLen) * 5;
  }
  return 4 + (kanaLen - maxPreferred) * 3;
}

//keep punctuation and single-space word boundaries as anchors for dp alignment
function normalizeForAlignment(rawKana: string): string {
  const parts = rawKana
    .trim()
    .split(/[\s\u3000・]+/)
    .filter((p) => p.length > 0)
    .map((p) => normalizeKana(p, true));
  return parts.join(' ');
}

//no reading starts with these, so a kanji/alnum span must not begin on one (ＨＰ|高速, 縹|ょう)
const NON_INITIAL_KANA = new Set([...'ーゃゅょぁぃぅぇぉゎっん']);

//small dp tie-break bonus for common standalone 1-kanji readings (e.g. 姿が目 -> すがた|が|め, not す|が|たがめ)
const COMMON_SINGLE_KANJI_READINGS: Record<string, readonly string[]> = {
  目: ['め'], 手: ['て'], 口: ['くち'], 耳: ['みみ'], 足: ['あし'], 頭: ['あたま'], 顔: ['かお'],
  声: ['こえ'], 姿: ['すがた'], 心: ['こころ'], 体: ['からだ'], 気: ['き'], 息: ['いき'], 血: ['ち'],
  歯: ['は'], 髪: ['かみ'], 胸: ['むね'], 肩: ['かた'], 腕: ['うで'], 指: ['ゆび'], 首: ['くび'],
  背: ['せ'], 腰: ['こし'], 腹: ['はら'], 肌: ['はだ'], 骨: ['ほね'], 瞳: ['ひとみ'], 涙: ['なみだ'],
  人: ['ひと'], 子: ['こ'], 名: ['な'], 私: ['わたし'], 僕: ['ぼく'], 俺: ['おれ'], 君: ['きみ'],
  彼: ['かれ'], 誰: ['だれ'], 何: ['なに', 'なん'], 今: ['いま'], 時: ['とき'], 日: ['ひ'],
  事: ['こと'], 物: ['もの'], 力: ['ちから'], 夢: ['ゆめ'], 音: ['おと'], 色: ['いろ'], 形: ['かたち'],
  光: ['ひかり'], 影: ['かげ'], 風: ['かぜ'], 雨: ['あめ'], 雪: ['ゆき'], 空: ['そら'], 海: ['うみ'],
  山: ['やま'], 川: ['かわ'], 木: ['き'], 葉: ['は'], 花: ['はな'], 水: ['みず'], 火: ['ひ'],
  道: ['みち'], 家: ['いえ'], 窓: ['まど'], 扉: ['とびら'], 壁: ['かべ'], 床: ['ゆか'], 机: ['つくえ'],
  本: ['ほん'], 紙: ['かみ'], 中: ['なか'], 外: ['そと'], 上: ['うえ'], 下: ['した'], 前: ['まえ'],
  後: ['あと', 'うしろ'], 横: ['よこ'], 奥: ['おく'], 先: ['さき'], 間: ['あいだ', 'ま'], 側: ['そば', 'がわ'],
};

const parseEdges = (packed: string) =>
  new Map(packed.split(' ').map((e) => { const [k, ...rest] = Array.from(e); return [k, rest.join('')]; }));
const INITIAL_KANA = parseEdges(KANJI_INITIAL_KANA);
const FINAL_KANA = parseEdges(KANJI_FINAL_KANA);

//length alone can't place a particle that repeats the next reading's kana (自分の能力: じぶんの|うりょく),
//so a reading that starts/ends on a kana its kanji is never seen with costs extra
function edgeKana(text: string): { starts?: string; ends?: string } {
  const chars = Array.from(text);
  return { starts: INITIAL_KANA.get(chars[0]), ends: FINAL_KANA.get(chars[chars.length - 1]) };
}

function alignWithDP(tokens: RawToken[], fullKana: string): Array<[number, number]> | null {
  const M = tokens.length;
  const N = fullKana.length;

  //dp[i][j] = min cost to align tokens[0..i) with fullKana[0..j)
  //more dp...
  const INF = 1e9;
  const dp: Float64Array[] = Array.from({ length: M + 1 }, () => {
    const arr = new Float64Array(N + 1);
    arr.fill(INF);
    return arr;
  });
  const parent: Int32Array[] = Array.from({ length: M + 1 }, () => {
    const arr = new Int32Array(N + 1);
    arr.fill(-1);
    return arr;
  });

  dp[0][0] = 0;

  for (let i = 0; i < M; i++) {
    const tok = tokens[i];
    const edges = tok.kind === 'kanji' ? edgeKana(tok.text) : {};
    const row = dp[i];
    const nextRow = dp[i + 1];
    const nextParent = parent[i + 1];

    for (let j = 0; j <= N; j++) {
      const baseCost = row[j];
      if (baseCost >= INF) continue;

      if (tok.kind === 'space') {
        if (j < N && fullKana[j] === ' ') {
          if (baseCost < nextRow[j + 1]) {
            nextRow[j + 1] = baseCost;
            nextParent[j + 1] = j;
          }
        }
        //allow zero-width match if rawKana omitted the space
        if (baseCost + 6 < nextRow[j]) {
          nextRow[j] = baseCost + 6;
          nextParent[j] = j;
        }
        continue;
      }

      if (tok.kind === 'punctuation' || tok.kind === 'other') {
        if (j < N && fullKana[j] === tok.text) {
          if (baseCost < nextRow[j + 1]) {
            nextRow[j + 1] = baseCost;
            nextParent[j + 1] = j;
          }
        }
        //allow zero-width match if rawKana omitted it
        const skipPenalty = tok.kind === 'punctuation' ? 6 : 0.1;
        if (baseCost + skipPenalty < nextRow[j]) {
          nextRow[j] = baseCost + skipPenalty;
          nextParent[j] = j;
        }
        continue;
      }

      if (tok.kind === 'hiragana' || tok.kind === 'katakana') {
        const expected = tok.normalized;
        const len = expected.length;
        if (j + len <= N && fullKana.slice(j, j + len) === expected) {
          if (baseCost < nextRow[j + len]) {
            nextRow[j + len] = baseCost;
            nextParent[j + len] = j;
          }
        }
        continue;
      }

      if (tok.kind === 'alnum') {
        const expected = tok.normalized;
        const exactLen = expected.length;
        if (exactLen > 0 && j + exactLen <= N && fullKana.slice(j, j + exactLen) === expected) {
          if (baseCost < nextRow[j + exactLen]) {
            nextRow[j + exactLen] = baseCost;
            nextParent[j + exactLen] = j;
          }
        }
        //phonetic reading like AI -> えーあい, 3 -> さん
        if (NON_INITIAL_KANA.has(fullKana[j])) continue;
        const maxLen = Math.min(N - j, Math.max(tok.text.length * 6, 12));
        for (let len = 1; len <= maxLen; len++) {
          if (fullKana[j + len - 1] === ' ') break;
          const cost = baseCost + 0.5 + variableLengthCost(tok.text.length, len);
          if (cost < nextRow[j + len]) {
            nextRow[j + len] = cost;
            nextParent[j + len] = j;
          }
        }
        continue;
      }

      if (NON_INITIAL_KANA.has(fullKana[j])) continue;
      const maxLen = Math.min(N - j, Math.max(tok.text.length * 6, 12));
      const knownReadings = tok.text.length === 1 ? COMMON_SINGLE_KANJI_READINGS[tok.text] : undefined;
      for (let len = 1; len <= maxLen; len++) {
        //to prevent kanji spanning across a space anchor
        if (fullKana[j + len - 1] === ' ') break;
        const readingBonus = knownReadings?.includes(fullKana.slice(j, j + len)) ? -0.6 : 0;
        const first = fullKana[j];
        const last = fullKana[j + len - 1];
        const edgeCost =
          (edges.starts && !edges.starts.includes(first) ? 1.5 : 0) +
          (edges.ends && !edges.ends.includes(last) ? 1.5 : 0);
        const cost = baseCost + variableLengthCost(tok.text.length, len) + readingBonus + edgeCost;
        if (cost < nextRow[j + len]) {
          nextRow[j + len] = cost;
          nextParent[j + len] = j;
        }
      }
    }
  }

  if (dp[M][N] >= INF) {
    return null;
  }

  const spans: Array<[number, number]> = new Array(M);
  let curJ = N;
  for (let i = M; i > 0; i--) {
    const prevJ = parent[i][curJ];
    spans[i - 1] = [prevJ, curJ];
    curJ = prevJ;
  }

  return spans;
}

function toSegmentKind(kind: TokenKind): TextSegment['kind'] {
  if (kind === 'hiragana' || kind === 'katakana') return 'kana';
  if (kind === 'kanji' || kind === 'alnum') return 'kanji';
  return 'punctuation';
}

//keep 2-char digrams (ティ, ファ, きょ...) grouped so highlights stay synced
function splitKanaUnits(run: string): string[] {
  const units: string[] = [];
  let k = 0;
  while (k < run.length) {
    if (k + 1 < run.length) {
      const pair = normalizeKana(run.slice(k, k + 2), true);
      if (pair.length === 2 && getDigramKanaRomaji(pair)) {
        units.push(run.slice(k, k + 2));
        k += 2;
        continue;
      }
    }
    units.push(run[k]);
    k += 1;
  }
  return units;
}

//proportional fallback when dp can't align
function alignProportionally(
  tokens: RawToken[],
  targetKana: string,
  includePunctuation: boolean,
): TextSegment[] {
  const targetKanaLen = targetKana.length;
  const expanded: RawToken[] = [];
  for (const tok of tokens) {
    if ((tok.kind === 'hiragana' || tok.kind === 'katakana') && tok.text.length > 1) {
      for (const unit of splitKanaUnits(tok.text)) {
        expanded.push({ text: unit, kind: tok.kind, normalized: normalizeKana(unit, true) });
      }
    } else {
      expanded.push(tok);
    }
  }

  const weights = expanded.map((t) => {
    if (t.kind === 'space') return 0;
    if (t.kind === 'punctuation') return includePunctuation ? 1 : 0;
    if (t.kind === 'other') return 0;
    return t.kind === 'kanji' ? t.text.length * 2 : t.text.length;
  });

  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const segments: TextSegment[] = [];
  let accWeight = 0;
  let prevEnd = 0;

  for (let i = 0; i < expanded.length; i++) {
    const tok = expanded[i];
    const isPunctuation = tok.kind === 'punctuation' || tok.kind === 'space';
    const segKind = toSegmentKind(tok.kind);

    if (weights[i] === 0 || totalWeight === 0) {
      segments.push({
        text: tok.text,
        kanaStart: prevEnd,
        kanaEnd: prevEnd,
        kind: segKind,
        ...(segKind === 'kanji' ? { reading: '' } : {}),
        ...(isPunctuation ? { isPunctuation: true } : {}),
      });
      continue;
    }

    accWeight += weights[i];
    const isLastWeighted = weights.slice(i + 1).every((w) => w === 0);
    const nextEnd = isLastWeighted
      ? targetKanaLen
      : Math.min(targetKanaLen, Math.max(prevEnd, Math.round((accWeight / totalWeight) * targetKanaLen)));

    segments.push({
      text: tok.text,
      kanaStart: prevEnd,
      kanaEnd: nextEnd,
      kind: segKind,
      ...(segKind === 'kanji' ? { reading: targetKana.slice(prevEnd, nextEnd) } : {}),
      ...(isPunctuation ? { isPunctuation: true } : {}),
    });
    prevEnd = nextEnd;
  }

  return segments;
}

//normalizedKana has the word-gap spaces stripped, and without them adjacent kanji words (咄嗟　縹渺) split anywhere.
//put the gaps back from the raw kana, shifting every gap across one or more alternate-reading swaps
export function wordGapPositions(rawKana: string, activeKana: string, includePunctuation: boolean): number[] {
  return memo(gapCache, `${rawKana}\0${activeKana}\0${+includePunctuation}`, () =>
    computeWordGapPositions(rawKana, activeKana, includePunctuation),
  );
}

//the engine re-asks for the same line's alignment on every mistype, peek and ime commit; results are never mutated
const MEMO_SIZE = 8;
const gapCache = new Map<string, number[]>();
const alignCache = new Map<string, TextSegment[]>();

function memo<T>(cache: Map<string, T>, key: string, compute: () => T): T {
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const value = compute();
  cache.set(key, value);
  if (cache.size > MEMO_SIZE) cache.delete(cache.keys().next().value!);
  return value;
}

function computeWordGapPositions(rawKana: string, activeKana: string, includePunctuation: boolean): number[] {
  const parts = rawKana.split(/[ 　・]/);
  if (parts.length === 1) return [];
  const orig = normalizeKana(rawKana, includePunctuation);

  const origGaps: number[] = [];
  let pos = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    pos += normalizeKana(parts[i], includePunctuation).length;
    origGaps.push(pos);
  }
  if (orig === activeKana) return origGaps;

  const M = orig.length;
  const N = activeKana.length;
  const stride = N + 1;
  const dp = new Int32Array((M + 1) * stride);
  for (let i = 1; i <= M; i++) dp[i * stride] = i;
  for (let j = 1; j <= N; j++) dp[j] = j;

  for (let i = 1; i <= M; i++) {
    const chO = orig.charCodeAt(i - 1);
    const row = i * stride;
    const prevRow = (i - 1) * stride;
    for (let j = 1; j <= N; j++) {
      const sub = dp[prevRow + j - 1] + (chO === activeKana.charCodeAt(j - 1) ? 0 : 1);
      const del = dp[prevRow + j] + 1;
      const ins = dp[row + j - 1] + 1;
      dp[row + j] = sub <= del && sub <= ins ? sub : del <= ins ? del : ins;
    }
  }

  //backtrace from (M, N) to (0, 0), recording the highest active index aligned to each orig boundary
  const origToActive = new Int32Array(M + 1);
  origToActive.fill(-1);
  let i = M;
  let j = N;
  while (i > 0 || j > 0) {
    if (origToActive[i] === -1) origToActive[i] = j;
    if (i > 0 && j > 0) {
      const matchCost = orig.charCodeAt(i - 1) === activeKana.charCodeAt(j - 1) ? 0 : 1;
      if (dp[i * stride + j] === dp[(i - 1) * stride + j - 1] + matchCost) {
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i * stride + j] === dp[(i - 1) * stride + j] + 1) {
      i--;
    } else {
      j--;
    }
  }
  if (origToActive[0] === -1) origToActive[0] = 0;

  return origGaps.map((g) => (origToActive[g] >= 0 ? origToActive[g] : g));
}

function restoreWordGaps(rawKana: string, activeKana: string, includePunctuation: boolean): string {
  if (normalizeKana(rawKana, includePunctuation) === activeKana) return rawKana;
  if (!/[ 　・]/.test(rawKana)) return activeKana;
  const gaps = wordGapPositions(rawKana, activeKana, includePunctuation);
  let out = '';
  let last = 0;
  for (const g of gaps) {
    out += activeKana.slice(last, g) + '　';
    last = g;
  }
  return out + activeKana.slice(last);
}

//align against the engine's live kana (which may carry an alternate reading) without losing word gaps
export function alignToActiveKana(
  text: string,
  rawKana: string,
  activeKana: string,
  includePunctuation: boolean,
): TextSegment[] {
  return memo(alignCache, `${text}\0${rawKana}\0${activeKana}\0${+includePunctuation}`, () =>
    alignTextToKana(text, restoreWordGaps(rawKana, activeKana, includePunctuation), includePunctuation),
  );
}

export function alignTextToKana(
  text: string,
  rawKana: string,
  includePunctuation: boolean,
): TextSegment[] {
  if (text.length === 0) {
    return [];
  }

  const tokens = tokenizeText(text);
  const alignKana = normalizeForAlignment(rawKana);
  const targetKana = normalizeKana(rawKana, includePunctuation);

  if (targetKana.length === 0) {
    const emptySegments: TextSegment[] = [];
    for (const tok of tokens) {
      const segKind = toSegmentKind(tok.kind);
      if ((tok.kind === 'hiragana' || tok.kind === 'katakana') && tok.text.length > 1) {
        for (const unit of splitKanaUnits(tok.text)) {
          emptySegments.push({ text: unit, kanaStart: 0, kanaEnd: 0, kind: 'kana' });
        }
      } else {
        const isPunctuation = tok.kind === 'punctuation' || tok.kind === 'space';
        emptySegments.push({
          text: tok.text,
          kanaStart: 0,
          kanaEnd: 0,
          kind: segKind,
          ...(segKind === 'kanji' ? { reading: '' } : {}),
          ...(isPunctuation ? { isPunctuation: true } : {}),
        });
      }
    }
    return emptySegments;
  }

  const dpSpans = alignWithDP(tokens, alignKana);
  if (!dpSpans) {
    return alignProportionally(tokens, targetKana, includePunctuation);
  }

  //map alignKana indices -> targetKana indices (spaces stay zero-width)
  const indexMap = new Int32Array(alignKana.length + 1);
  let targetPos = 0;
  for (let i = 0; i < alignKana.length; i++) {
    indexMap[i] = targetPos;
    const ch = alignKana[i];
    if (ch === ' ') {
      continue;
    }
    if (!includePunctuation && JAPANESE_PUNCTUATION_TEST_REGEX.test(ch)) {
      continue;
    }
    targetPos++;
  }
  indexMap[alignKana.length] = targetPos;

  const segments: TextSegment[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const [fullStart, fullEnd] = dpSpans[i];
    const segKind = toSegmentKind(tok.kind);

    if (
      (tok.kind === 'hiragana' || tok.kind === 'katakana') &&
      fullEnd - fullStart === tok.text.length
    ) {
      let offset = 0;
      for (const unit of splitKanaUnits(tok.text)) {
        segments.push({
          text: unit,
          kanaStart: indexMap[fullStart + offset],
          kanaEnd: indexMap[fullStart + offset + unit.length],
          kind: 'kana',
        });
        offset += unit.length;
      }
      continue;
    }

    const isPunctuation = tok.kind === 'punctuation' || tok.kind === 'space';
    const reading =
      segKind === 'kanji' ? alignKana.slice(fullStart, fullEnd).replace(/ /g, '') : undefined;

    segments.push({
      text: tok.text,
      kanaStart: indexMap[fullStart],
      kanaEnd: indexMap[fullEnd],
      kind: segKind,
      ...(reading !== undefined ? { reading } : {}),
      ...(isPunctuation ? { isPunctuation: true } : {}),
    });
  }

  return segments;
}
