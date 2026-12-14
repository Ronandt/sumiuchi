import { useCallback, useRef, useState } from 'react';
import type {
  CategoryId,
  EngineState,
  RunResult,
  SentenceItem,
  SessionMode,
  TextSegment,
  UserSettings,
  WordReveal,
} from '../types';
import {
  clearPendingRomaji,
  createEngineState,
  normalizeKana,
  processImeInput,
  processKanaKeystroke,
  processKeystroke,
} from '../engine/typingEngine';
import { shouldShowFurigana } from '../engine/furigana';
import { alignToActiveKana } from '../engine/textAlignment';
import { playKeyClick, playMistype, playSentenceComplete } from '../utils/sound';
import { saveOnboarded } from '../utils/storage';
import { bookIndexFromId } from '../utils/bookLibrary';
import { useSessionTimer } from '../utils/useSessionTimer';
import { buildQueue, isLastLine, shuffleForCategory } from './queue';
import {
  buildRunResult,
  countImeCommit,
  countKeystroke,
  emptyCounters,
  type SessionCounters,
} from './counters';

export interface RunSessionOptions {
  settings: UserSettings;
  category: CategoryId;
  mode: SessionMode;
  customSentences: SentenceItem[];
  customOrder?: UserSettings['customOrder'];
  //returns the next sequential/shuffled book slice when topping up a book run, or null for text
  drawBookContinuation?: (afterBookIndex: number | null) => SentenceItem[] | null;
  //true while input must be ignored (saved book still loading)
  isBlocked: () => boolean;
  onLineComplete: (sentence: SentenceItem) => void;
  onFinish: (result: RunResult) => void;
  //first keystroke of a run and every one after; drives focus mode
  onTyping: () => void;
  //a new run (or retry) just started
  onRunReset: () => void;
}

type Feedback = 'click' | 'mistype' | null;

/* one typing run: the queue, the engine for the current line, counters and the clock.
   callbacks read the latest options through a ref, so they're stable and never stale. */
//shift+enter: endless always, custom line-count runs once a line is done
const canFinishEarly = (m: SessionMode, started: boolean, completed: number) =>
  (m.type === 'endless' && started) || (m.type === 'all' && completed > 0);

