//to handle the infinite characters JP has
export const SINGLE_KANA_ROMAJI: Record<string, readonly string[]> = {
  //vowels
  あ: ['a'],
  い: ['i'],
  う: ['u', 'wu', 'whu'],
  え: ['e'],
  お: ['o'],

  //k-row
  か: ['ka', 'ca'],
  き: ['ki'],
  く: ['ku', 'cu', 'qu'],
  け: ['ke'],
  こ: ['ko', 'co'],

  //s-row
  さ: ['sa'],
  し: ['shi', 'si', 'ci'],
  す: ['su'],
  せ: ['se', 'ce'],
  そ: ['so'],

  //t-row
  た: ['ta'],
  ち: ['chi', 'ti'],
  つ: ['tsu', 'tu'],
  て: ['te'],
  と: ['to'],

  //n-row
  な: ['na'],
  に: ['ni'],
  ぬ: ['nu'],
  ね: ['ne'],
  の: ['no'],

  //h-row
  は: ['ha'],
  ひ: ['hi'],
  ふ: ['fu', 'hu'],
  へ: ['he'],
  ほ: ['ho'],

  //m-row
  ま: ['ma'],
  み: ['mi'],
  む: ['mu'],
  め: ['me'],
  も: ['mo'],

  //y-row
  や: ['ya'],
  ゆ: ['yu'],
  よ: ['yo'],

  //r-row
  ら: ['ra'],
  り: ['ri'],
  る: ['ru'],
  れ: ['re'],
  ろ: ['ro'],

  //w-row & n
  わ: ['wa'],
  ゐ: ['wyi'],
  ゑ: ['wye'],
  を: ['wo'],
  ん: ['nn', "n'", 'xn'],

  //g-row
  が: ['ga'],
  ぎ: ['gi'],
  ぐ: ['gu'],
  げ: ['ge'],
  ご: ['go'],

  //z-row
  ざ: ['za'],
  じ: ['ji', 'zi'],
  ず: ['zu'],
  ぜ: ['ze'],
  ぞ: ['zo'],

  //d-row
  だ: ['da'],
  ぢ: ['di'],
  づ: ['du'],
  で: ['de'],
  ど: ['do'],

  //b-row
  ば: ['ba'],
  び: ['bi'],
  ぶ: ['bu'],
  べ: ['be'],
  ぼ: ['bo'],

  //p-row
  ぱ: ['pa'],
  ぴ: ['pi'],
  ぷ: ['pu'],
  ぺ: ['pe'],
  ぽ: ['po'],

  //v
  ゔ: ['vu'],

  //small kana
  ぁ: ['xa', 'la'],
  ぃ: ['xi', 'li', 'xyi', 'lyi'],
  ぅ: ['xu', 'lu'],
  ぇ: ['xe', 'le', 'xye', 'lye'],
  ぉ: ['xo', 'lo'],
  ゃ: ['xya', 'lya'],
  ゅ: ['xyu', 'lyu'],
  ょ: ['xyo', 'lyo'],
  っ: ['xtu', 'ltu', 'xtsu', 'ltsu'],
  ゎ: ['xwa', 'lwa'],
  ゕ: ['xka', 'lka'],
  ゖ: ['xke', 'lke'],

  //long vowel mark & Japanese punctuation
  ー: ['-'],
  '、': [','],
  '。': ['.'],
  '「': ['['],
  '」': [']'],
  '！': ['!'],
  '？': ['?'],
  '・': ['/'],
};

