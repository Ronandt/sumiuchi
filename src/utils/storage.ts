import type { CategoryId, RunResult, SentenceItem, SessionMode, UserSettings } from '../types';
import { DEFAULT_FURIGANA, normalizeFurigana } from '../engine/furigana';

const SETTINGS_KEY = 'sumiuchi_settings_v1';
const HISTORY_KEY = 'sumiuchi_history_v1';
const BESTS_KEY = 'sumiuchi_bests_v1';
const CUSTOM_TEXT_KEY = 'sumiuchi_custom_text_v1';
const CUSTOM_PARSED_KEY = 'sumiuchi_custom_parsed_v1';
const ONBOARDED_KEY = 'sumiuchi_onboarded_v1';
const SESSION_KEY = 'sumiuchi_session_v1';

const MAX_HISTORY = 500;
const KEEP_SENTENCES_RUNS = 250;

export interface PersonalBest {
  kpm: number;
  wpm: number;
  accuracy: number;
  timestamp: number;
}

export type PersonalBestsMap = Record<string, PersonalBest>;

export function detectDefaultLanguage(): 'ja' | 'en' {
  if (typeof navigator === 'undefined') return 'ja';
  const lang = (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase();
  return lang.startsWith('ja') ? 'ja' : 'en';
}

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'dark',
  language: 'ja',
  fontFamily: 'sans',
  furigana: { ...DEFAULT_FURIGANA },
  showKana: false,
  showRomaji: false,
  showEnglishHint: false,
  includePunctuation: true,
  soundVolume: 'normal',
  focusMode: true,
  wordLevel: 'all',
  inputMode: 'romaji',
  strictIme: false,
  mixCustomIntoAll: false,
  customOrder: 'sequential',
};

export function loadSettings(): UserSettings {
  const defaultLang = detectDefaultLanguage();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, language: defaultLang };
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    return {
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      language: parsed.language === 'en' || parsed.language === 'ja' ? parsed.language : defaultLang,
      fontFamily: parsed.fontFamily === 'serif' ? 'serif' : 'sans',
      furigana: normalizeFurigana(parsed.furigana),
      showKana: typeof parsed.showKana === 'boolean' ? parsed.showKana : DEFAULT_SETTINGS.showKana,
      showRomaji: typeof parsed.showRomaji === 'boolean' ? parsed.showRomaji : DEFAULT_SETTINGS.showRomaji,
      showEnglishHint:
        typeof parsed.showEnglishHint === 'boolean' ? parsed.showEnglishHint : DEFAULT_SETTINGS.showEnglishHint,
      includePunctuation:
        typeof parsed.includePunctuation === 'boolean'
          ? parsed.includePunctuation
          : DEFAULT_SETTINGS.includePunctuation,
      //older saves stored a soundEnabled boolean
      soundVolume:
        parsed.soundVolume === 'off' || parsed.soundVolume === 'normal' || parsed.soundVolume === 'loud'
          ? parsed.soundVolume
          : typeof (parsed as { soundEnabled?: unknown }).soundEnabled === 'boolean'
            ? (parsed as { soundEnabled?: boolean }).soundEnabled
              ? 'normal'
              : 'off'
            : DEFAULT_SETTINGS.soundVolume,
      focusMode:
        typeof parsed.focusMode === 'boolean' ? parsed.focusMode : DEFAULT_SETTINGS.focusMode,
      wordLevel:
        parsed.wordLevel === 'beginner' ||
        parsed.wordLevel === 'easy' ||
        parsed.wordLevel === 'normal' ||
        parsed.wordLevel === 'hard'
          ? parsed.wordLevel
          : 'all',
      inputMode:
        parsed.inputMode === 'ime' || parsed.inputMode === 'kana' ? parsed.inputMode : 'romaji',
      strictIme:
        typeof parsed.strictIme === 'boolean' ? parsed.strictIme : DEFAULT_SETTINGS.strictIme,
      mixCustomIntoAll:
        typeof parsed.mixCustomIntoAll === 'boolean'
          ? parsed.mixCustomIntoAll
          : DEFAULT_SETTINGS.mixCustomIntoAll,
      customOrder: parsed.customOrder === 'shuffled' ? 'shuffled' : 'sequential',
    };
  } catch {
    return { ...DEFAULT_SETTINGS, language: defaultLang };
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    //ignore quota or storage unavailability errors
  }
}

//category ids renamed to match the site's names (Popular Reads, Advanced, Esoteric)
const LEGACY_CATEGORY_IDS: Record<string, string> = {
  news: 'popular',
  hard: 'advanced',
  abyss: 'esoteric',
};

export function migrateCategoryId(category: string): string {
  return Object.hasOwn(LEGACY_CATEGORY_IDS, category) ? LEGACY_CATEGORY_IDS[category] : category;
}

