import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { SentenceItem } from '../types';
import type { EpubImportOptions, EpubImportResult } from '../utils/epubImporter';
import { MAX_SAVED_BOOKS } from '../utils/bookLibrary';
import { getUiCopy, type UiLanguage } from '../utils/i18n';
import { getNextTabOnKeyDown, useModalFocusTrap } from '../utils/useModalFocusTrap';
import { CustomTextPanel } from './custom/CustomTextPanel';
import { EpubDrawControls, EpubFilterControls, OnOffToggle } from './custom/EpubControls';
import { EpubDropzone } from './custom/EpubDropzone';
import { SavedBookPanel, type SavedBookSummary } from './custom/SavedBookPanel';
import { useCustomTextDraft } from './custom/useCustomTextDraft';
import { useEpubImport } from './custom/useEpubImport';

export type { SavedBookSummary };

interface CustomTextModalProps {
  initialText: string;
  initialTab?: 'text' | 'epub';
  //previously imported book(s) if any
  savedBook?: SavedBookSummary | null;
  savedBooks?: SavedBookSummary[];
  language: UiLanguage;
  mixCustomIntoAll: boolean;
  onToggleMixCustom: (enabled: boolean) => void;
  onApply: (rawText: string, parsed: SentenceItem[]) => void;
  onApplyBook: (result: EpubImportResult, options: EpubImportOptions) => void;
  //startAt: 0-based sentence to resume from, or null to keep the saved bookmark
  onContinueBook: (
    startAt: number | null,
    drawSettings?: { order: 'sequential' | 'shuffled'; perSession: number },
    bookId?: string
  ) => void;
  //text of a saved-book sentence, for the start-line preview
  getBookSentence?: (index: number, bookId?: string) => string | null;
  onDeleteBook: (bookId?: string) => void;
  onClose: () => void;
  //true while closing fade plays
  closing?: boolean;
}

type CustomTab = 'text' | 'epub';
const CUSTOM_TABS: CustomTab[] = ['text', 'epub'];

