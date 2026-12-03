import { useState, type Dispatch, type SetStateAction } from 'react';
import type { EpubImportOptions } from '../../utils/epubImporter';
import type { UiCopy } from '../../utils/i18n';

export const MAX_SENTENCE_OPTIONS = [1, 5, 10, 20, 0];

//ime and jis-kana boards type ０-９; number inputs would drop them
export const toAsciiDigits = (s: string) =>
  s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, '');

interface ControlProps {
  options: EpubImportOptions;
  setOptions: Dispatch<SetStateAction<EpubImportOptions>>;
  isEn: boolean;
}

//order + sentences per session: how a book is drawn, shared by import and the saved-book panel
export function EpubDrawControls({ options, setOptions, isEn }: Readonly<ControlProps>) {
  //raw text so typing "3" on the way to "35" doesn't snap; only valid numbers commit
  const [countInput, setCountInput] = useState(() =>
    options.maxSentences > 0 && !MAX_SENTENCE_OPTIONS.includes(options.maxSentences) ? String(options.maxSentences) : ''
  );

  return (
    <>
      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Order' : '順序'}</span>
        <div className="popover-segments" role="group" aria-label={isEn ? 'Order' : '順序'}>
          {(['sequential', 'shuffled'] as const).map((order) => (
            <button
              key={order}
              type="button"
              aria-pressed={options.order === order}
              className={`popover-seg ${options.order === order ? 'active' : ''}`}
              onClick={() => setOptions((o) => ({ ...o, order }))}
            >
              {order === 'sequential' ? (isEn ? 'Sequential' : '先頭から') : isEn ? 'Shuffled' : 'ランダム'}
            </button>
          ))}
        </div>
      </div>
      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Per session' : '1回の文数'}</span>
        <div className="popover-segments" role="group" aria-label={isEn ? 'Per session' : '1回の文数'}>
          {MAX_SENTENCE_OPTIONS.map((cnt) => (
            <button
              key={cnt}
              type="button"
              aria-pressed={options.maxSentences === cnt}
              className={`popover-seg popover-seg-num ${options.maxSentences === cnt && countInput === '' ? 'active' : ''}`}
              onClick={() => {
                setCountInput('');
                setOptions((o) => ({ ...o, maxSentences: cnt }));
              }}
            >
              {cnt === 0 ? (isEn ? 'All' : 'すべて') : cnt}
            </button>
          ))}
          <input
            type="text"
            inputMode="numeric"
            className={`epub-num-input epub-count-input ${countInput !== '' ? 'is-set' : ''}`}
            placeholder={isEn ? 'Custom' : '指定'}
            aria-label={isEn ? 'Custom sentences per session' : '1回の文数を指定'}
            value={countInput}
            onChange={(e) => {
              const raw = toAsciiDigits(e.target.value);
              const n = Number(raw);
              if (Number.isInteger(n) && n >= 1) {
                setCountInput(raw);
                setOptions((o) => ({ ...o, maxSentences: n }));
              } else if (raw === '') {
                setCountInput('');
                setOptions((o) => ({
                  ...o,
                  maxSentences: MAX_SENTENCE_OPTIONS.includes(o.maxSentences) ? o.maxSentences : 20,
                }));
              }
            }}
          />
        </div>
      </div>
    </>
  );
}

const MIN_LEN = 8;
const MAX_MIN_LEN = 120;
const MAX_LEN = 150;
//max always stays at least this far above min
const LEN_GAP = 5;

//length range + ateji: which sentences get extracted from a new book
export function EpubFilterControls({ options, setOptions, isEn, t }: Readonly<ControlProps & { t: UiCopy }>) {
  const [minInput, setMinInput] = useState(String(options.minLength));
  const [maxInput, setMaxInput] = useState(String(options.maxLength));

  const commitMin = (min: number) => {
    const nextMax = Math.max(options.maxLength, Math.min(MAX_LEN, min + LEN_GAP));
    if (nextMax !== options.maxLength) setMaxInput(String(nextMax));
    setOptions((o) => ({ ...o, minLength: min, maxLength: Math.max(o.maxLength, nextMax) }));
  };

  return (
    <>
      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Length (chars)' : '文字数'}</span>
        <div className="epub-len-inputs">
          <input
            type="text"
            inputMode="numeric"
            className="epub-num-input"
            value={minInput}
            onChange={(e) => {
              const raw = toAsciiDigits(e.target.value);
              setMinInput(raw);
              const n = Number(raw);
              if (raw !== '' && n >= MIN_LEN && n <= MAX_MIN_LEN) commitMin(n);
            }}
            onBlur={() => {
              const n = Number(minInput);
              const min = minInput !== '' && Number.isFinite(n) ? Math.min(MAX_MIN_LEN, Math.max(MIN_LEN, n)) : 15;
              setMinInput(String(min));
              commitMin(min);
            }}
            aria-label="Min length"
          />
          <span className="meta-sep">–</span>
          <input
            type="text"
            inputMode="numeric"
            className="epub-num-input"
            value={maxInput}
            onChange={(e) => {
              const raw = toAsciiDigits(e.target.value);
              setMaxInput(raw);
              const n = Number(raw);
              if (raw !== '' && n >= options.minLength + LEN_GAP && n <= MAX_LEN) {
                setOptions((o) => ({ ...o, maxLength: n }));
              }
            }}
            onBlur={() => {
              const n = Number(maxInput);
              const floor = Math.min(MAX_LEN, options.minLength + LEN_GAP);
              const max = maxInput !== '' && Number.isFinite(n) ? Math.min(MAX_LEN, Math.max(floor, n)) : Math.max(floor, 75);
              setMaxInput(String(max));
              setOptions((o) => ({ ...o, maxLength: max }));
            }}
            aria-label="Max length"
          />
        </div>
      </div>

      <div className="epub-param-row">
        <span className="popover-label">{isEn ? 'Skip ateji' : '当て字を除外'}</span>
        <OnOffToggle
          label={isEn ? 'Skip ateji' : '当て字を除外'}
          value={options.skipAteji}
          onChange={(skipAteji) => setOptions((o) => ({ ...o, skipAteji }))}
          t={t}
        />
      </div>
    </>
  );
}

export function OnOffToggle({
  label,
  value,
  onChange,
  t,
}: Readonly<{ label: string; value: boolean; onChange: (v: boolean) => void; t: UiCopy }>) {
  return (
    <div className="popover-segments popover-segments-binary" role="group" aria-label={label}>
      <button type="button" className={`popover-seg ${!value ? 'active' : ''}`} onClick={() => onChange(false)} aria-pressed={!value}>
        {t.stateOff}
      </button>
      <button type="button" className={`popover-seg ${value ? 'active' : ''}`} onClick={() => onChange(true)} aria-pressed={value}>
        {t.stateOn}
      </button>
    </div>
  );
}
