export interface ChangelogEntry {
  date: string;
  items: {
    en: string[];
    ja: string[];
  };
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-02',
    items: {
      en: ['Fixed more readings in the corpus.', 'Better offline support.'],
      ja: ['収録文の読みをさらに修正。', 'オフライン対応を改善。'],
    },
  },
  {
    date: '2026-12-01',
    items: {
      en: [
        'Added sharing: post your result as an image card.',
        'Added reveal history beneath run lines and a deduplicated, frequency-sorted Reveals tab in Profile.',
        'Added reveal counts to the recap, share cards, and run history.',
        'Added an SRS-friendly TSV export for Reveals.',
        'Improved the typing engine.',
        'Updated the corpus, new sentences, and fixed readings.',
        'Minor bug fixes.',
      ],
      ja: [
        '結果を画像カードで共有できるように。',
        '各ランの文ごとに読みを表示した語を記録し、プロフィールに出現回数順の「Reveals」タブを追加。',
        '結果画面・共有カード・履歴にRevealsの回数を追加。',
        'Revealsから単語と読みをSRS向けのTSV形式でコピーできるように。',
        'タイピングエンジンを改善。',
        '収録文を更新し、読みを修正。',
        '不具合を修正。',
      ],
    },
  },
  {
    date: '2026-11-30',
    items: {
      en: [
        'Added Direct JIS Kana mode (type with JIS kana layout directly, no OS IME or Enter needed).',
        'Added Strict kanji toggle for Japanese IME mode (requires exact kanji and katakana conversion).',
        'Anchored the OS IME candidate popup directly beneath the typing buffer.',
        'Renamed the Display menu to Settings.',
      ],
      ja: [
        'JISかな直接入力モードを追加（OSのIMEやEnter確定なしでそのまま入力可能）。',
        '日本語IMEモードに「漢字変換」必須オプションを追加（漢字・カタカナの正確な変換を判定）。',
        '日本語IMEの変換候補ポップアップが入力バッファのすぐ下に表示されるよう修正。',
        '「表示」メニューを「設定」に名称変更。',
      ],
    },
  },
  {
    date: '2026-11-29',
    items: {
      en: [
        'Added interchangeable alternate reading support (良い, 日本, 私, 明日, 行く, 本当に, 埋もれる, etc.) in both Romaji and IME modes.',
        'Fixed misread kanji readings across the built-in and pack corpus.',
      ],
      ja: [
        '複数の自然な読みがある語（良い・日本・私・明日・行く・本当に・埋もれる等）の両方の読みをローマ字・IMEの両方で許容。',
        '収録文・パック内の読み誤りを修正。',
      ],
    },
  },
  {
    date: '2026-11-28',
    items: {
      en: [
        'Initial release of 墨打 (Sumiuchi): zero-IME Romaji and Japanese IME modes, Lv.0–Lv.6 native corpus, local EPUB importer, offline PWA, and optional Google Drive profile sync.',
        'Fixed mobile soft-keyboard Backspace handling and popover alignment on narrow screens.',
      ],
      ja: [
        '墨打 (Sumiuchi) 公開：IME不要のローマ字入力・日本語IME対応、Lv.0〜Lv.6のネイティブ収録文、ローカルEPUB取り込み、オフラインPWA、任意のGoogle Drive同期。',
        'モバイル端末のBackspace挙動と狭い画面でのポップオーバー位置を修正。',
      ],
    },
  },
];
