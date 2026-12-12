import { unzipSync, strFromU8 } from 'fflate';
import { isCandidateText, spansText, type EpubCandidate, type RawSpan } from './epubSentences';
import type { EpubWorkerMessage, EpubWorkerRequest } from './epub.worker';
import type { EpubExtraction } from './epubFilter';

export interface EpubImportOptions {
  //how sessions draw from the book (applied by bookLibrary, not during extraction)
  order: 'sequential' | 'shuffled';
  minLength: number;
  maxLength: number;
  //sentences per session; 0 = all (applied by bookLibrary, not during extraction)
  maxSentences: number;
  skipAteji: boolean;
}


export type EpubExtractOptions = Pick<EpubImportOptions, 'minLength' | 'maxLength' | 'skipAteji'>;

export type { EpubExtraction, EpubImportResult } from './epubFilter';

export type EpubImportStage = 'unzip' | 'dict' | 'extract';

function resolveZipPath(baseDir: string, href: string): string {
  const cleanHref = href.split('#')[0].split('?')[0];
  let decoded = cleanHref;
  try {
    decoded = decodeURIComponent(cleanHref);
  } catch {
    // keep original if it' cooked
  }
  const combined = baseDir ? `${baseDir}/${decoded}` : decoded;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function parseXmlDoc(xml: string, fallbackHtml = false): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  if (fallbackHtml && doc.querySelector('parsererror')) {
    return parser.parseFromString(xml, 'text/html');
  }
  return doc;
}

function collectNodeSpans(node: Node, out: RawSpan[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    if (text) out.push({ base: text, rt: null });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const tag = el.localName.toLowerCase();

  if (tag === 'script' || tag === 'style' || tag === 'head' || tag === 'nav' || tag === 'rp') {
    return;
  }

  if (tag === 'ruby') {
    let base = '';
    let rt = '';
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        base += child.textContent ?? '';
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const cTag = (child as Element).localName.toLowerCase();
        if (cTag === 'rt') {
          rt += child.textContent ?? '';
        } else if (cTag !== 'rp') {
          base += child.textContent ?? '';
        }
      }
    }
    base = base.trim();
    rt = rt.trim();
    if (base) out.push({ base, rt: rt || null });
    return;
  }

  for (const child of Array.from(el.childNodes)) {
    collectNodeSpans(child, out);
  }
}

function extractParagraphsFromXhtml(xhtml: string): RawSpan[][] {
  const doc = parseXmlDoc(xhtml, true);
  const body = doc.body ?? doc.getElementsByTagName('body')[0] ?? doc.documentElement;
  if (!body) return [];

  const blocks = Array.from(body.querySelectorAll('p, li'));
  const paragraphs: RawSpan[][] = [];

  for (const block of blocks) {
    const spans: RawSpan[] = [];
    collectNodeSpans(block, spans);
    if (spans.length > 0) paragraphs.push(spans);
  }

  // fallback for epubs if <p> doesn't work
  if (paragraphs.length === 0) {
    const divs = Array.from(body.querySelectorAll('div')).filter(
      (d) => !d.querySelector('div, p')
    );
    for (const div of divs) {
      const spans: RawSpan[] = [];
      collectNodeSpans(div, spans);
      if (spans.length > 0) paragraphs.push(spans);
    }
  }

  return paragraphs;
}

function splitParagraphIntoSentences(spans: RawSpan[]): RawSpan[][] {
  const sentences: RawSpan[][] = [];
  let cur: RawSpan[] = [];

  for (const span of spans) {
    const baseClean = span.base.replace(/[\u3000\s\r\n]+/g, '');
    if (!baseClean) continue;
    if (span.rt !== null) {
      const rtClean = span.rt.replace(/[\u3000\s\r\n]+/g, '');
      cur.push({ base: baseClean, rt: rtClean });
      continue;
    }

    const parts = baseClean.split(/(?<=[。！？])/);
    for (const part of parts) {
      if (!part) continue;
      cur.push({ base: part, rt: null });
      const last = part[part.length - 1];
      if (last === '。' || last === '！' || last === '？') {
        sentences.push(cur);
        cur = [];
      }
    }
  }

  if (cur.length > 0) sentences.push(cur);
  return sentences;
}

const MAX_EPUB_FILE_BYTES = 50 * 1024 * 1024;
const MAX_EPUB_TEXT_BYTES = 40 * 1024 * 1024;

function isRelevantEpubEntry(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === 'meta-inf/container.xml' ||
    lower.endsWith('.opf') ||
    lower.endsWith('.xhtml') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm')
  );
}

const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

