import { useCallback, useEffect, type KeyboardEvent, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

//focuses the modal on open, restores focus to keyboard openers on close, and traps Tab within cardRef
export function useModalFocusTrap(
  cardRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreTo = opener?.matches(':focus-visible') ? opener : null;
    if (!cardRef.current?.contains(document.activeElement)) {
      const initial = initialFocusRef?.current ?? cardRef.current;
      initial?.focus({ preventScroll: true });
    }

    return () => {
      if (restoreTo && document.contains(restoreTo)) {
        restoreTo.focus({ preventScroll: true });
      }
    };
  }, [cardRef, initialFocusRef]);

  return useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Tab' || !cardRef.current) return;
      const items = Array.from(cardRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.tabIndex >= 0 && el.getClientRects().length > 0
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inItems = active instanceof HTMLElement && items.includes(active);

      if (e.shiftKey) {
        if (!inItems || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inItems || active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [cardRef]
  );
}

//shared ARIA tablist keyboard navigation (ArrowRight/ArrowLeft/Home/End)
export function getNextTabOnKeyDown<T extends string>(
  key: string,
  tabs: readonly T[],
  current: T
): T | null {
  const idx = tabs.indexOf(current);
  if (idx === -1 || tabs.length === 0) return null;
  if (key === 'ArrowRight') return tabs[(idx + 1) % tabs.length];
  if (key === 'ArrowLeft') return tabs[(idx - 1 + tabs.length) % tabs.length];
  if (key === 'Home') return tabs[0];
  if (key === 'End') return tabs[tabs.length - 1];
  return null;
}
