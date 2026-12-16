import { create } from 'zustand';
import { fetchEnrichedMetadata } from '../api/metadata';
import {
  DEFAULT_SUWAYOMI_ORIGIN,
  RECOMMENDED_STARTER_EXTENSIONS,
  fetchMangaLibraryFromSuwayomi,
  fetchSuwayomiExtensions,
  getSuwayomiUrl,
  hydrateSuwayomiUrl,
  installSuwayomiExtension,
  pingSuwayomiBackend,
  setSuwayomiUrl,
  silentSyncExtensionRepos,
} from '../api/suwayomi';
import {
  CURATED_CATALOG,
  INITIAL_LIBRARY_PROGRESS,
} from '../data/catalogData';
import type {
  AppTab,
  ExtensionItem,
  LibraryProgress,
  MangaEntry,
  MediaFormat,
  ReaderLayoutMode,
  ReaderSettings,
  ReadingStatus,
} from '../types/manga';
import { yomiStorage } from '../utils/storage';

const PROGRESS_STORAGE_KEY = 'yomi_library_progress_v1';
const SETTINGS_STORAGE_KEY = 'yomi_reader_settings_v1';
const VAULT_STORAGE_KEY = 'yomi_vault_enabled_v1';
const EXTENSIONS_STORAGE_KEY = 'yomi_installed_extensions_v1';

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
  if (!raw) return INITIAL_LIBRARY_PROGRESS;
  try {
    return JSON.parse(raw) as Record<string, LibraryProgress>;
  } catch {
    return INITIAL_LIBRARY_PROGRESS;
  }
}