//unzip + dom parse on the page (DOMParser doesn't exist in workers), yielding per chapter
async function readRawSentences(
  file: File,
  signal?: AbortSignal
): Promise<{ title: string; sentences: RawSpan[][]; chaptersScanned: number }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let totalTextBytes = 0;
  const files = unzipSync(buf, {
    filter(entry) {
      if (!isRelevantEpubEntry(entry.name)) return false;
      totalTextBytes += entry.originalSize;
      if (totalTextBytes > MAX_EPUB_TEXT_BYTES) {
        throw new Error('EPUB text content exceeds safety limit.');
      }
      return true;
    },
  });

  const hasEntry = (key: string): boolean => Object.hasOwn(files, key);
  const containerEntry = hasEntry('META-INF/container.xml')
    ? files['META-INF/container.xml']
    : undefined;
  let opfPath = '';
  if (containerEntry) {
    const containerDoc = parseXmlDoc(strFromU8(containerEntry));
    const rootfile = containerDoc.querySelector('rootfile');
    opfPath = rootfile?.getAttribute('full-path') ?? '';
  }

  if (!opfPath) {
    opfPath = Object.keys(files).find((k) => k.toLowerCase().endsWith('.opf')) ?? '';
  }

  let title = file.name.replace(/\.epub$/i, '');
  const chapterPaths: string[] = [];

  if (opfPath && hasEntry(opfPath)) {
    const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
    const opfDoc = parseXmlDoc(strFromU8(files[opfPath]));

    const titleEl =
      opfDoc.getElementsByTagNameNS('*', 'title')[0] ?? opfDoc.querySelector('title');
    if (titleEl?.textContent?.trim()) {
      title = titleEl.textContent.trim();
    }

    const manifestMap = new Map<string, string>();
    for (const item of Array.from(opfDoc.querySelectorAll('manifest > item'))) {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (id && href) {
        manifestMap.set(id, resolveZipPath(opfDir, href));
      }
    }

    for (const ref of Array.from(opfDoc.querySelectorAll('spine > itemref'))) {
      const idref = ref.getAttribute('idref');
      if (!idref) continue;
      const resolved = manifestMap.get(idref);
      if (resolved && hasEntry(resolved)) {
        chapterPaths.push(resolved);
      }
    }
  }

  // fallback to alphabetical xhtml/html files worst case
  if (chapterPaths.length === 0) {
    for (const key of Object.keys(files).sort()) {
      if (/\.(xhtml|html|htm)$/i.test(key) && !/nav|toc/i.test(key)) {
        chapterPaths.push(key);
      }
    }
  }

  const sentences: RawSpan[][] = [];
  let chaptersScanned = 0;
  for (const chPath of chapterPaths) {
    const entry = hasEntry(chPath) ? files[chPath] : undefined;
    if (!entry) continue;
    chaptersScanned += 1;
    for (const para of extractParagraphsFromXhtml(strFromU8(entry))) {
      for (const rawSent of splitParagraphIntoSentences(para)) {
        if (isCandidateText(spansText(rawSent))) sentences.push(rawSent);
      }
    }
    await yieldToPage();
    signal?.throwIfAborted();
  }

  return { title, sentences, chaptersScanned };
}

function abortError(): DOMException {
  return new DOMException('EPUB import cancelled', 'AbortError');
}

//reads every typeable sentence once; tokenizing runs in a worker that's thrown away afterwards
export async function extractEpub(
  file: File,
  onProgress?: (stage: EpubImportStage, fraction?: number) => void,
  signal?: AbortSignal
): Promise<EpubExtraction> {
  if (file.size > MAX_EPUB_FILE_BYTES) {
    throw new Error('EPUB file is too large (max 50 MB).');
  }
  signal?.throwIfAborted();

  //spawned first so the dictionary loads while the page unzips
  const worker = new Worker(new URL('./epub.worker.ts', import.meta.url), { type: 'module' });
  let rejectAbort: (err: unknown) => void = () => {};
  const aborted = new Promise<never>((_, reject) => (rejectAbort = reject));
  aborted.catch(() => {});
  const onAbort = () => rejectAbort(abortError());
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    onProgress?.('unzip');
    const { title, sentences, chaptersScanned } = await Promise.race([readRawSentences(file, signal), aborted]);

    onProgress?.('dict');
    const done = new Promise<EpubCandidate[]>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<EpubWorkerMessage>) => {
        const msg = e.data;
        if (msg.type === 'progress') onProgress?.('extract', msg.total ? msg.done / msg.total : 1);
        else if (msg.type === 'done') resolve(msg.candidates);
        else reject(new Error(msg.message));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'EPUB worker failed'));
    });
    worker.postMessage({ sentences, title } satisfies EpubWorkerRequest);
    const candidates = await Promise.race([done, aborted]);
    return { title, candidates, chaptersScanned };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    worker.terminate();
  }
}
