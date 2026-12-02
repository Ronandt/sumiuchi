import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { CategoryId, RunResult, SentenceItem } from '../types';
import { formatModeLabel, getUiCopy, type UiLanguage } from '../utils/i18n';
import { useExitTransition } from '../utils/useExitTransition';
import { getBestIdByMode, HistoryRunRow, HistoryTableHead } from './HistoryTable';
import { ShareCardModal } from './ShareCardModal';

interface ResultsScreenProps {
  result: RunResult;
  isNewBest: boolean;
  source?: string | null;
  history: RunResult[];
  language: UiLanguage;
  onRestart: () => void;
  //replay the same line(s)
  onRetry: () => void;
  onRetrySentences?: (sentences: SentenceItem[]) => void;
  onClearHistory: () => void;
}

//full list lives in HistoryModal
const RECENT_RUNS_SHOWN = 8;

const NICE_STEPS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500, 1000, 2000];

function computeNiceScale(rawMin: number, rawMax: number): [number, number, number] {
  const safeMax = Math.max(rawMax, 60);
  const safeMin = Math.max(0, Math.min(rawMin, safeMax));
  const paddedMin = Math.max(0, safeMin - 10);

  for (const step of NICE_STEPS) {
    const snap = step % 50 === 0 ? 50 : step % 25 === 0 ? 25 : step;
    const minTick = Math.max(0, Math.floor(paddedMin / snap) * snap);
    const maxTick = minTick + step * 2;
    if (maxTick >= safeMax) {
      return [minTick, minTick + step, maxTick];
    }
  }

  const fallbackStep = Math.ceil((safeMax - paddedMin) / 2 / 500) * 500 || 500;
  const minTick = Math.max(0, Math.floor(paddedMin / 500) * 500);
  return [minTick, minTick + fallbackStep, minTick + fallbackStep * 2];
}

