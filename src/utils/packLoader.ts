import type { CategoryId, SentenceItem } from '../types';
import { getSentencesByCategory } from '../data/sentences';

export type PackCategory = Exclude<CategoryId, 'all' | 'custom' | 'words' | 'beginner'>;

//categories served only from built-in data (dmca reasons etc)
function isBuiltInOnly(category: CategoryId): category is 'custom' | 'words' | 'beginner' {
  return category === 'custom' || category === 'words' || category === 'beginner';
}

export interface PackManifest {
  generatedAt: string;
  total: number;
  counts: Record<PackCategory, number>;
  books: number;
}

export const PACK_CATEGORIES: PackCategory[] = [
  'everyday',
  'popular',
  'literature',
  'advanced',
  'long',
  'esoteric',
];

//mixed excludes multi-sentence passages (long)
const MIXED_PACK_CATEGORIES: PackCategory[] = PACK_CATEGORIES.filter((c) => c !== 'long');

let manifestCache: PackManifest | null = null;
let manifestPromise: Promise<PackManifest | null> | null = null;

const packCache = new Map<PackCategory, SentenceItem[]>();
const packPromises = new Map<PackCategory, Promise<SentenceItem[]>>();

function getBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

function mergeUnique(base: SentenceItem[], extra: SentenceItem[]): SentenceItem[] {
  if (extra.length === 0) return base;
  const seen = new Set<string>(base.map((s) => s.text));
  const merged = [...base];
  for (const item of extra) {
    if (item && typeof item.text === 'string' && typeof item.kana === 'string' && !seen.has(item.text)) {
      seen.add(item.text);
      merged.push(item);
    }
  }
  return merged;
}

export function loadManifest(): Promise<PackManifest | null> {
  if (manifestCache) return Promise.resolve(manifestCache);
  if (manifestPromise) return manifestPromise;

  manifestPromise = fetch(`${getBaseUrl()}packs/manifest.json`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as PackManifest;
      if (data && typeof data.total === 'number' && data.counts) {
        manifestCache = data;
        return data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      manifestPromise = null;
    });

  return manifestPromise;
}

export function loadCategoryPack(category: PackCategory): Promise<SentenceItem[]> {
  const cached = packCache.get(category);
  if (cached) return Promise.resolve(cached);

  const pending = packPromises.get(category);
  if (pending) return pending;

  const promise = fetch(`${getBaseUrl()}packs/${category}.json`)
    .then(async (res) => {
      if (!res.ok) return [];
      const data = await res.json();
      if (Array.isArray(data)) {
        const items = data as SentenceItem[];
        packCache.set(category, items);
        return items;
      }
      return [];
    })
    .catch(() => [])
    .finally(() => {
      packPromises.delete(category);
    });

  packPromises.set(category, promise);
  return promise;
}

export function getCachedSentencesForCategory(
  category: CategoryId,
  customSentences: SentenceItem[] = []
): SentenceItem[] {
  const builtIn = getSentencesByCategory(category, customSentences);
  if (isBuiltInOnly(category)) return builtIn;

  if (category === 'all') {
    const allCached: SentenceItem[] = [];
    for (const cat of MIXED_PACK_CATEGORIES) {
      const cached = packCache.get(cat);
      if (cached) allCached.push(...cached);
    }
    return mergeUnique(builtIn, allCached);
  }

  const cached = packCache.get(category);
  return cached ? mergeUnique(builtIn, cached) : builtIn;
}

export async function loadSentencesForCategory(
  category: CategoryId,
  customSentences: SentenceItem[] = []
): Promise<SentenceItem[]> {
  const builtIn = getSentencesByCategory(category, customSentences);
  if (isBuiltInOnly(category)) return builtIn;

  if (category === 'all') {
    const packs = await Promise.all(MIXED_PACK_CATEGORIES.map((cat) => loadCategoryPack(cat)));
    return mergeUnique(builtIn, packs.flat());
  }

  const pack = await loadCategoryPack(category);
  return mergeUnique(builtIn, pack);
}
