import { unzipSync, strFromU8 } from 'fflate';
import type { SentenceItem } from '../types';
import { normalizeKana } from '../engine/typingEngine';
import { classifySentence } from '../engine/difficulty';
import { getTokenizer, katakanaToHiragana, type KuromojiTokenizer } from './kuromoji';
import {
  ALLOWED_TEXT_RE,
  KANJI_GLOBAL_RE,
  KANJI_RE,
  VALID_KANA_RE,
  readTokens,
} from './japaneseReading';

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

export interface EpubImportResult {
  title: string;
  sentences: SentenceItem[];
  totalExtracted: number;
  chaptersScanned: number;
}

export type EpubImportStage = 'dict' | 'unzip' | 'extract';

const KATA_IN_RUBY_RE = /[\u30A1-\u30F6\u30FC]/;
const PUNCT_STRIP_RE = /[^、。！？「」・]/g;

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

type RawSpan = { base: string; rt: string | null };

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

const SMALL_TO_LARGE_KANA: Record<string, string> = {
  ゃ: 'や',
  ゅ: 'ゆ',
  ょ: 'よ',
  っ: 'つ',
  ぁ: 'あ',
  ぃ: 'い',
  ぅ: 'う',
  ぇ: 'え',
  ぉ: 'お',
};

function widenSmallKana(kana: string): string {
  let out = '';
  for (const ch of kana) {
    out += SMALL_TO_LARGE_KANA[ch] ?? ch;
  }
  return out;
}

// ANOTHER EXCEPTION: fixes 並字ルビ はんじよう to はんじょう) when kuromoji's reading only differs by small-kana size
function normalizeLargeKanaRuby(
  base: string,
  rtHira: string,
  tokenizer: KuromojiTokenizer
): string {
  if (!/[やゆよつあいうえお]/.test(rtHira)) return rtHira;
  const kuromojiHira = readTokens(base, tokenizer)?.kana;
  if (
    kuromojiHira &&
    kuromojiHira !== rtHira &&
    widenSmallKana(kuromojiHira) === rtHira
  ) {
    return kuromojiHira;
  }
  return rtHira;
}

// true when a 2+ kanji word has a non dictionary reading (invented names or whatever rubbish) (skips single kanji)
function hasUnusualReading(base: string, rubyReading: string, tokenizer: KuromojiTokenizer): boolean {
  if ((base.match(/[\u4E00-\u9FFF々]/g) ?? []).length < 2) return false;
  let dictReading = '';
  for (const tok of tokenizer.tokenize(base)) {
    if (!tok.reading || tok.reading === '*') return false; 
    dictReading += katakanaToHiragana(tok.reading);
  }
  return dictReading !== rubyReading;
}

function buildSentenceItem(
  sentSpans: RawSpan[],
  tokenizer: KuromojiTokenizer,
  options: EpubExtractOptions,
  title: string,
  index: number
): SentenceItem | null {
  let plain = '';
  const rubyWordsSet = new Set<string>(); // words the book printed furigana for
  const nameWordsSet = new Set<string>(); // proper nouns
  let rubyCount = 0;
  const kanaParts: string[] = [];

  for (const sp of sentSpans) {
    plain += sp.base;
  }

  if (plain.length < options.minLength || plain.length > options.maxLength) {
    return null;
  }
  const lastChar = plain[plain.length - 1];
  if (lastChar !== '。' && lastChar !== '！' && lastChar !== '？') {
    return null;
  }
  if (!ALLOWED_TEXT_RE.test(plain)) {
    return null;
  }
  const openQ = (plain.match(/「/g) ?? []).length;
  const closeQ = (plain.match(/」/g) ?? []).length;
  if (openQ !== closeQ) {
    return null;
  }

  for (const sp of sentSpans) {
    if (sp.rt !== null) {
      if (options.skipAteji && KATA_IN_RUBY_RE.test(sp.rt) && KANJI_RE.test(sp.base)) {
        return null;
      }
      const rawRtHira = katakanaToHiragana(sp.rt);
      if (!VALID_KANA_RE.test(rawRtHira)) {
        return null;
      }
      const rtHira = normalizeLargeKanaRuby(sp.base, rawRtHira, tokenizer);
      kanaParts.push(rtHira);
      rubyCount += 1;
      const kanjiRuns = sp.base.match(KANJI_GLOBAL_RE);
      if (kanjiRuns) {
        for (const run of kanjiRuns) rubyWordsSet.add(run);
      }
      // non-dictionary nonsensical readings 鈴夏 = すずか can't be guessed so show them under names furigana
      if (hasUnusualReading(sp.base, rtHira, tokenizer)) {
        nameWordsSet.add(sp.base);
      }
    } else {
      const read = readTokens(sp.base, tokenizer);
      if (!read) return null;
      kanaParts.push(read.kana);
      for (const name of read.nameWords) nameWordsSet.add(name);
    }
  }

  const kana = kanaParts.join('');
  if (!VALID_KANA_RE.test(kana)) return null;
  if (plain.replace(PUNCT_STRIP_RE, '') !== kana.replace(PUNCT_STRIP_RE, '')) return null;
  if (normalizeKana(kana, true).length === 0) return null;

  const item: SentenceItem = {
    id: `epub-${index}`,
    category: 'custom',
    text: plain,
    kana,
    difficulty: classifySentence(plain, rubyCount).difficulty,
    source: title,
  };

  if (rubyWordsSet.size > 0) {
    item.rubyWords = Array.from(rubyWordsSet);
  }
  if (nameWordsSet.size > 0) {
    item.nameWords = Array.from(nameWordsSet);
  }

  return item;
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

export async function importEpubFile(
  file: File,
  options: EpubExtractOptions,
  onProgress?: (stage: EpubImportStage) => void
): Promise<EpubImportResult> {
  if (file.size > MAX_EPUB_FILE_BYTES) {
    throw new Error('EPUB file is too large (max 50 MB).');
  }

  onProgress?.('dict');
  const tokenizer = await getTokenizer();

  onProgress?.('unzip');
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

  onProgress?.('extract');
  const seen = new Set<string>();
  const extracted: SentenceItem[] = [];
  let chaptersScanned = 0;
  for (const chPath of chapterPaths) {
    const entry = hasEntry(chPath) ? files[chPath] : undefined;
    if (!entry) continue;
    chaptersScanned += 1;
    for (const para of extractParagraphsFromXhtml(strFromU8(entry))) {
      for (const rawSent of splitParagraphIntoSentences(para)) {
        const item = buildSentenceItem(rawSent, tokenizer, options, title, extracted.length);
        if (item && !seen.has(item.text)) {
          seen.add(item.text);
          extracted.push(item);
        }
      }
    }
  }

  return {
    title,
    sentences: extracted,
    totalExtracted: extracted.length,
    chaptersScanned,
  };
}
