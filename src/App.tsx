import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useExitTransition } from './utils/useExitTransition';
import type { EpubImportOptions, EpubImportResult } from './utils/epubImporter';
import type { CategoryId, RunResult, SentenceItem, SessionMode, UserSettings } from './types';
import { normalizeKana } from './engine/typingEngine';
import type { WordLevel } from './data/words';
import { loadSentencesForCategory } from './utils/packLoader';
import { Header, SENTENCE_CATEGORIES } from './components/Header';
import { TypingStage } from './components/TypingStage';
import { AppFooter } from './components/AppFooter';

const loadResultsScreen = () => import('./components/ResultsScreen').then((m) => ({ default: m.ResultsScreen }));
const loadCustomTextModal = () => import('./components/CustomTextModal').then((m) => ({ default: m.CustomTextModal }));
const loadHistoryModal = () => import('./components/HistoryModal').then((m) => ({ default: m.HistoryModal }));
const loadInfoModal = () => import('./components/InfoModal').then((m) => ({ default: m.InfoModal }));
const loadChangelogModal = () => import('./components/ChangelogModal').then((m) => ({ default: m.ChangelogModal }));

const ResultsScreen = lazy(loadResultsScreen);
const CustomTextModal = lazy(loadCustomTextModal);
const HistoryModal = lazy(loadHistoryModal);
const InfoModal = lazy(loadInfoModal);
const ChangelogModal = lazy(loadChangelogModal);
import {
  clearHistory,
  loadHistory,
  loadOnboarded,
  loadPersonalBests,
  saveRunResult,
  saveSettings,
  loadSettings,
  loadSessionPrefs,
  saveSessionPrefs,
  loadCustomText,
  type PersonalBestsMap,
} from './utils/storage';
import { getSavedCustomSourceHint, type SavedBook } from './utils/bookLibrary';
import { computeLevel } from './utils/profileStats';
import { useProfileSync } from './utils/useProfileSync';
import { useFocusMode } from './utils/useFocusMode';
import { playSessionComplete, setSoundVolume } from './utils/sound';
import {
  WORDS_PER_LINE,
  buildQueue,
  buildSentencePool,
  getWordModeLineCount,
  normalizeModeForCategory,
  preferMidLengthOpener,
} from './session/queue';
import { useCustomSource, type BookOrder, type SourceReady } from './session/useCustomSource';
import { useRunSession } from './session/useRunSession';
import { useGlobalKeys } from './session/useGlobalKeys';

const blurActiveElement = () => {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return;
  //on phones the hidden typing inputs are what hold the soft keyboard open: keep them focused across
  //Restart/Skip so the keyboard stays up for the next line instead of closing after every tap
  const isTouch = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
  if (isTouch && (el.classList.contains('touch-romaji-input') || el.classList.contains('ime-hidden-input'))) return;
  el.blur();
};

