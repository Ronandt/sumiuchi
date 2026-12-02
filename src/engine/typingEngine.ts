import type { EngineState, SentenceItem } from '../types';
import {
  JAPANESE_PUNCTUATION_REGEX,
  JAPANESE_PUNCTUATION_TEST_REGEX,
  getDigramKanaRomaji,
  getSingleKanaRomaji,
} from './romajiTable';
import { alignToActiveKana, wordGapPositions } from './textAlignment';
import { KANA_DAKUTEN_DECOMPOSE, mapJisKanaCode } from './jisKanaTable';

const SOKUON_EXPLICIT_ROMAJI = ['xtu', 'ltu', 'xtsu', 'ltsu'] as const;
const N_EXPLICIT_ROMAJI = ['nn', "n'", 'xn'] as const;

//consonants that can be doubled by っ (but excludes vowels and 'n')
const SOKUON_CONSONANT_REGEX = /^[bcdfghjklmpqrstvwxyz]$/;

//consonants that allow single 'n' to commit ん (but excludes vowels, 'n', and 'y')
const SINGLE_N_FOLLOW_REGEX = /^[bcdfghjklmpqrstvwxz]$/;

//normalizes kana for typing: katakana -> hiragana (keeps ー), full-width alnum -> half-width,
//strips spaces and ・ (display-only, cuz typing / is wtf here) and optionally strips punctuation
export function normalizeKana(kana: string, includePunctuation: boolean): string {
  let result = '';

  for (let i = 0; i < kana.length; i++) {
    const code = kana.charCodeAt(i);

    //katakana -> hiragana (leaves ー alone)
    if (code >= 0x30a1 && code <= 0x30f6) {
      result += String.fromCharCode(code - 0x60);
    } else if (code >= 0xff10 && code <= 0xff19) {
      result += String.fromCharCode(code - 0xfee0);
    } else if (code >= 0xff21 && code <= 0xff3a) {
      result += String.fromCharCode(code - 0xfee0 + 32);
    } else if (code >= 0xff41 && code <= 0xff5a) {
      result += String.fromCharCode(code - 0xfee0);
    } else {
      result += kana[i];
    }
  }

  //always strip spaces and ・ regardless of includePunctuation
  result = result.replace(/[\s\u3000・]+/g, '');

  if (!includePunctuation) {
    result = result.replace(JAPANESE_PUNCTUATION_REGEX, '');
  }

  return result;
}

interface SokuonCandidate {
  sokuonChar: string;
  nextFirstChar: string;
  nextRomaji: string;
  nextKanaLen: number;
}

function getSokuonCandidates(
  normalizedKana: string,
  indexAfterSokuon: number,
): SokuonCandidate[] {
  if (indexAfterSokuon >= normalizedKana.length) {
    return [];
  }

  const candidates: SokuonCandidate[] = [];

  const addForRomajiList = (romajiList: readonly string[], kanaLen: number) => {
    for (const romaji of romajiList) {
      const first = romaji[0];
      if (!first || !SOKUON_CONSONANT_REGEX.test(first)) {
        continue;
      }
      candidates.push({
        sokuonChar: first,
        nextFirstChar: first,
        nextRomaji: romaji,
        nextKanaLen: kanaLen,
      });
      //っち/っちゃ/っちゅ/っちぇ/っちょ accept both tchi/tcha and cchi/ccha
      if (romaji.startsWith('ch')) {
        candidates.push({
          sokuonChar: 't',
          nextFirstChar: 'c',
          nextRomaji: romaji,
          nextKanaLen: kanaLen,
        });
      }
    }
  };

  if (indexAfterSokuon + 1 < normalizedKana.length) {
    const digram = normalizedKana.slice(indexAfterSokuon, indexAfterSokuon + 2);
    const digramRomaji = getDigramKanaRomaji(digram);
    if (digramRomaji) {
      //digram table already has shorthand and split forms, never split into single kana
      addForRomajiList(digramRomaji, 2);
      return candidates;
    }
  }

  const singleRomaji = getSingleKanaRomaji(normalizedKana[indexAfterSokuon]);
  addForRomajiList(singleRomaji, 1);

  return candidates;
}

function getCanonicalUnit(
  normalizedKana: string,
  index: number,
): { romaji: string; length: number } {
  if (index + 1 < normalizedKana.length) {
    const digram = normalizedKana.slice(index, index + 2);
    const digramRomaji = getDigramKanaRomaji(digram);
    if (digramRomaji && digramRomaji.length > 0) {
      return { romaji: digramRomaji[0], length: 2 };
    }
  }
  const singleRomaji = getSingleKanaRomaji(normalizedKana[index]);
  return { romaji: singleRomaji[0], length: 1 };
}

function canUseSingleNHint(normalizedKana: string, nIndex: number): boolean {
  if (nIndex + 1 >= normalizedKana.length) {
    return false;
  }
  const nextChar = normalizedKana[nIndex + 1];
  if (nextChar === 'っ') {
    const sokuonCandidates = getSokuonCandidates(normalizedKana, nIndex + 2);
    if (sokuonCandidates.length > 0) {
      return SINGLE_N_FOLLOW_REGEX.test(sokuonCandidates[0].sokuonChar);
    }
    return true; //'xtu' starts with 'x'
  }
  const nextUnit = getCanonicalUnit(normalizedKana, nIndex + 1);
  return nextUnit.romaji.length > 0 && SINGLE_N_FOLLOW_REGEX.test(nextUnit.romaji[0]);
}