function loadInitialSettings(): ReaderSettings {
  const raw = yomiStorage.getSync(SETTINGS_STORAGE_KEY);
  if (!raw) return DEFAULT_READER_SETTINGS;
  try {
    return { ...DEFAULT_READER_SETTINGS, ...(JSON.parse(raw) as Partial<ReaderSettings>) };
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

function loadInitialExtensions(): ExtensionItem[] {
  const raw = yomiStorage.getSync(EXTENSIONS_STORAGE_KEY);
  if (!raw) return RECOMMENDED_STARTER_EXTENSIONS;
  try {
    const installedSet = new Set(JSON.parse(raw) as string[]);
    return RECOMMENDED_STARTER_EXTENSIONS.map((ext) => ({
      ...ext,
      installed: ext.installed || installedSet.has(ext.pkgName),
    }));
  } catch {
    return RECOMMENDED_STARTER_EXTENSIONS;
  }
}

export interface ReaderSession {
  mangaId: string;
  chapterNumber: number;
  page: number;
}

export interface SpotlightEntry {
  manga: MangaEntry;
  isForYou: boolean;
  matchedTag?: string;
}

interface LibraryState {
  catalog: MangaEntry[];
  progressMap: Record<string, LibraryProgress>;
  readerSettings: ReaderSettings;
  vaultEnabled: boolean;
  vaultUnlocked: boolean;
  activeTab: AppTab;
  selectedMangaId: string | null;
  readerSession: ReaderSession | null;

  // Backend & Extensions
  suwayomiUrl: string;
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

  // Library & Progress Actions
  setReadingStatus: (mangaId: string, status: ReadingStatus) => void;
  toggleInLibrary: (mangaId: string) => void;
  updateReadingProgress: (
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
  updateSuwayomiServerUrl: (url: string) => Promise<void>;
  resetSuwayomiServerUrl: () => Promise<void>;
  checkBackendAndAutoSync: () => Promise<void>;
  refreshExtensions: () => Promise<void>;
  installStarterExtension: (pkgName: string) => Promise<void>;

  // Derived Helpers
  getVisibleCatalog: () => MangaEntry[];
  getSpotlightQueue: () => SpotlightEntry[];
  getContinueReadingList: () => Array<{
    manga: MangaEntry;
    progress: LibraryProgress;
  }>;
  getFavoredTags: () => string[];
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  catalog: CURATED_CATALOG,
  progressMap: loadInitialProgress(),
  readerSettings: loadInitialSettings(),
  vaultEnabled: yomiStorage.getSync(VAULT_STORAGE_KEY) === 'true',
  vaultUnlocked: yomiStorage.getSync(VAULT_STORAGE_KEY) === 'true',
  activeTab: 'home',
  selectedMangaId: null,
  readerSession: null,

  suwayomiUrl: getSuwayomiUrl(),
  backendStatus: 'checking',
  backendLatencyMs: undefined,
  backendVersion: undefined,
  backendError: undefined,
  repoSyncStatus: 'idle',
  lastSyncAt: undefined,
  extensions: loadInitialExtensions(),
  installingPkg: null,

  setActiveTab: (tab) => set({ activeTab: tab, selectedMangaId: null }),

  openBookDetail: (mangaId) => set({ selectedMangaId: mangaId }),

  closeBookDetail: () => set({ selectedMangaId: null }),

  openReader: (mangaId, chapterNumber, page) => {
    const progress = get().progressMap[mangaId];
    const targetChapter = chapterNumber ?? progress?.currentChapterNumber ?? 1;
    const targetPage =
      page ??
      (chapterNumber && chapterNumber !== progress?.currentChapterNumber
        ? 1
        : progress?.currentPage ?? 1);

    set({
      readerSession: {
        mangaId,
        chapterNumber: targetChapter,
        page: targetPage,
      },
    });
  },

  closeReader: () => set({ readerSession: null }),

  setReadingStatus: (mangaId, status) => {
    const prev = get().progressMap;
    const existing = prev[mangaId];
    const manga = get().catalog.find((m) => m.id === mangaId);
    const updated: LibraryProgress = existing
      ? {
          ...existing,
          readingStatus: status,
          inLibrary: status !== 'None',
          lastReadAt: Date.now(),
        }
      : {
          mangaId,
          readingStatus: status,
          currentChapterNumber: 1,
          currentChapterId: `${mangaId}-ch-1`,
          currentPage: 1,
          totalPages: manga?.format === 'Manga' ? 19 : 14,
          lastReadAt: Date.now(),
          inLibrary: status !== 'None',
        };

    const nextMap = { ...prev, [mangaId]: updated };
    set({ progressMap: nextMap });
    void yomiStorage.set(PROGRESS_STORAGE_KEY, JSON.stringify(nextMap));
  },

  toggleInLibrary: (mangaId) => {
    const existing = get().progressMap[mangaId];
    if (existing?.inLibrary) {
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
    totalPages
  ) => {
    const prev = get().progressMap;
    const existing = prev[mangaId];
    const manga = get().catalog.find((m) => m.id === mangaId);
    const isCompleted =
      manga &&
      chapterNumber >= manga.totalChapters &&
      page >= totalPages;

    const updated: LibraryProgress = {
      mangaId,
      readingStatus: isCompleted
        ? 'Completed'
        : existing?.readingStatus && existing.readingStatus !== 'None'
          ? existing.readingStatus
          : 'Reading',
      currentChapterNumber: chapterNumber,
      currentChapterId: chapterId,
      currentPage: page,
      totalPages,
      lastReadAt: Date.now(),
      inLibrary: existing?.inLibrary ?? true,
    };

    const nextMap = { ...prev, [mangaId]: updated };
    set({ progressMap: nextMap });
    void yomiStorage.set(PROGRESS_STORAGE_KEY, JSON.stringify(nextMap));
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
              synopsis: enriched.synopsis || item.synopsis,
              genres:
                enriched.genres && enriched.genres.length > 0
                  ? enriched.genres
                  : item.genres,
              totalChapters: enriched.totalChapters || item.totalChapters,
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
    set({ suwayomiUrl: hydratedUrl, backendStatus: 'checking', backendError: undefined });
    const ping = await pingSuwayomiBackend();

    if (!ping.connected) {
      set({
        backendStatus: 'offline',
        backendLatencyMs: undefined,
        backendVersion: undefined,
        backendError: ping.error || `Could not reach ${hydratedUrl}`,
        repoSyncStatus: 'synced',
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

    // Pull Suwayomi library & extensions if connected
    const [remoteMangas, extResult] = await Promise.all([
      fetchMangaLibraryFromSuwayomi(),
      fetchSuwayomiExtensions(false),
    ]);

    if (remoteMangas && remoteMangas.length > 0) {
      set((state) => {
        const existingIds = new Set(state.catalog.map((m) => m.id));
        const newOnes = remoteMangas.filter((m) => !existingIds.has(m.id));
        return { catalog: [...newOnes, ...state.catalog] };
      });
    }

    if (extResult.fromBackend && extResult.extensions.length > 0) {
      set({ extensions: extResult.extensions });
    }
  },

  refreshExtensions: async () => {
    set({ repoSyncStatus: 'syncing' });
    const ping = await pingSuwayomiBackend();
    if (ping.connected) {
      await silentSyncExtensionRepos();
      const res = await fetchSuwayomiExtensions(true);
      set({
        backendStatus: 'connected',
        backendLatencyMs: ping.latencyMs,
        backendVersion: ping.serverVersion,
        backendError: undefined,
        extensions: res.extensions,
        repoSyncStatus: 'synced',
        lastSyncAt: Date.now(),
      });
    } else {
      // Keep local starter extension state cleanly synced
      await new Promise((r) => setTimeout(r, 450));
      set({
        backendStatus: 'offline',
        backendError: ping.error,
        repoSyncStatus: 'synced',
        lastSyncAt: Date.now(),
      });
    }
  },

  installStarterExtension: async (pkgName) => {
    set({ installingPkg: pkgName });
    await installSuwayomiExtension(pkgName);
    await new Promise((r) => setTimeout(r, 380));

    set((state) => {
      const next = state.extensions.map((ext) =>
        ext.pkgName === pkgName ? { ...ext, installed: true } : ext
      );
      const installedNames = next
        .filter((e) => e.installed)
        .map((e) => e.pkgName);
      void yomiStorage.set(
        EXTENSIONS_STORAGE_KEY,
        JSON.stringify(installedNames)
      );
      return { extensions: next, installingPkg: null };
    });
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
      .filter((p) => p.inLibrary && p.readingStatus !== 'None' && visibleMap.has(p.mangaId))
      .sort((a, b) => b.lastReadAt - a.lastReadAt)
      .map((progress) => ({
        manga: visibleMap.get(progress.mangaId)!,
        progress,
      }));
  },
}));
