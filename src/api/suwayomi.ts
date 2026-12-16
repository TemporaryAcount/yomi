import type { ChapterItem, ExtensionItem, MangaEntry } from '../types/manga';
import { CURATED_CATALOG, buildMockChapters } from '../data/catalogData';
import { yomiStorage } from '../utils/storage';

/**
 * Internal Extension Repository Constants (Silently synced on Suwayomi connect;
 * intentionally never exposed as raw URLs or editable inputs in UI).
 */
const PRIMARY_EXTENSION_REPO =
  'https://github.com/keiyoushi/extensions/raw/repo/index.pb';
const BACKUP_EXTENSION_REPO =
  'https://github.com/yuzono/manga-repo/raw/repo/index.pb';

const INTERNAL_EXTENSION_REPOS = [
  PRIMARY_EXTENSION_REPO,
  BACKUP_EXTENSION_REPO,
] as const;

export const DEFAULT_SUWAYOMI_ORIGIN =
  import.meta.env.VITE_SUWAYOMI_URL || 'http://192.168.68.65:4567';

export const SUWAYOMI_URL_STORAGE_KEY = 'yomi_suwayomi_url_v1';

export function normalizeBaseUrl(raw: string | null | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  return withProtocol.replace(/\/+$/, '');
}

let activeSuwayomiOrigin: string = (() => {
  const saved = yomiStorage.getSync(SUWAYOMI_URL_STORAGE_KEY);
  if (!saved) {
    void yomiStorage.set(SUWAYOMI_URL_STORAGE_KEY, DEFAULT_SUWAYOMI_ORIGIN);
    return DEFAULT_SUWAYOMI_ORIGIN;
  }
  return normalizeBaseUrl(saved, DEFAULT_SUWAYOMI_ORIGIN);
})();

export function getSuwayomiUrl(): string {
  return activeSuwayomiOrigin;
}

export async function setSuwayomiUrl(nextUrl: string): Promise<string> {
  const normalized = normalizeBaseUrl(nextUrl, DEFAULT_SUWAYOMI_ORIGIN);
  activeSuwayomiOrigin = normalized;
  await yomiStorage.set(SUWAYOMI_URL_STORAGE_KEY, normalized);
  return normalized;
}

export async function hydrateSuwayomiUrl(): Promise<string> {
  const saved = await yomiStorage.getAsync(SUWAYOMI_URL_STORAGE_KEY);
  if (!saved) {
    activeSuwayomiOrigin = DEFAULT_SUWAYOMI_ORIGIN;
    await yomiStorage.set(SUWAYOMI_URL_STORAGE_KEY, DEFAULT_SUWAYOMI_ORIGIN);
    return activeSuwayomiOrigin;
  }
  activeSuwayomiOrigin = normalizeBaseUrl(saved, DEFAULT_SUWAYOMI_ORIGIN);
  return activeSuwayomiOrigin;
}

export interface SourceFailureEvent {
  sourceName: string;
  rawError: string;
  httpCode?: number;
}

type SourceErrorReporter = (event: SourceFailureEvent) => void;
let sourceErrorReporter: SourceErrorReporter | null = null;

export function registerSourceErrorReporter(reporter: SourceErrorReporter): void {
  sourceErrorReporter = reporter;
}

function reportSourceFailure(
  sourceName: string,
  err: unknown,
  fallbackHttpCode?: number
): void {
  if (!sourceErrorReporter) return;
  const rawError =
    err instanceof Error ? err.message : String(err || 'Unknown source error');
  const httpMatch = rawError.match(/HTTP\s+(\d{3})/i);
  const httpCode = httpMatch ? Number(httpMatch[1]) : fallbackHttpCode;
  sourceErrorReporter({ sourceName, rawError, httpCode });
}

