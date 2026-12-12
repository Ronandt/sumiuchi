import type { SentenceItem } from '../types';
import type { EpubExtractOptions } from './epubImporter';
import type { EpubCandidate } from './epubSentences';

export interface EpubImportResult {
  title: string;
  sentences: SentenceItem[];
  totalExtracted: number;
  chaptersScanned: number;
}

//everything readable in the book, before the length / ateji filters
export interface EpubExtraction {
  title: string;
  candidates: EpubCandidate[];
  chaptersScanned: number;
}

//applies the length / ateji filters to an extraction; cheap enough to run on every slider change
export function filterEpubExtraction(
  extraction: EpubExtraction,
  { minLength, maxLength, skipAteji }: EpubExtractOptions
): EpubImportResult {
  const sentences: SentenceItem[] = [];
  for (const { ateji, ...item } of extraction.candidates) {
    if (item.text.length < minLength || item.text.length > maxLength) continue;
    if (skipAteji && ateji) continue;
    sentences.push({ ...item, id: `epub-${sentences.length}` });
  }
  return {
    title: extraction.title,
    sentences,
    totalExtracted: sentences.length,
    chaptersScanned: extraction.chaptersScanned,
  };
}
