//jmdict-derived fixes for ipadic readings, built by scripts/build-reading-overrides.ts
let table = new Map<string, string>();
//every prefix of every key, so lookups can stop as soon as nothing can match
let prefixes = new Set<string>();
let loading: Promise<void> | null = null;

export function setReadingOverrides(entries: Record<string, string>): void {
  table = new Map(Object.entries(entries));
  prefixes = new Set();
  for (const k of table.keys()) {
    for (let i = 1; i <= k.length; i++) prefixes.add(k.slice(0, i));
  }
}

export function getReadingOverrides(): { table: Map<string, string>; prefixes: Set<string> } {
  return { table, prefixes };
}

//lazy so the table only ships alongside the kuromoji dictionary
export function loadReadingOverrides(): Promise<void> {
  loading ??= import('../data/readingOverrides.json')
    .then((m) => setReadingOverrides(m.default as Record<string, string>))
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}
