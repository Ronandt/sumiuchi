import { Fragment, useMemo, useState } from 'react';
import type { RunResult, SentenceItem, WordReveal } from '../types';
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
import { HISTORY_COLUMN_COUNT, HistoryCells, HistoryTableHead } from './HistoryTable';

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

function modeSortRank(label: string): number {
  const idx = CANONICAL_MODE_ORDER.indexOf(label);
  return idx === -1 ? CANONICAL_MODE_ORDER.length : idx;
}

export function HistoryModal({
  history,
  bests: _bests,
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
  const [tab, setTab] = useState<'stats' | 'history' | 'reveals'>('stats');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  //clearing is permanent, so it takes a second click
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportStatus, setExportStatus] = useState<'copied' | 'error' | null>(null);
  const levelInfo = computeLevel(profileStats.totalChars);
  const avgWpm = getAverageWpm(profileStats);
  const avgKpm = getAverageKpm(profileStats);
  const driveSyncEnabled = isGoogleSyncConfigured();
  const revealedWords = useMemo(() => getRevealCounts(history), [history]);
  const exportReveals = async () => {
    setExportStatus(null);
    const rows = revealedWords.map(({ vocab, furigana }) => `${vocab}\t${furigana}`).join('\n');
    try {
      await navigator.clipboard.writeText(rows);
      setExportStatus('copied');
    } catch {
      setExportStatus('error');
    }
  };

  const revealsContent = revealedWords.length === 0 ? (
    <div className="editorial-empty">{t.historyRevealsEmpty}</div>
  ) : (
    <div className="profile-reveals-content">
      <div className="profile-reveals-actions">
        <span className="profile-reveals-copy-status" role="status" aria-live="polite">
          {exportStatus === 'copied'
            ? t.historyExportCopied
            : exportStatus === 'error'
              ? t.historyExportFailed
              : ''}
        </span>
        <button
          type="button"
          className="editorial-btn-secondary"
          onClick={exportReveals}
          title="Copies vocabulary and furigana as tab-separated text"
        >
          {t.historyExportReveals}
        </button>
      </div>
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
              <tr key={reveal.vocab}>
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
    </div>
  );

  const recentAccSlice = history.slice(0, 10);
  const avgAccuracy =
    recentAccSlice.length > 0
      ? Math.round(
          recentAccSlice.reduce((sum, r) => sum + r.accuracy, 0) / recentAccSlice.length
        )
      : null;

  //per-mode best KPM (note to self don't mix incomparable modes)
  const { modeBests, bestIdByMode } = useMemo(() => {
    const map = new Map<string, { modeLabel: string; kpm: number; bestId: string }>();
    for (const item of history) {
      const existing = map.get(item.modeLabel);
      if (!existing || item.kpm > existing.kpm) {
        map.set(item.modeLabel, {
          modeLabel: item.modeLabel,
          kpm: item.kpm,
          bestId: item.id,
        });
      }
    }
    const idMap = new Map<string, string>();
    for (const [m, entry] of map.entries()) {
      idMap.set(m, entry.bestId);
    }
    const sorted = Array.from(map.values()).sort(
      (a, b) => modeSortRank(a.modeLabel) - modeSortRank(b.modeLabel)
    );
    return { modeBests: sorted, bestIdByMode: idMap };
  }, [history]);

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
      <div className="modal-card history-modal-card">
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
          <div className="modal-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'stats'}
              className={`modal-tab-btn ${tab === 'stats' ? 'active' : ''}`}
              onClick={() => {
                setTab('stats');
                setConfirmClear(false);
              }}
            >
              {language === 'en' ? 'Stats' : '統計'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              className={`modal-tab-btn ${tab === 'history' ? 'active' : ''}`}
              onClick={() => setTab('history')}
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
              type="button"
              role="tab"
              aria-selected={tab === 'reveals'}
              className={`modal-tab-btn ${tab === 'reveals' ? 'active' : ''}`}
              onClick={() => {
                setTab('reveals');
                setConfirmClear(false);
              }}
            >
              {t.historyTabReveals}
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

        <div className="modal-body">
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
                      {language === 'en' ? 'Best WPM' : '最高 WPM'}
                    </span>
                    <span className="summary-value">
                      {profileStats.bestWpm > 0 ? profileStats.bestWpm : '-'}
                    </span>
                    <span className="summary-sub">
                      {profileStats.bestKpm > 0 ? `${profileStats.bestKpm} KPM` : '-'}
                    </span>
                  </div>

                  <div className="summary-metric">
                    <span className="summary-label">
                      {language === 'en' ? 'Avg WPM' : '平均 WPM'}
                    </span>
                    <span className="summary-value">{avgWpm > 0 ? avgWpm : '-'}</span>
                    <span className="summary-sub">{avgKpm > 0 ? `${avgKpm} KPM` : '-'}</span>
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
                    {language === 'en' ? 'Best KPM by mode' : 'モード別ベスト KPM'}
                  </span>
                  <div className="mode-bests-grid" data-mode-bests="true">
                    {modeBests.map((entry) => (
                      <div key={entry.modeLabel} className="mode-best-stat">
                        <span className="mode-best-name">
                          {formatModeLabel(entry.modeLabel, language)}
                        </span>
                        <span className="mode-best-kpm">{entry.kpm}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : tab === 'history' && history.length === 0 ? (
            <div className="editorial-empty">{t.historyEmpty}</div>
          ) : tab === 'history' ? (
            <div className="history-table-wrap">
              <table className="history-table">
                <HistoryTableHead language={language} />
                <tbody>
                  {history.map((item) => {
                    const reveals = Array.isArray(item.reveals) ? item.reveals : [];
                    const revealsBySentenceText = new Map<string, WordReveal[]>();
                    for (const reveal of reveals) {
                      const sentenceReveals = revealsBySentenceText.get(reveal.sentenceText);
                      if (sentenceReveals) sentenceReveals.push(reveal);
                      else revealsBySentenceText.set(reveal.sentenceText, [reveal]);
                    }
                    const hasSentences = Boolean(item.sentences && item.sentences.length > 0);
                    const isExpanded = hasSentences && expandedId === item.id;
                    const isPb = bestIdByMode.get(item.modeLabel) === item.id;
                    return (
                      <Fragment key={item.id}>
                        <tr
                          className={
                            hasSentences
                              ? `history-row-expandable ${isExpanded ? 'is-expanded' : ''}`
                              : undefined
                          }
                          onClick={
                            hasSentences
                              ? () => setExpandedId(isExpanded ? null : item.id)
                              : undefined
                          }
                          title={hasSentences ? t.historyExpandHint : undefined}
                          aria-expanded={hasSentences ? isExpanded : undefined}
                          data-history-row={item.id}
                        >
                          <HistoryCells
                            item={item}
                            language={language}
                            isPersonalBest={isPb}
                            dateLead={
                              hasSentences && (
                                <span className="history-chevron" aria-hidden="true">
                                  {isExpanded ? '▾' : '▸'}
                                </span>
                              )
                            }
                          />
                        </tr>
                        {isExpanded && item.sentences && (
                          <tr className="history-drawer-row">
                            <td colSpan={HISTORY_COLUMN_COUNT}>
                              <div className="history-drawer" data-history-drawer={item.id}>
                                {item.sentences.length > 1 && (
                                  <div className="history-drawer-top">
                                    <span className="panel-subtitle">
                                      {language === 'en'
                                        ? `${item.sentences.length} lines`
                                        : `${item.sentences.length}文`}
                                    </span>
                                    <button
                                      type="button"
                                      className="history-retry-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onRetrySentences(item.sentences!);
                                      }}
                                      data-history-retry-all="true"
                                    >
                                      {t.historyRetryAll}
                                    </button>
                                  </div>
                                )}
                                <div className="history-sentence-list">
                                  {item.sentences.map((sent, idx) => (
                                    <div key={`${item.id}-${idx}`} className="history-sentence-item">
                                      <div className="history-sentence-info">
                                        <span className="history-sentence-text" lang="ja">
                                          {sent.text}
                                        </span>
                                        {sent.source && (
                                          <span className="history-sentence-source">{sent.source}</span>
                                        )}
                                        {revealsBySentenceText.has(sent.text) && (
                                          <div className="history-reveal-list">
                                            <span className="history-reveal-heading">{t.historyRevealsLabel}</span>
                                            {(revealsBySentenceText.get(sent.text) ?? []).map(
                                              (reveal, revealIndex) => (
                                                <div
                                                  key={`${item.id}-${idx}-${revealIndex}`}
                                                  className="history-reveal-row"
                                                  lang="ja"
                                                >
                                                  <span className="history-reveal-vocab">{reveal.vocab}</span>
                                                  <span className="history-reveal-reading">{reveal.furigana}</span>
                                                </div>
                                              )
                                            )}
                                          </div>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        className="history-retry-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onRetrySentences([sent]);
                                        }}
                                        data-history-retry-single="true"
                                      >
                                        {t.historyRetry}
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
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