function NewBestHanko({ label }: { label: string }) {
  return (
    <svg
      className="new-best-hanko"
      viewBox="0 0 36 36"
      width="24"
      height="24"
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      <defs>
        <filter id="best-hanko-rough" x="-12%" y="-12%" width="124%" height="124%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.16"
            numOctaves="3"
            seed="13"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.25"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id="best-hanko-text" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.18"
            numOctaves="2"
            seed="13"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="0.6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
      {/*seal*/}
      <rect
        x="3"
        y="3"
        width="30"
        height="30"
        rx="4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        filter="url(#best-hanko-rough)"
      />
      <text
        x="18"
        y="19"
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
        fontFamily="'Noto Serif JP', 'Hiragino Mincho ProN', serif"
        fontSize="19.5"
        fontWeight="600"
        filter="url(#best-hanko-text)"
      >
        新
      </text>
    </svg>
  );
}

function PerfectMaru() {
  return (
    <svg
      className="perfect-maru"
      viewBox="0 0 36 36"
      width="28"
      height="28"
      aria-hidden="true"
    >
      <defs>
        <filter id="maru-brush" x="-12%" y="-12%" width="124%" height="124%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.14"
            numOctaves="2"
            seed="5"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.15"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
      <path
        d="M 18 5.2 C 25.4 5.2, 30.8 10.7, 30.8 18.1 C 30.8 25.4, 25.1 30.8, 17.8 30.8 C 10.6 30.8, 5.2 25.3, 5.2 17.9 C 5.2 11.4, 10.1 6.1, 16.4 5.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        filter="url(#maru-brush)"
      />
    </svg>
  );
}

function KpmSparkline({ data, avgKpm }: { data: number[]; avgKpm: number }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  //measure the actual width so the svg fills its grid column instead doing whatever it wants
  const [width, setWidth] = useState(520);
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      setWidth(Math.max(240, Math.round(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pointsData = data.length >= 2 ? data : data.length === 1 ? [data[0], data[0]] : [avgKpm, avgKpm];
  const height = 150;
  //tick labels sit at x=0 to line up with title
  const padLeft = 34;
  const padRight = 6;
  const padY = 18;
  const innerW = width - padLeft - padRight;
  const innerH = height - padY * 2;

  const rawMin = Math.min(...pointsData, avgKpm);
  const rawMax = Math.max(...pointsData, avgKpm, 60);
  const [minVal, midVal, maxVal] = computeNiceScale(rawMin, rawMax);
  const range = Math.max(1, maxVal - minVal);
  const ticks = [maxVal, midVal, minVal];

  const coords = pointsData.map((val, i) => {
    const x = padLeft + (i / (pointsData.length - 1)) * innerW;
    const y = padY + innerH - ((val - minVal) / range) * innerH;
    return { x, y, val };
  });

  const polylinePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const avgY = padY + innerH - ((avgKpm - minVal) / range) * innerH;
  const peakVal = Math.max(...pointsData);

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    //map through screen CTM so hover works even before resize observer fires hmm
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return;
    const svgX = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()).x;
    const clampedRatio = Math.max(0, Math.min(1, (svgX - padLeft) / innerW));
    const idx = Math.round(clampedRatio * (coords.length - 1));
    setHoveredIdx(idx);
  };

  const hoveredPoint = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <svg
      ref={svgRef}
      className="sparkline-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`KPM sparkline (avg ${avgKpm}, peak ${peakVal})`}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoveredIdx(null)}
    >
      {/*no area fill and y-axis doesn't start at 0 cuz filling down would exaggerate tiny speed swings*/}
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

      <line
        x1={padLeft}
        y1={avgY}
        x2={width - padRight}
        y2={avgY}
        stroke="var(--text-muted)"
        strokeOpacity="0.45"
        strokeDasharray="4 4"
      />

      <polyline
        fill="none"
        stroke="var(--chart-line)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylinePoints}
      />

      {hoveredPoint && (
        <g pointerEvents="none">
          <line
            x1={hoveredPoint.x}
            y1={padY}
            x2={hoveredPoint.x}
            y2={padY + innerH}
            stroke="var(--border-strong)"
            strokeWidth="1"
          />
          <circle
            cx={hoveredPoint.x}
            cy={hoveredPoint.y}
            r="3.2"
            fill="var(--bg)"
            stroke="var(--chart-line)"
            strokeWidth="1.8"
          />
          <text
            x={Math.max(padLeft + 24, Math.min(width - padRight - 24, hoveredPoint.x))}
            y={Math.max(12, hoveredPoint.y - 9)}
            textAnchor="middle"
            fill="var(--text-primary)"
            fontSize="10"
            fontWeight="600"
            fontFamily="var(--font-mono)"
          >
            {hoveredPoint.val} KPM
          </text>
        </g>
      )}
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 10V2.5M5 5.2 8 2.2l3 3" />
      <path d="M3.5 8.5v4.2c0 .7.6 1.3 1.3 1.3h6.4c.7 0 1.3-.6 1.3-1.3V8.5" />
    </svg>
  );
}

export function ResultsScreen({
  result,
  isNewBest,
  source,
  history,
  language,
  onRestart,
  onRetry,
  onRetrySentences,
  onClearHistory,
}: ResultsScreenProps) {
  const t = getUiCopy(language);
  const [linesExpanded, setLinesExpanded] = useState(false);

  const getCategoryLabel = (categoryId: string): string =>
    t.categoryLabels[categoryId as CategoryId] ?? categoryId;

  const typedSentences = result.sentences ?? [];
  const isSingleTypedLine = typedSentences.length === 1;
  const showTypedList = isSingleTypedLine || linesExpanded;

  const runReveals = useMemo(() => {
    const raw = Array.isArray(result.reveals) ? result.reveals : [];
    const seen = new Map<string, { vocab: string; furigana: string }>();
    for (const r of raw) {
      if (!r.vocab || !r.furigana) continue;
      const key = `${r.vocab}\t${r.furigana}`;
      if (!seen.has(key)) seen.set(key, { vocab: r.vocab, furigana: r.furigana });
    }
    return Array.from(seen.values());
  }, [result.reveals]);

  const mistypedEntries = Object.entries(result.mistypedKana)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const maxMistypeCount = mistypedEntries.length > 0 ? mistypedEntries[0][1] : 1;

  const displayModeLabel = formatModeLabel(result.modeLabel, language);

  const [shareOpen, setShareOpen] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const bestIdByMode = useMemo(() => getBestIdByMode(history), [history]);
  const share = useExitTransition(shareOpen);

  return (
    <section className="results-container" aria-label="Results">
      <div className="results-strip">
        <div className="results-metric">
          <div className="results-metric-label">KPM</div>
          <div className="results-metric-value results-metric-hero">
            <span>{result.kpm}</span>
            {isNewBest && <NewBestHanko label={t.resultsNewBest} />}
          </div>
          <div className="results-metric-sub">keys / min</div>
        </div>

        <div className="results-metric">
          <div className="results-metric-label">WPM</div>
          <div className="results-metric-value">{result.wpm}</div>
          <div className="results-metric-sub">words / min</div>
        </div>

        <div className="results-metric">
          <div className="results-metric-label">Accuracy</div>
          <div className="results-metric-value">{result.accuracy}%</div>
          <div className="results-metric-sub">
            {t.resultsCorrectMistypes(result.correctKeystrokes, result.mistypes)}
          </div>
        </div>

        <div className="results-metric">
          <div className="results-metric-label">Max streak</div>
          <div className="results-metric-value">{result.maxStreak}</div>
          <div className="results-metric-sub">{t.resultsMaxStreakSub}</div>
        </div>

        <div className="results-metric">
          <div className="results-metric-label">Completed</div>
          <div className="results-metric-value">{result.sentencesCompleted}</div>
          <div className="results-metric-sub">
            {result.durationSeconds}s · {displayModeLabel}
          </div>
        </div>
        <div className="results-metric">
          <div className="results-metric-label">Reveals</div>
          <div className="results-metric-value">{result.reveals?.length ?? 0}</div>
          <div className="results-metric-sub">{t.resultsRevealsSub}</div>
        </div>
      </div>

      <div className="results-grid">
        <div className="results-section">
          <div className="panel-header">
            <h2 className="panel-title">{t.resultsKpmChartTitle}</h2>
            <span className="panel-subtitle">
              {getCategoryLabel(result.category)} · {displayModeLabel}
            </span>
          </div>
          <KpmSparkline data={result.kpmHistory} avgKpm={result.kpm} />
        </div>

        <div className="results-section">
          <div className="panel-header">
            <h2 className="panel-title">{t.resultsMistypedTitle}</h2>
            <span className="panel-subtitle">{t.resultsMistypedSub}</span>
          </div>

          {mistypedEntries.length === 0 ? (
            <div className="editorial-perfect">
              <PerfectMaru />
              <div className="editorial-perfect-copy">
                <div className="editorial-perfect-title">{t.resultsPerfect}</div>
                <div className="editorial-perfect-sub">
                  {language === 'ja'
                    ? `正確率 100% · ${result.correctKeystrokes}打鍵`
                    : `100% accuracy · ${result.correctKeystrokes} clean keys`}
                </div>
              </div>
            </div>
          ) : (
            <div className="mistype-list">
              {mistypedEntries.map(([kana, count]) => (
                <div key={kana} className="mistype-row">
                  <span className="mistype-kana" lang="ja">
                    {kana}
                  </span>
                  <div className="mistype-bar-track">
                    <div
                      className="mistype-bar-fill"
                      style={{ width: `${(count / maxMistypeCount) * 100}%` }}
                    />
                  </div>
                  <span className="mistype-count">{t.resultsMistypeTimes(count)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="results-actions">
        <div className="results-buttons">
          <button type="button" className="editorial-btn-primary" onClick={onRestart}>
            {result.modeLabel === '1文' ? t.resultsNextSentence : t.resultsNewRun}{' '}
            <span className="kbd-inv">Enter</span>
          </button>
          <button type="button" className="editorial-btn-secondary" onClick={onRetry}>
            {t.resultsRetry} <span className="kbd-inv">R</span>
          </button>
          <button
            type="button"
            className="editorial-btn-secondary results-share-btn"
            onClick={() => setShareOpen(true)}
          >
            <ShareIcon />
            {t.resultsShare}
          </button>
        </div>
        {source && !isSingleTypedLine && (
          <span className="meta-source">
            {t.resultsSourcePrefix}
            {source}
          </span>
        )}
      </div>

      {typedSentences.length > 0 && (
        <div className="results-typed-block">
          {isSingleTypedLine ? (
            <div className="results-typed-single">
              <span className="results-typed-label">
                {language === 'ja' ? 'タイプした文' : 'Line typed'}
              </span>
              <p className="results-typed-text" lang="ja">
                {typedSentences[0].text}
              </p>
              {typedSentences[0].source && (
                <span className="results-typed-source">{typedSentences[0].source}</span>
              )}
            </div>
          ) : (
            <>
              <button
                type="button"
                className="results-typed-toggle"
                onClick={() => setLinesExpanded((open) => !open)}
                aria-expanded={linesExpanded}
              >
                <span className="results-typed-chevron" aria-hidden="true">
                  {linesExpanded ? '▾' : '▸'}
                </span>
                <span>
                  {language === 'ja'
                    ? `タイプした文（${typedSentences.length}）`
                    : `Lines typed (${typedSentences.length})`}
                </span>
              </button>
              {showTypedList && (
                <ol className="results-typed-list">
                  {typedSentences.map((sent, idx) => (
                    <li key={`${sent.id}-${idx}`} className="results-typed-item">
                      <span className="results-typed-text" lang="ja">
                        {sent.text}
                      </span>
                      {sent.source && (
                        <span className="results-typed-source">{sent.source}</span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
          {runReveals.length > 0 && (
            <div className="history-reveal-list results-reveal-list">
              <span className="history-reveal-label">{t.historyRevealsLabel}</span>
              {runReveals.map((r) => (
                <ruby key={`${r.vocab}-${r.furigana}`} className="history-reveal" lang="ja">
                  {r.vocab}
                  <rt>{r.furigana}</rt>
                </ruby>
              ))}
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="results-history-block">
          <div className="panel-header">
            <h2 className="panel-title">{t.resultsRecentTitle}</h2>
            {confirmClear ? (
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
                <button
                  type="button"
                  className="quiet-danger-link"
                  onClick={() => setConfirmClear(false)}
                >
                  {language === 'en' ? 'Cancel' : 'キャンセル'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="quiet-danger-link"
                onClick={() => setConfirmClear(true)}
              >
                {t.resultsClearHistory}
              </button>
            )}
          </div>
          <div className="history-table-wrap">
            <table
              className={`history-table ${history.length > RECENT_RUNS_SHOWN ? 'history-table-truncated' : ''}`}
            >
              <HistoryTableHead language={language} />
              <tbody>
                {history.slice(0, RECENT_RUNS_SHOWN).map((item) => (
                  <HistoryRunRow
                    key={item.id}
                    item={item}
                    language={language}
                    isPersonalBest={bestIdByMode.get(item.modeLabel) === item.id}
                    expanded={expandedRunId === item.id}
                    onToggle={() => setExpandedRunId(expandedRunId === item.id ? null : item.id)}
                    onRetrySentences={onRetrySentences}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {share.mounted && (
        <ShareCardModal
          result={result}
          language={language}
          categoryLabel={getCategoryLabel(result.category)}
          modeLabel={displayModeLabel}
          isNewBest={isNewBest}
          excerpt={typedSentences[0]?.text}
          closing={share.closing}
          onClose={() => setShareOpen(false)}
        />
      )}
    </section>
  );
}
