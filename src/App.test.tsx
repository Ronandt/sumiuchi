// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { clearHistory, flushHistory } from './utils/storage';

//jsdom gaps the app touches
beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  //packs aren't served in tests; the app falls back to built-in sentences
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});

const BOOK_LINES = ['あいう', 'かきく', 'さしす', 'たちつ', 'なにぬ'];
const ROMAJI: Record<string, string> = {
  あいう: 'aiu',
  かきく: 'kakiku',
  さしす: 'sasisu',
  たちつ: 'tatitu',
  なにぬ: 'naninu',
  ねこがすき: 'nekogasuki',
};

function seed({ book, text }: { book?: { position: number; perSession: number }; text?: string }) {
  localStorage.setItem('sumiuchi_onboarded_v1', '1');
  localStorage.setItem('sumiuchi_settings_v1', JSON.stringify({ soundVolume: 'off', language: 'en' }));
  localStorage.setItem(
    'sumiuchi_session_v1',
    JSON.stringify({ category: 'custom', lastSentenceCategory: 'everyday', mode: { type: 'all' } })
  );
  if (text) localStorage.setItem('sumiuchi_custom_text_v1', text);
  if (book) {
    localStorage.setItem(
      'sumiuchi_book_v1',
      JSON.stringify({
        version: 1,
        title: 'テスト本',
        order: 'sequential',
        perSession: book.perSession,
        position: book.position,
        sentences: BOOK_LINES.map((t) => ({ t, k: t, d: 0 })),
      })
    );
    localStorage.setItem('sumiuchi_book_position_v1', String(book.position));
    localStorage.setItem('sumiuchi_custom_source_v1', 'book');
  }
}

