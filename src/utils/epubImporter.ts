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

const MAX_CHAPTER_TITLE = 40;

//ruby bases only, whitespace collapsed (toc labels and headings often carry furigana)
function plainLabel(el: Element): string {
  const spans: RawSpan[] = [];
  collectNodeSpans(el, spans);
  const text = spansText(spans).replace(/[\s\u3000]+/g, ' ').trim();
  return text.length > MAX_CHAPTER_TITLE ? `${text.slice(0, MAX_CHAPTER_TITLE)}…` : text;
}

type TocEntry = { fragment: string | null; label: string };
//label: a toc entry anchored inside the file starts its chapter at this paragraph
type Paragraph = { spans: RawSpan[]; label?: string };

function extractParagraphsFromXhtml(
  xhtml: string,
  anchors: TocEntry[] = []
): { paragraphs: Paragraph[]; heading: string } {
  const doc = parseXmlDoc(xhtml, true);
  const body = doc.body ?? doc.getElementsByTagName('body')[0] ?? doc.documentElement;
  if (!body) return { paragraphs: [], heading: '' };
  const headingEl = body.querySelector('h1, h2, h3');
  const heading = headingEl ? plainLabel(headingEl) : '';

  const collect = (blocks: Element[]) =>
    blocks.flatMap((el) => {
      const spans: RawSpan[] = [];
      collectNodeSpans(el, spans);
      return spans.length > 0 ? [{ el, spans }] : [];
    });

  let found = collect(Array.from(body.querySelectorAll('p, li')));
  // fallback for epubs if <p> doesn't work
  if (found.length === 0) {
    found = collect(Array.from(body.querySelectorAll('div')).filter((d) => !d.querySelector('div, p')));
  }

  const paragraphs: Paragraph[] = found.map(({ spans }) => ({ spans }));
  if (paragraphs.length === 0) return { paragraphs, heading };
  const hasFileEntry = anchors.some((a) => !a.fragment);
  for (const { fragment, label } of anchors) {
    if (!fragment) continue;
    const byId = doc.getElementById(fragment);
    const target =
      byId && body.contains(byId)
        ? byId
        : Array.from(body.querySelectorAll('[id]')).find((el) => el.getAttribute('id') === fragment) ?? null;
    if (!target && hasFileEntry) continue;
    //first paragraph at or after the anchor (anchors are often empty spans or headings between paragraphs);
    //a dangling anchor marks the file when nothing else does
    const idx = target
      ? found.findIndex(
          ({ el }) =>
            el === target ||
            el.contains(target) ||
            Boolean(target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
        )
      : 0;
    if (idx !== -1 && !paragraphs[idx].label) paragraphs[idx].label = label;
  }

  return { paragraphs, heading };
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
    lower.endsWith('.ncx') ||
    lower.endsWith('.xhtml') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm')
  );
}

const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

type ManifestItem = { path: string; props: string; type: string };

//zip path -> toc entries pointing into that file, in toc order (epub3 nav, else epub2 ncx)
function readTocLabels(
  opfDoc: Document,
  manifest: Map<string, ManifestItem>,
  files: Record<string, Uint8Array>
): Map<string, TocEntry[]> {
  const labels = new Map<string, TocEntry[]>();
  const add = (baseDir: string, href: string | null, label: string) => {
    if (!href || !label) return;
    const path = resolveZipPath(baseDir, href);
    const hash = href.indexOf('#');
    let fragment = hash === -1 ? null : href.slice(hash + 1) || null;
    if (fragment) {
      try {
        fragment = decodeURIComponent(fragment);
      } catch {
        //keep it raw
      }
    }
    const list = labels.get(path);
    if (list) list.push({ fragment, label });
    else labels.set(path, [{ fragment, label }]);
  };

  const items = [...manifest.values()];
  const nav = items.find((m) => m.props.split(/\s+/).includes('nav') && Object.hasOwn(files, m.path));
  if (nav) {
    const doc = parseXmlDoc(strFromU8(files[nav.path]), true);
    const navs = Array.from(doc.getElementsByTagNameNS('*', 'nav'));
    //epub:type="toc" (landmarks / page-list navs sit alongside it)
    const toc = navs.find((n) => /\btoc\b/.test(n.getAttribute('epub:type') ?? n.getAttribute('type') ?? '')) ?? navs[0];
    for (const a of Array.from(toc?.getElementsByTagNameNS('*', 'a') ?? [])) {
      add(dirOf(nav.path), a.getAttribute('href'), plainLabel(a));
    }
  }
  if (labels.size > 0) return labels;

  const tocId = opfDoc.querySelector('spine')?.getAttribute('toc');
  const ncx =
    (tocId ? manifest.get(tocId) : undefined) ?? items.find((m) => m.type === 'application/x-dtbncx+xml');
  if (ncx && Object.hasOwn(files, ncx.path)) {
    const doc = parseXmlDoc(strFromU8(files[ncx.path]));
    for (const point of Array.from(doc.getElementsByTagNameNS('*', 'navPoint'))) {
      //a navPoint's own label and content come before its nested navPoints
      const label = point.getElementsByTagNameNS('*', 'navLabel')[0];
      const content = point.getElementsByTagNameNS('*', 'content')[0];
      if (label && content) add(dirOf(ncx.path), content.getAttribute('src'), plainLabel(label));
    }
  }
  return labels;
}

