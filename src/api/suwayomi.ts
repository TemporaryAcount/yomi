import type {
  ChapterItem,
  ExtensionItem,
  MangaEntry,
  MediaFormat,
  SeriesStatus,
  SuwayomiSource,
} from '../types/manga';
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

export function normalizeBaseUrl(
  raw: string | null | undefined,
  fallback: string
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  return withProtocol.replace(/\/+$/, '');
}

/**
 * Resolves relative Suwayomi paths (e.g. `/api/v1/manga/12/thumbnail` or
 * `/api/v1/manga/12/chapter/34/page/0`) against the active Suwayomi base URL.
 */
export function resolveSuwayomiAssetUrl(
  baseUrl: string,
  path?: string | null
): string {
  if (!path) return '';
  const trimmed = path.trim();
  if (!trimmed) return '';
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  const normalizedBase = normalizeBaseUrl(baseUrl, DEFAULT_SUWAYOMI_ORIGIN);
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${normalizedBase}${normalizedPath}`;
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
  timeoutMs = 8000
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

function inferFormat(genres: string[], title: string): MediaFormat {
  if (
    genres.some((g) => /manhwa|webtoon|long strip/i.test(g)) ||
    /manhwa|webtoon/i.test(title)
  ) {
    return 'Manhwa';
  }
  if (genres.some((g) => /manhua/i.test(g))) {
    return 'Manhua';
  }
  return 'Manga';
}

function mapSuwayomiStatus(raw?: string | null): SeriesStatus {
  if (!raw) return 'Ongoing';
  const upper = raw.toUpperCase();
  if (upper === 'COMPLETED' || upper === 'PUBLISHING_FINISHED') {
    return 'Completed';
  }
  if (upper === 'ON_HIATUS' || upper === 'HIATUS') {
    return 'Hiatus';
  }
  return 'Ongoing';
}

interface RawSuwayomiManga {
  id: number;
  title: string;
  thumbnailUrl?: string | null;
  author?: string | null;
  artist?: string | null;
  description?: string | null;
  genre?: string[] | null;
  status?: string | null;
  sourceId?: string | null;
  inLibrary?: boolean | null;
  realUrl?: string | null;
  unreadCount?: number | null;
  source?: {
    id?: string | null;
    name?: string | null;
    displayName?: string | null;
    contentWarning?: string | null;
  } | null;
  chapters?: {
    totalCount?: number | null;
  } | null;
  lastReadChapter?: {
    id: number;
    chapterNumber: number;
    lastPageRead: number;
  } | null;
}

function mapRawMangaToEntry(
  m: RawSuwayomiManga,
  fallbackSourceName?: string
): MangaEntry {
  const origin = getSuwayomiUrl();
  const genres = (m.genre ?? []).filter(Boolean);
  const cover = resolveSuwayomiAssetUrl(origin, m.thumbnailUrl);
  const sourceDisplay =
    m.source?.displayName || m.source?.name || fallbackSourceName || 'Suwayomi';
  const isNsfw =
    m.source?.contentWarning === 'NSFW' ||
    genres.some((g) => /^(hentai|adult|erotica|smut)$/i.test(g));

  return {
    id: `suwayomi-${m.id}`,
    suwayomiId: m.id,
    title: m.title,
    nativeTitle: m.title,
    coverUrl: cover,
    bannerUrl: cover,
    author: m.author || 'Unknown Author',
    artist: m.artist || undefined,
    synopsis: m.description || 'No synopsis provided by source.',
    genres,
    format: inferFormat(genres, m.title),
    status: mapSuwayomiStatus(m.status),
    sourceName: sourceDisplay,
    sourceId: m.sourceId || m.source?.id || '0',
    rating: 0,
    ratingSource: 'Local',
    totalChapters: m.chapters?.totalCount ?? 0,
    unreadCount: m.unreadCount ?? undefined,
    inLibrary: Boolean(m.inLibrary),
    realUrl: m.realUrl || undefined,
    isNsfw,
    updatedAt: new Date().toISOString(),
  };
}

interface RawSuwayomiChapter {
  id: number;
  name: string;
  chapterNumber: number;
  scanlator?: string | null;
  uploadDate?: string | null;
  isRead?: boolean | null;
  isBookmarked?: boolean | null;
  lastPageRead?: number | null;
  pageCount?: number | null;
}

function mapRawChapter(
  ch: RawSuwayomiChapter,
  mangaId: string,
  fallbackScanlator: string
): ChapterItem {
  const rawDate = ch.uploadDate ? Number(ch.uploadDate) : NaN;
  const uploadedAt =
    Number.isFinite(rawDate) && rawDate > 0
      ? new Date(rawDate).toISOString()
      : ch.uploadDate || new Date().toISOString();

  return {
    id: `ch-${ch.id}`,
    mangaId,
    number: ch.chapterNumber,
    title: ch.name || `Chapter ${ch.chapterNumber}`,
    uploadedAt,
    scanlator: ch.scanlator || fallbackScanlator,
    pageCount: Math.max(ch.pageCount || 0, 0),
    read: Boolean(ch.isRead),
    lastPageRead: ch.lastPageRead ?? 0,
  };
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
      3000
    );
    return {
      connected: true,
      latencyMs: Math.round(performance.now() - start),
      serverVersion: data.aboutServer?.version,
    };
  } catch (gqlErr) {
    const origin = getSuwayomiUrl();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2200);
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
      reportSourceFailure(
        'Suwayomi Server',
        `HTTP ${res.status} on ${origin}`,
        res.status
      );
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

export async function fetchSuwayomiSources(): Promise<SuwayomiSource[]> {
  const origin = getSuwayomiUrl();
  type RawSourceNode = {
    id: string;
    name: string;
    displayName?: string | null;
    lang: string;
    iconUrl?: string | null;
    contentWarning?: 'SAFE' | 'MIXED' | 'NSFW' | null;
    isNsfw?: boolean | null;
    supportsLatest?: boolean | null;
  };

  let nodes: RawSourceNode[] = [];
  try {
    const data = await suwayomiGraphQL<{
      sources: { nodes: RawSourceNode[] };
    }>(
      `query LiveSuwayomiSources {
        sources {
          nodes {
            id
            name
            displayName
            lang
            iconUrl
            contentWarning
            supportsLatest
          }
        }
      }`,
      undefined,
      6000
    );
    nodes = data.sources?.nodes ?? [];
  } catch {
    // Fallback for older Suwayomi-Server versions using `isNsfw`
    try {
      const legacy = await suwayomiGraphQL<{
        sources: { nodes: RawSourceNode[] };
      }>(
        `query LiveSuwayomiSourcesLegacy {
          sources {
            nodes {
              id
              name
              lang
              iconUrl
              isNsfw
              supportsLatest
            }
          }
        }`,
        undefined,
        6000
      );
      nodes = legacy.sources?.nodes ?? [];
    } catch (err) {
      reportSourceFailure('Suwayomi Sources', err);
      return [];
    }
  }

  const mapped: SuwayomiSource[] = nodes
    .filter((s) => s.lang?.toLowerCase() === 'en')
    .map((s) => ({
      id: s.id,
      name: s.name,
      displayName: s.displayName || `${s.name} (${s.lang.toUpperCase()})`,
      lang: s.lang,
      iconUrl: resolveSuwayomiAssetUrl(origin, s.iconUrl),
      contentWarning: s.contentWarning ?? undefined,
      isNsfw: s.contentWarning === 'NSFW' || Boolean(s.isNsfw),
      supportsLatest: Boolean(s.supportsLatest ?? true),
    }));

  // Sort English sources alphabetically (keeping Local source at the end if present)
  mapped.sort((a, b) => {
    const rank = (s: SuwayomiSource) => (s.id === '0' ? 1 : 0);
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a.displayName.localeCompare(b.displayName);
  });

  return mapped;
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
    iconUrl?: string | null;
    isInstalled: boolean;
    hasUpdate: boolean;
    isObsolete?: boolean | null;
    contentWarning?: 'SAFE' | 'MIXED' | 'NSFW' | null;
    isNsfw?: boolean | null;
  };

  try {
    let rawList: RawExtNode[] = [];

    if (!forceRefresh) {
      try {
        const quick = await suwayomiGraphQL<{
          extensions: { nodes: RawExtNode[] };
        }>(
          `query ReadExtensions {
            extensions {
              nodes {
                pkgName
                name
                lang
                versionName
                iconUrl
                isInstalled
                hasUpdate
                isObsolete
                contentWarning
              }
            }
          }`,
          undefined,
          6000
        );
        rawList = quick.extensions?.nodes ?? [];
      } catch {
        const quickLegacy = await suwayomiGraphQL<{
          extensions: { nodes: RawExtNode[] };
        }>(
          `query ReadExtensionsLegacy {
            extensions {
              nodes {
                pkgName
                name
                lang
                versionName
                iconUrl
                isInstalled
                hasUpdate
                isObsolete
                isNsfw
              }
            }
          }`,
          undefined,
          6000
        );
        rawList = quickLegacy.extensions?.nodes ?? [];
      }
    }

    if (rawList.length === 0 || forceRefresh) {
      try {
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
                isObsolete
                contentWarning
              }
            }
          }`,
          undefined,
          12000
        );
        rawList = data.fetchExtensions?.extensions ?? rawList;
      } catch {
        const dataLegacy = await suwayomiGraphQL<{
          fetchExtensions: {
            extensions: RawExtNode[];
          };
        }>(
          `mutation RefreshExtensionListLegacy {
            fetchExtensions(input: {}) {
              extensions {
                pkgName
                name
                lang
                versionName
                iconUrl
                isInstalled
                hasUpdate
                isObsolete
                isNsfw
              }
            }
          }`,
          undefined,
          12000
        );
        rawList = dataLegacy.fetchExtensions?.extensions ?? rawList;
      }
    }

    const mapped: ExtensionItem[] = rawList.map((ext) => ({
      pkgName: ext.pkgName,
      name: ext.name,
      lang: ext.lang,
      versionName: ext.versionName,
      iconUrl: resolveSuwayomiAssetUrl(origin, ext.iconUrl) || undefined,
      installed: ext.isInstalled,
      hasUpdate: ext.hasUpdate,
      isObsolete: Boolean(ext.isObsolete),
      isNsfw: ext.contentWarning === 'NSFW' || Boolean(ext.isNsfw),
    }));

    mapped.sort((a, b) => {
      if (a.installed !== b.installed) return a.installed ? -1 : 1;
      if (a.hasUpdate !== b.hasUpdate) return a.hasUpdate ? -1 : 1;
      const aEn = a.lang === 'en' || a.lang === 'all';
      const bEn = b.lang === 'en' || b.lang === 'all';
      if (aEn !== bEn) return aEn ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { extensions: mapped, fromBackend: true };
  } catch (err) {
    reportSourceFailure('Extension Catalog', err);
    return {
      extensions: [],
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
      12000
    );
    return true;
  } catch (err) {
    reportSourceFailure(pkgName, err);
    return false;
  }
}

