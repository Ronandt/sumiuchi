export interface ChangelogEntry {
  date: string;
  items: {
    en: string[];
    ja: string[];
  };
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-14',
    items: {
      en: [
        'Redesigned the EPUB dialog: saved and newly uploaded books share one unified layout, drop an .epub anywhere to add it, and books auto-save to your shelf as soon as they finish loading.',
        'Dialogs now open instantaneously on the first click.',
        'Fixed additional corpus readings (口腔, 響板・響棒, 死人田, etc.) and dropped 1 corrupted source line.',
        'Fixed a crash when typing very fast in Focus Mode, and made typing lighter: one render per keystroke and the run clock no longer redraws the whole page.',
        'Mixed now excludes multi-sentence Passages so it stays focused on single sentences.',
      ],
      ja: [
        'EPUBダイアログを刷新：保存済み・新規読み込みを同じレイアウトに統一し、どこにドロップしても追加でき、読み込み完了と同時に本棚へ自動保存されるように。',
        'ダイアログが初回クリックから即座に開くように改善。',
        'コーパスの読みを追加点検し、誤読（口腔・響板・死人田など）の修正と破損テキスト1件の除外を実施。',
        'フォーカスモードで高速入力すると動かなくなる不具合を修正し、キー入力ごとの描画と計測タイマーによる再描画を軽量化。',
        '「すべて」カテゴリーに長文（段落）を含めないように変更。',
      ],
    },
  },
  {
    date: '2026-12-13',
    items: {
      en: [
        'Saved EPUB books now remember their chapters: pick a starting chapter or sentence right when importing or resuming (books imported before this need a re-import).',
        'The History tab shows 50 runs at a time and dialogs scroll more smoothly.',
      ],
      ja: [
        'EPUBの章を記録し、読み込み直後や再開時に好きな章・文から始められるように（以前に読み込んだ本は再読み込みが必要）。',
        '履歴タブを50件ずつ表示にし、ダイアログのスクロールも滑らかに。',
      ],
    },
  },
  {
    date: '2026-12-12',
    items: {
      en: [
        'Audited the full corpus and fixed hundreds of kanji readings (including 熱力学, 分子間力, 重力場, rendaku, and proper names) and dropped 6 corrupted source lines.',
        'EPUB import no longer freezes the page and shows progress; changing the length filters is now instant.',
        'Faster first load and smoother end-of-run screen.',
      ],
      ja: [
        'コーパス全体の読みを総点検し、熱力学・分子間力・重力場や連濁・固有名詞など多数の誤読を修正。破損した元テキスト6件を除外。',
        'EPUB読み込み中に画面が固まらなくなり、進捗を表示。文字数フィルターの変更も即時反映に。',
        '初回読み込みとラン終了時の表示を軽量化。',
      ],
    },
  },
  {
    date: '2026-12-09',
    items: {
      en: [
        'EPUB bookshelf now stays visible while importing another book, showing a preview tab you can cancel by clicking any saved book.',
        'Fixed furigana and highlight alignment across middle dots (・) and punctuation, plus reading fixes (万人受け, 延齢措置).',
      ],
      ja: [
        'EPUBの追加インポート中も本棚を表示したままにし、プレビュータブから保存済みの本へ戻せるように。',
        '中黒（・）や句読点まわりのふりがな・ハイライト位置ズレと、いくつかの読み（万人受け・延齢措置など）を修正。',
      ],
    },
  },
  {
    date: '2026-12-08',
    items: {
      en: [
        'Passages (formerly Long) now features 600 coherent multi-sentence passages (140–220 chars) for TypeRacer-style runs; shorter 52+ char single sentences now flow into Everyday, Popular, Literature, and Advanced by difficulty.',
        'Mini bookshelf: save up to 5 imported EPUBs with independent bookmarks and switch between them in Custom.',
        'Google Drive sync now also syncs your Reveals history and per-mode personal bests across devices.',
        'Code-split modals and EPUB importer for a smaller, faster initial load.',
      ],
      ja: [
        '長文モードを140〜220文字のまとまった段落（600題）に刷新し、従来の52文字以上の単文は難易度別に日常・教養・文学・上級へ統合。',
        'ミニ本棚：取り込んだEPUBを最大5冊まで独立したしおり付きで保存し、カスタムから切り替え可能に。',
        'Googleドライブ同期で、読み表示（Reveals）履歴とモード別自己ベストも端末間で同期。',
        'モーダルとEPUB取り込み処理を分割読み込みにし、初回ロードを軽量化。',
      ],
    },
  },
  {
    date: '2026-12-04',
    items: {
      en: [
        'Mobile: New run / Retry are visible right after a run without scrolling.',
        'Mobile: Restart / Skip moved above the text with bigger tap targets, and tapping them keeps the keyboard open.',
        'Mobile: long passages now scroll with you so the keyboard no longer hides the current character.',
      ],
      ja: [
        'モバイル：ラン終了後、スクロールせずに「次のラウンドへ」「もう一度」を押せるように。',
        'モバイル：「やり直す」「スキップ」を本文の上に移動し押しやすく。タップしてもキーボードが閉じないように。',
        'モバイル：長文でも入力位置に合わせてスクロールし、キーボードで隠れないように。',
      ],
    },
  },
  {
    date: '2026-12-03',
    items: {
      en: [
        'Added speed-over-time trend chart and per-category breakdown (with KPM & WPM) in Profile.',
        'Much better readings for imported books and text (台詞, 明後日, 所謂 and ~600 more).',
        'Run history now keeps your last 500 runs.',
        'XP gained and level-ups now flash in the header after each run.',
        'EPUBs: start from any sentence and pick any number of sentences per session; end custom runs early with Shift+Enter.',
        'Major code refactor and bug fixes.',
      ],
      ja: [
        'プロフィールに速度推移グラフとカテゴリー別統計（KPM・WPM併記）を追加。',
        '取り込んだ本・テキストの読みを大幅に改善（台詞、明後日、所謂など約600語）。',
        '履歴の保存上限を500件に拡大。',
        'ラン後にヘッダーへ獲得XPとレベルアップを表示。',
        'EPUB：好きな文から開始、1回の文数も自由に指定可能に。カスタムはShift+Enterで途中終了できるように。',
        '大規模なコードリファクタリングと不具合の修正。',
      ],
    },
  },
  {
    date: '2026-12-02',
    items: {
      en: [
        'Overhauled Custom mode: paste any plain Japanese text (auto-split & auto-read), load .txt/.tsv files, toggle Sequential/Shuffled, and type All lines without a preset cap.',
        'Added reading reveal tracking in results, run history, share cards, and Profile, with TSV copy and download for SRS.',
        'Increased local run history cap from 20 to 100 runs.',
        'EPUB sessions can now be as short as 10 or 20 sentences.',
        'Fixed number + counter readings in imported books and text (一週間, 三本, 一人).',
        'Fixed more readings in the corpus.',
        'Better offline support.',
      ],
      ja: [
        'カスタムモードを刷新：通常の日本語テキストをそのまま貼り付け（文分割・読み自動生成）、.txt/.tsv読込、順番/ランダム切替、「すべて」モードに対応。',
        '読み表示の履歴を結果画面・共有カード・プロフィールに追加し、SRS向けにTSVコピー・保存できるように。',
        'ローカル履歴の保存上限を20件から100件に拡大。',
        'EPUBの1回の文数に10・20を追加。',
        '取り込んだ本・テキストの数字＋助数詞の読みを修正（一週間、三本、一人など）。',
        '収録文の読みをさらに修正。',
        'オフライン対応を改善。',
      ],
    },
  },
  {
    date: '2026-12-01',
    items: {
      en: [
        'Added sharing: post your result as an image card.',
        'Improved the typing engine.',
        'Updated the corpus, new sentences, and fixed readings.',
        'Minor bug fixes.',
      ],
      ja: [
        '結果を画像カードで共有できるように。',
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
