import { memo, useEffect, useRef } from 'react';
import type { CategoryId, SessionMode, UserSettings } from '../types';
import { getUiCopy } from '../utils/i18n';
import { playKeyClick, setSoundVolume } from '../utils/sound';
import { BrandSeal } from './BrandSeal';
import { HistoryNavButton } from './HistoryNavButton';
import type { XpGain } from '../utils/profileStats';
import { useExitTransition } from '../utils/useExitTransition';
import {
  applyFuriganaOption,
  isFuriganaOptionActive,
  type FuriganaOption,
} from '../engine/furigana';
import { WORD_LEVEL_LV_RANGE } from '../data/words';
import { formatLevelRange, getCategoryLevelRange } from '../data/sentences';

interface HeaderProps {
  category: CategoryId;
  mode: SessionMode;
  settings: UserSettings;
  isTypingActive: boolean;
  //hides category/mode rows
  isResultsShown: boolean;
  isDisplayOpen: boolean;
  profileLevel: number | null;
  xpGain: XpGain | null;
  hasCustomSentences: boolean;
  customLineCount: number;
  savedBook?: { title: string; position: number; total: number } | null;
  lastSentenceCategory: CategoryId;
  onSetDisplayOpen: (open: boolean) => void;
  onSelectCategory: (cat: CategoryId) => void;
  onSelectCustomOrder: (order: 'sequential' | 'shuffled') => void;
  onOpenCustomModal: () => void;
  onSelectMode: (mode: SessionMode) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onOpenHistory: () => void;
  onOpenInfo: () => void;
  onRestart: () => void;
}

const TIME_OPTIONS: Array<15 | 30 | 60 | 120> = [15, 30, 60, 120];
const SENTENCE_OPTIONS: Array<1 | 5 | 10 | 20> = [1, 5, 10, 20];
const WORD_COUNT_OPTIONS: Array<10 | 25 | 50 | 100> = [10, 25, 50, 100];
const FURIGANA_OPTIONS: FuriganaOption[] = ['off', 'names', 'rare', 'all'];
export const SENTENCE_CATEGORIES: CategoryId[] = [
  'all',
  'beginner',
  'everyday',
  'popular',
  'literature',
  'advanced',
  'esoteric',
];
type ContentType = 'sentences' | 'words' | 'long' | 'custom';
const CONTENT_TYPES: ContentType[] = ['sentences', 'words', 'long', 'custom'];

export function getContentType(category: CategoryId): ContentType {
  if (category === 'words' || category === 'long' || category === 'custom') return category;
  return 'sentences';
}
const WORD_LEVEL_OPTIONS: Array<UserSettings['wordLevel']> = [
  'all',
  'beginner',
  'easy',
  'normal',
  'hard',
];