export const RECOMMENDED_STARTER_EXTENSIONS: ExtensionItem[] = [
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.mangadex',
    name: 'MangaDex',
    lang: 'en',
    versionName: '1.4.48',
    installed: true,
    recommended: true,
    formatFocus: 'Manga & Indie',
  },
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.comick',
    name: 'Comick',
    lang: 'en',
    versionName: '1.4.29',
    installed: true,
    recommended: true,
    formatFocus: 'Manga & Manhwa',
  },
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.asurascans',
    name: 'Asura Scans',
    lang: 'en',
    versionName: '1.4.37',
    installed: false,
    recommended: true,
    formatFocus: 'Action Manhwa',
  },
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.flamecomics',
    name: 'Flame Comics',
    lang: 'en',
    versionName: '1.4.19',
    installed: false,
    recommended: true,
    formatFocus: 'Manhwa & Webtoon',
  },
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.bato',
    name: 'Bato.to',
    lang: 'en',
    versionName: '1.4.22',
    installed: false,
    recommended: true,
    formatFocus: 'Multi-Format',
  },
  {
    pkgName: 'eu.kanade.tachiyomi.extension.en.mangakatana',
    name: 'MangaKatana',
    lang: 'en',
    versionName: '1.4.15',
    installed: false,
    recommended: true,
    formatFocus: 'Classic Manga',
  },
];

export interface BackendPingResult {
  connected: boolean;
  latencyMs?: number;
  serverVersion?: string;
  error?: string;
  httpCode?: number;
}

export interface RepoSyncResult {
  synced: boolean;
  verifiedCount: number;
  offline: boolean;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

async function suwayomiGraphQL<T>(
  query: string,
  variables?: Record<string, unknown>,
  timeoutMs = 3500
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const origin = getSuwayomiUrl();
    const res = await fetch(`${origin}/api/graphql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Suwayomi GraphQL HTTP ${res.status}`);
    }

