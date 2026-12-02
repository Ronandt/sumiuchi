import type { RunResult } from '../types';
import type { UiLanguage } from './i18n';

const W = 1200;
const H = 630;
const SCALE = 2;
const PAD = 72;

interface CardOptions {
  language: UiLanguage;
  categoryLabel: string;
  modeLabel: string;
  isNewBest: boolean;
  excerpt?: string;
}

interface Palette {
  bg: string;
  text: string;
  secondary: string;
  muted: string;
  border: string;
  accent: string;
  line: string;
  isLight: boolean;
}

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    bg: v('--bg', '#121110'),
    text: v('--text-primary', '#ece8df'),
    secondary: v('--text-secondary', '#a5a198'),
    muted: v('--text-muted', '#6e6b63'),
    border: v('--border-strong', 'rgba(236,232,223,0.16)'),
    accent: v('--accent', '#e05a47'),
    line: v('--chart-line', '#d6d2c8'),
    isLight: document.documentElement.dataset.theme === 'light',
  };
}

const SANS = "'Noto Sans JP', 'Hiragino Kaku Gothic ProN', sans-serif";
const SERIF = "'Noto Serif JP', 'Hiragino Mincho ProN', serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";

//google fonts ships jp in unicode-range slices, so ask each weight only for the glyphs it draws
async function ensureFonts(opts: CardOptions): Promise<void> {
  if (!document.fonts) return;
  const loads: Array<Promise<unknown>> = [
    document.fonts.load(`600 200px ${SANS}`, '0123456789'),
    document.fonts.load(
      `500 40px ${SANS}`,
      `0123456789%正確率最大連続読み表示AccuracyWPMMaxstreakReveals·${opts.categoryLabel}${opts.modeLabel}`,
    ),
    document.fonts.load(`600 30px ${SERIF}`, '墨打'),
    document.fonts.load(`500 20px ${MONO}`, '0123456789SumiuchiKPMNEWBEST.-'),
  ];
  if (opts.excerpt) {
    loads.push(document.fonts.load(`500 30px ${SERIF}`, `「」…${opts.excerpt}`));
  }
  const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, 1500));
  await Promise.race([Promise.all(loads.map((p) => p.catch(() => undefined))), timeout]);
}

const grainTileCache: Partial<Record<'light' | 'dark', HTMLCanvasElement>> = {};

