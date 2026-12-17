import type { MangaEntry } from '../types/manga';

const SOURCE_PRIORITY_MAP: Array<[string, number]> = [
  ['weeb central', 100],
  ['mangafire', 90],
  ['asura scans', 80],
  ['manhua plus', 70],
  ['mangadex', 60],
  ['manga plus', 10],
];

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getSourcePriority(sourceName: string): number {
  const lower = sourceName.toLowerCase();
  for (const [needle, score] of SOURCE_PRIORITY_MAP) {
    if (lower.includes(needle)) return score;
  }
  return 40;
}

export function pickBetterMangaEntry(
  a: MangaEntry,
  b: MangaEntry
): MangaEntry {
  const aCount = a.totalChapters || a.chapters?.length || 0;
  const bCount = b.totalChapters || b.chapters?.length || 0;

  if (aCount > 0 && bCount > 0 && aCount !== bCount) {
    return aCount > bCount ? a : b;
  }
  if (aCount > 0 && bCount === 0) return a;
  if (bCount > 0 && aCount === 0) return b;

  return getSourcePriority(a.sourceName) >= getSourcePriority(b.sourceName)
    ? a
    : b;
}

export function deduplicateMangaByTitle(entries: MangaEntry[]): MangaEntry[] {
  const byKey = new Map<string, MangaEntry>();
  for (const entry of entries) {
    const key = normalizeTitle(entry.title) || entry.id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, entry);
    } else {
      byKey.set(key, pickBetterMangaEntry(existing, entry));
    }
  }
  return Array.from(byKey.values());
}