export async function updateSuwayomiExtension(
  pkgName: string
): Promise<boolean> {
  try {
    await suwayomiGraphQL<{
      updateExtension: { extension: { hasUpdate: boolean } };
    }>(
      `mutation UpdateExtension($pkgName: String!) {
        updateExtension(input: { id: $pkgName, patch: { update: true } }) {
          extension {
            hasUpdate
          }
        }
      }`,
      { pkgName },
      12000
    );
    return true;
  } catch (err) {
    reportSourceFailure(pkgName, err);
    return false;
  }
}

export async function uninstallSuwayomiExtension(
  pkgName: string
): Promise<boolean> {
  try {
    await suwayomiGraphQL<{
      updateExtension: { extension: { isInstalled: boolean } };
    }>(
      `mutation UninstallExtension($pkgName: String!) {
        updateExtension(input: { id: $pkgName, patch: { uninstall: true } }) {
          extension {
            isInstalled
          }
        }
      }`,
      { pkgName },
      10000
    );
    return true;
  } catch (err) {
    reportSourceFailure(pkgName, err);
    return false;
  }
}

export async function installExternalSuwayomiExtension(
  file: File
): Promise<boolean> {
  try {
    const origin = getSuwayomiUrl();
    const form = new FormData();
    form.append(
      'operations',
      JSON.stringify({
        query:
          'mutation InstallExternal($file: Upload!) { installExternalExtension(input: { extensionFile: $file }) { extension { pkgName isInstalled } } }',
        variables: { file: null },
      })
    );
    form.append('map', JSON.stringify({ '0': ['variables.file'] }));
    form.append('0', file);

    const res = await fetch(`${origin}/api/graphql`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) {
      throw new Error(`External extension upload HTTP ${res.status}`);
    }
    const payload = (await res.json()) as GraphQLResponse<unknown>;
    if (payload.errors?.length) {
      throw new Error(payload.errors[0].message);
    }
    return true;
  } catch (err) {
    reportSourceFailure('External Extension', err);
    return false;
  }
}