async function seedV1Books(books: { id: string; title: string; lines: string[]; savedAt: number }[]) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('sumiuchi_books_v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('books');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('books', 'readwrite');
    for (const b of books) {
      tx.objectStore('books').put(
        {
          version: 1,
          id: b.id,
          title: b.title,
          order: 'sequential',
          perSession: 2,
          position: 0,
          savedAt: b.savedAt,
          sentences: b.lines.map((t) => ({ t, k: t, d: 0 })),
        },
        b.id
      );
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

const currentLine = () => document.querySelector('p.sentence-text')?.textContent ?? '';

async function typeLine(line: string) {
  for (const key of ROMAJI[line]) {
    await act(async () => {
      fireEvent.keyDown(document.body, { key });
    });
  }
}

async function clearIdb() {
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('sumiuchi_books_v1');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  clearHistory();
  localStorage.clear();
  await clearIdb();
});

afterEach(() => cleanup());
afterAll(() => vi.unstubAllGlobals());

describe('App flows', () => {
  it('finishes a custom-text run: results, history and xp are recorded', async () => {
    seed({ text: 'ねこがすき' });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('ねこがすき'));

    await typeLine('ねこがすき');

    await screen.findByRole('button', { name: /Retry/ });
    flushHistory();
    const history = JSON.parse(localStorage.getItem('sumiuchi_history_v1') ?? '[]');
    expect(history).toHaveLength(1);
    expect(history[0].category).toBe('custom');
    const profile = JSON.parse(localStorage.getItem('sumiuchi_profile_v1') ?? '{}');
    expect(profile.totalChars).toBe(ROMAJI['ねこがすき'].length);
    expect(document.querySelector('.nav-history')?.classList.contains('is-xp')).toBe(true);
  });

  it('finishes a custom line-count run early with shift+enter', async () => {
    seed({ book: { position: 0, perSession: 4 } });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('あいう'));

    //nothing done yet: ignored
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Enter', shiftKey: true });
    });
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();

    await typeLine('あいう');
    await waitFor(() => expect(currentLine()).toBe('かきく'));
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'k' });
      fireEvent.keyDown(document.body, { key: 'Enter', shiftKey: true });
    });

    await screen.findByRole('button', { name: /Retry/ });
    flushHistory();
    const [run] = JSON.parse(localStorage.getItem('sumiuchi_history_v1') ?? '[]');
    expect(run.modeLabel).toBe('1文');
    expect(run.sentencesCompleted).toBe(1);
    expect(run.correctKeystrokes).toBe(4);
    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('1');
  });

  it('continues a saved book from its bookmark and advances the position', async () => {
    seed({ book: { position: 1, perSession: 2 } });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('かきく'));

    await typeLine('かきく');
    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('2');
    await waitFor(() => expect(currentLine()).toBe('さしす'));

    await typeLine('さしす');
    await screen.findByRole('button', { name: /Retry/ });
    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('3');
  });

  it('starts a saved book from a chosen sentence', async () => {
    seed({ book: { position: 0, perSession: 2 } });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('あいう'));

    fireEvent.click(screen.getByTitle(/テスト本/));
    const start = await screen.findByLabelText('Start from sentence');
    fireEvent.change(start, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start here' }));

    await waitFor(() => expect(currentLine()).toBe('たちつ'));
    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('3');
  });

  it('removing the book falls back to saved custom text', async () => {
    seed({ book: { position: 0, perSession: 2 }, text: 'ねこがすき' });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('あいう'));

    fireEvent.click(screen.getByTitle(/テスト本/));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));

    await waitFor(() => expect(currentLine()).toBe('ねこがすき'));
    expect(localStorage.getItem('sumiuchi_custom_source_v1')).toBe('text');
  });

  it('migrates v1 books, switches shelf books with a lazy preview and keeps bookmarks across reloads', async () => {
    seed({});
    const other = [...BOOK_LINES].reverse();
    await seedV1Books([
      { id: 'b-1', title: 'テスト本', lines: BOOK_LINES, savedAt: 1 },
      { id: 'b-2', title: 'もう一冊', lines: other, savedAt: 2 },
    ]);
    localStorage.setItem('sumiuchi_custom_source_v1', 'book');
    localStorage.setItem('sumiuchi_active_book_id_v1', 'b-2');
    localStorage.setItem('sumiuchi_book_positions_v1', JSON.stringify({ 'b-1': 2, 'b-2': 1 }));

    const first = render(<App />);
    await waitFor(() => expect(currentLine()).toBe(other[1]));

    fireEvent.click(screen.getByTitle(/もう一冊/));
    const shelf = await screen.findByRole('group', { name: 'Saved books' });
    fireEvent.click(within(shelf).getByText('テスト本').closest('button')!);
    await waitFor(() =>
      expect(document.querySelector('.epub-start-preview')?.textContent).toBe(BOOK_LINES[2])
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(currentLine()).toBe(BOOK_LINES[2]));
    expect(localStorage.getItem('sumiuchi_active_book_id_v1')).toBe('b-1');

    await typeLine(BOOK_LINES[2]);
    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('3');

    first.unmount();
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe(BOOK_LINES[3]));
  });

  it('Tab restarts a run in progress without saving it', async () => {
    seed({ text: 'ねこがすき' });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('ねこがすき'));

    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'n' });
      fireEvent.keyDown(document.body, { key: 'e' });
    });
    expect(document.querySelector('[data-seg-state="done"], [data-seg-state="typed"]')).not.toBeNull();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: 'Tab' });
    });
    expect(document.querySelector('[data-seg-state="done"], [data-seg-state="typed"]')).toBeNull();
    expect(JSON.parse(localStorage.getItem('sumiuchi_history_v1') ?? '[]')).toHaveLength(0);
  });

  it('toggling punctuation off applies immediately to the first sentence', async () => {
    seed({ text: 'ねこがすき。' });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('ねこがすき。'));

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const punctGroup = document.querySelector('[data-setting-toggle="includePunctuation"]')!;
    fireEvent.click(punctGroup.querySelectorAll('button')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    await typeLine('ねこがすき');
    await screen.findByRole('button', { name: /Retry/ });
  });

  it('keeps the chosen book start sentence when switching tabs in Custom modal', async () => {
    seed({ book: { position: 0, perSession: 2 } });
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('あいう'));

    fireEvent.click(screen.getByTitle(/テスト本/));
    const start = await screen.findByLabelText('Start from sentence');
    fireEvent.change(start, { target: { value: '4' } });

    fireEvent.click(screen.getByRole('tab', { name: 'Text' }));
    fireEvent.click(screen.getByRole('tab', { name: 'EPUB' }));

    expect((await screen.findByLabelText('Start from sentence') as HTMLInputElement).value).toBe('4');
  });

  it('book endless run continues into the next slice without rewinding the bookmark', async () => {
    seed({ book: { position: 0, perSession: 2 } });
    localStorage.setItem(
      'sumiuchi_session_v1',
      JSON.stringify({ category: 'custom', lastSentenceCategory: 'everyday', mode: { type: 'endless' } })
    );
    render(<App />);
    await waitFor(() => expect(currentLine()).toBe('あいう'));

    await typeLine('あいう');
    await waitFor(() => expect(currentLine()).toBe('かきく'));
    await typeLine('かきく');
    await waitFor(() => expect(currentLine()).toBe('さしす'));
    await typeLine('さしす');
    await waitFor(() => expect(currentLine()).toBe('たちつ'));

    expect(localStorage.getItem('sumiuchi_book_position_v1')).toBe('3');
  });
});

