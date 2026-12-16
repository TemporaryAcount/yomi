import type { MangaEntry } from '../types/manga';

export interface EnrichedMetadata {
  anilistId?: number;
  malId?: number;
  englishTitle?: string;
  nativeTitle?: string;
  rating: number;
  ratingSource: 'AniList' | 'MAL' | 'Local';
  bannerUrl?: string;
  coverUrl?: string;
  synopsis?: string;
  genres?: string[];
  totalChapters?: number;
}

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const JIKAN_ENDPOINT = 'https://api.jikan.moe/v4/manga';
const META_CACHE_PREFIX = 'yomi_meta_v1_';

const memoryCache = new Map<string, EnrichedMetadata>();

function stripHtml(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .trim();
}

function readCachedMetadata(key: string): EnrichedMetadata | null {
  const inMem = memoryCache.get(key);
  if (inMem) return inMem;
  try {
    const raw = window.localStorage.getItem(`${META_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EnrichedMetadata;
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedMetadata(key: string, value: EnrichedMetadata): void {
  memoryCache.set(key, value);
  try {
    window.localStorage.setItem(
      `${META_CACHE_PREFIX}${key}`,
      JSON.stringify(value)
    );
  } catch {
    // Ignore storage limits
  }
}

interface AniListResponse {
  data?: {
    Media?: {
      id: number;
      idMal?: number;
      averageScore?: number | null;
      bannerImage?: string | null;
      coverImage?: {
        extraLarge?: string | null;
        large?: string | null;
      };
      title?: {
        english?: string | null;
        romaji?: string | null;
        native?: string | null;
      };
      description?: string | null;
      genres?: string[] | null;
      chapters?: number | null;
    } | null;
  };
}

async function queryAniList(title: string): Promise<EnrichedMetadata | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);

  try {
    const query = `
      query ($search: String) {
        Media(search: $search, type: MANGA, sort: POPULARITY_DESC) {
          id
          idMal
          averageScore
          bannerImage
          coverImage {
            extraLarge
            large
          }
          title {
            english
            romaji
            native
          }
          description(asHtml: false)
          genres
          chapters
        }
      }
    `;

    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables: { search: title } }),
      signal: controller.signal,
    });

    if (!res.ok) return null;
    const json = (await res.json()) as AniListResponse;
    const media = json.data?.Media;
    if (!media) return null;

    const scoreOutOfTen =
      typeof media.averageScore === 'number' && media.averageScore > 0
        ? Number((media.averageScore / 10).toFixed(1))
        : null;

    if (scoreOutOfTen === null) {
      return null;
    }

    return {
      anilistId: media.id,
      malId: media.idMal ?? undefined,
      englishTitle: media.title?.english || media.title?.romaji || undefined,
      nativeTitle: media.title?.native || undefined,
      rating: scoreOutOfTen,
      ratingSource: 'AniList',
      bannerUrl: media.bannerImage || undefined,
      coverUrl:
        media.coverImage?.extraLarge || media.coverImage?.large || undefined,
      synopsis: stripHtml(media.description),
      genres:
        media.genres && media.genres.length > 0 ? media.genres : undefined,
      totalChapters: media.chapters || undefined,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

interface JikanSearchResponse {
  data?: Array<{
    mal_id: number;
    title?: string;
    title_english?: string;
    title_japanese?: string;
    score?: number | null;
    synopsis?: string;
    chapters?: number | null;
    genres?: Array<{ name: string }>;
    images?: {
      jpg?: {
        large_image_url?: string;
        image_url?: string;
      };
    };
  }>;
}

async function queryJikanFallback(
  title: string
): Promise<EnrichedMetadata | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);

  try {
    const url = `${JIKAN_ENDPOINT}?q=${encodeURIComponent(title)}&limit=1&sfw=false`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as JikanSearchResponse;
    const item = json.data?.[0];
    if (!item || typeof item.score !== 'number') return null;

    return {
      malId: item.mal_id,
      englishTitle: item.title_english || item.title || undefined,
      nativeTitle: item.title_japanese || undefined,
      rating: Number(item.score.toFixed(1)),
      ratingSource: 'MAL',
      coverUrl:
        item.images?.jpg?.large_image_url ||
        item.images?.jpg?.image_url ||
        undefined,
      synopsis: item.synopsis || undefined,
      genres: item.genres?.map((g) => g.name).filter(Boolean),
      totalChapters: item.chapters || undefined,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetches community metadata from AniList GraphQL first, automatically
 * falling back to Jikan (MyAnimeList) if AniList is unavailable or unrated.
 */
export async function fetchEnrichedMetadata(
  manga: MangaEntry
): Promise<EnrichedMetadata> {
  const cached = readCachedMetadata(manga.id);
  if (cached) return cached;

  const aniListData = await queryAniList(manga.title);
  if (aniListData) {
    writeCachedMetadata(manga.id, aniListData);
    return aniListData;
  }

  const jikanData = await queryJikanFallback(manga.title);
  if (jikanData) {
    writeCachedMetadata(manga.id, jikanData);
    return jikanData;
  }

  return {
    rating: manga.rating,
    ratingSource: manga.ratingSource || 'Local',
    englishTitle: manga.title,
    nativeTitle: manga.nativeTitle,
    bannerUrl: manga.bannerUrl,
    coverUrl: manga.coverUrl,
    synopsis: manga.synopsis,
    genres: manga.genres,
    totalChapters: manga.totalChapters,
  };
}
