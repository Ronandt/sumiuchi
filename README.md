<div align="center">

# 墨打 (Sumiuchi)

**A client-side Japanese typing site for practicing real sentences, from beginner kana up to literary and rare kanji.**

No accounts · No backend · Works offline

**[sumiuchi.com](https://sumiuchi.com)**

<br />

<img src="public/og-image.png" alt="墨打 Sumiuchi typing screen" width="760" />

</div>

---

## Features
- **Local EPUB & custom text**: Drag and drop local Japanese `.epub` files (parsed 100% in the browser via `fflate` + `kuromoji.js`, with saved reading position) or paste `漢字[かんじ]` / `text | kana` lines. Optionally blend your custom/book lines into normal practice.
- **Direct romaji input (default)**: Type Japanese straight in romaji with no OS IME or Space/Shift kanji conversion. Supports Hepburn, Kunrei-shiki, Nihon-shiki, extended loanwords, and split small-kana (`teli`/`texi`, `kixyo`, etc.).
- **Japanese IME & mobile input (optional)**: Switch to your OS Japanese IME, JIS Kana, or mobile touch/flick keyboard anytime. Accepts both converted kanji and kana commits.
- **Native Japanese corpus (`Lv.0`–`Lv.6`)**: Strictly native Japanese sentences spanning `Beginner`, `Everyday`, `Popular Reads`, `Literature`, `Advanced`, `Esoteric`, `Long` passages, and a 3-line scrolling `Words` mode (1,100+ words). Practice in `15s` / `30s` / `60s` / `120s`, `1` / `5` / `10` / `20` lines, `10` / `25` / `50` / `100` words, or `Endless` (`Ctrl+Enter` / `Cmd+Enter` to finish).
-**SRS Export**: Track kanji readings you peeked during runs and copy or download them as TSV for Anki or jpdb.io or any other SRS tools.
- **Furigana & reading peek**: Toggle furigana (`Off`, `Names`, `Rare` non-Jōyō kanji, `All`) with zero layout shift, per-kanji progress fill, optional kana/romaji/English hints, and `Space` mid-line peek.
- **Profile stats, history & optional Google Drive sync**: Local run history, personal bests, WPM/KPM pace chart, mistyped-kana breakdown, sentence review, exact-queue retry (`R`), cumulative `Lv.N` progression, and optional client-side Google Drive (`appDataFolder`) profile sync.
- **Calm ink-and-paper UI & offline PWA**: Ink Dark & Washi Light themes, `Noto Sans JP` / `Noto Serif JP` font toggle, Focus Mode, subtle keystroke audio, auto-detected `EN / 日本語` UI, and installable offline PWA support.

## Development Setup

```bash
npm install
npm run dev       # Start local dev server at http://localhost:5173/
npm test          # Run Vitest unit & alignment test suite
npm run build     # Type-check (tsc) and build production bundle to dist/
npm run preview   # Preview production build locally
```

### Corpus Validation And Generation

```bash
node scripts/validate-packs.mjs
```

Simulates every sentence in `public/packs/*.json` through `normalizeKana`, `alignTextToKana`, and `processKeystroke` with punctuation both ON and OFF.

## Optional Features
`VITE_GOOGLE_CLIENT_ID` vars are documented in `.env.example`

## Credits
- Imported-text readings use [kuromoji.js](https://github.com/takuyaa/kuromoji.js) (IPADIC), corrected by `src/data/readingOverrides.json`.
- `readingOverrides.json` is derived from [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html) by the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), used under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Rebuild it with `npx vite-node scripts/build-reading-overrides.ts -- path/to/JMdict_e.gz`. Hand-curated readings shared with the corpus extractor live in `scripts/word-readings.json`.
