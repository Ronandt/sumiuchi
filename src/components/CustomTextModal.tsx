import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { SentenceItem } from '../types';
import {
  parseCustomTextAsync,
  previewCustomText,
  type CustomParseStage,
} from '../data/customParser';
import {
  importEpubFile,
  type EpubImportOptions,
  type EpubImportResult,
  type EpubImportStage,
} from '../utils/epubImporter';
import { getUiCopy, type UiLanguage } from '../utils/i18n';
import { getNextTabOnKeyDown, useModalFocusTrap } from '../utils/useModalFocusTrap';

export interface SavedBookSummary {
  title: string;
  position: number;
  total: number;
  order: 'sequential' | 'shuffled';
  perSession: number;
}

interface CustomTextModalProps {
  initialText: string;
  initialTab?: 'text' | 'epub';
  //previously imported book if any
  savedBook?: SavedBookSummary | null;
  language: UiLanguage;
  mixCustomIntoAll: boolean;
  onToggleMixCustom: (enabled: boolean) => void;
  onApply: (rawText: string, parsed: SentenceItem[]) => void;
  onApplyBook: (result: EpubImportResult, options: EpubImportOptions) => void;
  //startAt: 0-based sentence to resume from, or null to keep the saved bookmark
  onContinueBook: (
    startAt: number | null,
    drawSettings?: { order: 'sequential' | 'shuffled'; perSession: number }
  ) => void;
  //text of a saved-book sentence, for the start-line preview
  getBookSentence?: (index: number) => string | null;
  onDeleteBook: () => void;
  onClose: () => void;
  //true while closing fade plays
  closing?: boolean;
}

const SAMPLE_CUSTOM_TEXT = `明日は雨が降るらしい。傘を忘れないようにしよう。
有機化学	ゆうきかがく
日本語[にほんご]の直接[ちょくせつ]ローマ字[じ]入力[にゅうりょく]を練習[れんしゅう]します。`;

const MAX_SENTENCE_OPTIONS = [1, 5, 10, 20, 0];

//ime and jis-kana boards type ０-９; number inputs would drop them
const toAsciiDigits = (s: string) =>
  s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, '');

type CustomTab = 'text' | 'epub';
const CUSTOM_TABS: CustomTab[] = ['text', 'epub'];