export function useRunSession(options: RunSessionOptions, initialQueue: () => SentenceItem[]) {
  const opts = useRef(options);
  opts.current = options;

  const [boot] = useState(() => {
    const queue = initialQueue();
    return { queue, engine: createEngineState(queue[0], options.settings.includePunctuation) };
  });
  const [queue, setQueue] = useState<SentenceItem[]>(boot.queue);
  const [queueIndex, setQueueIndex] = useState(0);
  const [engineState, setEngineState] = useState<EngineState>(boot.engine);
  const [counters, setCounters] = useState<SessionCounters>(emptyCounters);
  const [hasStarted, setHasStarted] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [lastSentenceSource, setLastSentenceSource] = useState<string | null>(null);
  const [isRetryQueue, setIsRetryQueue] = useState(false);
  const [peekTrigger, setPeekTrigger] = useState(0);

  //mirrors of the state above, read synchronously between keystrokes before react re-renders
  const queueRef = useRef(boot.queue);
  const queueIndexRef = useRef(0);
  const engineRef = useRef(boot.engine);
  const countersRef = useRef<SessionCounters>(emptyCounters());
  const isRetryRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const finishedAtRef = useRef(0);
  const recentLevelsRef = useRef<number[]>([boot.queue[0].difficulty]);
  const kpmHistoryRef = useRef<number[]>([]);
  const lastSampledSecRef = useRef(0);
  const typedSentencesRef = useRef<SentenceItem[]>([]);
  const revealsRef = useRef<WordReveal[]>([]);
  const revealedSegKeysRef = useRef<Set<string>>(new Set());

  const setEngine = (next: EngineState) => {
    engineRef.current = next;
    setEngineState(next);
  };
  const setQueueTo = (next: SentenceItem[]) => {
    queueRef.current = next;
    setQueue(next);
  };

  const finish = useCallback((forcedDurationSec?: number, endedEarly = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const now = Date.now();
    finishedAtRef.current = now;
    const { category, mode, customSentences, onFinish } = opts.current;
    const result = buildRunResult({
      counters: countersRef.current,
      category,
      mode,
      customLineCount: customSentences.length,
      startedAt: startedAtRef.current,
      now,
      forcedDurationSec,
      kpmSamples: kpmHistoryRef.current,
      typedSentences: typedSentencesRef.current,
      reveals: revealsRef.current,
      endedEarly,
    });
    onFinish(result);
    setLastSentenceSource(engineRef.current.sentence.source ?? null);
    setRunResult(result);
  }, []);

  const getCorrectKeystrokes = useCallback(() => countersRef.current.correctKeystrokes, []);
  const getElapsedMs = useCallback(() => (startedAtRef.current ? Date.now() - startedAtRef.current : 0), []);
  useSessionTimer({
    active: hasStarted && !runResult,
    mode: options.mode,
    startedAtRef,
    finishedRef,
    getCorrectKeystrokes,
    kpmHistoryRef,
    lastSampledSecRef,
    onTimeUp: finish,
  });

  const beginRun = useCallback(
    (
      runQueue: SentenceItem[],
      {
        isRetry = false,
        includePunctuation = opts.current.settings.includePunctuation,
        recentLevels,
      }: { isRetry?: boolean; includePunctuation?: boolean; recentLevels?: number[] } = {}
    ) => {
      const engine = createEngineState(runQueue[0], includePunctuation);
      finishedRef.current = false;
      finishedAtRef.current = 0;
      isRetryRef.current = isRetry;
      startedAtRef.current = null;
      kpmHistoryRef.current = [];
      lastSampledSecRef.current = 0;
      typedSentencesRef.current = [];
      revealsRef.current = [];
      revealedSegKeysRef.current.clear();
      countersRef.current = emptyCounters();
      queueIndexRef.current = 0;
      if (recentLevels) recentLevelsRef.current = recentLevels;

      setIsRetryQueue(isRetry);
      setQueueTo(runQueue);
      setQueueIndex(0);
      setEngine(engine);
      setCounters(emptyCounters());
      setHasStarted(false);
      setRunResult(null);
      setLastSentenceSource(null);
      setPeekTrigger(0);
      opts.current.onRunReset();
    },
    []
  );

  const retry = useCallback(() => {
    if (queueRef.current.length > 0) beginRun(queueRef.current, { isRetry: isRetryRef.current });
  }, [beginRun]);

  const advance = useCallback(() => {
    const { category, mode, customSentences, customOrder, drawBookContinuation, settings } = opts.current;
    let current = queueRef.current;
    const nextIdx = queueIndexRef.current + 1;
    // word-count runs have an exact queue length, don't top them up
    if (mode.type !== 'words' && nextIdx >= current.length - 2) {
      const bookContinuation =
        category === 'custom'
          ? drawBookContinuation?.(bookIndexFromId(current[current.length - 1]?.id ?? ''))
          : null;
      const validBookMore = bookContinuation?.filter(
        (s) => normalizeKana(s.kana, settings.includePunctuation).length > 0
      );
      const more =
        validBookMore && validBookMore.length > 0
          ? validBookMore
          : buildQueue(category, customSentences, {
              includePunctuation: settings.includePunctuation,
              wordLevel: settings.wordLevel,
              recentLevels: recentLevelsRef.current,
              mixCustomIntoAll: settings.mixCustomIntoAll,
              customOrder: customOrder ?? settings.customOrder,
            });
      current = [...current, ...more];
      setQueueTo(current);
    }
    const next = current[nextIdx];
    recentLevelsRef.current = [...recentLevelsRef.current, next.difficulty].slice(-2);
    queueIndexRef.current = nextIdx;
    setQueueIndex(nextIdx);
    setEngine(createEngineState(next, settings.includePunctuation));
  }, []);

  const markStarted = () => {
    if (startedAtRef.current) return;
    startedAtRef.current = Date.now();
    setHasStarted(true);
  };

  const canType = () => !finishedRef.current && !opts.current.isBlocked();

  const commit = (
    prevEngine: EngineState,
    nextEngine: EngineState,
    nextCounters: SessionCounters,
    completedSentence: boolean,
    feedback: Feedback
  ) => {
    const { settings, mode, customSentences, onLineComplete } = opts.current;
    const sound = settings.soundVolume !== 'off';
    countersRef.current = nextCounters;
    setCounters(nextCounters);

    const touched =
      nextEngine.kanaIndex > 0 ||
      nextEngine.pendingRomaji.length > 0 ||
      nextEngine.correctKeystrokes > 0 ||
      nextEngine.mistypes > 0;
    const typed = typedSentencesRef.current;
    if (touched && typed[typed.length - 1]?.id !== nextEngine.sentence.id) typed.push(nextEngine.sentence);

    if (completedSentence) {
      onLineComplete(prevEngine.sentence);
      const doneCount = mode.type === 'sentences' && nextCounters.sentencesCompleted >= mode.count;
      if (doneCount || isLastLine(mode, queueIndexRef.current, customSentences.length)) {
        setEngine(nextEngine);
        finish(undefined, mode.type === 'all' && nextCounters.sentencesCompleted < customSentences.length);
        return;
      }
      if (sound) playSentenceComplete();
      advance();
      return;
    }

    setEngine(nextEngine);
    if (sound && feedback) {
      if (feedback === 'click') playKeyClick();
      else playMistype();
    }
  };

  const typeRomaji = useCallback((key: string) => {
    if (!canType()) return;
    markStarted();
    opts.current.onTyping();
    const prev = engineRef.current;
    const target = prev.normalizedKana[prev.kanaIndex] ?? '';
    const { state, accepted, completedSentence } = processKeystroke(prev, key);
    if (accepted) saveOnboarded();
    commit(prev, state, countKeystroke(countersRef.current, accepted, target, completedSentence), completedSentence, accepted ? 'click' : 'mistype');
  }, []);

  const typeKana = useCallback((code: string, shiftKey: boolean, rawKey: string) => {
    if (!canType()) return;
    const prev = engineRef.current;
    const target = prev.normalizedKana[prev.kanaIndex] ?? '';
    const { state, accepted, completedSentence, ignored } = processKanaKeystroke(prev, code, shiftKey, rawKey);
    if (ignored) return;
    markStarted();
    opts.current.onTyping();
    if (accepted) saveOnboarded();
    commit(prev, state, countKeystroke(countersRef.current, accepted, target, completedSentence), completedSentence, accepted ? 'click' : 'mistype');
  }, []);

  const imeStart = useCallback(() => {
    if (!canType()) return;
    markStarted();
    saveOnboarded();
    opts.current.onTyping();
  }, []);

  const imeCommit = useCallback((text: string) => {
    if (!canType() || !text) return;
    imeStart();
    const { settings } = opts.current;
    const prev = engineRef.current;
    const { state, acceptedChars, mistypedChars, completedSentence } = processImeInput(
      prev,
      text,
      settings.includePunctuation,
      settings.strictIme
    );
    const next = countImeCommit(countersRef.current, prev, state, acceptedChars, mistypedChars, completedSentence);
    const feedback: Feedback = mistypedChars > 0 ? 'mistype' : acceptedChars > 0 ? 'click' : null;
    commit(prev, state, next, completedSentence, feedback);
  }, [imeStart]);

  //drop pending romaji (backspace, or switching input mode)
  const clearPending = useCallback(() => {
    const cleared = clearPendingRomaji(engineRef.current);
    if (cleared !== engineRef.current) setEngine(cleared);
  }, []);

  const recordReveal = useCallback((sentence: SentenceItem, segment: TextSegment) => {
    const { settings } = opts.current;
    if (settings.showKana || segment.kind !== 'kanji' || !segment.reading) return;
    if (shouldShowFurigana(segment, sentence, settings.furigana)) return;
    //count each kanji occurrence once per run
    const key = `${queueIndexRef.current}:${sentence.id}:${segment.kanaStart}-${segment.kanaEnd}`;
    if (revealedSegKeysRef.current.has(key)) return;
    revealedSegKeysRef.current.add(key);
    revealsRef.current.push({
      sentenceText: sentence.text,
      vocab: segment.text,
      furigana: segment.reading,
      difficulty: sentence.difficulty,
    });
    if (!typedSentencesRef.current.some((s) => s.text === sentence.text)) typedSentencesRef.current.push(sentence);
  }, []);

  //space: flash the reading of the segment under the cursor
  const peek = useCallback(() => {
    const { settings } = opts.current;
    if (settings.showKana && settings.showRomaji) return;
    const engine = engineRef.current;
    const active = alignToActiveKana(
      engine.sentence.text,
      engine.sentence.kana,
      engine.normalizedKana,
      settings.includePunctuation
    ).find((s) => s.kanaEnd > s.kanaStart && engine.kanaIndex >= s.kanaStart && engine.kanaIndex < s.kanaEnd);
    if (active) recordReveal(engine.sentence, active);
    setPeekTrigger((n) => n + 1);
  }, [recordReveal]);

  const finishEarly = useCallback(() => {
    const { mode } = opts.current;
    if (!canFinishEarly(mode, Boolean(startedAtRef.current), countersRef.current.sentencesCompleted)) return;
    finish(undefined, mode.type === 'all');
  }, [finish]);

  const skip = useCallback(() => {
    const { mode, customSentences, onLineComplete } = opts.current;
    if (isLastLine(mode, queueIndexRef.current, customSentences.length)) {
      if (mode.type === 'all') {
        if (countersRef.current.sentencesCompleted > 0) finish(undefined, true);
      } else if (startedAtRef.current) {
        finish();
      }
      return;
    }
    onLineComplete(engineRef.current.sentence);
    advance();
  }, [advance, finish]);

  //swap the not-yet-shown part of the queue for a freshly loaded pool, keeping what's on screen
  const replaceUpcoming = useCallback((category: CategoryId, pool: SentenceItem[]) => {
    const current = queueRef.current;
    const keepThrough = startedAtRef.current ? queueIndexRef.current + 1 : queueIndexRef.current;
    const kept = current.slice(0, keepThrough + 1);
    const keptTexts = new Set(kept.map((s) => s.text));
    const rest = shuffleForCategory(
      category,
      pool.filter((s) => !keptTexts.has(s.text)),
      kept.slice(-2).map((s) => s.difficulty)
    );
    if (rest.length > 0) setQueueTo([...kept, ...rest]);
  }, []);

  return {
    queue,
    queueIndex,
    engineState,
    counters,
    hasStarted,
    runResult,
    lastSentenceSource,
    isRetryQueue,
    peekTrigger,
    //synchronous reads for event handlers
    getElapsedMs,
    isFinished: () => finishedRef.current,
    isRetry: () => isRetryRef.current,
    isIdle: () => !startedAtRef.current && !finishedRef.current && !isRetryRef.current,
    msSinceFinish: () => Date.now() - finishedAtRef.current,
    abortedChars: () => (finishedRef.current ? 0 : countersRef.current.correctKeystrokes),
    recentLevels: () => recentLevelsRef.current,
    beginRun,
    retry,
    finish,
    finishEarly,
    canFinishEarly: canFinishEarly(opts.current.mode, hasStarted, counters.sentencesCompleted),
    skip,
    typeRomaji,
    typeKana,
    imeStart,
    imeCommit,
    clearPending,
    recordReveal,
    peek,
    replaceUpcoming,
  };
}
