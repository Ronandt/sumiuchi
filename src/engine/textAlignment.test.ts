import { describe, expect, it } from 'vitest';
import { SENTENCES } from '../data/sentences';
import { JOYO_KANJI, isRareKanji, segmentHasRareKanji, segmentMatchesWords } from './kanjiLevel';
import { alignTextToKana, alignToActiveKana } from './textAlignment';
import { WORD_BANK } from '../data/words';
import { normalizeKana } from './typingEngine';

describe('alignTextToKana', () => {
  const sampleText =
    'インクの滲んだ万年筆で綴られた手紙には、活字では決して表せない書き手の呼吸が宿る。';
  const sampleKana =
    'いんくのにじんだまんねんひつでつづられたてがみには、かつじではけっしてあらわせないかきてのこきゅうがやどる。';

  it('aligns the exact literary fountain pen sentence with perchar kana and kanji word runs', () => {
    const normalized = normalizeKana(sampleKana, true);
    const segments = alignTextToKana(sampleText, sampleKana, true);

    expect(segments.map((s) => s.text).join('')).toBe(sampleText);

    const tuples = segments.map((s) => [s.text, normalized.slice(s.kanaStart, s.kanaEnd), s.kind]);
    expect(tuples).toEqual([
      ['イ', 'い', 'kana'],
      ['ン', 'ん', 'kana'],
      ['ク', 'く', 'kana'],
      ['の', 'の', 'kana'],
      ['滲', 'にじ', 'kanji'],
      ['ん', 'ん', 'kana'],
      ['だ', 'だ', 'kana'],
      ['万年筆', 'まんねんひつ', 'kanji'],
      ['で', 'で', 'kana'],
      ['綴', 'つづ', 'kanji'],
      ['ら', 'ら', 'kana'],
      ['れ', 'れ', 'kana'],
      ['た', 'た', 'kana'],
      ['手紙', 'てがみ', 'kanji'],
      ['に', 'に', 'kana'],
      ['は', 'は', 'kana'],
      ['、', '、', 'punctuation'],
      ['活字', 'かつじ', 'kanji'],
      ['で', 'で', 'kana'],
      ['は', 'は', 'kana'],
      ['決', 'けっ', 'kanji'],
      ['し', 'し', 'kana'],
      ['て', 'て', 'kana'],
      ['表', 'あらわ', 'kanji'],
      ['せ', 'せ', 'kana'],
      ['な', 'な', 'kana'],
      ['い', 'い', 'kana'],
      ['書', 'か', 'kanji'],
      ['き', 'き', 'kana'],
      ['手', 'て', 'kanji'],
      ['の', 'の', 'kana'],
      ['呼吸', 'こきゅう', 'kanji'],
      ['が', 'が', 'kana'],
      ['宿', 'やど', 'kanji'],
      ['る', 'る', 'kana'],
      ['。', '。', 'punctuation'],
    ]);

    const comma = segments.find((s) => s.text === '、');
    const period = segments.find((s) => s.text === '。');
    expect(comma?.isPunctuation).toBe(true);
    expect(comma?.kind).toBe('punctuation');
    expect(period?.isPunctuation).toBe(true);
    expect(period?.kind).toBe('punctuation');
  });

  it('collapses punctuation spans to zero-width when includePunctuation is false', () => {
    const normalized = normalizeKana(sampleKana, false);
    const segments = alignTextToKana(sampleText, sampleKana, false);

    expect(segments.map((s) => s.text).join('')).toBe(sampleText);
    expect(segments[0].kanaStart).toBe(0);
    expect(segments[segments.length - 1].kanaEnd).toBe(normalized.length);

    const comma = segments.find((s) => s.text === '、');
    const period = segments.find((s) => s.text === '。');
    expect(comma?.isPunctuation).toBe(true);
    expect(comma?.kanaStart).toBe(comma?.kanaEnd);
    expect(period?.isPunctuation).toBe(true);
    expect(period?.kanaStart).toBe(normalized.length);
    expect(period?.kanaEnd).toBe(normalized.length);

  
    const pen = segments.find((s) => s.text === '万年筆')!;
    expect(normalized.slice(pen.kanaStart, pen.kanaEnd)).toBe('まんねんひつ');
    const breath = segments.find((s) => s.text === '呼吸')!;
    expect(normalized.slice(breath.kanaStart, breath.kanaEnd)).toBe('こきゅう');
  });

  it('handles repeated hiragana anchors and ヶ inside kanji', () => {
    const text1 = '木の葉の陰';
    const kana1 = 'このはのかげ';
    const segs1 = alignTextToKana(text1, kana1, false);
    expect(segs1.map((s) => [s.text, kana1.slice(s.kanaStart, s.kanaEnd)])).toEqual([
      ['木', 'こ'],
      ['の', 'の'],
      ['葉', 'は'],
      ['の', 'の'],
      ['陰', 'かげ'],
    ]);

    //dp tie-break when a particle (が) also appears inside the preceding kanji reading (すがた)
    const text3 = '教師の姿が目に入った。';
    const kana3 = 'きょうしのすがたがめにはいった。';
    const segs3 = alignTextToKana(text3, kana3, true);
    expect(segs3.map((s) => [s.text, kana3.slice(s.kanaStart, s.kanaEnd)])).toEqual([
      ['教師', 'きょうし'],
      ['の', 'の'],
      ['姿', 'すがた'],
      ['が', 'が'],
      ['目', 'め'],
      ['に', 'に'],
      ['入', 'はい'],
      ['っ', 'っ'],
      ['た', 'た'],
      ['。', '。'],
    ]);

    const text2 = '一ヶ月の計画';
    const kana2 = 'いっかげつのけいかく';
    const segs2 = alignTextToKana(text2, kana2, false);
    expect(segs2.map((s) => [s.text, kana2.slice(s.kanaStart, s.kanaEnd)])).toEqual([
      ['一ヶ月', 'いっかげつ'],
      ['の', 'の'],
      ['計画', 'けいかく'],
    ]);
  });

  it('groups katakana and hiragana digrams (ティ, ファ, シャ, しゃ) as single kana segments', () => {
    const text = '向かいのブティックでファッションのしゃしんを撮る。';
    const kana = 'むかいのぶてぃっくでふぁっしょんのしゃしんをとる。';
    const segs = alignTextToKana(text, kana, true);
    expect(segs.map((s) => s.text).join('')).toBe(text);

    const ti = segs.find((s) => s.text === 'ティ');
    expect(ti).toBeDefined();
    expect(ti?.kind).toBe('kana');
    expect(kana.slice(ti!.kanaStart, ti!.kanaEnd)).toBe('てぃ');

    const fa = segs.find((s) => s.text === 'ファ');
    expect(fa).toBeDefined();
    expect(fa?.kind).toBe('kana');
    expect(kana.slice(fa!.kanaStart, fa!.kanaEnd)).toBe('ふぁ');

    const sho = segs.find((s) => s.text === 'ショ');
    expect(sho).toBeDefined();
    expect(sho?.kind).toBe('kana');
    expect(kana.slice(sho!.kanaStart, sho!.kanaEnd)).toBe('しょ');

    const sha = segs.find((s) => s.text === 'しゃ');
    expect(sha).toBeDefined();
    expect(sha?.kind).toBe('kana');
    expect(kana.slice(sha!.kanaStart, sha!.kanaEnd)).toBe('しゃ');
  });

  it('handles alphanumeric runs read phonetically or verbatim', () => {
    const text = 'AI技術が2026年に進化した。';
    const kana = 'えーあいぎじゅつがにせんにじゅうろくねんにしんかした。';
    const segs = alignTextToKana(text, kana, true);
    expect(segs.map((s) => s.text).join('')).toBe(text);
    const aiSeg = segs.find((s) => s.text === 'AI')!;
    expect(kana.slice(aiSeg.kanaStart, aiSeg.kanaEnd)).toBe('えーあい');
  });

  it('falls back gracefully to proportional alignment on mismatched custom kana', () => {
    const text = '日本語の文章テスト';
    const kana = 'あいうえおかきくけこ';
    const segs = alignTextToKana(text, kana, false);

    expect(segs.map((s) => s.text).join('')).toBe(text);
    expect(segs[0].kanaStart).toBe(0);
    expect(segs[segs.length - 1].kanaEnd).toBe(kana.length);
    for (let i = 0; i < segs.length; i++) {
      expect(segs[i].kanaStart).toBeLessThanOrEqual(segs[i].kanaEnd);
      if (i > 0) {
        expect(segs[i].kanaStart).toBe(segs[i - 1].kanaEnd);
      }
    }
  });

  it('aligns all 82 corpus sentences monotonically from 0 to normalizedKana.length (punctuation ON & OFF)', () => {
    expect(SENTENCES.length).toBeGreaterThanOrEqual(80);

    for (const includePunctuation of [true, false]) {
      for (const sentence of SENTENCES) {
        const normalized = normalizeKana(sentence.kana, includePunctuation);
        const segments = alignTextToKana(sentence.text, sentence.kana, includePunctuation);

        expect(
          segments.map((s) => s.text).join(''),
          `text reconstruction for ${sentence.id}`,
        ).toBe(sentence.text);

        expect(segments.length, `non-empty segments for ${sentence.id}`).toBeGreaterThan(0);
        expect(segments[0].kanaStart, `start=0 for ${sentence.id}`).toBe(0);
        expect(
          segments[segments.length - 1].kanaEnd,
          `end=len for ${sentence.id}`,
        ).toBe(normalized.length);

        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          expect(seg.kanaStart, `${sentence.id} seg[${i}]`).toBeLessThanOrEqual(seg.kanaEnd);
          if (i > 0) {
            expect(seg.kanaStart, `${sentence.id} contiguous seg[${i}]`).toBe(
              segments[i - 1].kanaEnd,
            );
          }
          if (seg.kind === 'kana') {
            expect(
              seg.text.length === 1 || seg.text.length === 2,
              `${sentence.id} kana unit "${seg.text}"`,
            ).toBe(true);
            expect(seg.kanaEnd - seg.kanaStart, `${sentence.id} exact kana span`).toBe(
              seg.text.length,
            );
          }
          if (seg.isPunctuation && !includePunctuation) {
            expect(seg.kanaStart, `${sentence.id} zero-width punct`).toBe(seg.kanaEnd);
          }
          if (!seg.isPunctuation && seg.text.trim().length > 0) {
            expect(
              seg.kanaEnd - seg.kanaStart,
              `${sentence.id} non-empty span for "${seg.text}"`,
            ).toBeGreaterThan(0);
          }
          if (seg.kind === 'kanji') {
            expect(seg.reading, `${sentence.id} kanji reading for "${seg.text}"`).toBe(
              normalized.slice(seg.kanaStart, seg.kanaEnd),
            );
          } else {
            expect(seg.reading, `${sentence.id} non-kanji reading omitted`).toBeUndefined();
          }
        }

        // concatenated segments must rebuild normalizedKana
        const rebuilt = segments
          .map((seg) => {
            if (seg.kind === 'kanji') return seg.reading ?? '';
            if (seg.kind === 'kana') return normalizeKana(seg.text, true);
            // typed punctuation counts, display-only marks (spaces, ・) normalize to ''
            if (seg.isPunctuation) return includePunctuation ? normalizeKana(seg.text, true) : '';
            return '';
          })
          .join('');
        expect(rebuilt, `rebuilt normalizedKana for ${sentence.id} (punct=${includePunctuation})`).toBe(
          normalized,
        );
      }
    }
  });
});

