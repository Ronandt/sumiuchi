import { useCallback, useEffect, useRef, useState } from 'react';
import { useExitTransition } from './utils/useExitTransition';
import {
  advanceBookPosition,
  bookIndexFromId,
  createBook,
  deleteBook,
  getSavedCustomSourceHint,
  loadBook,
  loadBookWithStatus,
  setBookPosition,
  saveBook,
  saveCustomSource,
  sessionSentences,
  updateBookSettings,
  type SavedBook,
} from './utils/bookLibrary';
import type { EpubImportOptions, EpubImportResult } from './utils/epubImporter';
import type {
  CategoryId,
  EngineState,
  RunResult,
  SentenceItem,
  SessionMode,
  TextSegment,
  UserSettings,
  WordReveal,
} from './types';
import {
  clearPendingRomaji,
  createEngineState,
  normalizeKana,
  processImeInput,
  processKanaKeystroke,
  processKeystroke,
} from './engine/typingEngine';
import { JIS_KANA_CODE_MAP } from './engine/jisKanaTable';
import { shouldShowFurigana } from './engine/furigana';
import { alignToActiveKana } from './engine/textAlignment';
import { classifySentence } from './engine/difficulty';
import { getSentencesByCategory } from './data/sentences';
import { customTextNeedsReadings, parseCustomText, parseCustomTextAsync } from './data/customParser';
import { generateWordAssortments, type WordLevel } from './data/words';
import {
  getCachedSentencesForCategory,
  loadSentencesForCategory,
} from './utils/packLoader';
import { getUiCopy } from './utils/i18n';
import { Header, SENTENCE_CATEGORIES } from './components/Header';
import { TypingStage } from './components/TypingStage';
import { ResultsScreen } from './components/ResultsScreen';
import { CustomTextModal } from './components/CustomTextModal';
import { HistoryModal } from './components/HistoryModal';
import { InfoModal } from './components/InfoModal';
import { ChangelogModal } from './components/ChangelogModal';
import {
  clearHistory,
  loadCustomSentences,
  loadCustomText,
  loadHistory,
  loadOnboarded,
  loadPersonalBests,
  saveCustomSentences,
  saveCustomText,
  saveOnboarded,
  saveRunResult,
  saveSettings,
  loadSettings,
  loadSessionPrefs,
  saveSessionPrefs,
  type PersonalBestsMap,
  type SessionPrefs,
} from './utils/storage';
import { computeLevel } from './utils/profileStats';
import { useProfileSync } from './utils/useProfileSync';
import { useSessionTimer } from './utils/useSessionTimer';
import {
  playKeyClick,
  playMistype,
  playSentenceComplete,
  playSessionComplete,
  setSoundVolume,
} from './utils/sound';
import { balancedShuffle } from './utils/queueShuffle';

function getModeLabel(mode: SessionMode, customCount = 0): string {
  if (mode.type === 'time') return `${mode.seconds}s`;
  if (mode.type === 'sentences') return `${mode.count}文`;
  if (mode.type === 'words') return `${mode.count}語`;
  if (mode.type === 'all') return customCount > 0 ? `${customCount}文` : 'すべて';
  return 'エンドレス';
}

const WORDS_PER_LINE = 9;

function describeBook(book: SavedBook | null) {
  if (!book) return null;
  return {
    title: book.title,
    position: book.position,
    total: book.sentences.length,
    order: book.order,
    perSession: book.perSession,
  };
}

function normalizeModeForCategory(category: CategoryId, mode: SessionMode): SessionMode {
  if (category === 'custom' && (mode.type === 'sentences' || mode.type === 'words')) {
    return { type: 'all' };
  }
  if (category !== 'custom' && mode.type === 'all') {
    return category === 'words' ? { type: 'time', seconds: 15 } : { type: 'sentences', count: 1 };
  }
  if (category === 'words' && mode.type === 'sentences') return { type: 'time', seconds: 15 };
  if (category !== 'words' && mode.type === 'words') return { type: 'sentences', count: 1 };
  return mode;
}

function getWordModeLineCount(mode: SessionMode): number | null {
  return mode.type === 'words' ? Math.ceil(mode.count / WORDS_PER_LINE) : null;
}

function filterCustomForCategory(
  category: CategoryId,
  customPool: SentenceItem[]
): SentenceItem[] {
  if (customPool.length === 0 || category === 'words' || category === 'custom') return [];
  if (category === 'all') return customPool;
  if (category === 'beginner') return customPool.filter((s) => s.difficulty === 0);
  return customPool.filter(
    (s) =>
      classifySentence(s.text, s.rubyWords?.length ?? 0, false, s.nameWords).category === category
  );
}

function blendCustomIntoPool(
  basePool: SentenceItem[],
  customPool: SentenceItem[]
): SentenceItem[] {
  if (customPool.length === 0) return basePool;
  const seen = new Set(basePool.map((s) => s.text));
  const uniqueCustom = customPool.filter((s) => !seen.has(s.text));
  if (uniqueCustom.length === 0) return basePool;
  // cap custom share at ~18% so a 500-page epub doesn't hijack the whole queue
  const cap = Math.min(uniqueCustom.length, Math.max(15, Math.round(basePool.length * 0.18)));
  const sampled =
    uniqueCustom.length <= cap
      ? uniqueCustom
      : balancedShuffle(uniqueCustom).slice(0, cap);
  return [...basePool, ...sampled];
}

function shuffleList<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function buildQueue(
  category: CategoryId,
  customSentences: SentenceItem[],
  includePunctuation: boolean,
  wordLevel: WordLevel = 'all',
  sourcePool?: SentenceItem[],
  wordTotal?: number,
  initialRecentLevels?: number[],
  mixCustomIntoAll: boolean = false,
  customOrder: 'sequential' | 'shuffled' = 'sequential'
): SentenceItem[] {
  if (category === 'words' && !sourcePool) {
    return generateWordAssortments(40, WORDS_PER_LINE, wordLevel, wordTotal);
  }
  const rawPool = sourcePool ?? getCachedSentencesForCategory(category, customSentences);
  const validBase = rawPool.filter(
    (s) => normalizeKana(s.kana, includePunctuation).length > 0
  );
  const matchingCustom =
    mixCustomIntoAll && category !== 'custom' && category !== 'words'
      ? filterCustomForCategory(
          category,
          customSentences.filter((s) => normalizeKana(s.kana, includePunctuation).length > 0)
        )
      : [];
  const pool =
    matchingCustom.length > 0 ? blendCustomIntoPool(validBase, matchingCustom) : validBase;
  if (pool.length === 0) {
    return getSentencesByCategory('all').slice(0, 20);
  }
  if (category === 'custom') {
    const ordered = customOrder === 'shuffled' ? shuffleList(pool) : pool;
    //loop if short so timed/endless runs don't starve
    const out: SentenceItem[] = [];
    while (out.length < Math.max(ordered.length, 25)) {
      out.push(...(out.length > 0 && customOrder === 'shuffled' ? shuffleList(pool) : ordered));
    }
    return out;
  }
  return balancedShuffle(pool, {
    maxConsecutiveLevel: category === 'popular' ? 4 : 2,
    initialRecentLevels,
    levelWeights: category === 'popular' ? { 3: 0.35 } : undefined,
  });
}

interface SessionCounters {
  correctKeystrokes: number;
  mistypes: number;
  streak: number;
  maxStreak: number;
  sentencesCompleted: number;
  mistypedKana: Record<string, number>;
}

