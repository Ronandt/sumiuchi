import { Fragment, memo, type ReactNode } from 'react';
import type { CategoryId, RunResult, SentenceItem, WordReveal } from '../types';
import { formatModeLabel, getUiCopy, type UiLanguage } from '../utils/i18n';

//shared history table bits for Results and HistoryModal
export function formatRunDate(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

//drawer rows etc
export const HISTORY_COLUMN_COUNT = 8;

export function HistoryTableHead({ language }: { language: UiLanguage }) {
  const t = getUiCopy(language);
  return (
    <thead>
      <tr>
        <th>{t.colDate}</th>
        <th>{t.colCategory}</th>
        <th>{t.colMode}</th>
        <th className="num">{t.colKpm}</th>
        <th className="num">{t.colWpm}</th>
        <th className="num">{t.colAccuracy}</th>
        <th className="num">{t.colCompleted}</th>
        <th className="num">{t.colReveals}</th>
      </tr>
    </thead>
  );
}

interface HistoryCellsProps {
  item: RunResult;
  language: UiLanguage;
  dateLead?: ReactNode;
  isPersonalBest?: boolean;
}

//cells
export function HistoryCells({ item, language, dateLead, isPersonalBest = false }: HistoryCellsProps) {
  const t = getUiCopy(language);
  const categoryLabel = t.categoryLabels[item.category as CategoryId] ?? item.category;
  return (
    <>
      <td className="mono history-date">
        {dateLead}
        {formatRunDate(item.timestamp)}
      </td>
      <td>{categoryLabel}</td>
      <td className="mode-cell">{formatModeLabel(item.modeLabel, language)}</td>
      <td className="num kpm-cell">
        {isPersonalBest && (
          <span className="pb-tag" data-pb-badge="true">
            PB
          </span>
        )}
        <span className="kpm-val">{item.kpm}</span>
      </td>
      <td className="num muted-num">{item.wpm}</td>
      <td className="num muted-num">{item.accuracy}%</td>
      <td className="num muted-num">
        {language === 'en' ? item.sentencesCompleted : `${item.sentencesCompleted}文`}
      </td>
      <td className="num muted-num">
        {(item.reveals?.length ?? 0) > 0 ? (
          item.reveals!.length
        ) : (
          <span className="muted">—</span>
        )}
      </td>
    </>
  );
}

//PB badge goes on the fastest run of each mode
export function getBestIdByMode(history: RunResult[]): Map<string, string> {
  const best = new Map<string, RunResult>();
  for (const item of history) {
    const cur = best.get(item.modeLabel);
    if (!cur || item.kpm > cur.kpm) best.set(item.modeLabel, item);
  }
  return new Map([...best].map(([mode, item]) => [mode, item.id]));
}

interface HistoryRunRowProps {
  item: RunResult;
  language: UiLanguage;
  isPersonalBest?: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
  onRetrySentences?: (sentences: SentenceItem[]) => void;
}

//one run: summary row + expandable lines with their revealed readings.
//memo'd so expanding one of hundreds of rows doesn't re-render the rest
export const HistoryRunRow = memo(function HistoryRunRow({
  item,
  language,
  isPersonalBest = false,
  expanded,
  onToggle,
  onRetrySentences,
}: HistoryRunRowProps) {
  const t = getUiCopy(language);
  const sentences = item.sentences ?? [];
  const canExpand = sentences.length > 0;
  const isOpen = canExpand && expanded;
  const toggle = () => onToggle(item.id);

  const revealsByText = new Map<string, WordReveal[]>();
  const seenRevealKeysByText = new Map<string, Set<string>>();
  for (const r of isOpen && Array.isArray(item.reveals) ? item.reveals : []) {
    if (!r.vocab || !r.furigana) continue;
    let seen = seenRevealKeysByText.get(r.sentenceText);
    if (!seen) {
      seen = new Set<string>();
      seenRevealKeysByText.set(r.sentenceText, seen);
    }
    const key = `${r.vocab}\t${r.furigana}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = revealsByText.get(r.sentenceText);
    if (list) list.push(r);
    else revealsByText.set(r.sentenceText, [r]);
  }

  return (
    <Fragment>
      <tr
        className={canExpand ? `history-row-expandable ${isOpen ? 'is-expanded' : ''}` : undefined}
        onClick={canExpand ? toggle : undefined}
        onKeyDown={
          canExpand
            ? (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                if ((e.target as HTMLElement | null)?.closest('button, a')) return;
                e.preventDefault();
                toggle();
              }
            : undefined
        }
        tabIndex={canExpand ? 0 : undefined}
        title={canExpand ? t.historyExpandHint : undefined}
        aria-expanded={canExpand ? isOpen : undefined}
        data-history-row={item.id}
      >
        <HistoryCells
          item={item}
          language={language}
          isPersonalBest={isPersonalBest}
          dateLead={
            canExpand && (
              <span className="history-chevron" aria-hidden="true">
                {isOpen ? '▾' : '▸'}
              </span>
            )
          }
        />
      </tr>
      {isOpen && (
        <tr className="history-drawer-row">
          <td colSpan={HISTORY_COLUMN_COUNT}>
            <div className="history-drawer" data-history-drawer={item.id}>
              {sentences.length > 1 && onRetrySentences && (
                <div className="history-drawer-top">
                  <span>{language === 'en' ? `${sentences.length} lines` : `${sentences.length}文`}</span>
                  <button
                    type="button"
                    className="history-retry-btn"
                    onClick={() => onRetrySentences(sentences)}
                    data-history-retry-all="true"
                  >
                    {t.historyRetryAll}
                  </button>
                </div>
              )}
              <ul className="history-sentence-list">
                {sentences.map((sent, idx) => {
                  const reveals = revealsByText.get(sent.text) ?? [];
                  return (
                    <li key={`${item.id}-${idx}`} className="history-sentence-item">
                      <div className="history-sentence-main">
                        <p className="history-sentence-text" lang="ja">
                          {sent.text}
                        </p>
                        {sent.source && <p className="history-sentence-source">{sent.source}</p>}
                        {reveals.length > 0 && (
                          <p className="history-reveal-list" lang="ja">
                            <span className="history-reveal-label">{t.historyRevealsLabel}</span>
                            {reveals.map((r, i) => (
                              <ruby key={i} className="history-reveal">
                                {r.vocab}
                                <rt>{r.furigana}</rt>
                              </ruby>
                            ))}
                          </p>
                        )}
                      </div>
                      {onRetrySentences && (
                        <button
                          type="button"
                          className="history-retry-btn"
                          onClick={() => onRetrySentences([sent])}
                          data-history-retry-single="true"
                        >
                          {t.historyRetry}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
});