export async function fetchSourceMangaList(params: {
  sourceId: string;
  sourceName?: string;
  type: 'POPULAR' | 'LATEST' | 'SEARCH';
  page?: number;
  query?: string;
}): Promise<{ mangas: MangaEntry[]; hasNextPage: boolean; error?: string }> {
  const { sourceId, sourceName, type, page = 1, query } = params;
  try {
    const data = await suwayomiGraphQL<{
      fetchSourceManga: {
        hasNextPage: boolean;
        mangas: RawSuwayomiManga[];
      };
    }>(
      `mutation FetchSourceFeed(
        $source: LongString!
        $type: FetchSourceMangaType!
        $page: Int!
        $query: String
      ) {
        fetchSourceManga(
          input: { source: $source, type: $type, page: $page, query: $query }
        ) {
          hasNextPage
          mangas {
            id
            title
            thumbnailUrl
            author
            artist
            description
            genre
            status
            sourceId
            inLibrary
            realUrl
            source {
              id
              name
              displayName
              contentWarning
            }
          }
        }
      }`,
      {
        source: sourceId,
        type,
        page,
        query: type === 'SEARCH' ? query ?? '' : undefined,
      },
      15000
    );

    const list = (data.fetchSourceManga?.mangas ?? []).map((m) =>
      mapRawMangaToEntry(m, sourceName)
    );
    return {
      mangas: list,
      hasNextPage: Boolean(data.fetchSourceManga?.hasNextPage),
    };
  } catch (err) {
    const label = sourceName || `Source ${sourceId}`;
    reportSourceFailure(label, err);
    return {
      mangas: [],
      hasNextPage: false,
      error: err instanceof Error ? err.message : 'Failed to fetch source feed',
    };
  }
}