function computeCanonicalTail(normalizedKana: string, startIndex: number): string {
  let out = '';
  let idx = startIndex;

  while (idx < normalizedKana.length) {
    const ch = normalizedKana[idx];

    if (ch === 'っ') {
      if (idx + 1 < normalizedKana.length) {
        const nextUnit = getCanonicalUnit(normalizedKana, idx + 1);
        const first = nextUnit.romaji[0];
        if (first && SOKUON_CONSONANT_REGEX.test(first)) {
          const doubled = nextUnit.romaji.startsWith('ch') ? 't' : first;
          out += doubled + nextUnit.romaji;
          idx += 1 + nextUnit.length;
          continue;
        }
      }
      out += SOKUON_EXPLICIT_ROMAJI[0];
      idx += 1;
      continue;
    }

    if (ch === 'ん') {
      out += canUseSingleNHint(normalizedKana, idx) ? 'n' : 'nn';
      idx += 1;
      continue;
    }

    const unit = getCanonicalUnit(normalizedKana, idx);
    out += unit.romaji;
    idx += unit.length;
  }

  return out;
}

export function computeRemainingRomajiHint(
  normalizedKana: string,
  kanaIndex: number,
  pendingRomaji: string,
): string {
  if (kanaIndex >= normalizedKana.length) {
    return '';
  }

  if (pendingRomaji.length === 0) {
    return computeCanonicalTail(normalizedKana, kanaIndex);
  }

  const ch = normalizedKana[kanaIndex];

  //っ with pending input
  if (ch === 'っ') {
    const explicitMatch = SOKUON_EXPLICIT_ROMAJI.find((r) => r.startsWith(pendingRomaji));
    if (explicitMatch) {
      return (
        explicitMatch.slice(pendingRomaji.length) +
        computeCanonicalTail(normalizedKana, kanaIndex + 1)
      );
    }

    const candidates = getSokuonCandidates(normalizedKana, kanaIndex + 1);
    const doubledMatch = candidates.find((c) => c.sokuonChar === pendingRomaji);
    if (doubledMatch) {
      return (
        doubledMatch.nextRomaji +
        computeCanonicalTail(normalizedKana, kanaIndex + 1 + doubledMatch.nextKanaLen)
      );
    }

    return computeCanonicalTail(normalizedKana, kanaIndex);
  }

  //ん with pending input
  if (ch === 'ん') {
    if (pendingRomaji === 'n') {
      if (canUseSingleNHint(normalizedKana, kanaIndex)) {
        return computeCanonicalTail(normalizedKana, kanaIndex + 1);
      }
      return 'n' + computeCanonicalTail(normalizedKana, kanaIndex + 1);
    }
    const explicitMatch = N_EXPLICIT_ROMAJI.find((r) => r.startsWith(pendingRomaji));
    if (explicitMatch) {
      return (
        explicitMatch.slice(pendingRomaji.length) +
        computeCanonicalTail(normalizedKana, kanaIndex + 1)
      );
    }
    return computeCanonicalTail(normalizedKana, kanaIndex);
  }

  //regular kana (digram first, then single)
  if (kanaIndex + 1 < normalizedKana.length) {
    const digram = normalizedKana.slice(kanaIndex, kanaIndex + 2);
    const digramRomaji = getDigramKanaRomaji(digram);
    if (digramRomaji) {
      const match = digramRomaji.find((r) => r.startsWith(pendingRomaji));
      if (match) {
        return (
          match.slice(pendingRomaji.length) +
          computeCanonicalTail(normalizedKana, kanaIndex + 2)
        );
      }
    }
  }

  const singleRomaji = getSingleKanaRomaji(ch);
  const singleMatch = singleRomaji.find((r) => r.startsWith(pendingRomaji));
  if (singleMatch) {
    return (
      singleMatch.slice(pendingRomaji.length) +
      computeCanonicalTail(normalizedKana, kanaIndex + 1)
    );
  }

  return computeCanonicalTail(normalizedKana, kanaIndex);
}

interface AdvanceResult {
  accepted: boolean;
  kanaIndex: number;
  pendingRomaji: string;
  committedRomaji: string;
}

