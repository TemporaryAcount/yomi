export type MediaFormat = 'Manga' | 'Manhwa' | 'Manhua';
export type SeriesStatus = 'Ongoing' | 'Completed' | 'Hiatus';
export type ReadingStatus = 'Reading' | 'Plan to Read' | 'Completed' | 'None';

export type ReaderLayoutMode = 'rtl' | 'ltr' | 'webtoon' | 'spread';
export type ScreenFitMode = 'fit' | 'width' | 'crop';

export interface ChapterItem {
  id: string;
  mangaId: string;
  number: number;
  title: string;
  uploadedAt: string;
  scanlator?: string;
  pageCount: number;
  read?: boolean;
  lastPageRead?: number;
  cached?: boolean;
}

export interface MangaEntry {
  id: string;
  suwayomiId?: number;
  anilistId?: number;
  malId?: number;
  title: string;
  nativeTitle: string;
  coverUrl: string;
  bannerUrl: string;
  author: string;
  artist?: string;
  synopsis: string;
  genres: string[];
  format: MediaFormat;
  status: SeriesStatus;
  sourceName: string;
  sourceId: string;
  rating: number; // Out of 10
  ratingSource?: 'AniList' | 'MAL' | 'Local';
  totalChapters: number;
  unreadCount?: number;
  inLibrary?: boolean;
  realUrl?: string;
  isNsfw?: boolean;
  trendingScore?: number;
  updatedAt: string;
  chapters?: ChapterItem[];
}

export interface SuwayomiSource {
  id: string;
  name: string;
  displayName: string;
  lang: string;
  iconUrl: string;
  isNsfw: boolean;
  contentWarning?: 'SAFE' | 'MIXED' | 'NSFW';
  supportsLatest: boolean;
}

export interface LibraryProgress {
  mangaId: string;
  readingStatus: ReadingStatus;
  currentChapterNumber: number;
  currentChapterId: string;
  currentPage: number;
  totalPages: number;
  lastReadAt: number;
  updatedAt?: number;
  inLibrary: boolean;
}

export interface ReaderSettings {
  mangaDefaultLayout: ReaderLayoutMode;
  manhwaDefaultLayout: ReaderLayoutMode;
  screenFit: ScreenFitMode;
  brightness: number; // 0.3 to 1.0
  nightFilterEnabled: boolean;
  nightFilterWarmth: number; // 0 to 0.65
  autoScrollEnabled: boolean;
  autoScrollSpeed: number; // 1 to 10
}

export interface ExtensionItem {
  pkgName: string;
  name: string;
  lang: string;
  versionName: string;
  iconUrl?: string;
  installed: boolean;
  hasUpdate?: boolean;
  isObsolete?: boolean;
  isNsfw?: boolean;
  recommended?: boolean;
  formatFocus?: string;
}

export interface CatalogFilters {
  genre: string;
  format: 'All' | MediaFormat;
  status: 'All' | SeriesStatus;
  source: string;
  query: string;
}

export type AppTab = 'home' | 'library' | 'discover' | 'settings';

export type ReadingDirection = 'rtl' | 'ltr' | 'vertical';

export type AiFeatureKey =
  | 'recap'
  | 'pageTranslation'
  | 'narration'
  | 'vibeSearch'
  | 'classification'
  | 'universeOrder'
  | 'glossary'
  | 'sourceDiagnostics';

export interface AiFeatureToggles {
  recap: boolean;
  pageTranslation: boolean;
  narration: boolean;
  vibeSearch: boolean;
  classification: boolean;
  universeOrder: boolean;
  glossary: boolean;
  sourceDiagnostics: boolean;
}

export interface AiClientSettings {
  workersAiUrl: string;
  apiKey: string;
  targetLang: string;
  features: AiFeatureToggles;
}
