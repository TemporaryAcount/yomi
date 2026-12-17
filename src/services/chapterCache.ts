import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

const DB_NAME = 'yomi_chapter_cache_db';
const STORE_NAME = 'chapters';
const DB_VERSION = 1;

interface CachedChapterRecord {
  chapterId: string;
  mangaId: string;
  pages: string[];
  cachedAt: number;
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'chapterId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheChapterLocally(
  chapterId: string,
  mangaId: string,
  pages: string[]
): Promise<void> {
  const record: CachedChapterRecord = {
    chapterId,
    mangaId,
    pages,
    cachedAt: Date.now(),
  };

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.writeFile({
        path: `yomi-cache/${chapterId}.json`,
        data: JSON.stringify(record),
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } catch {
      // Fall through to IndexedDB
    }
  }

  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage failures
  }
}

export async function getCachedChapterLocally(
  chapterId: string
): Promise<string[] | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const result = await Filesystem.readFile({
        path: `yomi-cache/${chapterId}.json`,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
      if (typeof result.data === 'string') {
        const parsed = JSON.parse(result.data) as CachedChapterRecord;
        if (parsed.pages?.length) return parsed.pages;
      }
    } catch {
      // Fallback to IndexedDB
    }
  }

  try {
    const db = await openCacheDb();
    const record = await new Promise<CachedChapterRecord | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(chapterId);
        req.onsuccess = () =>
          resolve(req.result as CachedChapterRecord | undefined);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    return record?.pages ?? null;
  } catch {
    return null;
  }
}

export async function listCachedChapterIds(): Promise<Set<string>> {
  try {
    const db = await openCacheDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => resolve((req.result as string[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return new Set(keys);
  } catch {
    return new Set();
  }
}

const prefetchedUrlSet = new Set<string>();

/**
 * Silent background prefetcher: buffers the next 3 pages and previous 1 page
 * in memory/browser image cache without blocking or altering UI state.
 */
export function prefetchPagesAhead(
  pages: string[],
  currentIndex: number,
  aheadCount = 3,
  behindCount = 1
): void {
  if (typeof Image === 'undefined' || pages.length === 0) return;

  const start = Math.max(0, currentIndex - behindCount);
  const end = Math.min(pages.length, currentIndex + aheadCount + 1);
  for (let i = start; i < end; i++) {
    if (i === currentIndex) continue;
    const url = pages[i];
    if (!url || prefetchedUrlSet.has(url)) continue;
    prefetchedUrlSet.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}
