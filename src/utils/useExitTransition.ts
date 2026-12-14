import { useEffect, useState } from 'react';


export const EXIT_TRANSITION_MS = 160;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

//mount for awhile for animation
export function useExitTransition(open: boolean, durationMs = EXIT_TRANSITION_MS) {
  const [mounted, setMounted] = useState(open);
  //sync during render when opening so the host doesn't double-render via useEffect
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open || !mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  return { mounted: open || mounted, closing: !open && mounted };
}
