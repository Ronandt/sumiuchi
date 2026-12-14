import { useCallback, useEffect, useRef, useState } from 'react';

//focus mode: chrome fades while typing; moving the mouse >8px or opening any overlay brings it back
export function useFocusMode(enabled: boolean, overlayOpen: boolean) {
  const [active, setActive] = useState(false);
  //enter runs on every keystroke; a same-value setState there still queues a render, and a burst of
  //fast keys piles those up until react throws "maximum update depth"
  const activeRef = useRef(false);
  const originRef = useRef<{ x: number; y: number } | null>(null);

  const exit = useCallback(() => {
    originRef.current = null;
    if (!activeRef.current) return;
    activeRef.current = false;
    setActive(false);
  }, []);

  const enter = useCallback(() => {
    if (!enabled || overlayOpen || activeRef.current) return;
    originRef.current = null;
    activeRef.current = true;
    setActive(true);
  }, [enabled, overlayOpen]);

  useEffect(() => {
    if (!enabled || overlayOpen) exit();
  }, [enabled, overlayOpen, exit]);

  useEffect(() => {
    if (!active) return;
    const onMouseMove = (e: MouseEvent) => {
      if (!originRef.current) {
        originRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - originRef.current.x, e.clientY - originRef.current.y) > 8) exit();
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [active, exit]);

  return { active: enabled && active && !overlayOpen, enter, exit };
}