function tryAdvance(
  normalizedKana: string,
  kanaIndex: number,
  pendingRomaji: string,
  key: string,
): AdvanceResult {
  if (kanaIndex >= normalizedKana.length) {
    return { accepted: false, kanaIndex, pendingRomaji, committedRomaji: '' };
  }

  const ch = normalizedKana[kanaIndex];
  const candidate = pendingRomaji + key;

  //っ (sokuon)
  if (ch === 'っ') {
    if (SOKUON_EXPLICIT_ROMAJI.includes(candidate as (typeof SOKUON_EXPLICIT_ROMAJI)[number])) {
      return {
        accepted: true,
        kanaIndex: kanaIndex + 1,
        pendingRomaji: '',
        committedRomaji: candidate,
      };
    }

    const sokuonCandidates = getSokuonCandidates(normalizedKana, kanaIndex + 1);

    //doubled consonant (tt, ss, cc, tc)
    if (pendingRomaji.length === 1) {
      const matched = sokuonCandidates.find(
        (c) => c.sokuonChar === pendingRomaji && c.nextFirstChar === key,
      );
      if (matched) {
        return {
          accepted: true,
          kanaIndex: kanaIndex + 1,
          pendingRomaji: key,
          committedRomaji: pendingRomaji,
        };
      }
    }

    //start doubling
    if (pendingRomaji.length === 0) {
      const canStartDoubling = sokuonCandidates.some((c) => c.sokuonChar === key);
      if (canStartDoubling) {
        return {
          accepted: true,
          kanaIndex,
          pendingRomaji: key,
          committedRomaji: '',
        };
      }
    }

    //prefix of xtu/ltu
    if (SOKUON_EXPLICIT_ROMAJI.some((r) => r.startsWith(candidate))) {
      return {
        accepted: true,
        kanaIndex,
        pendingRomaji: candidate,
        committedRomaji: '',
      };
    }

    return { accepted: false, kanaIndex, pendingRomaji, committedRomaji: '' };
  }

  //ん
  if (ch === 'ん') {
    if (N_EXPLICIT_ROMAJI.includes(candidate as (typeof N_EXPLICIT_ROMAJI)[number])) {
      return {
        accepted: true,
        kanaIndex: kanaIndex + 1,
        pendingRomaji: '',
        committedRomaji: candidate,
      };
    }

    //(MORE EXCEPTIONS) single 'n' followed by a valid consonant (not n, y, or vowel) commits ん and starts next kana
    if (
      pendingRomaji === 'n' &&
      SINGLE_N_FOLLOW_REGEX.test(key) &&
      kanaIndex + 1 < normalizedKana.length
    ) {
      const nextAttempt = tryAdvance(normalizedKana, kanaIndex + 1, '', key);
      if (nextAttempt.accepted) {
        return {
          accepted: true,
          kanaIndex: nextAttempt.kanaIndex,
          pendingRomaji: nextAttempt.pendingRomaji,
          committedRomaji: 'n' + nextAttempt.committedRomaji,
        };
      }
    }

    //prefix of nn/xn
    if (N_EXPLICIT_ROMAJI.some((r) => r.startsWith(candidate))) {
      return {
        accepted: true,
        kanaIndex,
        pendingRomaji: candidate,
        committedRomaji: '',
      };
    }

    return { accepted: false, kanaIndex, pendingRomaji, committedRomaji: '' };
  }

  //if a 2-char digram exists only match the digram so we never strand the user on a small kana
  const digram =
    kanaIndex + 1 < normalizedKana.length ? normalizedKana.slice(kanaIndex, kanaIndex + 2) : '';
  const digramRomaji = digram ? getDigramKanaRomaji(digram) : undefined;

  if (digramRomaji) {
    if (digramRomaji.includes(candidate)) {
      return {
        accepted: true,
        kanaIndex: kanaIndex + 2,
        pendingRomaji: '',
        committedRomaji: candidate,
      };
    }
    if (digramRomaji.some((r) => r.startsWith(candidate))) {
      return {
        accepted: true,
        kanaIndex,
        pendingRomaji: candidate,
        committedRomaji: '',
      };
    }
    return { accepted: false, kanaIndex, pendingRomaji, committedRomaji: '' };
  }

  const singleRomaji = getSingleKanaRomaji(ch);

  if (singleRomaji.includes(candidate)) {
    return {
      accepted: true,
      kanaIndex: kanaIndex + 1,
      pendingRomaji: '',
      committedRomaji: candidate,
    };
  }

  if (singleRomaji.some((r) => r.startsWith(candidate))) {
    return {
      accepted: true,
      kanaIndex,
      pendingRomaji: candidate,
      committedRomaji: '',
    };
  }

  return { accepted: false, kanaIndex, pendingRomaji, committedRomaji: '' };
}

function getCurrentKanaToken(normalizedKana: string, kanaIndex: number): string {
  if (kanaIndex >= normalizedKana.length) {
    return '';
  }
  if (kanaIndex + 1 < normalizedKana.length) {
    const digram = normalizedKana.slice(kanaIndex, kanaIndex + 2);
    if (getDigramKanaRomaji(digram)) {
      return digram;
    }
  }
  return normalizedKana[kanaIndex];
}

export function createEngineState(
  sentence: SentenceItem,
  includePunctuation: boolean,
): EngineState {
  const normalizedKana = normalizeKana(sentence.kana, includePunctuation);
  const isComplete = normalizedKana.length === 0;

  return {
    sentence,
    normalizedKana,
    kanaIndex: 0,
    pendingRomaji: '',
    completedRomaji: '',
    remainingRomajiHint: isComplete ? '' : computeRemainingRomajiHint(normalizedKana, 0, ''),
    correctKeystrokes: 0,
    mistypes: 0,
    streak: 0,
    maxStreak: 0,
    mistypedKana: {},
    lastErrorAt: null,
    lastMistypedKey: null,
    isComplete,
  };
}

interface AltReadingRule {
  surface: string;
  readings: readonly string[];
  nextChars?: string;
}

