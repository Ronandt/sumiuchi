import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readTokens } from './japaneseReading';
import type { KuromojiTokenizer } from './kuromoji';
import { setReadingOverrides } from './readingOverrides';
import overrides from '../data/readingOverrides.json';
import wordReadings from '../../scripts/word-readings.json';

setReadingOverrides(overrides);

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

describe('readTokens overrides', () => {
  it.each([
    ['台詞', 'せりふ'],
    ['明後日', 'あさって'],
    ['日本', 'にほん'],
    ['日本人', 'にほんじん'],
    ['和英', 'わえい'],
    ['振り仮名', 'ふりがな'],
    ['所謂', 'いわゆる'],
    ['他人事', 'ひとごと'],
    ['其処', 'そこ'],
    ['部屋中', 'へやじゅう'],
    ['洒落', 'しゃれ'],
  ])('%s → %s', (text, kana) => {
    expect(read(text)).toBe(kana);
  });

  it('applies inside sentences', () => {
    expect(read('彼の台詞は短かった')).toBe('かれのせりふはみじかかった');
    expect(read('明後日は日本に帰る')).toBe('あさってはにほんにかえる');
  });

  it('only matches whole tokens', () => {
    expect(read('宿題が出来る')).toBe('しゅくだいができる');
    expect(read('今日は暑い')).toBe('きょうはあつい');
    expect(read('外国人が多い')).toBe('がいこくじんがおおい');
  });

  it('never fires inside a number', () => {
    expect(read('五分後に出る')).toBe('ごふんごにでる');
    expect(read('十五日に会う')).toBe('じゅうごにちにあう');
    expect(read('一千万円')).toBe('いっせんまんえん');
    expect(read('三十日')).toBe('さんじゅうにち');
    expect(read('二十三日')).toBe('にじゅうさんにち');
    expect(read('二分待った')).toBe('にふんまった');
    expect(read('十二月三日')).toBe('じゅうにがつみっか');
    expect(read('二十日')).toBe('はつか');
  });

  it('can be turned off', () => {
    expect(readTokens('台詞', tokenizer, { overrides: false })?.kana).toBe('だいし');
  });

  it('voices compound suffix 不足 to ぶそく while keeping standalone 不足 as ふそく', () => {
    expect(read('カルシウム不足')).toBe('かるしうむぶそく');
    expect(read('睡眠不足になる')).toBe('すいみんぶそくになる');
    expect(read('人員の不足が深刻だ')).toBe('じんいんのふそくがしんこくだ');
  });
});

const TYPEABLE_HIRA_RE = /^[\u3041-\u308D\u308F\u3092-\u3094ー]+$/;

//scripts/word-readings.json feeds both the corpus extractor and this table; keep them in agreement
describe('shared word readings', () => {
  it.each(Object.entries(wordReadings))('%s → %s', (word, kana) => {
    expect(kana).toMatch(TYPEABLE_HIRA_RE);
    expect(read(word)).toBe(kana);
    expect(read(`それは${word}だった`)).toBe(`それは${kana}だった`);
  });
});

describe('readTokens 何', () => {
  it.each([
    ['何とも言えない', 'なんともいえない'],
    ['何でもない', 'なんでもない'],
    ['何の話', 'なんのはなし'],
    ['何という事だ', 'なんということだ'],
    ['何なの', 'なんなの'],
    ['何でしょう', 'なんでしょう'],
    ['何て言った', 'なんていった'],
    ['何を', 'なにを'],
    ['何が', 'なにが'],
    ['何も', 'なにも'],
    ['何か', 'なにか'],
    ['何それ', 'なにそれ'],
    ['何と何を', 'なにとなにを'],
  ])('%s -> %s', (text, kana) => {
    expect(read(text)).toBe(kana);
  });
});
