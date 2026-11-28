import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

//thin bridge so scripts/extract-corpus.py calls src/engine/difficulty.ts directly
//this is to unify the difficulty classifier 
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');

const result = esbuild.buildSync({
  entryPoints: [path.join(root, 'src', 'engine', 'difficulty.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});

const mod = { exports: {} };
new Function('require', 'module', 'exports', result.outputFiles[0].text)(
  require,
  mod,
  mod.exports
);
const { classifySentence } = mod.exports;

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const { plain, rubyCount = 0, nonfiction = false, nameWords } = JSON.parse(line);
  const res = classifySentence(plain, rubyCount, nonfiction, nameWords);
  process.stdout.write(JSON.stringify(res) + '\n');
});
