import { describe, expect, it } from 'vitest';
import { filterEpubExtraction, type EpubExtraction } from './epubFilter';
import type { EpubCandidate } from './epubSentences';

const cand = (text: string, chapter: number, ateji = false): EpubCandidate => ({
  id: '',
  category: 'custom',
  text,
  kana: text,
  difficulty: 1,
  ateji,
  chapter,
});

const extraction: EpubExtraction = {
  title: '本',
  chapterTitles: ['表紙', '一', '二', '三'],
  chaptersScanned: 4,
  candidates: [
    cand('まえがきのぶんです。', -1),
    cand('いっしょうのさいしょのぶんです。', 1),
    cand('いっしょうのつぎのぶんです。', 1),
    cand('にしょうはあてじだけです。', 2, true),
    cand('さんしょうのぶんです。', 3),
  ],
};

describe('filterEpubExtraction chapters', () => {
  it('starts chapters at their first kept sentence', () => {
    const res = filterEpubExtraction(extraction, { minLength: 1, maxLength: 150, skipAteji: false });
    expect(res.chapters).toEqual([
      { title: '一', start: 1 },
      { title: '二', start: 3 },
      { title: '三', start: 4 },
    ]);
  });

  it('drops chapters whose every sentence was filtered out', () => {
    const res = filterEpubExtraction(extraction, { minLength: 1, maxLength: 150, skipAteji: true });
    expect(res.chapters).toEqual([
      { title: '一', start: 1 },
      { title: '三', start: 3 },
    ]);
    expect(res.sentences[3].text).toBe('さんしょうのぶんです。');
  });
});
