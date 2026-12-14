import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const TICK_MS = 150;

//re-renders only the calling leaf, and only when the shown number actually changes
function useClockValue(running: boolean, compute: () => number): number {
  const computeRef = useRef(compute);
  const [, setTick] = useState(0);
  const value = compute();
  const shownRef = useRef(value);
  useLayoutEffect(() => {
    computeRef.current = compute;
    shownRef.current = value;
  });

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (computeRef.current() !== shownRef.current) setTick((n) => n + 1);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  return value;
}

interface ClockProps {
  running: boolean;
  getElapsedMs: () => number;
}

export function RemainingSeconds({ running, getElapsedMs, totalSeconds }: ClockProps & { totalSeconds: number }) {
  const left = useClockValue(running, () =>
    Math.max(0, Math.ceil((totalSeconds * 1000 - getElapsedMs()) / 1000))
  );
  return <>{left}</>;
}

export function LiveKpm({ running, getElapsedMs, correctKeystrokes }: ClockProps & { correctKeystrokes: number }) {
  const kpm = useClockValue(running, () => {
    if (!running) return 0;
    //floor at half a second so the first keys don't read as thousands of kpm
    const elapsedSec = Math.max(getElapsedMs() / 1000, 0.5);
    return Math.round((correctKeystrokes / elapsedSec) * 60);
  });
  return <>{kpm}</>;
}