export function CustomTextModal({
  initialText,
  initialTab = 'text',
  savedBook = null,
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
  const trapTab = useModalFocusTrap(cardRef, bodyRef);

  const [tab, setTab] = useState<CustomTab>(initialTab);
  const [rawText, setRawText] = useState(initialText);

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = getNextTabOnKeyDown(e.key, CUSTOM_TABS, tab);
    if (!next) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textFileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [textStage, setTextStage] = useState<CustomParseStage | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [epubOptions, setEpubOptions] = useState<EpubImportOptions>({
    order: savedBook?.order ?? 'sequential',
    minLength: 15,
    maxLength: 75,
    maxSentences: savedBook && Number.isInteger(savedBook.perSession) && savedBook.perSession >= 0
      ? savedBook.perSession
      : 20,
    skipAteji: true,
  });
  //raw text so typing "3" on the way to "35" doesn't snap; only valid numbers commit
  const [countInput, setCountInput] = useState(() =>
    savedBook && savedBook.perSession > 0 && !MAX_SENTENCE_OPTIONS.includes(savedBook.perSession)
      ? String(savedBook.perSession)
      : ''
  );
  const savedPosition = savedBook ? savedBook.position : 0;
  const [startInput, setStartInput] = useState(() => String(savedPosition + 1));
  //the book can finish loading after the modal opens
  useEffect(() => setStartInput(String(savedPosition + 1)), [savedPosition]);
  const savedTotal = savedBook?.total ?? 0;
  const parsedStart = Number(startInput);
  const startIndex =
    Number.isInteger(parsedStart) && parsedStart >= 1 && savedTotal > 0
      ? Math.min(parsedStart, savedTotal) - 1
      : savedPosition;
  const startPreview = savedTotal > 0 ? (getBookSentence?.(startIndex) ?? null) : null;
  const startMoved = epubOptions.order === 'sequential' && startIndex !== savedPosition;
  const continueLabel = startMoved ? (isEn ? 'Start here' : 'ここから') : isEn ? 'Continue' : '続きから';
  const startNote = startMoved ? (isEn ? 'starts here' : '開始') : isEn ? 'picks up where you stopped' : '再開';
  const [minLenInput, setMinLenInput] = useState('15');
  const [maxLenInput, setMaxLenInput] = useState('75');
  const [confirmDelete, setConfirmDelete] = useState(false);
  //show saved book until a new file is dropped
  const continuing = Boolean(savedBook) && !selectedFile;
  const drawSettings = { order: epubOptions.order, perSession: epubOptions.maxSentences };
  const [epubStage, setEpubStage] = useState<EpubImportStage | null>(null);
  const [epubResult, setEpubResult] = useState<EpubImportResult | null>(null);
  const [epubError, setEpubError] = useState<string | null>(null);
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  const parsedText = useMemo(() => previewCustomText(rawText), [rawText]);
  const textNeedsAutoReadings = useMemo(() => parsedText.some((l) => l.needsReading), [parsedText]);

  //bumped on close/unmount/edit so a slow dictionary load can't apply stale text
  const startTokenRef = useRef(0);
  useEffect(() => {
    const tokens = startTokenRef;
    return () => {
      tokens.current++;
    };
  }, []);
  useEffect(() => {
    if (closing) startTokenRef.current++;
  }, [closing]);

  //only re-parse when the file or extraction filters change (order/session size don't affect which sentences exist)
  const { minLength, maxLength, skipAteji } = epubOptions;
  useEffect(() => {
    if (!selectedFile) return;
    let cancelled = false;
    setEpubError(null);
    setEpubResult(null);

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setEpubStage('dict');

      importEpubFile(selectedFile, { minLength, maxLength, skipAteji }, (stage) => {
        if (!cancelled) setEpubStage(stage);
      })
        .then((res) => {
          if (cancelled) return;
          setEpubStage(null);
          if (res.sentences.length === 0) {
            setEpubError(
              isEnRef.current
                ? 'No typeable Japanese sentences matched these length filters.'
                : '指定した条件に合う日本語の文が見つかりませんでした。文字数設定を調整してみてください。'
            );
          } else {
            setEpubResult(res);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setEpubStage(null);
          setEpubError(
            err instanceof Error
              ? err.message
              : isEnRef.current
                ? 'Failed to read EPUB file.'
                : 'EPUBファイルの読み込みに失敗しました。'
          );
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedFile, minLength, maxLength, skipAteji]);

  const handleFilePicked = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.epub')) {
      setEpubError(
        isEn ? 'Please select an .epub file.' : '.epub ファイルを選択してください。'
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleTextFilePicked = async (file: File | null | undefined) => {
    if (!file) return;
    setTextError(null);
    try {
      const content = await file.text();
      setRawText(content);
    } catch {
      setTextError(isEn ? 'Could not read file.' : 'ファイルを読み込めませんでした。');
    }
  };

  const handleStart = async () => {
    if (tab === 'text') {
      if (parsedText.length === 0) return;
      setTextError(null);
      const token = ++startTokenRef.current;
      try {
        const ready = await parseCustomTextAsync(rawText, (stage) => {
          if (token === startTokenRef.current) setTextStage(stage);
        });
        setTextStage(null);
        if (token !== startTokenRef.current) return;
        if (ready.length === 0) {
          setTextError(
            isEn
              ? 'No typeable Japanese text was found.'
              : '入力できる日本語の文が見つかりませんでした。'
          );
          return;
        }
        onApply(rawText, ready);
      } catch (err) {
        setTextStage(null);
        if (token !== startTokenRef.current) return;
        console.error(err);
        setTextError(
          isEn
            ? 'Could not load the reading dictionary. Check your connection and try again.'
            : '読み辞書を読み込めませんでした。接続を確認して、もう一度お試しください。'
        );
      }
    } else {
      if (!epubResult || epubResult.sentences.length === 0) return;
      onApplyBook(epubResult, epubOptions);
    }
  };

  const renderDrawControls = () => (
    <>
      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Order' : '順序'}</span>
        <div className="popover-segments" role="group" aria-label={isEn ? 'Order' : '順序'}>
          <button
            type="button"
            aria-pressed={epubOptions.order === 'sequential'}
            className={`popover-seg ${epubOptions.order === 'sequential' ? 'active' : ''}`}
            onClick={() => setEpubOptions((o) => ({ ...o, order: 'sequential' }))}
          >
            {isEn ? 'Sequential' : '先頭から'}
          </button>
          <button
            type="button"
            aria-pressed={epubOptions.order === 'shuffled'}
            className={`popover-seg ${epubOptions.order === 'shuffled' ? 'active' : ''}`}
            onClick={() => setEpubOptions((o) => ({ ...o, order: 'shuffled' }))}
          >
            {isEn ? 'Shuffled' : 'ランダム'}
          </button>
        </div>
      </div>
      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Per session' : '1回の文数'}</span>
        <div className="popover-segments" role="group" aria-label={isEn ? 'Per session' : '1回の文数'}>
          {MAX_SENTENCE_OPTIONS.map((cnt) => (
            <button
              key={cnt}
              type="button"
              aria-pressed={epubOptions.maxSentences === cnt}
              className={`popover-seg popover-seg-num ${epubOptions.maxSentences === cnt && countInput === '' ? 'active' : ''}`}
              onClick={() => {
                setCountInput('');
                setEpubOptions((o) => ({ ...o, maxSentences: cnt }));
              }}
            >
              {cnt === 0 ? (isEn ? 'All' : 'すべて') : cnt}
            </button>
          ))}
          <input
            type="text"
            inputMode="numeric"
            className={`epub-num-input epub-count-input ${countInput !== '' ? 'is-set' : ''}`}
            placeholder={isEn ? 'Custom' : '指定'}
            aria-label={isEn ? 'Custom sentences per session' : '1回の文数を指定'}
            value={countInput}
            onChange={(e) => {
              const raw = toAsciiDigits(e.target.value);
              const n = Number(raw);
              if (Number.isInteger(n) && n >= 1) {
                setCountInput(raw);
                setEpubOptions((o) => ({ ...o, maxSentences: n }));
              } else if (raw === '') {
                setCountInput('');
                setEpubOptions((o) => ({ ...o, maxSentences: MAX_SENTENCE_OPTIONS.includes(o.maxSentences) ? o.maxSentences : 20 }));
              }
            }}
          />
        </div>
      </div>
    </>
  );

  const stageLabel = (() => {
    if (epubStage === 'dict') {
      return isEn ? 'Loading Japanese dictionary…' : '日本語辞書を読み込み中…';
    }
    if (epubStage === 'unzip') {
      return isEn ? 'Reading EPUB archive…' : 'EPUBを展開中…';
    }
    if (epubStage === 'extract') {
      return isEn ? 'Extracting sentences…' : '本文から文を抽出中…';
    }
    return null;
  })();

  const textStageLabel =
    textStage === 'dict'
      ? isEn
        ? 'Loading dictionary…'
        : '辞書を読み込み中…'
      : textStage === 'parse'
        ? isEn
          ? 'Generating readings…'
          : '読みを生成中…'
        : null;

  const bookTotal = epubResult?.sentences.length ?? 0;
  const perSession = epubOptions.maxSentences > 0 ? Math.min(epubOptions.maxSentences, bookTotal) : bookTotal;
  const activeCount = tab === 'text' ? parsedText.length : perSession;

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
          <div
            className="modal-tabs"
            role="tablist"
            aria-label={t.customTitle}
            onKeyDown={onTabKeyDown}
          >
            <button
              ref={(el) => {
                tabRefs.current.text = el;
              }}
              type="button"
              role="tab"
              id="custom-tab-text"
              aria-selected={tab === 'text'}
              aria-controls="custom-tabpanel"
              tabIndex={tab === 'text' ? 0 : -1}
              className={`modal-tab-btn ${tab === 'text' ? 'active' : ''}`}
              onClick={() => setTab('text')}
              data-custom-tab="text"
            >
              {isEn ? 'Text' : 'テキスト'}
            </button>
            <button
              ref={(el) => {
                tabRefs.current.epub = el;
              }}
              type="button"
              role="tab"
              id="custom-tab-epub"
              aria-selected={tab === 'epub'}
              aria-controls="custom-tabpanel"
              tabIndex={tab === 'epub' ? 0 : -1}
              className={`modal-tab-btn ${tab === 'epub' ? 'active' : ''}`}
              onClick={() => setTab('epub')}
              data-custom-tab="epub"
            >
              {isEn ? 'EPUB' : 'EPUB読込'}
            </button>
          </div>

          <div
            id="custom-tabpanel"
            role="tabpanel"
            aria-labelledby={`custom-tab-${tab}`}
          >

          {tab === 'text' ? (
            <>
              <p className="custom-text-hint">
                {isEn
                  ? 'Paste any Japanese text (readings are generated automatically), TSV (word\treading), or 漢字[かんじ] overrides.'
                  : '日本語の文章をそのまま貼り付けられます（読みを自動生成）。TSV（語句\t読み）や 漢字[かんじ] 形式にも対応。'}
              </p>

              <textarea
                className="custom-textarea"
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  if (textError) setTextError(null);
                  if (textStage) {
                    startTokenRef.current++;
                    setTextStage(null);
                  }
                }}
                placeholder={t.customPlaceholder}
                autoFocus
              />

              {textError && <div className="epub-error">{textError}</div>}

              {parsedText.length > 0 && (
                <div className="editorial-preview">
                  <div className="panel-subtitle">
                    {t.customParsedCount(parsedText.length)}
                    {textNeedsAutoReadings
                      ? isEn
                        ? ' · readings auto-generated on start'
                        : ' · 開始時に読みを自動生成'
                      : ''}
                  </div>
                  <div className="editorial-list">
                    {parsedText.slice(0, 3).map((item) => (
                      <div key={item.id} className="editorial-preview-row">
                        <span className="editorial-preview-text">{item.text}</span>
                        {!textNeedsAutoReadings && (
                          <span className="editorial-preview-kana">{item.kana}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="epub-panel">
              {continuing && savedBook && (
                <div className="epub-continue" data-epub-continue="true">
                  <div className="epub-continue-main">
                    <span className="epub-filename">{savedBook.title}</span>
                    {epubOptions.order === 'sequential' ? (
                      <>
                        <span className="panel-subtitle epub-start-line">
                          {isEn ? 'Sentence' : ''}
                          <input
                            type="text"
                            inputMode="numeric"
                            className="epub-num-input epub-start-input"
                            aria-label={isEn ? 'Start from sentence' : '開始する文'}
                            value={startInput}
                            onChange={(e) => setStartInput(toAsciiDigits(e.target.value))}
                            onBlur={() => setStartInput(String(startIndex + 1))}
                          />
                          {isEn ? `of ${savedBook.total} · ${startNote}` : `文目から${startNote}（全${savedBook.total}文）`}
                        </span>
                        <div
                          className="epub-progress is-seekable"
                          aria-hidden="true"
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
                            setStartInput(String(Math.min(savedBook.total, Math.floor(frac * savedBook.total) + 1)));
                          }}
                        >
                          <div
                            className="epub-progress-fill"
                            style={{ width: `${(startIndex / Math.max(1, savedBook.total)) * 100}%` }}
                          />
                        </div>
                        {startPreview && (
                          <p className="epub-start-preview" lang="ja">
                            {startPreview}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="panel-subtitle">
                        {isEn ? `${savedBook.total} sentences · shuffled` : `全${savedBook.total}文・ランダム`}
                      </span>
                    )}
                  </div>
                  <div className="epub-params epub-continue-settings">{renderDrawControls()}</div>
                  <div className="stage-action-buttons epub-continue-actions">
                    {confirmDelete ? (
                      <>
                        <button
                          type="button"
                          className="quiet-action quiet-danger"
                          onClick={() => {
                            setConfirmDelete(false);
                            onDeleteBook();
                          }}
                          data-epub-delete-confirm="true"
                        >
                          {isEn ? 'Yes, remove' : '削除する'}
                        </button>
                        <button type="button" className="quiet-action" onClick={() => setConfirmDelete(false)}>
                          {isEn ? 'Keep' : 'やめる'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="quiet-action"
                        onClick={() => setConfirmDelete(true)}
                        title={isEn ? 'Delete this book and your progress' : 'この本と進行状況を削除'}
                        data-epub-delete="true"
                      >
                        {isEn ? 'Remove' : '削除'}
                      </button>
                    )}
                    {epubOptions.order === 'sequential' && savedPosition > 0 && !startMoved && (
                      <button
                        type="button"
                        className="quiet-action"
                        onClick={() => onContinueBook(0, drawSettings)}
                      >
                        {isEn ? 'Start over' : '最初から'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="editorial-btn-primary"
                      onClick={() => onContinueBook(startMoved ? startIndex : null, drawSettings)}
                      data-epub-continue-btn="true"
                    >
                      {continueLabel}
                    </button>
                  </div>
                </div>
              )}

              {continuing && (
                <div className="epub-or-divider" aria-hidden="true">
                  <span>{isEn ? 'or import a different book' : 'または別の本をインポート'}</span>
                </div>
              )}

              <div
                className={`epub-dropzone ${isDragging ? 'is-dragging' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFilePicked(e.dataTransfer.files?.[0]);
                }}
                data-epub-dropzone="true"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".epub"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-epub-input="true"
                  onChange={(e) => {
                    handleFilePicked(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <svg className="epub-dropzone-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
                {selectedFile ? (
                  <div className="epub-dropzone-file">
                    <span className="epub-filename">{selectedFile.name}</span>
                    <span className="panel-subtitle">
                      {isEn ? 'Click or drop another .epub to replace' : 'クリックまたはドロップで別ファイルに変更'}
                    </span>
                  </div>
                ) : (
                  <div className="epub-dropzone-empty">
                    <span>
                      {isEn
                        ? 'Drop a Japanese .epub file here, or click to browse'
                        : '日本語の .epub ファイルをここにドロップ、またはクリックして選択'}
                    </span>
                    <span className="panel-subtitle">
                      {isEn
                        ? 'Processed 100% locally in your browser'
                        : 'ブラウザ内で完結処理（外部送信なし）'}
                    </span>
                  </div>
                )}
              </div>

              <div className="epub-params">
                {!continuing && renderDrawControls()}
                <div className="epub-param-row">
                  <span className="popover-label">{isEn ? 'Length (chars)' : '文字数'}</span>
                  <div className="epub-len-inputs">
                    <input
                      type="text"
                      inputMode="numeric"
                      className="epub-num-input"
                      value={minLenInput}
                      onChange={(e) => {
                        const raw = toAsciiDigits(e.target.value);
                        setMinLenInput(raw);
                        const n = Number(raw);
                        if (raw !== '' && Number.isFinite(n) && n >= 8 && n <= 120) {
                          const clampedMin = Math.floor(n);
                          setEpubOptions((o) => {
                            const nextMax = Math.max(o.maxLength, Math.min(150, clampedMin + 5));
                            if (nextMax !== o.maxLength) setMaxLenInput(String(nextMax));
                            return { ...o, minLength: clampedMin, maxLength: nextMax };
                          });
                        }
                      }}
                      onBlur={() => {
                        const n = Number(minLenInput);
                        const clampedMin = Number.isFinite(n) && minLenInput !== ''
                          ? Math.min(120, Math.max(8, Math.floor(n)))
                          : 15;
                        setMinLenInput(String(clampedMin));
                        setEpubOptions((o) => {
                          const nextMax = Math.max(o.maxLength, Math.min(150, clampedMin + 5));
                          if (nextMax !== o.maxLength) setMaxLenInput(String(nextMax));
                          return { ...o, minLength: clampedMin, maxLength: nextMax };
                        });
                      }}
                      aria-label="Min length"
                    />
                    <span className="meta-sep">–</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="epub-num-input"
                      value={maxLenInput}
                      onChange={(e) => {
                        const raw = toAsciiDigits(e.target.value);
                        setMaxLenInput(raw);
                        const n = Number(raw);
                        if (raw !== '' && Number.isFinite(n) && n >= epubOptions.minLength + 5 && n <= 150) {
                          setEpubOptions((o) => ({ ...o, maxLength: Math.floor(n) }));
                        }
                      }}
                      onBlur={() => {
                        const n = Number(maxLenInput);
                        const floor = Math.min(150, epubOptions.minLength + 5);
                        const clampedMax = Number.isFinite(n) && maxLenInput !== ''
                          ? Math.min(150, Math.max(floor, Math.floor(n)))
                          : Math.max(floor, 75);
                        setMaxLenInput(String(clampedMax));
                        setEpubOptions((o) => ({ ...o, maxLength: clampedMax }));
                      }}
                      aria-label="Max length"
                    />
                  </div>
                </div>

                <div className="epub-param-row">
                  <span className="popover-label">{isEn ? 'Skip ateji' : '当て字を除外'}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-label={isEn ? 'Skip ateji' : '当て字を除外'}
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!epubOptions.skipAteji ? 'active' : ''}`}
                      onClick={() => setEpubOptions((o) => ({ ...o, skipAteji: false }))}
                      aria-pressed={!epubOptions.skipAteji}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${epubOptions.skipAteji ? 'active' : ''}`}
                      onClick={() => setEpubOptions((o) => ({ ...o, skipAteji: true }))}
                      aria-pressed={epubOptions.skipAteji}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>
              </div>

              {stageLabel && (
                <div className="epub-status" role="status">
                  {stageLabel}
                </div>
              )}

              {epubError && (
                <div className="epub-error" role="alert">
                  {epubError}
                </div>
              )}

              {epubResult && (
                <div className="editorial-preview">
                  <div className="panel-subtitle">
                    {isEn
                      ? `“${epubResult.title}” · ${bookTotal} typeable sentences · ${
                          epubOptions.order === 'sequential'
                            ? 'read in order, remembers your place'
                            : 'a fresh random set each session'
                        }`
                      : `『${epubResult.title}』 · タイプ可能な文 ${bookTotal}文 · ${
                          epubOptions.order === 'sequential' ? '先頭から順に（続きを記憶）' : '毎回ランダムに出題'
                        }`}
                  </div>
                  <div className="editorial-list">
                    {epubResult.sentences.slice(0, 3).map((item) => (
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
              <span className="popover-label">
                {isEn ? 'Include in practice' : '通常モードに混ぜる'}
              </span>
              <span className="custom-mix-hint">
                {isEn
                  ? 'Blend your custom / EPUB lines into Mixed and matching categories'
                  : 'カスタム・EPUBの文を「ミックス」や該当レベル帯にも混ぜて出題'}
              </span>
            </div>
            <div
              className="popover-segments popover-segments-binary"
              role="group"
              aria-label={isEn ? 'Include in practice' : '通常モードに混ぜる'}
            >
              <button
                type="button"
                className={`popover-seg ${!mixCustomIntoAll ? 'active' : ''}`}
                onClick={() => onToggleMixCustom(false)}
                aria-pressed={!mixCustomIntoAll}
              >
                {t.stateOff}
              </button>
              <button
                type="button"
                className={`popover-seg ${mixCustomIntoAll ? 'active' : ''}`}
                onClick={() => onToggleMixCustom(true)}
                aria-pressed={mixCustomIntoAll}
              >
                {t.stateOn}
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          {tab === 'text' ? (
            <div className="custom-text-footer-left">
              <button
                type="button"
                className="quiet-action"
                onClick={() => {
                  setTextError(null);
                  setRawText(SAMPLE_CUSTOM_TEXT);
                }}
              >
                {t.customInsertSample}
              </button>
              <input
                ref={textFileInputRef}
                type="file"
                accept=".txt,.tsv,text/plain,text/tab-separated-values"
                hidden
                onChange={(e) => {
                  void handleTextFilePicked(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="quiet-action"
                onClick={() => textFileInputRef.current?.click()}
              >
                {isEn ? 'Load .txt / .tsv' : '.txt / .tsv 読込'}
              </button>
            </div>
          ) : (
            <span className="panel-subtitle">
              {epubResult ? `${epubResult.chaptersScanned} ch` : ''}
            </span>
          )}

          <div className="stage-action-buttons">
            <button type="button" className="quiet-action" onClick={onClose}>
              {t.customCancel}
            </button>
            {!(tab === 'epub' && continuing) && (
              <button
                type="button"
                className="editorial-btn-primary"
                disabled={activeCount === 0 || Boolean(stageLabel) || Boolean(textStageLabel)}
                onClick={handleStart}
                data-custom-start="true"
              >
                {tab === 'text' && textStageLabel ? textStageLabel : t.customStart(activeCount)}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
