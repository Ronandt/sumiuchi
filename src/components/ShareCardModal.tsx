import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { RunResult } from '../types';
import { getUiCopy, type UiLanguage } from '../utils/i18n';
import { renderShareCard } from '../utils/shareCard';
import { useModalFocusTrap } from '../utils/useModalFocusTrap';

interface ShareCardModalProps {
  result: RunResult;
  language: UiLanguage;
  categoryLabel: string;
  modeLabel: string;
  isNewBest: boolean;
  excerpt?: string;
  closing: boolean;
  onClose: () => void;
}

type Done = 'image' | 'text' | null;

export function ShareCardModal({
  result,
  language,
  categoryLabel,
  modeLabel,
  isNewBest,
  excerpt,
  closing,
  onClose,
}: ShareCardModalProps) {
  const t = getUiCopy(language);
  const cardRef = useRef<HTMLDivElement>(null);
  const trapTab = useModalFocusTrap(cardRef);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [done, setDone] = useState<Done>(null);

  const siteUrl = window.location.origin + '/';
  const shareText = t.resultsShareText(
    result.kpm,
    result.accuracy,
    `${categoryLabel} · ${modeLabel}`,
    result.reveals?.length ?? 0
  );
  const fileName = `sumiuchi-${result.kpm}kpm.png`;

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    renderShareCard(result, { language, categoryLabel, modeLabel, isNewBest, excerpt })
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [result, language, categoryLabel, modeLabel, isNewBest, excerpt]);

  useEffect(() => {
    const onWindowKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const target = e.target as Node | null;
        if (!target || !cardRef.current?.contains(target)) {
          e.preventDefault();
          e.stopPropagation();
          cardRef.current?.focus({ preventScroll: true });
        }
        return;
      }
      //block global App shortcuts (Enter/R) while share modal is open
      if (e.key === 'Enter' || e.key === 'r' || e.key === 'R') {
        const target = e.target as Node | null;
        if (!(target && cardRef.current?.contains(target) && (target as HTMLElement).tagName === 'BUTTON')) {
          e.preventDefault();
        }
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown, true);
    };
  }, [onClose]);

  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setDone(null), 1800);
    return () => window.clearTimeout(id);
  }, [done]);

  const file = blob ? new File([blob], fileName, { type: 'image/png' }) : null;
  const isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const canShareFile = Boolean(file && isTouch && navigator.canShare?.({ files: [file] }));
  const canCopyImage = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

  const shareNative = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], text: `${shareText}\n${siteUrl}` });
    } catch {
      //cancelled or refused, the buttons below still work
    }
  };

  const copyImage = async () => {
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setDone('image');
    } catch {
      download();
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText}\n${siteUrl}`);
      setDone('text');
    } catch {
      //clipboard blocked
    }
  };

  const download = () => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  };

  //keep Tab trapped and prevent Enter/R from reaching results shortcuts underneath
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    trapTab(e);
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  };

  return (
    <div
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card share-modal-card" ref={cardRef} tabIndex={-1} onKeyDown={onKeyDown}>
        <div className="modal-header">
          <h2 id="share-modal-title" className="modal-title">
            {t.shareTitle}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.btnClose}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="share-modal-body">
          <div className="share-card-frame">
            {url ? <img src={url} alt={shareText} className="share-card-img" /> : <div className="share-card-placeholder" />}
          </div>

          <div className="share-actions">
            {canShareFile && (
              <button type="button" className="editorial-btn-primary" onClick={shareNative}>
                {t.resultsShare}
              </button>
            )}
            {!canShareFile && canCopyImage && (
              <button type="button" className="editorial-btn-primary" onClick={copyImage} disabled={!blob}>
                {done === 'image' ? t.resultsCopied : t.shareCopyImage}
              </button>
            )}
            <button type="button" className="editorial-btn-secondary" onClick={download} disabled={!url}>
              {t.shareDownload}
            </button>
            <button type="button" className="editorial-btn-secondary" onClick={copyText}>
              {done === 'text' ? t.resultsCopied : t.shareCopyText}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
