import type { ReactNode } from 'react';
import type { CategoryId, RunResult } from '../types';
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
      <td className="num muted-num">{item.reveals?.length ?? 0}</td>
    </>
  );
}
