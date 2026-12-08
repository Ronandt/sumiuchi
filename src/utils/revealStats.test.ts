import { describe, expect, it } from 'vitest';
import type { RunResult, WordReveal } from '../types';
import { getRevealCounts } from './revealStats';

function run(id: string, reveals?: WordReveal[], sentences?: RunResult['sentences']): RunResult {
  return {
    id,
    timestamp: Number(id),
    category: 'all',
    modeLabel: '30s',
    kpm: 0,
    wpm: 0,
    accuracy: 100,
    correctKeystrokes: 0,
    mistypes: 0,
    sentencesCompleted: 0,
    maxStreak: 0,
    durationSeconds: 30,
    kpmHistory: [],
    mistypedKana: {},
    reveals,
    sentences,
  };
}

const reveal = (vocab: string, furigana: string, difficulty?: WordReveal['difficulty']): WordReveal => ({
  sentenceText: `${vocab}を読む。`,
  vocab,
  furigana,
  ...(difficulty === undefined ? {} : { difficulty }),
});

describe('getRevealCounts', () => {
  it('groups by vocabulary + reading and sorts by frequency', () => {
    const history = [
      run('2', [
        reveal('日本', 'にほん', 2),
        reveal('猫', 'ねこ', 1),
        reveal('日本', 'にほん', 2),
      ]),
      run('1', [
        reveal('日本', 'にっぽん', 1),
        reveal('猫', 'ねこ', 0),
        reveal('学校', 'がっこう', 2),
      ]),
    ];

    expect(getRevealCounts(history)).toEqual([
      { vocab: '日本', furigana: 'にほん', count: 2, level: 2 },
      { vocab: '猫', furigana: 'ねこ', count: 2, level: 0 },
      { vocab: '日本', furigana: 'にっぽん', count: 1, level: 1 },
      { vocab: '学校', furigana: 'がっこう', count: 1, level: 2 },
    ]);
  });

  it('ignores legacy runs without reveal data', () => {
    expect(getRevealCounts([run('1')])).toEqual([]);
  });

  it('ignores malformed reveal data in older saved runs', () => {
    const malformedRun = { ...run('1'), reveals: 1 } as unknown as RunResult;
    expect(getRevealCounts([malformedRun])).toEqual([]);
  });
  it('uses the sentence level for saved reveals without an explicit level', () => {
    const savedRun = run(
      '1',
      [reveal('旅行', 'りょこう')],
      [{ id: 's1', category: 'everyday', text: '旅行を読む。', kana: 'りょこうをよむ。', difficulty: 3 }]
    );

    expect(getRevealCounts([savedRun])).toEqual([
      { vocab: '旅行', furigana: 'りょこう', count: 1, level: 3 },
    ]);
  });

  it('merges synced reveals with local history taking max count and lowest level', () => {
    const history = [
      run('1', [reveal('日本', 'にほん', 2), reveal('猫', 'ねこ', 1)]),
    ];
    const synced = {
      '日本\tにほん': { count: 4, level: 1 },
      '学校\tがっこう': { count: 2, level: 2 },
    };

    expect(getRevealCounts(history, synced)).toEqual([
      { vocab: '日本', furigana: 'にほん', count: 4, level: 1 },
      { vocab: '学校', furigana: 'がっこう', count: 2, level: 2 },
      { vocab: '猫', furigana: 'ねこ', count: 1, level: 1 },
    ]);
  });

});
