import type { CategoryId } from '../types';
import type { PackCategory } from './packLoader';

export type UiLanguage = 'ja' | 'en';

export interface UiCopy {
  brandTitle: string;
  brandTitleHint: string;
  //header & Display popover
  btnDisplay: string;
  btnDisplayTitle: string;
  displayFurigana: string;
  displayFont: string;
  displayInput: string;
  inputModeLabels: Record<'romaji' | 'kana' | 'ime', string>;
  toggleStrictIme: string;
  toggleStrictImeTitle: string;
  fontSerif: string;
  fontSans: string;
  stateOn: string;
  stateOff: string;
  soundNormal: string;
  soundLoud: string;
  toggleFuriganaLabels: Record<'off' | 'names' | 'rare' | 'all', string>;
  toggleFuriganaHints: Record<'off' | 'names' | 'rare' | 'all', string>;
  toggleFuriganaTitle: string;
  toggleKana: string;
  toggleKanaTitle: string;
  toggleRomaji: string;
  toggleRomajiTitle: string;
  togglePunct: string;
  togglePunctTitle: string;
  toggleEnglish: string;
  toggleEnglishTitle: string;
  toggleSound: string;
  toggleSoundTitle: string;
  btnHistory: string;
  btnHistoryTitle: string;
  btnInfo: string;
  btnInfoTitle: string;
  btnThemeToLight: string;
  btnThemeToDark: string;
  btnThemeTitle: string;
  btnLangToggle: string;
  btnLangTitle: string;
  btnCustomEdit: string;
  btnCustomEditTitle: string;
  //categories
  categoryLabels: Record<CategoryId, string>;
  contentTypeLabels: Record<'sentences' | 'words' | 'long' | 'custom', string>;
  navContentTypeAria: string;
  navCategoryAria: string;
  navWordLevelAria: string;
  categoryDescriptions: Record<CategoryId, string>;
  //modes
  sentenceUnit: (count: number) => string;
  wordUnit: (count: number) => string;
  hudWordsUnit: string;
  modeEndless: string;
  modeAll: (count: number) => string;
  customOrderSequential: string;
  customOrderShuffled: string;
  customEditSource: string;
  customEditBook: string;
  navCustomAria: string;
  wordLevelLabels: Record<'all' | 'beginner' | 'easy' | 'normal' | 'hard', string>;
  //difficulty badges
  difficultyLabels: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, string>;
  //typingStage
  imeWarningLead: string;
  imeWarningStrong: string;
  imeWarningTail: string;
  btnSwitchToIme: string;
  btnClose: string;
  hudSentencesUnit: string;
  promptStart: string;
  promptStartKana: string;
  promptStartIme: string;
  promptStartStrictIme: string;
  tapToType: string;
  tapToResume: string;
  tapToTypeLabel: string;
  btnRestart: string;
  btnSkip: string;
  btnFinishEndless: string;
  peekReadingLabel: string;
  peekInputLabel: string;
  peekHintForReading: string;
  peekHintForInput: string;
  sprintKanaUnit: string;
  //footer
  footerRestart: string;
  footerPeek: string;
  footerClear: string;
  footerRomajiSystems: string;
  footerNoAccount: string;
  footerFocusOn: string;
  footerFocusOff: string;
  footerFocusTitle: string;
  footerCorpusCount: (count: number) => string;
  footerChangelog: string;
  changelogTitle: string;
  //resultsScreen
  resultsNewBest: string;
  resultsCorrectMistypes: (correct: number, mistypes: number) => string;
  resultsMaxStreakSub: string;
  resultsRevealsSub: string;
  xpLevelUp: string;
  resultsKpmChartTitle: string;
  resultsMistypedTitle: string;
  resultsMistypedSub: string;
  resultsPerfect: string;
  resultsMistypeTimes: (count: number) => string;
  resultsNextSentence: string;
  //fresh run with new lines
  resultsNewRun: string;
  //run it back on the same lines
  resultsRetry: string;
  resultsShare: string;
  resultsCopied: string;
  shareTitle: string;
  shareCopyImage: string;
  shareDownload: string;
  shareCopyText: string;
  resultsShareText: (kpm: number, accuracy: number, label: string, reveals: number) => string;
  resultsSourcePrefix: string;
  resultsRecentTitle: string;
  resultsClearHistory: string;
  colDate: string;
  colCategory: string;
  colMode: string;
  colKpm: string;
  colWpm: string;
  colAccuracy: string;
  colCompleted: string;
  colReveals: string;
  historyTitle: string;
  historyBestWpmSub: string;
  historyBestAccSub: string;
  historyEmpty: string;
  historyClearAll: string;
  historyRetry: string;
  historyRetryAll: string;
  historyExpandHint: string;
  historyTabReveals: string;
  historyRevealsLabel: string;
  historyRevealLevelLabel: string;
  historyRevealVocabLabel: string;
  historyRevealFuriganaLabel: string;
  historyRevealCountLabel: string;
  historyRevealsEmpty: string;
  historyExportReveals: string;
  historyExportRevealsTitle: string;
  historyDownloadReveals: string;
  historyDownloadRevealsTitle: string;
  historyExportCopied: string;
  historyExportFailed: string;
  customTitle: string;
  customTipFuriganaTitle: string;
  customTipPipeTitle: string;
  customTipPipeCode: string;
  customTipKanaTitle: string;
  customTipKanaCode: string;
  customPlaceholder: string;
  customParsedCount: (count: number) => string;
  customInsertSample: string;
  customCancel: string;
  customStart: (count: number) => string;
  infoTitle: string;
  infoTabLevels: string;
  infoTabControls: string;
  infoLevelHeading: string;
  infoLevelEquiv: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, string>;
  infoLevelNative: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, string>;
  infoLevelSummary: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, string>;
  infoLevelCriteria: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, string>;
  infoLevelCaveat: string;
  infoCategoryHeading: string;
  infoCategoryCriteria: Record<PackCategory, string>;
  infoCorpusHeading: string;
  infoCorpusBody: string;
  infoFuriganaNote: string;
  infoFocusLabel: string;
  infoFocusDesc: string;
  infoInputLabel: string;
  infoInputDesc: string;
  infoShortcutsHeading: string;
  infoShortcutRestart: string;
  infoShortcutPeek: string;
  infoShortcutPeekIme: string;
  infoShortcutFurigana: string;
  infoShortcutClose: string;
  infoShortcutClear: string;
  infoShortcutEnter: string;
}