const ALT_READING_RULES: readonly AltReadingRule[] = [
  { surface: '良', readings: ['よ', 'い'], nextChars: 'い' },
  { surface: '私', readings: ['わたし', 'わたくし'] },
  { surface: '私達', readings: ['わたしたち', 'わたくしたち'] },
  { surface: '日本', readings: ['にほん', 'にっぽん'] },
  { surface: '日本人', readings: ['にほんじん', 'にっぽんじん'] },
  { surface: '明日', readings: ['あした', 'あす'] },
  { surface: '昨日', readings: ['きのう', 'さくじつ'] },
  { surface: '行', readings: ['い', 'ゆ'], nextChars: 'くけこかきっ' },
  { surface: '言', readings: ['い', 'ゆ'], nextChars: 'う' },
  { surface: '何故', readings: ['なぜ', 'なにゆえ'] },
  { surface: '何', readings: ['なに', 'なん'], nextChars: 'かも' },
  { surface: '本当', readings: ['ほんとう', 'ほんと'] },
  { surface: '身体', readings: ['からだ', 'しんたい'] },
  { surface: '頬', readings: ['ほお', 'ほほ'] },
  { surface: '寂', readings: ['さび', 'さみ'], nextChars: 'し' },
  { surface: '十分', readings: ['じゅっぷん', 'じっぷん'] },
  { surface: '重複', readings: ['ちょうふく', 'じゅうふく'] },
  { surface: '依存', readings: ['いぞん', 'いそん'] },
  { surface: '代替', readings: ['だいたい', 'だいがえ'] },
  { surface: '白髪', readings: ['しらが', 'はくはつ'] },
  { surface: '埋', readings: ['う', 'うず'], nextChars: 'も' },
  { surface: '愛想', readings: ['あいそ', 'あいそう'] },
  { surface: '昨夜', readings: ['さくや', 'ゆうべ'] },
  { surface: '歪', readings: ['ゆが', 'ひず'], nextChars: 'むみめまん' },
  { surface: '燻', readings: ['くすぶ', 'いぶ'], nextChars: 'るりらっ' },
  { surface: '微笑', readings: ['ほほえ', 'ほおえ'], nextChars: 'むみめまん' },
  { surface: '余', readings: ['あま', 'あんま'], nextChars: 'り' },
  { surface: '口腔', readings: ['こうくう', 'こうこう'] },
  { surface: '口腔内', readings: ['こうくうない', 'こうこうない'] },
  { surface: '発足', readings: ['ほっそく', 'はっそく'] },
  { surface: '出生', readings: ['しゅっしょう', 'しゅっせい'] },
  { surface: '執着', readings: ['しゅうちゃく', 'しゅうじゃく'] },
  { surface: '愛着', readings: ['あいちゃく', 'あいじゃく'] },
  { surface: '大分', readings: ['だいぶ', 'だいぶん'] },
  { surface: '二十歳', readings: ['はたち', 'にじゅっさい', 'にじっさい'] },
  { surface: '七時', readings: ['しちじ', 'ななじ'] },
  { surface: '悪口', readings: ['わるくち', 'わるぐち', 'あっこう'] },
  { surface: '温', readings: ['あたた', 'あった'], nextChars: 'か' },
  { surface: '暖', readings: ['あたた', 'あった'], nextChars: 'か' },
];

function hasPotentialAltReading(text: string): boolean {
  for (const rule of ALT_READING_RULES) {
    if (text.includes(rule.surface)) return true;
  }
  return false;
}

function getAlternateKanaCandidates(
  sentence: SentenceItem,
  normalizedKana: string,
  kanaIndex: number,
  includePunctuation: boolean,
  segments?: ReturnType<typeof alignToActiveKana>,
): Array<{ swappedKana: string; currentRemaining: string; altRemaining: string }> {
  if (!hasPotentialAltReading(sentence.text)) return [];
  const resolvedSegments =
    segments ?? alignToActiveKana(sentence.text, sentence.kana, normalizedKana, includePunctuation);
  const segIndices: number[] = [];
  const activeIdx = resolvedSegments.findIndex(
    (s) => s.kanaStart <= kanaIndex && kanaIndex < s.kanaEnd,
  );
  if (activeIdx !== -1) segIndices.push(activeIdx);
  const justEndedIdx = resolvedSegments.findIndex(
    (s) => s.kind === 'kanji' && s.kanaEnd === kanaIndex && s.kanaEnd > s.kanaStart,
  );
  if (justEndedIdx !== -1 && !segIndices.includes(justEndedIdx)) {
    segIndices.push(justEndedIdx);
  }
  if (segIndices.length === 0) return [];

  const out: Array<{ swappedKana: string; currentRemaining: string; altRemaining: string }> = [];

  for (const segIndex of segIndices) {
    const seg = resolvedSegments[segIndex];
    if (seg.kind !== 'kanji') continue;

    const currentReading = normalizedKana.slice(seg.kanaStart, seg.kanaEnd);
    const nextSurfaceChar = resolvedSegments[segIndex + 1]?.text[0] ?? '';
    const typedPrefix = normalizedKana.slice(seg.kanaStart, kanaIndex);
    const currentRemaining = currentReading.slice(typedPrefix.length);

    for (const rule of ALT_READING_RULES) {
      if (rule.surface !== seg.text) continue;
      if (!rule.readings.includes(currentReading)) continue;
      if (rule.nextChars && (!nextSurfaceChar || !rule.nextChars.includes(nextSurfaceChar))) continue;

      for (const alt of rule.readings) {
        if (alt === currentReading || !alt.startsWith(typedPrefix)) continue;
        out.push({
          swappedKana:
            normalizedKana.slice(0, seg.kanaStart) +
            alt +
            normalizedKana.slice(seg.kanaEnd),
          currentRemaining,
          altRemaining: alt.slice(typedPrefix.length),
        });
      }
    }
  }

  return out;
}

