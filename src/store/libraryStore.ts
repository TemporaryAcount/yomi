import { create } from 'zustand';
import { fetchEnrichedMetadata } from '../api/metadata';
import {
  DEFAULT_SUWAYOMI_ORIGIN,
  fetchMangaDetail,
  fetchMangaLibraryFromSuwayomi,
  fetchSourceMangaList,
  fetchSuwayomiExtensions,
  fetchSuwayomiSources,
  getSuwayomiUrl,
  hydrateSuwayomiUrl,
  installExternalSuwayomiExtension,
  installSuwayomiExtension,
  pingSuwayomiBackend,
  searchAllInstalledSources,
  setSuwayomiUrl,
  silentSyncExtensionRepos,
  uninstallSuwayomiExtension,
  updateChapterProgress,
  updateMangaLibraryStatus,
  updateSuwayomiExtension,
} from '../api/suwayomi';
import type {
  AppTab,
  ExtensionItem,
  LibraryProgress,
  MangaEntry,
  MediaFormat,
  ReaderLayoutMode,
  ReaderSettings,
  ReadingStatus,
  SuwayomiSource,
} from '../types/manga';
import { yomiStorage } from '../utils/storage';

const PROGRESS_STORAGE_KEY = 'yomi_library_progress_v1';
const SETTINGS_STORAGE_KEY = 'yomi_reader_settings_v1';
const VAULT_STORAGE_KEY = 'yomi_vault_enabled_v1';
const SELECTED_SOURCE_STORAGE_KEY = 'yomi_selected_source_v1';
const AUTO_SCAN_STORAGE_KEY = 'yomi_auto_scan_enabled_v1';
const ENGLISH_ONLY_SOURCES_KEY = 'yomi_english_only_sources_v1';
const WATCHLIST_STORAGE_KEY = 'yomi_watchlist_v1';

export interface WatchlistEntry {
  mangaId: string;
  title: string;
  lastSeenChapterCount: number;
  latestChapterCount: number;
  hasNewChapter: boolean;
  updatedAt: number;
}

function loadInitialWatchlist(): Record<string, WatchlistEntry> {
  const raw = yomiStorage.getSync(WATCHLIST_STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, WatchlistEntry>;
  } catch {
    return {};
  }
}

export const VAULT_PIN_CODE = '1234';

const DEFAULT_READER_SETTINGS: ReaderSettings = {
  mangaDefaultLayout: 'rtl',
  manhwaDefaultLayout: 'webtoon',
  screenFit: 'fit',
  brightness: 1,
  nightFilterEnabled: false,
  nightFilterWarmth: 0.28,
  autoScrollEnabled: false,
  autoScrollSpeed: 3,
};

function loadInitialProgress(): Record<string, LibraryProgress> {
  const raw = yomiStorage.getSync(PROGRESS_STORAGE_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, LibraryProgress>;
  } catch {
    return {};
  }
}

