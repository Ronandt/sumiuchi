// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SavedBookPanel, type SavedBookSummary } from './SavedBookPanel';

afterEach(() => cleanup());

const book: SavedBookSummary = {
  id: 'b1',
  title: '本',
  position: 0,
  total: 100,
  order: 'sequential',
  perSession: 10,
  chapters: [
    { title: '一', start: 5 },
    { title: '二', start: 40 },
    { title: '三', start: 80 },
  ],
};

function renderPanel(startInput: string, onStartInputChange = vi.fn(), summary = book) {
  render(
    <SavedBookPanel
      book={summary}
      order="sequential"
      startInput={startInput}
      onStartInputChange={onStartInputChange}
      isEn
      drawControls={null}
      onContinue={vi.fn()}
      onDelete={vi.fn()}
    />
  );
  return onStartInputChange;
}

describe('SavedBookPanel chapters', () => {
  it('shows the chapter holding the start sentence and jumps to a picked chapter', () => {
    const onChange = renderPanel('50');
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('1');
    fireEvent.change(select, { target: { value: '2' } });
    expect(onChange).toHaveBeenCalledWith('81');
  });

  it('marks front matter before the first chapter', () => {
    renderPanel('2');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('-1');
    expect(screen.getByText('Before chapter 1')).toBeTruthy();
  });

  it('has no picker for books without chapters', () => {
    renderPanel('1', vi.fn(), { ...book, chapters: undefined });
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
