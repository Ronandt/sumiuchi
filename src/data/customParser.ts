import type { SentenceItem } from '../types';

//katakana to hiragana using offset and leaving punctuation alone
export function katakanaToHiragana(input: string): string {
  let result = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      result += String.fromCharCode(code - 0x60);
    } else {
      result += input[i];
    }
  }
  return result;
}

function estimateDifficulty(kana: string): 1 | 2 | 3 | 4 | 5 {
  const len = kana.replace(/[、。！？「」・\s]/g, '').length;
  if (len <= 16) return 1;
  if (len <= 28) return 2;
  if (len <= 44) return 3;
  if (len <= 64) return 4;
  return 5;
}

// 日本語[にほんご] etc
function parseInlineFurigana(line: string): { text: string; kana: string } {
  //explicit |base[reading] first and then implicit kanji/katakana/alnum runs before [reading]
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

//accepts inline furigana and pipeseparated　or plain kana lines
export function parseCustomText(raw: string): SentenceItem[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const items: SentenceItem[] = [];

  for (const line of lines) {
    let text = '';
    let kana = '';

    const hasInlineFurigana = line.includes('[') && /[^[\]]\[[^[\]]+\]/.test(line);

    if (hasInlineFurigana) {
      const parsed = parseInlineFurigana(line);
      text = parsed.text;
      kana = parsed.kana;
    } else if (/[|｜]/.test(line)) {
      const sepMatch = line.match(/[|｜]/);
      const sepIndex = sepMatch?.index ?? -1;
      const left = line.slice(0, sepIndex).trim();
      const right = line.slice(sepIndex + 1).trim();

      if (left.length > 0 && right.length > 0) {
        text = left;
        kana = katakanaToHiragana(right);
      } else {
        const fallback = left || right;
        text = fallback;
        kana = katakanaToHiragana(fallback);
      }
    } else {
      text = line;
      kana = katakanaToHiragana(line);
    }

    if (!text || !kana) continue;

    items.push({
      id: `custom-${items.length + 1}`,
      category: 'custom',
      text,
      kana,
      difficulty: estimateDifficulty(kana),
      source: 'カスタム',
    });
  }

  return items;
}
