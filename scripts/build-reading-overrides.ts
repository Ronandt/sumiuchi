/* builds src/data/readingOverrides.json: words where kuromoji's ipadic reading is wrong.
   compares every common multi-kanji JMdict headword (in a sentence frame) against readTokens,
   keeps the ones whose kuromoji reading isn't a JMdict reading at all, plus a hand-picked
   allowlist of homographs where kuromoji picks the rarer reading.

   usage: npx vite-node scripts/build-reading-overrides.ts -- path/to/JMdict_e.gz
          npx vite-node scripts/build-reading-overrides.ts -- --manual-only
          (re-applies scripts/word-readings.json to the existing table, no JMdict needed)
   JMdict: https://www.edrdg.org/jmdict/j_jmdict.html (CC BY-SA 4.0, EDRDG) */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isTypeableReading, readTokens } from '../src/utils/japaneseReading';
import type { KuromojiTokenizer } from '../src/utils/kuromoji';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/data/readingOverrides.json');
//hand-curated, tokenizer-independent readings, shared with extract-corpus.py
const WORD_READINGS = path.join(ROOT, 'scripts/word-readings.json');

//kuromoji's reading is already fine (or the jmdict pick is worse / context-dependent)
const DENY = new Set([
  '中原', '上田', '米倉', '高峰', '滝川', '茅場', '中越', '金石', '文博', '入来',
  '今日は', '一分', '何分', '十二分', '一期', '小人', '何時頃', '気付', '追手', '一子',
  '一一九番', '入り込み', '餃子', '二十世紀', '二七日', '七七日', '一木', '伝法', '間数',
  '四手', '一人子', '小女子', '海山', '五分', '二分', '千万',
]);

//homographs where kuromoji's reading is valid but the wrong default for ordinary prose
const ALLOW_ALT = new Set([
  '日本', '日本人', '日本一', '日本初', '日本国民', '台詞', '明後日', '世論', '大勢', '入り口',
  '一途', '夜中', '緑色', '河川敷', '施工', '堪能', '白髪', '宝物', '山道', '敵国', '一目',
  '花道', '三角形', '悪性', '軽々', '完治', '鶏肉', '物心', '等閑', '稲妻', '茄子', '胡坐',
  '残存', '自棄', '天王星', '白樺', '面子', '面倒くさい', '面倒臭い', '漏洩', '洒落', '塩水',
  '火傷', '格好いい', '行き止まり', '良し悪し', '存知', 'お手数', '療養所', '診療所',
  '保養所', '脱衣所', '給油所', '預かり所', '相談所', '製鉄所', '東京証券取引所', '十七日',
  '二十七日', '二十九日', '女帝', '番頭', '不治', '城跡', '母屋', '守護神', '現存', '白旗',
  '殺陣', '乳母', '谷底', '副官', '血眼', '自分勝手', '桜ん坊', '縫い針', '御用達', '敵機',
  '時々刻々', '鐘楼', '新羅', '蝸牛', '天日', '早出', '気持ち良い', '神輿', '見惚れる',
  '鉄製', '緑化', '教示', '性根',
]);

//kept only where kuromoji gets them wrong
const MANUAL: Record<string, string> = JSON.parse(fs.readFileSync(WORD_READINGS, 'utf8'));

const FRAME_PRE = 'それは';
const FRAME_SUF = 'だった';
const KANJI_RE = /[一-鿿㐀-䶿々]/g;
const toHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

function priScore(tags: string[]): number {
  let best = 99;
  for (const t of tags) {
    const nf = /^nf(\d\d)$/.exec(t);
    if (nf) best = Math.min(best, Number(nf[1]));
    else if (/^(news|ichi|spec|gai)1$/.test(t)) best = Math.min(best, 24);
    else if (/^(news|ichi|spec|gai)2$/.test(t)) best = Math.min(best, 48);
  }
  return best;
}