function tryAdvanceWithPending(
  kana: string,
  kanaIndex: number,
  pendingRomaji: string,
  normalizedKey: string,
): AdvanceResult {
  const direct = tryAdvance(kana, kanaIndex, pendingRomaji, normalizedKey);
  if (direct.accepted || pendingRomaji.length === 0) {
    return direct;
  }

  let idx = kanaIndex;
  let pending = '';
  let committed = '';
  for (let i = 0; i < pendingRomaji.length; i++) {
    const step = tryAdvance(kana, idx, pending, pendingRomaji[i]);
    if (!step.accepted) {
      return direct;
    }
    idx = step.kanaIndex;
    pending = step.pendingRomaji;
    committed += step.committedRomaji;
  }

  const finalStep = tryAdvance(kana, idx, pending, normalizedKey);
  if (!finalStep.accepted) {
    return direct;
  }
  return {
    accepted: true,
    kanaIndex: finalStep.kanaIndex,
    pendingRomaji: finalStep.pendingRomaji,
    committedRomaji: committed + finalStep.committedRomaji,
  };
}

function tryAlternateReading(
  state: EngineState,
  normalizedKey: string,
): { normalizedKana: string; result: AdvanceResult } | null {
  const includePunctuation = JAPANESE_PUNCTUATION_TEST_REGEX.test(state.normalizedKana);
  const candidates = getAlternateKanaCandidates(
    state.sentence,
    state.normalizedKana,
    state.kanaIndex,
    includePunctuation,
  );

  for (const cand of candidates) {
    const attempt = tryAdvanceWithPending(
      cand.swappedKana,
      state.kanaIndex,
      state.pendingRomaji,
      normalizedKey,
    );
    if (attempt.accepted) {
      return { normalizedKana: cand.swappedKana, result: attempt };
    }
  }

  return null;
}

//words mode: a lone n can finish a word-final ん even before a vowel/y (洗練　青空), since a word can't run on into な
function tryWordEndSingleN(state: EngineState, key: string): AdvanceResult | null {
  const { normalizedKana, kanaIndex } = state;
  if (state.pendingRomaji !== 'n' || normalizedKana[kanaIndex] !== 'ん') return null;
  const includePunctuation = JAPANESE_PUNCTUATION_TEST_REGEX.test(normalizedKana);
  if (!wordGapPositions(state.sentence.kana, normalizedKana, includePunctuation).includes(kanaIndex + 1)) return null;
  const next = tryAdvance(normalizedKana, kanaIndex + 1, '', key);
  if (!next.accepted) return null;
  return { ...next, committedRomaji: 'n' + next.committedRomaji };
}

export function processKeystroke(
  state: EngineState,
  key: string,
): { state: EngineState; accepted: boolean; completedSentence: boolean } {
  if (state.isComplete || key.length !== 1) {
    return { state, accepted: false, completedSentence: false };
  }

  const normalizedKey = key.toLowerCase();
  let activeKana = state.normalizedKana;
  let result = tryAdvance(
    activeKana,
    state.kanaIndex,
    state.pendingRomaji,
    normalizedKey,
  );

  if (!result.accepted) {
    const altMatch = tryAlternateReading(state, normalizedKey);
    if (altMatch) {
      activeKana = altMatch.normalizedKana;
      result = altMatch.result;
    }
  }

  if (!result.accepted) {
    const wordEndN = tryWordEndSingleN(state, normalizedKey);
    if (wordEndN) result = wordEndN;
  }

  if (result.accepted) {
    const newStreak = state.streak + 1;
    const newMaxStreak = Math.max(state.maxStreak, newStreak);
    const isComplete = result.kanaIndex >= activeKana.length;
    const newCompletedRomaji = state.completedRomaji + result.committedRomaji;
    const remainingRomajiHint = isComplete
      ? ''
      : computeRemainingRomajiHint(activeKana, result.kanaIndex, result.pendingRomaji);

    const nextState: EngineState = {
      ...state,
      normalizedKana: activeKana,
      kanaIndex: result.kanaIndex,
      pendingRomaji: result.pendingRomaji,
      completedRomaji: newCompletedRomaji,
      remainingRomajiHint,
      correctKeystrokes: state.correctKeystrokes + 1,
      streak: newStreak,
      maxStreak: newMaxStreak,
      lastMistypedKey: null,
      isComplete,
    };

    return {
      state: nextState,
      accepted: true,
      completedSentence: isComplete,
    };
  }

  const token = getCurrentKanaToken(state.normalizedKana, state.kanaIndex);
  const nextMistypedKana: Record<string, number> = { ...state.mistypedKana };
  if (token) {
    nextMistypedKana[token] = (nextMistypedKana[token] ?? 0) + 1;
  }

  const nextState: EngineState = {
    ...state,
    mistypes: state.mistypes + 1,
    streak: 0,
    mistypedKana: nextMistypedKana,
    lastErrorAt: Date.now(),
    lastMistypedKey: normalizedKey,
  };

  return {
    state: nextState,
    accepted: false,
    completedSentence: false,
  };
}