describe('furigana readings and kanjiLevel (Jōyō 2,136)', () => {
  it('populates accurate reading on kanji segments for 万年筆, 経文, and 三身即一 (punct ON & OFF)', () => {
    for (const includePunctuation of [true, false]) {
      const penSegs = alignTextToKana(
        'インクの滲んだ万年筆で綴られた手紙。',
        'いんくのにじんだまんねんひつでつづられたてがみ。',
        includePunctuation,
      );
      expect(penSegs.find((s) => s.text === '万年筆')?.reading).toBe('まんねんひつ');
      expect(penSegs.find((s) => s.text === '滲')?.reading).toBe('にじ');
      expect(penSegs.find((s) => s.text === '手紙')?.reading).toBe('てがみ');

      const sutraSegs = alignTextToKana(
        '古い経文を唱える。',
        'ふるいきょうもんをとなえる。',
        includePunctuation,
      );
      expect(sutraSegs.find((s) => s.text === '経文')?.reading).toBe('きょうもん');

      const sanshinSegs = alignTextToKana(
        '三身即一の教えを説く。',
        'さんじんそくいつのおしえをとく。',
        includePunctuation,
      );
      expect(sanshinSegs.find((s) => s.text === '三身即一')?.reading).toBe('さんじんそくいつ');
    }
  });

  it('contains all 2,136 official Jōyō kanji and classifies rare kanji accurately', () => {
    expect(JOYO_KANJI.size).toBe(2136);

    // rare (non-joyo) kanji
    expect(isRareKanji('饒')).toBe(true);
    expect(isRareKanji('滲')).toBe(true);
    expect(isRareKanji('綴')).toBe(true);
    expect(isRareKanji('魑')).toBe(true);
    expect(isRareKanji('齟')).toBe(true);

    // joyo kanji
    expect(isRareKanji('橋')).toBe(false);
    expect(isRareKanji('鬱')).toBe(false);
    expect(isRareKanji('万')).toBe(false);
    expect(isRareKanji('年')).toBe(false);
    expect(isRareKanji('筆')).toBe(false);

    // non-kanji and iteration mark 々
    expect(isRareKanji('々')).toBe(false);
    expect(isRareKanji('あ')).toBe(false);
    expect(isRareKanji('ア')).toBe(false);
    expect(isRareKanji('ー')).toBe(false);
    expect(isRareKanji('。')).toBe(false);
    expect(isRareKanji('A')).toBe(false);
  });

  it('detects rare kanji in TextSegments via segmentHasRareKanji', () => {
    const segs = alignTextToKana(
      '橋下の発言は、ただ饒舌というだけではない。',
      'はしもとのはつげんは、ただじょうぜつというだけではない。',
      true,
    );
    const hashi = segs.find((s) => s.text === '橋下')!;
    const jozetsu = segs.find((s) => s.text === '饒舌')!;
    const comma = segs.find((s) => s.text === '、')!;
    const ha = segs.find((s) => s.text === 'は')!;

    expect(segmentHasRareKanji(hashi)).toBe(false);
    expect(segmentHasRareKanji(hashi, ['橋下'])).toBe(true);
    expect(segmentHasRareKanji(hashi, ['橋下徹'])).toBe(true);
    expect(
      segmentHasRareKanji(
        { text: '橋下氏', kanaStart: 0, kanaEnd: 5, kind: 'kanji', reading: 'はしもとし' },
        ['橋下'],
      ),
    ).toBe(true);
    expect(segmentHasRareKanji(jozetsu)).toBe(true);
    expect(segmentHasRareKanji(comma, ['、'])).toBe(false);
    expect(segmentHasRareKanji(ha, ['は'])).toBe(false);

    // note: 々 inside kanji is not considered rare
    expect(
      segmentHasRareKanji({ text: '日々', kanaStart: 0, kanaEnd: 2, kind: 'kanji', reading: 'ひび' }),
    ).toBe(false);
  });

  it('aligns space-separated word assortments with exact per-word readings and zero-length space spans (punct ON & OFF)', () => {
    const text = '図書館　静寂　邂逅　余韻';
    const kana = 'としょかん　せいじゃく　かいこう　よいん';

    for (const includePunctuation of [true, false]) {
      const normalized = normalizeKana(kana, includePunctuation);
      const segs = alignTextToKana(text, kana, includePunctuation);

      expect(segs.map((s) => s.text).join('')).toBe(text);
      expect(segs).toEqual([
        { text: '図書館', kanaStart: 0, kanaEnd: 5, kind: 'kanji', reading: 'としょかん' },
        { text: '　', kanaStart: 5, kanaEnd: 5, kind: 'punctuation', isPunctuation: true },
        { text: '静寂', kanaStart: 5, kanaEnd: 10, kind: 'kanji', reading: 'せいじゃく' },
        { text: '　', kanaStart: 10, kanaEnd: 10, kind: 'punctuation', isPunctuation: true },
        { text: '邂逅', kanaStart: 10, kanaEnd: 14, kind: 'kanji', reading: 'かいこう' },
        { text: '　', kanaStart: 14, kanaEnd: 14, kind: 'punctuation', isPunctuation: true },
        { text: '余韻', kanaStart: 14, kanaEnd: 17, kind: 'kanji', reading: 'よいん' },
      ]);
      expect(segs[segs.length - 1].kanaEnd).toBe(normalized.length);
    }

    //half-width space separated words (mixing katakana digram and kanji)
    const mixedSegs = alignTextToKana(
      'ブティック 虎視眈々 珈琲',
      'ぶてぃっく こしたんたん こーひー',
      true,
    );
    const spaces = mixedSegs.filter((s) => s.text === ' ');
    expect(spaces.length).toBe(2);
    for (const sp of spaces) {
      expect(sp.kind).toBe('punctuation');
      expect(sp.isPunctuation).toBe(true);
      expect(sp.kanaStart).toBe(sp.kanaEnd);
    }
    expect(mixedSegs.find((s) => s.text === '虎視眈々')?.reading).toBe('こしたんたん');
    expect(mixedSegs.find((s) => s.text === '珈琲')?.reading).toBe('こーひー');
  });
});