const all = (block: string, tag: string) =>
  [...block.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map((m) => m[1]);

//kanji form -> readings ranked by frequency, only for forms jmdict marks common
function parseJmdict(file: string): Map<string, string[]> {
  const xml = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const forms = new Map<string, { readings: Map<string, number>; order: string[] }>();

  for (const entry of xml.split('<entry>').slice(1)) {
    const kEles = entry.split('<k_ele>').slice(1).map((s) => s.split('</k_ele>')[0]);
    const rEles = entry.split('<r_ele>').slice(1).map((s) => s.split('</r_ele>')[0]);
    for (const k of kEles) {
      const keb = all(k, 'keb')[0];
      if (all(k, 'ke_inf').some((i) => /&(sK|rK|iK|oK);/.test(i))) continue;
      const kScore = priScore(all(k, 'ke_pri'));
      if (kScore === 99) continue;
      const f = forms.get(keb) ?? { readings: new Map(), order: [] };
      for (const r of rEles) {
        if (r.includes('<re_nokanji')) continue;
        const restr = all(r, 're_restr');
        if (restr.length && !restr.includes(keb)) continue;
        if (all(r, 're_inf').some((i) => /&(ok|ik|sk|rk);/.test(i))) continue;
        const reb = toHira(all(r, 'reb')[0]);
        const score = Math.max(priScore(all(r, 're_pri')), kScore);
        if (!f.readings.has(reb)) f.order.push(reb);
        f.readings.set(reb, Math.min(f.readings.get(reb) ?? 99, score));
      }
      forms.set(keb, f);
    }
  }

  const ranked = new Map<string, string[]>();
  for (const [keb, f] of forms) {
    if (!f.order.length) continue;
    ranked.set(keb, [...f.order].sort((a, b) => f.readings.get(a)! - f.readings.get(b)! || f.order.indexOf(a) - f.order.indexOf(b)));
  }
  return ranked;
}

//kuromoji's reading of a word inside a sentence frame, or null if tokens straddle the frame
function framedReading(word: string, tokenizer: KuromojiTokenizer): string | null {
  const text = FRAME_PRE + word + FRAME_SUF;
  let pos = 0;
  for (const t of tokenizer.tokenize(text)) {
    const start = pos;
    pos += t.surface_form.length;
    const crossesStart = start < FRAME_PRE.length && pos > FRAME_PRE.length;
    const crossesEnd = start < FRAME_PRE.length + word.length && pos > FRAME_PRE.length + word.length;
    if (crossesStart || crossesEnd) return null;
  }
  const kana = readTokens(text, tokenizer, { overrides: false })?.kana;
  if (!kana?.startsWith(FRAME_PRE) || !kana.endsWith(FRAME_SUF)) return null;
  return kana.slice(FRAME_PRE.length, -FRAME_SUF.length);
}

function buildTokenizer(): Promise<KuromojiTokenizer> {
  const kuromoji = createRequire(import.meta.url)('kuromoji') as {
    builder(o: { dicPath: string }): { build(cb: (e: Error | null, t: KuromojiTokenizer) => void): void };
  };
  return new Promise((resolve, reject) =>
    kuromoji.builder({ dicPath: path.join(ROOT, 'public/kuromoji-dict') }).build((e, t) => (e ? reject(e) : resolve(t)))
  );
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const manualOnly = args.includes('--manual-only');
  const jmPath = args.find((a) => !a.startsWith('--'));
  if (!manualOnly && !jmPath) {
    throw new Error('usage: vite-node scripts/build-reading-overrides.ts -- JMdict_e.gz | --manual-only');
  }
  const jm = manualOnly ? new Map<string, string[]>() : parseJmdict(jmPath!);
  const tokenizer = await buildTokenizer();
  const out: Record<string, string> = manualOnly ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
  const counts = { miss: 0, alt: 0, manual: 0, denied: 0 };

  for (const [keb, readings] of jm) {
    if ((keb.match(KANJI_RE) ?? []).length < 2 || /[0-9０-９]/.test(keb)) continue;
    const got = framedReading(keb, tokenizer);
    const want = readings[0];
    if (got === null || got === want || !isTypeableReading(want)) continue;
    if (DENY.has(keb)) {
      counts.denied++;
      continue;
    }
    if (!readings.includes(got)) {
      out[keb] = want;
      counts.miss++;
    } else if (ALLOW_ALT.has(keb)) {
      out[keb] = want;
      counts.alt++;
    }
  }

  //--manual-only adds/updates entries; deleting a key needs a full JMdict rebuild
  for (const [word, kana] of Object.entries(MANUAL)) {
    if (!isTypeableReading(kana)) {
      throw new Error(`untypeable reading in word-readings.json: ${word} -> ${kana}`);
    }
    const clobbered = Object.keys(out).some((k) => k !== word && word.includes(k));
    if (framedReading(word, tokenizer) !== kana || readTokens(word, tokenizer, { overrides: false })?.kana !== kana || clobbered) {
      out[word] = kana;
      counts.manual++;
    } else {
      //hand-curated readings beat JMdict or stale overrides
      delete out[word];
    }
  }

  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b, 'ja')));
  fs.writeFileSync(OUT, `${JSON.stringify(sorted, null, 0)}\n`);
  console.log(`${Object.keys(sorted).length} overrides`, counts, `${fs.statSync(OUT).size} bytes`);
}

main();
