import { loadReadingOverrides } from './readingOverrides';

export interface KuromojiToken {
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  pos_detail_2?: string;
  reading?: string;
}

export interface KuromojiTokenizer {
  tokenize(text: string): KuromojiToken[];
}

interface KuromojiGlobal {
  builder(opts: { dicPath: string }): {
    build(cb: (err: Error | null, tokenizer: KuromojiTokenizer) => void): void;
  };
}

declare global {
  interface Window {
    kuromoji?: KuromojiGlobal;
  }
}

let tokenizerPromise: Promise<KuromojiTokenizer> | null = null;

function getBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

async function loadKuromojiScript(): Promise<KuromojiGlobal> {
  const g = globalThis as { kuromoji?: KuromojiGlobal };
  if (g.kuromoji) return g.kuromoji;
  if (typeof document === 'undefined') {
    //module worker: no <script> or importScripts, but the umd build still sets self.kuromoji
    await import(/* @vite-ignore */ `${getBaseUrl()}kuromoji.js`);
    if (!g.kuromoji) throw new Error('kuromoji global missing after script load');
    return g.kuromoji;
  }
  return loadKuromojiTag();
}

function loadKuromojiTag(): Promise<KuromojiGlobal> {
  if (window.kuromoji) return Promise.resolve(window.kuromoji);

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-kuromoji="true"]');
    if (existing) {
      existing.addEventListener(
        'load',
        () => {
          if (window.kuromoji) resolve(window.kuromoji);
          else {
            existing.remove();
            reject(new Error('kuromoji failed to initialize'));
          }
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          existing.remove();
          reject(new Error('Failed to load kuromoji.js'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = `${getBaseUrl()}kuromoji.js`;
    script.async = true;
    script.dataset.kuromoji = 'true';
    script.onload = () => {
      if (window.kuromoji) resolve(window.kuromoji);
      else {
        script.remove();
        reject(new Error('kuromoji global missing after script load'));
      }
    };
    script.onerror = () => {
      //drop the dead tag so a retry injects a fresh one instead of waiting on it forever
      script.remove();
      reject(new Error('Failed to load /kuromoji.js'));
    };
    document.head.appendChild(script);
  });
}

export async function getTokenizer(): Promise<KuromojiTokenizer> {
  if (tokenizerPromise) return tokenizerPromise;

  const build = loadKuromojiScript().then(
    (kuromoji) =>
      new Promise<KuromojiTokenizer>((resolve, reject) => {
        kuromoji.builder({ dicPath: `${getBaseUrl()}kuromoji-dict/` }).build((err, tokenizer) => {
          if (err || !tokenizer) reject(err ?? new Error('Failed to build Japanese dictionary'));
          else resolve(tokenizer);
        });
      })
  );

  tokenizerPromise = Promise.all([build, loadReadingOverrides()])
    .then(([tokenizer]) => tokenizer)
    .catch((err) => {
      //don't cache failures (e.g. offline before the dict was ever fetched)
      tokenizerPromise = null;
      throw err;
    });

  return tokenizerPromise;
}

//katakana to hiragana using offset, leaving punctuation alone
export function katakanaToHiragana(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += str[i];
    }
  }
  return out;
}