//saved category + mode, falling back to the last sentence category when custom has nothing to show
function bootSession() {
  const saved = loadSessionPrefs();
  const hasCustom = loadCustomText().trim().length > 0 || getSavedCustomSourceHint() === 'book';
  const category = saved.category === 'custom' && !hasCustom ? saved.lastSentenceCategory : saved.category;
  return { ...saved, category, mode: normalizeModeForCategory(category, saved.mode) };
}

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [boot] = useState(bootSession);
  const [category, setCategory] = useState<CategoryId>(boot.category);
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const [lastSentenceCategory, setLastSentenceCategory] = useState<CategoryId>(boot.lastSentenceCategory);
  const [mode, setMode] = useState<SessionMode>(boot.mode);
  //modes to restore when switching between sentence categories and words
  const lastModesRef = useRef<{ sentence: SessionMode | null; words: SessionMode | null }>({
    sentence: boot.category !== 'words' ? boot.mode : null,
    words: boot.category === 'words' ? boot.mode : null,
  });

  const [history, setHistory] = useState<RunResult[]>(() => loadHistory());
  const [bests, setBests] = useState<PersonalBestsMap>(() => loadPersonalBests());
  const [isNewBest, setIsNewBest] = useState(false);
  const profile = useProfileSync(setBests);

  const [showCustomModal, setShowCustomModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showChangelogModal, setShowChangelogModal] = useState(false);
  const [showDisplayPopover, setShowDisplayPopover] = useState(false);
  const [imeWarning, setImeWarning] = useState(false);
  const [showOnboardingHint, setShowOnboardingHint] = useState<boolean>(() => !loadOnboarded());
  const customModal = useExitTransition(showCustomModal);
  const historyModal = useExitTransition(showHistoryModal);
  const infoModal = useExitTransition(showInfoModal);
  const changelogModal = useExitTransition(showChangelogModal);
  const modalOpen = showCustomModal || showHistoryModal || showInfoModal || showChangelogModal;
  const overlayOpen = modalOpen || showDisplayPopover;
  const focus = useFocusMode(settings.focusMode, overlayOpen);

  //background loads (saved book, rebuilt readings) start a custom run synchronously in the same batch
  const onCustomReadyRef = useRef<(ready: SourceReady) => void>(() => {});
  const custom = useCustomSource((ready) => onCustomReadyRef.current(ready));
  const isHydratingBook = custom.hydrating && category === 'custom';

  const run = useRunSession(
    {
      settings,
      category,
      mode,
      customSentences: custom.sentences,
      customOrder: custom.hasActiveBook ? 'sequential' : settings.customOrder,
      drawBookContinuation: custom.drawBookContinuation,
      isBlocked: () => isHydratingBook,
      onLineComplete: custom.recordProgress,
      onTyping: focus.enter,
      onFinish: (result) => {
        const saved = saveRunResult(result, history);
        setHistory(saved.history);
        setBests(saved.bests);
        setIsNewBest(saved.isNewBest);
        profile.recordCompletedRun(result);
        focus.exit();
        if (settings.soundVolume !== 'off') playSessionComplete();
      },
      onRunReset: () => {
        setIsNewBest(false);
        focus.exit();
        if (loadOnboarded()) setShowOnboardingHint(false);
        blurActiveElement();
      },
    },
    () =>
      preferMidLengthOpener(
        boot.category,
        buildQueue(boot.category, custom.sentences, {
          includePunctuation: settings.includePunctuation,
          wordLevel: settings.wordLevel,
          wordTotal: boot.mode.type === 'words' ? boot.mode.count : undefined,
          mixCustomIntoAll: settings.mixCustomIntoAll,
          customOrder: settings.customOrder,
        })
      )
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.setAttribute('data-font', settings.fontFamily);
    document.documentElement.lang = settings.language;
    document.title = settings.language === 'ja' ? '墨打 | 日本語タイピング' : '墨打 Sumiuchi | Japanese Typing';
    saveSettings(settings);
  }, [settings]);

  useEffect(() => setSoundVolume(settings.soundVolume), [settings.soundVolume]);

  //retry runs borrow a category + line count, so they aren't saved as the user's pick
  useEffect(() => {
    if (run.isRetry()) return;
    saveSessionPrefs({ category, lastSentenceCategory, mode });
  }, [category, lastSentenceCategory, mode]);

  const resetSession = (
    nextCategory: CategoryId = category,
    nextMode: SessionMode = mode,
    {
      includePunctuation = settings.includePunctuation,
      customSentences = custom.sentences,
      wordLevel = settings.wordLevel,
      customOrder = settings.customOrder,
    }: {
      includePunctuation?: boolean;
      customSentences?: SentenceItem[];
      wordLevel?: WordLevel;
      customOrder?: UserSettings['customOrder'];
    } = {}
  ) => {
    //bank chars from aborted mid-run restarts without affecting run count/bests
    const aborted = run.abortedChars();
    if (aborted > 0) profile.recordAbortedChars(aborted);
    nextMode = normalizeModeForCategory(nextCategory, nextMode);
    const bookDraw = nextCategory === 'custom' ? custom.drawBookSession() : null;
    const sameCategory = nextCategory === category;
    const queue = buildQueue(nextCategory, bookDraw ?? customSentences, {
      includePunctuation,
      wordLevel,
      wordTotal: nextMode.type === 'words' ? nextMode.count : undefined,
      recentLevels: sameCategory ? run.recentLevels() : undefined,
      mixCustomIntoAll: settings.mixCustomIntoAll,
      customOrder: custom.isBookActive() ? 'sequential' : customOrder,
      loopShort: !custom.isBookActive(),
    });
    setCategory(nextCategory);
    if (SENTENCE_CATEGORIES.includes(nextCategory)) setLastSentenceCategory(nextCategory);
    setMode(nextMode);
    run.beginRun(queue, {
      includePunctuation,
      recentLevels: sameCategory ? [...run.recentLevels(), queue[0].difficulty].slice(-2) : [queue[0].difficulty],
    });
  };

  onCustomReadyRef.current = (ready) => {
    if (category !== 'custom' || !run.isIdle()) return;
    if (ready.sentences.length === 0) {
      resetSession(lastSentenceCategory);
      return;
    }
    run.beginRun(
      buildQueue('custom', ready.sentences, {
        includePunctuation: settings.includePunctuation,
        wordLevel: settings.wordLevel,
        mixCustomIntoAll: settings.mixCustomIntoAll,
        customOrder: ready.source === 'book' ? 'sequential' : settings.customOrder,
        loopShort: ready.source !== 'book',
      })
    );
  };

  //swap in the full pack once it loads, keeping the line on screen
  const isRetryQueue = run.isRetryQueue;
  useEffect(() => {
    if (isRetryQueue || category === 'custom' || category === 'words' || category === 'beginner') return;
    let alive = true;
    loadSentencesForCategory(category, custom.sentences).then((fullPool) => {
      if (!alive || run.isRetry() || fullPool.length === 0) return;
      const pool = buildSentencePool(
        category,
        fullPool,
        custom.sentences,
        settings.includePunctuation,
        settings.mixCustomIntoAll
      );
      if (pool.length > 0) run.replaceUpcoming(category, pool);
    });
    return () => {
      alive = false;
    };
  }, [category, custom.sentences, settings.includePunctuation, settings.mixCustomIntoAll, isRetryQueue]);

  useEffect(() => {
    const onCompositionStart = (e: CompositionEvent) => {
      if (settings.inputMode === 'ime') return;
      //android gboard fires compositionstart on english words; touch input notifies on non-ascii instead
      if ((e.target as HTMLElement | null)?.classList?.contains('touch-romaji-input')) return;
      if (modalOpen) return;
      setImeWarning(true);
    };
    window.addEventListener('compositionstart', onCompositionStart);
    return () => window.removeEventListener('compositionstart', onCompositionStart);
  }, [settings.inputMode, modalOpen]);

  const typeRomaji = (key: string) => {
    if (imeWarning && /^[\x20-\x7E]$/.test(key)) setImeWarning(false);
    run.typeRomaji(key);
  };

  const typeKana = (code: string, shiftKey: boolean, rawKey: string) => {
    if (imeWarning) setImeWarning(false);
    run.typeKana(code, shiftKey, rawKey);
  };

  //warm lazy modal chunks once idle so first-click opens feel instant without slowing initial paint
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    const warm = () => {
      void loadCustomTextModal();
      void loadHistoryModal();
      void loadInfoModal();
      void loadChangelogModal();
      void loadResultsScreen();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warm, { timeout: 300 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 150);
    return () => window.clearTimeout(id);
  }, []);

  const closeModals = () => {
    setShowCustomModal(false);
    setShowHistoryModal(false);
    setShowInfoModal(false);
    setShowChangelogModal(false);
  };

  const openOverlay = (open: (v: boolean) => void) => () => {
    setShowDisplayPopover(false);
    open(true);
  };

  useGlobalKeys({
    modalOpen,
    displayOpen: showDisplayPopover,
    blocked: isHydratingBook,
    showingResults: run.runResult !== null,
    isFinished: run.isFinished,
    msSinceFinish: run.msSinceFinish,
    canFinishEarly: run.canFinishEarly,
    inputMode: settings.inputMode,
    closeModals,
    closeDisplay: () => setShowDisplayPopover(false),
    restart: () => resetSession(),
    retry: run.retry,
    finishEarly: run.finishEarly,
    toggleAllFurigana: () =>
      setSettings((prev) => ({ ...prev, furigana: { ...prev.furigana, all: !prev.furigana.all } })),
    backspace: run.clearPending,
    peek: run.peek,
    imeDetected: () => setImeWarning(true),
    romaji: typeRomaji,
    kana: typeKana,
  });

  const handleUpdateSettings = (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (patch.inputMode && patch.inputMode !== settings.inputMode) {
      if (patch.inputMode === 'ime') setImeWarning(false);
      run.clearPending();
    }
    if (typeof patch.includePunctuation === 'boolean' && patch.includePunctuation !== settings.includePunctuation) {
      resetSession(category, mode, { includePunctuation: patch.includePunctuation, wordLevel: next.wordLevel });
    } else if (patch.wordLevel) {
      resetSession(category, mode, { wordLevel: patch.wordLevel });
    } else {
      blurActiveElement();
    }
  };

  const handleSelectCategory = (cat: CategoryId) => {
    const wasWords = category === 'words';
    const isWords = cat === 'words';
    const lastModes = lastModesRef.current;
    let nextMode = mode;
    if (isWords && !wasWords) {
      if (category !== 'custom') lastModes.sentence = mode;
      nextMode = lastModes.words ?? normalizeModeForCategory(cat, mode);
    } else if (wasWords && !isWords) {
      lastModes.words = mode;
      nextMode = cat === 'custom' ? { type: 'all' } : (lastModes.sentence ?? normalizeModeForCategory(cat, mode));
    } else if (cat === 'custom' && category !== 'custom') {
      lastModes.sentence = mode;
      nextMode = { type: 'all' };
    } else if (category === 'custom' && cat !== 'custom') {
      nextMode = lastModes.sentence ?? normalizeModeForCategory(cat, mode);
    }
    resetSession(cat, nextMode);
  };

  const handleSelectMode = (nextMode: SessionMode) => {
    if (category === 'words') lastModesRef.current.words = nextMode;
    else if (category !== 'custom') lastModesRef.current.sentence = nextMode;
    resetSession(category, nextMode);
  };

  const handleSelectCustomOrder = (order: BookOrder) => {
    setSettings((prev) => ({ ...prev, customOrder: order }));
    custom.setBookOrder(order);
    resetSession('custom', mode, { customOrder: order });
  };

  const startCustom = (customSentences?: SentenceItem[], customOrder?: BookOrder) => {
    setShowCustomModal(false);
    resetSession('custom', { type: 'all' }, { customSentences, customOrder });
  };

  const handleApplyCustomText = (raw: string, parsed: SentenceItem[]) => {
    custom.applyText(raw, parsed);
    startCustom(parsed);
  };

  const handleApplyBook = (result: EpubImportResult, options: EpubImportOptions, startAt = 0) => {
    custom.applyBook(result, options, startAt);
    setSettings((prev) => ({ ...prev, customOrder: options.order }));
    startCustom(undefined, options.order);
  };

  const handleContinueBook = async (
    startAt: number | null,
    drawSettings?: { order: SavedBook['order']; perSession: number },
    bookId?: string
  ) => {
    const book = await custom.continueBook(startAt, drawSettings, bookId);
    if (!book) return;
    if (drawSettings) setSettings((prev) => ({ ...prev, customOrder: drawSettings.order }));
    startCustom(undefined, book.order);
  };

  const handleDeleteBook = async (bookId?: string) => {
    const removed = await custom.removeBook(bookId);
    if (!removed || categoryRef.current !== 'custom') return;
    const { nextBook, fallbackText } = removed;
    if (nextBook) {
      resetSession('custom', { type: 'all' }, { customOrder: nextBook.order });
    } else if (!custom.isBookActive()) {
      if (fallbackText.length > 0) {
        resetSession('custom', { type: 'all' }, { customSentences: fallbackText });
      } else {
        resetSession(lastSentenceCategory, mode, { customSentences: fallbackText });
      }
    }
  };

  const handleClearHistory = () => {
    clearHistory();
    setHistory([]);
    setBests({});
  };

  const handleRetrySentences = (sentencesToRetry: SentenceItem[]) => {
    const valid = sentencesToRetry
      .filter((s) => normalizeKana(s.kana, settings.includePunctuation).length > 0)
      .slice(0, 30);
    if (valid.length === 0) return;
    const nextCategory: CategoryId = valid[0].category && valid[0].category !== 'words' ? valid[0].category : 'custom';
    custom.liftLoadingGate();
    setShowHistoryModal(false);
    setCategory(nextCategory);
    if (SENTENCE_CATEGORIES.includes(nextCategory)) setLastSentenceCategory(nextCategory);
    setMode({ type: 'sentences', count: valid.length });
    run.beginRun(valid, { isRetry: true });
  };

  const handleSkipSentence = () => {
    run.skip();
    blurActiveElement();
  };

  const { engineState, queue, queueIndex, counters, hasStarted, runResult, elapsedMs } = run;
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
  const flowUpcomingEnd = wordModeLines !== null ? Math.min(queueIndex + 4, wordModeLines) : queueIndex + 4;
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
  const focusActive = focus.active && !runResult;

  return (
    <div className={`app-shell ${focusActive ? 'focus-active' : ''} ${modalOpen ? 'is-modal-open' : ''}`}>
      <Header
        category={category}
        mode={mode}
        settings={settings}
        isTypingActive={hasStarted && !runResult}
        isResultsShown={Boolean(runResult)}
        isDisplayOpen={showDisplayPopover}
        profileLevel={profile.profileStats.totalChars > 0 ? computeLevel(profile.profileStats.totalChars).level : null}
        xpGain={profile.lastXpGain}
        hasCustomSentences={custom.sentences.length > 0 || custom.hydrating}
        customLineCount={custom.sentences.length}
        savedBook={custom.activeBookInfo}
        lastSentenceCategory={lastSentenceCategory}
        onSetDisplayOpen={setShowDisplayPopover}
        onSelectCategory={handleSelectCategory}
        onSelectCustomOrder={handleSelectCustomOrder}
        onOpenCustomModal={openOverlay(setShowCustomModal)}
        onSelectMode={handleSelectMode}
        onUpdateSettings={handleUpdateSettings}
        onOpenHistory={openOverlay(setShowHistoryModal)}
        onOpenInfo={openOverlay(setShowInfoModal)}
        onRestart={() => {
          if (!isHydratingBook) resetSession();
        }}
      />

      <main className="app-main">
        {runResult ? (
          <Suspense fallback={null}>
            <ResultsScreen
              result={runResult}
              isNewBest={isNewBest}
              source={run.lastSentenceSource}
              history={history}
              language={settings.language}
              onRestart={() => resetSession()}
              onRetry={run.retry}
              onRetrySentences={handleRetrySentences}
              onClearHistory={handleClearHistory}
            />
          </Suspense>
        ) : isHydratingBook ? (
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
            allLineCount={custom.sentences.length}
            wordsCompleted={wordsCompleted}
            liveKpm={liveKpm}
            imeWarning={imeWarning}
            isModalOpen={overlayOpen}
            peekTrigger={run.peekTrigger}
            onDismissImeWarning={() => setImeWarning(false)}
            onSwitchToIme={() => handleUpdateSettings({ inputMode: 'ime' })}
            onTouchImeDetected={() => setImeWarning(true)}
            onImeStart={run.imeStart}
            onImeCommit={run.imeCommit}
            onRomajiKey={typeRomaji}
            onRomajiBackspace={run.clearPending}
            onSpacePeek={run.peek}
            onTouchKeyboardClosed={focus.exit}
            onTriggerPeek={run.peek}
            onRecordReveal={run.recordReveal}
            onRestart={() => resetSession()}
            onSkip={handleSkipSentence}
            canFinishEarly={run.canFinishEarly}
            onFinishEarly={run.finishEarly}
          />
        )}
      </main>

      <AppFooter settings={settings} onOpenChangelog={openOverlay(setShowChangelogModal)} />

      <Suspense fallback={null}>
        {customModal.mounted && (
          <CustomTextModal
            closing={customModal.closing}
            initialText={custom.rawText}
            initialTab={custom.hasActiveBook ? 'epub' : 'text'}
            savedBook={custom.savedBookInfo}
            savedBooks={custom.savedBooks}
            language={settings.language}
            mixCustomIntoAll={settings.mixCustomIntoAll}
            onToggleMixCustom={(enabled) => handleUpdateSettings({ mixCustomIntoAll: enabled })}
            onApply={handleApplyCustomText}
            onApplyBook={handleApplyBook}
            onSaveBook={custom.saveBookToShelf}
            onUpdateBookDraw={custom.updateBookDraw}
            onContinueBook={handleContinueBook}
            getBookSentence={custom.getBookSentence}
            onDeleteBook={handleDeleteBook}
            onClose={() => setShowCustomModal(false)}
          />
        )}

        {historyModal.mounted && (
          <HistoryModal
            closing={historyModal.closing}
            history={history}
            bests={bests}
            profileStats={profile.profileStats}
            googleUser={profile.googleUser}
            syncBusy={profile.syncBusy}
            syncPaused={profile.syncPaused}
            syncError={profile.syncError}
            language={settings.language}
            onGoogleSync={profile.handleGoogleSync}
            onGoogleSignOut={profile.handleGoogleSignOut}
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
      </Suspense>
    </div>
  );
}