describe('segmentMatchesWords', () => {
  const seg = (text: string, kind: 'kanji' | 'kana' = 'kanji') => ({
    text,
    kind,
    kanaStart: 0,
    kanaEnd: 1,
  });

  it('matches exact, contained and containing names', () => {
    expect(segmentMatchesWords(seg('莉奈子'), ['莉奈子'])).toBe(true);
    expect(segmentMatchesWords(seg('武藤莉奈子'), ['莉奈子'])).toBe(true);
    expect(segmentMatchesWords(seg('秀吉'), ['羽柴秀吉'])).toBe(true);
  });

  it('ignores non-kanji segments, unrelated words and missing lists', () => {
    expect(segmentMatchesWords(seg('りなこ', 'kana'), ['りなこ'])).toBe(false);
    expect(segmentMatchesWords(seg('学校'), ['莉奈子'])).toBe(false);
    expect(segmentMatchesWords(seg('学校'))).toBe(false);
  });
});

describe('alignToActiveKana (words mode gaps)', () => {
  it('keeps each word reading inside its own word when the live kana has no spaces', () => {
    const text = '咄嗟　縹渺　帰る　頭　呟く';
    const kana = 'とっさ　ひょうびょう　かえる　あたま　つぶやく';
    const segs = alignToActiveKana(text, kana, normalizeKana(kana, true), true);
    const kanji = segs.filter((s) => s.kind === 'kanji').map((s) => [s.text, s.reading]);
    expect(kanji).toEqual([['咄嗟', 'とっさ'], ['縹渺', 'ひょうびょう'], ['帰', 'かえ'], ['頭', 'あたま'], ['呟', 'つぶや']]);
  });

  it('shifts later gaps after an alternate-reading swap', () => {
    const segs = alignToActiveKana('私　頭', 'わたし　あたま', 'わたくしあたま', true);
    expect(segs.filter((s) => s.kind === 'kanji').map((s) => s.reading)).toEqual(['わたくし', 'あたま']);
  });

  it('never lets a segment straddle a word gap across the whole word bank', () => {
    const broken: string[] = [];
    for (let i = 0; i < WORD_BANK.length; i += 9) {
      const line = WORD_BANK.slice(i, i + 9);
      const text = line.map((w) => w.text).join('　');
      const kana = line.map((w) => w.kana).join('　');
      const norm = normalizeKana(kana, true);
      const ends: number[] = [];
      let pos = 0;
      for (const w of line) ends.push((pos += normalizeKana(w.kana, true).length));
      for (const seg of alignToActiveKana(text, kana, norm, true)) {
        if (seg.kanaEnd === seg.kanaStart) continue;
        const wordIdx = ends.findIndex((e) => seg.kanaStart < e);
        if (seg.kanaEnd > ends[wordIdx]) broken.push(`${seg.text}=${norm.slice(seg.kanaStart, seg.kanaEnd)}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it('preserves word gaps across multiple alternate-reading swaps of differing lengths', () => {
    const segsNetZero = alignToActiveKana(
      '私　青空　明日',
      'わたし　あおぞら　あした',
      'わたくしあおぞらあす',
      true,
    );
    expect(segsNetZero.filter((s) => s.kind === 'kanji').map((s) => [s.text, s.reading])).toEqual([
      ['私', 'わたくし'],
      ['青空', 'あおぞら'],
      ['明日', 'あす'],
    ]);

    const segsGrow = alignToActiveKana(
      '私　頭　日本',
      'わたし　あたま　にほん',
      'わたくしあたまにっぽん',
      true,
    );
    expect(segsGrow.filter((s) => s.kind === 'kanji').map((s) => [s.text, s.reading])).toEqual([
      ['私', 'わたくし'],
      ['頭', 'あたま'],
      ['日本', 'にっぽん'],
    ]);
  });

  it('keeps CJK Extension B surrogate-pair kanji intact as kanji segments', () => {
    const segs = alignTextToKana('𠮟る。𠮷野家', 'しかる。よしのや', true);
    const kanji = segs.filter((s) => s.kind === 'kanji').map((s) => [s.text, s.reading]);
    expect(kanji).toEqual([
      ['𠮟', 'しか'],
      ['𠮷野家', 'よしのや'],
    ]);
  });

  it('preserves ・ and punctuation anchors in alignToActiveKana (punctuation ON & OFF)', () => {
    const text = 'さまざまな関係を形式化・公理化して調べる。';
    const rawKana = 'さまざまなかんけいをけいしきか・こうりかしてしらべる。';
    for (const includePunct of [true, false]) {
      const activeKana = normalizeKana(rawKana, includePunct);
      const segs = alignToActiveKana(text, rawKana, activeKana, includePunct);
      const keishiki = segs.find((s) => s.text === '形式化');
      const kouri = segs.find((s) => s.text === '公理化');
      expect(keishiki?.reading).toBe('けいしきか');
      expect(kouri?.reading).toBe('こうりか');
      expect(activeKana.slice(keishiki!.kanaStart, keishiki!.kanaEnd)).toBe('けいしきか');
      expect(activeKana.slice(kouri!.kanaStart, kouri!.kanaEnd)).toBe('こうりか');
    }
  });
});

describe('particles that repeat a neighbouring reading', () => {
  const kanjiReadings = (text: string, kana: string) =>
    alignTextToKana(text, kana, true)
      .filter((s) => s.kind === 'kanji')
      .map((s) => kana.slice(s.kanaStart, s.kanaEnd));

  it.each([
    ['自分の能力', 'じぶんののうりょく', ['じぶん', 'のうりょく']],
    ['仕事と介護', 'しごととかいご', ['しごと', 'かいご']],
    ['男と知った', 'おとことしった', ['おとこ', 'し']],
    ['所作事と呼ばれる', 'しょさごととよばれる', ['しょさごと', 'よ']],
    ['統計学が駆使される', 'とうけいがくがくしされる', ['とうけいがく', 'くし']],
    ['母は死んだ', 'はははしんだ', ['はは', 'し']],
    ['狼狽て又吸付いて', 'あわててまたすいついて', ['あわて', 'またすいつ']],
  ])('%s', (text, kana, expected) => {
    expect(kanjiReadings(text, kana)).toEqual(expected);
  });
});
