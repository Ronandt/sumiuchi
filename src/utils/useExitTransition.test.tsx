// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useExitTransition } from './useExitTransition';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useExitTransition', () => {
  it('mounts synchronously on the same render pass when open flips true (never drops a frame)', () => {
    const snapshots: Array<{ open: boolean; mounted: boolean; closing: boolean }> = [];

    function Probe({ open }: { open: boolean }) {
      const state = useExitTransition(open, 140);
      snapshots.push({ open, ...state });
      return <div data-mounted={state.mounted} data-closing={state.closing} />;
    }

    const { rerender } = render(<Probe open={false} />);
    expect(snapshots.at(-1)).toEqual({ open: false, mounted: false, closing: false });

    snapshots.length = 0;
    rerender(<Probe open={true} />);

    //invariant: no render pass may ever observe open=true with mounted=false
    expect(snapshots.some((s) => s.open && !s.mounted)).toBe(false);
    expect(snapshots.at(-1)).toEqual({ open: true, mounted: true, closing: false });
  });

  it('maintains open => mounted && !closing across rapid open/close sequences', () => {
    vi.useFakeTimers();
    const violations: string[] = [];

    function Probe({ open }: { open: boolean }) {
      const { mounted, closing } = useExitTransition(open, 140);
      if (open && (!mounted || closing)) {
        violations.push(`open=true produced mounted=${mounted}, closing=${closing}`);
      }
      return null;
    }

    const { rerender } = render(<Probe open={false} />);
    const sequence = [true, false, true, false, false, true, false, true];
    for (const next of sequence) {
      rerender(<Probe open={next} />);
      //interleave partial and full timer advances to cover mid-exit reopens
      act(() => {
        vi.advanceTimersByTime(next ? 20 : 60);
      });
    }
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(violations).toEqual([]);
  });
});
