// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HistoryModal } from './HistoryModal';
import { EMPTY_PROFILE } from '../utils/profileStats';
import type { RunResult } from '../types';

afterEach(() => cleanup());

const runs: RunResult[] = Array.from({ length: 120 }, (_, i) => ({
  id: `r${i}`,
  timestamp: 1_700_000_000_000 - i * 60_000,
  category: 'everyday',
  modeLabel: '30s',
  kpm: 200 + i,
  wpm: 40,
  accuracy: 98,
  correctKeystrokes: 100,
  mistypes: 2,
  sentencesCompleted: 3,
  maxStreak: 20,
  durationSeconds: 30,
  kpmHistory: [],
  mistypedKana: {},
}));

describe('HistoryModal history tab', () => {
  it('shows 50 runs at a time with a show-more control', () => {
    render(
      <HistoryModal
        history={runs}
        bests={{}}
        profileStats={EMPTY_PROFILE}
        googleUser={null}
        syncBusy={false}
        syncPaused={false}
        syncError={null}
        language="en"
        onGoogleSync={vi.fn()}
        onGoogleSignOut={vi.fn()}
        onRetrySentences={vi.fn()}
        onClearHistory={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(document.getElementById('history-tab-history')!);
    const rows = () => document.querySelectorAll('[data-history-row]').length;
    expect(rows()).toBe(50);

    fireEvent.click(screen.getByText('Show 50 more · 50 of 120'));
    expect(rows()).toBe(100);
    fireEvent.click(screen.getByText('Show 20 more · 100 of 120'));
    expect(rows()).toBe(120);
    expect(document.querySelector('[data-history-more]')).toBeNull();
  });

  it('keeps SpeedTrendChart SVG node count O(1) even with 500 runs', () => {
    const manyRuns: RunResult[] = Array.from({ length: 500 }, (_, i) => ({
      ...runs[0],
      id: `m${i}`,
      timestamp: 1_700_000_000_000 - i * 60_000,
      kpm: 180 + (i % 90),
    }));
    render(
      <HistoryModal
        history={manyRuns}
        bests={{}}
        profileStats={EMPTY_PROFILE}
        googleUser={null}
        syncBusy={false}
        syncPaused={false}
        syncError={null}
        language="en"
        onGoogleSync={vi.fn()}
        onGoogleSignOut={vi.fn()}
        onRetrySentences={vi.fn()}
        onClearHistory={vi.fn()}
        onClose={vi.fn()}
      />
    );
    const chartSvg = document.querySelector('.profile-trend-svg');
    expect(chartSvg).not.toBeNull();
    //dots must be batched into a single <path>, not 500 individual <circle> elements
    expect(chartSvg!.querySelectorAll('circle').length).toBeLessThanOrEqual(4);
    expect(chartSvg!.querySelectorAll('path').length).toBeGreaterThanOrEqual(1);
  });
});
