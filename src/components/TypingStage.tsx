import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type {
  EngineState,
  SentenceItem,
  SessionMode,
  TextSegment,
  UserSettings,
} from '../types';
import { alignTextToKana, alignToActiveKana } from '../engine/textAlignment';
import { kanjiFillPercent } from '../engine/kanjiProgress';
import { isFuriganaOn, shouldShowFurigana } from '../engine/furigana';
import { DIGRAM_KANA_ROMAJI, SINGLE_KANA_ROMAJI } from '../engine/romajiTable';
import { getUiCopy } from '../utils/i18n';
import { useCoarsePointer } from '../utils/useCoarsePointer';
import { LiveKpm, RemainingSeconds } from './HudClock';
import { WORD_LEVEL_LV_RANGE } from '../data/words';
import { formatLevelRange } from '../data/sentences';

interface TypingStageProps {
  engineState: EngineState;
  lineIndex?: number;
  nextSentence: SentenceItem | null;
  //3-line upward-scrolling paragraph
  isFlowMode?: boolean;
  flowPrevSentences?: SentenceItem[];
  flowUpcomingSentences?: SentenceItem[];
  mode: SessionMode;
  settings: UserSettings;
  hasStarted: boolean;
  showOnboardingHint: boolean;
  clockRunning: boolean;
  getElapsedMs: () => number;
  sentencesCompleted: number;
  allLineCount?: number;
  wordsCompleted?: number;
  correctKeystrokes: number;
  imeWarning: boolean;
  isModalOpen: boolean;
  peekTrigger: number;
  onDismissImeWarning: () => void;
  onSwitchToIme: () => void;
  onTouchImeDetected: () => void;
  onImeStart: () => void;
  onImeCommit: (text: string) => void;
  //touch keyboard bridge (romaji mode on phones/tablets)
  onRomajiKey: (key: string) => void;
  onRomajiBackspace: () => void;
  onSpacePeek: () => void;
  //bring back chrome focus mode hid (no mouse to move)
  onTouchKeyboardClosed: () => void;
  onTriggerPeek: () => void;
  onRecordReveal?: (sentence: SentenceItem, segment: TextSegment) => void;
  onRestart: () => void;
  onSkip: () => void;
  canFinishEarly: boolean;
  onFinishEarly: () => void;
}