//memo'd: App re-renders on every keystroke, the header doesn't need to
export const Header = memo(function Header({
  category,
  mode,
  settings,
  isTypingActive,
  isResultsShown,
  isDisplayOpen,
  profileLevel,
  xpGain,
  hasCustomSentences,
  customLineCount,
  savedBook = null,
  lastSentenceCategory,
  onSetDisplayOpen,
  onSelectCategory,
  onSelectCustomOrder,
  onOpenCustomModal,
  onSelectMode,
  onUpdateSettings,
  onOpenHistory,
  onOpenInfo,
  onRestart,
}: HeaderProps) {
  const t = getUiCopy(settings.language);
  const contentType = getContentType(category);
  const displayPopover = useExitTransition(isDisplayOpen);
  const popoverWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDisplayOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverWrapRef.current && !popoverWrapRef.current.contains(e.target as Node)) {
        onSetDisplayOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [isDisplayOpen, onSetDisplayOpen]);

  //keep active item scrolled into view on mobile
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('.text-nav-row').forEach((row) => {
      if (row.scrollWidth <= row.clientWidth) return;
      const active = row.querySelector<HTMLElement>('.text-link.active');
      if (!active) return;
      const rowBox = row.getBoundingClientRect();
      const box = active.getBoundingClientRect();
      //28px matches the faded right edge on mobile
      if (box.left < rowBox.left || box.right > rowBox.right - 28) {
        row.scrollLeft += box.left - rowBox.left - 24;
      }
    });
  }, [category, mode, settings.wordLevel]);

  return (
    <header className="header">
      <div className="header-top">
        <button
          type="button"
          className="brand-wordmark"
          onClick={onRestart}
          title={t.brandTitleHint}
        >
          <span>{t.brandTitle}</span>
          <BrandSeal />
        </button>

        <div className="header-nav" role="toolbar" aria-label="Controls">
          <div className="popover-wrap" ref={popoverWrapRef}>
            <button
              type="button"
              className={`nav-action ${isDisplayOpen ? 'is-open' : ''}`}
              onClick={() => onSetDisplayOpen(!isDisplayOpen)}
              aria-expanded={isDisplayOpen}
              aria-haspopup="dialog"
              title={t.btnDisplayTitle}
              data-display-trigger="true"
            >
              {t.btnDisplay}
              <span className="nav-caret" aria-hidden="true">
                ▾
              </span>
            </button>

            {displayPopover.mounted && (
              <div
                className={`display-popover ${displayPopover.closing ? 'is-closing' : ''}`}
                role="dialog"
                aria-label={t.btnDisplayTitle}
                data-display-popover="true"
              >
                <div className="popover-row">
                  <span className="popover-label">{t.displayFurigana}</span>
                  <div className="popover-segments" role="group" aria-label={t.displayFurigana}>
                    {FURIGANA_OPTIONS.map((opt) => {
                      const active = isFuriganaOptionActive(settings.furigana, opt);
                      const isToggle = opt === 'names' || opt === 'rare';
                      return (
                        <button
                          key={opt}
                          type="button"
                          className={`popover-seg ${isToggle ? 'popover-seg-toggle' : ''} ${active ? 'active' : ''}`}
                          onClick={() =>
                            onUpdateSettings({ furigana: applyFuriganaOption(settings.furigana, opt) })
                          }
                          aria-pressed={active}
                          title={t.toggleFuriganaHints[opt]}
                          data-furigana-opt={opt}
                        >
                          {isToggle && (
                            <span className="popover-check" aria-hidden="true">
                              {active ? '✓' : '+'}
                            </span>
                          )}
                          {t.toggleFuriganaLabels[opt]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.displayFont}</span>
                  <div className="popover-segments" role="group" aria-label={t.displayFont}>
                    <button
                      type="button"
                      className={`popover-seg ${settings.fontFamily === 'serif' ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ fontFamily: 'serif' })}
                      aria-pressed={settings.fontFamily === 'serif'}
                      data-font-opt="serif"
                    >
                      {t.fontSerif}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.fontFamily === 'sans' ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ fontFamily: 'sans' })}
                      aria-pressed={settings.fontFamily === 'sans'}
                      data-font-opt="sans"
                    >
                      {t.fontSans}
                    </button>
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.displayInput}</span>
                  <div className="popover-segments" role="group" aria-label={t.displayInput}>
                    <button
                      type="button"
                      className={`popover-seg ${settings.inputMode === 'romaji' ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ inputMode: 'romaji' })}
                      aria-pressed={settings.inputMode === 'romaji'}
                      data-input-mode-opt="romaji"
                    >
                      {t.inputModeLabels.romaji}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.inputMode === 'kana' ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ inputMode: 'kana' })}
                      aria-pressed={settings.inputMode === 'kana'}
                      data-input-mode-opt="kana"
                    >
                      {t.inputModeLabels.kana}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.inputMode === 'ime' ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ inputMode: 'ime' })}
                      aria-pressed={settings.inputMode === 'ime'}
                      data-input-mode-opt="ime"
                    >
                      {t.inputModeLabels.ime}
                    </button>
                  </div>
                </div>

                {settings.inputMode === 'ime' && (
                  <div className="popover-row" title={t.toggleStrictImeTitle}>
                    <span className="popover-label">{t.toggleStrictIme}</span>
                    <div
                      className="popover-segments popover-segments-binary"
                      role="group"
                      aria-label={t.toggleStrictIme}
                      data-setting-toggle="strictIme"
                    >
                      <button
                        type="button"
                        className={`popover-seg ${!settings.strictIme ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ strictIme: false })}
                        aria-pressed={!settings.strictIme}
                      >
                        {t.stateOff}
                      </button>
                      <button
                        type="button"
                        className={`popover-seg ${settings.strictIme ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ strictIme: true })}
                        aria-pressed={settings.strictIme}
                      >
                        {t.stateOn}
                      </button>
                    </div>
                  </div>
                )}

                <div className="popover-divider" />

                <div className="popover-row">
                  <span className="popover-label">{t.toggleKana}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.toggleKana}
                    data-setting-toggle="showKana"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!settings.showKana ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showKana: false })}
                      aria-pressed={!settings.showKana}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.showKana ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showKana: true })}
                      aria-pressed={settings.showKana}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.toggleRomaji}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.toggleRomaji}
                    data-setting-toggle="showRomaji"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!settings.showRomaji ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showRomaji: false })}
                      aria-pressed={!settings.showRomaji}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.showRomaji ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showRomaji: true })}
                      aria-pressed={settings.showRomaji}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.togglePunct}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.togglePunct}
                    data-setting-toggle="includePunctuation"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!settings.includePunctuation ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ includePunctuation: false })}
                      aria-pressed={!settings.includePunctuation}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.includePunctuation ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ includePunctuation: true })}
                      aria-pressed={settings.includePunctuation}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.toggleEnglish}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.toggleEnglish}
                    data-setting-toggle="showEnglishHint"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!settings.showEnglishHint ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showEnglishHint: false })}
                      aria-pressed={!settings.showEnglishHint}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.showEnglishHint ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ showEnglishHint: true })}
                      aria-pressed={settings.showEnglishHint}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>

                <div className="popover-divider" />

                <div className="popover-row">
                  <span className="popover-label">{t.toggleSound}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.toggleSound}
                    data-setting-toggle="soundVolume"
                  >
                    {(['off', 'normal', 'loud'] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        className={`popover-seg ${settings.soundVolume === level ? 'active' : ''}`}
                        onClick={() => {
                          onUpdateSettings({ soundVolume: level });
                          //preview the new level right away
                          if (level !== 'off') {
                            setSoundVolume(level);
                            playKeyClick();
                          }
                        }}
                        aria-pressed={settings.soundVolume === level}
                      >
                        {level === 'off' ? t.stateOff : level === 'normal' ? t.soundNormal : t.soundLoud}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="popover-row">
                  <span className="popover-label">{t.infoFocusLabel}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={t.infoFocusLabel}
                    data-setting-toggle="focusMode"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!settings.focusMode ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ focusMode: false })}
                      aria-pressed={!settings.focusMode}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${settings.focusMode ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ focusMode: true })}
                      aria-pressed={settings.focusMode}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <HistoryNavButton
            label={t.btnHistory}
            title={t.btnHistoryTitle}
            level={profileLevel}
            levelUpLabel={t.xpLevelUp}
            xpGain={xpGain}
            onClick={onOpenHistory}
          />

          <button
            type="button"
            className="nav-action"
            onClick={onOpenInfo}
            title={t.btnInfoTitle}
            aria-label={t.btnInfoTitle}
          >
            {t.btnInfo}
          </button>

          <button
            type="button"
            className="nav-action nav-icon-btn"
            onClick={() =>
              onUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            title={settings.theme === 'dark' ? t.btnThemeToLight : t.btnThemeToDark}
            aria-label={settings.theme === 'dark' ? t.btnThemeToLight : t.btnThemeToDark}
            data-theme-toggle="true"
          >
            {settings.theme === 'dark' ? (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4.5" />
                <line x1="12" y1="2.5" x2="12" y2="5" />
                <line x1="12" y1="19" x2="12" y2="21.5" />
                <line x1="4.9" y1="4.9" x2="6.7" y2="6.7" />
                <line x1="17.3" y1="17.3" x2="19.1" y2="19.1" />
                <line x1="2.5" y1="12" x2="5" y2="12" />
                <line x1="19" y1="12" x2="21.5" y2="12" />
                <line x1="4.9" y1="19.1" x2="6.7" y2="17.3" />
                <line x1="17.3" y1="6.7" x2="19.1" y2="4.9" />
              </svg>
            ) : (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="nav-action"
            onClick={() =>
              onUpdateSettings({ language: settings.language === 'ja' ? 'en' : 'ja' })
            }
            title={t.btnLangTitle}
            aria-label={t.btnLangTitle}
          >
            {t.btnLangToggle}
          </button>
        </div>
      </div>

      {/* hide test options on results cuz it was too messy ui-wise */}
      {!isResultsShown && (
        <nav
          className={`controls-strip ${isTypingActive ? 'dimmed' : ''}`}
          aria-label="Category and mode selection"
        >
          <div
            className="text-nav-row text-nav-types"
            role="tablist"
            aria-label={t.navContentTypeAria}
            onKeyDown={(e) => {
              const idx = CONTENT_TYPES.indexOf(contentType);
              let next: ContentType | null = null;
              if (e.key === 'ArrowRight') next = CONTENT_TYPES[(idx + 1) % CONTENT_TYPES.length];
              else if (e.key === 'ArrowLeft')
                next = CONTENT_TYPES[(idx - 1 + CONTENT_TYPES.length) % CONTENT_TYPES.length];
              else if (e.key === 'Home') next = CONTENT_TYPES[0];
              else if (e.key === 'End') next = CONTENT_TYPES[CONTENT_TYPES.length - 1];
              if (!next) return;
              e.preventDefault();
              if (next === 'sentences') onSelectCategory(lastSentenceCategory);
              else if (next === 'custom' && !hasCustomSentences) onOpenCustomModal();
              else onSelectCategory(next);
              const nextBtn = e.currentTarget.querySelector<HTMLButtonElement>(
                `button[data-content-type="${next}"]`
              );
              nextBtn?.focus();
            }}
          >
            {CONTENT_TYPES.map((type) => {
              const isActive = contentType === type;
              const onClick = () => {
                if (type === 'sentences') {
                  if (!isActive) onSelectCategory(lastSentenceCategory);
                } else if (type === 'custom' && !hasCustomSentences) {
                  onOpenCustomModal();
                } else {
                  onSelectCategory(type);
                }
              };
              return (
                <span key={type} className="text-nav-item-wrap">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className={`text-link ${isActive ? 'active' : ''}`}
                    onClick={onClick}
                    title={type === 'sentences' ? undefined : t.categoryDescriptions[type]}
                    data-content-type={type}
                  >
                    {t.contentTypeLabels[type]}
                  </button>
                </span>
              );
            })}
          </div>
  
          {(contentType === 'sentences' || contentType === 'words' || contentType === 'custom') && (
            <div
              className="text-nav-row text-nav-sub"
              role="group"
              aria-label={
                contentType === 'words'
                  ? t.navWordLevelAria
                  : contentType === 'custom'
                    ? t.navCustomAria
                    : t.navCategoryAria
              }
            >
              {contentType === 'sentences' &&
                SENTENCE_CATEGORIES.map((catId) => (
                  <button
                    key={catId}
                    type="button"
                    aria-pressed={category === catId}
                    className={`text-link ${category === catId ? 'active' : ''}`}
                    onClick={() => onSelectCategory(catId)}
                    title={t.categoryDescriptions[catId]}
                    data-category={catId}
                  >
                    {t.categoryLabels[catId]}
                    <span className="text-link-range">
                      {formatLevelRange(
                        catId === 'literature' ? [3, 3] : getCategoryLevelRange(catId)
                      )}
                    </span>
                  </button>
                ))}
  
              {contentType === 'words' &&
                WORD_LEVEL_OPTIONS.map((lvl) => (
                  <button
                    key={`lv-${lvl}`}
                    type="button"
                    aria-pressed={settings.wordLevel === lvl}
                    className={`text-link ${settings.wordLevel === lvl ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ wordLevel: lvl })}
                    data-word-level={lvl}
                  >
                    {t.wordLevelLabels[lvl]}
                    <span className="text-link-range">{formatLevelRange(WORD_LEVEL_LV_RANGE[lvl])}</span>
                  </button>
                ))}

              {contentType === 'custom' && (
                <>
                  <button
                    type="button"
                    aria-pressed={settings.customOrder === 'sequential'}
                    className={`text-link ${settings.customOrder === 'sequential' ? 'active' : ''}`}
                    onClick={() => onSelectCustomOrder('sequential')}
                    data-custom-order="sequential"
                  >
                    {t.customOrderSequential}
                  </button>
                  <button
                    type="button"
                    aria-pressed={settings.customOrder === 'shuffled'}
                    className={`text-link ${settings.customOrder === 'shuffled' ? 'active' : ''}`}
                    onClick={() => onSelectCustomOrder('shuffled')}
                    data-custom-order="shuffled"
                  >
                    {t.customOrderShuffled}
                  </button>
                  <span className="text-nav-sep" aria-hidden="true">
                    ·
                  </span>
                  {savedBook ? (
                    <button
                      type="button"
                      className="text-link nav-book"
                      onClick={onOpenCustomModal}
                      title={`${savedBook.title} · ${t.btnCustomEditTitle}`}
                      data-custom-edit="true"
                    >
                      <span className="nav-book-title">『{savedBook.title}』</span>
                      <span className="nav-book-meta">
                        {savedBook.position}/{savedBook.total}
                      </span>
                      <span className="nav-book-edit">{t.customEditBook}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="text-link"
                      onClick={onOpenCustomModal}
                      title={t.btnCustomEditTitle}
                      data-custom-edit="true"
                    >
                      {t.customEditSource}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
  
          <div className="text-nav-row text-nav-modes" role="group" aria-label="Mode selection">
            {category === 'custom' && (
              <>
                <button
                  type="button"
                  aria-pressed={mode.type === 'all'}
                  className={`text-link ${mode.type === 'all' ? 'active' : ''}`}
                  onClick={() => onSelectMode({ type: 'all' })}
                  data-mode-all="true"
                >
                  {t.modeAll(customLineCount)}
                </button>
                <span className="text-nav-sep" aria-hidden="true">
                  ·
                </span>
              </>
            )}

            {TIME_OPTIONS.map((sec) => {
              const active = mode.type === 'time' && mode.seconds === sec;
              return (
                <button
                  key={`t-${sec}`}
                  type="button"
                  aria-pressed={active}
                  className={`text-link nav-mono ${active ? 'active' : ''}`}
                  onClick={() => onSelectMode({ type: 'time', seconds: sec })}
                >
                  {sec}s
                </button>
              );
            })}
  
            {category !== 'custom' && (
              <>
                <span className="text-nav-sep" aria-hidden="true">
                  ·
                </span>
  
                {category === 'words' &&
                  WORD_COUNT_OPTIONS.map((cnt) => {
                    const active = mode.type === 'words' && mode.count === cnt;
                    return (
                      <button
                        key={`w-${cnt}`}
                        type="button"
                        aria-pressed={active}
                        className={`text-link ${active ? 'active' : ''}`}
                        onClick={() => onSelectMode({ type: 'words', count: cnt })}
                      >
                        {t.wordUnit(cnt)}
                      </button>
                    );
                  })}
  
                {category !== 'words' && SENTENCE_OPTIONS.map((cnt) => {
                  const active = mode.type === 'sentences' && mode.count === cnt;
                  return (
                    <button
                      key={`s-${cnt}`}
                      type="button"
                      aria-pressed={active}
                      className={`text-link ${active ? 'active' : ''}`}
                      onClick={() => onSelectMode({ type: 'sentences', count: cnt })}
                    >
                      {t.sentenceUnit(cnt)}
                    </button>
                  );
                })}
              </>
            )}
  
            <span className="text-nav-sep" aria-hidden="true">
              ·
            </span>
  
            <button
              type="button"
              aria-pressed={mode.type === 'endless'}
              className={`text-link ${mode.type === 'endless' ? 'active' : ''}`}
              onClick={() => onSelectMode({ type: 'endless' })}
            >
              {t.modeEndless}
            </button>
          </div>
        </nav>
      )}
    </header>
  );
});
