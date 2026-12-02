//per-kanji progress fill (e.g. 適性職業 -> てき|せい|しょく|ぎょう)
//raw kana % drifts off kanji edges when readings vary in length or have small kana,
//so we split the reading into 1 chunk per kanji by onyomi shape (falling back to mora ratio)
//MORE AND MORE EXCEPTIONS AGAIN THANK YOU JP
const SMALL_KANA = new Set('ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ');
//moras that may end a 2-mora kanji reading (and may not start one for ん/っ/ー)
const SECOND_MORA = new Set(['ん', 'い', 'う', 'き', 'く', 'ち', 'つ', 'っ', 'ー', 'ン', 'イ', 'ウ', 'キ', 'ク', 'チ', 'ツ', 'ッ']);
const CANNOT_START = new Set(['ん', 'っ', 'ー', 'ン', 'ッ']);
const MAX_CHUNK = 4;

interface Mora {
  text: string;
  //kana index (within the reading) just after this mora
  end: number;
}

export function splitMorae(kana: string): Mora[] {
  const chars = Array.from(kana);
  const morae: Mora[] = [];
  chars.forEach((ch, i) => {
    if (SMALL_KANA.has(ch) && morae.length > 0) {
      const last = morae[morae.length - 1];
      last.text += ch;
      last.end = i + 1;
    } else {
      morae.push({ text: ch, end: i + 1 });
    }
  });
  return morae;
}

function chunkCost(morae: Mora[]): number {
  if (CANNOT_START.has(morae[0].text)) return Infinity;
  if (morae.length === 1) return 1;
  if (morae.length === 2) return SECOND_MORA.has(morae[1].text) ? 0 : 2;
  return morae.length; //longer kun'yomi (*cough cough* こころざし) are possible but less likely
}

function splitMoraePerKanji(morae: Mora[], kanjiCount: number): number[] | null {
  const n = morae.length;
  if (kanjiCount <= 0 || n < kanjiCount) return null;
  if (kanjiCount === 1) return [n];

  //using DP for actual problems???
  //best[k][i] = min cost to cover the first i morae with k chunks
  const best: number[][] = Array.from({ length: kanjiCount + 1 }, () => Array(n + 1).fill(Infinity));
  const from: number[][] = Array.from({ length: kanjiCount + 1 }, () => Array(n + 1).fill(-1));
  best[0][0] = 0;
  for (let k = 1; k <= kanjiCount; k++) {
    for (let i = k; i <= n; i++) {
      for (let len = 1; len <= MAX_CHUNK && len <= i; len++) {
        const prev = best[k - 1][i - len];
        if (prev === Infinity) continue;
        const cost = prev + chunkCost(morae.slice(i - len, i));
        if (cost < best[k][i]) {
          best[k][i] = cost;
          from[k][i] = len;
        }
      }
    }
  }
  if (best[kanjiCount][n] === Infinity) return null;

  const sizes: number[] = [];
  for (let k = kanjiCount, i = n; k > 0; k--) {
    const len = from[k][i];
    sizes.unshift(len);
    i -= len;
  }
  return sizes;
}

//mora counts per kanji or null when the reading can't be split sensibly
export function splitReadingPerKanji(kana: string, kanjiCount: number): number[] | null {
  return splitMoraePerKanji(splitMorae(kana), kanjiCount);
}

//returns 0..100 fill % for a kanji run after typedKana chars of its reading are typed
export function kanjiFillPercent(kana: string, typedKana: number, kanjiCount: number): number {
  const morae = splitMorae(kana);
  if (morae.length === 0 || typedKana <= 0) return 0;
  //morae fully typed (the engine never stops inside a digram but just in case 念のため)
  let typedMorae = 0;
  while (typedMorae < morae.length && morae[typedMorae].end <= typedKana) typedMorae++;
  if (typedMorae >= morae.length) return 100;

  const sizes = splitMoraePerKanji(morae, kanjiCount);
  if (!sizes) return Math.round((typedMorae / morae.length) * 100);

  let kanjiDone = 0;
  let moraeLeft = typedMorae;
  while (kanjiDone < sizes.length && moraeLeft >= sizes[kanjiDone]) {
    moraeLeft -= sizes[kanjiDone];
    kanjiDone++;
  }
  const partial = kanjiDone < sizes.length ? moraeLeft / sizes[kanjiDone] : 0;
  return Math.round(((kanjiDone + partial) / kanjiCount) * 100);
}
