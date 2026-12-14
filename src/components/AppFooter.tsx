import { memo } from 'react';
import type { UserSettings } from '../types';
import { getUiCopy } from '../utils/i18n';

interface AppFooterProps {
  settings: UserSettings;
  onOpenChangelog: () => void;
}

export const AppFooter = memo(function AppFooter({ settings, onOpenChangelog }: Readonly<AppFooterProps>) {
  const t = getUiCopy(settings.language);
  return (
    <footer className="app-footer">
      <div className="footer-shortcuts">
        <span className="footer-shortcut-item">
          <span className="kbd">{settings.inputMode === 'ime' ? 'Alt+Space' : 'Space'}</span>
          <span>{t.footerPeek}</span>
        </span>
      </div>
      <span className="footer-corpus-meta">
        <button type="button" className="footer-link" onClick={onOpenChangelog}>
          <svg className="footer-link-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 4.75V8l2.25 1.5" />
          </svg>
          <span>{t.footerChangelog}</span>
        </button>
        <a className="footer-link" href="https://github.com/Ronandt/sumiuchi" target="_blank" rel="noopener noreferrer">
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
  );
});