function loadInitialSettings(): ReaderSettings {
  const raw = yomiStorage.getSync(SETTINGS_STORAGE_KEY);
  if (!raw) return DEFAULT_READER_SETTINGS;
  try {
    return {
      ...DEFAULT_READER_SETTINGS,
      ...(JSON.parse(raw) as Partial<ReaderSettings>),
    };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export interface ReaderSession {
  mangaId: string;
  chapterNumber: number;
  chapterId?: string;
  page: number;
}

export interface SpotlightEntry {
  manga: MangaEntry;
  isForYou: boolean;
  matchedTag?: string;
}

function mergeMangaEntry(existing: MangaEntry, incoming: MangaEntry): MangaEntry {
  return {
    ...existing,
    ...incoming,
    coverUrl: incoming.coverUrl || existing.coverUrl,
    bannerUrl: incoming.bannerUrl || existing.bannerUrl,
    author:
      incoming.author && incoming.author !== 'Unknown Author'
        ? incoming.author
        : existing.author,
    synopsis:
      incoming.synopsis &&
      incoming.synopsis !== 'No synopsis provided by source.'
        ? incoming.synopsis
        : existing.synopsis,
    genres: incoming.genres.length > 0 ? incoming.genres : existing.genres,
    totalChapters: incoming.totalChapters || existing.totalChapters,
    rating: existing.rating > 0 ? existing.rating : incoming.rating,
    ratingSource: existing.rating > 0 ? existing.ratingSource : incoming.ratingSource,
  };
}

let chapterSyncTimer: number | null = null;

interface LibraryState {
  catalog: MangaEntry[];
  sources: SuwayomiSource[];
  selectedSourceId: string | null;
  discoverLoading: boolean;
  discoverHasNextPage: boolean;
  discoverError: string | null;

  progressMap: Record<string, LibraryProgress>;
  readerSettings: ReaderSettings;
  vaultEnabled: boolean;
  vaultUnlocked: boolean;
  activeTab: AppTab;
  selectedMangaId: string | null;
  readerSession: ReaderSession | null;

  // Backend & Extensions
  suwayomiUrl: string;
  autoScanEnabled: boolean;
  englishOnlySources: boolean;
  watchlistMap: Record<string, WatchlistEntry>;
  checkingWatchlist: boolean;
  backendStatus: 'checking' | 'connected' | 'offline';
  backendLatencyMs?: number;
  backendVersion?: string;
  backendError?: string;
  repoSyncStatus: 'idle' | 'syncing' | 'synced' | 'offline';
  lastSyncAt?: number;
  extensions: ExtensionItem[];
  installingPkg: string | null;

  // Navigation Actions
  setActiveTab: (tab: AppTab) => void;
  openBookDetail: (mangaId: string) => void;
  closeBookDetail: () => void;
  openReader: (mangaId: string, chapterNumber?: number, page?: number) => void;
  closeReader: () => void;

  // Source & Discover Actions
  setSelectedSourceId: (sourceId: string | null) => void;
  loadDiscoverFeed: (params: {
    sourceId?: string;
    type: 'POPULAR' | 'LATEST' | 'SEARCH';
    page?: number;
    query?: string;
    searchAllSources?: boolean;
    append?: boolean;
  }) => Promise<void>;

  // Library, Metadata & Progress Actions
  loadMangaDetail: (mangaId: string) => Promise<void>;
  setReadingStatus: (mangaId: string, status: ReadingStatus) => void;
  toggleInLibrary: (mangaId: string) => void;
  updateReadingProgress: (
    mangaId: string,
    chapterNumber: number,
    chapterId: string,
    page: number,
    totalPages: number,
    options?: { immediate?: boolean }
  ) => void;
  flushReadingProgressSync: (
    mangaId: string,
    chapterNumber: number,
    chapterId: string,
    page: number,
    totalPages: number
  ) => void;
  enrichMangaMetadata: (mangaId: string) => Promise<void>;
  applyMangaClassification: (
    mangaId: string,
    patch: { genres?: string[]; isNsfw?: boolean; format?: MediaFormat }
  ) => void;

  // Reader Settings Actions
  updateReaderSettings: (patch: Partial<ReaderSettings>) => void;
  getDefaultLayoutForManga: (manga: MangaEntry) => ReaderLayoutMode;

  // 18+ Vault Actions
  unlockVaultWithPin: (pin: string) => boolean;
  disableVault: () => void;

  // Backend & Silent Repo Sync
  toggleAutoScan: () => void;
  toggleEnglishOnlySources: () => void;
  toggleWatchlist: (mangaId: string) => void;
  markWatchlistSeen: (mangaId: string) => void;
  checkWatchlistUpdates: () => Promise<number>;
  updateSuwayomiServerUrl: (url: string) => Promise<void>;
  resetSuwayomiServerUrl: () => Promise<void>;
  checkBackendAndAutoSync: () => Promise<void>;
  refreshExtensions: () => Promise<void>;
  installStarterExtension: (pkgName: string) => Promise<void>;
  updateInstalledExtension: (pkgName: string) => Promise<void>;
  uninstallInstalledExtension: (pkgName: string) => Promise<void>;
  installExternalExtensionFile: (file: File) => Promise<boolean>;

  // Derived Helpers
  getVisibleCatalog: () => MangaEntry[];
  getSpotlightQueue: () => SpotlightEntry[];
  getContinueReadingList: () => Array<{
    manga: MangaEntry;
    progress: LibraryProgress;
  }>;
  getReadingHistoryList: () => Array<{
    manga: MangaEntry;
    progress: LibraryProgress;
  }>;
  getFavoredTags: () => string[];
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  catalog: [],
  sources: [],
  selectedSourceId: yomiStorage.getSync(SELECTED_SOURCE_STORAGE_KEY),
  discoverLoading: false,
  discoverHasNextPage: false,
  discoverError: null,

  progressMap: loadInitialProgress(),
  readerSettings: loadInitialSettings(),
  vaultEnabled: yomiStorage.getSync(VAULT_STORAGE_KEY) === 'true',
  vaultUnlocked: yomiStorage.getSync(VAULT_STORAGE_KEY) === 'true',
  activeTab: 'home',
  selectedMangaId: null,
  readerSession: null,

  suwayomiUrl: getSuwayomiUrl(),
  autoScanEnabled: yomiStorage.getSync(AUTO_SCAN_STORAGE_KEY) !== 'false',
  englishOnlySources: yomiStorage.getSync(ENGLISH_ONLY_SOURCES_KEY) !== 'false',
  watchlistMap: loadInitialWatchlist(),
  checkingWatchlist: false,
  backendStatus: 'checking',
  backendLatencyMs: undefined,
  backendVersion: undefined,
  backendError: undefined,
  repoSyncStatus: 'idle',
  lastSyncAt: undefined,
  extensions: [],
  installingPkg: null,

  setActiveTab: (tab) => set({ activeTab: tab, selectedMangaId: null }),

  openBookDetail: (mangaId) => set({ selectedMangaId: mangaId }),

  closeBookDetail: () => set({ selectedMangaId: null }),

  openReader: (mangaId, chapterNumber, page) => {
    const progress = get().progressMap[mangaId];
    const manga = get().catalog.find((m) => m.id === mangaId);
    const targetChapter = chapterNumber ?? progress?.currentChapterNumber ?? 1;
    const matchedChapter = manga?.chapters?.find(
      (c) => c.number === targetChapter
    );
    const targetChapterId =
      matchedChapter?.id ??
      (progress?.currentChapterNumber === targetChapter
        ? progress.currentChapterId
        : undefined);

    let targetPage = page;
    if (targetPage === undefined) {
      if (
        progress &&
        progress.currentChapterNumber === targetChapter &&
        progress.currentPage > 0
      ) {
        targetPage = progress.currentPage;
      } else if (matchedChapter?.lastPageRead && matchedChapter.lastPageRead > 0) {
        targetPage = matchedChapter.lastPageRead + 1;
      } else {
        targetPage = 1;
      }
    }

    set({
      readerSession: {
        mangaId,
        chapterNumber: targetChapter,
        chapterId: targetChapterId,
        page: Math.max(1, targetPage),
      },
    });
  },

  closeReader: () => set({ readerSession: null }),

  setSelectedSourceId: (sourceId) => {
    set({ selectedSourceId: sourceId });
    if (sourceId) {
      void yomiStorage.set(SELECTED_SOURCE_STORAGE_KEY, sourceId);
    } else {
      void yomiStorage.remove(SELECTED_SOURCE_STORAGE_KEY);
    }
  },

  loadDiscoverFeed: async ({
    sourceId,
    type,
    page = 1,
    query,
    searchAllSources = false,
    append = false,
  }) => {
    const {
      sources,
      selectedSourceId,
      vaultEnabled,
      vaultUnlocked,
      englishOnlySources,
    } = get();
    const allowNsfw = vaultEnabled && vaultUnlocked;
    const nsfwFiltered = allowNsfw
      ? sources
      : sources.filter((s) => !s.isNsfw && s.contentWarning !== 'NSFW');
    const visibleSources = englishOnlySources
      ? nsfwFiltered.filter((s) => s.lang?.toLowerCase() === 'en')
      : nsfwFiltered;

    set({ discoverLoading: true, discoverError: null });

    const activeSourceId = sourceId !== undefined ? sourceId : selectedSourceId;

    // If no specific source is selected (or searchAllSources is enabled), pull from all installed sources
    if (!activeSourceId || searchAllSources) {
      const targetSources = visibleSources.filter((s) => s.id !== '0');
      const pool = targetSources.length > 0 ? targetSources : visibleSources;
      if (pool.length === 0) {
        set({
          discoverLoading: false,
          discoverHasNextPage: false,
          discoverError: 'No Suwayomi sources available yet.',
        });
        return;
      }

      if (type === 'SEARCH' && query?.trim()) {
        const res = await searchAllInstalledSources({
          sources: pool,
          query: query.trim(),
          page,
        });
        set((state) => {
          const byId = new Map(
            (append ? state.catalog : state.catalog.filter((m) => m.inLibrary)).map(
              (m) => [m.id, m]
            )
          );
          for (const item of res.mangas) {
            const prev = byId.get(item.id);
            byId.set(item.id, prev ? mergeMangaEntry(prev, item) : item);
          }
          return {
            catalog: Array.from(byId.values()),
            discoverLoading: false,
            discoverHasNextPage: res.hasNextPage,
          };
        });
        return;
      }

      // Aggregated POPULAR / LATEST across all installed sources
      const feedTargets = pool;
      const results = await Promise.allSettled(
        feedTargets.map((src) =>
          fetchSourceMangaList({
            sourceId: src.id,
            sourceName: src.displayName,
            type: type === 'SEARCH' ? 'POPULAR' : type,
            page,
          })
        )
      );

      set((state) => {
        const byId = new Map(
          (append ? state.catalog : state.catalog.filter((m) => m.inLibrary)).map(
            (m) => [m.id, m]
          )
        );
        let anyMore = false;
        let rank = 0;
        for (const res of results) {
          if (res.status !== 'fulfilled') continue;
          if (res.value.hasNextPage) anyMore = true;
          for (const item of res.value.mangas) {
            const prev = byId.get(item.id);
            const scored = {
              ...item,
              trendingScore: Math.max(50, 99 - ((page - 1) * 20 + rank++)),
            };
            byId.set(item.id, prev ? mergeMangaEntry(prev, scored) : scored);
          }
        }
        return {
          catalog: Array.from(byId.values()),
          discoverLoading: false,
          discoverHasNextPage: anyMore,
        };
      });
      return;
    }

    const activeSource = sources.find((s) => s.id === activeSourceId);
    const res = await fetchSourceMangaList({
      sourceId: activeSourceId,
      sourceName: activeSource?.displayName,
      type,
      page,
      query,
    });

    set((state) => {
      const incoming = res.mangas.map((m, idx) => ({
        ...m,
        trendingScore: Math.max(50, 99 - ((page - 1) * 20 + idx)),
      }));

      const byId = new Map(
        (append ? state.catalog : state.catalog.filter((m) => m.inLibrary)).map(
          (m) => [m.id, m]
        )
      );

      for (const item of incoming) {
        const prev = byId.get(item.id);
        byId.set(item.id, prev ? mergeMangaEntry(prev, item) : item);
      }

      return {
        catalog: Array.from(byId.values()),
        discoverLoading: false,
        discoverHasNextPage: res.hasNextPage,
        discoverError: res.error ?? null,
      };
    });
  },

  loadMangaDetail: async (mangaId) => {
    const existing = get().catalog.find((m) => m.id === mangaId);
    const numericId =
      existing?.suwayomiId ??
      (mangaId.startsWith('suwayomi-')
        ? Number(mangaId.replace('suwayomi-', ''))
        : NaN);

    if (!Number.isFinite(numericId) || numericId <= 0) return;

    const { manga, chapters } = await fetchMangaDetail(numericId);
    if (!manga) return;

    const withChapters: MangaEntry = {
      ...manga,
      chapters,
      totalChapters: chapters.length || manga.totalChapters,
    };

    set((state) => ({
      catalog: state.catalog.some((m) => m.id === mangaId)
        ? state.catalog.map((m) =>
            m.id === mangaId ? mergeMangaEntry(m, withChapters) : m
          )
        : [withChapters, ...state.catalog],
    }));

    // Sync server-side library flag into progressMap if needed
    if (withChapters.inLibrary && !get().progressMap[mangaId]?.inLibrary) {
      const latestRead = chapters.find((c) => c.read || (c.lastPageRead ?? 0) > 0);
      const now = Date.now();
      const nextProg: LibraryProgress = {
        mangaId,
        readingStatus: 'Reading',
        currentChapterNumber: latestRead?.number ?? 1,
        currentChapterId: latestRead?.id ?? chapters[chapters.length - 1]?.id ?? '',
        currentPage:
          latestRead?.lastPageRead && latestRead.lastPageRead > 0
            ? latestRead.lastPageRead + 1
            : 1,
        totalPages: Math.max(1, latestRead?.pageCount ?? 1),
        lastReadAt: now,
        updatedAt: now,
        inLibrary: true,
      };
      const nextMap = { ...get().progressMap, [mangaId]: nextProg };
      set({ progressMap: nextMap });
      void yomiStorage.set(PROGRESS_STORAGE_KEY, JSON.stringify(nextMap));
    }
  },

  setReadingStatus: (mangaId, status) => {
    const prev = get().progressMap;
    const existing = prev[mangaId];
    const manga = get().catalog.find((m) => m.id === mangaId);
    const inLib = status !== 'None';

    const updated: LibraryProgress = existing
      ? {
          ...existing,
          readingStatus: status,
          inLibrary: inLib,
          lastReadAt: Date.now(),
        }
      : {
          mangaId,
          readingStatus: status,
          currentChapterNumber: 1,
          currentChapterId: '',
          currentPage: 1,
          totalPages: 1,
          lastReadAt: Date.now(),
          inLibrary: inLib,
        };

    const nextMap = { ...prev, [mangaId]: updated };
    set((state) => ({
      progressMap: nextMap,
      catalog: state.catalog.map((m) =>
        m.id === mangaId ? { ...m, inLibrary: inLib } : m
      ),
    }));
    void yomiStorage.set(PROGRESS_STORAGE_KEY, JSON.stringify(nextMap));

    if (manga?.suwayomiId) {
      void updateMangaLibraryStatus(manga.suwayomiId, inLib);
    }
  },

  toggleInLibrary: (mangaId) => {
    const manga = get().catalog.find((m) => m.id === mangaId);
    const existing = get().progressMap[mangaId];
    const currentlyInLibrary = Boolean(
      manga?.inLibrary || (existing?.inLibrary && existing.readingStatus !== 'None')
    );

    if (currentlyInLibrary) {
      get().setReadingStatus(mangaId, 'None');
    } else {
      get().setReadingStatus(mangaId, 'Reading');
    }
  },

  updateReadingProgress: (
    mangaId,
    chapterNumber,
    chapterId,
    page,
    totalPages,
    options
  ) => {
    const prev = get().progressMap;
    const existing = prev[mangaId];
    const manga = get().catalog.find((m) => m.id === mangaId);
    const isChapterCompleted = totalPages > 0 && page >= totalPages;
    const isSeriesCompleted =
      manga &&
      manga.totalChapters > 0 &&
      chapterNumber >= manga.totalChapters &&
      isChapterCompleted;
    const now = Date.now();

    const updated: LibraryProgress = {
      mangaId,
      readingStatus: isSeriesCompleted
        ? 'Completed'
        : existing?.readingStatus && existing.readingStatus !== 'None'
          ? existing.readingStatus
          : 'Reading',
      currentChapterNumber: chapterNumber,
      currentChapterId: chapterId,
      currentPage: page,
      totalPages,
      lastReadAt: now,
      updatedAt: now,
      inLibrary: existing?.inLibrary ?? Boolean(manga?.inLibrary),
    };

    const nextMap = { ...prev, [mangaId]: updated };
    set({ progressMap: nextMap });
    void yomiStorage.set(PROGRESS_STORAGE_KEY, JSON.stringify(nextMap));

    // Sync chapter page progress back to Suwayomi server
    if (chapterId.startsWith('ch-')) {
      const numericChapterId = Number(chapterId.replace('ch-', ''));
      if (Number.isFinite(numericChapterId) && numericChapterId > 0) {
        if (chapterSyncTimer !== null) {
          window.clearTimeout(chapterSyncTimer);
          chapterSyncTimer = null;
        }
        const payload = {
          lastPageRead: Math.max(0, page - 1),
          isRead: isChapterCompleted,
        };
        if (options?.immediate) {
          void updateChapterProgress(numericChapterId, payload);
        } else {
          chapterSyncTimer = window.setTimeout(() => {
            chapterSyncTimer = null;
            void updateChapterProgress(numericChapterId, payload);
          }, 550);
        }
      }
    }
  },

  flushReadingProgressSync: (
    mangaId,
    chapterNumber,
    chapterId,
    page,
    totalPages
  ) => {
    get().updateReadingProgress(
      mangaId,
      chapterNumber,
      chapterId,
      page,
      totalPages,
      { immediate: true }
    );
  },

  enrichMangaMetadata: async (mangaId) => {
    const target = get().catalog.find((m) => m.id === mangaId);
    if (!target) return;

    const enriched = await fetchEnrichedMetadata(target);
    set((state) => ({
      catalog: state.catalog.map((item) =>
        item.id === mangaId
          ? {
              ...item,
              anilistId: enriched.anilistId ?? item.anilistId,
              malId: enriched.malId ?? item.malId,
              nativeTitle: enriched.nativeTitle || item.nativeTitle,
              rating: enriched.rating,
              ratingSource: enriched.ratingSource,
              synopsis:
                item.synopsis &&
                item.synopsis !== 'No synopsis provided by source.'
                  ? item.synopsis
                  : enriched.synopsis || item.synopsis,
              genres:
                item.genres.length > 0
                  ? item.genres
                  : enriched.genres ?? item.genres,
              totalChapters: item.totalChapters || enriched.totalChapters || 0,
            }
          : item
      ),
    }));
  },

  applyMangaClassification: (mangaId, patch) => {
    set((state) => ({
      catalog: state.catalog.map((item) => {
        if (item.id !== mangaId) return item;
        const mergedGenres =
          patch.genres && patch.genres.length > 0
            ? Array.from(new Set([...item.genres, ...patch.genres]))
            : item.genres;
        return {
          ...item,
          genres: mergedGenres,
          format: patch.format ?? item.format,
          isNsfw:
            typeof patch.isNsfw === 'boolean' ? patch.isNsfw : item.isNsfw,
        };
      }),
    }));
  },

  updateReaderSettings: (patch) => {
    const next = { ...get().readerSettings, ...patch };
    set({ readerSettings: next });
    void yomiStorage.set(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  },

  getDefaultLayoutForManga: (manga) => {
    const s = get().readerSettings;
    if (manga.format === 'Manhwa' || manga.format === 'Manhua') {
      return s.manhwaDefaultLayout;
    }
    return s.mangaDefaultLayout;
  },

  unlockVaultWithPin: (pin) => {
    if (pin.trim() === VAULT_PIN_CODE) {
      set({ vaultEnabled: true, vaultUnlocked: true });
      void yomiStorage.set(VAULT_STORAGE_KEY, 'true');
      return true;
    }
    return false;
  },

  disableVault: () => {
    set({ vaultEnabled: false, vaultUnlocked: false });
    void yomiStorage.set(VAULT_STORAGE_KEY, 'false');
  },

  toggleAutoScan: () => {
    const next = !get().autoScanEnabled;
    set({ autoScanEnabled: next });
    void yomiStorage.set(AUTO_SCAN_STORAGE_KEY, String(next));
  },

  toggleEnglishOnlySources: () => {
    const next = !get().englishOnlySources;
    set({ englishOnlySources: next });
    void yomiStorage.set(ENGLISH_ONLY_SOURCES_KEY, String(next));
  },

  toggleWatchlist: (mangaId) => {
    const prev = get().watchlistMap;
    const existing = prev[mangaId];
    const nextMap = { ...prev };
    if (existing) {
      delete nextMap[mangaId];
    } else {
      const manga = get().catalog.find((m) => m.id === mangaId);
      const count = manga?.totalChapters || manga?.chapters?.length || 0;
      nextMap[mangaId] = {
        mangaId,
        title: manga?.title ?? 'Series',
        lastSeenChapterCount: count,
        latestChapterCount: count,
        hasNewChapter: false,
        updatedAt: Date.now(),
      };
    }
    set({ watchlistMap: nextMap });
    void yomiStorage.set(WATCHLIST_STORAGE_KEY, JSON.stringify(nextMap));
  },

  markWatchlistSeen: (mangaId) => {
    const prev = get().watchlistMap;
    const existing = prev[mangaId];
    if (!existing) return;
    const nextMap = {
      ...prev,
      [mangaId]: {
        ...existing,
        lastSeenChapterCount: existing.latestChapterCount,
        hasNewChapter: false,
        updatedAt: Date.now(),
      },
    };
    set({ watchlistMap: nextMap });
    void yomiStorage.set(WATCHLIST_STORAGE_KEY, JSON.stringify(nextMap));
  },

  checkWatchlistUpdates: async () => {
    const entries = Object.values(get().watchlistMap);
    if (entries.length === 0) return 0;
    set({ checkingWatchlist: true });
    let newCount = 0;
    const nextMap = { ...get().watchlistMap };

    await Promise.allSettled(
      entries.map(async (entry) => {
        const numericId = entry.mangaId.startsWith('suwayomi-')
          ? Number(entry.mangaId.replace('suwayomi-', ''))
          : NaN;
        if (!Number.isFinite(numericId) || numericId <= 0) return;
        const { manga, chapters } = await fetchMangaDetail(numericId);
        const latest = chapters.length || manga?.totalChapters || 0;
        if (latest > 0) {
          const hasNew = latest > entry.lastSeenChapterCount;
          if (hasNew) newCount++;
          nextMap[entry.mangaId] = {
            ...entry,
            title: manga?.title ?? entry.title,
            latestChapterCount: latest,
            hasNewChapter: hasNew,
            updatedAt: Date.now(),
          };
        }
      })
    );

    set({ watchlistMap: nextMap, checkingWatchlist: false });
    void yomiStorage.set(WATCHLIST_STORAGE_KEY, JSON.stringify(nextMap));
    return newCount;
  },

  updateSuwayomiServerUrl: async (url) => {
    const normalized = await setSuwayomiUrl(url);
    set({ suwayomiUrl: normalized });
    await get().checkBackendAndAutoSync();
  },

  resetSuwayomiServerUrl: async () => {
    const normalized = await setSuwayomiUrl(DEFAULT_SUWAYOMI_ORIGIN);
    set({ suwayomiUrl: normalized });
    await get().checkBackendAndAutoSync();
  },

  checkBackendAndAutoSync: async () => {
    const hydratedUrl = await hydrateSuwayomiUrl();
    set({
      suwayomiUrl: hydratedUrl,
      backendStatus: 'checking',
      backendError: undefined,
    });
    const ping = await pingSuwayomiBackend();

    if (!ping.connected) {
      set({
        backendStatus: 'offline',
        backendLatencyMs: undefined,
        backendVersion: undefined,
        backendError: ping.error || `Could not reach ${hydratedUrl}`,
        repoSyncStatus: 'offline',
        lastSyncAt: Date.now(),
      });
      return;
    }

    set({
      backendStatus: 'connected',
      backendLatencyMs: ping.latencyMs,
      backendVersion: ping.serverVersion,
      backendError: undefined,
      repoSyncStatus: 'syncing',
    });

    // Silently register Keiyoushi + Yuzono repos via GraphQL updateSettings
    const syncResult = await silentSyncExtensionRepos();
    set({
      repoSyncStatus: syncResult.synced ? 'synced' : 'offline',
      lastSyncAt: Date.now(),
    });

    // Pull live Suwayomi library, sources, and extensions in parallel
    const [remoteMangas, liveSources, extResult] = await Promise.all([
      fetchMangaLibraryFromSuwayomi(),
      fetchSuwayomiSources(),
      fetchSuwayomiExtensions(false),
    ]);

    const currentSourceId = get().selectedSourceId;
    const resolvedSourceId =
      currentSourceId && liveSources.some((s) => s.id === currentSourceId)
        ? currentSourceId
        : null;

    if (resolvedSourceId) {
      void yomiStorage.set(SELECTED_SOURCE_STORAGE_KEY, resolvedSourceId);
    } else {
      void yomiStorage.remove(SELECTED_SOURCE_STORAGE_KEY);
    }

    set((state) => {
      const byId = new Map(state.catalog.map((m) => [m.id, m]));
      if (remoteMangas) {
        for (const rm of remoteMangas) {
          const prev = byId.get(rm.id);
          byId.set(rm.id, prev ? mergeMangaEntry(prev, rm) : rm);
        }
      }

      const nextProgMap = { ...state.progressMap };
      if (remoteMangas) {
        for (const rm of remoteMangas) {
          if (!nextProgMap[rm.id]) {
            nextProgMap[rm.id] = {
              mangaId: rm.id,
              readingStatus: 'Reading',
              currentChapterNumber: 1,
              currentChapterId: '',
              currentPage: 1,
              totalPages: 1,
              lastReadAt: Date.now(),
              inLibrary: true,
            };
          } else {
            nextProgMap[rm.id] = {
              ...nextProgMap[rm.id],
              inLibrary: true,
            };
          }
        }
      }

      return {
        catalog: Array.from(byId.values()),
        progressMap: nextProgMap,
        sources: liveSources,
        selectedSourceId: resolvedSourceId,
        extensions: extResult.fromBackend ? extResult.extensions : state.extensions,
      };
    });

    // Fetch live Popular feed from the selected source (or all sources if none selected)
    if (liveSources.length > 0) {
      await get().loadDiscoverFeed({
        sourceId: resolvedSourceId ?? undefined,
        type: 'POPULAR',
        page: 1,
        append: true,
      });
    }
  },

  refreshExtensions: async () => {
    set({ repoSyncStatus: 'syncing' });
    const ping = await pingSuwayomiBackend();
    if (ping.connected) {
      await silentSyncExtensionRepos();
      const [res, liveSources] = await Promise.all([
        fetchSuwayomiExtensions(true),
        fetchSuwayomiSources(),
      ]);
      set({
        backendStatus: 'connected',
        backendLatencyMs: ping.latencyMs,
        backendVersion: ping.serverVersion,
        backendError: undefined,
        extensions: res.extensions,
        sources: liveSources,
        repoSyncStatus: 'synced',
        lastSyncAt: Date.now(),
      });
    } else {
      set({
        backendStatus: 'offline',
        backendError: ping.error,
        repoSyncStatus: 'offline',
        lastSyncAt: Date.now(),
      });
    }
  },

  installStarterExtension: async (pkgName) => {
    set({ installingPkg: pkgName });
    const ok = await installSuwayomiExtension(pkgName);
    if (ok) {
      const [extRes, liveSources] = await Promise.all([
        fetchSuwayomiExtensions(false),
        fetchSuwayomiSources(),
      ]);
      set({
        extensions: extRes.fromBackend ? extRes.extensions : get().extensions,
        sources: liveSources.length > 0 ? liveSources : get().sources,
        installingPkg: null,
      });
    } else {
      set({ installingPkg: null });
    }
  },

  updateInstalledExtension: async (pkgName) => {
    set({ installingPkg: pkgName });
    const ok = await updateSuwayomiExtension(pkgName);
    if (ok) {
      const extRes = await fetchSuwayomiExtensions(false);
      set({
        extensions: extRes.fromBackend ? extRes.extensions : get().extensions,
        installingPkg: null,
      });
    } else {
      set({ installingPkg: null });
    }
  },

  uninstallInstalledExtension: async (pkgName) => {
    set({ installingPkg: pkgName });
    const ok = await uninstallSuwayomiExtension(pkgName);
    if (ok) {
      const [extRes, liveSources] = await Promise.all([
        fetchSuwayomiExtensions(false),
        fetchSuwayomiSources(),
      ]);
      set({
        extensions: extRes.fromBackend ? extRes.extensions : get().extensions,
        sources: liveSources,
        installingPkg: null,
      });
    } else {
      set({ installingPkg: null });
    }
  },

  installExternalExtensionFile: async (file) => {
    set({ installingPkg: file.name });
    const ok = await installExternalSuwayomiExtension(file);
    if (ok) {
      const [extRes, liveSources] = await Promise.all([
        fetchSuwayomiExtensions(false),
        fetchSuwayomiSources(),
      ]);
      set({
        extensions: extRes.fromBackend ? extRes.extensions : get().extensions,
        sources: liveSources,
      });
    }
    set({ installingPkg: null });
    return ok;
  },

  getVisibleCatalog: () => {
    const { catalog, vaultEnabled, vaultUnlocked } = get();
    const allowNsfw = vaultEnabled && vaultUnlocked;
    return allowNsfw ? catalog : catalog.filter((m) => !m.isNsfw);
  },

  getFavoredTags: () => {
    const { catalog, progressMap } = get();
    const tagWeights = new Map<string, number>();

    Object.values(progressMap).forEach((prog) => {
      if (!prog.inLibrary && prog.readingStatus === 'None') return;
      const manga = catalog.find((m) => m.id === prog.mangaId);
      if (!manga) return;
      const weight =
        prog.readingStatus === 'Reading'
          ? 3
          : prog.readingStatus === 'Completed'
            ? 2
            : 1;
      manga.genres.forEach((g) => {
        tagWeights.set(g, (tagWeights.get(g) ?? 0) + weight);
      });
    });

    return Array.from(tagWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([tag]) => tag);
  },

  getSpotlightQueue: () => {
    const visible = get().getVisibleCatalog();
    if (visible.length === 0) return [];
    const favoredTags = get().getFavoredTags();
    const favoredSet = new Set(favoredTags);

    const scored = visible.map((manga) => {
      const matchedTag = manga.genres.find((g) => favoredSet.has(g));
      const matchCount = manga.genres.filter((g) => favoredSet.has(g)).length;
      const score = matchCount * 10 + (manga.trendingScore ?? 75);
      return {
        manga,
        isForYou: matchCount > 0,
        matchedTag,
        score,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 6).map(({ manga, isForYou, matchedTag }) => ({
      manga,
      isForYou,
      matchedTag,
    }));
  },

  getContinueReadingList: () => {
    const visible = get().getVisibleCatalog();
    const visibleMap = new Map(visible.map((m) => [m.id, m]));
    const { progressMap } = get();

    return Object.values(progressMap)
      .filter(
        (p) =>
          p.inLibrary &&
          p.readingStatus !== 'None' &&
          visibleMap.has(p.mangaId)
      )
      .sort(
        (a, b) =>
          (b.updatedAt ?? b.lastReadAt) - (a.updatedAt ?? a.lastReadAt)
      )
      .map((progress) => ({
        manga: visibleMap.get(progress.mangaId)!,
        progress,
      }));
  },

  getReadingHistoryList: () => {
    const visible = get().getVisibleCatalog();
    const visibleMap = new Map(visible.map((m) => [m.id, m]));
    const { progressMap } = get();

    return Object.values(progressMap)
      .filter(
        (p) =>
          visibleMap.has(p.mangaId) && (p.updatedAt ?? p.lastReadAt) > 0
      )
      .sort(
        (a, b) =>
          (b.updatedAt ?? b.lastReadAt) - (a.updatedAt ?? a.lastReadAt)
      )
      .map((progress) => ({
        manga: visibleMap.get(progress.mangaId)!,
        progress,
      }));
  },
}));