export async function searchAllInstalledSources(params: {
  sources: SuwayomiSource[];
  query: string;
  page?: number;
}): Promise<{ mangas: MangaEntry[]; hasNextPage: boolean }> {
  const { sources, query, page = 1 } = params;
  const targets = sources;
  if (targets.length === 0) return { mangas: [], hasNextPage: false };

  const results = await Promise.allSettled(
    targets.map((src) =>
      fetchSourceMangaList({
        sourceId: src.id,
        sourceName: src.displayName,
        type: 'SEARCH',
        page,
        query,
      })
    )
  );

  const merged: MangaEntry[] = [];
  const seenIds = new Set<string>();
  let anyMore = false;

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    if (res.value.hasNextPage) anyMore = true;
    for (const m of res.value.mangas) {
      if (!seenIds.has(m.id)) {
        seenIds.add(m.id);
        merged.push(m);
      }
    }
  }

  return { mangas: merged, hasNextPage: anyMore };
}

export async function fetchMangaLibraryFromSuwayomi(): Promise<
  MangaEntry[] | null
> {
  try {
    const data = await suwayomiGraphQL<{
      mangas: {
        nodes: RawSuwayomiManga[];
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
            inLibrary
            realUrl
            unreadCount
            source {
              id
              name
              displayName
              contentWarning
            }
            chapters {
              totalCount
            }
            lastReadChapter {
              id
              chapterNumber
              lastPageRead
            }
          }
        }
      }`,
      undefined,
      6000
    );

    const nodes = data.mangas?.nodes ?? [];
    return nodes.map((m) => mapRawMangaToEntry(m));
  } catch (err) {
    reportSourceFailure('Suwayomi Library', err);
    return null;
  }
}

export async function fetchMangaDetail(mangaId: number): Promise<{
  manga: MangaEntry | null;
  chapters: ChapterItem[];
}> {
  try {
    const data = await suwayomiGraphQL<{
      fetchMangaAndChapters: {
        manga: RawSuwayomiManga;
        chapters: RawSuwayomiChapter[];
      };
    }>(
      `mutation FetchLiveMangaAndChapters($id: Int!) {
        fetchMangaAndChapters(
          input: { id: $id, fetchManga: true, fetchChapters: true }
        ) {
          manga {
            id
            title
            thumbnailUrl
            author
            artist
            description
            genre
            status
            sourceId
            inLibrary
            realUrl
            unreadCount
            source {
              id
              name
              displayName
              contentWarning
            }
            chapters {
              totalCount
            }
          }
          chapters {
            id
            name
            chapterNumber
            scanlator
            uploadDate
            isRead
            isBookmarked
            lastPageRead
            pageCount
          }
        }
      }`,
      { id: mangaId },
      18000
    );

    const rawManga = data.fetchMangaAndChapters?.manga;
    if (!rawManga) return { manga: null, chapters: [] };

    const entry = mapRawMangaToEntry(rawManga);
    const rawChapters = data.fetchMangaAndChapters?.chapters ?? [];
    const chapters = rawChapters.map((ch) =>
      mapRawChapter(ch, entry.id, entry.sourceName)
    );
    chapters.sort((a, b) => b.number - a.number);
    entry.totalChapters = chapters.length || entry.totalChapters;

    return { manga: entry, chapters };
  } catch {
    // Fallback to separate query/mutation for older Suwayomi versions
    try {
      const data = await suwayomiGraphQL<{
        manga: RawSuwayomiManga;
        chapters: { nodes: RawSuwayomiChapter[] };
      }>(
        `query MangaWithChapters($id: Int!) {
          manga(id: $id) {
            id
            title
            thumbnailUrl
            author
            artist
            description
            genre
            status
            sourceId
            inLibrary
            realUrl
            unreadCount
            source {
              id
              name
              displayName
              contentWarning
            }
            chapters {
              totalCount
            }
          }
          chapters(
            condition: { mangaId: $id }
            orderBy: SOURCE_ORDER
            orderByType: DESC
          ) {
            nodes {
              id
              name
              chapterNumber
              scanlator
              uploadDate
              isRead
              isBookmarked
              lastPageRead
              pageCount
            }
          }
        }`,
        { id: mangaId },
        10000
      );

      if (!data.manga) return { manga: null, chapters: [] };
      const entry = mapRawMangaToEntry(data.manga);
      const chapters = (data.chapters?.nodes ?? []).map((ch) =>
        mapRawChapter(ch, entry.id, entry.sourceName)
      );
      entry.totalChapters = chapters.length || entry.totalChapters;
      return { manga: entry, chapters };
    } catch (err) {
      reportSourceFailure('Manga Metadata', err);
      return { manga: null, chapters: [] };
    }
  }
}

export async function updateMangaLibraryStatus(
  mangaId: number,
  inLibrary: boolean
): Promise<boolean> {
  try {
    await suwayomiGraphQL<{
      updateManga: { manga: { id: number; inLibrary: boolean } };
    }>(
      `mutation UpdateLibraryManga($id: Int!, $inLibrary: Boolean!) {
        updateManga(input: { id: $id, patch: { inLibrary: $inLibrary } }) {
          manga {
            id
            inLibrary
          }
        }
      }`,
      { id: mangaId, inLibrary },
      6000
    );
    return true;
  } catch (err) {
    reportSourceFailure('Suwayomi Library', err);
    return false;
  }
}

export async function fetchChaptersForManga(
  manga: MangaEntry
): Promise<ChapterItem[]> {
  if (!manga.suwayomiId) return [];

  try {
    const data = await suwayomiGraphQL<{
      chapters: {
        nodes: RawSuwayomiChapter[];
      };
    }>(
      `query MangaChapters($mangaId: Int!) {
        chapters(
          condition: { mangaId: $mangaId }
          orderBy: SOURCE_ORDER
          orderByType: DESC
        ) {
          nodes {
            id
            name
            chapterNumber
            scanlator
            uploadDate
            isRead
            isBookmarked
            lastPageRead
            pageCount
          }
        }
      }`,
      { mangaId: manga.suwayomiId },
      8000
    );

    const nodes = data.chapters?.nodes ?? [];
    if (nodes.length > 0) {
      return nodes.map((ch) =>
        mapRawChapter(ch, manga.id, manga.sourceName)
      );
    }

    // Trigger live chapter fetch from upstream source if none cached yet on Suwayomi
    const detail = await fetchMangaDetail(manga.suwayomiId);
    return detail.chapters;
  } catch (err) {
    reportSourceFailure(manga.sourceName, err);
    return [];
  }
}

export type SourceHealthStatus = 'healthy' | 'slow' | 'error';

export async function pingSourceHealth(
  source: SuwayomiSource
): Promise<{ status: SourceHealthStatus; latencyMs: number }> {
  if (source.id === '0' || source.name.toLowerCase() === 'local source') {
    return { status: 'healthy', latencyMs: 0 };
  }
  const start = Date.now();
  try {
    const res = await fetchSourceMangaList({
      sourceId: source.id,
      sourceName: source.displayName,
      type: 'POPULAR',
      page: 1,
    });
    const latencyMs = Date.now() - start;
    if (res.error) {
      const lower = res.error.toLowerCase();
      if (lower.includes('timeout') || lower.includes('abort')) {
        return { status: 'slow', latencyMs };
      }
      return { status: 'error', latencyMs };
    }
    if (latencyMs >= 8000) {
      return { status: 'slow', latencyMs };
    }
    return { status: 'healthy', latencyMs };
  } catch {
    return { status: 'error', latencyMs: Date.now() - start };
  }
}

export async function updateChapterProgress(
  chapterId: number,
  patch: { lastPageRead?: number; isRead?: boolean; isBookmarked?: boolean }
): Promise<boolean> {
  try {
    await suwayomiGraphQL<{
      updateChapter: { chapter: { id: number } };
    }>(
      `mutation SyncChapterProgress($id: Int!, $patch: UpdateChapterPatchInput!) {
        updateChapter(input: { id: $id, patch: $patch }) {
          chapter {
            id
          }
        }
      }`,
      { id: chapterId, patch },
      6000
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetches real chapter page image URLs from the Suwayomi server and resolves
 * relative `/api/v1/...` paths against the active Suwayomi base URL.
 */
export async function fetchChapterPages(
  manga: MangaEntry,
  chapter: ChapterItem
): Promise<string[]> {
  if (!chapter.id.startsWith('ch-')) {
    return [];
  }

  const rawId = Number(chapter.id.replace('ch-', ''));
  if (!Number.isFinite(rawId) || rawId <= 0) {
    return [];
  }

  try {
    const origin = getSuwayomiUrl();
    const data = await suwayomiGraphQL<{
      fetchChapterPages: { pages: string[] };
    }>(
      `mutation FetchPages($chapterId: Int!) {
        fetchChapterPages(input: { chapterId: $chapterId }) {
          pages
        }
      }`,
      { chapterId: rawId },
      18000
    );
    const pages = data.fetchChapterPages?.pages ?? [];
    return pages
      .map((p) => resolveSuwayomiAssetUrl(origin, p))
      .filter(Boolean);
  } catch (err) {
    reportSourceFailure(manga.sourceName, err);
    return [];
  }
}
