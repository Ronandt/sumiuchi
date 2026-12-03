import type { EngineState, RunResult, SentenceItem, SessionMode, CategoryId, WordReveal } from '../types';
import { getModeLabel } from './queue';

export interface SessionCounters {
  correctKeystrokes: number;
  mistypes: number;
  streak: number;
  maxStreak: number;
  sentencesCompleted: number;
  mistypedKana: Record<string, number>;
}

export const emptyCounters = (): SessionCounters => ({
  correctKeystrokes: 0,
  mistypes: 0,
  streak: 0,
  maxStreak: 0,
  sentencesCompleted: 0,
  mistypedKana: {},
});

//one romaji / jis-kana keystroke
export function countKeystroke(
  prev: SessionCounters,
  accepted: boolean,
  targetKana: string,
  completedSentence: boolean
): SessionCounters {
  const mistypedKana = { ...prev.mistypedKana };
  if (!accepted && targetKana) mistypedKana[targetKana] = (mistypedKana[targetKana] ?? 0) + 1;
  const streak = accepted ? prev.streak + 1 : 0;
  return {
    correctKeystrokes: prev.correctKeystrokes + (accepted ? 1 : 0),
    mistypes: prev.mistypes + (accepted ? 0 : 1),
    streak,
    maxStreak: Math.max(prev.maxStreak, streak),
    sentencesCompleted: prev.sentencesCompleted + (completedSentence ? 1 : 0),
    mistypedKana,
  };
}

//one ime commit, which can accept or miss several characters at once
export function countImeCommit(
  prev: SessionCounters,
  prevEngine: EngineState,
  nextEngine: EngineState,
  acceptedChars: number,
  mistypedChars: number,
  completedSentence: boolean
): SessionCounters {
  const mistypedKana = { ...prev.mistypedKana };
  for (const [k, count] of Object.entries(nextEngine.mistypedKana)) {
    const delta = count - (prevEngine.mistypedKana[k] ?? 0);
    if (delta > 0) mistypedKana[k] = (mistypedKana[k] ?? 0) + delta;
  }
  const streak = mistypedChars > 0 ? 0 : prev.streak + Math.max(0, acceptedChars);
  return {
    correctKeystrokes: prev.correctKeystrokes + Math.max(0, nextEngine.correctKeystrokes - prevEngine.correctKeystrokes),
    mistypes: prev.mistypes + mistypedChars,
    streak,
    maxStreak: Math.max(prev.maxStreak, streak),
    sentencesCompleted: prev.sentencesCompleted + (completedSentence ? 1 : 0),
    mistypedKana,
  };
}

export interface RunSummaryInput {
  counters: SessionCounters;
  category: CategoryId;
  mode: SessionMode;
  customLineCount: number;
  startedAt: number | null;
  now: number;
  forcedDurationSec?: number;
  kpmSamples: number[];
  typedSentences: SentenceItem[];
  reveals: WordReveal[];
  //custom line-count run stopped with shift+enter before its last line
  endedEarly?: boolean;
}

export function buildRunResult({
  counters,
  category,
  mode,
  customLineCount,
  startedAt,
  now,
  forcedDurationSec,
  kpmSamples,
  typedSentences,
  reveals,
  endedEarly = false,
}: RunSummaryInput): RunResult {
  const rawSec =
    forcedDurationSec ?? Math.max(1, Math.round(((startedAt ? now - startedAt : 1000) / 1000) * 10) / 10);
  const minutes = Math.max(rawSec / 60, 1 / 60);
  const kpm = Math.round(counters.correctKeystrokes / minutes);
  const attempts = counters.correctKeystrokes + counters.mistypes;
  // floor not round, 283/284 shouldn't brag about 100%
  const accuracy = attempts > 0 ? Math.floor((counters.correctKeystrokes / attempts) * 100) : 100;

  //keep the first 30 lines, plus any later line with a reveal so review can show it
  const revealed = new Set(reveals.map((r) => r.sentenceText));
  const seen = new Set<string>();
  const sentences: SentenceItem[] = [];
  for (const s of typedSentences) {
    if (seen.has(s.text)) continue;
    if (sentences.length >= 30 && !revealed.has(s.text)) continue;
    seen.add(s.text);
    sentences.push(s);
  }

  return {
    id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    category,
    //label by lines actually done so a short stop can't take the full session's best
    modeLabel:
      endedEarly && mode.type === 'all' ? `${counters.sentencesCompleted}文` : getModeLabel(mode, customLineCount),
    kpm,
    wpm: Math.round(kpm / 5),
    accuracy,
    correctKeystrokes: counters.correctKeystrokes,
    mistypes: counters.mistypes,
    sentencesCompleted: counters.sentencesCompleted,
    maxStreak: counters.maxStreak,
    durationSeconds: Math.round(rawSec),
    kpmHistory: kpmSamples.length > 0 ? [...kpmSamples, kpm] : [kpm],
    mistypedKana: { ...counters.mistypedKana },
    reveals: [...reveals],
    sentences,
  };
}
