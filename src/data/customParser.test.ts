import { describe, expect, it } from 'vitest';
import {
  customTextNeedsReadings,
  parseCustomText,
  splitPlainParagraph,
} from './customParser';
import type { KuromojiTokenizer } from '../utils/kuromoji';

describe('splitPlainParagraph', () => {
  it('splits sentences on 。！？ while keeping quotes intact', () => {
    expect(splitPlainParagraph('明日は雨だ。傘を持っていこう！')).toEqual([
      '明日は雨だ。',
      '傘を持っていこう！',
    ]);
    expect(splitPlainParagraph('「本当か？」と彼は聞いた。次の瞬間、扉が開いた。')).toEqual([
      '「本当か？」と彼は聞いた。',
      '次の瞬間、扉が開いた。',
    ]);
    expect(splitPlainParagraph('「よし！」彼は走り出した。')).toEqual([
      '「よし！」',
      '彼は走り出した。',
    ]);
  });
});

describe('parseCustomText', () => {
  it('parses TSV vocab/furigana pairs directly without needing Kuromoji', () => {
    const raw = '有機化学\tゆうきかがく\n日本\tニホン';
    expect(customTextNeedsReadings(raw)).toBe(false);
    const items = parseCustomText(raw);
    expect(items.map((s) => [s.text, s.kana])).toEqual([
      ['有機化学', 'ゆうきかがく'],
      ['日本', 'にほん'],
    ]);
  });

  it('parses inline furigana, pipe-separated, and plain kana lines', () => {
    const raw = [
      '日本語[にほんご]の練習[れんしゅう]。',
      '吾輩は猫である。 | わがはいはねこである。',
      'あさのかぜがここちよい。',
    ].join('\n');
    expect(customTextNeedsReadings(raw)).toBe(false);
    const items = parseCustomText(raw);
    expect(items.map((s) => [s.text, s.kana])).toEqual([
      ['日本語の練習。', 'にほんごのれんしゅう。'],
      ['吾輩は猫である。', 'わがはいはねこである。'],
      ['あさのかぜがここちよい。', 'あさのかぜがここちよい。'],
    ]);
  });

  it('does not suffer quadratic backtracking on long lines without brackets', () => {
    const longLine = 'あ'.repeat(50_000);
    const start = performance.now();
    const items = parseCustomText(longLine);
    const elapsedMs = performance.now() - start;

    expect(items).toHaveLength(1);
    expect(items[0].kana.length).toBe(50_000);
    expect(elapsedMs).toBeLessThan(200);
  });

  it('detects plain Japanese kanji text and auto-generates readings with a tokenizer', () => {
    const raw = '明日は東京へ行く。雨が降る。';
    expect(customTextNeedsReadings(raw)).toBe(true);

    const mockTokenizer: KuromojiTokenizer = {
      tokenize(text: string) {
        if (text === '明日は東京へ行く。') {
          return [
            { surface_form: '明日', pos: '名詞', pos_detail_1: '副詞可能', reading: 'アシタ' },
            { surface_form: 'は', pos: '助詞', pos_detail_1: '係助詞', reading: 'ハ' },
            { surface_form: '東京', pos: '名詞', pos_detail_1: '固有名詞', reading: 'トウキョウ' },
            { surface_form: 'へ', pos: '助詞', pos_detail_1: '格助詞', reading: 'ヘ' },
            { surface_form: '行く', pos: '動詞', pos_detail_1: '自立', reading: 'イク' },
            { surface_form: '。', pos: '記号', pos_detail_1: '句点' },
          ];
        }
        return [
          { surface_form: '雨', pos: '名詞', pos_detail_1: '一般', reading: 'アメ' },
          { surface_form: 'が', pos: '助詞', pos_detail_1: '格助詞', reading: 'ガ' },
          { surface_form: '降る', pos: '動詞', pos_detail_1: '自立', reading: 'フル' },
          { surface_form: '。', pos: '記号', pos_detail_1: '句点' },
        ];
      },
    };

    const items = parseCustomText(raw, mockTokenizer);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      text: '明日は東京へ行く。',
      kana: 'あしたはとうきょうへいく。',
      nameWords: ['東京'],
    });
    expect(items[1]).toMatchObject({
      text: '雨が降る。',
      kana: 'あめがふる。',
    });
  });
});

describe('typeability', () => {
  const tok = (map: Record<string, Array<[string, string?]>>): KuromojiTokenizer => ({
    tokenize(text: string) {
      const toks = map[text];
      if (!toks) throw new Error(`unexpected tokenize(${text})`);
      return toks.map(([surface_form, reading]) => ({
        surface_form,
        reading,
        pos: '名詞',
        pos_detail_1: '一般',
      }));
    },
  });

  it('folds 『』 and strips novel punctuation nobody can type', () => {
    const items = parseCustomText('『あのね……』――（うん）〜');
    expect(items.map((s) => [s.text, s.kana])).toEqual([['「あのね」うん', '「あのね」うん']]);
  });

  it('skips lines that still need readings when no tokenizer is given', () => {
    const raw = '雨が降る。\nあめがふる。';
    expect(parseCustomText(raw).map((s) => s.text)).toEqual(['あめがふる。']);
  });

  it('tokenizes the original text so katakana stays intact for kuromoji', () => {
    const items = parseCustomText(
      'コーヒーを飲む。',
      tok({ 'コーヒーを飲む。': [['コーヒー'], ['を'], ['飲む', 'ノム'], ['。']] })
    );
    expect(items[0].kana).toBe('こーひーをのむ。');
  });

  it('drops a line when kuromoji has no reading for a token', () => {
    const items = parseCustomText(
      '謎㐂字だ。',
      tok({ '謎㐂字だ。': [['謎', 'ナゾ'], ['㐂'], ['字', 'ジ'], ['だ'], ['。']] })
    );
    expect(items).toEqual([]);
  });

  it('keeps ascii digits as typeable', () => {
    expect(parseCustomText('3人\t3にん').map((s) => s.kana)).toEqual(['3にん']);
  });
});
