import type { BookChapter, SentenceItem } from '../types';
import type { EpubExtractOptions } from './epubImporter';
import type { EpubCandidate } from './epubSentences';

export interface EpubImportResult {
  title: string;
  sentences: SentenceItem[];
  totalExtracted: number;
  chaptersScanned: number;
  //chapters that kept at least one sentence, by start index into sentences
  chapters: BookChapter[];
}

//everything readable in the book, before the length / ateji filters
export interface EpubExtraction {
  title: string;
  candidates: EpubCandidate[];
  chapterTitles: string[];
  chaptersScanned: number;
}

//applies the length / ateji filters to an extraction; cheap enough to run on every slider change
export function filterEpubExtraction(
  extraction: EpubExtraction,
  { minLength, maxLength, skipAteji }: EpubExtractOptions
): EpubImportResult {
  const sentences: SentenceItem[] = [];
  const chapters: BookChapter[] = [];
  let lastChapter = -1;
  for (const { ateji, chapter, ...item } of extraction.candidates) {
    if (item.text.length < minLength || item.text.length > maxLength) continue;
    if (skipAteji && ateji) continue;
    if (chapter > lastChapter) {
      const title = extraction.chapterTitles[chapter];
      if (title) chapters.push({ title, start: sentences.length });
      lastChapter = chapter;
    }
    sentences.push({ ...item, id: `epub-${sentences.length}` });
  }
  return {
    title: extraction.title,
    sentences,
    totalExtracted: sentences.length,
    chaptersScanned: extraction.chaptersScanned,
    chapters,
  };
}
