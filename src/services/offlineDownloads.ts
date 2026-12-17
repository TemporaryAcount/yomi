import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { ChapterItem, MangaEntry } from '../types/manga';
import { yomiStorage } from '../utils/storage';
import { cacheChapterLocally } from './chapterCache';

const OFFLINE_META_KEY = 'yomi_offline_downloads_v1';

export interface DownloadedChapterMeta {
  mangaId: string;
  chapterId: string;
  title: string;
  chapterNumber: number;
  pageCount: number;
  sizeBytes: number;
  localPaths: string[];
  downloadedAt: number;
}

type OfflineMetaMap = Record<string, DownloadedChapterMeta>;

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function loadMetaMap(): OfflineMetaMap {
  const raw = yomiStorage.getSync(OFFLINE_META_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as OfflineMetaMap;
  } catch {
    return {};
  }
}

function saveMetaMap(map: OfflineMetaMap): void {
  void yomiStorage.set(OFFLINE_META_KEY, JSON.stringify(map));
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function isNativeOfflineDownloadsSupported(): boolean {
  return Capacitor.isNativePlatform();
}

export function formatDownloadBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`;
  }
  if (mb >= 1) {
    return `${Math.round(mb)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function getAllOfflineDownloadsMap(): OfflineMetaMap {
  return loadMetaMap();
}

export function getOfflineDownloadsForManga(
  mangaId: string
): DownloadedChapterMeta[] {
  const map = loadMetaMap();
  return Object.values(map).filter((item) => item.mangaId === mangaId);
}

export function getOfflineChapterMeta(
  chapterId: string
): DownloadedChapterMeta | undefined {
  const map = loadMetaMap();
  return map[chapterId];
}

export function getMangaDownloadSummary(mangaId: string): {
  count: number;
  totalBytes: number;
} {
  const items = getOfflineDownloadsForManga(mangaId);
  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  return { count: items.length, totalBytes };
}

export async function downloadChapterOffline(params: {
  manga: MangaEntry;
  chapter: ChapterItem;
  pageUrls: string[];
  onPageProgress?: (pageIndex: number, totalPages: number) => void;
}): Promise<DownloadedChapterMeta> {
  const { manga, chapter, pageUrls, onPageProgress } = params;
  const safeMangaId = sanitizeSegment(manga.id);
  const safeChapterId = sanitizeSegment(chapter.id);
  const baseDir = `yomi_downloads/${safeMangaId}/${safeChapterId}`;

  const localPaths: string[] = [];
  let totalSizeBytes = 0;

  if (Capacitor.isNativePlatform()) {
    for (let i = 0; i < pageUrls.length; i++) {
      const url = pageUrls[i];
      const filePath = `${baseDir}/page_${i}.jpg`;

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch page ${i + 1} (${res.status})`);
      }
      const buffer = await res.arrayBuffer();
      totalSizeBytes += buffer.byteLength;
      const base64Data = arrayBufferToBase64(buffer);

      await Filesystem.writeFile({
        path: filePath,
        data: base64Data,
        directory: Directory.Data,
        recursive: true,
      });

      localPaths.push(filePath);
      onPageProgress?.(i + 1, pageUrls.length);
    }
  } else {
    // Web browser fallback: cache page list in IndexedDB and report progress
    for (let i = 0; i < pageUrls.length; i++) {
      localPaths.push(pageUrls[i]);
      totalSizeBytes += 180 * 1024;
      onPageProgress?.(i + 1, pageUrls.length);
    }
    await cacheChapterLocally(chapter.id, manga.id, pageUrls);
  }

  const meta: DownloadedChapterMeta = {
    mangaId: manga.id,
    chapterId: chapter.id,
    title: chapter.title,
    chapterNumber: chapter.number,
    pageCount: pageUrls.length,
    sizeBytes: totalSizeBytes,
    localPaths,
    downloadedAt: Date.now(),
  };

  const map = loadMetaMap();
  map[chapter.id] = meta;
  saveMetaMap(map);

  return meta;
}

export async function getOfflineChapterPages(
  chapterId: string,
  mangaId?: string,
  chapterNumber?: number
): Promise<string[] | null> {
  const map = loadMetaMap();
  let meta: DownloadedChapterMeta | undefined = map[chapterId];

  if (!meta && mangaId && chapterNumber !== undefined) {
    meta = Object.values(map).find(
      (item) =>
        item.mangaId === mangaId && item.chapterNumber === chapterNumber
    );
  }

  if (!meta || meta.localPaths.length === 0) return null;

  if (!Capacitor.isNativePlatform()) {
    return meta.localPaths;
  }

  const resolved: string[] = [];
  for (const path of meta.localPaths) {
    try {
      const { uri } = await Filesystem.getUri({
        path,
        directory: Directory.Data,
      });
      resolved.push(Capacitor.convertFileSrc(uri));
    } catch {
      try {
        const readRes = await Filesystem.readFile({
          path,
          directory: Directory.Data,
        });
        if (typeof readRes.data === 'string' && readRes.data.length > 0) {
          resolved.push(`data:image/jpeg;base64,${readRes.data}`);
        }
      } catch {
        // Missing file on disk
        return null;
      }
    }
  }

  return resolved.length > 0 ? resolved : null;
}

export async function deleteOfflineChapter(chapterId: string): Promise<void> {
  const map = loadMetaMap();
  const meta = map[chapterId];
  if (meta && Capacitor.isNativePlatform()) {
    const safeMangaId = sanitizeSegment(meta.mangaId);
    const safeChapterId = sanitizeSegment(meta.chapterId);
    try {
      await Filesystem.rmdir({
        path: `yomi_downloads/${safeMangaId}/${safeChapterId}`,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Ignore if directory does not exist
    }
  }
  delete map[chapterId];
  saveMetaMap(map);
}

export async function deleteOfflineChapters(
  chapterIds: string[]
): Promise<void> {
  const map = loadMetaMap();
  for (const chapterId of chapterIds) {
    const meta = map[chapterId];
    if (meta && Capacitor.isNativePlatform()) {
      const safeMangaId = sanitizeSegment(meta.mangaId);
      const safeChapterId = sanitizeSegment(meta.chapterId);
      try {
        await Filesystem.rmdir({
          path: `yomi_downloads/${safeMangaId}/${safeChapterId}`,
          directory: Directory.Data,
          recursive: true,
        });
      } catch {
        // Ignore
      }
    }
    delete map[chapterId];
  }
  saveMetaMap(map);
}

export async function deleteAllOfflineChaptersForManga(
  mangaId: string
): Promise<void> {
  const map = loadMetaMap();
  if (Capacitor.isNativePlatform()) {
    const safeMangaId = sanitizeSegment(mangaId);
    try {
      await Filesystem.rmdir({
        path: `yomi_downloads/${safeMangaId}`,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Ignore
    }
  }
  for (const key of Object.keys(map)) {
    if (map[key]?.mangaId === mangaId) {
      delete map[key];
    }
  }
  saveMetaMap(map);
}