function isValidRunResult(raw: unknown): raw is RunResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Partial<RunResult>;
  return typeof r.id === 'string' && typeof r.category === 'string';
}

function isValidPersonalBest(raw: unknown): raw is PersonalBest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const b = raw as Partial<PersonalBest>;
  return (
    typeof b.kpm === 'number' &&
    Number.isFinite(b.kpm) &&
    typeof b.wpm === 'number' &&
    Number.isFinite(b.wpm) &&
    typeof b.accuracy === 'number' &&
    Number.isFinite(b.accuracy) &&
    typeof b.timestamp === 'number' &&
    Number.isFinite(b.timestamp)
  );
}

//newest history not yet written; saving a run defers the big stringify + setItem past the results screen
let pendingHistory: RunResult[] | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

export function loadHistory(): RunResult[] {
  if (pendingHistory) return pendingHistory;
  return readStoredHistory();
}

function readStoredHistory(): RunResult[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RunResult[] = [];
    for (const item of parsed) {
      if (!isValidRunResult(item)) continue;
      valid.push({
        ...item,
        category: migrateCategoryId(item.category) as RunResult['category'],
        kpmHistory: Array.isArray(item.kpmHistory) ? item.kpmHistory : [],
        mistypedKana:
          item.mistypedKana && typeof item.mistypedKana === 'object' && !Array.isArray(item.mistypedKana)
            ? item.mistypedKana
            : {},
      });
    }
    return valid;
  } catch {
    return [];
  }
}

export function loadPersonalBests(): PersonalBestsMap {
  try {
    const raw = localStorage.getItem(BESTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    //re-key bests saved under old category ids, keeping the better score on collision
    const bests: PersonalBestsMap = {};
    for (const [key, best] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isValidPersonalBest(best)) continue;
      const sep = key.indexOf(':');
      const newKey = sep === -1 ? key : `${migrateCategoryId(key.slice(0, sep))}${key.slice(sep)}`;
      if (!Object.hasOwn(bests, newKey) || best.kpm > bests[newKey].kpm) {
        bests[newKey] = best;
      }
    }
    return bests;
  } catch {
    return {};
  }
}

export function savePersonalBests(bests: PersonalBestsMap): void {
  try {
    localStorage.setItem(BESTS_KEY, JSON.stringify(bests));
  } catch {
    // ignore storage errors
  }
}

export function mergePersonalBests(
  local: PersonalBestsMap,
  remote: PersonalBestsMap
): PersonalBestsMap {
  const merged: PersonalBestsMap = { ...local };
  for (const [rawKey, best] of Object.entries(remote)) {
    if (!isValidPersonalBest(best)) continue;
    const sep = rawKey.indexOf(':');
    const key = sep === -1 ? rawKey : `${migrateCategoryId(rawKey.slice(0, sep))}${rawKey.slice(sep)}`;
    if (!Object.hasOwn(merged, key) || best.kpm > merged[key].kpm) {
      merged[key] = best;
    }
  }
  return merged;
}

export function getBestKey(category: string, modeLabel: string): string {
  return `${category}:${modeLabel}`;
}

//strip bulky sentence lists from older runs or trim tail if localStorage is near quota
function persistHistory(history: RunResult[]): RunResult[] {
  const trySave = (list: RunResult[]): boolean => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  };

  if (trySave(history)) return history;

  //first drop sentence lists from older runs (reveals keep their own difficulty)
  const slimOld = history.map((run, i) => (i < 10 ? run : { ...run, sentences: undefined }));
  if (trySave(slimOld)) return slimOld;

  //next drop all sentence lists, then halve from the oldest end until it fits
  let trimmed = history.map((run) => ({ ...run, sentences: undefined }));
  while (trimmed.length > 0) {
    if (trySave(trimmed)) return trimmed;
    trimmed = trimmed.slice(0, Math.floor(trimmed.length / 2));
  }
  return history;
}

function capHistory(runs: RunResult[]): RunResult[] {
  return runs
    .slice(0, MAX_HISTORY)
    .map((run, i) => (i < KEEP_SENTENCES_RUNS || !run.sentences ? run : { ...run, sentences: undefined }));
}

//writes the pending history, keeping runs another tab saved since this one loaded
export function flushHistory(): void {
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  const list = pendingHistory;
  if (!list) return;
  pendingHistory = null;
  const ids = new Set(list.map((run) => run.id));
  const otherTabs = readStoredHistory().filter((run) => !ids.has(run.id));
  persistHistory(
    otherTabs.length > 0 ? capHistory([...list, ...otherTabs].sort((a, b) => b.timestamp - a.timestamp)) : list
  );
}

function scheduleHistoryWrite(history: RunResult[]): void {
  pendingHistory = history;
  if (pendingTimer === null) pendingTimer = setTimeout(flushHistory, 400);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushHistory);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushHistory();
  });
}

