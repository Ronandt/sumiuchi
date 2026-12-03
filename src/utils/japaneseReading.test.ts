import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readTokens } from './japaneseReading';
import type { KuromojiTokenizer } from './kuromoji';

const kuromoji = createRequire(import.meta.url)('kuromoji') as {
  builder(opts: { dicPath: string }): {
    build(cb: (err: Error | null, tokenizer: KuromojiTokenizer) => void): void;
  };
};

let tokenizer: KuromojiTokenizer;

beforeAll(
  () =>
    new Promise<void>((resolve, reject) => {
      kuromoji
        .builder({ dicPath: path.resolve(__dirname, '../../public/kuromoji-dict') })
        .build((err, t) => {
          if (err) reject(err);
          else {
            tokenizer = t;
            resolve();
          }
        });
    }),
  30_000
);

const read = (text: string) => readTokens(text, tokenizer)?.kana;

describe('readTokens counters', () => {
  it.each([
    ['一週間', 'いっしゅうかん'],
    ['一回', 'いっかい'],
    ['六回', 'ろっかい'],
    ['十回', 'じゅっかい'],
    ['百回', 'ひゃっかい'],
    ['一冊', 'いっさつ'],
    ['六冊', 'ろくさつ'],
    ['一頭', 'いっとう'],
    ['一本', 'いっぽん'],
    ['三本', 'さんぼん'],
    ['四本', 'よんほん'],
    ['六本', 'ろっぽん'],
    ['八本', 'はっぽん'],
    ['二十本', 'にじゅっぽん'],
    ['何本', 'なんぼん'],
    ['三匹', 'さんびき'],
    ['一分', 'いっぷん'],
    ['三分', 'さんぷん'],
    ['四分', 'よんぷん'],
    ['三百', 'さんびゃく'],
    ['六百', 'ろっぴゃく'],
    ['八百', 'はっぴゃく'],
    ['三千', 'さんぜん'],
    ['八千', 'はっせん'],
    ['三階', 'さんがい'],
    ['一人', 'ひとり'],
    ['二人', 'ふたり'],
    ['十一人', 'じゅういちにん'],
    ['四人', 'よにん'],
    ['四時', 'よじ'],
    ['九時', 'くじ'],
    ['一時間', 'いちじかん'],
    ['一度', 'いちど'],
  ])('%s → %s', (text, kana) => {
    expect(read(text)).toBe(kana);
  });

  it('fixes counters inside a sentence', () => {
    expect(read('一週間ぶりに帰ってきた')).toBe('いっしゅうかんぶりにかえってきた');
  });
});