const BASE_DIGRAM_KANA_ROMAJI: Record<string, readonly string[]> = {
  //k-yoon
  きゃ: ['kya'],
  きぃ: ['kyi'],
  きゅ: ['kyu'],
  きぇ: ['kye'],
  きょ: ['kyo'],

  //g-yoon
  ぎゃ: ['gya'],
  ぎぃ: ['gyi'],
  ぎゅ: ['gyu'],
  ぎぇ: ['gye'],
  ぎょ: ['gyo'],

  //s-yoon
  しゃ: ['sha', 'sya'],
  しぃ: ['syi'],
  しゅ: ['shu', 'syu'],
  しぇ: ['she', 'sye'],
  しょ: ['sho', 'syo'],

  //z/j-yoon
  じゃ: ['ja', 'zya', 'jya'],
  じぃ: ['zyi', 'jyi'],
  じゅ: ['ju', 'zyu', 'jyu'],
  じぇ: ['je', 'zye', 'jye'],
  じょ: ['jo', 'zyo', 'jyo'],

  //t/c-yoon
  ちゃ: ['cha', 'tya', 'cya'],
  ちぃ: ['tyi', 'cyi'],
  ちゅ: ['chu', 'tyu', 'cyu'],
  ちぇ: ['che', 'tye', 'cye'],
  ちょ: ['cho', 'tyo', 'cyo'],

  //d-yoon
  ぢゃ: ['dya'],
  ぢぃ: ['dyi'],
  ぢゅ: ['dyu'],
  ぢぇ: ['dye'],
  ぢょ: ['dyo'],

  //n-yoon
  にゃ: ['nya'],
  にぃ: ['nyi'],
  にゅ: ['nyu'],
  にぇ: ['nye'],
  にょ: ['nyo'],

  //h-yoon
  ひゃ: ['hya'],
  ひぃ: ['hyi'],
  ひゅ: ['hyu'],
  ひぇ: ['hye'],
  ひょ: ['hyo'],

  //b-yoon
  びゃ: ['bya'],
  びぃ: ['byi'],
  びゅ: ['byu'],
  びぇ: ['bye'],
  びょ: ['byo'],

  //p-yoon
  ぴゃ: ['pya'],
  ぴぃ: ['pyi'],
  ぴゅ: ['pyu'],
  ぴぇ: ['pye'],
  ぴょ: ['pyo'],

  //m-yoon
  みゃ: ['mya'],
  みぃ: ['myi'],
  みゅ: ['myu'],
  みぇ: ['mye'],
  みょ: ['myo'],

  //r-yoon
  りゃ: ['rya'],
  りぃ: ['ryi'],
  りゅ: ['ryu'],
  りぇ: ['rye'],
  りょ: ['ryo'],

  //f-row
  ふぁ: ['fa', 'fwa'],
  ふぃ: ['fi', 'fwi', 'fyi'],
  ふぅ: ['fwu'],
  ふぇ: ['fe', 'fwe', 'fye'],
  ふぉ: ['fo', 'fwo'],
  ふゃ: ['fya'],
  ふゅ: ['fyu'],
  ふょ: ['fyo'],

  //t/d extended
  てゃ: ['tha'],
  てぃ: ['thi'],
  てゅ: ['thu'],
  てぇ: ['the'],
  てょ: ['tho'],
  でゃ: ['dha'],
  でぃ: ['dhi'],
  でゅ: ['dhu'],
  でぇ: ['dhe'],
  でょ: ['dho'],
  とぁ: ['twa'],
  とぃ: ['twi'],
  とぅ: ['twu'],
  とぇ: ['twe'],
  とぉ: ['two'],
  どぁ: ['dwa'],
  どぃ: ['dwi'],
  どぅ: ['dwu'],
  どぇ: ['dwe'],
  どぉ: ['dwo'],
  つぁ: ['tsa'],
  つぃ: ['tsi'],
  つぇ: ['tse'],
  つぉ: ['tso'],

  //v-row
  ゔぁ: ['va'],
  ゔぃ: ['vi', 'vyi'],
  ゔぇ: ['ve', 'vye'],
  ゔぉ: ['vo'],
  ゔゃ: ['vya'],
  ゔゅ: ['vyu'],
  ゔょ: ['vyo'],

  //w/u extended
  うぁ: ['wha'],
  うぃ: ['wi', 'whi'],
  うぇ: ['we', 'whe'],
  うぉ: ['who'],

  //k/g/q extended
  くぁ: ['qa', 'kwa', 'qwa'],
  くぃ: ['qi', 'qwi', 'qyi'],
  くぅ: ['qwu'],
  くぇ: ['qe', 'qwe', 'qye'],
  くぉ: ['qo', 'qwo'],
  ぐぁ: ['gwa'],
  ぐぃ: ['gwi'],
  ぐぅ: ['gwu'],
  ぐぇ: ['gwe'],
  ぐぉ: ['gwo'],

  //y extended
  いぇ: ['ye'],
};

//keeps canonical shorthand at index 0, then appends every split variant like (texi, teli, kixyo)
//so digrams never commit the first kana early and choke you on a small kana
export const DIGRAM_KANA_ROMAJI: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(BASE_DIGRAM_KANA_ROMAJI).map(([digram, shorthands]) => {
    const firstList = SINGLE_KANA_ROMAJI[digram[0]] ?? [];
    const secondList = SINGLE_KANA_ROMAJI[digram[1]] ?? [];
    const combined: string[] = [...shorthands];
    const seen = new Set<string>(combined);
    for (const a of firstList) {
      for (const b of secondList) {
        const variant = a + b;
        if (!seen.has(variant)) {
          seen.add(variant);
          combined.push(variant);
        }
      }
    }
    return [digram, combined];
  }),
);

export const JAPANESE_PUNCTUATION_REGEX = /[、。「」！？・]/g;
export const JAPANESE_PUNCTUATION_TEST_REGEX = /[、。「」！？・]/;

export function getSingleKanaRomaji(ch: string): readonly string[] {
  const mapped = SINGLE_KANA_ROMAJI[ch];
  if (mapped) return mapped;
  //fallback for ascii digits/letters/hyphens
  return [ch.toLowerCase()];
}

export function getDigramKanaRomaji(pair: string): readonly string[] | undefined {
  return DIGRAM_KANA_ROMAJI[pair];
}
