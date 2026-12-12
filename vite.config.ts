import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

//don't send Content-Encoding: gzip on .dat.gz or the browser double-gunzips before kuromoji
function serveRawKuromojiDict(
  req: IncomingMessage,
  res: ServerResponse,
  next: Connect.NextFunction
) {
  const url = req.url?.split('?')[0] ?? '';
  if (url.startsWith('/kuromoji-dict/') && url.endsWith('.dat.gz')) {
    const filename = path.basename(url);
    const filePath = path.resolve(__dirname, 'public/kuromoji-dict', filename);
    if (fs.existsSync(filePath)) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.removeHeader('Content-Encoding');
      fs.createReadStream(filePath).pipe(res);
      return;
    }
  }
  next();
}

//skip kuromoji-dict (~17mb) in precache; cached on first epub import instead
const PRECACHE_EXCLUDE = [/^kuromoji-dict\//, /^sw\.js$/, /\.map$/, /^_headers$/, /^robots\.txt$/, /^sitemap\.xml$/, /^404\.html$/];

function listFiles(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full, base);
    return [path.relative(base, full).split(path.sep).join('/')];
  });
}

//stamps dist/sw.js with a content hash + precache list, and swaps __SITE_URL__ from SITE_URL
function sumiuchiPwa(): Plugin {
  let outDir = 'dist';
  let siteUrl = '';
  return {
    name: 'sumiuchi-pwa',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      const env = loadEnv(config.mode, config.root, '');
      siteUrl = (process.env.SITE_URL ?? env.SITE_URL ?? '').replace(/\/$/, '');
    },
    transformIndexHtml(html) {
      return html.split('__SITE_URL__').join(siteUrl);
    },
    closeBundle() {
      if (!fs.existsSync(path.join(outDir, 'index.html'))) return;
      const files = listFiles(outDir).filter((f) => !PRECACHE_EXCLUDE.some((re) => re.test(f)));
      const hash = crypto.createHash('sha256');
      files.sort((a, b) => a.localeCompare(b));
      for (const f of files) {
        hash.update(f);
        hash.update(fs.readFileSync(path.join(outDir, f)));
      }
      const version = hash.digest('hex').slice(0, 12);
      const precache = ['./', ...files.map((f) => `./${f}`)];
      const template = fs.readFileSync(path.resolve(__dirname, 'pwa/sw.template.js'), 'utf8');
      const sw = template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(precache, null, 2));
      fs.writeFileSync(path.join(outDir, 'sw.js'), sw);
      console.log(`[sumiuchi-pwa] sw.js: ${precache.length} files precached (version ${version})`);
    },
  };
}

export default defineConfig({
  //epub worker is a module worker (lazy-imports kuromoji.js + the overrides chunk)
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-dom/client'],
        },
      },
    },
  },
  plugins: [
    react(),
    sumiuchiPwa(),
    {
      name: 'kuromoji-raw-dict',
      configureServer(server) {
        server.middlewares.use(serveRawKuromojiDict);
      },
      configurePreviewServer(server) {
        server.middlewares.use(serveRawKuromojiDict);
      },
    },
  ],
});