//current: the history the caller already holds, so finishing a run doesn't re-parse localStorage
export function saveRunResult(
  result: RunResult,
  current: readonly RunResult[] = loadHistory()
): {
  history: RunResult[];
  bests: PersonalBestsMap;
  isNewBest: boolean;
} {
  const history = capHistory([result, ...current]);

  const bests = loadPersonalBests();
  const key = getBestKey(result.category, result.modeLabel);
  const prevBest = bests[key];
  let isNewBest = false;

  if (!prevBest || result.kpm > prevBest.kpm) {
    //first run in a category+mode sets the bar but beats nothing, so no stamp
    isNewBest = Boolean(prevBest);
    bests[key] = {
      kpm: result.kpm,
      wpm: result.wpm,
      accuracy: result.accuracy,
      timestamp: result.timestamp,
    };
  }

  const prevOverall = bests['overall'];
  if (!prevOverall || result.kpm > prevOverall.kpm) {
    bests['overall'] = {
      kpm: result.kpm,
      wpm: result.wpm,
      accuracy: result.accuracy,
      timestamp: result.timestamp,
    };
  }

  try {
    localStorage.setItem(BESTS_KEY, JSON.stringify(bests));
  } catch {
    //ignore
  }

  scheduleHistoryWrite(history);

  return { history, bests, isNewBest };
}

export function clearHistory(): void {
  pendingHistory = null;
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  try {
    localStorage.removeItem(HISTORY_KEY);
    localStorage.removeItem(BESTS_KEY);
  } catch {
    //ignore
  }
}

export function loadCustomText(): string {
  try {
    return localStorage.getItem(CUSTOM_TEXT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveCustomText(raw: string): void {
  try {
    localStorage.setItem(CUSTOM_TEXT_KEY, raw);
  } catch {
    //ignore
  }
}

export function loadCustomSentences(): SentenceItem[] | null {
  try {
    const raw = localStorage.getItem(CUSTOM_PARSED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as SentenceItem[];
  } catch {
    return null;
  }
}

export function saveCustomSentences(sentences: SentenceItem[]): void {
  try {
    if (sentences.length === 0) localStorage.removeItem(CUSTOM_PARSED_KEY);
    else localStorage.setItem(CUSTOM_PARSED_KEY, JSON.stringify(sentences));
  } catch {
    //ignore
  }
}

//last picked category + mode, so returning users land where they left off
export interface SessionPrefs {
  category: CategoryId;
  lastSentenceCategory: CategoryId;
  mode: SessionMode;
}

//find a decent lvl for common users to start
export const DEFAULT_SESSION: SessionPrefs = {
  category: 'everyday',
  lastSentenceCategory: 'everyday',
  mode: { type: 'sentences', count: 1 },
};

const CATEGORY_IDS: CategoryId[] = [
  'all',
  'beginner',
  'everyday',
  'popular',
  'literature',
  'advanced',
  'long',
  'esoteric',
  'words',
  'custom',
];

function parseMode(raw: unknown): SessionMode | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as { type?: unknown; seconds?: unknown; count?: unknown };
  if (m.type === 'endless') return { type: 'endless' };
  if (m.type === 'all') return { type: 'all' };
  if (m.type === 'time' && (m.seconds === 15 || m.seconds === 30 || m.seconds === 60 || m.seconds === 120)) {
    return { type: 'time', seconds: m.seconds };
  }
  if (m.type === 'sentences' && (m.count === 1 || m.count === 5 || m.count === 10 || m.count === 20)) {
    return { type: 'sentences', count: m.count };
  }
  if (m.type === 'words' && (m.count === 10 || m.count === 25 || m.count === 50 || m.count === 100)) {
    return { type: 'words', count: m.count };
  }
  return null;
}

export function loadSessionPrefs(): SessionPrefs {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return DEFAULT_SESSION;
    const parsed = JSON.parse(raw) as Partial<Record<keyof SessionPrefs, unknown>>;
    const category = CATEGORY_IDS.includes(parsed.category as CategoryId)
      ? (parsed.category as CategoryId)
      : DEFAULT_SESSION.category;
    const lastSentenceCategory = CATEGORY_IDS.includes(parsed.lastSentenceCategory as CategoryId)
      ? (parsed.lastSentenceCategory as CategoryId)
      : DEFAULT_SESSION.lastSentenceCategory;
    return { category, lastSentenceCategory, mode: parseMode(parsed.mode) ?? DEFAULT_SESSION.mode };
  } catch {
    return DEFAULT_SESSION;
  }
}

export function saveSessionPrefs(prefs: SessionPrefs): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(prefs));
  } catch {
    //ignore
  }
}

export function loadOnboarded(): boolean {
  try {
    if (localStorage.getItem(ONBOARDED_KEY) === '1') return true;
    return loadHistory().length > 0;
  } catch {
    return false;
  }
}

export function saveOnboarded(): void {
  try {
    localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    //ignore
  }
}
