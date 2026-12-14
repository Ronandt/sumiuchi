import { describe, expect, it } from 'vitest';
import type { EngineState, SentenceItem } from '../types';
import {
  clearPendingRomaji,
  computeRemainingRomajiHint,
  createEngineState,
  normalizeKana,
  processImeInput,
  processKanaKeystroke,
  processKeystroke,
} from './typingEngine';

function makeSentence(kana: string, text = kana): SentenceItem {
  return {
    id: 'test-1',
    category: 'everyday',
    text,
    kana,
    difficulty: 2,
  };
}

function typeString(
  initialState: EngineState,
  input: string,
): { state: EngineState; allAccepted: boolean; completedAtEnd: boolean } {
  let state = initialState;
  let allAccepted = true;
  let completedAtEnd = false;

  for (let i = 0; i < input.length; i++) {
    const res = processKeystroke(state, input[i]);
    if (!res.accepted) {
      allAccepted = false;
    }
    state = res.state;
    completedAtEnd = res.completedSentence;
  }

  return { state, allAccepted, completedAtEnd };
}

describe('normalizeKana', () => {
  it('converts katakana to hiragana while preserving ー', () => {
    expect(normalizeKana('コーヒーとカレー', false)).toBe('こーひーとかれー');
    expect(normalizeKana('ヴァイオリン', false)).toBe('ゔぁいおりん');
    expect(normalizeKana('パーティー', false)).toBe('ぱーてぃー');
  });

  it('keeps punctuation when includePunctuation is true and strips it when false', () => {
    const raw = '「こんにちは、せかい！」きょうは、はれ。・テスト？';
    //・ is display-only (never typed), stripped even with punctuation on
    expect(normalizeKana(raw, true)).toBe('「こんにちは、せかい！」きょうは、はれ。てすと？');
    expect(normalizeKana(raw, false)).toBe('こんにちはせかいきょうははれてすと');
  });

  it('strips spaces including full-width spaces regardless of includePunctuation', () => {
    expect(normalizeKana('おはよう　ございます ', false)).toBe('おはようございます');
    expect(normalizeKana('としょかん　せいじゃく　かいこう　よいん', true)).toBe(
      'としょかんせいじゃくかいこうよいん',
    );
    expect(normalizeKana('としょかん せいじゃく かいこう よいん', true)).toBe(
      'としょかんせいじゃくかいこうよいん',
    );
  });
});

describe('romaji input variants (Hepburn, Kunrei-shiki, Nihon-shiki, extended)', () => {
  const variantCases: Array<[string, string[]]> = [
    ['し', ['shi', 'si', 'ci']],
    ['ち', ['chi', 'ti']],
    ['つ', ['tsu', 'tu']],
    ['ふ', ['fu', 'hu']],
    ['じ', ['ji', 'zi']],
    ['しゃ', ['sha', 'sya']],
    ['しゅ', ['shu', 'syu']],
    ['しょ', ['sho', 'syo']],
    ['ちゃ', ['cha', 'tya', 'cya']],
    ['ちゅ', ['chu', 'tyu', 'cyu']],
    ['ちょ', ['cho', 'tyo', 'cyo']],
    ['じゃ', ['ja', 'zya', 'jya']],
    ['じゅ', ['ju', 'zyu', 'jyu']],
    ['じょ', ['jo', 'zyo', 'jyo']],
    ['ふぁ', ['fa', 'fwa', 'fuxa', 'hula']],
    ['ふぃ', ['fi', 'fwi', 'fyi']],
    ['ふぇ', ['fe', 'fwe', 'fye']],
    ['ふぉ', ['fo', 'fwo']],
    ['てぃ', ['thi', 'texi', 'teli']],
    ['でぃ', ['dhi', 'dexi', 'deli']],
    ['ゔぁ', ['va', 'vuxa', 'vula']],
    ['ゔぃ', ['vi', 'vyi']],
    ['ゔ', ['vu']],
    ['ゔぇ', ['ve', 'vye']],
    ['ゔぉ', ['vo']],
    ['ぁ', ['xa', 'la']],
    ['ぃ', ['xi', 'li']],
    ['ぅ', ['xu', 'lu']],
    ['ぇ', ['xe', 'le']],
    ['ぉ', ['xo', 'lo']],
    ['ゃ', ['xya', 'lya']],
    ['ゅ', ['xyu', 'lyu']],
    ['ょ', ['xyo', 'lyo']],
  ];

  for (const [kana, variants] of variantCases) {
    it(`accepts all variants for ${kana}: ${variants.join(', ')}`, () => {
      for (const variant of variants) {
        const init = createEngineState(makeSentence(kana), false);
        const { state, allAccepted, completedAtEnd } = typeString(init, variant);
        expect(allAccepted, `variant "${variant}" for ${kana}`).toBe(true);
        expect(completedAtEnd, `completion for "${variant}"`).toBe(true);
        expect(state.isComplete).toBe(true);
        expect(state.completedRomaji).toBe(variant);
        expect(state.mistypes).toBe(0);
      }
    });
  }
});

