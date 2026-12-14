import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { SentenceItem } from '../types';
import type { EpubImportOptions, EpubImportResult } from '../utils/epubImporter';
import { MAX_SAVED_BOOKS } from '../utils/bookLibrary';
import { getUiCopy, type UiLanguage } from '../utils/i18n';
import { getNextTabOnKeyDown, useModalFocusTrap } from '../utils/useModalFocusTrap';
import { CustomTextPanel } from './custom/CustomTextPanel';
import { EpubDrawControls, EpubFilterControls, OnOffToggle } from './custom/EpubControls';
import { EpubDropzone } from './custom/EpubDropzone';
import { BookPositionPicker, SavedBookPanel, type SavedBookSummary } from './custom/SavedBookPanel';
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
  onApplyBook: (result: EpubImportResult, options: EpubImportOptions, startAt?: number) => void;
  //auto-saves a newly parsed book to the shelf without starting a run (skipped when shelf is full)
  onSaveBook?: (result: EpubImportResult, options: EpubImportOptions, startAt?: number, existingId?: string) => { id?: string };
  //persists order / perSession immediately when toggled on a saved shelf book
  onUpdateBookDraw?: (bookId: string, draw: { order: 'sequential' | 'shuffled'; perSession: number }) => void;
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
  savedBooks: savedBooksProp,
  language,
  mixCustomIntoAll,
  onToggleMixCustom,
  onApply,
  onApplyBook,
  onSaveBook,
  onUpdateBookDraw,
  onContinueBook,
  getBookSentence,
  onDeleteBook,
  onClose,
  closing = false,
}: Readonly<CustomTextModalProps>) {
  const t = getUiCopy(language);
  const isEn = language === 'en';
  const [tab, setTab] = useState<CustomTab>(initialTab);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<CustomTab, HTMLButtonElement | null>>({ text: null, epub: null });
  const textFileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [panelDragging, setPanelDragging] = useState(false);

  const trapTab = useModalFocusTrap(cardRef, bodyRef);

  const savedBooks = savedBooksProp && savedBooksProp.length > 0 ? savedBooksProp : savedBook ? [savedBook] : [];
  const [selectedBookId, setSelectedBookId] = useState<string | null>(savedBook?.id ?? null);
  const activeSavedBook =
    (selectedBookId ? savedBooks.find((b) => b.id === selectedBookId) : null) ??
    savedBook ??
    savedBooks[0] ??
    null;

  //true when the user clicked "+ Add" or "Change file" to show the dropzone while saved books exist
  const [addingBook, setAddingBook] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  //tracks the shelf ID of a newly dropped file that was auto-saved (so filter tweaks update it in place)
  const autoSavedRef = useRef<{ file: File; id: string } | null>(null);
  const [autoSavedId, setAutoSavedId] = useState<string | null>(null);

  const draft = useCustomTextDraft(initialText, isEn, closing, onApply, tab === 'text');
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
  const [importStartInput, setImportStartInput] = useState('1');

  //reset import start sentence & filter disclosure whenever a different file is dropped
  useEffect(() => {
    setImportStartInput('1');
    setFiltersOpen(false);
    if (autoSavedRef.current && autoSavedRef.current.file !== epub.file) {
      autoSavedRef.current = null;
      setAutoSavedId(null);
    }
    if (epub.file) setAddingBook(false);
  }, [epub.file]);

  const onSaveBookRef = useRef(onSaveBook);
  onSaveBookRef.current = onSaveBook;
  const savedBooksRef = useRef(savedBooks);
  savedBooksRef.current = savedBooks;

  //auto-save parsed book to shelf when < 5 books (or updating an existing title) so closing doesn't lose it
  useEffect(() => {
    if (!epub.file || !epub.result || !onSaveBookRef.current) return;
    const sameFile = autoSavedRef.current?.file === epub.file;
    const existingId = sameFile ? autoSavedRef.current?.id : undefined;
    const shelf = savedBooksRef.current;
    const alreadyOnShelf = Boolean(existingId) || shelf.some((b) => b.title === epub.result!.title);
    if (!alreadyOnShelf && shelf.length >= MAX_SAVED_BOOKS) return;
    const startAt = epubOptions.order === 'sequential' ? importStartIndex : 0;
    const saved = onSaveBookRef.current(epub.result, epubOptions, startAt, existingId);
    if (saved.id) {
      autoSavedRef.current = { file: epub.file, id: saved.id };
      setAutoSavedId(saved.id);
      setSelectedBookId(saved.id);
    }
  }, [epub.file, epub.result]);

  //if all saved books are removed, exit addingBook mode cleanly
  useEffect(() => {
    if (savedBooks.length === 0) setAddingBook(false);
  }, [savedBooks.length]);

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

  const bookTotal = epub.result?.sentences.length ?? 0;

  //clamp importStartInput when live length/ateji filtering shrinks bookTotal
  useEffect(() => {
    if (bookTotal <= 0) return;
    setImportStartInput((prev) => {
      const n = Number(prev);
      return Number.isInteger(n) && n > bookTotal ? String(bookTotal) : prev;
    });
  }, [bookTotal]);

  const parsedImportStart = Number(importStartInput);
  const importStartIndex =
    Number.isInteger(parsedImportStart) && parsedImportStart >= 1 && bookTotal > 0
      ? Math.min(parsedImportStart, bookTotal) - 1
      : 0;

  const savedTotal = activeSavedBook?.total ?? 0;
  const savedPos = activeSavedBook?.position ?? 0;
  const parsedSavedStart = Number(startInput);
  const savedStartIndex =
    Number.isInteger(parsedSavedStart) && parsedSavedStart >= 1 && savedTotal > 0
      ? Math.min(parsedSavedStart, savedTotal) - 1
      : savedPos;
  const savedStartMoved = epubOptions.order === 'sequential' && savedStartIndex !== savedPos;

  //3 mutually exclusive EPUB views: saved book, parsed new-book sheet, or dropzone/parsing
  const continuing = Boolean(activeSavedBook) && !epub.file && !addingBook;
  const showingNewBook = Boolean(epub.file) && Boolean(epub.result);
  const drawSettings = { order: epubOptions.order, perSession: epubOptions.maxSentences };
  const updateDrawOptions: typeof setEpubOptions = (updater) => {
    const next = typeof updater === 'function' ? updater(epubOptions) : updater;
    setEpubOptions(next);
    const targetId = continuing ? activeSavedBook?.id : autoSavedId;
    if (targetId && (next.order !== epubOptions.order || next.maxSentences !== epubOptions.maxSentences)) {
      onUpdateBookDraw?.(targetId, { order: next.order, perSession: next.maxSentences });
    }
  };

  const drawControls = (
    <EpubDrawControls
      key={continuing ? (activeSavedBook?.id ?? 'saved') : 'import'}
      options={epubOptions}
      setOptions={updateDrawOptions}
      isEn={isEn}
    />
  );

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
      const startAt = epubOptions.order === 'sequential' ? importStartIndex : 0;
      onApplyBook(epub.result, epubOptions, startAt);
    }
  };

  const handlePanelDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setPanelDragging(true);
  };

  const handlePanelDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handlePanelDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setPanelDragging(false);
  };

  const handlePanelDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setPanelDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) epub.pick(dropped);
  };

  const perSession = epubOptions.maxSentences > 0 ? Math.min(epubOptions.maxSentences, bookTotal) : bookTotal;
  const activeCount = tab === 'text' ? draft.preview.length : perSession;
  const busyLabel = tab === 'text' ? draft.stageLabel : null;
  const shelfFull = savedBooks.length >= MAX_SAVED_BOOKS;
  const showShelf = savedBooks.length > 0;
  const filterSummary = isEn
    ? `Extraction filters · ${epubOptions.minLength}–${epubOptions.maxLength} chars, ${epubOptions.skipAteji ? 'skip ateji' : 'keep ateji'}`
    : `抽出フィルタ · ${epubOptions.minLength}〜${epubOptions.maxLength}文字・${epubOptions.skipAteji ? '当て字除外' : '当て字含む'}`;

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
              <div
                className={`epub-panel ${panelDragging ? 'is-panel-dragging' : ''}`}
                onDragEnter={handlePanelDragEnter}
                onDragOver={handlePanelDragOver}
                onDragLeave={handlePanelDragLeave}
                onDrop={handlePanelDrop}
              >
                {panelDragging && (
                  <div className="epub-drop-overlay" aria-hidden="true">
                    <span>
                      {shelfFull
                        ? isEn
                          ? `Drop .epub to add (replaces oldest at ${MAX_SAVED_BOOKS})`
                          : `.epubをドロップして追加（上限${MAX_SAVED_BOOKS}冊・古い本を上書き）`
                        : isEn
                          ? 'Drop .epub to add to shelf'
                          : '.epubをドロップして本棚に追加'}
                    </span>
                  </div>
                )}

                {showShelf && (
                  <div
                    className="epub-shelf"
                    role="group"
                    aria-label={isEn ? 'Saved books' : '保存した本'}
                    data-epub-shelf="true"
                  >
                    {savedBooks.map((b) => {
                      const active =
                        (continuing && b.id === activeSavedBook?.id) ||
                        (showingNewBook && autoSavedId !== null && b.id === autoSavedId);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={`epub-shelf-item ${active ? 'active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            if (b.id === autoSavedId && showingNewBook) return;
                            if (epub.file) epub.clear();
                            autoSavedRef.current = null;
                            setAutoSavedId(null);
                            setAddingBook(false);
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
                    {epub.file && !autoSavedId ? (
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
                    ) : (
                      <button
                        type="button"
                        className={`epub-shelf-item epub-shelf-add ${addingBook ? 'active' : ''}`}
                        aria-pressed={addingBook}
                        onClick={() => {
                          if (epub.file) epub.clear();
                          autoSavedRef.current = null;
                          setAutoSavedId(null);
                          setAddingBook((v) => !v);
                        }}
                        data-epub-add="true"
                      >
                        <span>{isEn ? '+ Add' : '+ 追加'}</span>
                        <span className="epub-shelf-pos">
                          {savedBooks.length}/{MAX_SAVED_BOOKS}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {continuing && activeSavedBook ? (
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
                      hidePrimaryAction
                    />
                    {epub.error && (
                      <div className="epub-error" role="alert">
                        {epub.error}
                      </div>
                    )}
                  </>
                ) : showingNewBook && epub.result ? (
                  <div className="epub-continue" data-epub-draft="true">
                    <div className="epub-continue-main">
                      <div className="epub-book-header">
                        <span className="epub-filename">{epub.result.title}</span>
                        <div className="epub-header-actions">
                          {autoSavedId ? (
                            <button
                              type="button"
                              className="quiet-action"
                              onClick={() => {
                                onDeleteBook(autoSavedId);
                                autoSavedRef.current = null;
                                setAutoSavedId(null);
                                epub.clear();
                              }}
                              data-epub-delete="true"
                            >
                              {isEn ? 'Remove' : '削除'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="quiet-action"
                              onClick={() => {
                                epub.clear();
                                if (savedBooks.length > 0) setAddingBook(true);
                              }}
                            >
                              {isEn ? 'Change file' : '別のファイル'}
                            </button>
                          )}
                        </div>
                      </div>
                      {epubOptions.order === 'sequential' ? (
                        <BookPositionPicker
                          total={bookTotal}
                          startIndex={importStartIndex}
                          startInput={importStartInput}
                          onStartInputChange={setImportStartInput}
                          startNote={isEn ? 'starts here' : '開始'}
                          chapters={epub.result.chapters}
                          preview={epub.result.sentences[importStartIndex]?.text ?? null}
                          isEn={isEn}
                        />
                      ) : (
                        <span className="panel-subtitle">
                          {isEn ? `${bookTotal} sentences · shuffled` : `全${bookTotal}文・ランダム`}
                        </span>
                      )}
                    </div>

                    <div className="epub-params epub-continue-settings">
                      {drawControls}
                      <div className="epub-filter-disclosure">
                        <button
                          type="button"
                          className="epub-filter-toggle"
                          aria-expanded={filtersOpen}
                          onClick={() => setFiltersOpen((v) => !v)}
                        >
                          <span>{filterSummary}</span>
                          <svg
                            className={`epub-filter-chevron ${filtersOpen ? 'is-open' : ''}`}
                            width="12"
                            height="12"
                            viewBox="0 0 12 12"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M3 4.5L6 7.5L9 4.5" />
                          </svg>
                        </button>
                        {filtersOpen && (
                          <div className="epub-params epub-filter-body">
                            <EpubFilterControls options={epubOptions} setOptions={setEpubOptions} isEn={isEn} t={t} />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="epub-import-slot">
                    <EpubDropzone file={epub.file} isEn={isEn} onPick={epub.pick} />

                    {shelfFull && !epub.file && (
                      <p className="panel-subtitle epub-shelf-note">
                        {isEn
                          ? `Shelf full (${MAX_SAVED_BOOKS}/${MAX_SAVED_BOOKS}) · adding a book replaces the oldest`
                          : `本棚が上限（${MAX_SAVED_BOOKS}/${MAX_SAVED_BOOKS}冊）です・追加すると一番古い本が置き換わります`}
                      </p>
                    )}

                    {epub.stageLabel && (
                      <div className="epub-status-row" role="status">
                        <span className="epub-status">{epub.stageLabel}</span>
                        <button
                          type="button"
                          className="quiet-action"
                          onClick={() => {
                            epub.clear();
                            if (savedBooks.length > 0) setAddingBook(false);
                          }}
                        >
                          {isEn ? 'Cancel' : 'やめる'}
                        </button>
                      </div>
                    )}

                    {epub.error && (
                      <div className="epub-error" role="alert">
                        {epub.error}
                      </div>
                    )}

                    {epub.file && epub.error && (
                      <div className="epub-params">
                        <EpubFilterControls options={epubOptions} setOptions={setEpubOptions} isEn={isEn} t={t} />
                      </div>
                    )}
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
            <span className="panel-subtitle">
              {epub.result
                ? epub.result.chapters.length > 1
                  ? isEn
                    ? `${epub.result.chapters.length} chapters`
                    : `${epub.result.chapters.length}章`
                  : ''
                : continuing
                  ? isEn
                    ? 'Drop .epub anywhere to add'
                    : '.epubをドロップして追加可'
                  : ''}
            </span>
          )}

          <div className="stage-action-buttons">
            <button type="button" className="quiet-action" onClick={onClose}>
              {t.customCancel}
            </button>
            {tab === 'epub' && continuing && activeSavedBook ? (
              <button
                type="button"
                className="editorial-btn-primary"
                onClick={() => onContinueBook(savedStartMoved ? savedStartIndex : null, drawSettings, activeSavedBook.id)}
                data-epub-continue-btn="true"
              >
                {savedStartMoved ? (isEn ? 'Start here' : 'ここから') : isEn ? 'Continue' : '続きから'}
              </button>
            ) : (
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
