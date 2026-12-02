import { describe, expect, it } from 'vitest';
import { parseCustomText } from './customParser';

describe('parseCustomText', () => {
  it('parses inline furigana, pipe-separated, and plain kana lines', () => {
    const items = parseCustomText(
      [
        '日本語[にほんご]を練習[れんしゅう]する。',
        '明日行く | あしたいく',
        'カタカナをひらがなに。',
      ].join('\n')
    );

    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ text: '日本語を練習する。', kana: 'にほんごをれんしゅうする。' });
    expect(items[1]).toMatchObject({ text: '明日行く', kana: 'あしたいく' });
    expect(items[2]).toMatchObject({ text: 'カタカナをひらがなに。', kana: 'かたかなをひらがなに。' });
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
});
