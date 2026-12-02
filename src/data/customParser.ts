import type { SentenceItem } from '../types';
import { classifySentence } from '../engine/difficulty';
import { getTokenizer, katakanaToHiragana, type KuromojiTokenizer } from '../utils/kuromoji';
import { isTypeableReading, KANJI_RE, readTokens } from '../utils/japaneseReading';

export { katakanaToHiragana };

const INLINE_FURIGANA_RE = /[^[\]]\[[^[\]]+\]/;

//ONLY SHOW kana, kanji, ascii/full-width alnum, and the punctuation the engine knows
const DISPLAY_TEXT_RE =
  /^[ぁ-ゖゝゞァ-ヺー-ヾ一-鿿㐀-䶿豈-﫿々〆〇ヶヵ、。！？「」・A-Za-z0-9０-９Ａ-Ｚａ-ｚ]+$/;

const PUNCT_FOLD: Record<string, string> = {
  '『': '「',
  '』': '」',
  '｢': '「',
  '｣': '」',
  '!': '！',
  '?': '？',
  '｡': '。',
  '､': '、',
  '，': '、',
  ',': '、',
  '．': '。',
  '.': '。',
};
const PUNCT_FOLD_RE = /[『』｢｣!?｡､，,．.]/g;
//novel punctuation nobody can type (…… ―― （） 〜 etc), dropped rather than stranding the run
const UNTYPEABLE_RE = /[\s　…‥―─—–\-－〜～（）()［］[\]【】《》〈〉〔〕{}｛｝"'“”‘’＂＇]/g;

export function cleanPastedText(s: string): string {
  return s.replace(PUNCT_FOLD_RE, (c) => PUNCT_FOLD[c]).replace(UNTYPEABLE_RE, '');
}

export function splitPlainParagraph(line: string): string[] {
  const result: string[] = [];
  let buf = '';
  let quoteDepth = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    buf += ch;

    if (ch === '「' || ch === '『') {
      quoteDepth++;
    } else if (ch === '」' || ch === '』') {
      quoteDepth = Math.max(0, quoteDepth - 1);
      //split after a closing quote that ends a standalone line, not 「…」と聞いた。
      const prev = i > 0 ? line[i - 1] : '';
      const next = i + 1 < line.length ? line[i + 1] : '';
      if (
        quoteDepth === 0 &&
        (prev === '。' || prev === '！' || prev === '？') &&
        !/^[とっ、のはがをにもでやな]/.test(next)
      ) {
        const trimmed = buf.trim();
        if (trimmed) result.push(trimmed);
        buf = '';
      }
    } else if (quoteDepth === 0 && (ch === '。' || ch === '！' || ch === '？')) {
      //don't split before a closing quote like 「本当？」
      const next = i + 1 < line.length ? line[i + 1] : '';
      if (next !== '」' && next !== '』' && next !== '！' && next !== '？') {
        const trimmed = buf.trim();
        if (trimmed) result.push(trimmed);
        buf = '';
      }
    }
  }

  const tail = buf.trim();
  if (tail) result.push(tail);
  return result;
}

// 日本語[にほんご] or |base[reading]
function parseInlineFurigana(line: string): { text: string; kana: string } {
  const rubyPattern =
    /[|｜]([^|｜[\]]+)\[([^\[\]]+)\]|([\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF々〆〇ヶヵ]+|[\u30A1-\u30F6\u30FC]+|[A-Za-z0-9０-９]+)\[([^\[\]]+)\]/g;

  let text = '';
  let kana = '';
  let lastIndex = 0;

  for (const match of line.matchAll(rubyPattern)) {
    const idx = match.index ?? 0;
    const before = line.slice(lastIndex, idx);
    text += before;
    kana += before;

    const base = match[1] ?? match[3] ?? '';
    const reading = match[2] ?? match[4] ?? '';

    text += base;
    kana += reading;
    lastIndex = idx + match[0].length;
  }

  const tail = line.slice(lastIndex);
  text += tail;
  kana += tail;

  return {
    text: text.trim(),
    kana: katakanaToHiragana(kana.trim()),
  };
}