function isDirectKanaChar(ch: string): boolean {
  if (ch.length !== 1) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 0x3041 && code <= 0x3096) ||
    (code >= 0x30a1 && code <= 0x30f6) ||
    ch === 'ー' ||
    ch === '゛' ||
    ch === '゜' ||
    ch === '、' ||
    ch === '。' ||
    ch === '「' ||
    ch === '」' ||
    ch === '！' ||
    ch === '？'
  );
}

function resolveTypedKana(
  target: string,
  code: string,
  shiftKey: boolean,
  rawKey: string,
): string | null {
  if (isDirectKanaChar(rawKey)) {
    return normalizeKana(rawKey, true);
  }
  //allow ！ ？ via shift+ when targeted
  if (target === '！' && ((shiftKey && code === 'Digit1') || rawKey === '!')) {
    return '！';
  }
  if (target === '？' && ((shiftKey && code === 'Slash') || rawKey === '?')) {
    return '？';
  }
  if (/^[0-9a-z]$/.test(target) && rawKey.length === 1 && rawKey.toLowerCase() === target) {
    return target;
  }
  return mapJisKanaCode(code, shiftKey);
}

function tryAdvanceKana(
  normalizedKana: string,
  kanaIndex: number,
  pendingKana: string,
  code: string,
  shiftKey: boolean,
  rawKey: string,
): AdvanceResult {
  if (kanaIndex >= normalizedKana.length) {
    return { accepted: false, kanaIndex, pendingRomaji: pendingKana, committedRomaji: '' };
  }

  const target = normalizedKana[kanaIndex];
  const typed = resolveTypedKana(target, code, shiftKey, rawKey);
  if (!typed) {
    return { accepted: false, kanaIndex, pendingRomaji: pendingKana, committedRomaji: '' };
  }

  const decomp = KANA_DAKUTEN_DECOMPOSE[target];

  if (pendingKana.length > 0) {
    if (decomp && pendingKana === decomp[0] && typed === decomp[1]) {
      return {
        accepted: true,
        kanaIndex: kanaIndex + 1,
        pendingRomaji: '',
        committedRomaji: target,
      };
    }
    return { accepted: false, kanaIndex, pendingRomaji: pendingKana, committedRomaji: '' };
  }

  if (typed === target || (target === 'ゎ' && typed === 'わ')) {
    return {
      accepted: true,
      kanaIndex: kanaIndex + 1,
      pendingRomaji: '',
      committedRomaji: target,
    };
  }

  if (decomp && typed === decomp[0]) {
    return {
      accepted: true,
      kanaIndex,
      pendingRomaji: decomp[0],
      committedRomaji: '',
    };
  }

  return { accepted: false, kanaIndex, pendingRomaji: pendingKana, committedRomaji: '' };
}

function tryAdvanceKanaWithPending(
  kana: string,
  kanaIndex: number,
  pendingKana: string,
  code: string,
  shiftKey: boolean,
  rawKey: string,
): AdvanceResult {
  const direct = tryAdvanceKana(kana, kanaIndex, pendingKana, code, shiftKey, rawKey);
  if (direct.accepted || pendingKana.length === 0) {
    return direct;
  }

  //replay pending base kana (e.g. そ on 依存 いぞん->いそん) onto the alternate reading
  const replay = tryAdvanceKana(kana, kanaIndex, '', '', false, pendingKana);
  if (!replay.accepted) {
    return direct;
  }

  const next = tryAdvanceKana(kana, replay.kanaIndex, replay.pendingRomaji, code, shiftKey, rawKey);
  if (!next.accepted) {
    return direct;
  }

  return {
    accepted: true,
    kanaIndex: next.kanaIndex,
    pendingRomaji: next.pendingRomaji,
    committedRomaji: replay.committedRomaji + next.committedRomaji,
  };
}