const JA_COPY: UiCopy = {
  brandTitle: '墨打',
  brandTitleHint: 'クリックでやり直し',
  btnDisplay: '設定',
  btnDisplayTitle: '表示・入力・音声設定',
  displayFurigana: 'ふりがな',
  displayFont: '書体',
  displayInput: '入力',
  inputModeLabels: {
    romaji: 'ローマ字',
    kana: 'かな入力',
    ime: 'IME',
  },
  toggleStrictIme: '漢字変換',
  toggleStrictImeTitle: '漢字・カタカナへの正確な変換を必須にする',
  fontSerif: '明朝',
  fontSans: 'ゴシック',
  stateOn: 'オン',
  stateOff: 'オフ',
  soundNormal: '標準',
  soundLoud: '大',
  toggleFuriganaLabels: {
    off: 'オフ',
    names: '固有名詞',
    rare: '難読',
    all: 'すべて',
  },
  toggleFuriganaHints: {
    off: 'ふりがなを表示しない',
    names: '人名・地名などの固有名詞と、原著で特殊な読みが振られた語（ごく一般的な名前は除く）。「難読」と同時に選べます',
    rare: '常用外の漢字と、原著でルビが振られていた単語。「固有名詞」と同時に選べます',
    all: 'すべての漢字にふりがなを表示',
  },
  toggleFuriganaTitle: '漢字のふりがな（固有名詞・難読は組み合わせ可）',
  toggleKana: 'かな',
  toggleKanaTitle: 'ひらがな読みガイドの表示切替',
  toggleRomaji: 'ローマ字',
  toggleRomajiTitle: 'ローマ字ガイドの表示切替',
  togglePunct: '句読点',
  togglePunctTitle: '句読点・記号の入力有無',
  toggleEnglish: '英訳',
  toggleEnglishTitle: '英語ヒントの表示切替',
  toggleSound: '音',
  toggleSoundTitle: 'タイプ音のオン・オフ',
  btnHistory: 'プロフィール',
  btnHistoryTitle: 'レベル・統計・記録',
  btnInfo: '使い方',
  btnInfoTitle: '使い方・難易度の基準・操作方法',
  btnThemeToLight: 'ライトモードに切替',
  btnThemeToDark: 'ダークモードに切替',
  btnThemeTitle: 'テーマ切替 (ダーク / ライト)',
  btnLangToggle: 'EN',
  btnLangTitle: 'Switch UI to English',
  btnCustomEdit: '編集',
  btnCustomEditTitle: 'カスタムテキストを編集',
  contentTypeLabels: { sentences: '文章', words: '単語', long: '長文', custom: 'カスタム' },
  navContentTypeAria: '出題タイプ',
  navCategoryAria: '文章カテゴリー',
  navWordLevelAria: '単語の難易度',
  categoryLabels: {
    all: 'すべて',
    beginner: '入門',
    everyday: '日常',
    popular: '読み物',
    literature: '文学',
    advanced: '上級',
    long: '長文',
    esoteric: '極難',
    words: '単語',
    custom: 'カスタム',
  },
  categoryDescriptions: {
    all: '長文を除くすべての文章カテゴリー・難易度からランダムに出題',
    beginner: 'かなと小学1–2年の漢字だけで書かれた、短くやさしい文（難易度 0）',
    everyday: '自然でリズムの良い日常・会話フルセンテンス（難易度 1–2）',
    popular: '歴史・ビジネス・実用書からエンタメ小説まで、一般向けの読みやすい文章（難易度 2–3）',
    literature: '随筆・小説風の豊かな日本語表現（難易度 3）',
    advanced: '高密度な漢字・専門語・四字熟語を含む難読文（難易度 4–5）',
    long: '140〜220文字のまとまった段落を一気に打つ長文モード（難易度 1–5）',
    esoteric: '漢検準1級〜1級レベルの難読語彙・文語・四字熟語を織り込んだ極難フルセンテンス',
    words: '文ではなく多様な日本語の単語をスペース不要で連続入力',
    custom: '自分で貼り付けた日本語テキストやEPUBで自由に練習',
  },
  sentenceUnit: (count) => `${count}文`,
  wordUnit: (count) => `${count}語`,
  hudWordsUnit: '語',
  modeEndless: 'エンドレス',
  modeAll: (count) => (count > 0 ? `すべて（${count}文）` : 'すべて'),
  customOrderSequential: '順番',
  customOrderShuffled: 'ランダム',
  customEditSource: '編集 / 読込',
  customEditBook: '編集',
  navCustomAria: 'カスタム設定',
  wordLevelLabels: {
    all: '全レベル',
    beginner: '入門',
    easy: '易しい',
    normal: '普通',
    hard: '難しい',
  },
  difficultyLabels: {
    0: 'Lv.0 入門',
    1: 'Lv.1 初級',
    2: 'Lv.2 標準',
    3: 'Lv.3 文芸',
    4: 'Lv.4 上級',
    5: 'Lv.5 達人',
    6: 'Lv.6 極難',
  },
  imeWarningLead: '日本語IMEが有効になっています。OSの入力を',
  imeWarningStrong: '英数（直接入力）',
  imeWarningTail: 'に切り替えてそのままローマ字入力してください。',
  btnSwitchToIme: 'IMEモードに切替',
  btnClose: '閉じる',
  hudSentencesUnit: '文',
  promptStart: 'ローマ字でそのままタイプして開始（IME不要・Spaceで読み表示・Alt+Fでふりがな切替）',
  promptStartKana: 'JISかな入力でそのままタイプして開始（IMEはオフ）',
  promptStartIme: '日本語IMEで入力して開始（漢字変換・ひらがなどちらでも可）',
  promptStartStrictIme: '日本語IMEで漢字・カタカナに変換して入力開始',
  tapToType: 'タップしてローマ字で入力',
  tapToResume: 'タップして再開',
  tapToTypeLabel: 'ローマ字入力',
  btnRestart: 'やり直す',
  btnSkip: 'スキップ',
  btnFinishEndless: '終了',
  peekReadingLabel: '読み',
  peekInputLabel: '入力',
  peekHintForReading: 'で読み',
  peekHintForInput: 'で入力',
  sprintKanaUnit: 'かな',
  footerRestart: 'リスタート',
  footerPeek: '読み',
  footerClear: '入力クリア',
  footerRomajiSystems: 'ヘボン式・訓令式・日本式すべて対応',
  footerNoAccount: 'アカウント不要・ローカル保存',
  footerFocusOn: '集中モード: オン',
  footerFocusOff: '集中モード: オフ',
  footerFocusTitle: '入力開始時に周囲のUIをフェードアウト（マウス移動またはEscで復帰）',
  footerCorpusCount: (count) => `${count.toLocaleString()}文収録 · 墨打`,
  footerChangelog: '更新履歴',
  changelogTitle: '更新履歴',
  resultsNewBest: 'NEW BEST',
  resultsCorrectMistypes: (correct, mistypes) => `${correct} 正打 / ${mistypes} ミス`,
  resultsMaxStreakSub: '連続正打',
  resultsRevealsSub: '今回の表示回数',
  xpLevelUp: 'レベルアップ',
  resultsKpmChartTitle: 'KPM 推移',
  resultsMistypedTitle: '苦手な仮名',
  resultsMistypedSub: 'ミスタイプ内訳',
  resultsPerfect: 'ミスタイプなし',
  resultsMistypeTimes: (count) => `${count}回`,
  resultsNextSentence: '次の文へ',
  resultsNewRun: '次のラウンドへ',
  resultsRetry: 'もう一度',
  resultsShare: '共有',
  resultsCopied: 'コピーしました',
  shareTitle: '結果を共有',
  shareCopyImage: '画像をコピー',
  shareDownload: '保存',
  shareCopyText: 'テキストをコピー',
  resultsShareText: (kpm, accuracy, label, reveals) => `墨打で ${kpm} KPM（正確率 ${accuracy}%）· ${label} · 読み表示 ${reveals}回`,
  resultsSourcePrefix: '出典: ',
  resultsRecentTitle: '最近の記録',
  resultsClearHistory: '履歴をクリア',
  colDate: '日時',
  colCategory: 'カテゴリー',
  colMode: 'モード',
  colKpm: 'KPM',
  colWpm: 'WPM',
  colAccuracy: '正確率',
  colCompleted: '完了文',
  colReveals: '読み表示',
  historyTitle: 'プロフィール',
  historyBestWpmSub: '総合ベスト時',
  historyBestAccSub: '総合ベスト時',
  historyEmpty: 'まだ記録がありません。タイピングを完了すると自動でローカル保存されます。',
  historyClearAll: '記録をすべて削除',
  historyRetry: '再挑戦',
  historyRetryAll: 'すべて再挑戦',
  historyExpandHint: 'クリックして文を表示',
  historyTabReveals: '読み表示',
  historyRevealsLabel: '読み表示',
  historyRevealLevelLabel: 'レベル',
  historyRevealVocabLabel: '語句',
  historyRevealFuriganaLabel: '読み',
  historyRevealCountLabel: '回数',
  historyRevealsEmpty: 'まだ読み表示の履歴がありません。練習中に読みを表示するとここに記録されます。',
  historyExportReveals: 'TSVをコピー',
  historyExportRevealsTitle: '語句と読みをタブ区切り（TSV）でクリップボードにコピー',
  historyDownloadReveals: 'TSVを保存',
  historyDownloadRevealsTitle: '語句と読みをTSVファイルとしてダウンロード（Anki向け）',
  historyExportCopied: 'コピーしました',
  historyExportFailed: 'コピーできませんでした',
  customTitle: 'カスタムテキストで練習',
  customTipFuriganaTitle: 'ふりがな形式',
  customTipPipeTitle: 'パイプ区切り（1行1文）',
  customTipPipeCode: '漢字の文 | かんじのぶん',
  customTipKanaTitle: 'かなのみ',
  customTipKanaCode: 'ひらがな・カタカナのまま入力',
  customPlaceholder: 'ここに日本語テキストを貼り付けてください（1行ごとに1文として認識されます）',
  customParsedCount: (count) => `認識された文: ${count}文（先頭3文をプレビュー）`,
  customInsertSample: 'サンプルを挿入',
  customCancel: 'キャンセル',
  customStart: (count) => `開始（${count}文）`,
  infoTitle: '使い方',
  infoTabLevels: 'レベル・収録内容',
  infoTabControls: '操作方法',
  infoLevelHeading: '難易度レベル',
  infoLevelEquiv: {
    0: 'JLPT N5',
    1: 'JLPT N4–N3',
    2: 'JLPT N3–N2',
    3: 'JLPT N2–N1',
    4: 'JLPT N1',
    5: 'JLPT N1以上',
    6: 'JLPT N1超',
  },
  infoLevelNative: {
    0: '小学1–2年 · 漢検10–9級',
    1: '小学校中〜高学年 · 漢検8–5級',
    2: '中学生 · 漢検4–3級',
    3: '高校生 · 漢検準2–2級',
    4: '大学・一般 · 漢検2級〜準1級',
    5: '読書家・一般上級 · 漢検準1級',
    6: '漢検準1〜1級',
  },
  infoLevelSummary: {
    0: 'かなと小学1–2年の漢字だけの、短いです・ます文と基本語。',
    1: '漢字が少なく、一般的な字だけの短く平易な文。',
    2: '漢字が適度に混じる自然な日常文・一般文。難読漢字なし。',
    3: '漢字の多い文学的・硬めの文章。難読漢字はなし。',
    4: '難読漢字を1字含む、または漢字がかなり密な難しい文。',
    5: '漢字が密な文の中に難読漢字を1字含む文。',
    6: '異なる難読漢字を2字以上含む、上級者向けの文。',
  },
  infoLevelCriteria: {
    0: 'かなと小学1–2年の漢字（240字）だけを使用。です・ます中心の短い文と、頻度リスト（日本語版Wikipedia）と基本語彙1000語をもとに選んだ身近な単語。',
    1: '難読漢字（JIS第1水準外）0字・漢字率22%以下・漢字6字以下・32文字以下・カタカナ8字未満・ルビなしの平易な文。嘘・噂のように常用外でも一般的な漢字（JIS第1水準）は含まれることがあります。',
    2: '難読漢字0字・漢字率30%以下・漢字10字以下・44文字以下・ルビなしの自然な日常文・一般文。',
    3: '難読漢字0字で、漢字率30%超またはルビを含む豊かな文学・一般文（長さは不問）。',
    4: '難読漢字（JIS第1水準外・固有名詞を除く）1字（漢字率38%未満）、または難読漢字0字で漢字率45%以上・漢字12字以上の高密度な硬派文。',
    5: '難読漢字（固有名詞を除く）1字＋漢字率38%以上の高密度な専門・難読文。',
    6: '異なる難読漢字（JIS第1水準外・固有名詞を除く、漢検準1〜1級レベル）を2字以上含む極難文（長さは不問）。',
  },
  infoLevelCaveat:
    '※ レベルは使われている漢字の種類と量から決めた目安です。「綺麗」「完璧」のように日常でよく使う語は、難読として数えていません。',
  infoCategoryHeading: 'カテゴリ',
  infoCategoryCriteria: {
    everyday: '会話文や日常の情景など、肩の力を抜いて打てる自然な文（Lv.1–2）',
    popular: '歴史・哲学・科学・カルチャーなどの一般書・Wikipediaや、カタカナ語の多い現代文（Lv.2–3）',
    literature: '近代〜現代の小説や随筆から選んだ文学的な散文（Lv.3）',
    advanced: '短めで漢字が詰まった硬派な文や、難読漢字を含む歯ごたえのある文（Lv.4–5）',
    long: '140〜240文字のまとまった段落を一気に打つ長文モード（本来の Lv.1–5 を表示）',
    esoteric: '漢検準1〜1級クラスの難読語や古風な表現が並ぶ極難文学（Lv.6）',
  },
  infoCorpusHeading: '収録文と読みの付け方',
  infoCorpusBody:
    '収録文は、日本語の小説・随筆と、歴史や哲学から医学・ITまで幅広い分野のWikipedia記事から集めたもので、手作りの入門文も少し加えています。分野によって使われる言葉が違うので、いろいろな日本語に慣れることができます。読みは原著のルビがあればそれを使い、ない部分はSudachiPyで付けています。旧仮名遣いや当て字を含む文は外し、すべての文がローマ字で最後まで打てることを確認しています。',
  infoFuriganaNote:
    'ふりがなは「設定」メニューで切り替えます。初期設定の「固有名詞」は人名や地名に読みを付けます（日本・東京のように見慣れたものは除く）。「難読」は常用漢字以外の漢字と、原著でルビが付いていた語に付きます。この2つは同時にも使え、ほかに「すべて」と「オフ」があります。',
  infoFocusLabel: '集中モード',
  infoFocusDesc: '打ち始めるとヘッダーやボタンが消えます。マウスを動かすか Esc で元に戻ります。',
  infoInputLabel: '入力方式（ローマ字 / かな入力 / 日本語IME）',
  infoInputDesc:
    '「ローマ字」や「かな入力（JISかな）」ではOSのIMEをオフのまま直接打てます。普段使っているIMEや親指シフト等で漢字変換しながら打ちたい場合は「日本語IME」に切り替えてください。標準では漢字変換・ひらがな確定のどちらも正解になり、「漢字変換」をオンにすると漢字やカタカナへの正確な変換が必須になります（読みの表示は Alt+Space）。',
  infoShortcutsHeading: 'ショートカット',
  infoShortcutRestart: 'やり直し',
  infoShortcutPeek: '読み・ローマ字を表示（ローマ字モード）',
  infoShortcutPeekIme: '読みを表示（日本語IMEモード）',
  infoShortcutFurigana: 'すべての漢字のふりがなをオン・オフ',
  infoShortcutClose: 'ダイアログを閉じる',
  infoShortcutClear: '入力途中のローマ字を消す（ミスにならない）',
  infoShortcutEnter: '次の文へ（リザルト画面）',
};

