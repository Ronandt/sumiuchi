import { useEffect, useRef } from 'react';
import { CHANGELOG } from '../data/changelog';
import { getUiCopy, type UiLanguage } from '../utils/i18n';

interface ChangelogModalProps {
  language: UiLanguage;
  onClose: () => void;
  closing?: boolean;
}

export function ChangelogModal({
  language,
  onClose,
  closing = false,
}: ChangelogModalProps) {
  const t = getUiCopy(language);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreTo = opener?.matches(':focus-visible') ? opener : null;
    bodyRef.current?.focus({ preventScroll: true });
    return () => {
      if (restoreTo && document.contains(restoreTo)) restoreTo.focus();
    };
  }, []);

  return (
    <div
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t.changelogTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card-changelog">
        <div className="modal-header">
          <h2 className="modal-title">{t.changelogTitle}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.btnClose}>
            ✕
          </button>
        </div>

        <div className="modal-body" ref={bodyRef} tabIndex={-1}>
          <div className="changelog-list">
            {CHANGELOG.map((entry) => (
              <section key={entry.date} className="changelog-entry">
                <h3 className="changelog-date">{entry.date}</h3>
                <ul className="changelog-items">
                  {entry.items[language].map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
