import { useEffect, useState, type RefObject } from 'react';
import type { SessionMode } from '../types';

const KPM_SAMPLE_WARMUP_SEC = 3;

interface UseSessionTimerOptions {
  active: boolean;
  mode: SessionMode;
  startedAtRef: RefObject<number | null>;
  finishedRef: RefObject<boolean>;
  getCorrectKeystrokes: () => number;
  kpmHistoryRef: RefObject<number[]>;
  lastSampledSecRef: RefObject<number>;
  onTimeUp: (seconds: number) => void;
}

//ticks elapsed session time, samples KPM after warmup, and finishes timed runs when time expires
export function useSessionTimer({
  active,
  mode,
  startedAtRef,
  finishedRef,
  getCorrectKeystrokes,
  kpmHistoryRef,
  lastSampledSecRef,
  onTimeUp,
}: UseSessionTimerOptions) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active) return;

    const interval = window.setInterval(() => {
      if (!startedAtRef.current || finishedRef.current) return;
      const now = Date.now();
      const elapsed = now - startedAtRef.current;
      setElapsedMs(elapsed);

      const elapsedSec = Math.floor(elapsed / 1000);
      //skip the first few seconds or 3 keystrokes over 1s looks like 900 kpm on the chart
      if (elapsedSec > lastSampledSecRef.current && elapsedSec >= KPM_SAMPLE_WARMUP_SEC) {
        lastSampledSecRef.current = elapsedSec;
        const currentKpm = Math.round((getCorrectKeystrokes() / elapsedSec) * 60);
        kpmHistoryRef.current.push(currentKpm);
      }

      if (mode.type === 'time' && elapsed >= mode.seconds * 1000) {
        onTimeUp(mode.seconds);
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [
    active,
    mode,
    startedAtRef,
    finishedRef,
    getCorrectKeystrokes,
    kpmHistoryRef,
    lastSampledSecRef,
    onTimeUp,
  ]);

  return { elapsedMs, setElapsedMs };
}