export function processKanaKeystroke(
  state: EngineState,
  code: string,
  shiftKey: boolean,
  rawKey: string,
): { state: EngineState; accepted: boolean; completedSentence: boolean; ignored: boolean } {
  if (state.isComplete) {
    return { state, accepted: false, completedSentence: false, ignored: true };
  }

  const target = state.normalizedKana[state.kanaIndex] ?? '';
  const mapped = resolveTypedKana(target, code, shiftKey, rawKey);
  if (!mapped && rawKey.length !== 1) {
    return { state, accepted: false, completedSentence: false, ignored: true };
  }

  let activeKana = state.normalizedKana;
  let result = tryAdvanceKana(
    activeKana,
    state.kanaIndex,
    state.pendingRomaji,
    code,
    shiftKey,
    rawKey,
  );

  if (!result.accepted) {
    const includePunctuation = JAPANESE_PUNCTUATION_TEST_REGEX.test(state.normalizedKana);
    const candidates = getAlternateKanaCandidates(
      state.sentence,
      state.normalizedKana,
      state.kanaIndex,
      includePunctuation,
    );
    for (const cand of candidates) {
      const attempt = tryAdvanceKanaWithPending(
        cand.swappedKana,
        state.kanaIndex,
        state.pendingRomaji,
        code,
        shiftKey,
        rawKey,
      );
      if (attempt.accepted) {
        activeKana = cand.swappedKana;
        result = attempt;
        break;
      }
    }
  }

  if (result.accepted) {
    const newStreak = state.streak + 1;
    const newMaxStreak = Math.max(state.maxStreak, newStreak);
    const isComplete = result.kanaIndex >= activeKana.length;
    const newCompletedRomaji = state.completedRomaji + result.committedRomaji;
    const remainingRomajiHint = isComplete
      ? ''
      : computeRemainingRomajiHint(activeKana, result.kanaIndex, '');

    const nextState: EngineState = {
      ...state,
      normalizedKana: activeKana,
      kanaIndex: result.kanaIndex,
      pendingRomaji: result.pendingRomaji,
      completedRomaji: newCompletedRomaji,
      remainingRomajiHint,
      correctKeystrokes: state.correctKeystrokes + 1,
      streak: newStreak,
      maxStreak: newMaxStreak,
      lastMistypedKey: null,
      isComplete,
    };

    return {
      state: nextState,
      accepted: true,
      completedSentence: isComplete,
      ignored: false,
    };
  }

  const token = getCurrentKanaToken(state.normalizedKana, state.kanaIndex);
  const nextMistypedKana: Record<string, number> = { ...state.mistypedKana };
  if (token) {
    nextMistypedKana[token] = (nextMistypedKana[token] ?? 0) + 1;
  }

  const nextState: EngineState = {
    ...state,
    mistypes: state.mistypes + 1,
    streak: 0,
    mistypedKana: nextMistypedKana,
    lastErrorAt: Date.now(),
    lastMistypedKey: mapped ?? rawKey,
  };

  return {
    state: nextState,
    accepted: false,
    completedSentence: false,
    ignored: false,
  };
}

//clears pendingRomaji on backspace without counting a mistype
export function clearPendingRomaji(state: EngineState): EngineState {
  if (state.pendingRomaji.length === 0 && state.lastMistypedKey === null) {
    return state;
  }

  return {
    ...state,
    pendingRomaji: '',
    lastMistypedKey: null,
    remainingRomajiHint: state.isComplete
      ? ''
      : computeRemainingRomajiHint(state.normalizedKana, state.kanaIndex, ''),
  };
}

function getCanonicalRomajiSpan(normalizedKana: string, start: number, end: number): string {
  if (end <= start) return '';
  const fromStart = computeCanonicalTail(normalizedKana, start);
  const fromEnd = computeCanonicalTail(normalizedKana, end);
  if (fromStart.endsWith(fromEnd)) {
    return fromStart.slice(0, fromStart.length - fromEnd.length);
  }
  return computeCanonicalTail(normalizedKana.slice(start, end), 0);
}

function normalizeStrictSurface(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xff10 && code <= 0xff19) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (code >= 0xff21 && code <= 0xff3a) {
      out += String.fromCharCode(code - 0xfee0 + 32);
    } else if (code >= 0xff41 && code <= 0xff5a) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (code >= 0x41 && code <= 0x5a) {
      out += String.fromCharCode(code + 32);
    } else {
      out += text[i];
    }
  }
  return out;
}

