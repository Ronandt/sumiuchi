import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { RunResult, SentenceItem } from '../types';
import type { PersonalBestsMap } from '../utils/storage';
import {
  computeLevel,
  getAverageKpm,
  getAverageWpm,
  type ProfileStats,
} from '../utils/profileStats';
import { getRevealCounts } from '../utils/revealStats';
import { isGoogleSyncConfigured, type GoogleUserInfo } from '../utils/googleDriveSync';
import { formatModeLabel, getUiCopy, type UiLanguage } from '../utils/i18n';
import { getNextTabOnKeyDown, useModalFocusTrap } from '../utils/useModalFocusTrap';
import { getBestIdByMode, HistoryRunRow, HistoryTableHead } from './HistoryTable';
import { CategoryBreakdownTable, SpeedTrendChart } from './ProfileStatsCharts';

interface HistoryModalProps {
  history: RunResult[];
  bests: PersonalBestsMap;
  profileStats: ProfileStats;
  googleUser: GoogleUserInfo | null;
  syncBusy: boolean;
  //linked account whose token expired or was never renewed this visit
  syncPaused: boolean;
  syncError: string | null;
  language: UiLanguage;
  onGoogleSync: () => void;
  onGoogleSignOut: () => void;
  onRetrySentences: (sentences: SentenceItem[]) => void;
  onClearHistory: () => void;
  onClose: () => void;
  //true while closing fade plays
  closing?: boolean;
}

const CANONICAL_MODE_ORDER = [
  '15s',
  '30s',
  '60s',
  '120s',
  '1文',
  '5文',
  '10文',
  '20文',
  '10語',
  '25語',
  '50語',
  '100語',
  'エンドレス',
];

//rendering all 500 runs at once made the tab slow to open
const HISTORY_PAGE_SIZE = 50;

type HistoryTab = 'stats' | 'history' | 'reveals';
const HISTORY_TABS: HistoryTab[] = ['stats', 'history', 'reveals'];

function modeSortRank(label: string): number {
  const idx = CANONICAL_MODE_ORDER.indexOf(label);
  return idx === -1 ? CANONICAL_MODE_ORDER.length : idx;
}

