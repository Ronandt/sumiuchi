import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const tsCode = `
import fs from 'node:fs';
import { normalizeKana, createEngineState, processKeystroke } from './src/engine/typingEngine';
import { alignTextToKana } from './src/engine/textAlignment';

const cats = ['everyday', 'popular', 'literature', 'advanced', 'long', 'esoteric'];
let totalSentences = 0;
let totalSims = 0;
const failures: Array<Record<string, unknown>> = [];
const allSources = new Set<string>();
const allTexts = new Set<string>();
let duplicateCount = 0;

for (const cat of cats) {
  const items = JSON.parse(fs.readFileSync('./public/packs/' + cat + '.json', 'utf8'));
  totalSentences += items.length;
  for (const s of items) {
    allSources.add(s.source);
    if (allTexts.has(s.text)) duplicateCount++;
    allTexts.add(s.text);
    for (const includePunct of [true, false]) {
      totalSims++;
      const norm = normalizeKana(s.kana, includePunct);
      if (!norm || norm.length === 0) {
        failures.push({ id: s.id, reason: 'empty norm', includePunct });
        continue;
      }
      const segs = alignTextToKana(s.text, norm, includePunct);
      const badKana = segs.some(
        (x) => x.kind === 'kana' && normalizeKana(x.text, includePunct) !== norm.slice(x.kanaStart, x.kanaEnd)
      );
      if (segs.length === 0 || segs[0].kanaStart !== 0 || segs[segs.length - 1].kanaEnd !== norm.length || badKana) {
        failures.push({ id: s.id, reason: badKana ? 'kana anchor mismatch' : 'bad alignment', includePunct, text: s.text, norm });
        continue;
      }
      let state = createEngineState(s, includePunct);
      let steps = 0;
      const maxSteps = norm.length * 5 + 20;
      while (!state.isComplete && steps < maxSteps) {
        const nextKey = state.remainingRomajiHint[0];
        if (!nextKey) {
          failures.push({ id: s.id, reason: 'empty hint', includePunct, kanaIndex: state.kanaIndex, rem: norm.slice(state.kanaIndex) });
          break;
        }
        const res = processKeystroke(state, nextKey);
        if (!res.accepted) {
          failures.push({ id: s.id, reason: 'rejected: ' + nextKey, includePunct, kanaIndex: state.kanaIndex, rem: norm.slice(state.kanaIndex) });
          break;
        }
        state = res.state;
        steps++;
      }
      if (!state.isComplete) {
        failures.push({ id: s.id, reason: 'incomplete', includePunct });
      }
    }
  }
  console.log(cat + ' (' + items.length + ') sample:', items[0].source, '|', items[0].text, '->', items[0].kana);
}
console.log(JSON.stringify({ totalSentences, distinctSources: allSources.size, duplicates: duplicateCount, simulations: totalSims, failures: failures.length }, null, 2));
if (failures.length > 0) {
  console.log('First 10 failures:', failures.slice(0, 10));
  process.exit(1);
}
`;

const built = esbuild.buildSync({
  stdin: { contents: tsCode, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true,
  platform: 'node',
  write: false,
});

const fn = new Function('require', built.outputFiles[0].text);
fn(require);