const EN_COPY: UiCopy = {
  brandTitle: '墨打',
  brandTitleHint: 'Click to reset session',
  btnDisplay: 'Settings',
  btnDisplayTitle: 'Display, input, and audio settings',
  displayFurigana: 'Furigana',
  displayFont: 'Font',
  displayInput: 'Input',
  inputModeLabels: {
    romaji: 'Romaji',
    kana: 'JIS Kana',
    ime: 'JP IME',
  },
  toggleStrictIme: 'Strict kanji',
  toggleStrictImeTitle: 'Require exact kanji and katakana conversion (reject unconverted hiragana)',
  fontSerif: 'Mincho',
  fontSans: 'Gothic',
  stateOn: 'On',
  stateOff: 'Off',
  soundNormal: 'Normal',
  soundLoud: 'Loud',
  toggleFuriganaLabels: {
    off: 'Off',
    names: 'Names',
    rare: 'Rare',
    all: 'All',
  },
  toggleFuriganaHints: {
    off: 'No furigana',
    names: 'Names of people and places, plus words the book gives an unusual reading (very common names skipped). Combines with Rare',
    rare: 'Non-Jōyō kanji and words the original book printed furigana for. Combines with Names',
    all: 'Furigana over every kanji word',
  },
  toggleFuriganaTitle: 'Kanji furigana (Names and Rare can be combined)',
  toggleKana: 'Kana',
  toggleKanaTitle: 'Show or hide the hiragana reading line',
  toggleRomaji: 'Romaji',
  toggleRomajiTitle: 'Show or hide the adaptive romaji guide',
  togglePunct: 'Punctuation',
  togglePunctTitle: 'Include Japanese punctuation (、。！？「」・)',
  toggleEnglish: 'Translation',
  toggleEnglishTitle: 'Show English translation when available',
  toggleSound: 'Sound',
  toggleSoundTitle: 'Toggle keystroke sounds',
  btnHistory: 'Profile',
  btnHistoryTitle: 'Level, stats, and recent runs',
  btnInfo: 'Guide',
  btnInfoTitle: 'Difficulty levels and category guide',
  btnThemeToLight: 'Light mode',
  btnThemeToDark: 'Dark mode',
  btnThemeTitle: 'Toggle light and dark theme',
  btnLangToggle: '日本語',
  btnLangTitle: 'UIを日本語に切替',
  btnCustomEdit: 'Edit',
  btnCustomEditTitle: 'Edit custom text',
  contentTypeLabels: { sentences: 'Sentences', words: 'Words', long: 'Passages', custom: 'Custom' },
  navContentTypeAria: 'Content type',
  navCategoryAria: 'Sentence category',
  navWordLevelAria: 'Word difficulty',
  categoryLabels: {
    all: 'Mixed',
    beginner: 'Beginner',
    everyday: 'Everyday',
    popular: 'Popular Reads',
    literature: 'Literature',
    advanced: 'Advanced',
    long: 'Passages',
    esoteric: 'Esoteric',
    words: 'Words',
    custom: 'Custom',
  },
  categoryDescriptions: {
    all: 'Random mix across all sentence categories and difficulty levels (excluding Passages)',
    beginner: 'Short, simple sentences using only kana and grade 1–2 kanji (Lv.0)',
    everyday: 'Natural everyday and conversational sentences (Lv.1–2)',
    popular: 'General-audience prose from history, business and how-to books to genre fiction (Lv.2–3)',
    literature: 'Modern and classic Japanese literary prose (Lv.3)',
    advanced: 'Dense kanji, academic, and formal sentences (Lv.4–5)',
    long: 'Coherent 140–220 char multi-sentence passages for TypeRacer-style runs (Lv.1–5)',
    esoteric: 'Rare Kanken Pre-1/Level-1 literary vocabulary and non-Jōyō kanji (Lv.6)',
    words: 'Continuous stream of Japanese words, no Spacebar needed between words',
    custom: 'Practice with your own pasted Japanese text or imported EPUB',
  },
  sentenceUnit: (count) => (count === 1 ? '1 line' : `${count} lines`),
  wordUnit: (count) => `${count} words`,
  hudWordsUnit: 'words',
  modeEndless: 'Endless',
  modeAll: (count) => (count > 0 ? `All (${count} ${count === 1 ? 'line' : 'lines'})` : 'All'),
  customOrderSequential: 'Sequential',
  customOrderShuffled: 'Shuffled',
  customEditSource: 'Edit / Import',
  customEditBook: 'edit',
  navCustomAria: 'Custom options',
  wordLevelLabels: {
    all: 'All levels',
    beginner: 'Beginner',
    easy: 'Easy',
    normal: 'Normal',
    hard: 'Hard',
  },
  difficultyLabels: {
    0: 'Lv.0 Beginner',
    1: 'Lv.1 Basic',
    2: 'Lv.2 Standard',
    3: 'Lv.3 Literary',
    4: 'Lv.4 Hard',
    5: 'Lv.5 Master',
    6: 'Lv.6 Esoteric',
  },
  imeWarningLead: 'OS Japanese IME is active. Switch to ',
  imeWarningStrong: 'Direct / Alphanumeric (英数)',
  imeWarningTail: ' input to type romaji directly.',
  btnSwitchToIme: 'Switch to JP IME',
  btnClose: 'Close',
  hudSentencesUnit: 'lines',
  promptStart: 'Start typing in romaji, no IME needed. Space peeks readings, Alt+F toggles all furigana.',
  promptStartKana: 'Start typing with JIS Kana layout, no OS IME needed.',
  promptStartIme: 'Start typing with your Japanese IME (kanji and hiragana both work).',
  promptStartStrictIme: 'Start typing with your Japanese IME (exact kanji & katakana required).',
  tapToType: 'Tap to type in romaji',
  tapToResume: 'Tap to keep typing',
  tapToTypeLabel: 'Romaji input',
  btnRestart: 'Restart',
  btnSkip: 'Skip',
  btnFinishEndless: 'Finish',
  peekReadingLabel: 'Reading',
  peekInputLabel: 'Input',
  peekHintForReading: 'Peek reading',
  peekHintForInput: 'Peek input',
  sprintKanaUnit: 'kana',
  footerRestart: 'Restart',
  footerPeek: 'Peek',
  footerClear: 'Clear pending',
  footerRomajiSystems: 'Hepburn · Kunrei · Nihon-shiki',
  footerNoAccount: 'No account · Local storage',
  footerFocusOn: 'Focus: On',
  footerFocusOff: 'Focus: Off',
  footerFocusTitle: 'Fade out surrounding UI while typing (move mouse or press Esc to restore)',
  footerCorpusCount: (count) => `${count.toLocaleString()} sentences · Sumiuchi`,
  footerChangelog: 'Changelog',
  changelogTitle: 'Changelog',
  resultsNewBest: 'NEW BEST',
  resultsCorrectMistypes: (correct, mistypes) => `${correct} correct / ${mistypes} missed`,
  resultsMaxStreakSub: 'best streak',
  resultsRevealsSub: 'shown in run',
  xpLevelUp: 'Level up',
  resultsKpmChartTitle: 'KPM over time',
  resultsMistypedTitle: 'Most mistyped kana',
  resultsMistypedSub: 'error breakdown',
  resultsPerfect: 'Zero mistypes',
  resultsMistypeTimes: (count) => `${count}×`,
  resultsNextSentence: 'Next line',
  resultsNewRun: 'New run',
  resultsRetry: 'Retry',
  resultsShare: 'Share',
  resultsCopied: 'Copied',
  shareTitle: 'Share result',
  shareCopyImage: 'Copy image',
  shareDownload: 'Download',
  shareCopyText: 'Copy text',
  resultsShareText: (kpm, accuracy, label, reveals) => `${kpm} KPM at ${accuracy}% accuracy on 墨打 Sumiuchi · ${label} · Reveals: ${reveals}`,
  resultsSourcePrefix: 'Source: ',
  resultsRecentTitle: 'Recent runs',
  resultsClearHistory: 'Clear history',
  colDate: 'Date',
  colCategory: 'Category',
  colMode: 'Mode',
  colKpm: 'KPM',
  colWpm: 'WPM',
  colAccuracy: 'Acc',
  colCompleted: 'Lines',
  colReveals: 'Reveals',
  historyTitle: 'Profile',
  historyBestWpmSub: 'on best KPM run',
  historyBestAccSub: 'on best KPM run',
  historyEmpty: 'No runs yet. Finish one and your results will show up here.',
  historyClearAll: 'Clear history',
  historyRetry: 'Retry',
  historyRetryAll: 'Retry all',
  historyExpandHint: 'Click to view lines',
  historyTabReveals: 'Reveals',
  historyRevealsLabel: 'Reveals',
  historyRevealLevelLabel: 'Level',
  historyRevealVocabLabel: 'Vocabulary',
  historyRevealFuriganaLabel: 'Furigana',
  historyRevealCountLabel: 'Count',
  historyRevealsEmpty: 'No revealed words yet. Reveal a reading during a run to see it here.',
  historyExportReveals: 'Copy TSV',
  historyExportRevealsTitle: 'Copy vocabulary and furigana as tab-separated text',
  historyDownloadReveals: 'Download TSV',
  historyDownloadRevealsTitle: 'Download vocabulary and furigana as a .tsv file (for Anki)',
  historyExportCopied: 'Copied to clipboard',
  historyExportFailed: 'Could not copy to clipboard',
  customTitle: 'Custom text',
  customTipFuriganaTitle: 'Inline furigana',
  customTipPipeTitle: 'Pipe-separated (1 per line)',
  customTipPipeCode: '漢字の文 | かんじのぶん',
  customTipKanaTitle: 'Plain kana',
  customTipKanaCode: 'Hiragana or katakana directly',
  customPlaceholder: 'Paste Japanese text here (one sentence per line)',
  customParsedCount: (count) => `Parsed: ${count} lines (showing first 3)`,
  customInsertSample: 'Insert sample',
  customCancel: 'Cancel',
  customStart: (count) => `Start (${count})`,
  infoTitle: 'Guide',
  infoTabLevels: 'Levels & content',
  infoTabControls: 'Controls',
  infoLevelHeading: 'Difficulty levels',
  infoLevelEquiv: {
    0: '~JLPT N5',
    1: '~JLPT N4–N3',
    2: '~JLPT N3–N2',
    3: '~JLPT N2–N1',
    4: '~JLPT N1',
    5: '~JLPT N1+',
    6: 'Beyond N1',
  },
  infoLevelNative: {
    0: 'Grades 1–2 · Kanken 10–9',
    1: 'Grades 3–6 · Kanken 8–5',
    2: 'Junior high · Kanken 4–3',
    3: 'High school · Kanken Pre-2–2',
    4: 'University / adult · Kanken 2–Pre-1',
    5: 'Avid adult reader · Kanken Pre-1',
    6: 'Kanken Pre-1–1',
  },
  infoLevelSummary: {
    0: 'Kana and grade 1–2 kanji only. Short, polite sentences and basic words.',
    1: 'Short, simple sentences with light kanji and only common characters.',
    2: 'Natural everyday prose with moderate kanji. No rare characters.',
    3: 'Richer literary and formal prose with dense kanji. Still no rare characters.',
    4: 'Hard prose: one rare kanji, or very kanji-dense text.',
    5: 'One rare kanji inside dense, kanji-heavy text.',
    6: 'Two or more different rare kanji. Expert-level reading.',
  },
  infoLevelCriteria: {
    0: 'Only kana and the 240 kanji taught in grades 1–2. Short です/ます sentences, plus everyday words chosen with the Japanese Wikipedia frequency list and a 1,000 basic-word list.',
    1: '0 rare kanji (outside JIS Level 1), ≤22% kanji density, ≤6 kanji, ≤32 chars, <8 katakana, no furigana. Common JIS Level-1 non-Jōyō kanji like 嘘 or 噂 may appear.',
    2: '0 rare kanji, ≤30% kanji density, ≤10 kanji, ≤44 chars, no furigana. Natural everyday writing.',
    3: '0 rare kanji, >30% kanji density or with book furigana. Richer literary and formal writing at any length.',
    4: '1 rare non-name kanji (outside JIS Level 1, e.g. 饒 in 饒舌) with <38% kanji density, or 0 rare kanji with ≥45% density and ≥12 kanji.',
    5: '1 rare non-name kanji in dense, kanji-heavy text (≥38% kanji density).',
    6: '≥2 different rare non-name kanji (outside JIS Level 1, Kanken Pre-1/1 level), regardless of length.',
  },
  infoLevelCaveat:
    'Levels are a rough guide based on which kanji a line uses and how many. A few everyday words like 綺麗 and 完璧 are not counted as rare.',
  infoCategoryHeading: 'Categories',
  infoCategoryCriteria: {
    everyday: 'Natural dialogue and everyday slice-of-life lines (Lv.1–2)',
    popular: 'Nonfiction (philosophy, history, science, tech, culture) and katakana-heavy modern writing (Lv.2–3)',
    literature: 'Classic and modern Japanese novels and essays (Lv.3)',
    advanced: 'Compact, kanji-dense lines and sentences with a rare kanji (Lv.4–5)',
    long: 'Coherent multi-sentence passages (140–240 chars) for TypeRacer-style runs, keeping their real Lv.1–5 badge',
    esoteric: 'Literary deep cuts and Kanken Pre-1/1 vocabulary with multiple rare kanji (Lv.6)',
  },
  infoCorpusHeading: 'Where the sentences come from',
  infoCorpusBody:
    'Sentences come from Japanese novels, essays and Wikipedia articles on everything from history and philosophy to medicine and tech, plus a small hand-written starter set. Each field has its own vocabulary, so the mix gets you used to more than one kind of Japanese. Book furigana is kept where it exists and SudachiPy fills in the rest. Lines with old-style kana or ateji are left out, and every line is checked against the romaji engine.',
  infoFuriganaNote:
    "Furigana is set in Settings. Names, the default, puts readings over people and places, but not familiar ones like 日本 or 東京. Rare covers kanji outside the Jōyō list and any word the original book gave furigana. You can have both on at once, or choose All or Off.",
  infoFocusLabel: 'Focus mode',
  infoFocusDesc: 'Fades out the header, footer, and buttons once you start typing. Move the mouse or hit Esc to bring them back.',
  infoInputLabel: 'Input mode (Romaji / JIS Kana / Japanese IME)',
  infoInputDesc:
    'Romaji and JIS Kana modes let you type straight away without turning on your OS IME. Switch to Japanese IME if you want to use your own IME (by default both kanji and hiragana work; turn on Strict kanji to require exact kanji and katakana conversion, and Alt+Space peeks the reading).',
  infoShortcutsHeading: 'Shortcuts',
  infoShortcutRestart: 'Restart run',
  infoShortcutPeek: 'Peek reading or romaji (Romaji mode)',
  infoShortcutPeekIme: 'Peek reading (Japanese IME mode)',
  infoShortcutFurigana: 'Toggle furigana on all kanji',
  infoShortcutClose: 'Close dialog',
  infoShortcutClear: 'Clear partial romaji, no mistype counted',
  infoShortcutEnter: 'Next line (Results screen)',
};

export function getUiCopy(lang: UiLanguage): UiCopy {
  return lang === 'en' ? EN_COPY : JA_COPY;
}

export function formatModeLabel(modeLabel: string, lang: UiLanguage): string {
  if (lang === 'ja') return modeLabel;
  if (modeLabel === 'エンドレス') return 'Endless';
  if (modeLabel === 'すべて') return 'All';
  const match = /^(\d+)文$/.exec(modeLabel);
  if (match) {
    const n = Number(match[1]);
    return n === 1 ? '1 line' : `${n} lines`;
  }
  const wordMatch = /^(\d+)語$/.exec(modeLabel);
  if (wordMatch) return `${wordMatch[1]} words`;
  return modeLabel;
}
