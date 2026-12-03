import { useEffect, useRef } from 'react';
import type { SessionMode, UserSettings } from '../types';
import { JIS_KANA_CODE_MAP } from '../engine/jisKanaTable';

export interface GlobalKeyHandlers {
  modalOpen: boolean;
  displayOpen: boolean;
  blocked: boolean;
  showingResults: boolean;
  //run ended (results may not be on screen yet)
  isFinished: () => boolean;
  msSinceFinish: () => number;
  hasStarted: boolean;
  mode: SessionMode;
  inputMode: UserSettings['inputMode'];
  closeModals: () => void;
  closeDisplay: () => void;
  restart: () => void;
  retry: () => void;
  finishEndless: () => void;
  toggleAllFurigana: () => void;
  backspace: () => void;
  peek: () => void;
  imeDetected: () => void;
  romaji: (key: string) => void;
  kana: (code: string, shiftKey: boolean, rawKey: string) => void;
}

//window-level keyboard routing: modals first, then shortcuts, then typing
export function useGlobalKeys(handlers: GlobalKeyHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const h = ref.current;
      if (h.modalOpen) {
        if (e.key === 'Escape') h.closeModals();
        return;
      }
      if (h.displayOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          h.closeDisplay();
        }
        return;
      }
      if (h.blocked) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isImeInput = target?.classList?.contains('ime-hidden-input') ?? false;
      // soft keyboards send keydown Unidentified so touch input types via input events instead
      const isTouchInput = target?.classList?.contains('touch-romaji-input') ?? false;
      if ((tag === 'INPUT' && !isImeInput && !isTouchInput) || tag === 'TEXTAREA') return;

      if ((e.key === 'Tab' || e.key === 'Escape') && !e.isComposing) {
        e.preventDefault();
        h.restart();
        return;
      }

      if (h.showingResults) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        //lock R after results pop up so it doesn't move user back when an accidental r keystroke happens
        if (h.msSinceFinish() < 240) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          h.restart();
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          h.retry();
        }
        return;
      }

      if (h.isFinished()) return;

      if ((e.shiftKey || e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing && h.mode.type === 'endless' && h.hasStarted) {
        e.preventDefault();
        h.finishEndless();
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyF' && !e.isComposing) {
        e.preventDefault();
        h.toggleAllFurigana();
        return;
      }

      if (h.inputMode === 'ime' || isTouchInput) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        h.backspace();
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) h.peek();
        return;
      }
      if (e.key === 'Process' || e.isComposing) {
        h.imeDetected();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (h.inputMode === 'kana') {
        if (e.key.length !== 1 && !(e.code in JIS_KANA_CODE_MAP)) return;
        e.preventDefault();
        h.kana(e.code, e.shiftKey, e.key);
        return;
      }
      if (e.key.length !== 1) return;
      e.preventDefault();
      h.romaji(e.key);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
