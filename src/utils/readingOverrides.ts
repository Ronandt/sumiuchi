//jmdict-derived fixes for ipadic readings, built by scripts/build-reading-overrides.ts
let table = new Map<string, string>();
let maxKeyLength = 0;
let loading: Promise<void> | null = null;

export function setReadingOverrides(entries: Record<string, string>): void {
  table = new Map(Object.entries(entries));
  maxKeyLength = Math.max(0, ...[...table.keys()].map((k) => k.length));
}

export function getReadingOverrides(): { table: Map<string, string>; maxKeyLength: number } {
  return { table, maxKeyLength };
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