const EMPTY_COUNTERS: SessionCounters = {
  correctKeystrokes: 0,
  mistypes: 0,
  streak: 0,
  maxStreak: 0,
  sentencesCompleted: 0,
  mistypedKana: {},
};

export default function App() {

  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [initialBoot] = useState(() => {
    const saved = loadSessionPrefs();
    const rawCustom = loadCustomText();
    const sourceHint = getSavedCustomSourceHint();
    const hasCustom = rawCustom.trim().length > 0 || sourceHint === 'book';
    const category = saved.category === 'custom' && !hasCustom ? saved.lastSentenceCategory : saved.category;
    return {
      session: { ...saved, category, mode: normalizeModeForCategory(category, saved.mode) } as SessionPrefs,
      rawCustom,
      sourceHint,
    };
  });
  const initialSession = initialBoot.session;
  const [category, setCategory] = useState<CategoryId>(initialSession.category);
  const [lastSentenceCategory, setLastSentenceCategory] = useState<CategoryId>(
    initialSession.lastSentenceCategory
  );
  const [mode, setMode] = useState<SessionMode>(initialSession.mode);

  const [customRawText, setCustomRawText] = useState<string>(initialBoot.rawCustom);
  const bookRef = useRef<SavedBook | null>(null);
  const savedBookRef = useRef<SavedBook | null>(null);
  const bookMutationRef = useRef(0);
  const [savedBookInfo, setSavedBookInfo] = useState<ReturnType<typeof describeBook>>(null);
  //true until the saved book has loaded (or a book mutation supersedes the load), whatever category is shown
  const [bookHydrationPending, setBookHydrationPending] = useState<boolean>(
    () => initialBoot.sourceHint === 'book'
  );
  //stays true until the load settles or a mutation supersedes it, even if the loading gate is lifted for a retry run
  const bookHydrationPendingRef = useRef<boolean>(bookHydrationPending);
  //order picked while the book was still loading; applied to the book once it arrives
  const pendingBookOrderRef = useRef<SavedBook['order'] | null>(null);
  //gate typing and show the loading state whenever the custom category is waiting on the book
  const isHydratingBook = bookHydrationPending && category === 'custom';
  const isHydratingBookRef = useRef<boolean>(isHydratingBook);
  isHydratingBookRef.current = isHydratingBook;
  //a book mutation supersedes the pending load (its result is ignored via bookMutationRef)
  const clearBookHydration = useCallback(() => {
    bookHydrationPendingRef.current = false;
    pendingBookOrderRef.current = null;
    setBookHydrationPending(false);
  }, []);
  const [customSentences, setCustomSentences] = useState<SentenceItem[]>(() => {
    if (initialBoot.sourceHint === 'book') return [];
    const cached = loadCustomSentences();
    if (cached) return cached;
    return initialBoot.rawCustom ? parseCustomText(initialBoot.rawCustom) : [];
  });

  const [queue, setQueue] = useState<SentenceItem[]>(() => {
    const q = buildQueue(
      initialSession.category,
      customSentences,
      settings.includePunctuation,
      settings.wordLevel,
      undefined,
      initialSession.mode.type === 'words' ? initialSession.mode.count : undefined,
      undefined,
      settings.mixCustomIntoAll,
      bookRef.current ? 'sequential' : settings.customOrder
    );
    if (
      initialSession.category !== 'custom' &&
      initialSession.category !== 'words' &&
      initialSession.category !== 'long'
    ) {
      const idx = q.findIndex((s) => s.text.length >= 30 && s.text.length <= 52);
      if (idx > 0) [q[0], q[idx]] = [q[idx], q[0]];
    }
    return q;
  });
  const [queueIndex, setQueueIndex] = useState(0);
  const [engineState, setEngineState] = useState<EngineState>(() =>
    createEngineState(queue[0], settings.includePunctuation)
  );

  const [counters, setCounters] = useState<SessionCounters>(EMPTY_COUNTERS);
  const [hasStarted, setHasStarted] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [lastSentenceSource, setLastSentenceSource] = useState<string | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);

  const [history, setHistory] = useState<RunResult[]>(() => loadHistory());
  const [bests, setBests] = useState<PersonalBestsMap>(() => loadPersonalBests());
  const {
    profileStats,
    lastXpGain,
    googleUser,
    syncPaused,
    syncBusy,
    syncError,
    recordCompletedRun,
    recordAbortedChars,
    handleGoogleSync,
    handleGoogleSignOut,
  } = useProfileSync();

  const [showCustomModal, setShowCustomModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showChangelogModal, setShowChangelogModal] = useState(false);
  const [showDisplayPopover, setShowDisplayPopover] = useState(false);
  const [imeWarning, setImeWarning] = useState(false);
  const [peekTrigger, setPeekTrigger] = useState(0);
  const [isFocusActive, setIsFocusActive] = useState(false);
  const [showOnboardingHint, setShowOnboardingHint] = useState<boolean>(() => !loadOnboarded());
  const [isRetryQueue, setIsRetryQueue] = useState(false);
  const customModal = useExitTransition(showCustomModal);
  const historyModal = useExitTransition(showHistoryModal);
  const infoModal = useExitTransition(showInfoModal);
  const changelogModal = useExitTransition(showChangelogModal);

  const startedAtRef = useRef<number | null>(null);
  const mouseOriginRef = useRef<{ x: number; y: number } | null>(null);
  const isRetryQueueRef = useRef<boolean>(false);
  const recentLevelsRef = useRef<number[]>([queue[0].difficulty]);
  const lastSentenceModeRef = useRef<SessionMode | null>(
    initialSession.category !== 'words' ? initialSession.mode : null
  );
  const lastWordsModeRef = useRef<SessionMode | null>(
    initialSession.category === 'words' ? initialSession.mode : null
  );
  const kpmHistoryRef = useRef<number[]>([]);
  const typedSentencesRef = useRef<SentenceItem[]>([]);
  const revealsRef = useRef<WordReveal[]>([]);
  const revealedSegKeysRef = useRef<Set<string>>(new Set());
  const lastSampledSecRef = useRef<number>(0);
  const countersRef = useRef<SessionCounters>(EMPTY_COUNTERS);
  const engineStateRef = useRef<EngineState>(engineState);
  const queueRef = useRef<SentenceItem[]>(queue);
  const queueIndexRef = useRef<number>(queueIndex);
  const finishedRef = useRef<boolean>(false);
  const finishedAtRef = useRef<number>(0);
  const finishSessionRef = useRef<(c: SessionCounters, sec?: number) => void>(() => {});

  const getCorrectKeystrokes = useCallback(() => countersRef.current.correctKeystrokes, []);
  const handleTimeUp = useCallback((seconds: number) => {
    finishSessionRef.current(countersRef.current, seconds);
  }, []);
  const { elapsedMs, setElapsedMs } = useSessionTimer({
    active: hasStarted && !runResult,
    mode,
    startedAtRef,
    finishedRef,
    getCorrectKeystrokes,
    kpmHistoryRef,
    lastSampledSecRef,
    onTimeUp: handleTimeUp,
  });

  engineStateRef.current = engineState;
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  countersRef.current = counters;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.setAttribute('data-font', settings.fontFamily);
    document.documentElement.lang = settings.language;
    document.title =
      settings.language === 'ja'
        ? '墨打 | 日本語タイピング'
        : '墨打 Sumiuchi | Japanese Typing';
    saveSettings(settings);
  }, [settings]);

  //retry runs borrow a category + line count, so they aren't saved as the user's pick
  useEffect(() => {
    if (isRetryQueueRef.current) return;
    saveSessionPrefs({ category, lastSentenceCategory, mode });
  }, [category, lastSentenceCategory, mode]);

  useEffect(() => {
    setSoundVolume(settings.soundVolume);
  }, [settings.soundVolume]);


  useEffect(() => {
    if (isRetryQueue || isRetryQueueRef.current) return;
    if (category === 'custom' || category === 'words' || category === 'beginner') return;
    let active = true;

    loadSentencesForCategory(category, customSentences).then((fullPool) => {
      if (!active || isRetryQueueRef.current || fullPool.length === 0) return;
      const validBase = fullPool.filter(
        (s) => normalizeKana(s.kana, settings.includePunctuation).length > 0
      );
      const matchingCustom =
        settings.mixCustomIntoAll && customSentences.length > 0
          ? filterCustomForCategory(
              category,
              customSentences.filter(
                (s) => normalizeKana(s.kana, settings.includePunctuation).length > 0
              )
            )
          : [];
      const validPool =
        matchingCustom.length > 0 ? blendCustomIntoPool(validBase, matchingCustom) : validBase;
      if (validPool.length === 0) return;

      const currentQueue = queueRef.current;
      const currentIdx = queueIndexRef.current;
      // keep current line (and next preview if already typing) so the text doesn't jump
      const keepThrough = startedAtRef.current ? currentIdx + 1 : currentIdx;
      const kept = currentQueue.slice(0, keepThrough + 1);
      const keptTexts = new Set(kept.map((s) => s.text));
      const remaining = balancedShuffle(
        validPool.filter((s) => !keptTexts.has(s.text)),
        {
          maxConsecutiveLevel: category === 'popular' ? 4 : 2,
          initialRecentLevels: kept.slice(-2).map((s) => s.difficulty),
          levelWeights: category === 'popular' ? { 3: 0.35 } : undefined,
        }
      );

      if (remaining.length > 0) {
        const updatedQueue = [...kept, ...remaining];
        queueRef.current = updatedQueue;
        setQueue(updatedQueue);
      }
    });

    return () => {
      active = false;
    };
  }, [category, customSentences, settings.includePunctuation, settings.mixCustomIntoAll, isRetryQueue]);

  const blurActiveElement = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const beginRun = useCallback(
    (runQueue: SentenceItem[], includePunctuation: boolean, nextIsRetryQueue: boolean) => {
      const freshEngine = createEngineState(runQueue[0], includePunctuation);

      finishedRef.current = false;
      finishedAtRef.current = 0;
      isRetryQueueRef.current = nextIsRetryQueue;
      startedAtRef.current = null;
      kpmHistoryRef.current = [];
      typedSentencesRef.current = [];
      revealsRef.current = [];
      revealedSegKeysRef.current.clear();
      lastSampledSecRef.current = 0;
      countersRef.current = { ...EMPTY_COUNTERS, mistypedKana: {} };
      queueRef.current = runQueue;
      queueIndexRef.current = 0;
      engineStateRef.current = freshEngine;

      setIsRetryQueue(nextIsRetryQueue);
      setQueue(runQueue);
      setQueueIndex(0);
      setEngineState(freshEngine);
      setCounters({ ...EMPTY_COUNTERS, mistypedKana: {} });
      setHasStarted(false);
      setElapsedMs(0);
      setRunResult(null);
      setLastSentenceSource(null);
      setIsNewBest(false);
      setPeekTrigger(0);
      setIsFocusActive(false);
      mouseOriginRef.current = null;
      if (loadOnboarded()) {
        setShowOnboardingHint(false);
      }
      blurActiveElement();
    },
    [setElapsedMs]
  );

  const resetSession = useCallback(
    (
      nextCategory: CategoryId = category,
      nextMode: SessionMode = mode,
      nextIncludePunctuation: boolean = settings.includePunctuation,
      nextCustomSentences: SentenceItem[] = customSentences,
      nextWordLevel: WordLevel = settings.wordLevel,
      nextCustomOrder: UserSettings['customOrder'] = settings.customOrder
    ) => {
      //bank chars from aborted mid-run restarts without affecting run count/bests
      if (!finishedRef.current && countersRef.current.correctKeystrokes > 0) {
        recordAbortedChars(countersRef.current.correctKeystrokes);
      }
      nextMode = normalizeModeForCategory(nextCategory, nextMode);
      if (nextCategory === 'custom' && bookRef.current) {
        nextCustomSentences = sessionSentences(bookRef.current);
        setCustomSentences(nextCustomSentences);
      }
      const freshQueue = buildQueue(
        nextCategory,
        nextCustomSentences,
        nextIncludePunctuation,
        nextWordLevel,
        undefined,
        nextMode.type === 'words' ? nextMode.count : undefined,
        nextCategory === category ? recentLevelsRef.current : undefined,
        settings.mixCustomIntoAll,
        bookRef.current ? 'sequential' : nextCustomOrder
      );
      const firstSentence = freshQueue[0];
      recentLevelsRef.current =
        nextCategory === category
          ? [...recentLevelsRef.current, firstSentence.difficulty].slice(-2)
          : [firstSentence.difficulty];
      setCategory(nextCategory);
      if (SENTENCE_CATEGORIES.includes(nextCategory)) {
        setLastSentenceCategory(nextCategory);
      }
      setMode(nextMode);
      beginRun(freshQueue, nextIncludePunctuation, false);
    },
    [
      category,
      mode,
      settings.includePunctuation,
      settings.wordLevel,
      settings.mixCustomIntoAll,
      settings.customOrder,
      customSentences,
      beginRun,
      recordAbortedChars,
    ]
  );

  const categoryRef = useRef(category);
  categoryRef.current = category;
  const lastSentenceCategoryRef = useRef(lastSentenceCategory);
  lastSentenceCategoryRef.current = lastSentenceCategory;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const resetSessionRef = useRef(resetSession);
  resetSessionRef.current = resetSession;

  //parsed cache missing (quota/older save) means kanji lines were skipped, so rebuild their readings
  const [rebuiltCustom, setRebuiltCustom] = useState<{ raw: string; items: SentenceItem[] } | null>(null);
  const rebuildCustomReadings = useCallback(() => {
    if (bookRef.current || getSavedCustomSourceHint() === 'book' || loadCustomSentences()) return;
    const raw = loadCustomText();
    if (!raw || !customTextNeedsReadings(raw)) return;
    parseCustomTextAsync(raw)
      .then((items) => {
        if (items.length > 0) setRebuiltCustom({ raw, items });
      })
      .catch(() => undefined);
  }, []);
  useEffect(rebuildCustomReadings, [rebuildCustomReadings]);
  useEffect(() => {
    if (!rebuiltCustom) return;
    setRebuiltCustom(null);
    if (bookRef.current || loadCustomText() !== rebuiltCustom.raw) return;
    setCustomSentences(rebuiltCustom.items);
    saveCustomSentences(rebuiltCustom.items);
    if (category === 'custom' && !hasStarted) {
      resetSession('custom', mode, settings.includePunctuation, rebuiltCustom.items);
    }
  }, [rebuiltCustom, category, hasStarted, mode, settings.includePunctuation, resetSession]);

  //hydrate saved EPUB book from IndexedDB (or migrate legacy localStorage copy) once on mount
  useEffect(() => {
    let active = true;
    const mutationAtStart = bookMutationRef.current;

    const fallbackToTextOrCategory = (allowRebuild: boolean) => {
      const cached = loadCustomSentences();
      const saved = loadCustomText();
      const textSents = cached ?? (saved ? parseCustomText(saved) : []);
      setCustomSentences(textSents);
      if (allowRebuild && !cached) rebuildCustomReadings();
      if (
        categoryRef.current === 'custom' &&
        !startedAtRef.current &&
        !finishedRef.current &&
        !isRetryQueueRef.current
      ) {
        if (textSents.length > 0) {
          const curSettings = settingsRef.current;
          const freshQueue = buildQueue(
            'custom',
            textSents,
            curSettings.includePunctuation,
            curSettings.wordLevel,
            undefined,
            undefined,
            undefined,
            curSettings.mixCustomIntoAll,
            curSettings.customOrder
          );
          beginRun(freshQueue, curSettings.includePunctuation, false);
        } else {
          resetSessionRef.current(lastSentenceCategoryRef.current);
        }
      }
    };

    loadBookWithStatus().then((result) => {
      if (!active || bookMutationRef.current !== mutationAtStart) return;
      setBookHydrationPending(false);
      bookHydrationPendingRef.current = false;
      const pendingOrder = pendingBookOrderRef.current;
      pendingBookOrderRef.current = null;

      if (!result.ok) {
        //transient read error: leave SOURCE_KEY untouched so a later reload can recover the saved book
        if (getSavedCustomSourceHint() === 'book') {
          fallbackToTextOrCategory(false);
        }
        return;
      }

      let loaded = result.book;
      const bookIsActive = getSavedCustomSourceHint() === 'book';
      //apply an order the user picked while the book was loading, as handleSelectCustomOrder would have
      if (loaded && bookIsActive && pendingOrder && pendingOrder !== loaded.order) {
        const prevBook = loaded;
        loaded = { ...prevBook, order: pendingOrder };
        void updateBookSettings(prevBook, pendingOrder, prevBook.perSession);
      }
      savedBookRef.current = loaded;
      setSavedBookInfo(describeBook(loaded));

      if (!bookIsActive) return;

      if (loaded) {
        bookRef.current = loaded;
        const bookSents = sessionSentences(loaded);
        setCustomSentences(bookSents);
        if (
          categoryRef.current === 'custom' &&
          !startedAtRef.current &&
          !finishedRef.current &&
          !isRetryQueueRef.current
        ) {
          const curSettings = settingsRef.current;
          const freshQueue = buildQueue(
            'custom',
            bookSents,
            curSettings.includePunctuation,
            curSettings.wordLevel,
            undefined,
            undefined,
            undefined,
            curSettings.mixCustomIntoAll,
            'sequential'
          );
          beginRun(freshQueue, curSettings.includePunctuation, false);
        }
      } else {
        //only deactivate the book source when the store confirms no book exists
        saveCustomSource('text');
        fallbackToTextOrCategory(true);
      }
    });

    return () => {
      active = false;
    };
  }, [beginRun, rebuildCustomReadings]);

  const retryRun = useCallback(() => {
    if (queueRef.current.length === 0) return;
    beginRun(queueRef.current, settings.includePunctuation, isRetryQueueRef.current);
  }, [settings.includePunctuation, beginRun]);

  const finishSession = useCallback(
    (finalCounters: SessionCounters, forcedDurationSec?: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;

      const now = Date.now();
      finishedAtRef.current = now;
      const rawSec =
        forcedDurationSec ??
        Math.max(1, Math.round(((startedAtRef.current ? now - startedAtRef.current : 1000) / 1000) * 10) / 10);
      const minutes = Math.max(rawSec / 60, 1 / 60);

      const kpm = Math.round(finalCounters.correctKeystrokes / minutes);
      const wpm = Math.round(kpm / 5);
      const totalAttempts = finalCounters.correctKeystrokes + finalCounters.mistypes;
      // floor not round, 283/284 shouldn't brag about 100%
      const accuracy =
        totalAttempts > 0 ? Math.floor((finalCounters.correctKeystrokes / totalAttempts) * 100) : 100;

      const historySamples =
        kpmHistoryRef.current.length > 0 ? [...kpmHistoryRef.current, kpm] : [kpm];

      const touched = typedSentencesRef.current;
      const seenTexts = new Set<string>();
      const revealedLineTexts = new Set(revealsRef.current.map((reveal) => reveal.sentenceText));
      const runSentences: SentenceItem[] = [];
      for (const sentence of touched) {
        if (seenTexts.has(sentence.text)) continue;
        if (runSentences.length >= 30 && !revealedLineTexts.has(sentence.text)) continue;
        seenTexts.add(sentence.text);
        runSentences.push(sentence);
      }

      const result: RunResult = {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        category,
        modeLabel: getModeLabel(mode, customSentences.length),
        kpm,
        wpm,
        accuracy,
        correctKeystrokes: finalCounters.correctKeystrokes,
        mistypes: finalCounters.mistypes,
        sentencesCompleted: finalCounters.sentencesCompleted,
        maxStreak: finalCounters.maxStreak,
        durationSeconds: Math.round(rawSec),
        kpmHistory: historySamples,
        mistypedKana: { ...finalCounters.mistypedKana },
        reveals: [...revealsRef.current],
        sentences: runSentences,
      };

      const saved = saveRunResult(result);
      setHistory(saved.history);
      setBests(saved.bests);
      setIsNewBest(saved.isNewBest);

      recordCompletedRun(result);

      setLastSentenceSource(engineStateRef.current.sentence.source ?? null);
      setRunResult(result);
      setIsFocusActive(false);
      mouseOriginRef.current = null;

      if (settings.soundVolume !== 'off') {
        playSessionComplete();
      }
    },
    [category, mode, customSentences.length, settings.soundVolume, recordCompletedRun]
  );
  finishSessionRef.current = finishSession;

  const advanceSentence = useCallback(
    (incPunctuation: boolean) => {
      let currentQueue = queueRef.current;
      let nextIdx = queueIndexRef.current + 1;

      // word-count runs have an exact queue length, don't top them up
      if (mode.type !== 'words' && nextIdx >= currentQueue.length - 2) {
        const more = buildQueue(
          category,
          customSentences,
          incPunctuation,
          settings.wordLevel,
          undefined,
          undefined,
          recentLevelsRef.current,
          settings.mixCustomIntoAll
        );
        currentQueue = [...currentQueue, ...more];
        queueRef.current = currentQueue;
        setQueue(currentQueue);
      }

      const nextSentence = currentQueue[nextIdx];
      recentLevelsRef.current = [...recentLevelsRef.current, nextSentence.difficulty].slice(-2);
      const nextEngine = createEngineState(nextSentence, incPunctuation);
      queueIndexRef.current = nextIdx;
      engineStateRef.current = nextEngine;
      setQueueIndex(nextIdx);
      setEngineState(nextEngine);
    },
    [category, mode, customSentences, settings.wordLevel, settings.mixCustomIntoAll]
  );

  const recordBookProgress = useCallback((sentence: SentenceItem) => {
    const book = bookRef.current;
    const index = bookIndexFromId(sentence.id);
    if (!book || index === null || book.order !== 'sequential') return;
    book.position = (index + 1) % book.sentences.length;
    advanceBookPosition(index, book.sentences.length);
    setSavedBookInfo(describeBook(book));
  }, []);

  useEffect(() => {
    if (!isFocusActive) return;

    const onMouseMove = (e: MouseEvent) => {
      if (!mouseOriginRef.current) {
        mouseOriginRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      const dist = Math.hypot(
        e.clientX - mouseOriginRef.current.x,
        e.clientY - mouseOriginRef.current.y
      );
      if (dist > 8) {
        setIsFocusActive(false);
        mouseOriginRef.current = null;
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [isFocusActive]);

  useEffect(() => {
    if (
      !settings.focusMode ||
      showCustomModal ||
      showHistoryModal ||
      showInfoModal ||
      showChangelogModal ||
      showDisplayPopover
    ) {
      setIsFocusActive(false);
      mouseOriginRef.current = null;
    }
  }, [
    settings.focusMode,
    showCustomModal,
    showHistoryModal,
    showInfoModal,
    showChangelogModal,
    showDisplayPopover,
  ]);

  useEffect(() => {
    const onCompositionStart = (e: CompositionEvent) => {
      if (settings.inputMode === 'ime') return;
      //android gboard fires compositionstart on english words; touch input notifies on non-ascii instead
      if ((e.target as HTMLElement | null)?.classList.contains('touch-romaji-input')) return;
      if (showCustomModal || showHistoryModal || showInfoModal || showChangelogModal) return;
      setImeWarning(true);
    };
    window.addEventListener('compositionstart', onCompositionStart);
    return () => window.removeEventListener('compositionstart', onCompositionStart);
  }, [settings.inputMode, showCustomModal, showHistoryModal, showInfoModal, showChangelogModal]);

  const handleImeStart = useCallback(() => {
    if (runResult || finishedRef.current || isHydratingBookRef.current) return;
    if (!startedAtRef.current) {
      startedAtRef.current = Date.now();
      setHasStarted(true);
    }
    saveOnboarded();
    if (settings.focusMode) {
      mouseOriginRef.current = null;
      setIsFocusActive(true);
    }
  }, [runResult, settings.focusMode]);

  const commitInputResult = useCallback(
    (
      prevEngine: EngineState,
      nextEngine: EngineState,
      nextCounters: SessionCounters,
      completedSentence: boolean,
      feedback: 'click' | 'mistype' | null
    ) => {
      countersRef.current = nextCounters;
      setCounters(nextCounters);

      if (
        nextEngine.kanaIndex > 0 ||
        nextEngine.pendingRomaji.length > 0 ||
        nextEngine.correctKeystrokes > 0 ||
        nextEngine.mistypes > 0
      ) {
        const list = typedSentencesRef.current;
        if (list[list.length - 1]?.id !== nextEngine.sentence.id) {
          list.push(nextEngine.sentence);
        }
      }

      if (completedSentence) {
        recordBookProgress(prevEngine.sentence);
        const wordModeLines = getWordModeLineCount(mode);
        const allLineCount = mode.type === 'all' ? customSentences.length : null;
        if (
          (mode.type === 'sentences' && nextCounters.sentencesCompleted >= mode.count) ||
          (allLineCount !== null && queueIndexRef.current >= allLineCount - 1) ||
          (wordModeLines !== null && queueIndexRef.current >= wordModeLines - 1)
        ) {
          engineStateRef.current = nextEngine;
          setEngineState(nextEngine);
          finishSession(nextCounters);
          return;
        }
        if (settings.soundVolume !== 'off') {
          playSentenceComplete();
        }
        advanceSentence(settings.includePunctuation);
        return;
      }

      engineStateRef.current = nextEngine;
      setEngineState(nextEngine);
      if (settings.soundVolume !== 'off' && feedback) {
        if (feedback === 'click') playKeyClick();
        else playMistype();
      }
    },
    [mode, settings.soundVolume, settings.includePunctuation, recordBookProgress, finishSession, advanceSentence]
  );

  const handleImeCommit = useCallback(
    (committedText: string) => {
      if (runResult || finishedRef.current || isHydratingBookRef.current || !committedText) return;
      handleImeStart();

      const prevEngine = engineStateRef.current;
      const {
        state: nextEngine,
        acceptedChars,
        mistypedChars,
        completedSentence,
      } = processImeInput(
        prevEngine,
        committedText,
        settings.includePunctuation,
        settings.strictIme
      );

      const prevCounters = countersRef.current;
      const keystrokeDelta = Math.max(
        0,
        nextEngine.correctKeystrokes - prevEngine.correctKeystrokes
      );
      const nextMistypedKana = { ...prevCounters.mistypedKana };
      for (const [k, count] of Object.entries(nextEngine.mistypedKana)) {
        const delta = count - (prevEngine.mistypedKana[k] ?? 0);
        if (delta > 0) {
          nextMistypedKana[k] = (nextMistypedKana[k] ?? 0) + delta;
        }
      }

      const nextStreak =
        mistypedChars > 0 ? 0 : prevCounters.streak + (acceptedChars > 0 ? acceptedChars : 0);

      const nextCounters: SessionCounters = {
        correctKeystrokes: prevCounters.correctKeystrokes + keystrokeDelta,
        mistypes: prevCounters.mistypes + mistypedChars,
        streak: nextStreak,
        maxStreak: Math.max(prevCounters.maxStreak, nextStreak),
        sentencesCompleted: prevCounters.sentencesCompleted + (completedSentence ? 1 : 0),
        mistypedKana: nextMistypedKana,
      };

      const feedback = mistypedChars > 0 ? 'mistype' : acceptedChars > 0 ? 'click' : null;
      commitInputResult(prevEngine, nextEngine, nextCounters, completedSentence, feedback);
    },
    [runResult, handleImeStart, settings.includePunctuation, settings.strictIme, commitInputResult]
  );

  const handleRomajiBackspace = useCallback(() => {
    const prevEngine = engineStateRef.current;
    if (prevEngine.pendingRomaji.length > 0 || prevEngine.lastMistypedKey !== null) {
      const cleared = clearPendingRomaji(prevEngine);
      engineStateRef.current = cleared;
      setEngineState(cleared);
    }
  }, []);

  const recordWordReveal = useCallback(
    (sentence: SentenceItem, segment: TextSegment) => {
      if (settings.showKana) return;
      if (segment.kind !== 'kanji' || !segment.reading) return;
      if (shouldShowFurigana(segment, sentence, settings.furigana)) return;

      //count each kanji occurrence once per run
      const segKey = `${queueIndexRef.current}:${sentence.id}:${segment.kanaStart}-${segment.kanaEnd}`;
      if (revealedSegKeysRef.current.has(segKey)) return;
      revealedSegKeysRef.current.add(segKey);

      revealsRef.current.push({
        sentenceText: sentence.text,
        vocab: segment.text,
        furigana: segment.reading,
        difficulty: sentence.difficulty,
      });
      if (!typedSentencesRef.current.some((s) => s.text === sentence.text)) {
        typedSentencesRef.current.push(sentence);
      }
    },
    [settings.furigana, settings.showKana]
  );

  const handleSpacePeek = useCallback(() => {
    if (settings.showKana && settings.showRomaji) return;

    const currentEngine = engineStateRef.current;
    const activeSegment = alignToActiveKana(
      currentEngine.sentence.text,
      currentEngine.sentence.kana,
      currentEngine.normalizedKana,
      settings.includePunctuation
    ).find(
      (segment) =>
        segment.kanaEnd > segment.kanaStart &&
        currentEngine.kanaIndex >= segment.kanaStart &&
        currentEngine.kanaIndex < segment.kanaEnd
    );

    if (activeSegment) {
      recordWordReveal(currentEngine.sentence, activeSegment);
    }

    setPeekTrigger((n) => n + 1);
  }, [recordWordReveal, settings.includePunctuation, settings.showKana, settings.showRomaji]);

  const handleRomajiKey = useCallback(
    (key: string) => {
      if (runResult || finishedRef.current || isHydratingBookRef.current) return;

      if (/^[\x20-\x7E]$/.test(key) && imeWarning) {
        setImeWarning(false);
      }

      if (!startedAtRef.current) {
        startedAtRef.current = Date.now();
        setHasStarted(true);
      }

      if (settings.focusMode) {
        mouseOriginRef.current = null;
        setIsFocusActive(true);
      }

      const prevEngine = engineStateRef.current;
      const targetKana = prevEngine.normalizedKana[prevEngine.kanaIndex] ?? '';
      const { state: nextEngine, accepted, completedSentence } = processKeystroke(
        prevEngine,
        key
      );
      if (accepted) {
        saveOnboarded();
      }

      const prevCounters = countersRef.current;
      const nextMistypedKana = { ...prevCounters.mistypedKana };
      if (!accepted && targetKana) {
        nextMistypedKana[targetKana] = (nextMistypedKana[targetKana] ?? 0) + 1;
      }

      const nextStreak = accepted ? prevCounters.streak + 1 : 0;
      const nextCounters: SessionCounters = {
        correctKeystrokes: prevCounters.correctKeystrokes + (accepted ? 1 : 0),
        mistypes: prevCounters.mistypes + (accepted ? 0 : 1),
        streak: nextStreak,
        maxStreak: Math.max(prevCounters.maxStreak, nextStreak),
        sentencesCompleted: prevCounters.sentencesCompleted + (completedSentence ? 1 : 0),
        mistypedKana: nextMistypedKana,
      };

      commitInputResult(
        prevEngine,
        nextEngine,
        nextCounters,
        completedSentence,
        accepted ? 'click' : 'mistype'
      );
    },
    [runResult, imeWarning, settings.focusMode, commitInputResult]
  );

  const handleKanaKey = useCallback(
    (code: string, shiftKey: boolean, rawKey: string) => {
      if (runResult || finishedRef.current || isHydratingBookRef.current) return;

      if (imeWarning) {
        setImeWarning(false);
      }

      const prevEngine = engineStateRef.current;
      const targetKana = prevEngine.normalizedKana[prevEngine.kanaIndex] ?? '';
      const {
        state: nextEngine,
        accepted,
        completedSentence,
        ignored,
      } = processKanaKeystroke(prevEngine, code, shiftKey, rawKey);
      if (ignored) return;

      if (!startedAtRef.current) {
        startedAtRef.current = Date.now();
        setHasStarted(true);
      }

      if (settings.focusMode) {
        mouseOriginRef.current = null;
        setIsFocusActive(true);
      }

      if (accepted) {
        saveOnboarded();
      }

      const prevCounters = countersRef.current;
      const nextMistypedKana = { ...prevCounters.mistypedKana };
      if (!accepted && targetKana) {
        nextMistypedKana[targetKana] = (nextMistypedKana[targetKana] ?? 0) + 1;
      }

      const nextStreak = accepted ? prevCounters.streak + 1 : 0;
      const nextCounters: SessionCounters = {
        correctKeystrokes: prevCounters.correctKeystrokes + (accepted ? 1 : 0),
        mistypes: prevCounters.mistypes + (accepted ? 0 : 1),
        streak: nextStreak,
        maxStreak: Math.max(prevCounters.maxStreak, nextStreak),
        sentencesCompleted: prevCounters.sentencesCompleted + (completedSentence ? 1 : 0),
        mistypedKana: nextMistypedKana,
      };

      commitInputResult(
        prevEngine,
        nextEngine,
        nextCounters,
        completedSentence,
        accepted ? 'click' : 'mistype'
      );
    },
    [runResult, imeWarning, settings.focusMode, commitInputResult]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showCustomModal || showHistoryModal || showInfoModal || showChangelogModal) {
        if (e.key === 'Escape') {
          setShowCustomModal(false);
          setShowHistoryModal(false);
          setShowInfoModal(false);
          setShowChangelogModal(false);
        }
        return;
      }

      if (showDisplayPopover) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowDisplayPopover(false);
        }
        return;
      }

      if (isHydratingBook) return;

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isImeInput = targetEl?.classList.contains('ime-hidden-input') ?? false;
      // soft keyboards send keydown Unidentified so touch input types via input events instead
      const isTouchInput = targetEl?.classList.contains('touch-romaji-input') ?? false;
      if ((tag === 'INPUT' && !isImeInput && !isTouchInput) || tag === 'TEXTAREA') return;

      if ((e.key === 'Tab' || e.key === 'Escape') && !e.isComposing) {
        e.preventDefault();
        resetSession();
        return;
      }

      if (runResult) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        //lock R after results pop up so it doesn't move user back when an accidental r keystroke happens
        if (Date.now() - finishedAtRef.current < 240) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          resetSession();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          retryRun();
        }
        return;
      }

      if (finishedRef.current) return;

      if (
        (e.shiftKey || e.ctrlKey || e.metaKey) &&
        e.key === 'Enter' &&
        !e.isComposing &&
        mode.type === 'endless' &&
        hasStarted
      ) {
        e.preventDefault();
        finishSession(countersRef.current);
        return;
      }

      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.code === 'KeyF' &&
        !e.isComposing
      ) {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          furigana: { ...prev.furigana, all: !prev.furigana.all },
        }));
        return;
      }

      if (settings.inputMode === 'ime') return;
      if (isTouchInput) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        handleRomajiBackspace();
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) handleSpacePeek();
        return;
      }

      if (e.key === 'Process' || e.isComposing) {
        setImeWarning(true);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (settings.inputMode === 'kana') {
        if (e.key.length !== 1 && !(e.code in JIS_KANA_CODE_MAP)) return;
        e.preventDefault();
        handleKanaKey(e.code, e.shiftKey, e.key);
        return;
      }
      if (e.key.length !== 1) return;

      e.preventDefault();
      handleRomajiKey(e.key);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showCustomModal,
    showHistoryModal,
    showInfoModal,
    showChangelogModal,
    showDisplayPopover,
    isHydratingBook,
    runResult,
    mode.type,
    hasStarted,
    settings.inputMode,
    finishSession,
    resetSession,
    retryRun,
    handleRomajiBackspace,
    handleSpacePeek,
    handleRomajiKey,
    handleKanaKey,
  ]);

  const handleUpdateSettings = (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (patch.inputMode && patch.inputMode !== settings.inputMode) {
      if (patch.inputMode === 'ime') {
        setImeWarning(false);
      }
      const cleared = clearPendingRomaji(engineStateRef.current);
      if (cleared !== engineStateRef.current) {
        engineStateRef.current = cleared;
        setEngineState(cleared);
      }
    }
    if (
      typeof patch.includePunctuation === 'boolean' &&
      patch.includePunctuation !== settings.includePunctuation
    ) {
      resetSession(category, mode, patch.includePunctuation, customSentences, next.wordLevel);
    } else if (patch.wordLevel) {
      resetSession(
        category,
        mode,
        settings.includePunctuation,
        customSentences,
        patch.wordLevel
      );
    } else {
      blurActiveElement();
    }
  };

  const handleSelectCategory = (cat: CategoryId) => {
    const leavingWords = category === 'words' && cat !== 'words';
    const enteringWords = category !== 'words' && cat === 'words';
    const enteringCustom = category !== 'custom' && cat === 'custom';
    const leavingCustom = category === 'custom' && cat !== 'custom';
    if (enteringWords) {
      if (category !== 'custom') lastSentenceModeRef.current = mode;
      const nextMode = lastWordsModeRef.current ?? normalizeModeForCategory(cat, mode);
      resetSession(cat, nextMode, settings.includePunctuation, customSentences);
      return;
    }
    if (leavingWords) {
      lastWordsModeRef.current = mode;
      const nextMode =
        cat === 'custom'
          ? { type: 'all' as const }
          : (lastSentenceModeRef.current ?? normalizeModeForCategory(cat, mode));
      resetSession(cat, nextMode, settings.includePunctuation, customSentences);
      return;
    }
    if (enteringCustom) {
      lastSentenceModeRef.current = mode;
      resetSession(cat, { type: 'all' }, settings.includePunctuation, customSentences);
      return;
    }
    if (leavingCustom) {
      const nextMode = lastSentenceModeRef.current ?? normalizeModeForCategory(cat, mode);
      resetSession(cat, nextMode, settings.includePunctuation, customSentences);
      return;
    }
    resetSession(cat, mode, settings.includePunctuation, customSentences);
  };

  const handleSelectMode = (nextMode: SessionMode) => {
    if (category === 'words') lastWordsModeRef.current = nextMode;
    else if (category !== 'custom') lastSentenceModeRef.current = nextMode;
    resetSession(category, nextMode, settings.includePunctuation, customSentences);
  };

  const handleSelectCustomOrder = (order: 'sequential' | 'shuffled') => {
    setSettings((prev) => ({ ...prev, customOrder: order }));
    if (bookHydrationPendingRef.current) {
      //no book in memory yet: remember the choice so hydration applies it to the loaded book
      pendingBookOrderRef.current = order;
    } else if (bookRef.current) {
      const prevBook = bookRef.current;
      const updated: SavedBook = { ...prevBook, order };
      bookMutationRef.current += 1;
      bookRef.current = updated;
      savedBookRef.current = updated;
      setSavedBookInfo(describeBook(updated));
      void updateBookSettings(prevBook, order, prevBook.perSession);
    }
    resetSession('custom', mode, settings.includePunctuation, customSentences, settings.wordLevel, order);
  };

  const handleApplyCustomText = (raw: string, parsed: SentenceItem[]) => {
    bookMutationRef.current += 1;
    clearBookHydration();
    bookRef.current = null;
    saveCustomSource('text');
    setCustomRawText(raw);
    setCustomSentences(parsed);
    saveCustomText(raw);
    saveCustomSentences(parsed);
    setShowCustomModal(false);
    resetSession('custom', { type: 'all' }, settings.includePunctuation, parsed);
  };

  const handleApplyBook = (result: EpubImportResult, options: EpubImportOptions) => {
    const book = createBook(result.title, result.sentences, options.order, options.maxSentences);
    bookMutationRef.current += 1;
    clearBookHydration();
    //even if storage is blocked, this session still works in memory
    void saveBook(book);
    saveCustomSource('book');
    bookRef.current = book;
    savedBookRef.current = book;
    setSavedBookInfo(describeBook(book));
    setSettings((prev) => ({ ...prev, customOrder: options.order }));
    setShowCustomModal(false);
    resetSession('custom', { type: 'all' }, settings.includePunctuation, undefined, settings.wordLevel, options.order);
  };

  const handleContinueBook = async (
    startAt: number | null,
    drawSettings?: { order: SavedBook['order']; perSession: number }
  ) => {
    const mutation = ++bookMutationRef.current;
    clearBookHydration();
    let book = bookRef.current ?? savedBookRef.current ?? (await loadBook());
    if (!book || bookMutationRef.current !== mutation) return;
    if (startAt !== null) {
      book = { ...book, position: setBookPosition(startAt, book.sentences.length) };
    }
    if (drawSettings) {
      const prevBook = book;
      book = { ...prevBook, order: drawSettings.order, perSession: drawSettings.perSession };
      void updateBookSettings(prevBook, drawSettings.order, drawSettings.perSession);
      setSettings((prev) => ({ ...prev, customOrder: drawSettings.order }));
    }
    bookRef.current = book;
    savedBookRef.current = book;
    saveCustomSource('book');
    setSavedBookInfo(describeBook(book));
    setShowCustomModal(false);
    resetSession('custom', { type: 'all' }, settings.includePunctuation, undefined, settings.wordLevel, book.order);
  };

  const handleDeleteBook = () => {
    bookMutationRef.current += 1;
    clearBookHydration();
    void deleteBook();
    bookRef.current = null;
    savedBookRef.current = null;
    setSavedBookInfo(null);
    const cached = loadCustomSentences();
    const saved = loadCustomText();
    const textSentences = cached ?? (saved ? parseCustomText(saved) : []);
    setCustomSentences(textSentences);
    if (!cached) rebuildCustomReadings();
    if (category === 'custom') {
      if (textSentences.length > 0) {
        resetSession('custom', { type: 'all' }, settings.includePunctuation, textSentences);
      } else {
        resetSession(lastSentenceCategory, mode, settings.includePunctuation, textSentences);
      }
    }
  };

  const handleClearHistory = () => {
    clearHistory();
    setHistory([]);
    setBests({});
  };

  const handleRetrySentences = useCallback(
    (sentencesToRetry: SentenceItem[]) => {
      const valid = sentencesToRetry
        .filter((s) => normalizeKana(s.kana, settings.includePunctuation).length > 0)
        .slice(0, 30);
      if (valid.length === 0) return;

      const nextCategory: CategoryId =
        valid[0].category && valid[0].category !== 'words' ? valid[0].category : 'custom';
      const nextMode: SessionMode = { type: 'sentences', count: valid.length };

      //retry runs never use the book: lift the loading gate but let hydration still apply book state
      setBookHydrationPending(false);
      setShowHistoryModal(false);
      setCategory(nextCategory);
      if (SENTENCE_CATEGORIES.includes(nextCategory)) {
        setLastSentenceCategory(nextCategory);
      }
      setMode(nextMode);
      beginRun(valid, settings.includePunctuation, true);
    },
    [settings.includePunctuation, beginRun]
  );

  const handleSkipSentence = () => {
    const wordModeLines = getWordModeLineCount(mode);
    const allLineCount = mode.type === 'all' ? customSentences.length : null;
    if (
      (wordModeLines !== null && queueIndexRef.current >= wordModeLines - 1) ||
      (allLineCount !== null && queueIndexRef.current >= allLineCount - 1)
    ) {
      if (hasStarted) finishSession(countersRef.current);
      blurActiveElement();
      return;
    }
    recordBookProgress(engineStateRef.current.sentence);
    advanceSentence(settings.includePunctuation);
    blurActiveElement();
  };

  const elapsedSec = Math.max(elapsedMs / 1000, 0.5);
  const liveKpm = hasStarted ? Math.round((counters.correctKeystrokes / elapsedSec) * 60) : 0;
  const remainingSeconds =
    mode.type === 'time' ? Math.max(0, Math.ceil((mode.seconds * 1000 - elapsedMs) / 1000)) : 0;

  const nextSentence = queue[queueIndex + 1] ?? null;
  const isFlowMode = category === 'words';
  //drop completed flow lines in chunks of 20 to prevent scroll jitter
  const flowWindowStart = isFlowMode ? Math.max(0, Math.floor((queueIndex - 2) / 20) * 20) : 0;
  const flowPrevSentences = isFlowMode ? queue.slice(flowWindowStart, queueIndex) : [];
  const wordModeLines = getWordModeLineCount(mode);
  const flowUpcomingEnd =
    wordModeLines !== null ? Math.min(queueIndex + 4, wordModeLines) : queueIndex + 4;
  const flowUpcomingSentences = isFlowMode ? queue.slice(queueIndex + 1, flowUpcomingEnd) : [];

  let wordsCompleted = queueIndex * WORDS_PER_LINE;
  if (mode.type === 'words') {
    let kanaPos = 0;
    for (const word of engineState.sentence.kana.split('　')) {
      kanaPos += normalizeKana(word, settings.includePunctuation).length;
      if (engineState.isComplete || engineState.kanaIndex >= kanaPos) wordsCompleted++;
    }
    wordsCompleted = Math.min(wordsCompleted, mode.count);
  }
  const t = getUiCopy(settings.language);
  const focusActive =
    settings.focusMode &&
    isFocusActive &&
    !runResult &&
    !showCustomModal &&
    !showHistoryModal &&
    !showInfoModal &&
    !showChangelogModal &&
    !showDisplayPopover;

  return (
    <div className={`app-shell ${focusActive ? 'focus-active' : ''}`}>
      <Header
        category={category}
        mode={mode}
        settings={settings}
        isTypingActive={hasStarted && !runResult}
        isResultsShown={Boolean(runResult)}        isDisplayOpen={showDisplayPopover}
        profileLevel={
          profileStats.totalChars > 0 ? computeLevel(profileStats.totalChars).level : null
        }
        xpGain={lastXpGain}
        hasCustomSentences={customSentences.length > 0 || bookHydrationPending}
        customLineCount={customSentences.length}
        savedBook={savedBookInfo && bookRef.current ? savedBookInfo : null}
        lastSentenceCategory={lastSentenceCategory}
        onSetDisplayOpen={setShowDisplayPopover}
        onSelectCategory={handleSelectCategory}
        onSelectCustomOrder={handleSelectCustomOrder}
        onOpenCustomModal={() => {
          setShowDisplayPopover(false);
          setShowCustomModal(true);
        }}
        onSelectMode={handleSelectMode}
        onUpdateSettings={handleUpdateSettings}
        onOpenHistory={() => {
          setShowDisplayPopover(false);
          setShowHistoryModal(true);
        }}
        onOpenInfo={() => {
          setShowDisplayPopover(false);
          setShowInfoModal(true);
        }}
        onRestart={() => {
          if (!isHydratingBook) resetSession();
        }}
      />

      <main className="app-main">
        {runResult ? (
          <ResultsScreen
            result={runResult}
            isNewBest={isNewBest}
            source={lastSentenceSource}
            history={history}
            language={settings.language}
            onRestart={() => resetSession()}
            onRetry={retryRun}
            onRetrySentences={handleRetrySentences}
            onClearHistory={handleClearHistory}
          />
        ) : isHydratingBook && category === 'custom' ? (
          <section className="typing-stage" aria-busy="true">
            <div className="stage-card">
              <p className="editorial-empty" role="status">
                {settings.language === 'en' ? 'Loading saved book…' : '保存した本を読み込み中…'}
              </p>
            </div>
          </section>
        ) : (
          <TypingStage
            engineState={engineState}
            lineIndex={queueIndex}
            nextSentence={nextSentence}
            isFlowMode={isFlowMode}
            flowPrevSentences={flowPrevSentences}
            flowUpcomingSentences={flowUpcomingSentences}
            mode={mode}
            settings={settings}
            hasStarted={hasStarted}
            showOnboardingHint={showOnboardingHint}
            remainingSeconds={remainingSeconds}
            sentencesCompleted={counters.sentencesCompleted}
            allLineCount={customSentences.length}
            wordsCompleted={wordsCompleted}
            liveKpm={liveKpm}
            imeWarning={imeWarning}
            isModalOpen={
              showCustomModal ||
              showHistoryModal ||
              showInfoModal ||
              showChangelogModal ||
              showDisplayPopover
            }
            peekTrigger={peekTrigger}
            onDismissImeWarning={() => setImeWarning(false)}
            onSwitchToIme={() => handleUpdateSettings({ inputMode: 'ime' })}
            onTouchImeDetected={() => setImeWarning(true)}
            onImeStart={handleImeStart}
            onImeCommit={handleImeCommit}
            onRomajiKey={handleRomajiKey}
            onRomajiBackspace={handleRomajiBackspace}
            onSpacePeek={handleSpacePeek}
            onTouchKeyboardClosed={() => setIsFocusActive(false)}
            onTriggerPeek={handleSpacePeek}
            onRecordReveal={recordWordReveal}
            onRestart={() => resetSession()}
            onSkip={handleSkipSentence}
            onFinishEndless={() => finishSession(countersRef.current)}
          />
        )}
      </main>

      <footer className="app-footer">
        <div className="footer-shortcuts">
          <span className="footer-shortcut-item">
            <span className="kbd">
              {settings.inputMode === 'ime' ? 'Alt+Space' : 'Space'}
            </span>
            <span>{t.footerPeek}</span>
          </span>
        </div>
        <span className="footer-corpus-meta">
          <button
            type="button"
            className="footer-link"
            onClick={() => {
              setShowDisplayPopover(false);
              setShowChangelogModal(true);
            }}
          >
            <svg className="footer-link-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="8" cy="8" r="6.25" />
              <path d="M8 4.75V8l2.25 1.5" />
            </svg>
            <span>{t.footerChangelog}</span>
          </button>
          <a
            className="footer-link"
            href="https://github.com/Ronandt/sumiuchi"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg className="footer-link-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            <span>GitHub</span>
          </a>
          <a className="footer-link" href={`${import.meta.env.BASE_URL}privacy.html`}>
            <svg className="footer-link-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 1.75 3 3.75v3.75c0 3.1 2.1 5.65 5 6.75 2.9-1.1 5-3.65 5-6.75V3.75L8 1.75Z" />
            </svg>
            <span>Privacy</span>
          </a>
        </span>
      </footer>

      {customModal.mounted && (
        <CustomTextModal
          closing={customModal.closing}
          initialText={customRawText}
          initialTab={bookRef.current ? 'epub' : 'text'}
          savedBook={savedBookInfo}
          language={settings.language}
          mixCustomIntoAll={settings.mixCustomIntoAll}
          onToggleMixCustom={(enabled) => handleUpdateSettings({ mixCustomIntoAll: enabled })}
          onApply={handleApplyCustomText}
          onApplyBook={handleApplyBook}
          onContinueBook={handleContinueBook}
          getBookSentence={(i) => (bookRef.current ?? savedBookRef.current)?.sentences[i]?.t ?? null}
          onDeleteBook={handleDeleteBook}
          onClose={() => setShowCustomModal(false)}
        />
      )}

      {historyModal.mounted && (
        <HistoryModal
          closing={historyModal.closing}
          history={history}
          bests={bests}
          profileStats={profileStats}
          googleUser={googleUser}
          syncBusy={syncBusy}
          syncPaused={syncPaused}
          syncError={syncError}
          language={settings.language}
          onGoogleSync={handleGoogleSync}
          onGoogleSignOut={handleGoogleSignOut}
          onRetrySentences={handleRetrySentences}
          onClearHistory={handleClearHistory}
          onClose={() => setShowHistoryModal(false)}
        />
      )}

      {infoModal.mounted && (
        <InfoModal
          closing={infoModal.closing}
          language={settings.language}
          focusMode={settings.focusMode}
          onToggleFocusMode={() => handleUpdateSettings({ focusMode: !settings.focusMode })}
          onClose={() => setShowInfoModal(false)}
        />
      )}

      {changelogModal.mounted && (
        <ChangelogModal
          closing={changelogModal.closing}
          language={settings.language}
          onClose={() => setShowChangelogModal(false)}
        />
      )}
    </div>
  );
}