export function CustomTextModal({
  initialText,
  initialTab = 'text',
  savedBook = null,
  savedBooks = [],
  language,
  mixCustomIntoAll,
  onToggleMixCustom,
  onApply,
  onApplyBook,
  onContinueBook,
  getBookSentence,
  onDeleteBook,
  onClose,
  closing = false,
}: CustomTextModalProps) {
  const t = getUiCopy(language);
  const isEn = language === 'en';

  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<CustomTab, HTMLButtonElement | null>>({ text: null, epub: null });
  const textFileInputRef = useRef<HTMLInputElement | null>(null);
  const trapTab = useModalFocusTrap(cardRef, bodyRef);
  const [tab, setTab] = useState<CustomTab>(initialTab);

  const [selectedBookId, setSelectedBookId] = useState<string | null>(savedBook?.id ?? null);
  const activeSavedBook =
    (selectedBookId ? savedBooks.find((b) => b.id === selectedBookId) : null) ??
    savedBook ??
    savedBooks[0] ??
    null;

  const draft = useCustomTextDraft(initialText, isEn, closing, onApply);
  const [epubOptions, setEpubOptions] = useState<EpubImportOptions>({
    order: activeSavedBook?.order ?? 'sequential',
    minLength: 15,
    maxLength: 75,
    maxSentences:
      activeSavedBook && Number.isInteger(activeSavedBook.perSession) && activeSavedBook.perSession >= 0
        ? activeSavedBook.perSession
        : 20,
    skipAteji: true,
  });
  const epub = useEpubImport(isEn, epubOptions);
  const [startInput, setStartInput] = useState(String((activeSavedBook?.position ?? 0) + 1));
  //sync when the selected book changes, finishes loading, or its bookmark moves while open
  useEffect(() => {
    if (!activeSavedBook) return;
    setStartInput(String(activeSavedBook.position + 1));
    setEpubOptions((prev) => ({
      ...prev,
      order: activeSavedBook.order,
      maxSentences:
        Number.isInteger(activeSavedBook.perSession) && activeSavedBook.perSession >= 0
          ? activeSavedBook.perSession
          : prev.maxSentences,
    }));
  }, [activeSavedBook?.id, activeSavedBook?.position]);

  //show the saved book until a new file is dropped
  const continuing = Boolean(activeSavedBook) && !epub.file;
  const drawSettings = { order: epubOptions.order, perSession: epubOptions.maxSentences };
  const drawControls = <EpubDrawControls options={epubOptions} setOptions={setEpubOptions} isEn={isEn} />;

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = getNextTabOnKeyDown(e.key, CUSTOM_TABS, tab);
    if (!next) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const handleStart = () => {
    if (tab === 'text') {
      void draft.start();
    } else if (epub.result && epub.result.sentences.length > 0) {
      onApplyBook(epub.result, epubOptions);
    }
  };

  const bookTotal = epub.result?.sentences.length ?? 0;
  const perSession = epubOptions.maxSentences > 0 ? Math.min(epubOptions.maxSentences, bookTotal) : bookTotal;
  const activeCount = tab === 'text' ? draft.preview.length : perSession;
  const busyLabel = tab === 'text' ? draft.stageLabel : null;

  return (
    <div
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card custom-modal-card" ref={cardRef} onKeyDown={trapTab}>
        <div className="modal-header">
          <h2 id="custom-modal-title" className="modal-title">
            {t.customTitle}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.btnClose}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-body" ref={bodyRef} tabIndex={-1}>
          <div className="modal-tabs" role="tablist" aria-label={t.customTitle} onKeyDown={onTabKeyDown}>
            {CUSTOM_TABS.map((id) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                id={`custom-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="custom-tabpanel"
                tabIndex={tab === id ? 0 : -1}
                className={`modal-tab-btn ${tab === id ? 'active' : ''}`}
                onClick={() => setTab(id)}
                data-custom-tab={id}
              >
                {id === 'text' ? (isEn ? 'Text' : 'テキスト') : isEn ? 'EPUB' : 'EPUB読込'}
              </button>
            ))}
          </div>

          <div id="custom-tabpanel" role="tabpanel" aria-labelledby={`custom-tab-${tab}`}>
            {tab === 'text' ? (
              <CustomTextPanel draft={draft} isEn={isEn} t={t} />
            ) : (
              <div className="epub-panel">
                {(savedBooks.length > 1 || (savedBooks.length === 1 && Boolean(epub.file))) && (
                  <div
                    className="epub-shelf"
                    role="group"
                    aria-label={isEn ? 'Saved books' : '保存した本'}
                    data-epub-shelf="true"
                  >
                    {savedBooks.map((b) => {
                      const active = continuing && b.id === activeSavedBook?.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={`epub-shelf-item ${active ? 'active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            if (epub.file) epub.clear();
                            setSelectedBookId(b.id);
                          }}
                        >
                          <span className="epub-shelf-title">{b.title}</span>
                          <span className="epub-shelf-pos">
                            {b.position}/{b.total}
                          </span>
                        </button>
                      );
                    })}
                    {epub.file && (
                      <button
                        type="button"
                        className="epub-shelf-item active"
                        aria-pressed={true}
                      >
                        <span className="epub-shelf-title">
                          + {epub.result?.title ?? epub.file.name.replace(/\.epub$/i, '')}
                        </span>
                        <span className="epub-shelf-pos">
                          {epub.result ? `0/${bookTotal}` : '…'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {continuing && activeSavedBook && (
                  <>
                    <SavedBookPanel
                      key={activeSavedBook.id}
                      book={activeSavedBook}
                      order={epubOptions.order}
                      startInput={startInput}
                      onStartInputChange={setStartInput}
                      isEn={isEn}
                      drawControls={drawControls}
                      getBookSentence={getBookSentence}
                      onContinue={(startAt) => onContinueBook(startAt, drawSettings, activeSavedBook.id)}
                      onDelete={() => onDeleteBook(activeSavedBook.id)}
                    />
                    <div className="epub-or-divider" aria-hidden="true">
                      <span>
                        {savedBooks.length >= MAX_SAVED_BOOKS
                          ? isEn
                            ? `or add another book (replaces oldest at ${MAX_SAVED_BOOKS})`
                            : `または別の本を追加（上限${MAX_SAVED_BOOKS}冊・古い本を上書き）`
                          : isEn
                            ? `or add another book (up to ${MAX_SAVED_BOOKS})`
                            : `または別の本を追加（最大${MAX_SAVED_BOOKS}冊）`}
                      </span>
                    </div>
                  </>
                )}

                <EpubDropzone file={epub.file} isEn={isEn} onPick={epub.pick} />

                <div className="epub-params">
                  {!continuing && drawControls}
                  <EpubFilterControls options={epubOptions} setOptions={setEpubOptions} isEn={isEn} t={t} />
                </div>

                {epub.stageLabel && (
                  <div className="epub-status" role="status">
                    {epub.stageLabel}
                  </div>
                )}

                {epub.error && (
                  <div className="epub-error" role="alert">
                    {epub.error}
                  </div>
                )}

                {epub.result && (
                  <div className="editorial-preview">
                    <div className="panel-subtitle">
                      {isEn
                        ? `“${epub.result.title}” · ${bookTotal} typeable sentences · ${
                            epubOptions.order === 'sequential'
                              ? 'read in order, remembers your place'
                              : 'a fresh random set each session'
                          }`
                        : `『${epub.result.title}』 · タイプ可能な文 ${bookTotal}文 · ${
                            epubOptions.order === 'sequential' ? '先頭から順に（続きを記憶）' : '毎回ランダムに出題'
                          }`}
                    </div>
                    <div className="editorial-list">
                      {epub.result.sentences.slice(0, 3).map((item) => (
                        <div key={item.id} className="editorial-preview-row">
                          <span className="editorial-preview-text">{item.text}</span>
                          <span className="editorial-preview-kana">{item.kana}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="custom-mix-row">
            <div className="custom-mix-copy">
              <span className="popover-label">{isEn ? 'Include in practice' : '通常モードに混ぜる'}</span>
              <span className="custom-mix-hint">
                {isEn
                  ? 'Blend your custom / EPUB lines into Mixed and matching categories'
                  : 'カスタム・EPUBの文を「ミックス」や該当レベル帯にも混ぜて出題'}
              </span>
            </div>
            <OnOffToggle
              label={isEn ? 'Include in practice' : '通常モードに混ぜる'}
              value={mixCustomIntoAll}
              onChange={onToggleMixCustom}
              t={t}
            />
          </div>
        </div>

        <div className="modal-footer">
          {tab === 'text' ? (
            <div className="custom-text-footer-left">
              <button type="button" className="quiet-action" onClick={draft.insertSample}>
                {t.customInsertSample}
              </button>
              <input
                ref={textFileInputRef}
                type="file"
                accept=".txt,.tsv,text/plain,text/tab-separated-values"
                hidden
                onChange={(e) => {
                  void draft.loadFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button type="button" className="quiet-action" onClick={() => textFileInputRef.current?.click()}>
                {isEn ? 'Load .txt / .tsv' : '.txt / .tsv 読込'}
              </button>
            </div>
          ) : (
            <span className="panel-subtitle">{epub.result ? `${epub.result.chaptersScanned} ch` : ''}</span>
          )}

          <div className="stage-action-buttons">
            <button type="button" className="quiet-action" onClick={onClose}>
              {t.customCancel}
            </button>
            {!(tab === 'epub' && continuing) && (
              <button
                type="button"
                className="editorial-btn-primary"
                disabled={activeCount === 0 || Boolean(epub.stageLabel) || Boolean(draft.stageLabel)}
                onClick={handleStart}
                data-custom-start="true"
              >
                {busyLabel ?? t.customStart(activeCount)}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
