import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { RunResult } from '../types';
import { formatModeLabel, getUiCopy, type UiLanguage } from '../utils/i18n';
import {
  buildSpeedTrend,
  computeNiceScale,
  getCategoryBreakdown,
  getTrendModeOptions,
} from '../utils/profileCharts';
import { formatRunDate } from './HistoryTable';

const ROLLING_WINDOW = 10;

interface SpeedTrendChartProps {
  history: readonly RunResult[];
  language: UiLanguage;
}

export function SpeedTrendChart({ history, language }: SpeedTrendChartProps) {
  const t = getUiCopy(language);
  const modeOptions = useMemo(() => getTrendModeOptions(history), [history]);
  const [modeFilter, setModeFilter] = useState<string>('all');
  const activeFilter =
    modeFilter === 'all' || modeOptions.includes(modeFilter) ? modeFilter : 'all';

  const points = useMemo(
    () => buildSpeedTrend(history, activeFilter, ROLLING_WINDOW),
    [history, activeFilter]
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(560);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const canRender = history.length >= 2 && points.length >= 2;

  useEffect(() => {
    setHoveredIdx(null);
  }, [points]);

  useLayoutEffect(() => {
    if (!canRender) return;
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      setWidth(Math.max(240, Math.round(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [canRender]);

  if (!canRender) return null;

  const height = 148;
  const padLeft = 36;
  const padRight = 8;
  const padY = 14;
  const innerW = width - padLeft - padRight;
  const innerH = height - padY * 2;

  const allVals = points.flatMap((p) => [p.kpm, p.avgKpm]);
  const [minVal, midVal, maxVal] = computeNiceScale(
    Math.min(...allVals),
    Math.max(...allVals, 60)
  );
  const range = Math.max(1, maxVal - minVal);
  const ticks = [maxVal, midVal, minVal];

  const coords = points.map((p, i) => {
    const x = padLeft + (i / (points.length - 1)) * innerW;
    const rawY = padY + innerH - ((p.kpm - minVal) / range) * innerH;
    const avgY = padY + innerH - ((p.avgKpm - minVal) / range) * innerH;
    return { x, rawY, avgY, point: p };
  });

  const avgLinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.avgY.toFixed(1)}`).join(' ');
  const dotRadius = points.length > 80 ? 1.7 : 2.2;
  const dotOpacity = points.length > 80 ? 0.28 : 0.42;

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return;
    const svgX = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()).x;
    const ratio = Math.max(0, Math.min(1, (svgX - padLeft) / innerW));
    setHoveredIdx(Math.round(ratio * (coords.length - 1)));
  };

  const hovered = hoveredIdx !== null && hoveredIdx < coords.length ? coords[hoveredIdx] : null;
  const latest = points[points.length - 1];
  const winCount = Math.min(ROLLING_WINDOW, points.length);

  return (
    <div className="profile-section" data-profile-trend="true">
      <div className="profile-section-head">
        <span className="summary-label">
          {language === 'en' ? 'Speed over time' : '速度の推移'}
        </span>
        {modeOptions.length > 1 && (
          <div
            className="profile-chart-filters"
            role="group"
            aria-label={language === 'en' ? 'Filter chart by mode' : 'モードで絞り込み'}
          >
            <button
              type="button"
              className={`profile-filter-btn ${activeFilter === 'all' ? 'active' : ''}`}
              aria-pressed={activeFilter === 'all'}
              onClick={() => {
                setModeFilter('all');
                setHoveredIdx(null);
              }}
            >
              {language === 'en' ? 'All modes' : '全モード'}
            </button>
            {modeOptions.map((m) => (
              <button
                key={m}
                type="button"
                className={`profile-filter-btn ${activeFilter === m ? 'active' : ''}`}
                aria-pressed={activeFilter === m}
                onClick={() => {
                  setModeFilter(m);
                  setHoveredIdx(null);
                }}
              >
                {formatModeLabel(m, language)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="profile-chart-readout">
        {hovered ? (
          <>
            <span className="profile-readout-muted">
              {formatRunDate(hovered.point.run.timestamp)}
            </span>
            <span className="profile-readout-strong">
              {hovered.point.kpm} KPM · {hovered.point.wpm} WPM
            </span>
            <span className="profile-readout-muted">{hovered.point.run.accuracy}%</span>
            <span className="profile-readout-muted">
              {language === 'en' ? 'avg' : '平均'} {hovered.point.avgKpm} KPM · {hovered.point.avgWpm} WPM
            </span>
            <span className="profile-readout-cat">
              {t.categoryLabels[hovered.point.run.category] ?? hovered.point.run.category}
            </span>
          </>
        ) : (
          <>
            <span className="profile-readout-muted">
              {language === 'en' ? `${winCount}-run avg` : `直近${winCount}回平均`}
            </span>
            <span className="profile-readout-strong">
              {latest.avgKpm} KPM · {latest.avgWpm} WPM
            </span>
            <span className="profile-readout-muted">
              {language === 'en' ? `${points.length} runs` : `${points.length}回`}
            </span>
          </>
        )}
      </div>

      <svg
        ref={svgRef}
        className="sparkline-svg profile-trend-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={
          language === 'en'
            ? `Speed trend over ${points.length} runs (latest rolling avg ${latest.avgKpm} KPM, ${latest.avgWpm} WPM)`
            : `${points.length}回の速度推移（直近平均 ${latest.avgKpm} KPM・${latest.avgWpm} WPM）`
        }
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {ticks.map((labelVal, idx) => {
          const y = padY + innerH * (idx / 2);
          return (
            <g key={labelVal}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="3 3"
              />
              <text
                x={0}
                y={y + 3}
                textAnchor="start"
                fill="var(--text-muted)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {labelVal}
              </text>
            </g>
          );
        })}

        <path
          d={coords.map((c) => `M${c.x.toFixed(1)},${c.rawY.toFixed(1)}h0`).join('')}
          fill="none"
          stroke="var(--text-muted)"
          strokeOpacity={dotOpacity}
          strokeWidth={dotRadius * 2}
          strokeLinecap="round"
        />

        <polyline
          fill="none"
          stroke="var(--chart-line)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={avgLinePoints}
        />

        {hovered && (
          <g pointerEvents="none">
            <line
              x1={hovered.x}
              y1={padY}
              x2={hovered.x}
              y2={padY + innerH}
              stroke="var(--border-strong)"
              strokeWidth="1"
            />
            <circle
              cx={hovered.x}
              cy={hovered.rawY}
              r="3"
              fill="var(--text-secondary)"
            />
            <circle
              cx={hovered.x}
              cy={hovered.avgY}
              r="3.4"
              fill="var(--bg)"
              stroke="var(--chart-line)"
              strokeWidth="1.8"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

interface CategoryBreakdownTableProps {
  history: readonly RunResult[];
  language: UiLanguage;
}

export function CategoryBreakdownTable({ history, language }: CategoryBreakdownTableProps) {
  const t = getUiCopy(language);
  const rows = useMemo(() => getCategoryBreakdown(history), [history]);
  if (rows.length === 0) return null;

  return (
    <div className="profile-section" data-profile-categories="true">
      <span className="summary-label">
        {language === 'en' ? 'By category' : 'カテゴリー別'}
      </span>
      <div className="history-table-wrap">
        <table className="history-table profile-cat-table">
          <thead>
            <tr>
              <th>{t.colCategory}</th>
              <th className="num">{language === 'en' ? 'Runs' : '回数'}</th>
              <th className="num">{language === 'en' ? 'Avg KPM' : '平均 KPM'}</th>
              <th className="num">{language === 'en' ? 'Avg WPM' : '平均 WPM'}</th>
              <th className="num">{t.colAccuracy}</th>
              <th className="num">{language === 'en' ? 'Reveals / line' : '読み表示 / 文'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.category}>
                <td>{t.categoryLabels[row.category] ?? row.category}</td>
                <td className="num muted-num">{row.runs}</td>
                <td className="num kpm-cell">{row.avgKpm}</td>
                <td className="num muted-num">{row.avgWpm}</td>
                <td className="num muted-num">{row.avgAccuracy}%</td>
                <td className="num muted-num">
                  {row.revealsPerLine !== null && row.revealsPerLine > 0 ? (
                    row.revealsPerLine.toFixed(1)
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
