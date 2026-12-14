import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BookOrder } from '../../session/useCustomSource';
import type { BookChapter } from '../../types';
import { toAsciiDigits } from './EpubControls';

export interface SavedBookSummary {
  id: string;
  title: string;
  position: number;
  total: number;
  order: BookOrder;
  perSession: number;
  chapters?: BookChapter[];
}

//past this the progress-bar ticks turn into a smear
const MAX_CHAPTER_TICKS = 60;

export interface BookPositionPickerProps {
  total: number;
  startIndex: number;
  startInput: string;
  onStartInputChange: (value: string) => void;
  startNote: string;
  chapters?: BookChapter[];
  preview?: string | null;
  isEn: boolean;
}

//custom monochrome chapter dropdown portaled to body so .modal-body's overflow/contain never clips it
function ChapterSelect({
  chapters,
  chapterIndex,
  onPick,
  isEn,
}: Readonly<{
  chapters: BookChapter[];
  chapterIndex: number;
  onPick: (chapter: BookChapter) => void;
  isEn: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const activeOptRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(260, openUp ? spaceAbove : spaceBelow));
    const maxWidth = Math.min(360, window.innerWidth - 24);
    const left = Math.min(rect.left, window.innerWidth - Math.max(220, Math.min(rect.width, maxWidth)) - 12);
    setMenuStyle({
      position: 'fixed',
      left: Math.max(12, left),
      ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      minWidth: Math.max(220, rect.width),
      maxWidth,
      maxHeight,
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    activeOptRef.current?.scrollIntoView?.({ block: 'nearest' });
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  const currentLabel =
    chapterIndex === -1
      ? isEn
        ? 'Before chapter 1'
        : '本文の前'
      : `${chapterIndex + 1}. ${chapters[chapterIndex].title}`;

  return (
    <div className="epub-chapter-wrap">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={isEn ? 'Chapter' : '章'}
        className={`epub-chapter-select ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        data-epub-chapter-select="true"
      >
        <span className="epub-chapter-select-label">{currentLabel}</span>
        <svg
          className={`epub-filter-chevron ${open ? 'is-open' : ''}`}
          width="11"
          height="11"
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
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="epub-chapter-menu"
            role="listbox"
            aria-label={isEn ? 'Chapter' : '章'}
            style={menuStyle}
          >
            {chapters.map((c, i) => {
              const selected = i === chapterIndex;
              return (
                <button
                  key={c.start}
                  ref={selected ? activeOptRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`epub-chapter-option ${selected ? 'active' : ''}`}
                  onClick={() => {
                    onPick(c);
                    setOpen(false);
                  }}
                >
                  {`${i + 1}. ${c.title}`}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

//sentence input + chapter jump + seekable progress bar (shared by saved books and new EPUB imports)
export function BookPositionPicker({
  total,
  startIndex,
  startInput,
  onStartInputChange,
  startNote,
  chapters: rawChapters,
  preview,
  isEn,
}: Readonly<BookPositionPickerProps>) {
  const chapters = (rawChapters ?? []).filter((c) => c.start < total);
  //last chapter starting at or before the chosen sentence; -1 for front matter before chapter 1
  let chapterIndex = -1;
  while (chapterIndex + 1 < chapters.length && chapters[chapterIndex + 1].start <= startIndex) chapterIndex++;

  return (
    <>
      <div className="epub-position-row">
        <span className="panel-subtitle epub-start-line">
          {isEn ? 'Sentence' : ''}
          <input
            type="text"
            inputMode="numeric"
            className="epub-num-input epub-start-input"
            aria-label={isEn ? 'Start from sentence' : '開始する文'}
            value={startInput}
            onChange={(e) => onStartInputChange(toAsciiDigits(e.target.value))}
            onBlur={() => onStartInputChange(String(startIndex + 1))}
          />
          {isEn ? `of ${total} · ${startNote}` : `文目から${startNote}（全${total}文）`}
        </span>
        {chapters.length > 1 && (
          <div className="panel-subtitle epub-chapter-line">
            <span>{isEn ? 'Chapter' : '章'}</span>
            <ChapterSelect
              chapters={chapters}
              chapterIndex={chapterIndex}
              onPick={(picked) => onStartInputChange(String(picked.start + 1))}
              isEn={isEn}
            />
          </div>
        )}
      </div>
      <div
        className="epub-progress is-seekable"
        aria-hidden="true"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
          onStartInputChange(String(Math.min(total, Math.floor(frac * total) + 1)));
        }}
      >
        <div className="epub-progress-fill" style={{ width: `${(startIndex / Math.max(1, total)) * 100}%` }} />
        {chapters.length > 1 &&
          chapters.length <= MAX_CHAPTER_TICKS &&
          chapters.slice(1).map((c) => (
            <span key={c.start} className="epub-progress-tick" style={{ left: `${(c.start / total) * 100}%` }} />
          ))}
      </div>
      {preview && (
        <p className="epub-start-preview" lang="ja">
          {preview}
        </p>
      )}
    </>
  );
}

interface SavedBookPanelProps {
  book: SavedBookSummary;
  //order picked in the draw controls below (may differ from the saved one)
  order: BookOrder;
  startInput: string;
  onStartInputChange: (value: string) => void;
  isEn: boolean;
  drawControls: ReactNode;
  getBookSentence?: (index: number, bookId?: string) => string | null;
  //startAt: 0-based sentence to resume from, or null to keep the bookmark
  onContinue: (startAt: number | null) => void;
  onDelete: () => void;
  //when true, the modal footer renders the primary Continue/Start here button
  hidePrimaryAction?: boolean;
}

//the imported book: pick a start sentence (sequential only), tweak the draw, continue or remove
export function SavedBookPanel({
  book,
  order,
  startInput,
  onStartInputChange,
  isEn,
  drawControls,
  getBookSentence,
  onContinue,
  onDelete,
  hidePrimaryAction = false,
}: Readonly<SavedBookPanelProps>) {
  const { position, total } = book;
  const [confirmDelete, setConfirmDelete] = useState(false);

  const parsed = Number(startInput);
  const startIndex = Number.isInteger(parsed) && parsed >= 1 && total > 0 ? Math.min(parsed, total) - 1 : position;
  const sequential = order === 'sequential';
  const startMoved = sequential && startIndex !== position;
  const preview = total > 0 ? (getBookSentence?.(startIndex, book.id) ?? null) : null;
  const startNote = startMoved ? (isEn ? 'starts here' : '開始') : isEn ? 'picks up where you stopped' : '再開';

  return (
    <div className="epub-continue" data-epub-continue="true">
      <div className="epub-continue-main">
        <div className="epub-book-header">
          <span className="epub-filename">{book.title}</span>
          <div className="epub-header-actions">
            {sequential && position > 0 && !startMoved && (
              <button type="button" className="quiet-action" onClick={() => onContinue(0)}>
                {isEn ? 'Start over' : '最初から'}
              </button>
            )}
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  className="quiet-action quiet-danger"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDelete();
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
          </div>
        </div>
        {sequential ? (
          <BookPositionPicker
            total={total}
            startIndex={startIndex}
            startInput={startInput}
            onStartInputChange={onStartInputChange}
            startNote={startNote}
            chapters={book.chapters}
            preview={preview}
            isEn={isEn}
          />
        ) : (
          <span className="panel-subtitle">{isEn ? `${total} sentences · shuffled` : `全${total}文・ランダム`}</span>
        )}
      </div>

      <div className="epub-params epub-continue-settings">{drawControls}</div>

      {!hidePrimaryAction && (
        <div className="stage-action-buttons epub-continue-actions">
          <button
            type="button"
            className="editorial-btn-primary"
            onClick={() => onContinue(startMoved ? startIndex : null)}
            data-epub-continue-btn="true"
          >
            {startMoved ? (isEn ? 'Start here' : 'ここから') : isEn ? 'Continue' : '続きから'}
          </button>
        </div>
      )}
    </div>
  );
}