interface ParsedCandidate {
  text: string;
  kana: string;
  needsReading: boolean;
  readingSource: string;
}

function pushCandidate(out: ParsedCandidate[], rawText: string, rawKana: string, plain: boolean) {
  const text = cleanPastedText(rawText);
  const kana = katakanaToHiragana(cleanPastedText(rawKana));
  if (!text || !kana || !DISPLAY_TEXT_RE.test(text)) return;
  const needsReading = KANJI_RE.test(kana);
  //plain lines tokenise the original text so katakana loanwords keep kuromoji's segmentation
  out.push({ text, kana, needsReading, readingSource: plain ? text : kana });
}

function extractCandidates(raw: string): ParsedCandidate[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const candidates: ParsedCandidate[] = [];

  for (const line of lines) {
    // vocab\tfurigana
    if (line.includes('\t')) {
      const cols = line.split('\t').map((c) => c.trim());
      if (cols[0] && cols[1]) {
        pushCandidate(candidates, cols[0], cols[1], false);
        continue;
      }
    }

    // 日本語[にほんご]
    if (line.includes('[') && INLINE_FURIGANA_RE.test(line)) {
      const parsed = parseInlineFurigana(line);
      pushCandidate(candidates, parsed.text, parsed.kana, false);
      continue;
    }

    // 漢字の文 | かんじのぶん
    if (/[|｜]/.test(line)) {
      const sepIndex = line.search(/[|｜]/);
      const left = line.slice(0, sepIndex).trim();
      const right = line.slice(sepIndex + 1).trim();
      if (left && right) {
        pushCandidate(candidates, left, right, false);
        continue;
      }
    }

    for (const sentence of splitPlainParagraph(line)) {
      pushCandidate(candidates, sentence, sentence, true);
    }
  }

  return candidates;
}

export function customTextNeedsReadings(raw: string): boolean {
  return extractCandidates(raw).some((c) => c.needsReading);
}

export interface CustomPreviewLine {
  id: string;
  text: string;
  kana: string;
  needsReading: boolean;
}

//cheap sync pass for the modal; lines needing readings are counted but may still drop once tokenised
export function previewCustomText(raw: string): CustomPreviewLine[] {
  return extractCandidates(raw)
    .filter((c) => c.needsReading || isTypeableReading(c.kana, { allowAlnum: true }))
    .map((c, i) => ({ id: `preview-${i}`, text: c.text, kana: c.kana, needsReading: c.needsReading }));
}

//only emits typeable lines without a tokeniser, lines that still need readings are skipped
export function parseCustomText(raw: string, tokenizer?: KuromojiTokenizer): SentenceItem[] {
  const items: SentenceItem[] = [];

  for (const cand of extractCandidates(raw)) {
    let kana = cand.kana;
    let nameWords: string[] = [];

    if (cand.needsReading) {
      if (!tokenizer) continue;
      const read = readTokens(cand.readingSource, tokenizer, { allowAlnum: true });
      if (!read) continue;
      kana = read.kana;
      nameWords = read.nameWords;
    }

    if (!isTypeableReading(kana, { allowAlnum: true })) continue;

    const item: SentenceItem = {
      id: `custom-${items.length + 1}`,
      category: 'custom',
      text: cand.text,
      kana,
      difficulty: classifySentence(cand.text).difficulty,
      source: 'カスタム',
    };
    if (nameWords.length > 0) item.nameWords = nameWords;
    items.push(item);
  }

  return items;
}

export type CustomParseStage = 'dict' | 'parse';

export async function parseCustomTextAsync(
  raw: string,
  onStage?: (stage: CustomParseStage) => void
): Promise<SentenceItem[]> {
  if (!customTextNeedsReadings(raw)) {
    return parseCustomText(raw);
  }
  onStage?.('dict');
  const tokenizer = await getTokenizer();
  onStage?.('parse');
  return parseCustomText(raw, tokenizer);
}
