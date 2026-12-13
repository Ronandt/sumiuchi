export type CategoryId =
  | 'all'
  | 'beginner'
  | 'everyday'
  | 'popular'
  | 'literature'
  | 'advanced'
  | 'long'
  | 'esoteric'
  | 'words'
  | 'custom';

//where a chapter starts in a saved book's sentence list
export interface BookChapter {
  title: string;
  start: number;
}

export interface SentenceItem {
  id: string;
  category: Exclude<CategoryId, 'all'>;
  text: string;
  kana: string;
  difficulty: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  source?: string;
  englishHint?: string;
  rubyWords?: string[];
  nameWords?: string[];
}

export type SessionMode =
  | { type: 'time'; seconds: 15 | 30 | 60 | 120 }
  | { type: 'sentences'; count: number }
  | { type: 'words'; count: 10 | 25 | 50 | 100 }
  | { type: 'all' }
  | { type: 'endless' };


export interface FuriganaPrefs {
  names: boolean;
  rare: boolean;
  all: boolean;
}

export type SoundVolume = 'off' | 'normal' | 'loud';

export interface UserSettings {
  theme: 'dark' | 'light';
  language: 'ja' | 'en';
  fontFamily: 'serif' | 'sans';
  inputMode: 'romaji' | 'kana' | 'ime';
  strictIme: boolean;
  showKana: boolean;
  furigana: FuriganaPrefs;
  showRomaji: boolean;
  showEnglishHint: boolean;
  includePunctuation: boolean;
  soundVolume: SoundVolume;
  focusMode: boolean;
  wordLevel: 'all' | 'beginner' | 'easy' | 'normal' | 'hard';
  mixCustomIntoAll: boolean;
  customOrder: 'sequential' | 'shuffled';
}

export interface EngineState {
  sentence: SentenceItem;
  normalizedKana: string;
  kanaIndex: number;
  pendingRomaji: string;
  completedRomaji: string;
  remainingRomajiHint: string;
  correctKeystrokes: number;
  mistypes: number;
  streak: number;
  maxStreak: number;
  mistypedKana: Record<string, number>;
  lastErrorAt: number | null;
  lastMistypedKey: string | null;
  isComplete: boolean;
}

export interface TextSegment {
  text: string;
  kanaStart: number;
  kanaEnd: number;
  kind: 'kanji' | 'kana' | 'punctuation';
  reading?: string;
  isPunctuation?: boolean;
}

export interface WordReveal {
  sentenceText: string;
  vocab: string;
  furigana: string;
  difficulty?: SentenceItem['difficulty'];
}

export interface RunResult {
  id: string;
  timestamp: number;
  category: CategoryId;
  modeLabel: string;
  kpm: number;
  wpm: number;
  accuracy: number;
  correctKeystrokes: number;
  mistypes: number;
  sentencesCompleted: number;
  maxStreak: number;
  durationSeconds: number;
  kpmHistory: number[];
  mistypedKana: Record<string, number>;
  sentences?: SentenceItem[];
  reveals?: WordReveal[];
}
