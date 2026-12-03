import { useEffect, useState } from 'react';
import { computeLevel, type XpGain } from '../utils/profileStats';

interface HistoryNavButtonProps {
  label: string;
  title: string;
  level: number | null;
  levelUpLabel: string;
  xpGain: XpGain | null;
  onClick: () => void;
}

const LEAD_MS = 300;
const FILL_MS = 700;
const HOLD_MS = 1900;
const LEVEL_UP_HOLD_MS = 2800;

interface XpView {
  visible: boolean;
  level: number;
  ratio: number;
  animate: boolean;
  leveledUp: boolean;
}

const HIDDEN: XpView = { visible: false, level: 1, ratio: 0, animate: false, leveledUp: false };

const easeOut = (t: number) => 1 - (1 - t) ** 3;

//after a run the label briefly becomes "+342 xp  Lv.4": the xp ticks up while the underline fills,
//and a level-up lands the new Lv like a hanko stamp
export function HistoryNavButton({ label, title, level, levelUpLabel, xpGain, onClick }: Readonly<HistoryNavButtonProps>) {
  const [view, setView] = useState<XpView>(HIDDEN);
  const [shownXp, setShownXp] = useState(0);

  useEffect(() => {
    if (!xpGain || xpGain.toChars <= xpGain.fromChars) return;
    const gained = xpGain.toChars - xpGain.fromChars;
    const from = computeLevel(xpGain.fromChars);
    const to = computeLevel(xpGain.toChars);
    const levelUp = to.level > from.level;
    const timers: number[] = [];
    let raf = 0;
    const at = (ms: number, next: Partial<XpView>) =>
      timers.push(window.setTimeout(() => setView((v) => ({ ...v, ...next })), ms));

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShownXp(gained);
      setView({ visible: true, level: to.level, ratio: to.ratio, animate: false, leveledUp: levelUp });
      at(levelUp ? LEVEL_UP_HOLD_MS : HOLD_MS, { visible: false });
      return () => timers.forEach((id) => window.clearTimeout(id));
    }

    setShownXp(0);
    setView({ visible: true, level: from.level, ratio: from.ratio, animate: false, leveledUp: false });
    let t = LEAD_MS;
    if (levelUp) {
      at(t, { ratio: 1, animate: true });
      t += FILL_MS;
      at(t, { level: to.level, ratio: 0, animate: false, leveledUp: true });
      t += 50;
    }
    at(t, { ratio: to.ratio, animate: true });
    const countMs = t + FILL_MS - LEAD_MS;
    at(t + FILL_MS + (levelUp ? LEVEL_UP_HOLD_MS : HOLD_MS), { visible: false });

    //count runs across both fills so the number lands as the bar does
    timers.push(
      window.setTimeout(() => {
        const start = performance.now();
        const tick = (now: number) => {
          const p = Math.min(1, (now - start) / countMs);
          setShownXp(Math.round(gained * easeOut(p)));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }, LEAD_MS)
    );

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      cancelAnimationFrame(raf);
    };
  }, [xpGain]);

  //final xp text, kept invisible so the label doesn't grow while it counts up
  const gained = xpGain ? xpGain.toChars - xpGain.fromChars : 0;
  const xpLevel = view.visible ? view.level : (level ?? 1);

  return (
    <button
      type="button"
      className={`nav-action nav-history ${view.visible ? 'is-xp' : ''} ${view.leveledUp ? 'is-level-up' : ''}`}
      onClick={onClick}
      title={title}
    >
      <span className="nav-swap">
        <span className="nav-swap-item nav-swap-default" aria-hidden={view.visible}>
          {label}
          {level !== null ? <span className="nav-count">Lv.{level}</span> : null}
        </span>
        <span className="nav-swap-item nav-swap-xp" aria-hidden={!view.visible}>
          <span className="nav-xp-gain">
            <span>{view.leveledUp ? levelUpLabel : `+${shownXp.toLocaleString()} xp`}</span>
            <span className="nav-xp-sizer" aria-hidden="true">{`+${gained.toLocaleString()} xp`}</span>
          </span>
          <span className={`nav-count nav-xp-level ${view.leveledUp ? 'is-stamped' : ''}`}>
            {'Lv.'}
            <span key={xpLevel} className={view.leveledUp ? 'nav-lv-roll' : undefined}>
              {xpLevel}
            </span>
          </span>
        </span>
      </span>
      <span className="nav-xp-bar" aria-hidden="true">
        <span
          className={`nav-xp-fill ${view.animate ? 'is-animating' : ''}`}
          style={{ transform: `scaleX(${view.ratio})` }}
        />
      </span>
    </button>
  );
}