describe('Modal first-click & blur-sync invariants', () => {
  const modalTriggers: Array<{ name: string; getTrigger: () => HTMLElement }> = [
    { name: 'Profile', getTrigger: () => screen.getByRole('button', { name: /Profile/ }) },
    { name: 'Guide', getTrigger: () => screen.getByRole('button', { name: /guide/i }) },
    { name: 'Custom', getTrigger: () => screen.getByRole('button', { name: /Edit|Custom/ }) },
    { name: 'Changelog', getTrigger: () => screen.getByRole('button', { name: /Changelog/ }) },
  ];

  //regression guard: modals must mount synchronously on the very first click in the same
  //commit as .app-shell.is-modal-open (no React.lazy Suspense gap, no useEffect mount delay)
  it.each(modalTriggers)('$name dialog opens synchronously on first click in lockstep with background blur', ({ getTrigger }) => {
    seed({ text: 'ねこがすき' });
    render(<App />);
    const shell = document.querySelector('.app-shell')!;
    expect(shell.classList.contains('is-modal-open')).toBe(false);
    expect(document.querySelector('.modal-card')).toBeNull();

    //no await / waitFor / findBy: must be present immediately after the click commit
    fireEvent.click(getTrigger());

    expect(shell.classList.contains('is-modal-open')).toBe(true);
    expect(document.querySelector('.modal-backdrop')).not.toBeNull();
    expect(document.querySelector('.modal-backdrop .modal-card')).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    //closing immediately drops the blur class so background never stays blurred after dismiss
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(shell.classList.contains('is-modal-open')).toBe(false);
  });

  it('property: across arbitrary open/close sequences, is-modal-open is never active without a mounted modal-card', () => {
    seed({ text: 'ねこがすき' });
    render(<App />);
    const shell = document.querySelector('.app-shell')!;

    //deterministic pseudo-random walk over all 4 modals (including immediate reopens)
    let state = 1337;
    const nextInt = (max: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state % max;
    };

    for (let step = 0; step < 24; step++) {
      const target = modalTriggers[nextInt(modalTriggers.length)];
      fireEvent.click(target.getTrigger());

      //blur and dialog card must always appear in the same commit
      expect(shell.classList.contains('is-modal-open')).toBe(true);
      const activeBackdrop = document.querySelector('.modal-backdrop:not(.is-closing)');
      expect(activeBackdrop?.querySelector('.modal-card')).not.toBeNull();

      //close via Escape or the active modal's close button
      if (step % 2 === 0) {
        fireEvent.keyDown(document, { key: 'Escape' });
      } else {
        const closeBtn = activeBackdrop?.querySelector<HTMLButtonElement>('.modal-close, [aria-label="Close"]');
        if (closeBtn) fireEvent.click(closeBtn);
        else fireEvent.keyDown(document, { key: 'Escape' });
      }
      expect(shell.classList.contains('is-modal-open')).toBe(false);
    }
  });
});