//unzip + dom parse on the page (DOMParser doesn't exist in workers), yielding per chapter
export async function readRawSentences(
  file: File,
  signal?: AbortSignal
): Promise<{
  title: string;
  sentences: RawSpan[][];
  chapterOf: number[];
  chapterTitles: string[];
  chaptersScanned: number;
}> {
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
  let tocLabels = new Map<string, TocEntry[]>();

  if (opfPath && hasEntry(opfPath)) {
    const opfDir = dirOf(opfPath);
    const opfDoc = parseXmlDoc(strFromU8(files[opfPath]));

    const titleEl =
      opfDoc.getElementsByTagNameNS('*', 'title')[0] ?? opfDoc.querySelector('title');
    if (titleEl?.textContent?.trim()) {
      title = titleEl.textContent.trim();
    }

    const manifestMap = new Map<string, ManifestItem>();
    for (const item of Array.from(opfDoc.querySelectorAll('manifest > item'))) {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (id && href) {
        manifestMap.set(id, {
          path: resolveZipPath(opfDir, href),
          props: item.getAttribute('properties') ?? '',
          type: item.getAttribute('media-type') ?? '',
        });
      }
    }
    tocLabels = readTocLabels(opfDoc, manifestMap, files);

    for (const ref of Array.from(opfDoc.querySelectorAll('spine > itemref'))) {
      const idref = ref.getAttribute('idref');
      if (!idref) continue;
      const resolved = manifestMap.get(idref)?.path;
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

  //files without their own toc entry (or heading) continue the previous chapter
  const useToc = tocLabels.size > 0;
  const sentences: RawSpan[][] = [];
  const chapterOf: number[] = [];
  const chapterTitles: string[] = [];
  let chapter = -1;
  let chaptersScanned = 0;
  for (const chPath of chapterPaths) {
    const entry = hasEntry(chPath) ? files[chPath] : undefined;
    if (!entry) continue;
    chaptersScanned += 1;
    const toc = useToc ? (tocLabels.get(chPath) ?? []) : [];
    const { paragraphs, heading } = extractParagraphsFromXhtml(strFromU8(entry), toc);
    //on image-only divider pages (0 paragraphs), a fragment-only toc entry still starts the chapter
    const label = useToc
      ? (toc.find((t) => !t.fragment)?.label ?? (paragraphs.length === 0 ? toc[0]?.label : undefined))
      : heading;
    if (label) {
      chapterTitles.push(label);
      chapter = chapterTitles.length - 1;
    }
    for (const para of paragraphs) {
      if (para.label) {
        chapterTitles.push(para.label);
        chapter = chapterTitles.length - 1;
      }
      for (const rawSent of splitParagraphIntoSentences(para.spans)) {
        if (!isCandidateText(spansText(rawSent))) continue;
        sentences.push(rawSent);
        chapterOf.push(chapter);
      }
    }
    await yieldToPage();
    signal?.throwIfAborted();
  }

  return { title, sentences, chapterOf, chapterTitles, chaptersScanned };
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
    const { title, sentences, chapterOf, chapterTitles, chaptersScanned } = await Promise.race([
      readRawSentences(file, signal),
      aborted,
    ]);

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
    worker.postMessage({ sentences, chapterOf, title } satisfies EpubWorkerRequest);
    const candidates = await Promise.race([done, aborted]);
    return { title, candidates, chapterTitles, chaptersScanned };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    worker.terminate();
  }
}