describe('sokuon (っ) handling', () => {
  it('handles consonant doubling and explicit small tsu for きって', () => {
    for (const input of ['kitte', 'kixtute', 'kiltute', 'kixtsute', 'kiltsute']) {
      const init = createEngineState(makeSentence('きって'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.completedRomaji).toBe(input);
    }
  });

  it('handles ざっし with both zasshi and zassi', () => {
    for (const input of ['zasshi', 'zassi', 'zaxtsushi', 'zaltusi']) {
      const init = createEngineState(makeSentence('ざっし'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete).toBe(true);
    }
  });

  it('handles まっちゃ with matcha, maccha, mattya, maccya, and explicit xtu', () => {
    for (const input of ['matcha', 'maccha', 'mattya', 'maccya', 'maxtucha', 'maltutya']) {
      const init = createEngineState(makeSentence('まっちゃ'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete).toBe(true);
    }
  });

  it('handles trailing っ via explicit xtu/ltu/xtsu/ltsu', () => {
    for (const input of ['axtu', 'altu', 'axtsu', 'altsu']) {
      const init = createEngineState(makeSentence('あっ'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete).toBe(true);
    }
  });
});

describe('moraic n (ん) handling', () => {
  it('accepts kanji, kanzi, kannji, kannzi, kan\'ji, kaxnji for かんじ', () => {
    for (const input of ['kanji', 'kanzi', 'kannji', 'kannzi', "kan'ji", 'kaxnji']) {
      const init = createEngineState(makeSentence('かんじ'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete).toBe(true);
    }
  });

  it('requires nn / n\' / xn before vowels (かんい)', () => {
    // reject single 'n' followed by 'i'
    let state = createEngineState(makeSentence('かんい'), false);
    state = typeString(state, 'kan').state;
    const rejected = processKeystroke(state, 'i');
    expect(rejected.accepted).toBe(false);
    expect(rejected.state.mistypes).toBe(1);

    for (const input of ['kanni', "kan'i", 'kaxni']) {
      const init = createEngineState(makeSentence('かんい'), false);
      const { state: done, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(done.isComplete).toBe(true);
    }
  });

  it('requires nn / n\' / xn before n-row (こんな) and y-row (こんや)', () => {
    // こんな: k + o + n + a should reject 'a' after single 'n'
    let s1 = typeString(createEngineState(makeSentence('こんな'), false), 'kon').state;
    expect(processKeystroke(s1, 'a').accepted).toBe(false);

    for (const input of ['konnna', "kon'na", 'koxnna']) {
      const { allAccepted, completedAtEnd } = typeString(
        createEngineState(makeSentence('こんな'), false),
        input,
      );
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
    }

    // こんや: single 'n' followed by 'y' must be rejected
    let s2 = typeString(createEngineState(makeSentence('こんや'), false), 'kon').state;
    expect(processKeystroke(s2, 'y').accepted).toBe(false);

    for (const input of ['konnya', "kon'ya", 'koxnya']) {
      const { allAccepted, completedAtEnd } = typeString(
        createEngineState(makeSentence('こんや'), false),
        input,
      );
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
    }
  });

  it('requires nn / n\' / xn at end of sentence (にほん)', () => {
    const singleN = typeString(createEngineState(makeSentence('にほん'), false), 'nihon');
    expect(singleN.allAccepted).toBe(true);
    expect(singleN.state.isComplete).toBe(false);
    expect(singleN.state.pendingRomaji).toBe('n');

    for (const input of ['nihonn', "nihon'", 'nihoxn']) {
      const { state, allAccepted, completedAtEnd } = typeString(
        createEngineState(makeSentence('にほん'), false),
        input,
      );
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete).toBe(true);
    }
  });
});

describe('long vowel mark (ー) and punctuation', () => {
  it('maps ー to - and handles katakana input', () => {
    const init = createEngineState(makeSentence('コンピューター'), false);
    const { state, allAccepted, completedAtEnd } = typeString(init, 'konpyu-ta-');
    expect(allAccepted).toBe(true);
    expect(completedAtEnd).toBe(true);
    expect(state.isComplete).toBe(true);
  });

  it('maps Japanese punctuation when includePunctuation is true (・ is skipped, not typed)', () => {
    const sentence = makeSentence('「あ、い。」う！え？お・か');
    const init = createEngineState(sentence, true);
    const { state, allAccepted, completedAtEnd } = typeString(init, '[a,i.]u!e?oka');
    expect(allAccepted).toBe(true);
    expect(completedAtEnd).toBe(true);
    expect(state.isComplete).toBe(true);
  });

  it('strips Japanese punctuation when includePunctuation is false', () => {
    const sentence = makeSentence('「あ、い。」う！え？お・か');
    const init = createEngineState(sentence, false);
    const { state, allAccepted, completedAtEnd } = typeString(init, 'aiueoka');
    expect(allAccepted).toBe(true);
    expect(completedAtEnd).toBe(true);
    expect(state.isComplete).toBe(true);
  });
});

describe('dynamic remainingRomajiHint', () => {
  it('adapts smoothly as user types Hepburn or Kunrei variants', () => {
    let state = createEngineState(makeSentence('しゃしん'), false);
    expect(state.remainingRomajiHint).toBe('shashinn');

    state = processKeystroke(state, 's').state;
    expect(state.pendingRomaji).toBe('s');
    expect(state.remainingRomajiHint).toBe('hashinn');

    // switch to kunrei 'y' -> 'sy'
    state = processKeystroke(state, 'y').state;
    expect(state.pendingRomaji).toBe('sy');
    expect(state.remainingRomajiHint).toBe('ashinn');

    state = processKeystroke(state, 'a').state;
    expect(state.pendingRomaji).toBe('');
    expect(state.remainingRomajiHint).toBe('shinn');

    state = processKeystroke(state, 's').state;
    expect(state.remainingRomajiHint).toBe('hinn');

    // complete し with kunrei 'i'
    state = processKeystroke(state, 'i').state;
    expect(state.remainingRomajiHint).toBe('nn');

    state = processKeystroke(state, 'n').state;
    expect(state.remainingRomajiHint).toBe('n');

    state = processKeystroke(state, 'n').state;
    expect(state.remainingRomajiHint).toBe('');
    expect(state.isComplete).toBe(true);
  });

  it('adapts hint for sokuon when choosing maccha vs matcha', () => {
    let state = createEngineState(makeSentence('まっちゃ'), false);
    expect(state.remainingRomajiHint).toBe('matcha');

    state = typeString(state, 'ma').state;
    expect(state.remainingRomajiHint).toBe('tcha');

    // User types 'c' for maccha
    state = processKeystroke(state, 'c').state;
    expect(state.remainingRomajiHint).toBe('cha');

    state = processKeystroke(state, 'c').state;
    expect(state.remainingRomajiHint).toBe('ha');
  });

  it('shows concise single-n hint for かんじ and nn hint for かんい', () => {
    expect(computeRemainingRomajiHint('かんじ', 0, '')).toBe('kanji');
    expect(computeRemainingRomajiHint('かんじ', 1, 'n')).toBe('ji');
    expect(computeRemainingRomajiHint('かんい', 0, '')).toBe('kanni');
    expect(computeRemainingRomajiHint('かんい', 1, 'n')).toBe('ni');
  });
});

describe('mistypes, streaks, non-printable keys, and full sentences', () => {
  it('tracks mistypes, lastMistypedKey, resets streak, records mistypedKana, and preserves maxStreak', () => {
    let state = createEngineState(makeSentence('さくら'), false);
    expect(state.lastMistypedKey).toBeNull();
    state = typeString(state, 'sak').state;
    expect(state.correctKeystrokes).toBe(3);
    expect(state.streak).toBe(3);
    expect(state.maxStreak).toBe(3);
    expect(state.lastMistypedKey).toBeNull();

    const err = processKeystroke(state, 'z');
    expect(err.accepted).toBe(false);
    expect(err.completedSentence).toBe(false);
    expect(err.state.mistypes).toBe(1);
    expect(err.state.streak).toBe(0);
    expect(err.state.maxStreak).toBe(3);
    expect(err.state.mistypedKana['く']).toBe(1);
    expect(err.state.lastErrorAt).not.toBeNull();
    expect(err.state.lastMistypedKey).toBe('z');

    // Next accepted keystroke clears lastMistypedKey
    const recovered = processKeystroke(err.state, 'u');
    expect(recovered.accepted).toBe(true);
    expect(recovered.state.lastMistypedKey).toBeNull();

    // Finish remaining keys
    const done = typeString(recovered.state, 'ra');
    expect(done.allAccepted).toBe(true);
    expect(done.completedAtEnd).toBe(true);
    expect(done.state.correctKeystrokes).toBe(6);
    expect(done.state.streak).toBe(3);
    expect(done.state.maxStreak).toBe(3);
    expect(done.state.mistypes).toBe(1);
    expect(done.state.lastMistypedKey).toBeNull();
  });

  it('ignores non-printable modifier keys without counting mistypes', () => {
    const init = createEngineState(makeSentence('あ'), false);
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'Backspace', 'Enter', 'Escape']) {
      const res = processKeystroke(init, key);
      expect(res.accepted).toBe(false);
      expect(res.state.mistypes).toBe(0);
      expect(res.state).toBe(init);
    }
  });

  it('normalizes uppercase letters and ignores keys after completion', () => {
    const init = createEngineState(makeSentence('あい'), false);
    const { state, allAccepted, completedAtEnd } = typeString(init, 'AI');
    expect(allAccepted).toBe(true);
    expect(completedAtEnd).toBe(true);
    expect(state.isComplete).toBe(true);

    const after = processKeystroke(state, 'a');
    expect(after.accepted).toBe(false);
    expect(after.completedSentence).toBe(false);
    expect(after.state.mistypes).toBe(0);
  });

  it('completes a realistic full Japanese sentence with mixed features', () => {
    const sentence = makeSentence(
      'きょうは、コーヒーをのみながら、まっちゃケーキをたべた。',
      '今日は、コーヒーを飲みながら、抹茶ケーキを食べた。',
    );
    const init = createEngineState(sentence, true);
    const { state, allAccepted, completedAtEnd } = typeString(
      init,
      'kyouha,ko-hi-wonominagara,matchake-kiwotabeta.',
    );
    expect(allAccepted).toBe(true);
    expect(completedAtEnd).toBe(true);
    expect(state.isComplete).toBe(true);
    expect(state.mistypes).toBe(0);
  });
});

describe('digram un-strandability (all DIGRAM_KANA_ROMAJI) and clearPendingRomaji', () => {
  it('handles ブティック (ぶてぃっく) with buthikku, butelikku, butexikku, and Backspace recovery', () => {
    for (const input of ['buthikku', 'butelikku', 'butexikku', 'butelyikku', 'butexyikku']) {
      const init = createEngineState(makeSentence('ぶてぃっく', 'ブティック'), false);
      const { state, allAccepted, completedAtEnd } = typeString(init, input);
      expect(allAccepted, input).toBe(true);
      expect(completedAtEnd, input).toBe(true);
      expect(state.isComplete, input).toBe(true);
      expect(state.completedRomaji, input).toBe(input);
    }

    // typing 'bute' must keep kanaIndex on てぃ (1) with pendingRomaji = 'te', never stranding on ぃ (2)
    const afterBute = typeString(createEngineState(makeSentence('ぶてぃっく', 'ブティック'), false), 'bute');
    expect(afterBute.allAccepted).toBe(true);
    expect(afterBute.state.kanaIndex).toBe(1);
    expect(afterBute.state.pendingRomaji).toBe('te');
    expect(afterBute.state.remainingRomajiHint).toBe('xikku');

    // backspace clears 'te' cleanly so 'thikku' completes ブティック
    const cleared = clearPendingRomaji(afterBute.state);
    expect(cleared.kanaIndex).toBe(1);
    expect(cleared.pendingRomaji).toBe('');
    expect(cleared.remainingRomajiHint).toBe('thikku');
    expect(cleared.mistypes).toBe(0);

    const recovered = typeString(cleared, 'thikku');
    expect(recovered.allAccepted).toBe(true);
    expect(recovered.completedAtEnd).toBe(true);
    expect(recovered.state.isComplete).toBe(true);
  });

  it('never strands on standalone ょ when typing ki on きょうもん (経文)', () => {
    const init = createEngineState(makeSentence('きょうもん', '経文'), false);
    const afterKi = typeString(init, 'ki');
    expect(afterKi.allAccepted).toBe(true);
    // kanaIndex stays at 0 (きょ), not 1 (ょ)
    expect(afterKi.state.kanaIndex).toBe(0);
    expect(afterKi.state.pendingRomaji).toBe('ki');

    // can finish via split form 'xyoumonn' or 'lyoumonn'
    expect(typeString(afterKi.state, 'xyoumonn').completedAtEnd).toBe(true);
    expect(typeString(afterKi.state, 'lyoumonn').completedAtEnd).toBe(true);

    // or backspace and type shorthand 'kyoumonn'
    const cleared = clearPendingRomaji(afterKi.state);
    expect(cleared.kanaIndex).toBe(0);
    expect(cleared.pendingRomaji).toBe('');
    expect(typeString(cleared, 'kyoumonn').completedAtEnd).toBe(true);
  });

  it('never commits first kana early on extended katakana digrams (ふぁ, ゔぁ, うぃ, ちぇ, まっちゃ)', () => {
    const cases: Array<[string, string, string]> = [
      ['ふぁ', 'fu', 'xa'],
      ['ふぁ', 'hu', 'la'],
      ['ゔぁ', 'vu', 'xa'],
      ['うぃ', 'u', 'li'],
      ['ちぇ', 'chi', 'xe'],
      ['でぃ', 'de', 'li'],
      ['とぅ', 'to', 'xu'],
      ['くぁ', 'ku', 'la'],
    ];
    for (const [kana, prefix, suffix] of cases) {
      const mid = typeString(createEngineState(makeSentence(kana), false), prefix);
      expect(mid.allAccepted, `${kana} prefix ${prefix}`).toBe(true);
      expect(mid.state.kanaIndex, `${kana} must stay at 0 after ${prefix}`).toBe(0);
      expect(mid.state.pendingRomaji, `${kana} pending ${prefix}`).toBe(prefix);
      const done = typeString(mid.state, suffix);
      expect(done.allAccepted, `${kana} suffix ${suffix}`).toBe(true);
      expect(done.completedAtEnd, `${kana} complete`).toBe(true);
    }

    // まっちゃ: 'matti' stays at kanaIndex 2 (ちゃ) with pending 'ti', never stranding on ゃ (3)
    const matti = typeString(createEngineState(makeSentence('まっちゃ'), false), 'matti');
    expect(matti.allAccepted).toBe(true);
    expect(matti.state.kanaIndex).toBe(2);
    expect(matti.state.pendingRomaji).toBe('ti');
    expect(typeString(matti.state, 'xya').completedAtEnd).toBe(true);
  });

  it('clearPendingRomaji resets pending prefix and recalculates hint without counting a mistype', () => {
    const init = createEngineState(makeSentence('しゃしん'), false);
    expect(clearPendingRomaji(init)).toBe(init);

    let state = typeString(init, 'sy').state;
    expect(state.pendingRomaji).toBe('sy');
    expect(state.remainingRomajiHint).toBe('ashinn');

    state = processKeystroke(state, 'z').state;
    expect(state.mistypes).toBe(1);
    expect(state.lastMistypedKey).toBe('z');

    const cleared = clearPendingRomaji(state);
    expect(cleared.pendingRomaji).toBe('');
    expect(cleared.lastMistypedKey).toBeNull();
    expect(cleared.remainingRomajiHint).toBe('shashinn');
    expect(cleared.mistypes).toBe(1); // unchanged
    expect(cleared.kanaIndex).toBe(0);

    // can now cleanly type hepburn 'sha'
    const done = typeString(cleared, 'shashinn');
    expect(done.allAccepted).toBe(true);
    expect(done.completedAtEnd).toBe(true);
  });

  it('types space-separated word assortments continuously without Spacebar (punct ON & OFF)', () => {
    const sentence: SentenceItem = {
      id: 'words-test-1',
      category: 'words',
      text: '図書館　静寂　邂逅　余韻',
      kana: 'としょかん　せいじゃく　かいこう　よいん',
      difficulty: 4,
    };

    for (const includePunctuation of [true, false]) {
      const init = createEngineState(sentence, includePunctuation);
      expect(init.normalizedKana).toBe('としょかんせいじゃくかいこうよいん');
      const { state, allAccepted, completedAtEnd } = typeString(
        init,
        'toshokanseijakukaikouyoinn',
      );
      expect(allAccepted, `punct=${includePunctuation}`).toBe(true);
      expect(completedAtEnd, `punct=${includePunctuation}`).toBe(true);
      expect(state.isComplete).toBe(true);
      expect(state.mistypes).toBe(0);
    }
  });
});

describe('processImeInput (Smart Japanese IME mode)', () => {
  const penSentence = makeSentence(
    'いんくのにじんだまんねんひつで',
    'インクの滲んだ万年筆で',
  );

  it('accepts Kanji commits (万年筆) and credits canonical romaji keystrokes', () => {
    let state = createEngineState(penSentence, false);
    // Advance to 万年筆 (kanaIndex 8)
    const prefix = processImeInput(state, 'インクの滲んだ', false);
    expect(prefix.acceptedChars).toBe(7);
    expect(prefix.mistypedChars).toBe(0);
    expect(prefix.state.kanaIndex).toBe(8);

    const pen = processImeInput(prefix.state, '万年筆', false);
    expect(pen.acceptedChars).toBe(3);
    expect(pen.mistypedChars).toBe(0);
    expect(pen.completedSentence).toBe(false);
    expect(pen.state.kanaIndex).toBe(14);
    // まんねんひつ -> mannnenn hitsu, verify romaji credit > 0 and streak matches
    expect(pen.state.correctKeystrokes).toBe(pen.state.completedRomaji.length);
    expect(pen.state.streak).toBe(pen.state.correctKeystrokes);
    expect(pen.state.pendingRomaji).toBe('');

    const end = processImeInput(pen.state, 'で', false);
    expect(end.acceptedChars).toBe(1);
    expect(end.completedSentence).toBe(true);
    expect(end.state.isComplete).toBe(true);
  });

  it('accepts Hiragana commits (まんねんひつ) for Kanji targets', () => {
    let state = createEngineState(penSentence, false);
    state = processImeInput(state, 'いんくのにじんだ', false).state;
    expect(state.kanaIndex).toBe(8);

    const pen = processImeInput(state, 'まんねんひつ', false);
    expect(pen.acceptedChars).toBe(6);
    expect(pen.mistypedChars).toBe(0);
    expect(pen.state.kanaIndex).toBe(14);

    const done = processImeInput(pen.state, 'で', false);
    expect(done.completedSentence).toBe(true);
    expect(done.state.isComplete).toBe(true);
  });

  it('accepts mixed Kanji + Kana + Katakana phrases in a single commit', () => {
    const init = createEngineState(penSentence, false);
    const res = processImeInput(init, 'インクの滲んだ万年筆で', false);
    expect(res.acceptedChars).toBe(11);
    expect(res.mistypedChars).toBe(0);
    expect(res.completedSentence).toBe(true);
    expect(res.state.isComplete).toBe(true);
    expect(res.state.mistypes).toBe(0);
  });

  it('accepts single-kana commits (JIS Kana / flick style)', () => {
    let state = createEngineState(makeSentence('さくら', '桜'), false);
    for (const ch of ['さ', 'く', 'ら']) {
      const res = processImeInput(state, ch, false);
      expect(res.acceptedChars).toBe(1);
      expect(res.mistypedChars).toBe(0);
      state = res.state;
    }
    expect(state.isComplete).toBe(true);
    expect(state.correctKeystrokes).toBe(6); // sa(2) + ku(2) + ra(2)
  });

  it('records mistypes on wrong homophone (今日門 on 経文) without stranding', () => {
    const init = createEngineState(makeSentence('きょうもん', '経文'), false);
    const wrong = processImeInput(init, '今日門', false);
    expect(wrong.acceptedChars).toBe(0);
    expect(wrong.mistypedChars).toBe(3);
    expect(wrong.completedSentence).toBe(false);
    expect(wrong.state.kanaIndex).toBe(0);
    expect(wrong.state.mistypes).toBe(3);
    expect(wrong.state.streak).toBe(0);
    expect(wrong.state.lastErrorAt).not.toBeNull();
    expect(wrong.state.lastMistypedKey).toBe('門');
    expect(wrong.state.mistypedKana['きょ']).toBe(3);

    // Recover with correct Kanji commit
    const recovered = processImeInput(wrong.state, '経文', false);
    expect(recovered.acceptedChars).toBe(2);
    expect(recovered.mistypedChars).toBe(0);
    expect(recovered.completedSentence).toBe(true);
    expect(recovered.state.isComplete).toBe(true);
    expect(recovered.state.lastMistypedKey).toBeNull();
  });

  it('handles punctuation ON vs OFF cleanly', () => {
    const sent = makeSentence('こんにちは、せかい。', '今日は、世界。');

    // punctuation off skips 、 and 。; punctuation on requires them
    const offInit = createEngineState(sent, false);
    const offRes = processImeInput(offInit, '今日は、世界。', false);
    expect(offRes.completedSentence).toBe(true);
    expect(offRes.mistypedChars).toBe(0);

    // punctuation on requires 、 and 。 to match normalizedKana
    const onInit = createEngineState(sent, true);
    const onPartial = processImeInput(onInit, '今日は世界', true);
    // '今日は' matches (5 kana), then '世' fails because normalizedKana[5] is '、'
    expect(onPartial.state.kanaIndex).toBe(5);
    expect(onPartial.mistypedChars).toBeGreaterThan(0);

    const onFull = processImeInput(onInit, '今日は、世界。', true);
    expect(onFull.completedSentence).toBe(true);
    expect(onFull.mistypedChars).toBe(0);
  });

  it('handles Words mode spaces cleanly in IME commits', () => {
    const wordsSent: SentenceItem = {
      id: 'words-ime-1',
      category: 'words',
      text: '図書館　静寂　邂逅',
      kana: 'としょかん　せいじゃく　かいこう',
      difficulty: 4,
    };
    const init = createEngineState(wordsSent, true);
    const res = processImeInput(init, '図書館 静寂　邂逅', true);
    expect(res.completedSentence).toBe(true);
    expect(res.mistypedChars).toBe(0);
    expect(res.state.isComplete).toBe(true);
  });

  it('in strict mode, rejects unconverted hiragana and wrong homophones, and requires exact kanji/katakana', () => {
    const sent = makeSentence('きょうはコーヒーをのんでかえる', '今日はコーヒーを飲んで帰る');
    const init = createEngineState(sent, false);

    const badKana = processImeInput(init, 'きょう', false, true);
    expect(badKana.acceptedChars).toBe(0);
    expect(badKana.mistypedChars).toBe(3);
    expect(badKana.state.kanaIndex).toBe(0);

    const step1 = processImeInput(badKana.state, '今日は', false, true);
    expect(step1.mistypedChars).toBe(0);
    expect(step1.state.kanaIndex).toBe(4);

    const badKatakana = processImeInput(step1.state, 'こーひー', false, true);
    expect(badKatakana.acceptedChars).toBe(0);
    expect(badKatakana.mistypedChars).toBe(4);
    expect(badKatakana.state.kanaIndex).toBe(4);

    const step2 = processImeInput(badKatakana.state, 'コーヒーを飲んで', false, true);
    expect(step2.mistypedChars).toBe(0);

    const wrongKanji = processImeInput(step2.state, '変える', false, true);
    expect(wrongKanji.acceptedChars).toBe(0);
    expect(wrongKanji.mistypedChars).toBe(3);
    expect(wrongKanji.state.kanaIndex).toBe(step2.state.kanaIndex);

    const done = processImeInput(wrongKanji.state, '帰る', false, true);
    expect(done.mistypedChars).toBe(0);
    expect(done.completedSentence).toBe(true);
    expect(done.state.isComplete).toBe(true);
  });

  it('in strict mode, allows char-by-char same-script digrams and full/half-width alnum', () => {
    const digramSent = makeSentence('しゃしんシャツ', 'しゃしんシャツ');
    let state = createEngineState(digramSent, false);

    let res = processImeInput(state, 'し', false, true);
    expect(res.acceptedChars).toBe(1);
    expect(res.mistypedChars).toBe(0);
    state = res.state;

    res = processImeInput(state, 'ゃしん', false, true);
    expect(res.mistypedChars).toBe(0);
    state = res.state;

    const crossScript = processImeInput(state, 'し', false, true);
    expect(crossScript.acceptedChars).toBe(0);
    expect(crossScript.mistypedChars).toBe(1);

    res = processImeInput(state, 'シ', false, true);
    expect(res.acceptedChars).toBe(1);
    expect(res.mistypedChars).toBe(0);
    state = res.state;

    res = processImeInput(state, 'ャツ', false, true);
    expect(res.mistypedChars).toBe(0);
    expect(res.completedSentence).toBe(true);

    const alnumSent = makeSentence('2025ねんロックバンド', '2025年ロック・バンド');
    const alnumRes = processImeInput(
      createEngineState(alnumSent, false),
      '２０２５年ロック・バンド',
      false,
      true,
    );
    expect(alnumRes.mistypedChars).toBe(0);
    expect(alnumRes.completedSentence).toBe(true);
  });
});

describe('alternate readings', () => {
  it('accepts both yoi and ii for 良い, but keeps 良く as yoku', () => {
    const sent = makeSentence('よいひだ', '良い日だ');
    const a = typeString(createEngineState(sent, false), 'yoihida');
    expect(a.allAccepted).toBe(true);
    expect(a.state.isComplete).toBe(true);

    const b = typeString(createEngineState(sent, false), 'iihida');
    expect(b.allAccepted).toBe(true);
    expect(b.state.isComplete).toBe(true);

    const yoku = makeSentence('よくない', '良くない');
    const bad = processKeystroke(createEngineState(yoku, false), 'i');
    expect(bad.accepted).toBe(false);
  });

  it('accepts nihon/nippon, watashi/watakushi, ashita/asu, and iku/yuku mid-word', () => {
    const jp = makeSentence('にほんへいく', '日本へ行く');
    const jpAlt = typeString(createEngineState(jp, false), 'nipponnheyuku');
    expect(jpAlt.allAccepted).toBe(true);
    expect(jpAlt.state.isComplete).toBe(true);

    const me = makeSentence('わたしはあした', '私は明日');
    const meAlt = typeString(createEngineState(me, false), 'watakushihaasu');
    expect(meAlt.allAccepted).toBe(true);
    expect(meAlt.state.isComplete).toBe(true);
  });

  it('accepts expanded interchangeable dual readings and rejects wrong contexts', () => {
    const cases: Array<[string, string, string]> = [
      ['わたしたちはにほんじんだ', '私達は日本人だ', 'watakushitachihanipponnjinnda'],
      ['なぜかからだをいたわる', '何故か身体を労わる', 'naniyuekashintaiwoitawaru'],
      ['ほおがさびしい', '頬が寂しい', 'hohogasamishii'],
      ['ほんとうになにかある', '本当に何かある', 'hontoninannkaaru'],
      ['なにもない', '何もない', 'nannmonai'],
      ['じゅっぷんでちょうふくする', '十分で重複する', 'jippunndejyuufukusuru'],
      ['いぞんのだいたいとしらが', '依存の代替と白髪', 'isonnnodaigaetohakuhatsu'],
      ['うもれている', '埋もれている', 'uzumoreteiru'],
      ['こうくうないのあいそがいい', '口腔内の愛想が良い', 'koukounainoaisougaii'],
      ['さくやはほほえむ', '昨夜は微笑む', 'yuubehahooemu'],
      ['ほっそくとしゅうちゃく', '発足と執着', 'hassokutoshuujaku'],
    ];

    for (const [kana, text, romaji] of cases) {
      const { state, allAccepted, completedAtEnd } = typeString(
        createEngineState(makeSentence(kana, text), false),
        romaji,
      );
      expect(allAccepted, romaji).toBe(true);
      expect(completedAtEnd, romaji).toBe(true);
      expect(state.isComplete, romaji).toBe(true);
    }

    const naniWo = makeSentence('なにをとう', '何を問う');
    expect(typeString(createEngineState(naniWo, false), 'nannwo').allAccepted).toBe(false);

    const juubun = makeSentence('じゅうぶんだ', '十分だ');
    expect(typeString(createEngineState(juubun, false), 'juppunn').allAccepted).toBe(false);
  });

  it('accepts alternate kana commits in processImeInput (whole-word and flick)', () => {
    const sent = makeSentence('よいひにわたしはあしたへいく', '良い日に私は明日へ行く');
    const whole = processImeInput(
      createEngineState(sent, false),
      'いいひにわたくしはあすへゆく',
      false,
    );
    expect(whole.mistypedChars).toBe(0);
    expect(whole.completedSentence).toBe(true);
    expect(whole.state.isComplete).toBe(true);

    let flickState = createEngineState(makeSentence('あした', '明日'), false);
    const first = processImeInput(flickState, 'あ', false);
    expect(first.acceptedChars).toBe(1);
    expect(first.mistypedChars).toBe(0);
    flickState = first.state;

    const second = processImeInput(flickState, 'す', false);
    expect(second.acceptedChars).toBe(1);
    expect(second.mistypedChars).toBe(0);
    expect(second.completedSentence).toBe(true);

    const hontou = makeSentence('ほんとうに', '本当に');
    const hontouExact = processImeInput(createEngineState(hontou, false), 'ほんとうに', false);
    expect(hontouExact.mistypedChars).toBe(0);
    expect(hontouExact.completedSentence).toBe(true);

    const hontoAlt = processImeInput(createEngineState(hontou, false), 'ほんとに', false);
    expect(hontoAlt.mistypedChars).toBe(0);
    expect(hontoAlt.completedSentence).toBe(true);
  });
});

describe('direct JIS Kana input (processKanaKeystroke)', () => {
  it('types base kana, shifted small kana, dakuten/handakuten, ー, ろ, and punctuation', () => {
    const sent = makeSentence('がっこう、コーヒーをぱっとろ。', '学校、コーヒーをぱっとろ。');
    let state = createEngineState(sent, true);

    const sequence: Array<[string, boolean, string]> = [
      // が = か + ゛
      ['KeyT', false, 't'],
      ['BracketLeft', false, '@'],
      // っ
      ['KeyZ', true, 'Z'],
      // こう
      ['KeyB', false, 'b'],
      ['Digit4', false, '4'],
      // 、
      ['Comma', true, '<'],
      // コーヒー
      ['KeyB', false, 'b'],
      ['IntlYen', false, '\\'],
      ['KeyV', false, 'v'],
      ['IntlYen', false, '\\'],
      // を
      ['Digit0', true, ')'],
      // ぱ = は + ゜
      ['KeyF', false, 'f'],
      ['BracketRight', false, '['],
      // っとろ。
      ['KeyZ', true, 'Z'],
      ['KeyS', false, 's'],
      ['IntlRo', false, '\\'],
      ['Period', true, '>'],
    ];

    for (const [code, shift, key] of sequence) {
      const res = processKanaKeystroke(state, code, shift, key);
      expect(res.accepted, `${code} shift=${shift}`).toBe(true);
      expect(res.ignored).toBe(false);
      state = res.state;
    }

    expect(state.isComplete).toBe(true);
    expect(state.mistypes).toBe(0);
  });

  it('tracks pending base kana before dakuten and clears it on Backspace', () => {
    let state = createEngineState(makeSentence('が'), false);
    const step1 = processKanaKeystroke(state, 'KeyT', false, 't');
    expect(step1.accepted).toBe(true);
    expect(step1.state.pendingRomaji).toBe('か');
    expect(step1.state.kanaIndex).toBe(0);

    const wrongMark = processKanaKeystroke(step1.state, 'BracketRight', false, '[');
    expect(wrongMark.accepted).toBe(false);
    expect(wrongMark.state.mistypes).toBe(1);
    expect(wrongMark.state.lastMistypedKey).toBe('゜');

    const cleared = clearPendingRomaji(wrongMark.state);
    expect(cleared.pendingRomaji).toBe('');

    state = processKanaKeystroke(cleared, 'KeyT', false, 't').state;
    const done = processKanaKeystroke(state, 'BracketLeft', false, '@');
    expect(done.accepted).toBe(true);
    expect(done.completedSentence).toBe(true);
  });

  it('supports alternate readings and direct kana / ASCII digits in JIS Kana mode', () => {
    let state = createEngineState(makeSentence('よい', '良い'), false);
    state = processKanaKeystroke(state, 'KeyE', false, 'e').state;
    const done = processKanaKeystroke(state, 'KeyE', false, 'e');
    expect(done.accepted).toBe(true);
    expect(done.completedSentence).toBe(true);

    let numState = createEngineState(makeSentence('2025が', '2025が'), false);
    for (const d of ['2', '0', '2', '5']) {
      const r = processKanaKeystroke(numState, `Digit${d}`, false, d);
      expect(r.accepted).toBe(true);
      numState = r.state;
    }
    const direct = processKanaKeystroke(numState, 'Unidentified', false, 'が');
    expect(direct.accepted).toBe(true);
    expect(direct.completedSentence).toBe(true);
  });

  it('handles alternate readings consistently in JIS Kana mode when punctuation is present', () => {
    // Regression: shared /g regex lastIndex flipped includePunctuation on consecutive calls
    let state = createEngineState(makeSentence('、よい。', '、良い。'), true);
    state = processKanaKeystroke(state, 'Comma', true, '<').state;
    // Trigger a mistype first so any stateful /g regex would advance lastIndex
    state = processKanaKeystroke(state, 'KeyQ', false, 'q').state;
    expect(state.mistypes).toBe(1);

    // Now type alternate reading い (KeyE) + い (KeyE) + 。(Period+Shift)
    const step1 = processKanaKeystroke(state, 'KeyE', false, 'e');
    expect(step1.accepted).toBe(true);
    const step2 = processKanaKeystroke(step1.state, 'KeyE', false, 'e');
    expect(step2.accepted).toBe(true);
    const done = processKanaKeystroke(step2.state, 'Period', true, '>');
    expect(done.accepted).toBe(true);
    expect(done.completedSentence).toBe(true);
  });

  it('supports JIS Kana alternate readings when primary has dakuten and alternate is unvoiced (依存/悪口)', () => {
    // 依存: いぞん -> いそん (KeyE = い, KeyC = そ, KeyY = ん)
    let izon = createEngineState(makeSentence('いぞん', '依存'), false);
    izon = processKanaKeystroke(izon, 'KeyE', false, 'e').state;
    const baseSo = processKanaKeystroke(izon, 'KeyC', false, 'c');
    expect(baseSo.accepted).toBe(true);
    expect(baseSo.state.pendingRomaji).toBe('そ');
    const doneIzon = processKanaKeystroke(baseSo.state, 'KeyY', false, 'y');
    expect(doneIzon.accepted).toBe(true);
    expect(doneIzon.completedSentence).toBe(true);
    expect(doneIzon.state.normalizedKana).toBe('いそん');

    // 悪口: わるぐち -> わるくち (Digit0=わ, Period=る, KeyH=く, KeyA=ち)
    let warukuchi = createEngineState(makeSentence('わるぐち', '悪口'), false);
    warukuchi = processKanaKeystroke(warukuchi, 'Digit0', false, '0').state;
    warukuchi = processKanaKeystroke(warukuchi, 'Period', false, '.').state;
    const baseKu = processKanaKeystroke(warukuchi, 'KeyH', false, 'h');
    expect(baseKu.accepted).toBe(true);
    expect(baseKu.state.pendingRomaji).toBe('く');
    const doneWaru = processKanaKeystroke(baseKu.state, 'KeyA', false, 'a');
    expect(doneWaru.accepted).toBe(true);
    expect(doneWaru.completedSentence).toBe(true);
    expect(doneWaru.state.normalizedKana).toBe('わるくち');
  });

  it('supports single-kana IME flick commits for multi-character alternate readings and steps non-BMP mismatches once', () => {
    // 私: わたし -> わたくし one kana at a time
    let watakushi = createEngineState(makeSentence('わたし', '私'), false);
    for (const ch of ['わ', 'た', 'く', 'し']) {
      const res = processImeInput(watakushi, ch, false);
      expect(res.mistypedChars).toBe(0);
      watakushi = res.state;
    }
    expect(watakushi.isComplete).toBe(true);

    // 日本: にほん -> にっぽん one kana at a time
    let nippon = createEngineState(makeSentence('にほん', '日本'), false);
    for (const ch of ['に', 'っ', 'ぽ', 'ん']) {
      const res = processImeInput(nippon, ch, false);
      expect(res.mistypedChars).toBe(0);
      nippon = res.state;
    }
    expect(nippon.isComplete).toBe(true);

    // Non-BMP mismatch counts as 1 mistype and keeps full surrogate pair
    const s = createEngineState(makeSentence('あ'), false);
    const mis = processImeInput(s, '𠮷', false);
    expect(mis.mistypedChars).toBe(1);
    expect(mis.state.lastMistypedKey).toBe('𠮷');
  });
});

describe('word-final ん in words mode', () => {
  const words = makeSentence('せんれん　あおぞら　けんさん　やま', '洗練　青空　研鑽　山');

  it('accepts a single n before a vowel or y when ん ends a word', () => {
    const res = typeString(createEngineState(words, true), 'senrenaozorakensanyama');
    expect(res.allAccepted).toBe(true);
    expect(res.completedAtEnd).toBe(true);
  });

  it('still accepts nn there', () => {
    const res = typeString(createEngineState(words, true), 'sennrennaozorakennsannyama');
    expect(res.allAccepted).toBe(true);
    expect(res.completedAtEnd).toBe(true);
  });

  it('keeps nn mandatory inside a word or sentence (れんあい)', () => {
    const res = typeString(createEngineState(makeSentence('れんあい', '恋愛'), true), 'renai');
    expect(res.allAccepted).toBe(false);
  });
});

describe('alternate readings', () => {
  it.each([
    ['まきをくべる', '薪をくべる', 'takigiwokuberu'],
    ['たきぎをおろす', '薪をおろす', 'makiwoorosu'],
    ['なんともいえない', '何とも言えない', 'nanitomoienai'],
    ['なんでもない', '何でもない', 'nanidemonai'],
    ['めをつむる', '目を瞑る', 'mewotuburu'],
    ['しわがれたこえ', '嗄れた声', 'syagaretakoe'],
    ['ふるさとにかえる', '故郷に帰る', 'kokyounikaeru'],
  ])('%s (%s) also takes %s', (kana, text, typed) => {
    const sent = makeSentence(kana, text);
    expect(typeString(createEngineState(sent, false), typed).allAccepted).toBe(true);
  });

  it('keeps なん where なに would be wrong', () => {
    const sent = makeSentence('なんなの', '何なの');
    expect(typeString(createEngineState(sent, false), 'naninano').allAccepted).toBe(false);
  });
});
