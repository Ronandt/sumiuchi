// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readRawSentences } from './epubImporter';
import { spansText } from './epubSentences';

const CONTAINER = `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

const page = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`;

function opf(spine: string[], extraManifest = '', spineAttrs = '') {
  const items = spine.map((id) => `<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const refs = spine.map((id) => `<itemref idref="${id}"/>`).join('');
  return `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>テスト本</dc:title></metadata><manifest>${items}${extraManifest}</manifest><spine${spineAttrs}>${refs}</spine></package>`;
}

function epub(files: Record<string, string>): File {
  const zip = zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
  );
  return new File([zip], 'book.epub');
}

const LINE_A = '<p>朝になると、町の人々は静かに市場へ集まってきた。</p>';
const LINE_B = '<p>彼女は窓の外を眺めながら、長い手紙を書き始めた。</p>';
const LINE_C = '<p>その夜、川沿いの道には冷たい風が吹いていた。</p>';

describe('readRawSentences chapters', () => {
  it('uses the epub3 nav toc and keeps untitled files in the previous chapter', async () => {
    const file = epub({
      'META-INF/container.xml': CONTAINER,
      'OEBPS/content.opf': opf(['cover', 'ch1', 'ch1b', 'ch2'], '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'),
      'OEBPS/nav.xhtml': page(
        `<nav epub:type="landmarks" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="text/cover.xhtml">表紙</a></li></ol></nav>` +
          `<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="text/ch1.xhtml">第一章　<ruby>朝<rt>あさ</rt></ruby></a></li><li><a href="text/ch2.xhtml#s1">第二章</a></li></ol></nav>`
      ),
      'OEBPS/text/cover.xhtml': page('<p>表紙</p>'),
      'OEBPS/text/ch1.xhtml': page(LINE_A),
      'OEBPS/text/ch1b.xhtml': page(LINE_B),
      'OEBPS/text/ch2.xhtml': page(LINE_C),
    });

    const res = await readRawSentences(file);
    expect(res.chapterTitles).toEqual(['第一章 朝', '第二章']);
    expect(res.sentences.map(spansText)).toHaveLength(3);
    expect(res.chapterOf).toEqual([0, 0, 1]);
  });

  it('splits one file at toc anchors', async () => {
    const file = epub({
      'META-INF/container.xml': CONTAINER,
      'OEBPS/content.opf': opf(['body'], '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'),
      'OEBPS/nav.xhtml': page(
        `<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="text/body.xhtml#c1">一</a></li><li><a href="text/body.xhtml#c2">二</a></li><li><a href="text/body.xhtml#c3">三</a></li></ol></nav>`
      ),
      'OEBPS/text/body.xhtml': page(`<h2 id="c1">一</h2>${LINE_A}<span id="c2"></span>${LINE_B}<p id="c3">${'その夜、川沿いの道には冷たい風が吹いていた。'}</p>`),
    });

    const res = await readRawSentences(file);
    expect(res.chapterTitles).toEqual(['一', '二', '三']);
    expect(res.chapterOf).toEqual([0, 1, 2]);
  });

  it('falls back to the epub2 ncx', async () => {
    const file = epub({
      'META-INF/container.xml': CONTAINER,
      'OEBPS/content.opf': opf(['ch1', 'ch2'], '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>', ' toc="ncx"'),
      'OEBPS/toc.ncx': `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>` +
        `<navPoint id="p1"><navLabel><text>一</text></navLabel><content src="text/ch1.xhtml"/>` +
        `<navPoint id="p1a"><navLabel><text>一の一</text></navLabel><content src="text/ch1.xhtml#a"/></navPoint></navPoint>` +
        `<navPoint id="p2"><navLabel><text>二</text></navLabel><content src="text/ch2.xhtml"/></navPoint></navMap></ncx>`,
      'OEBPS/text/ch1.xhtml': page(LINE_A + LINE_B),
      'OEBPS/text/ch2.xhtml': page(LINE_C),
    });

    const res = await readRawSentences(file);
    expect(res.chapterTitles).toEqual(['一', '二']);
    expect(res.chapterOf).toEqual([0, 0, 1]);
  });

  it('uses headings when there is no toc, and leaves front matter outside any chapter', async () => {
    const file = epub({
      'META-INF/container.xml': CONTAINER,
      'OEBPS/content.opf': opf(['pre', 'ch1', 'ch2']),
      'OEBPS/text/pre.xhtml': page(LINE_A),
      'OEBPS/text/ch1.xhtml': page(`<h2>はじまり</h2>${LINE_B}`),
      'OEBPS/text/ch2.xhtml': page(`<h1>おわり</h1>${LINE_C}`),
    });

    const res = await readRawSentences(file);
    expect(res.chapterTitles).toEqual(['はじまり', 'おわり']);
    expect(res.chapterOf).toEqual([-1, 0, 1]);
  });

  it('handles image-only chapter divider pages with fragment toc anchors without crashing', async () => {
    const file = epub({
      'META-INF/container.xml': CONTAINER,
      'OEBPS/content.opf': opf(
        ['ch1', 'ch2_img', 'ch2_text'],
        '<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>'
      ),
      'OEBPS/nav.xhtml': page(
        `<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol>` +
          `<li><a href="text/ch1.xhtml">第一章</a></li>` +
          `<li><a href="text/ch2_img.xhtml#toc%0A2">第二章</a></li>` +
          `</ol></nav>`
      ),
      'OEBPS/text/ch1.xhtml': page(LINE_A),
      'OEBPS/text/ch2_img.xhtml': page('<img src="ch2.jpg" alt=""/>'),
      'OEBPS/text/ch2_text.xhtml': page(LINE_B),
    });

    const res = await readRawSentences(file);
    expect(res.chapterTitles).toEqual(['第一章', '第二章']);
    expect(res.chapterOf).toEqual([0, 1]);
  });
});