export function TypingStage({
  engineState,
  lineIndex = 0,
  nextSentence,
  isFlowMode = false,
  flowPrevSentences = [],
  flowUpcomingSentences = [],
  mode,
  settings,
  hasStarted,
  showOnboardingHint,
  clockRunning,
  getElapsedMs,
  sentencesCompleted,
  allLineCount,
  wordsCompleted = 0,
  correctKeystrokes,
  imeWarning,
  isModalOpen,
  peekTrigger,
  onDismissImeWarning,
  onSwitchToIme,
  onTouchImeDetected,
  onImeStart,
  onImeCommit,
  onRomajiKey,
  onRomajiBackspace,
  onSpacePeek,
  onTouchKeyboardClosed,
  onTriggerPeek,
  onRecordReveal,
  onRestart,
  onSkip,
  canFinishEarly,
  onFinishEarly,
}: TypingStageProps) {
  const t = getUiCopy(settings.language);
  //the flash is derived from errorKey so a mistype doesn't need a second render to show it
  const errorKey =
    engineState.lastErrorAt !== null
      ? `${engineState.sentence.id}:${engineState.mistypes}:${engineState.lastErrorAt}`
      : null;
  const [flashClearedKey, setFlashClearedKey] = useState<string | null>(null);
  const errorFlash = errorKey !== null && errorKey !== flashClearedKey;
  const isImeMode = settings.inputMode === 'ime';
  const isKanaMode = settings.inputMode === 'kana';
  const imeInputRef = useRef<HTMLInputElement | null>(null);
  const standardTextRef = useRef<HTMLParagraphElement | null>(null);
  const flowTextRef = useRef<HTMLParagraphElement | null>(null);
  const imeComposingRef = useRef(false);
  const [imeComposingText, setImeComposingText] = useState('');
  const imeComposingTextRef = useRef('');
  imeComposingTextRef.current = imeComposingText;
  //the reset effects run on the first key and every new line; skip the no-op update so it isn't an extra render
  const clearImeComposingText = () => {
    if (imeComposingTextRef.current !== '') setImeComposingText('');
  };

  //keep hidden IME input focused while typing (for focus mode)
  useEffect(() => {
    if (!isImeMode) {
      imeComposingRef.current = false;
      clearImeComposingText();
      return;
    }
    if (isModalOpen) {
      imeInputRef.current?.blur();
      return;
    }
    const timer = window.setTimeout(() => {
      imeInputRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isImeMode, isModalOpen, engineState.sentence.id, hasStarted]);

  useEffect(() => {
    imeComposingRef.current = false;
    clearImeComposingText();
    if (imeInputRef.current) {
      imeInputRef.current.value = '';
    }
  }, [engineState.sentence.id, hasStarted]);

  const isTouch = useCoarsePointer();
  const touchBridge = isTouch && settings.inputMode === 'romaji';
  const touchInputRef = useRef<HTMLInputElement | null>(null);
  const touchSeenRef = useRef('');
  const touchComposingRef = useRef(false);
  const [touchFocused, setTouchFocused] = useState(false);

  const TOUCH_SENTINEL = '\u200B';

  const resetTouchField = (el: HTMLInputElement) => {
    el.value = TOUCH_SENTINEL;
    try {
      el.setSelectionRange(1, 1);
    } catch {
    }
    touchSeenRef.current = '';
  };

  //the part of the page not covered by the soft keyboard, in layout-viewport coordinates
  const getVisibleArea = () => {
    const vv = window.visualViewport;
    const top = vv ? vv.offsetTop : 0;
    const height = vv ? vv.height : window.innerHeight;
    return { top, height, bottom: top + height };
  };

  const scrollPageBy = (delta: number) => {
    if (Math.abs(delta) < 4) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: delta, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  //how far to scroll so the current character sits a third of the way down the visible area,
  //or null if it is already comfortably visible (long passages otherwise run under the keyboard)
  const getCaretScrollDelta = (offset = 0): number | null => {
    const textEl = isFlowMode ? flowTextRef.current : standardTextRef.current;
    const currentEl = textEl?.querySelector<HTMLElement>('[data-seg-state="current"]');
    if (!currentEl) return null;
    const view = getVisibleArea();
    const rect = currentEl.getBoundingClientRect();
    const top = rect.top - offset;
    const bottom = rect.bottom - offset;
    //leave room under the caret line for the romaji buffer
    const margin = Math.min(96, view.height * 0.2);
    if (top >= view.top + 8 && bottom <= view.bottom - margin) return null;
    return rect.top - (view.top + view.height * 0.3);
  };

  const scrollStageAboveKeyboard = (el: HTMLElement | null) => {
    if (!el) return;
    window.setTimeout(() => {
      const stage = el.closest('.typing-stage');
      if (!stage) return;
      const view = getVisibleArea();
      //prefer showing the stage from its top; if the current character would then sit under the keyboard, follow it instead
      const stageDelta = stage.getBoundingClientRect().top - (view.top + 10);
      const caretDelta = getCaretScrollDelta(stageDelta);
      scrollPageBy(caretDelta ?? stageDelta);
    }, 300);
  };

  const focusTouchInput = () => {
    const el = touchInputRef.current;
    if (!el) return;
    if (!el.value) resetTouchField(el);
    el.focus({ preventScroll: true });
    scrollStageAboveKeyboard(el);
  };

  const syncTouchInput = (el: HTMLInputElement, isComposingEvent?: boolean) => {
    if (isComposingEvent === false) {
      touchComposingRef.current = false;
    }
    const hadSentinel = el.value.startsWith(TOUCH_SENTINEL);
    const prev = touchSeenRef.current;
    const next = el.value.replace(/\u200B/g, '');
    //recover immediately if backspace cleared the sentinel (even mid-composition / after ime switch)
    if (!hadSentinel && next === '') {
      touchComposingRef.current = false;
      onRomajiBackspace();
      resetTouchField(el);
      return;
    }
    //accept mobile jp flick / ime commits right inside romaji mode
    if (/[^\x00-\x7F]/.test(next)) {
      onTouchImeDetected();
      if (touchComposingRef.current) return;
      onImeStart();
      onImeCommit(next);
      resetTouchField(el);
      return;
    }
    if (!hadSentinel && prev === '' && next === '') {
      onRomajiBackspace();
    } else {
      let common = 0;
      while (common < prev.length && common < next.length && prev[common] === next[common]) {
        common++;
      }
      for (let i = common; i < prev.length; i++) onRomajiBackspace();
      for (const ch of next.slice(common)) {
        if (ch === ' ') onSpacePeek();
        else if (/^[\x21-\x7E]$/.test(ch)) onRomajiKey(ch.toLowerCase());
      }
    }
    touchSeenRef.current = next;
    if (!touchComposingRef.current) {
      resetTouchField(el);
    }
  };

  useEffect(() => {
    if (isModalOpen) touchInputRef.current?.blur();
  }, [isModalOpen]);

  useEffect(() => {
    touchComposingRef.current = false;
    if (touchInputRef.current) {
      resetTouchField(touchInputRef.current);
    }
  }, [engineState.sentence.id, hasStarted, settings.inputMode]);

  useEffect(() => {
    if (errorKey === null) return;
    const timer = window.setTimeout(() => setFlashClearedKey(errorKey), 240);
    return () => window.clearTimeout(timer);
  }, [errorKey]);

  const kanaChars = Array.from(engineState.normalizedKana);
  const progressPct =
    kanaChars.length > 0 ? Math.min(100, (engineState.kanaIndex / kanaChars.length) * 100) : 0;

  const textSegments = useMemo(
    () =>
      alignToActiveKana(
        engineState.sentence.text,
        engineState.sentence.kana,
        engineState.normalizedKana,
        settings.includePunctuation
      ),
    [
      engineState.sentence.id,
      engineState.sentence.text,
      engineState.normalizedKana,
      settings.includePunctuation,
    ]
  );

  const activeSegment = useMemo(
    () =>
      textSegments.find(
        (seg) =>
          seg.kanaEnd > seg.kanaStart &&
          engineState.kanaIndex >= seg.kanaStart &&
          engineState.kanaIndex < seg.kanaEnd
      ) ?? null,
    [textSegments, engineState.kanaIndex]
  );

  const showLiveBuffer = !settings.showRomaji || isImeMode || isKanaMode;
  const typedSegmentKana = activeSegment
    ? engineState.normalizedKana.slice(activeSegment.kanaStart, engineState.kanaIndex)
    : '';
  const activeSegmentKana = activeSegment
    ? engineState.normalizedKana.slice(activeSegment.kanaStart, activeSegment.kanaEnd)
    : '';
  const activeSegKey = activeSegment
    ? `${engineState.sentence.id}:${activeSegment.kanaStart}-${activeSegment.kanaEnd}`
    : '';

  const [peekedSegKey, setPeekedSegKey] = useState<string | null>(null);

  //mistypes since the last correct key. adjusted during render rather than in effects: effects that set
  //state on every keystroke doubled the renders and, under a burst of keys, tripped react's update-depth limit
  const progressKey = `${activeSegKey}|${engineState.kanaIndex}|${engineState.correctKeystrokes}`;
  const [mistypeRun, setMistypeRun] = useState({ progressKey, errorKey, count: 0 });
  let consecutiveMistypesOnSeg = mistypeRun.count;
  if (mistypeRun.progressKey !== progressKey || mistypeRun.errorKey !== errorKey) {
    const base = mistypeRun.progressKey === progressKey ? mistypeRun.count : 0;
    const newError = errorKey !== null && errorKey !== mistypeRun.errorKey;
    consecutiveMistypesOnSeg = newError ? base + 1 : base;
    if (consecutiveMistypesOnSeg !== mistypeRun.count || mistypeRun.errorKey !== errorKey) {
      setMistypeRun({ progressKey, errorKey, count: consecutiveMistypesOnSeg });
    }
  }

  useEffect(() => {
    setPeekedSegKey(null);
  }, [engineState.sentence.id, lineIndex]);

  useEffect(() => {
    if (peekTrigger === 0) {
      setPeekedSegKey(null);
      return;
    }
    if (activeSegKey) {
      setPeekedSegKey(activeSegKey);
    }
  }, [peekTrigger]);


  const isPeekingReading =
    (!settings.showKana || !settings.showRomaji) &&
    peekedSegKey !== null &&
    peekedSegKey === activeSegKey &&
    activeSegmentKana.length > 0;

  const isKanjiSegment = activeSegment?.kind === 'kanji';
  // Space on kanji -> furigana above; Space on kana -> romaji hint in input line
  const peekAsFurigana = isPeekingReading && isKanjiSegment;
  const showPeekInLine = isPeekingReading && !isKanjiSegment;
  const activeSegmentRomaji =
    DIGRAM_KANA_ROMAJI[activeSegmentKana]?.[0] ??
    SINGLE_KANA_ROMAJI[activeSegmentKana]?.[0] ??
    (engineState.pendingRomaji + engineState.remainingRomajiHint.slice(0, 3));

  const peekLabel = isKanjiSegment ? t.peekReadingLabel : t.peekInputLabel;
  const peekHintText = isKanjiSegment ? t.peekHintForReading : t.peekHintForInput;
  const peekValue = isKanjiSegment ? activeSegmentKana : activeSegmentRomaji;

  const showPeekHint =
    (!settings.showKana || !settings.showRomaji) &&
    !isPeekingReading &&
    activeSegment !== null &&
    consecutiveMistypesOnSeg >= 2;

  const isSingleSprint = mode.type === 'sentences' && mode.count === 1;

  const visibleMistypedKey = errorFlash && engineState.lastMistypedKey ? engineState.lastMistypedKey : null;

  const remainingHint = engineState.remainingRomajiHint;
  const nextRomajiChar = remainingHint.length > 0 ? remainingHint[0] : '';
  const restRomajiHint = remainingHint.length > 1 ? remainingHint.slice(1) : '';

  const isSpaceSegment = (seg: TextSegment) => seg.text.trim() === '';

  const renderSegment = (
    seg: TextSegment,
    key: string | number,
    stateClass: 'done' | 'current' | 'remaining',
    sentence: SentenceItem,
    segProgress?: number,
    isError = false,
    forceRuby = false,
    onTapKanji?: () => void
  ): ReactNode => {
    if (isFlowMode && isSpaceSegment(seg)) {
      // narrow breakable gap instead of full-width space
      return (
        <span key={key} className={`sentence-seg seg-space ${stateClass}`}>
          {' '}
        </span>
      );
    }

    const isPeeked = forceRuby && seg.kind === 'kanji' && Boolean(seg.reading);
    const showRuby = isPeeked || shouldShowFurigana(seg, sentence, settings.furigana);
    const tapProps =
      onTapKanji && seg.kind === 'kanji' && Boolean(seg.reading)
        ? {
            onClick: (e: React.MouseEvent) => {
              e.stopPropagation();
              onTapKanji();
            },
          }
        : {};

    const cls = ['sentence-seg', `kind-${seg.kind}`, stateClass, isError ? 'error' : '']
      .filter(Boolean)
      .join(' ');

    const segStyle =
      segProgress !== undefined
        ? ({ '--seg-progress': `${segProgress}%` } as CSSProperties)
        : undefined;
    const anchorProps = stateClass === 'current' ? { 'data-flow-anchor': 'true' } : {};

    if (showRuby) {
      return (
        <span
          key={key}
          className={`${cls} sentence-ruby ${isPeeked ? 'is-peek' : ''}`}
          data-seg-kind={seg.kind}
          data-seg-state={stateClass}
          data-seg-progress={segProgress}
          style={segStyle}
          {...anchorProps}
          {...tapProps}
        >
          <span className="sentence-ruby-base">{seg.text}</span>
          <span className="sentence-rt" aria-hidden="true">
            {seg.reading}
          </span>
        </span>
      );
    }

    return (
      <span
        key={key}
        className={cls}
        data-seg-kind={seg.kind}
        data-seg-state={stateClass}
        data-seg-progress={segProgress}
        style={segStyle}
        {...anchorProps}
        {...tapProps}
      >
        {seg.text}
      </span>
    );
  };

  const renderLiveSegments = () =>
    textSegments.map((seg, idx) => {
      const isZeroLength = seg.kanaStart === seg.kanaEnd;
      let stateClass: 'done' | 'current' | 'remaining' = 'remaining';

      if (isZeroLength) {
        const passed =
          engineState.isComplete ||
          (seg.kanaEnd > 0 ? engineState.kanaIndex >= seg.kanaEnd : engineState.kanaIndex > 0);
        stateClass = passed ? 'done' : 'remaining';
      } else if (engineState.kanaIndex >= seg.kanaEnd) {
        stateClass = 'done';
      } else if (engineState.kanaIndex >= seg.kanaStart && engineState.kanaIndex < seg.kanaEnd) {
        stateClass = 'current';
      }

      const isCurrentKanji = seg.kind === 'kanji' && stateClass === 'current';
      const segProgress = isCurrentKanji
        ? Math.round(
            ((engineState.kanaIndex - seg.kanaStart) / Math.max(1, seg.kanaEnd - seg.kanaStart)) *
              100
          )
        : undefined;

      const segKey = `${engineState.sentence.id}:${seg.kanaStart}-${seg.kanaEnd}`;
      const isSegPeeked =
        (peekAsFurigana && stateClass === 'current') ||
        (isTouch && peekedSegKey === segKey);

      return renderSegment(
        seg,
        idx,
        stateClass,
        engineState.sentence,
        segProgress,
        stateClass === 'current' && errorFlash,
        isSegPeeked,
        isTouch && seg.kind === 'kanji' && Boolean(seg.reading)
          ? () => {
              if (peekedSegKey !== segKey) {
                onRecordReveal?.(engineState.sentence, seg);
              }
              setPeekedSegKey((prev) => (prev === segKey ? null : segKey));
            }
          : undefined
      );
    });

  // cache alignment for surrounding non-active flow lines
  const segmentCacheRef = useRef<Map<string, TextSegment[]>>(new Map());
  const getSegments = (sentence: SentenceItem): TextSegment[] => {
    const key = `${sentence.id}|${settings.includePunctuation ? 1 : 0}|${sentence.text}`;
    const cache = segmentCacheRef.current;
    let segs = cache.get(key);
    if (!segs) {
      segs = alignTextToKana(sentence.text, sentence.kana, settings.includePunctuation);
      if (cache.size > 200) cache.clear();
      cache.set(key, segs);
    }
    return segs;
  };

  const renderStaticSegments = (sentence: SentenceItem, stateClass: 'done' | 'remaining') =>
    getSegments(sentence).map((seg, idx) =>
      renderSegment(seg, idx, stateClass, sentence)
    );

  // keep active line as the 2nd visible row in flow mode
  const glideRef = useRef<HTMLSpanElement | null>(null);
  const glideStateRef = useRef<{
    sentenceId: string;
    top: number;
    resizeTick: number;
    isFlowMode: boolean;
  } | null>(null);
  const flowFirstIdRef = useRef<string | null>(null);
  const [glideResizeTick, setGlideResizeTick] = useState(0);
  const flowFirstId = isFlowMode ? (flowPrevSentences[0]?.id ?? engineState.sentence.id) : null;

  useEffect(() => {
    const onResize = () => setGlideResizeTick((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => {
    const textEl = flowTextRef.current;
    if (!isFlowMode || !textEl) return;

    const lineHeight = parseFloat(getComputedStyle(textEl).lineHeight) || 1;
    const anchor =
      textEl.querySelector<HTMLElement>('[data-flow-anchor]') ??
      textEl.querySelector<HTMLElement>('.flow-line-current');
    let targetLine = 0;
    if (anchor) {
      const mid = anchor.offsetTop + anchor.offsetHeight / 2;
      targetLine = Math.max(0, Math.floor(mid / lineHeight) - 1);
    }
    const transform = `translateY(${-targetLine * lineHeight}px)`;

    //jump without animating when the rendered window shifts
    const windowChanged = flowFirstIdRef.current !== flowFirstId;
    flowFirstIdRef.current = flowFirstId;
    if (windowChanged) {
      textEl.style.transition = 'none';
      textEl.style.transform = transform;
      void textEl.offsetHeight;
      textEl.style.transition = '';
    } else {
      textEl.style.transform = transform;
    }
  }, [isFlowMode, flowFirstId, engineState, flowPrevSentences, flowUpcomingSentences, settings.furigana, settings.fontFamily, glideResizeTick]);

  const activeKanjiProgressPct = isKanjiSegment && activeSegment
    ? kanjiFillPercent(
        activeSegmentKana,
        engineState.kanaIndex - activeSegment.kanaStart,
        Array.from(activeSegment.text).length
      )
    : 0;

  useLayoutEffect(() => {
    const textEl = isFlowMode ? flowTextRef.current : standardTextRef.current;
    const glideEl = glideRef.current;
    if (!textEl || !glideEl) return;

    const currentEl = textEl.querySelector<HTMLElement>('[data-seg-state="current"]');
    if (!currentEl || engineState.isComplete) {
      glideEl.style.opacity = '0';
      return;
    }

    const measureEl = currentEl.querySelector<HTMLElement>('.sentence-ruby-base') ?? currentEl;
    const textRect = textEl.getBoundingClientRect();
    const elRect = measureEl.getBoundingClientRect();
    const x = elRect.left - textRect.left;
    const y = elRect.top - textRect.top;
    const w = elRect.width;
    const h = elRect.height;

    const prev = glideStateRef.current;
    const shouldSnap =
      !prev ||
      prev.sentenceId !== engineState.sentence.id ||
      Math.abs(y - prev.top) > 4 ||
      prev.resizeTick !== glideResizeTick ||
      prev.isFlowMode !== isFlowMode;

    glideStateRef.current = {
      sentenceId: engineState.sentence.id,
      top: y,
      resizeTick: glideResizeTick,
      isFlowMode,
    };

    const transform = `translate3d(${x}px, ${y}px, 0)`;
    if (shouldSnap) {
      glideEl.style.transition = 'none';
      glideEl.style.transform = transform;
      glideEl.style.width = `${w}px`;
      glideEl.style.height = `${h}px`;
      glideEl.style.opacity = '1';
      void glideEl.offsetHeight;
      glideEl.style.transition = '';
    } else {
      glideEl.style.opacity = '1';
      glideEl.style.transform = transform;
      glideEl.style.width = `${w}px`;
      glideEl.style.height = `${h}px`;
    }
  }, [
    isFlowMode,
    engineState.sentence.id,
    engineState.kanaIndex,
    engineState.isComplete,
    settings.furigana,
    settings.fontFamily,
    settings.includePunctuation,
    peekAsFurigana,
    glideResizeTick,
  ]);

  const isSoftKeyboardInputFocused = () => {
    const active = document.activeElement;
    return !!active && (active === touchInputRef.current || active === imeInputRef.current);
  };

  //browsers scroll a focused input back into view on every keystroke, so on touch devices the hidden
  //input rides along with the current character; otherwise it drags the page back to the stage top
  useLayoutEffect(() => {
    if (!isTouch) return;
    const textEl = isFlowMode ? flowTextRef.current : standardTextRef.current;
    const currentEl = textEl?.querySelector<HTMLElement>('[data-seg-state="current"]');
    for (const input of [touchInputRef.current, imeInputRef.current]) {
      if (!input) continue;
      const parent = input.offsetParent as HTMLElement | null;
      if (!currentEl || !parent) {
        input.style.top = '';
        continue;
      }
      input.style.top = `${currentEl.getBoundingClientRect().top - parent.getBoundingClientRect().top}px`;
    }
  }, [isTouch, isFlowMode, engineState.sentence.id, engineState.kanaIndex, settings.furigana, glideResizeTick]);

  //tapping Restart/Skip would otherwise blur the hidden input: the keyboard closes and the page reflows
  //mid-tap, which phones often treat as a cancelled tap. keeping focus also leaves the keyboard up for the next line
  const keepSoftKeyboardOpen = (e: React.MouseEvent) => {
    if (isSoftKeyboardInputFocused()) e.preventDefault();
  };

  //keep the current character above the soft keyboard as typing moves down a long passage
  useEffect(() => {
    if (!isTouch || !isSoftKeyboardInputFocused()) return;
    const delta = getCaretScrollDelta();
    if (delta !== null) scrollPageBy(delta);
  }, [isTouch, touchFocused, isFlowMode, engineState.sentence.id, engineState.kanaIndex]);

  //the keyboard opening (or switching to a taller layout) shrinks the visible area without any keystroke
  useEffect(() => {
    const vv = window.visualViewport;
    if (!isTouch || !vv) return;
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!isSoftKeyboardInputFocused()) return;
        const delta = getCaretScrollDelta();
        if (delta !== null) scrollPageBy(delta);
      });
    };
    vv.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener('resize', onResize);
    };
  }, [isTouch, isFlowMode]);

  const renderPrimaryCounter = () => {
    if (mode.type === 'time') {
      return (
        <div className="hud-timer" aria-live="off">
          <RemainingSeconds running={clockRunning} getElapsedMs={getElapsedMs} totalSeconds={mode.seconds} />
          <span className="hud-timer-unit">s</span>
        </div>
      );
    }
    if (mode.type === 'words') {
      return (
        <div className="hud-timer">
          {wordsCompleted}
          <span className="hud-timer-unit">
            / {mode.count} {t.hudWordsUnit}
          </span>
        </div>
      );
    }
    if (mode.type === 'all') {
      const total = Math.max(1, allLineCount ?? 1);
      const unit =
        settings.language === 'en' ? (total === 1 ? 'line' : 'lines') : t.hudSentencesUnit;
      return (
        <div className="hud-timer">
          {sentencesCompleted}
          <span className="hud-timer-unit">
            / {total} {unit}
          </span>
        </div>
      );
    }
    if (mode.type === 'sentences') {
      const unit =
        settings.language === 'en' ? (mode.count === 1 ? 'line' : 'lines') : t.hudSentencesUnit;
      return (
        <div className="hud-timer">
          {sentencesCompleted}
          <span className="hud-timer-unit">
            / {mode.count} {unit}
          </span>
        </div>
      );
    }
    return (
      <div className="hud-timer">
        {sentencesCompleted}
        <span className="hud-timer-unit">{t.hudSentencesUnit} · ∞</span>
      </div>
    );
  };

  return (
    <section
      className={`typing-stage ${isTouch && touchFocused ? 'is-touch-typing' : ''}`}
      aria-label="Typing stage"
      onClick={(e) => {
        if (isModalOpen) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button:not(.tap-to-type), a, input, textarea')) return;
        if (touchBridge) {
          focusTouchInput();
          return;
        }
        if (!isImeMode) return;
        const el = imeInputRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        if (isTouch) scrollStageAboveKeyboard(el);
      }}
    >
      {touchBridge && (
        <input
          ref={touchInputRef}
          type="text"
          className="touch-romaji-input"
          aria-label={t.tapToTypeLabel}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          onFocus={(e) => {
            if (!e.currentTarget.value) resetTouchField(e.currentTarget);
            setTouchFocused(true);
          }}
          onBlur={() => {
            setTouchFocused(false);
            onTouchKeyboardClosed();
          }}
          onCompositionStart={() => {
            touchComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            touchComposingRef.current = false;
            syncTouchInput(e.currentTarget, false);
          }}
          onInput={(e) =>
            syncTouchInput(e.currentTarget, (e.nativeEvent as InputEvent).isComposing)
          }
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && e.currentTarget.value.replace(/\u200B/g, '') === '') {
              e.preventDefault();
              touchComposingRef.current = false;
              onRomajiBackspace();
              resetTouchField(e.currentTarget);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      )}

      {imeWarning && !isImeMode && (
        <div className="ime-banner" role="alert">
          <span>
            {t.imeWarningLead}
            <strong>{t.imeWarningStrong}</strong>
            {t.imeWarningTail}
          </span>
          <div className="ime-banner-actions">
            <button
              type="button"
              className="ime-banner-switch"
              onClick={onSwitchToIme}
            >
              {t.btnSwitchToIme}
            </button>
            <button
              type="button"
              className="ime-banner-close"
              onClick={onDismissImeWarning}
            >
              {t.btnClose}
            </button>
          </div>
        </div>
      )}

      <div className="hud-bar">
        <div className="hud-primary">{renderPrimaryCounter()}</div>

        <div className="hud-metrics">
          {/*hidden (not removed) until the first key so the hud row keeps its height*/}
          <div className={`hud-stat ${hasStarted ? '' : 'is-idle'}`} aria-hidden={!hasStarted}>
            <span className="hud-stat-label">KPM</span>
            <span className="hud-stat-val">
              <LiveKpm running={clockRunning} getElapsedMs={getElapsedMs} correctKeystrokes={correctKeystrokes} />
            </span>
          </div>
        </div>
      </div>

      <div className={`stage-card ${errorFlash ? 'error-flash' : ''}`}>
        <div className="stage-meta">
          {isFlowMode ? (
            <span
              className={`meta-diff meta-diff-${WORD_LEVEL_LV_RANGE[settings.wordLevel][1]}`}
              data-word-level-label={settings.wordLevel}
            >
              {t.wordLevelLabels[settings.wordLevel]} · Lv.
              {formatLevelRange(WORD_LEVEL_LV_RANGE[settings.wordLevel])}
            </span>
          ) : (
            <span className={`meta-diff meta-diff-${engineState.sentence.difficulty}`}>
              {t.difficultyLabels[engineState.sentence.difficulty]}
            </span>
          )}
          {engineState.sentence.source && (
            <>
              <span className="meta-sep" aria-hidden="true">
                ·
              </span>
              <span className="meta-source">{engineState.sentence.source}</span>
            </>
          )}
        </div>

        {isFlowMode ? (
          <div className="flow-viewport" lang="ja">
            <p
              ref={flowTextRef}
              className={`sentence-text flow-text ${isFuriganaOn(settings.furigana) ? 'with-furigana' : ''}`}
            >
              <span
                ref={glideRef}
                className={`seg-glide-highlight ${isKanjiSegment ? 'is-kanji' : 'is-kana'} ${errorFlash ? 'is-error' : ''}`}
                aria-hidden="true"
              >
                {isKanjiSegment && (
                  <>
                    <span
                      className="seg-glide-fill"
                      style={{ width: `${activeKanjiProgressPct}%` }}
                    />
                    <span
                      className="seg-glide-underline"
                      style={{ width: `${activeKanjiProgressPct}%` }}
                    />
                  </>
                )}
              </span>
              {flowPrevSentences.map((sentence) => (
                <span key={sentence.id} className="flow-line">
                  {renderStaticSegments(sentence, 'done')}{' '}
                </span>
              ))}
              <span key={engineState.sentence.id} className="flow-line flow-line-current">
                {renderLiveSegments()}{' '}
              </span>
              {flowUpcomingSentences.map((sentence) => (
                <span key={sentence.id} className="flow-line">
                  {renderStaticSegments(sentence, 'remaining')}{' '}
                </span>
              ))}
            </p>
          </div>
        ) : (
          <p
            ref={standardTextRef}
            className={`sentence-text ${isFuriganaOn(settings.furigana) ? 'with-furigana' : ''}`}
            lang="ja"
          >
            <span
              ref={glideRef}
              className={`seg-glide-highlight ${isKanjiSegment ? 'is-kanji' : 'is-kana'} ${errorFlash ? 'is-error' : ''}`}
              aria-hidden="true"
            >
              {isKanjiSegment && (
                <>
                  <span
                    className="seg-glide-fill"
                    style={{ width: `${activeKanjiProgressPct}%` }}
                  />
                  <span
                    className="seg-glide-underline"
                    style={{ width: `${activeKanjiProgressPct}%` }}
                  />
                </>
              )}
            </span>
            {renderLiveSegments()}
          </p>
        )}

        {showLiveBuffer && (
          <div className="input-buffer" aria-label="入力中バッファ" aria-live="off">
            <span className="input-buffer-echo">
              <span className="input-buffer-prefix" aria-hidden="true">
                ›
              </span>
              <span className="input-buffer-content">
                {isImeMode && (
                  <input
                    ref={imeInputRef}
                    type="text"
                    className="ime-hidden-input"
                    aria-label="Japanese IME input"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    onFocus={(e) => {
                      if (isTouch) {
                        setTouchFocused(true);
                        scrollStageAboveKeyboard(e.currentTarget);
                      }
                    }}
                    onBlur={() => {
                      if (isTouch) {
                        setTouchFocused(false);
                        onTouchKeyboardClosed();
                      }
                    }}
                    onCompositionStart={() => {
                      imeComposingRef.current = true;
                      setImeComposingText('');
                      onImeStart();
                    }}
                    onCompositionUpdate={(e) => {
                      setImeComposingText(e.data || e.currentTarget.value);
                    }}
                    onCompositionEnd={(e) => {
                      imeComposingRef.current = false;
                      const committed = e.currentTarget.value || e.data;
                      e.currentTarget.value = '';
                      setImeComposingText('');
                      if (committed) {
                        onImeCommit(committed);
                      }
                    }}
                    onChange={(e) => {
                      if (imeComposingRef.current || (e.nativeEvent as InputEvent).isComposing) {
                        setImeComposingText(e.currentTarget.value);
                        return;
                      }
                      const val = e.currentTarget.value;
                      if (val) {
                        e.currentTarget.value = '';
                        setImeComposingText('');
                        onImeStart();
                        onImeCommit(val);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (imeComposingRef.current || e.nativeEvent.isComposing) return;
                      if (e.key === 'Tab' || e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        onRestart();
                        return;
                      }
                      if (e.altKey && (e.code === 'Space' || e.key === ' ')) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!settings.showKana || !settings.showRomaji) {
                          onTriggerPeek();
                        }
                      }
                    }}
                  />
                )}
                {typedSegmentKana && (
                  <span className="input-buffer-kana" lang="ja">
                    {typedSegmentKana}
                  </span>
                )}
                {isImeMode ? (
                  imeComposingText && (
                    <span className="input-buffer-ime-composing" lang="ja">
                      {imeComposingText}
                    </span>
                  )
                ) : (
                  engineState.pendingRomaji && (
                    <span className="input-buffer-romaji">{engineState.pendingRomaji}</span>
                  )
                )}
                {/* rekey per keystroke so blink resets to solid while typing */}
                <span
                  key={`${engineState.correctKeystrokes}:${engineState.lastErrorAt ?? 0}:${imeComposingText.length}`}
                  className="input-buffer-caret"
                  aria-hidden="true"
                />
                {visibleMistypedKey && (
                  <span className="input-buffer-error">{visibleMistypedKey}</span>
                )}
              </span>
            </span>
            {showPeekInLine ? (
              <span
                className={`input-buffer-peek ${!isKanjiSegment ? 'mono' : ''}`}
                lang={isKanjiSegment ? 'ja' : undefined}
                aria-label="現在の単語のヒント"
              >
                <span className="input-buffer-peek-label">{peekLabel}</span>
                {peekValue}
              </span>
            ) : (isImeMode || isTouch) && (!settings.showKana || !settings.showRomaji) && !isPeekingReading ? (
              <button
                type="button"
                className={`input-buffer-peek-btn ${showPeekHint ? 'is-nudge' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onTriggerPeek();
                }}
                aria-label="Alt+Space for reading hint"
              >
                <span className="kbd">Alt+Space</span>
                {peekHintText}
              </button>
            ) : (
              showPeekHint && (
                <span className="input-buffer-hint" aria-label="Press Space for hint">
                  <span className="kbd">Space</span>
                  {peekHintText}
                </span>
              )
            )}
          </div>
        )}

        {!showLiveBuffer && (showPeekInLine || showPeekHint) && (
          <div className="peek-reading-row" aria-label="Current word hint">
            {showPeekInLine ? (
              <span
                className={`input-buffer-peek ${!isKanjiSegment ? 'mono' : ''}`}
                lang={isKanjiSegment ? 'ja' : undefined}
              >
                <span className="input-buffer-peek-label">{peekLabel}</span>
                {peekValue}
              </span>
            ) : (
              <span className="input-buffer-hint">
                <span className="kbd">Space</span>
                {peekHintText}
              </span>
            )}
          </div>
        )}

        {settings.showEnglishHint && engineState.sentence.englishHint && (
          <p className="english-hint">{engineState.sentence.englishHint}</p>
        )}

        {settings.showKana && (
          <div className="kana-line" lang="ja" aria-label="かな読み">
            {kanaChars.map((ch, idx) => {
              let cls = 'kana-char remaining';
              if (idx < engineState.kanaIndex) {
                cls = 'kana-char done';
              } else if (idx === engineState.kanaIndex) {
                cls = errorFlash ? 'kana-char current error' : 'kana-char current';
              }
              return (
                <span key={idx} className={cls}>
                  {ch}
                </span>
              );
            })}
          </div>
        )}

        {settings.showRomaji && (
          <div className="romaji-line" aria-label="ローマ字ガイド">
            {engineState.completedRomaji && (
              <span className="romaji-done">{engineState.completedRomaji}</span>
            )}
            {engineState.pendingRomaji && (
              <span className="romaji-pending">{engineState.pendingRomaji}</span>
            )}
            {nextRomajiChar && <span className="romaji-next">{nextRomajiChar}</span>}
            {restRomajiHint && <span className="romaji-remaining">{restRomajiHint}</span>}
          </div>
        )}

        {isSingleSprint && (
          <div className="sprint-progress" aria-label="Single sentence sprint progress">
            <div className="sprint-progress-track">
              <div className="sprint-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="sprint-progress-meta">
              <span className="sprint-progress-pct">{Math.round(progressPct)}%</span>
              <span className="sprint-progress-count">
                {engineState.kanaIndex} / {kanaChars.length} {t.sprintKanaUnit}
              </span>
            </div>
          </div>
        )}

        {touchBridge && !touchFocused ? (
          <button type="button" className="stage-prompt tap-to-type" onClick={focusTouchInput}>
            <span className="stage-prompt-dot" aria-hidden="true" />
            <span>{hasStarted ? t.tapToResume : t.tapToType}</span>
          </button>
        ) : showOnboardingHint && !touchBridge && (
          <div className={`stage-prompt ${hasStarted ? 'is-hidden' : ''}`} aria-hidden={hasStarted}>
            <span className="stage-prompt-dot" aria-hidden="true" />
            <span>
              {isImeMode
                ? settings.strictIme
                  ? t.promptStartStrictIme
                  : t.promptStartIme
                : isKanaMode
                  ? t.promptStartKana
                  : t.promptStart}
            </span>
          </div>
        )}
      </div>

      <div className="stage-actions">
        <div className="stage-action-buttons">
          <button type="button" className="quiet-action" onMouseDown={keepSoftKeyboardOpen} onClick={onRestart}>
            <span>{t.btnRestart}</span>
            <span className="kbd-group">
              <span className="kbd">Tab</span>
            </span>
          </button>
          {(mode.type === 'endless' || (mode.type === 'all' && (allLineCount ?? 0) > 1)) && (
            <>
              <span className="stage-action-sep" aria-hidden="true">·</span>
              {/*visible up front so people know how to end*/}
              <button type="button" className="quiet-action" onMouseDown={keepSoftKeyboardOpen} onClick={onFinishEarly} disabled={!canFinishEarly}>
                <span>{t.btnFinishEndless}</span>
                <span className="kbd-group">
                  <span className="kbd">Shift+Enter</span>
                </span>
              </button>
            </>
          )}
          <span className="stage-action-sep" aria-hidden="true">·</span>
          <button type="button" className="quiet-action" onMouseDown={keepSoftKeyboardOpen} onClick={onSkip}>
            {t.btnSkip}
          </button>
        </div>
      </div>

      {!isSingleSprint && !isFlowMode && nextSentence && (
        <div className="next-preview" aria-label="次の文のプレビュー">
          <span className="next-preview-label">Next</span>
          <span className="next-preview-text" lang="ja">
            {nextSentence.text}
          </span>
        </div>
      )}
    </section>
  );
}