export function HistoryModal({
  history,
  bests,
  profileStats,
  googleUser,
  syncBusy,
  syncPaused,
  syncError,
  language,
  onGoogleSync,
  onGoogleSignOut,
  onRetrySentences,
  onClearHistory,
  onClose,
  closing = false,
}: HistoryModalProps) {
  const t = getUiCopy(language);
  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<HistoryTab, HTMLButtonElement | null>>({
    stats: null,
    history: null,
    reveals: null,
  });
  const trapTab = useModalFocusTrap(cardRef, bodyRef);

  const [tab, setTab] = useState<HistoryTab>('stats');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [runsShown, setRunsShown] = useState(HISTORY_PAGE_SIZE);
  const toggleRun = useCallback((id: string) => setExpandedId((cur) => (cur === id ? null : id)), []);
  //clearing is permanent, so it takes a second click
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportStatus, setExportStatus] = useState<'copied' | 'error' | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const exportTokenRef = useRef(0);
  const levelInfo = computeLevel(profileStats.totalChars);
  const avgWpm = getAverageWpm(profileStats);
  const avgKpm = getAverageKpm(profileStats);
  const driveSyncEnabled = isGoogleSyncConfigured();
  const revealedWords = useMemo(
    () => (tab === 'reveals' ? getRevealCounts(history, profileStats.reveals) : []),
    [tab, history, profileStats.reveals]
  );

  const selectTab = (next: HistoryTab) => {
    setTab(next);
    if (next !== 'history') {
      setConfirmClear(false);
      setRunsShown(HISTORY_PAGE_SIZE);
    }
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = getNextTabOnKeyDown(e.key, HISTORY_TABS, tab);
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  useEffect(() => {
    exportTokenRef.current += 1;
    setExportStatus(null);
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = null;
    }
  }, [tab]);

  useEffect(
    () => () => {
      exportTokenRef.current += 1;
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    },
    []
  );

  const buildRevealsTsv = () =>
    revealedWords.map(({ vocab, furigana }) => `${vocab}\t${furigana}`).join('\n');

  const exportReveals = async () => {
    const token = ++exportTokenRef.current;
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = null;
    }
    setExportStatus(null);
    try {
      await navigator.clipboard.writeText(buildRevealsTsv());
      if (exportTokenRef.current !== token) return;
      setExportStatus('copied');
    } catch {
      if (exportTokenRef.current !== token) return;
      setExportStatus('error');
    }
    exportTimerRef.current = window.setTimeout(() => {
      if (exportTokenRef.current !== token) return;
      setExportStatus(null);
      exportTimerRef.current = null;
    }, 2500);
  };

  const downloadReveals = () => {
    const blob = new Blob([buildRevealsTsv() + '\n'], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sumiuchi-reveals.tsv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    //delay revoke so async downloaders (Safari/Firefox) don't read a dead URL
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const revealsContent = revealedWords.length === 0 ? (
    <div className="editorial-empty">{t.historyRevealsEmpty}</div>
  ) : (
    <div className="history-table-wrap">
      <table className="history-table profile-reveal-table">
        <thead>
          <tr>
            <th>{t.historyRevealLevelLabel}</th>
            <th>{t.historyRevealVocabLabel}</th>
            <th>{t.historyRevealFuriganaLabel}</th>
            <th className="num">{t.historyRevealCountLabel}</th>
          </tr>
        </thead>
        <tbody>
          {revealedWords.map((reveal) => (
            <tr key={`${reveal.vocab}\t${reveal.furigana}`}>
              <td>
                {reveal.level !== null ? (
                  <span className={`meta-diff meta-diff-${reveal.level}`}>Lv.{reveal.level}</span>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
              <td className="profile-reveal-vocab" lang="ja">{reveal.vocab}</td>
              <td className="profile-reveal-reading" lang="ja">{reveal.furigana}</td>
              <td className="num profile-reveal-count">{reveal.count.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const recentAccSlice = history.slice(0, 10);
  const avgAccuracy =
    recentAccSlice.length > 0
      ? Math.round(
          recentAccSlice.reduce((sum, r) => sum + r.accuracy, 0) / recentAccSlice.length
        )
      : null;

  //per-mode best KPM & WPM combining all-time persisted bests with recent history
  const bestIdByMode = useMemo(() => (tab === 'history' ? getBestIdByMode(history) : new Map<string, string>()), [tab, history]);
  const modeBests = useMemo(() => {
    const map = new Map<string, { modeLabel: string; kpm: number; wpm: number }>();
    for (const [key, best] of Object.entries(bests)) {
      const sep = key.indexOf(':');
      if (sep === -1) continue;
      const modeLabel = key.slice(sep + 1);
      if (!modeLabel) continue;
      const existing = map.get(modeLabel);
      if (!existing || best.kpm > existing.kpm) {
        map.set(modeLabel, {
          modeLabel,
          kpm: best.kpm,
          wpm: best.wpm,
        });
      }
    }
    for (const item of history) {
      const existing = map.get(item.modeLabel);
      if (!existing || item.kpm > existing.kpm) {
        map.set(item.modeLabel, { modeLabel: item.modeLabel, kpm: item.kpm, wpm: item.wpm });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => modeSortRank(a.modeLabel) - modeSortRank(b.modeLabel)
    );
  }, [bests, history]);

  return (
    <div
      className={`modal-backdrop ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card history-modal-card" ref={cardRef} onKeyDown={trapTab}>
        <div className="modal-header">
          <h2 id="history-modal-title" className="modal-title">
            {t.historyTitle}
          </h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t.btnClose}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="info-tabs-row">
          <div
            className="modal-tabs"
            role="tablist"
            aria-label={t.historyTitle}
            onKeyDown={onTabKeyDown}
          >
            <button
              ref={(el) => {
                tabRefs.current.stats = el;
              }}
              type="button"
              role="tab"
              id="history-tab-stats"
              aria-selected={tab === 'stats'}
              aria-controls="history-tabpanel"
              tabIndex={tab === 'stats' ? 0 : -1}
              className={`modal-tab-btn ${tab === 'stats' ? 'active' : ''}`}
              onClick={() => selectTab('stats')}
            >
              {language === 'en' ? 'Stats' : '統計'}
            </button>
            <button
              ref={(el) => {
                tabRefs.current.history = el;
              }}
              type="button"
              role="tab"
              id="history-tab-history"
              aria-selected={tab === 'history'}
              aria-controls="history-tabpanel"
              tabIndex={tab === 'history' ? 0 : -1}
              className={`modal-tab-btn ${tab === 'history' ? 'active' : ''}`}
              onClick={() => selectTab('history')}
            >
              {language === 'en'
                ? history.length > 0
                  ? `History (${history.length})`
                  : 'History'
                : history.length > 0
                  ? `記録 (${history.length})`
                  : '記録'}
            </button>
            <button
              ref={(el) => {
                tabRefs.current.reveals = el;
              }}
              type="button"
              role="tab"
              id="history-tab-reveals"
              aria-selected={tab === 'reveals'}
              aria-controls="history-tabpanel"
              tabIndex={tab === 'reveals' ? 0 : -1}
              className={`modal-tab-btn ${tab === 'reveals' ? 'active' : ''}`}
              onClick={() => selectTab('reveals')}
            >
              {revealedWords.length > 0
                ? `${t.historyTabReveals} (${revealedWords.length})`
                : t.historyTabReveals}
            </button>
          </div>
          {driveSyncEnabled && (
            <div className="profile-sync-area">
              {googleUser ? (
                <>
                  <button
                    type="button"
                    className="quiet-action"
                    onClick={onGoogleSync}
                    disabled={syncBusy}
                    aria-busy={syncBusy}
                    title={
                      syncPaused
                        ? language === 'en'
                          ? 'Sync is paused. Reconnect to keep your stats backed up to Google Drive'
                          : '同期が一時停止中です。再接続するとGoogleドライブへの保存を再開します'
                        : language === 'en'
                          ? 'Sync now with Google Drive'
                          : '今すぐGoogleドライブと同期'
                    }
                  >
                    {syncBusy ? <SyncSpinner /> : syncPaused ? <CloudOffIcon /> : <CloudCheckIcon />}
                    {syncBusy
                      ? language === 'en'
                        ? 'Syncing'
                        : '同期中'
                      : syncPaused
                        ? `${googleUser.name} · ${language === 'en' ? 'Reconnect' : '再接続'}`
                        : `${googleUser.name} · ${language === 'en' ? 'Synced' : '同期済'}`}
                  </button>
                  <span className="profile-sync-sep" aria-hidden="true" />
                  <button
                    type="button"
                    className="quiet-action"
                    onClick={onGoogleSignOut}
                    disabled={syncBusy}
                  >
                    {language === 'en' ? 'Sign out' : 'ログアウト'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="quiet-action"
                  onClick={onGoogleSync}
                  disabled={syncBusy}
                  aria-busy={syncBusy}
                >
                  {syncBusy ? <SyncSpinner /> : <CloudIcon />}
                  {syncBusy
                    ? language === 'en'
                      ? 'Connecting'
                      : '接続中'
                    : language === 'en'
                      ? 'Sync with Google'
                      : 'Googleで同期'}
                </button>
              )}
            </div>
          )}
        </div>

        <div
          className="modal-body"
          ref={bodyRef}
          tabIndex={-1}
          id="history-tabpanel"
          role="tabpanel"
          aria-labelledby={`history-tab-${tab}`}
        >
          {syncError && <div className="profile-sync-error">{syncError}</div>}

          {tab === 'stats' ? (
            <>
              <div className="profile-progress-block">
                <div className="profile-level-row">
                  <div className="profile-level-head">
                    <span className="profile-level-tag">Lv.{levelInfo.level}</span>
                    <span className="profile-level-next">
                      {language === 'en'
                        ? `${levelInfo.charsForNext.toLocaleString()} chars to Lv.${levelInfo.level + 1}`
                        : `Lv.${levelInfo.level + 1} まであと ${levelInfo.charsForNext.toLocaleString()} 字`}
                    </span>
                  </div>
                  <div className="profile-level-track" aria-hidden="true">
                    <div
                      className="profile-level-fill"
                      style={{ width: `${Math.round(levelInfo.ratio * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="profile-stats-grid">
                  <div className="summary-metric">
                    <span className="summary-label">
                      {language === 'en' ? 'Chars typed' : '総タイプ数'}
                    </span>
                    <span className="summary-value">{profileStats.totalChars.toLocaleString()}</span>
                    <span className="summary-sub">
                      {language === 'en'
                        ? `${profileStats.totalRuns} ${profileStats.totalRuns === 1 ? 'run' : 'runs'}`
                        : `${profileStats.totalRuns}回完了`}
                    </span>
                  </div>

                  <div className="summary-metric">
                    <span className="summary-label">
                      {language === 'en' ? 'Best speed' : '最高速度'}
                    </span>
                    <span className="summary-value">
                      {profileStats.bestKpm > 0 ? profileStats.bestKpm : '-'}
                      {profileStats.bestKpm > 0 && <span className="summary-unit">KPM</span>}
                    </span>
                    <span className="summary-sub">
                      {profileStats.bestWpm > 0 ? `${profileStats.bestWpm} WPM` : '-'}
                    </span>
                  </div>

                  <div className="summary-metric">
                    <span className="summary-label">
                      {language === 'en' ? 'Avg speed' : '平均速度'}
                    </span>
                    <span className="summary-value">
                      {avgKpm > 0 ? avgKpm : '-'}
                      {avgKpm > 0 && <span className="summary-unit">KPM</span>}
                    </span>
                    <span className="summary-sub">{avgWpm > 0 ? `${avgWpm} WPM` : '-'}</span>
                  </div>

                  <div className="summary-metric">
                    <span className="summary-label">
                      {language === 'en' ? 'Avg acc' : '平均正確率'}
                    </span>
                    <span className="summary-value">
                      {avgAccuracy !== null ? `${avgAccuracy}%` : '-'}
                    </span>
                    <span className="summary-sub">
                      {recentAccSlice.length > 0
                        ? language === 'en'
                          ? `last ${recentAccSlice.length} ${recentAccSlice.length === 1 ? 'run' : 'runs'}`
                          : `直近${recentAccSlice.length}回`
                        : language === 'en'
                          ? 'no runs yet'
                          : '記録なし'}
                    </span>
                  </div>
                </div>
              </div>

              {modeBests.length > 0 && (
                <div className="history-mode-bests-section">
                  <span className="summary-label">
                    {language === 'en' ? 'Best by mode' : 'モード別ベスト'}
                  </span>
                  <div className="mode-bests-grid" data-mode-bests="true">
                    {modeBests.map((entry) => (
                      <div key={entry.modeLabel} className="mode-best-stat">
                        <span className="mode-best-name">
                          {formatModeLabel(entry.modeLabel, language)}
                        </span>
                        <span className="mode-best-kpm">
                          {entry.kpm}
                          <span className="mode-best-unit">KPM</span>
                        </span>
                        <span className="mode-best-wpm">{entry.wpm} WPM</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <SpeedTrendChart history={history} language={language} />
              <CategoryBreakdownTable history={history} language={language} />
            </>
          ) : tab === 'history' && history.length === 0 ? (
            <div className="editorial-empty">{t.historyEmpty}</div>
          ) : tab === 'history' ? (
            <div className="history-table-wrap">
              <table className="history-table">
                <HistoryTableHead language={language} />
                <tbody>
                  {history.slice(0, runsShown).map((item) => (
                    <HistoryRunRow
                      key={item.id}
                      item={item}
                      language={language}
                      isPersonalBest={bestIdByMode.get(item.modeLabel) === item.id}
                      expanded={expandedId === item.id}
                      onToggle={toggleRun}
                      onRetrySentences={onRetrySentences}
                    />
                  ))}
                </tbody>
              </table>
              {history.length > runsShown && (
                <button
                  type="button"
                  className="quiet-action history-more-btn"
                  onClick={() => setRunsShown((n) => n + HISTORY_PAGE_SIZE)}
                  data-history-more="true"
                >
                  {language === 'en'
                    ? `Show ${Math.min(HISTORY_PAGE_SIZE, history.length - runsShown)} more · ${runsShown} of ${history.length}`
                    : `さらに${Math.min(HISTORY_PAGE_SIZE, history.length - runsShown)}件表示（${history.length}件中${runsShown}件）`}
                </button>
              )}
            </div>
          ) : revealsContent}
        </div>

        <div className="modal-footer">
          {tab === 'history' && history.length > 0 ? (
            confirmClear ? (
              <div className="history-clear-confirm">
                <span className="history-clear-question">
                  {language === 'en'
                    ? `Delete all ${history.length} runs? Your level and totals stay.`
                    : `${history.length}件の記録を削除しますか？レベルと累計は残ります。`}
                </span>
                <button
                  type="button"
                  className="quiet-danger-link is-armed"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                >
                  {language === 'en' ? 'Delete' : '削除'}
                </button>
                <button type="button" className="quiet-danger-link" onClick={() => setConfirmClear(false)}>
                  {language === 'en' ? 'Cancel' : 'キャンセル'}
                </button>
              </div>
            ) : (
              <button type="button" className="quiet-danger-link" onClick={() => setConfirmClear(true)}>
                {t.historyClearAll}
              </button>
            )
          ) : tab === 'reveals' && revealedWords.length > 0 ? (
            <div className="profile-reveals-actions">
              <button
                type="button"
                className="editorial-btn-secondary"
                onClick={exportReveals}
                title={t.historyExportRevealsTitle}
              >
                {t.historyExportReveals}
              </button>
              <button
                type="button"
                className="editorial-btn-secondary"
                onClick={downloadReveals}
                title={t.historyDownloadRevealsTitle}
              >
                {t.historyDownloadReveals}
              </button>
              {exportStatus && (
                <span className="profile-reveals-copy-status" role="status" aria-live="polite">
                  {exportStatus === 'copied' ? t.historyExportCopied : t.historyExportFailed}
                </span>
              )}
            </div>
          ) : (
            <span />
          )}
          <button type="button" className="editorial-btn-primary" onClick={onClose}>
            {t.btnClose}
          </button>
        </div>
      </div>
    </div>
  );
}

function CloudIcon() {
  return (
    <svg className="sync-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.75 4.75 0 0 1-.5 9.5Z" />
    </svg>
  );
}

function CloudCheckIcon() {
  return (
    <svg className="sync-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.75 4.75 0 0 1-.5 9.5Z" />
      <path d="m9.5 13 2 2 3.5-3.5" />
    </svg>
  );
}

function CloudOffIcon() {
  return (
    <svg className="sync-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.75 4.75 0 0 1-.5 9.5Z" />
      <path d="M4 4l16 16" />
    </svg>
  );
}

function SyncSpinner() {
  return <span className="sync-spinner" aria-hidden="true" />;
}
