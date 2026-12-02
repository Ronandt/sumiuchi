import { useRef, useState, type KeyboardEvent } from 'react';
import type { PackCategory } from '../utils/packLoader';
import { getUiCopy, type UiLanguage } from '../utils/i18n';
import { getNextTabOnKeyDown, useModalFocusTrap } from '../utils/useModalFocusTrap';

interface InfoModalProps {
  language: UiLanguage;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onClose: () => void;
  //true while closing fade plays
  closing?: boolean;
}

const LEVELS: Array<0 | 1 | 2 | 3 | 4 | 5 | 6> = [0, 1, 2, 3, 4, 5, 6];
const PACK_CATS: PackCategory[] = ['everyday', 'popular', 'literature', 'advanced', 'esoteric', 'long'];
type InfoTab = 'levels' | 'controls';
const TABS: InfoTab[] = ['levels', 'controls'];

export function InfoModal({
  language,
  focusMode,
  onToggleFocusMode,
  onClose,
  closing = false,
}: InfoModalProps) {
  const t = getUiCopy(language);
  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<InfoTab, HTMLButtonElement | null>>({ levels: null, controls: null });
  const [tab, setTab] = useState<InfoTab>('levels');

  const selectTab = (next: InfoTab) => {
    setTab(next);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  //aria tabs: Left/Right/Home/End
  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = getNextTabOnKeyDown(e.key, TABS, tab);
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  const trapTab = useModalFocusTrap(cardRef, bodyRef);

  return (
    <div
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="info-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card info-modal-card" ref={cardRef} onKeyDown={trapTab}>
        <div className="modal-header">
          <h2 id="info-modal-title" className="modal-title">
            {t.infoTitle}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.btnClose}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="info-tabs-row">
          <div className="modal-tabs" role="tablist" aria-label={t.infoTitle} onKeyDown={onTabKeyDown}>
            {TABS.map((id) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                id={`info-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="info-tabpanel"
                tabIndex={tab === id ? 0 : -1}
                className={`modal-tab-btn ${tab === id ? 'active' : ''}`}
                onClick={() => selectTab(id)}
              >
                {id === 'levels' ? t.infoTabLevels : t.infoTabControls}
              </button>
            ))}
          </div>
        </div>

        <div
          className="modal-body"
          ref={bodyRef}
          tabIndex={-1}
          id="info-tabpanel"
          role="tabpanel"
          aria-labelledby={`info-tab-${tab}`}
        >
          {tab === 'levels' ? (
            <>
              <section className="info-section">
                <h3 className="info-section-title">{t.infoLevelHeading}</h3>
                <div className="editorial-list">
                  {LEVELS.map((level) => (
                    <div key={level} className="editorial-level-row">
                      <span className={`meta-diff meta-diff-${level}`}>{t.difficultyLabels[level]}</span>
                      <div className="editorial-level-body">
                        <span className="editorial-level-summary">{t.infoLevelSummary[level]}</span>
                        <span className="editorial-equiv">
                          {t.infoLevelEquiv[level]}
                          <span className="editorial-equiv-sep" aria-hidden="true">
                            {' · '}
                          </span>
                          <span
                            className="editorial-equiv-native"
                            lang={language === 'ja' ? 'ja' : undefined}
                          >
                            {t.infoLevelNative[level]}
                          </span>
                        </span>
                        <span className="editorial-level-criteria">{t.infoLevelCriteria[level]}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="info-caveat">{t.infoLevelCaveat}</p>
              </section>

              <section className="info-section">
                <h3 className="info-section-title">{t.infoCategoryHeading}</h3>
                <div className="editorial-list">
                  <div className="editorial-cat-row">
                    <div className="editorial-cat-main">
                      <span className="editorial-cat-name">{t.categoryLabels.beginner}</span>
                      <span className="info-row-desc">{t.categoryDescriptions.beginner}</span>
                    </div>
                  </div>
                  {PACK_CATS.map((catId) => (
                    <div key={catId} className="editorial-cat-row">
                      <div className="editorial-cat-main">
                        <span className="editorial-cat-name">{t.categoryLabels[catId]}</span>
                        <span className="info-row-desc">{t.infoCategoryCriteria[catId]}</span>
                      </div>
                    </div>
                  ))}
                  <div className="editorial-cat-row">
                    <div className="editorial-cat-main">
                      <span className="editorial-cat-name">{t.categoryLabels.words}</span>
                      <span className="info-row-desc">{t.categoryDescriptions.words}</span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="info-section">
                <h3 className="info-section-title">{t.infoCorpusHeading}</h3>
                <p className="info-paragraph">
                  {t.infoCorpusBody}
                </p>
                <p className="info-paragraph">{t.infoFuriganaNote}</p>
              </section>
            </>
          ) : (
            <>
              <section className="info-section">
                <h3 className="info-section-title">{t.infoShortcutsHeading}</h3>
                <div className="editorial-shortcuts-grid">
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Tab</span>
                      <span className="editorial-shortcut-or">/</span>
                      <span className="kbd">Esc</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutRestart}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Space</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutPeek}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Ctrl+Enter</span>
                    </span>
                    <span className="info-row-desc">
                      {language === 'ja'
                        ? 'エンドレスを終了して結果を見る'
                        : 'Finish Endless run and view results'}
                    </span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Alt+Space</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutPeekIme}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Alt+F</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutFurigana}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Backspace</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutClear}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Enter</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutEnter}</span>
                  </div>
                  <div className="editorial-shortcut-row">
                    <span className="editorial-shortcut-keys">
                      <span className="kbd">Esc</span>
                    </span>
                    <span className="info-row-desc">{t.infoShortcutClose}</span>
                  </div>
                </div>
              </section>


              <section className="info-section">
                <h3 className="info-section-title">{t.infoInputLabel}</h3>
                <p className="info-paragraph">{t.infoInputDesc}</p>
              </section>

              <section className="info-section">
                <h3 id="info-focus-label" className="info-section-title">{t.infoFocusLabel}</h3>
                <div className="editorial-focus-row">
                  <span className="info-row-desc">{t.infoFocusDesc}</span>
                  <div
                    className="popover-segments popover-segments-binary"
                    role="group"
                    aria-labelledby="info-focus-label"
                    data-focus-toggle="modal"
                  >
                    <button
                      type="button"
                      className={`popover-seg ${!focusMode ? 'active' : ''}`}
                      onClick={() => {
                        if (focusMode) onToggleFocusMode();
                      }}
                      aria-pressed={!focusMode}
                    >
                      {t.stateOff}
                    </button>
                    <button
                      type="button"
                      className={`popover-seg ${focusMode ? 'active' : ''}`}
                      onClick={() => {
                        if (!focusMode) onToggleFocusMode();
                      }}
                      aria-pressed={focusMode}
                    >
                      {t.stateOn}
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>

        <div className="modal-footer">
          <span className="panel-subtitle">墨打 · Sumiuchi</span>
          <button type="button" className="editorial-btn-primary" onClick={onClose}>
            {t.btnClose}
          </button>
        </div>
      </div>
    </div>
  );
}