    const payload = (await res.json()) as GraphQLResponse<T>;
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(payload.errors[0].message);
    }
    if (!payload.data) {
      throw new Error('Empty GraphQL data payload');
    }
    return payload.data;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingSuwayomiBackend(): Promise<BackendPingResult> {
  const start = performance.now();
  try {
    const data = await suwayomiGraphQL<{
      aboutServer: { version: string };
    }>(
      `query AboutYomiBackend {
        aboutServer {
          version
        }
      }`,
      undefined,
      2200
    );
    return {
      connected: true,
      latencyMs: Math.round(performance.now() - start),
      serverVersion: data.aboutServer?.version,
    };
  } catch (gqlErr) {
    // Fallback REST check in case older Suwayomi-Server is running
    const origin = getSuwayomiUrl();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1800);
    try {
      const res = await fetch(`${origin}/api/v1/settings/about`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { version?: string };
        return {
          connected: true,
          latencyMs: Math.round(performance.now() - start),
          serverVersion: json.version,
        };
      }
      reportSourceFailure('Suwayomi Server', `HTTP ${res.status} on ${origin}`, res.status);
      return {
        connected: false,
        httpCode: res.status,
        error: `Suwayomi responded with HTTP ${res.status}`,
      };
    } catch (restErr) {
      const msg =
        gqlErr instanceof Error
          ? gqlErr.message
          : restErr instanceof Error
            ? restErr.message
            : `Unable to reach ${origin}`;
      reportSourceFailure('Suwayomi Server', `${msg} (${origin})`);
      return { connected: false, error: msg };
    } finally {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Silent Extension Repository Auto-Sync:
 * Verifies that both internal Keiyoushi & Yuzono repositories are present
 * on the connected Suwayomi instance and updates them via GraphQL `updateSettings`
 * without exposing repository URLs anywhere in the UI.
 */
export async function silentSyncExtensionRepos(): Promise<RepoSyncResult> {
  try {
    const current = await suwayomiGraphQL<{
      settings: { extensionRepos: string[] };
    }>(
      `query ReadExtensionRepos {
        settings {
          extensionRepos
        }
      }`
    );

    const existingRepos = current.settings?.extensionRepos ?? [];
    const missing = INTERNAL_EXTENSION_REPOS.filter(
      (repo) => !existingRepos.includes(repo)
    );

    if (missing.length > 0) {
      const mergedRepos = Array.from(
        new Set([...existingRepos, ...INTERNAL_EXTENSION_REPOS])
      );

      await suwayomiGraphQL<{
        updateSettings: { settings: { extensionRepos: string[] } };
      }>(
        `mutation UpdateExtensionRepos($repos: [String!]!) {
          updateSettings(input: { settings: { extensionRepos: $repos } }) {
            settings {
              extensionRepos
            }
          }
        }`,
        { repos: mergedRepos }
      );
    }

    return {
      synced: true,
      verifiedCount: INTERNAL_EXTENSION_REPOS.length,
      offline: false,
    };
  } catch {
    return {
      synced: false,
      verifiedCount: INTERNAL_EXTENSION_REPOS.length,
      offline: true,
    };
  }
}

export async function fetchSuwayomiExtensions(
  forceRefresh = false
): Promise<{
  extensions: ExtensionItem[];
  fromBackend: boolean;
}> {
  const origin = getSuwayomiUrl();
  type RawExtNode = {
    pkgName: string;
    name: string;
    lang: string;
    versionName: string;
    iconUrl?: string;
    isInstalled: boolean;
    hasUpdate: boolean;
    isNsfw: boolean;
  };

  try {
    let rawList: RawExtNode[] = [];

    if (!forceRefresh) {
      const quick = await suwayomiGraphQL<{
        extensions: { nodes: RawExtNode[] };
      }>(
        `query ReadCachedExtensions {
          extensions {
            nodes {
              pkgName
              name
              lang
              versionName
              iconUrl
              isInstalled
              hasUpdate
              isNsfw
            }
          }
        }`,
        undefined,
        4500
      );
      rawList = quick.extensions?.nodes ?? [];
    }

    if (rawList.length === 0) {
      const data = await suwayomiGraphQL<{
        fetchExtensions: {
          extensions: RawExtNode[];
        };
      }>(
        `mutation RefreshExtensionList {
          fetchExtensions(input: {}) {
            extensions {
              pkgName
              name
              lang
              versionName
              iconUrl
              isInstalled
              hasUpdate
              isNsfw
            }
          }
        }`,
        undefined,
        8000
      );
      rawList = data.fetchExtensions?.extensions ?? [];
    }

    const starterOrder = new Map(
      RECOMMENDED_STARTER_EXTENSIONS.map((item, index) => [
        item.pkgName,
        { item, index },
      ])
    );

    const mapped: ExtensionItem[] = rawList.map((ext) => {
      const starterEntry = starterOrder.get(ext.pkgName);
      return {
        pkgName: ext.pkgName,
        name: ext.name,
        lang: ext.lang,
        versionName: ext.versionName,
        iconUrl: ext.iconUrl ? `${origin}${ext.iconUrl}` : undefined,
        installed: ext.isInstalled,
        hasUpdate: ext.hasUpdate,
        isNsfw: ext.isNsfw,
        recommended: Boolean(starterEntry),
        formatFocus: starterEntry?.item.formatFocus,
      };
    });

    // Ensure any recommended starter extension not yet in the index still appears
    const seen = new Set(mapped.map((e) => e.pkgName));
    for (const starter of RECOMMENDED_STARTER_EXTENSIONS) {
      if (!seen.has(starter.pkgName)) {
        mapped.push(starter);
      }
    }

    mapped.sort((a, b) => {
      const sa = starterOrder.get(a.pkgName)?.index ?? 9999;
      const sb = starterOrder.get(b.pkgName)?.index ?? 9999;
      if (sa !== sb) return sa - sb;
      if (a.installed !== b.installed) return a.installed ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { extensions: mapped, fromBackend: true };
  } catch (err) {
    reportSourceFailure('Extension Catalog', err);
    return {
      extensions: RECOMMENDED_STARTER_EXTENSIONS,
      fromBackend: false,
    };
  }
}

export async function installSuwayomiExtension(
  pkgName: string
): Promise<boolean> {
  try {
    await suwayomiGraphQL<{
      updateExtension: { extension: { isInstalled: boolean } };
    }>(
      `mutation InstallExtension($pkgName: String!) {
        updateExtension(input: { id: $pkgName, patch: { install: true } }) {
          extension {
            isInstalled
          }
        }
      }`,
      { pkgName },
      8000
    );
    return true;
  } catch (err) {
    reportSourceFailure(pkgName, err);
    // Allow optimistic starter simulation when running standalone offline
    return false;
  }
}

export async function fetchMangaLibraryFromSuwayomi(): Promise<MangaEntry[] | null> {
  try {
    const data = await suwayomiGraphQL<{
      mangas: {
        nodes: Array<{
          id: number;
          title: string;
          thumbnailUrl?: string;
          author?: string;
          artist?: string;
          description?: string;
          genre?: string[];
          status?: string;
          sourceId: string;
          source?: { displayName?: string };
          chapters?: { totalCount?: number };
        }>;
      };
    }>(
      `query LibraryMangas {
        mangas(condition: { inLibrary: true }) {
          nodes {
            id
            title
            thumbnailUrl
            author
            artist
            description
            genre
            status
            sourceId
            source {
              displayName
            }
            chapters {
              totalCount
            }
          }
        }
      }`,
      undefined,
      4000
    );

    const nodes = data.mangas?.nodes ?? [];
    if (nodes.length === 0) return null;

    return nodes.map((m) => {
      const genres = m.genre ?? [];
      const isManhwa = genres.some((g) =>
        /manhwa|webtoon|long strip/i.test(g)
      );
      const isManhua = genres.some((g) => /manhua/i.test(g));
      const format = isManhwa ? 'Manhwa' : isManhua ? 'Manhua' : 'Manga';
      const origin = getSuwayomiUrl();
      const cover = m.thumbnailUrl
        ? `${origin}${m.thumbnailUrl}`
        : CURATED_CATALOG[0].coverUrl;

      return {
        id: `suwayomi-${m.id}`,
        suwayomiId: m.id,
        title: m.title,
        nativeTitle: m.title,
        coverUrl: cover,
        bannerUrl: cover,
        author: m.author || 'Unknown Author',
        artist: m.artist,
        synopsis: m.description || 'No synopsis available.',
        genres: genres.length > 0 ? genres : ['Action', 'Adventure'],
        format,
        status: m.status === 'COMPLETED' ? 'Completed' : 'Ongoing',
        sourceName: m.source?.displayName || 'Suwayomi',
        sourceId: m.sourceId,
        rating: 8.4,
        ratingSource: 'Local',
        totalChapters: m.chapters?.totalCount || 24,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch {
    return null;
  }
}

export async function fetchChaptersForManga(
  manga: MangaEntry
): Promise<ChapterItem[]> {
  if (manga.suwayomiId) {
    try {
      const data = await suwayomiGraphQL<{
        chapters: {
          nodes: Array<{
            id: number;
            name: string;
            chapterNumber: number;
            uploadDate: string;
            scanlator?: string;
            pageCount: number;
            isRead: boolean;
            lastPageRead: number;
          }>;
        };
      }>(
        `query MangaChapters($mangaId: Int!) {
          chapters(condition: { mangaId: $mangaId }) {
            nodes {
              id
              name
              chapterNumber
              uploadDate
              scanlator
              pageCount
              isRead
              lastPageRead
            }
          }
        }`,
        { mangaId: manga.suwayomiId },
        4500
      );

      const nodes = data.chapters?.nodes ?? [];
      if (nodes.length > 0) {
        return nodes.map((ch) => ({
          id: `ch-${ch.id}`,
          mangaId: manga.id,
          number: ch.chapterNumber,
          title: ch.name || `Chapter ${ch.chapterNumber}`,
          uploadedAt: ch.uploadDate || new Date().toISOString(),
          scanlator: ch.scanlator || manga.sourceName,
          pageCount: Math.max(ch.pageCount || 18, 1),
          read: ch.isRead,
          lastPageRead: ch.lastPageRead,
        }));
      }
    } catch (err) {
      reportSourceFailure(manga.sourceName, err);
      // Fallback to deterministic local chapters
    }
  }

  return buildMockChapters(manga);
}

/**
 * Generates clean, legible offline comic/webtoon pages when reading without a
 * live Suwayomi server, or fetches real Suwayomi page URLs when connected.
 */
export async function fetchChapterPages(
  manga: MangaEntry,
  chapter: ChapterItem
): Promise<string[]> {
  if (manga.suwayomiId && chapter.id.startsWith('ch-')) {
    const rawId = Number(chapter.id.replace('ch-', ''));
    if (Number.isFinite(rawId) && rawId > 0) {
      try {
        const data = await suwayomiGraphQL<{
          fetchChapterPages: { pages: string[] };
        }>(
          `mutation FetchPages($chapterId: Int!) {
            fetchChapterPages(input: { chapterId: $chapterId }) {
              pages
            }
          }`,
          { chapterId: rawId },
          8000
        );
        const pages = data.fetchChapterPages?.pages ?? [];
        if (pages.length > 0) {
          const origin = getSuwayomiUrl();
          return pages.map((p) =>
            p.startsWith('http') ? p : `${origin}${p}`
          );
        }
      } catch (err) {
        reportSourceFailure(manga.sourceName, err);
        // Fallback to generated sample pages
      }
    }
  }

  return generateSampleReaderPages(manga, chapter);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateSampleReaderPages(
  manga: MangaEntry,
  chapter: ChapterItem
): string[] {
  const count = Math.min(Math.max(chapter.pageCount || 14, 10), 22);
  const isWebtoon = manga.format === 'Manhwa' || manga.format === 'Manhua';
  const width = isWebtoon ? 800 : 900;
  const height = isWebtoon ? 1600 : 1280;

  const palettes = isWebtoon
    ? [
        ['#0B1120', '#1E293B', '#38BDF8'],
        ['#131124', '#2E1065', '#A855F7'],
        ['#181116', '#450A0A', '#F43F5E'],
        ['#0C1814', '#064E3B', '#10B981'],
      ]
    : [
        ['#FAFAFA', '#18181B', '#27272A'],
        ['#F4F4F5', '#09090B', '#3F3F46'],
      ];

  return Array.from({ length: count }, (_, idx) => {
    const pageNum = idx + 1;
    const [bg, panelBg, accent] = palettes[idx % palettes.length];
    const ink = isWebtoon ? '#F8FAFC' : '#09090B';
    const bubbleFill = isWebtoon ? '#0F172A' : '#FFFFFF';
    const bubbleStroke = isWebtoon ? accent : '#18181B';
    const lines =
      pageNum === 1
        ? `${escapeXml(manga.title)} — Ch. ${chapter.number}`
        : `Scene ${pageNum} • ${escapeXml(chapter.title)}`;

    const dialogue =
      pageNum === 1
        ? 'The threshold has finally opened...'
        : pageNum === count
          ? 'To be continued in the next chapter.'
          : pageNum % 3 === 0
            ? 'Watch the shadows! Something is moving!'
            : 'Focus your stance. Every strike counts.';

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <rect width="100%" height="100%" fill="${bg}"/>
      <rect x="28" y="28" width="${width - 56}" height="${Math.round(height * 0.34)}" rx="10" fill="${panelBg}" stroke="${bubbleStroke}" stroke-width="4"/>
      <rect x="28" y="${Math.round(height * 0.39)}" width="${Math.round((width - 76) * 0.52)}" height="${Math.round(height * 0.28)}" rx="10" fill="${panelBg}" stroke="${bubbleStroke}" stroke-width="4"/>
      <rect x="${Math.round(48 + (width - 76) * 0.52)}" y="${Math.round(height * 0.39)}" width="${Math.round((width - 76) * 0.48)}" height="${Math.round(height * 0.28)}" rx="10" fill="${panelBg}" stroke="${bubbleStroke}" stroke-width="4"/>
      <rect x="28" y="${Math.round(height * 0.69)}" width="${width - 56}" height="${Math.round(height * 0.27)}" rx="10" fill="${panelBg}" stroke="${bubbleStroke}" stroke-width="4"/>
      <line x1="40" y1="40" x2="${width - 40}" y2="${Math.round(height * 0.34)}" stroke="${accent}" stroke-opacity="0.22" stroke-width="3"/>
      <line x1="${width - 40}" y1="40" x2="40" y2="${Math.round(height * 0.34)}" stroke="${accent}" stroke-opacity="0.18" stroke-width="2"/>
      <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.21)}" r="92" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-width="2.5"/>
      <rect x="76" y="72" width="${width - 152}" height="82" rx="41" fill="${bubbleFill}" stroke="${bubbleStroke}" stroke-width="3"/>
      <text x="${Math.round(width * 0.5)}" y="121" text-anchor="middle" font-family="Inter, sans-serif" font-weight="700" font-size="24" fill="${ink}">${escapeXml(dialogue)}</text>
      <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.53)}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="30" fill="${isWebtoon ? '#FFFFFF' : '#FFFFFF'}">${lines}</text>
      <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.84)}" text-anchor="middle" font-family="monospace" font-weight="700" font-size="26" fill="${isWebtoon ? accent : '#F4F4F5'}">YOMI READER • PAGE ${pageNum} / ${count}</text>
    </svg>`;

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}