//faint tiled paper grain (cached once per theme)
function drawGrain(ctx: CanvasRenderingContext2D, p: Palette) {
  const key = p.isLight ? 'light' : 'dark';
  let tile = grainTileCache[key];
  if (!tile) {
    const size = 256;
    tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const tctx = tile.getContext('2d');
    if (tctx) {
      let seed = 7;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      tctx.fillStyle = p.isLight ? 'rgba(60,45,20,1)' : 'rgba(255,250,240,1)';
      for (let i = 0; i < 800; i++) {
        tctx.globalAlpha = rand() * (p.isLight ? 0.05 : 0.035);
        tctx.fillRect(rand() * size, rand() * size, 1.2, 1.2);
      }
    }
    grainTileCache[key] = tile;
  }
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.save();
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

//the 墨 hanko
function drawSeal(ctx: CanvasRenderingContext2D, p: Palette, x: number, y: number, size: number) {
  const off = document.createElement('canvas');
  off.width = off.height = size * SCALE;
  const o = off.getContext('2d')!;
  o.scale(SCALE, SCALE);
  o.fillStyle = p.accent;
  roundRect(o, 0, 0, size, size, size * 0.18);
  o.fill();
  o.globalCompositeOperation = 'destination-out';
  o.font = `600 ${size * 0.68}px ${SERIF}`;
  o.textAlign = 'center';
  o.textBaseline = 'middle';
  o.fillText('墨', size / 2, size * 0.54);
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate((-3 * Math.PI) / 180);
  ctx.drawImage(off, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawNewBest(ctx: CanvasRenderingContext2D, p: Palette, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((-6 * Math.PI) / 180);
  ctx.font = `600 20px ${MONO}`;
  const label = 'NEW BEST';
  const w = ctx.measureText(label).width + 28;
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 2.5;
  roundRect(ctx, 0, -20, w, 40, 6);
  ctx.stroke();
  ctx.fillStyle = p.accent;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 14, 1);
  ctx.restore();
}

function drawSparkline(ctx: CanvasRenderingContext2D, p: Palette, data: number[], top: number, bottom: number) {
  const pts = data.filter((n) => Number.isFinite(n));
  if (pts.length < 3) return;
  const max = Math.max(...pts) * 1.08 || 1;
  const lo = Math.min(...pts);
  const min = Math.max(0, lo - (Math.max(...pts) - lo) * 1.5 - 10);
  const span = Math.max(1, max - min);
  const left = PAD;
  const right = W - PAD;
  const xy = pts.map((v, i) => [
    left + (i / (pts.length - 1)) * (right - left),
    bottom - ((v - min) / span) * (bottom - top),
  ]);

  ctx.save();
  const grad = ctx.createLinearGradient(0, top, 0, bottom);
  grad.addColorStop(0, p.isLight ? 'rgba(29,31,36,0.07)' : 'rgba(236,232,223,0.07)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.moveTo(xy[0][0], bottom);
  for (const [x, y] of xy) ctx.lineTo(x, y);
  ctx.lineTo(xy[xy.length - 1][0], bottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  xy.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.strokeStyle = p.line;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

//trim to width keeping the closing bracket
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);
  const close = chars[chars.length - 1] === '」' ? '」' : '';
  const body = close ? chars.slice(0, -1) : chars;
  while (body.length > 1 && ctx.measureText(body.join('') + '…' + close).width > maxW) {
    body.pop();
  }
  return body.join('') + '…' + close;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

export async function renderShareCard(result: RunResult, opts: CardOptions): Promise<Blob> {
  await ensureFonts(opts);
  const p = readPalette();
  const ja = opts.language === 'ja';

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);
  drawGrain(ctx, p);

  //header seal + wordmark, date on the right
  drawSeal(ctx, p, PAD, 58, 46);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.text;
  ctx.font = `600 30px ${SERIF}`;
  ctx.fillText('墨打', PAD + 62, 92);
  const markW = ctx.measureText('墨打').width;
  ctx.fillStyle = p.muted;
  ctx.font = `500 17px ${MONO}`;
  ctx.fillText('Sumiuchi', PAD + 62 + markW + 12, 91);
  ctx.textAlign = 'right';
  ctx.fillText(formatDate(result.timestamp), W - PAD, 91);
  ctx.textAlign = 'left';

  //hero KPM
  ctx.fillStyle = p.text;
  ctx.font = `600 196px ${SANS}`;
  const kpm = String(result.kpm);
  ctx.fillText(kpm, PAD - 8, 330);
  const kpmW = ctx.measureText(kpm).width;
  ctx.fillStyle = p.secondary;
  ctx.font = `500 24px ${MONO}`;
  ctx.fillText('KPM', PAD + kpmW + 6, 330);
  if (opts.isNewBest) drawNewBest(ctx, p, PAD + kpmW + 4, 196);

  //stat column
  const colX = 790;
  const stats: Array<[string, string]> = [
    [ja ? '正確率' : 'Accuracy', `${result.accuracy}%`],
    ['WPM', String(result.wpm)],
    [ja ? '最大連続' : 'Max streak', String(result.maxStreak)],
    [ja ? '読み表示' : 'Reveals', String(result.reveals?.length ?? 0)],
  ];
  stats.forEach(([label, value], i) => {
    const y = 192 + i * 46;
    ctx.fillStyle = p.muted;
    ctx.font = `500 17px ${SANS}`;
    ctx.fillText(label, colX, y);
    ctx.fillStyle = p.text;
    ctx.font = `500 28px ${SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(value, W - PAD, y + 2);
    ctx.textAlign = 'left';
    if (i < stats.length - 1) {
      ctx.fillStyle = p.border;
      ctx.fillRect(colX, y + 15, W - PAD - colX, 1);
    }
  });

  if (opts.excerpt) {
    ctx.fillStyle = p.secondary;
    ctx.font = `500 30px ${SERIF}`;
    const line = `「${opts.excerpt.replace(/[　 ]+/g, '　')}」`;
    ctx.fillText(fitText(ctx, line, W - PAD * 2), PAD - 14, 428);
  }

  drawSparkline(ctx, p, result.kpmHistory, opts.excerpt ? 462 : 410, 524);

  //footer what was typed + where
  ctx.fillStyle = p.border;
  ctx.fillRect(PAD, 540, W - PAD * 2, 1);
  ctx.fillStyle = p.secondary;
  ctx.font = `500 21px ${SANS}`;
  ctx.fillText(`${opts.categoryLabel} · ${opts.modeLabel}`, PAD, 582);
  ctx.fillStyle = p.muted;
  ctx.font = `500 18px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(window.location.host, W - PAD, 581);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png'),
  );
}
