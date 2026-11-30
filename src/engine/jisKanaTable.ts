export const JIS_KANA_CODE_MAP: Record<string, readonly [string, string]> = {
  // number row
  Digit1: ['ぬ', 'ぬ'],
  Digit2: ['ふ', 'ふ'],
  Digit3: ['あ', 'ぁ'],
  Digit4: ['う', 'ぅ'],
  Digit5: ['え', 'ぇ'],
  Digit6: ['お', 'ぉ'],
  Digit7: ['や', 'ゃ'],
  Digit8: ['ゆ', 'ゅ'],
  Digit9: ['よ', 'ょ'],
  Digit0: ['わ', 'を'],
  Minus: ['ほ', 'ほ'],
  Equal: ['へ', 'へ'],
  IntlYen: ['ー', 'ー'],

  // qwerty
  KeyQ: ['た', 'た'],
  KeyW: ['て', 'て'],
  KeyE: ['い', 'ぃ'],
  KeyR: ['す', 'す'],
  KeyT: ['か', 'か'],
  KeyY: ['ん', 'ん'],
  KeyU: ['な', 'な'],
  KeyI: ['に', 'に'],
  KeyO: ['ら', 'ら'],
  KeyP: ['せ', 'せ'],
  BracketLeft: ['゛', '゛'],
  BracketRight: ['゜', '「'],

  // asdf
  KeyA: ['ち', 'ち'],
  KeyS: ['と', 'と'],
  KeyD: ['し', 'し'],
  KeyF: ['は', 'は'],
  KeyG: ['き', 'き'],
  KeyH: ['く', 'く'],
  KeyJ: ['ま', 'ま'],
  KeyK: ['の', 'の'],
  KeyL: ['り', 'り'],
  Semicolon: ['れ', 'れ'],
  Quote: ['け', 'け'],
  Backslash: ['む', '」'],

  // zxcv
  KeyZ: ['つ', 'っ'],
  KeyX: ['さ', 'さ'],
  KeyC: ['そ', 'そ'],
  KeyV: ['ひ', 'ひ'],
  KeyB: ['こ', 'こ'],
  KeyN: ['み', 'み'],
  KeyM: ['も', 'も'],
  Comma: ['ね', '、'],
  Period: ['る', '。'],
  Slash: ['め', '・'],
  IntlRo: ['ろ', 'ろ'],
};

export const KANA_DAKUTEN_DECOMPOSE: Record<string, readonly [string, '゛' | '゜']> = {
  が: ['か', '゛'],
  ぎ: ['き', '゛'],
  ぐ: ['く', '゛'],
  げ: ['け', '゛'],
  ご: ['こ', '゛'],
  ざ: ['さ', '゛'],
  じ: ['し', '゛'],
  ず: ['す', '゛'],
  ぜ: ['せ', '゛'],
  ぞ: ['そ', '゛'],
  だ: ['た', '゛'],
  ぢ: ['ち', '゛'],
  づ: ['つ', '゛'],
  で: ['て', '゛'],
  ど: ['と', '゛'],
  ば: ['は', '゛'],
  び: ['ひ', '゛'],
  ぶ: ['ふ', '゛'],
  べ: ['へ', '゛'],
  ぼ: ['ほ', '゛'],
  ぱ: ['は', '゜'],
  ぴ: ['ひ', '゜'],
  ぷ: ['ふ', '゜'],
  ぺ: ['へ', '゜'],
  ぽ: ['ほ', '゜'],
  ゔ: ['う', '゛'],
};

export function mapJisKanaCode(code: string, shiftKey: boolean): string | null {
  const pair = JIS_KANA_CODE_MAP[code];
  if (!pair) return null;
  return shiftKey ? pair[1] : pair[0];
}
