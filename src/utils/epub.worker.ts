//reads epub sentences off the main thread; the page terminates it after one import, freeing the dictionary
import { getTokenizer } from './kuromoji';
import { buildCandidate, type EpubCandidate, type RawSpan } from './epubSentences';

export type EpubWorkerRequest = { sentences: RawSpan[][]; chapterOf: number[]; title: string };
export type EpubWorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; candidates: EpubCandidate[] }
  | { type: 'error'; message: string };

//tsconfig only has the DOM lib, so type the worker scope by hand
const scope = self as unknown as {
  postMessage(msg: EpubWorkerMessage): void;
  onmessage: ((e: MessageEvent<EpubWorkerRequest>) => void) | null;
};
const post = (msg: EpubWorkerMessage) => scope.postMessage(msg);

//start loading the dictionary while the page is still unzipping
const tokenizerReady = getTokenizer();
tokenizerReady.catch(() => {});

scope.onmessage = async (e) => {
  try {
    const tokenizer = await tokenizerReady;
    const { sentences, chapterOf, title } = e.data;
    const seen = new Set<string>();
    const candidates: EpubCandidate[] = [];
    post({ type: 'progress', done: 0, total: sentences.length });
    for (let i = 0; i < sentences.length; i++) {
      const item = buildCandidate(sentences[i], tokenizer, title, chapterOf[i] ?? -1);
      if (item && !seen.has(item.text)) {
        seen.add(item.text);
        candidates.push(item);
      }
      if (i % 200 === 199) post({ type: 'progress', done: i + 1, total: sentences.length });
    }
    post({ type: 'done', candidates });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