//scores an ime commit and credits canonical romaji keystrokes so kpm stays comparable
export function processImeInput(
  state: EngineState,
  committedText: string,
  includePunctuation: boolean,
  strict = false,
): { state: EngineState; acceptedChars: number; mistypedChars: number; completedSentence: boolean } {
  if (state.isComplete || committedText.length === 0) {
    return { state, acceptedChars: 0, mistypedChars: 0, completedSentence: false };
  }

  let normalizedKana = state.normalizedKana;
  let segments = alignToActiveKana(state.sentence.text, state.sentence.kana, normalizedKana, includePunctuation);

  let kanaIndex = state.kanaIndex;
  let correctKeystrokes = state.correctKeystrokes;
  let mistypes = state.mistypes;
  let streak = state.streak;
  let maxStreak = state.maxStreak;
  let completedRomaji = state.completedRomaji;
  let lastErrorAt = state.lastErrorAt;
  let lastMistypedKey = state.lastMistypedKey;
  const mistypedKana: Record<string, number> = { ...state.mistypedKana };

  let acceptedChars = 0;
  let mistypedChars = 0;
  let offset = 0;

  while (offset < committedText.length && kanaIndex < normalizedKana.length) {
    const cp = committedText.codePointAt(offset);
    const ch = cp !== undefined ? String.fromCodePoint(cp) : committedText[offset];

    //skip spaces and display-only ・ (including full-width spaces etc in words mode)
    if (ch === ' ' || ch === '\u3000' || ch === '・' || /\s/.test(ch)) {
      offset += ch.length;
      continue;
    }

    if (!includePunctuation && JAPANESE_PUNCTUATION_TEST_REGEX.test(ch)) {
      offset += ch.length;
      continue;
    }

    //kanji / surface match
    const activeSeg = segments.find(
      (s) => s.kanaEnd > s.kanaStart && kanaIndex >= s.kanaStart && kanaIndex < s.kanaEnd,
    );
    if (activeSeg && activeSeg.kanaStart === kanaIndex) {
      const segLen = activeSeg.text.length;
      const slice = committedText.slice(offset, offset + segLen);
      if (
        slice.length === segLen &&
        normalizeStrictSurface(slice) === normalizeStrictSurface(activeSeg.text)
      ) {
        const nextKanaIndex = activeSeg.kanaEnd;
        const romajiChunk = getCanonicalRomajiSpan(normalizedKana, kanaIndex, nextKanaIndex);
        correctKeystrokes += romajiChunk.length;
        streak += romajiChunk.length;
        maxStreak = Math.max(maxStreak, streak);
        completedRomaji += romajiChunk;
        lastMistypedKey = null;

        kanaIndex = nextKanaIndex;
        offset += segLen;
        acceptedChars += Array.from(activeSeg.text).length;
        continue;
      }
    }

    if (strict) {
      if (
        activeSeg &&
        activeSeg.kind === 'kana' &&
        activeSeg.text.length === activeSeg.kanaEnd - activeSeg.kanaStart &&
        ch === activeSeg.text[kanaIndex - activeSeg.kanaStart]
      ) {
        const nextKanaIndex = kanaIndex + 1;
        const romajiChunk = getCanonicalRomajiSpan(normalizedKana, kanaIndex, nextKanaIndex);
        correctKeystrokes += romajiChunk.length;
        streak += romajiChunk.length;
        maxStreak = Math.max(maxStreak, streak);
        completedRomaji += romajiChunk;
        lastMistypedKey = null;

        kanaIndex = nextKanaIndex;
        offset += ch.length;
        acceptedChars += 1;
        continue;
      }
    } else {
      const altCandidates = getAlternateKanaCandidates(
        state.sentence,
        normalizedKana,
        kanaIndex,
        includePunctuation,
        segments,
      );
      if (altCandidates.length > 0) {
        const restNorm = normalizeKana(committedText.slice(offset), includePunctuation);
        if (restNorm.length > 0 && !normalizedKana.startsWith(restNorm, kanaIndex)) {
          const altMatch = altCandidates.find(
            (c) =>
              c.swappedKana.startsWith(restNorm, kanaIndex) ||
              (c.altRemaining.length > 0 && restNorm.startsWith(c.altRemaining)),
          );
          if (altMatch) {
            normalizedKana = altMatch.swappedKana;
            segments = alignToActiveKana(state.sentence.text, state.sentence.kana, normalizedKana, includePunctuation);
          }
        }
      }

      //greedy kana match
      let rawLen = 0;
      let matchedKanaLen = 0;
      while (offset + rawLen < committedText.length) {
        const c = committedText[offset + rawLen];
        if (c === ' ' || c === '\u3000' || c === '・' || /\s/.test(c)) break;
        if (!includePunctuation && JAPANESE_PUNCTUATION_TEST_REGEX.test(c)) break;
        const normC = normalizeKana(c, includePunctuation);
        if (normC.length === 0) break;
        if (!normalizedKana.startsWith(normC, kanaIndex + matchedKanaLen)) break;
        rawLen += 1;
        matchedKanaLen += normC.length;
      }

      if (rawLen > 0 && matchedKanaLen > 0) {
        const nextKanaIndex = kanaIndex + matchedKanaLen;
        const romajiChunk = getCanonicalRomajiSpan(normalizedKana, kanaIndex, nextKanaIndex);
        correctKeystrokes += romajiChunk.length;
        streak += romajiChunk.length;
        maxStreak = Math.max(maxStreak, streak);
        completedRomaji += romajiChunk;
        lastMistypedKey = null;

        kanaIndex = nextKanaIndex;
        offset += rawLen;
        acceptedChars += rawLen;
        continue;
      }
    }

    //mismatch -> count error and move past full Unicode code point so we don't get stuck
    const token = getCurrentKanaToken(normalizedKana, kanaIndex);
    if (token) {
      mistypedKana[token] = (mistypedKana[token] ?? 0) + 1;
    }
    mistypes += 1;
    mistypedChars += 1;
    streak = 0;
    lastErrorAt = Date.now();
    lastMistypedKey = ch;
    offset += ch.length;
  }

  const isComplete = kanaIndex >= normalizedKana.length;
  const remainingRomajiHint = isComplete
    ? ''
    : computeRemainingRomajiHint(normalizedKana, kanaIndex, '');

  const nextState: EngineState = {
    ...state,
    normalizedKana,
    kanaIndex,
    pendingRomaji: '',
    completedRomaji,
    remainingRomajiHint,
    correctKeystrokes,
    mistypes,
    streak,
    maxStreak,
    mistypedKana,
    lastErrorAt,
    lastMistypedKey,
    isComplete,
  };

  return {
    state: nextState,
    acceptedChars,
    mistypedChars,
    completedSentence: isComplete,
  };
}
