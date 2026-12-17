import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  Bell,
  BellRing,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  CheckSquare,
  Download,
  GitBranch,
  HardDriveDownload,
  Loader2,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { fetchChapterPages, fetchChaptersForManga } from '../api/suwayomi';
import {
  deleteAllOfflineChaptersForManga,
  deleteOfflineChapter,
  deleteOfflineChapters,
  downloadChapterOffline,
  formatDownloadBytes,
  getMangaDownloadSummary,
  getOfflineDownloadsForManga,
  isNativeOfflineDownloadsSupported,
} from '../services/offlineDownloads';
import { normalizeTitle } from '../utils/titleUtils';
import {
  type SpoilerSafeGlossaryResult,
  type UniverseOrderResult,
  getSpoilerSafeGlossary,
  getUniverseOrder,
} from '../services/workersAi';
import { useAiStore } from '../store/aiStore';
import { useLibraryStore } from '../store/libraryStore';
import type { ChapterItem, MangaEntry, ReadingStatus } from '../types/manga';
import { SourceDiagnosticBadge } from './SourceDiagnosticBadge';

const RANGE_CHUNK_SIZE = 50;

const GENERIC_LORE_CHIPS = [
  'Protagonist',
  'Main Antagonist',
  'Primary Faction',
  'Power System',
];

export const BookDetailView: React.FC = () => {
  const selectedMangaId = useLibraryStore((s) => s.selectedMangaId);
  const catalog = useLibraryStore((s) => s.catalog);

  const manga = useMemo(
    () => catalog.find((m) => m.id === selectedMangaId) ?? null,
    [catalog, selectedMangaId]
  );

  if (!manga) return null;

  return <BookDetailContent key={manga.id} manga={manga} />;
};

const BookDetailContent: React.FC<{ manga: MangaEntry }> = ({ manga }) => {
  const catalog = useLibraryStore((s) => s.catalog);
  const progressMap = useLibraryStore((s) => s.progressMap);
  const closeBookDetail = useLibraryStore((s) => s.closeBookDetail);
  const openBookDetail = useLibraryStore((s) => s.openBookDetail);
  const openReader = useLibraryStore((s) => s.openReader);
  const setReadingStatus = useLibraryStore((s) => s.setReadingStatus);
  const toggleInLibrary = useLibraryStore((s) => s.toggleInLibrary);
  const enrichMangaMetadata = useLibraryStore((s) => s.enrichMangaMetadata);
  const loadMangaDetail = useLibraryStore((s) => s.loadMangaDetail);
  const watchlistMap = useLibraryStore((s) => s.watchlistMap);
  const toggleWatchlist = useLibraryStore((s) => s.toggleWatchlist);
  const markWatchlistSeen = useLibraryStore((s) => s.markWatchlistSeen);

  const aiFeatures = useAiStore((s) => s.features);

  const progress = progressMap[manga.id];
  const currentBoundedChapter = Math.max(1, progress?.currentChapterNumber ?? 1);

  const [chaptersState, setChaptersState] = useState<{
    mangaId: string;
    items: ChapterItem[];
  }>({ mangaId: '', items: [] });
  const [sortDesc, setSortDesc] = useState(true);
  const [chapterSearch, setChapterSearch] = useState('');
  const [selectedRangeIndex, setSelectedRangeIndex] = useState(0);
  const [downloadedIds, setDownloadedIds] = useState<Set<string>>(() => {
    const list = getOfflineDownloadsForManga(manga.id);
    return new Set(list.map((d) => d.chapterId));
  });
  const [downloadSummary, setDownloadSummary] = useState<{
    count: number;
    totalBytes: number;
  }>(() => getMangaDownloadSummary(manga.id));
  const [selectMode, setSelectMode] = useState(false);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(
    new Set()
  );
  const [downloadingChapterId, setDownloadingChapterId] = useState<string | null>(
    null
  );
  const [batchDownloadProgress, setBatchDownloadProgress] = useState<{
    currentChapterIdx: number;
    totalChapters: number;
    currentPage: number;
    totalPages: number;
  } | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [checkingBestSource, setCheckingBestSource] = useState(false);
  const [bestSourceResult, setBestSourceResult] = useState<{
    mangaId: string;
    sourceName: string;
    chapterCount: number;
  } | null>(null);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const isNativeOffline = isNativeOfflineDownloadsSupported();
  const isWatched = Boolean(watchlistMap[manga.id]);

  // Universe Reading Order state (/universe-order)
  const universeRequestKey = `${manga.id}:${manga.title}:${manga.author}`;
  const [universeState, setUniverseState] = useState<{
    key: string;
    result: UniverseOrderResult | null;
  }>({ key: '', result: null });
  const [manualUniverseRefreshing, setManualUniverseRefreshing] =
    useState(false);

  // Spoiler-Safe Glossary state (/glossary)
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const [glossaryLoading, setGlossaryLoading] = useState(false);
  const [glossaryResult, setGlossaryResult] =
    useState<SpoilerSafeGlossaryResult | null>(null);

  const refreshOfflineDownloadState = useCallback(() => {
    const list = getOfflineDownloadsForManga(manga.id);
    setDownloadedIds(new Set(list.map((d) => d.chapterId)));
    setDownloadSummary(getMangaDownloadSummary(manga.id));
  }, [manga.id]);

  const reloadChapters = useCallback(() => {
    void loadMangaDetail(manga.id);
    void fetchChaptersForManga(manga).then((loadedChapters) => {
      setChaptersState({ mangaId: manga.id, items: loadedChapters });
      refreshOfflineDownloadState();
    });
  }, [manga, loadMangaDetail, refreshOfflineDownloadState]);

  useEffect(() => {
    let cancelled = false;
    void loadMangaDetail(manga.id);
    void enrichMangaMetadata(manga.id);
    markWatchlistSeen(manga.id);

    void fetchChaptersForManga(manga).then((loadedChapters) => {
      if (cancelled) return;
      setChaptersState({ mangaId: manga.id, items: loadedChapters });
      refreshOfflineDownloadState();
    });

    return () => {
      cancelled = true;
    };
    // Only re-run when switching to a different manga.id; depending on `manga`
    // object reference causes an infinite loop when loadMangaDetail/enrichMangaMetadata
    // updates the catalog entry in Zustand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manga.id]);

  // Load Franchise / Universe Reading Order (/universe-order)
  const fetchUniverseGuide = useCallback(async () => {
    if (!aiFeatures.universeOrder) return;
    setManualUniverseRefreshing(true);
    const res = await getUniverseOrder({
      seriesTitle: manga.title,
      author: manga.author,
    });
    setUniverseState({ key: universeRequestKey, result: res });
    setManualUniverseRefreshing(false);
  }, [aiFeatures.universeOrder, manga.title, manga.author, universeRequestKey]);

  useEffect(() => {
    if (!aiFeatures.universeOrder) return;
    let cancelled = false;
    void getUniverseOrder({
      seriesTitle: manga.title,
      author: manga.author,
    }).then((res) => {
      if (!cancelled) {
        setUniverseState({ key: universeRequestKey, result: res });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [aiFeatures.universeOrder, manga.title, manga.author, universeRequestKey]);

  const universeOrder =
    universeState.key === universeRequestKey ? universeState.result : null;
  const universeLoading =
    aiFeatures.universeOrder &&
    (universeState.key !== universeRequestKey || manualUniverseRefreshing);

  const runGlossaryLookup = async (termOverride?: string) => {
    const term = (termOverride ?? glossaryQuery).trim();
    if (!term) return;
    if (termOverride) setGlossaryQuery(termOverride);

    setGlossaryLoading(true);
    const res = await getSpoilerSafeGlossary({
      seriesTitle: manga.title,
      currentChapter: currentBoundedChapter,
      queryTerm: term,
    });
    setGlossaryResult(res);
    setGlossaryLoading(false);
  };

  const suggestedGlossaryChips = useMemo(() => {
    const genreTags = manga.genres.slice(0, 2);
    return Array.from(new Set([...genreTags, ...GENERIC_LORE_CHIPS])).slice(
      0,
      4
    );
  }, [manga.genres]);

  const chapters =
    manga.chapters && manga.chapters.length > 0
      ? manga.chapters
      : chaptersState.items;
  const loadingChapters =
    chaptersState.mangaId !== manga.id &&
    (!manga.chapters || manga.chapters.length === 0);

  const sortedChapters = useMemo(() => {
    const copy = chapters.slice();
    copy.sort((a, b) => (sortDesc ? b.number - a.number : a.number - b.number));
    return copy;
  }, [chapters, sortDesc]);

  const chapterRanges = useMemo(() => {
    if (sortedChapters.length === 0) return [];
    const total = sortedChapters.length;
    const chunks: Array<{ label: string; startIdx: number; endIdx: number }> =
      [];
    for (let i = 0; i < total; i += RANGE_CHUNK_SIZE) {
      const slice = sortedChapters.slice(i, i + RANGE_CHUNK_SIZE);
      const firstNum = slice[0].number;
      const lastNum = slice[slice.length - 1].number;
      chunks.push({
        label:
          firstNum === lastNum
            ? `${firstNum}`
            : `${Math.min(firstNum, lastNum)}-${Math.max(firstNum, lastNum)}`,
        startIdx: i,
        endIdx: i + RANGE_CHUNK_SIZE,
      });
    }
    return chunks;
  }, [sortedChapters]);

  const displayedChapters = useMemo(() => {
    const q = chapterSearch.trim();
    if (q) {
      return sortedChapters.filter(
        (ch) =>
          String(ch.number).includes(q) ||
          ch.title.toLowerCase().includes(q.toLowerCase())
      );
    }
    const activeRange = chapterRanges[selectedRangeIndex];
    if (!activeRange) return sortedChapters;
    return sortedChapters.slice(activeRange.startIdx, activeRange.endIdx);
  }, [sortedChapters, chapterSearch, chapterRanges, selectedRangeIndex]);

  const inLibrary = Boolean(
    progress && progress.inLibrary && progress.readingStatus !== 'None'
  );
  const currentReadingStatus: ReadingStatus =
    progress?.readingStatus && progress.readingStatus !== 'None'
      ? progress.readingStatus
      : 'None';

  const handleDownloadSingleChapter = async (ch: ChapterItem) => {
    if (downloadedIds.has(ch.id) || downloadingChapterId || batchDownloadProgress) {
      return;
    }
    setDownloadError(null);
    setDownloadingChapterId(ch.id);
    try {
      const pages = await fetchChapterPages(manga, ch);
      if (pages.length === 0) {
        setDownloadError(`No pages returned for ${ch.title}`);
        return;
      }
      await downloadChapterOffline({
        manga,
        chapter: ch,
        pageUrls: pages,
      });
      refreshOfflineDownloadState();
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : `Failed to download ${ch.title}`
      );
    } finally {
      setDownloadingChapterId(null);
    }
  };

  const handleDeleteSingleChapter = async (chapterId: string) => {
    await deleteOfflineChapter(chapterId);
    refreshOfflineDownloadState();
  };

  const toggleChapterSelection = (chapterId: string) => {
    setSelectedChapterIds((prev) => {
      const next = new Set(prev);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const selectNextUnread = (count: number) => {
    const asc = chapters.slice().sort((a, b) => a.number - b.number);
    const currentNum = progress?.currentChapterNumber ?? 0;
    const unread = asc.filter(
      (c) => !c.read && c.number >= currentNum
    );
    const pool = unread.length > 0 ? unread : asc.filter((c) => !c.read);
    const picked = pool.slice(0, count).map((c) => c.id);
    setSelectedChapterIds(new Set(picked));
  };

  const handleDownloadSelected = async () => {
    if (batchDownloadProgress || selectedChapterIds.size === 0) return;
    const targets = chapters
      .filter((c) => selectedChapterIds.has(c.id) && !downloadedIds.has(c.id))
      .sort((a, b) => a.number - b.number);

    if (targets.length === 0) return;
    setDownloadError(null);

    for (let i = 0; i < targets.length; i++) {
      const ch = targets[i];
      setDownloadingChapterId(ch.id);
      setBatchDownloadProgress({
        currentChapterIdx: i + 1,
        totalChapters: targets.length,
        currentPage: 0,
        totalPages: ch.pageCount || 1,
      });

      try {
        const pages = await fetchChapterPages(manga, ch);
        if (pages.length === 0) continue;
        await downloadChapterOffline({
          manga,
          chapter: ch,
          pageUrls: pages,
          onPageProgress: (pageIdx, totalPages) => {
            setBatchDownloadProgress({
              currentChapterIdx: i + 1,
              totalChapters: targets.length,
              currentPage: pageIdx,
              totalPages,
            });
          },
        });
        refreshOfflineDownloadState();
      } catch (err) {
        setDownloadError(
          err instanceof Error ? err.message : `Failed on ${ch.title}`
        );
      }
    }

    setDownloadingChapterId(null);
    setBatchDownloadProgress(null);
    setSelectedChapterIds(new Set());
    setSelectMode(false);
  };

  const handleDeleteSelected = async () => {
    if (selectedChapterIds.size === 0) return;
    await deleteOfflineChapters(Array.from(selectedChapterIds));
    refreshOfflineDownloadState();
    setSelectedChapterIds(new Set());
    setSelectMode(false);
  };

  const handleDeleteAllDownloads = async () => {
    await deleteAllOfflineChaptersForManga(manga.id);
    refreshOfflineDownloadState();
  };

  const selectedDownloadableCount = useMemo(
    () =>
      Array.from(selectedChapterIds).filter((id) => !downloadedIds.has(id))
        .length,
    [selectedChapterIds, downloadedIds]
  );
  const selectedDeletableCount = useMemo(
    () =>
      Array.from(selectedChapterIds).filter((id) => downloadedIds.has(id))
        .length,
    [selectedChapterIds, downloadedIds]
  );

  return (
    <div
      className="fixed inset-0 z-40 overflow-y-auto theme-transition yomi-safe-bottom"
      style={{ backgroundColor: 'var(--bg-primary)' }}
    >
      {/* Sticky Top Back Navigation Bar */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between px-4 min-h-14 yomi-safe-top border-b backdrop-blur-xl"
        style={{
          backgroundColor: 'var(--nav-bg)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <button
          type="button"
          onClick={closeBookDetail}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold hover:opacity-80"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>Back</span>
        </button>

        <div className="text-xs sm:text-sm font-bold truncate max-w-[55%]">
          {manga.title}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleWatchlist(manga.id)}
            aria-label={isWatched ? 'Remove from Watchlist' : 'Watch for new chapters'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition"
            style={{
              backgroundColor: isWatched ? 'var(--accent-soft)' : 'transparent',
              borderColor: isWatched
                ? 'var(--accent-primary)'
                : 'var(--border-subtle)',
              color: isWatched ? 'var(--accent-primary)' : 'var(--text-primary)',
            }}
          >
            {isWatched ? (
              <BellRing className="w-3.5 h-3.5" />
            ) : (
              <Bell className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {isWatched ? 'Watching' : 'Notify'}
            </span>
          </button>

          <button
            type="button"
            disabled={checkingBestSource}
            onClick={async () => {
              setCheckingBestSource(true);
              const targetKey = normalizeTitle(manga.title);
              const candidates = catalog.filter(
                (m) => normalizeTitle(m.title) === targetKey
              );
              const pool = candidates.length > 0 ? candidates : [manga];
              let best: {
                mangaId: string;
                sourceName: string;
                chapterCount: number;
              } | null = null;
              await Promise.allSettled(
                pool.map(async (c) => {
                  const list = await fetchChaptersForManga(c);
                  const count = list.length || c.totalChapters || 0;
                  if (!best || count > best.chapterCount) {
                    best = {
                      mangaId: c.id,
                      sourceName: c.sourceName,
                      chapterCount: count,
                    };
                  }
                })
              );
              setBestSourceResult(best);
              setCheckingBestSource(false);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition disabled:opacity-50"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${checkingBestSource ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">
              {checkingBestSource ? 'Checking...' : 'Best Source'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleInLibrary(manga.id)}
            aria-label={inLibrary ? 'Remove from library' : 'Add to library'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition"
            style={{
              backgroundColor: inLibrary ? 'var(--accent-soft)' : 'transparent',
              borderColor: inLibrary
                ? 'var(--accent-primary)'
                : 'var(--border-subtle)',
              color: inLibrary ? 'var(--accent-primary)' : 'var(--text-primary)',
            }}
          >
          {inLibrary ? (
            <>
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Saved</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </>
          )}
          </button>
        </div>
      </header>

      {bestSourceResult && (
        <div className="max-w-4xl mx-auto px-4 pt-3">
          <div
            className="yomi-card rounded-xl px-3.5 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderColor: 'var(--accent-primary)' }}
          >
            <span>
              Best source: <strong>{bestSourceResult.sourceName}</strong> (
              {bestSourceResult.chapterCount} chapters)
            </span>
            {bestSourceResult.mangaId !== manga.id ? (
              <button
                type="button"
                onClick={() => {
                  setBestSourceResult(null);
                  openBookDetail(bestSourceResult.mangaId);
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Switch Source
              </button>
            ) : (
              <span className="text-[11px] font-bold text-emerald-400">
                Already on best source
              </span>
            )}
          </div>
        </div>
      )}

      {/* Visual Hero Header with Softly Blurred Backdrop */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <img
            src={manga.bannerUrl || manga.coverUrl}
            alt=""
            className="w-full h-full object-cover blur-xl scale-110 opacity-40"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(10,11,16,0.25) 0%, var(--bg-primary) 100%)',
            }}
          />
        </div>

        <div className="relative max-w-4xl mx-auto px-4 pt-6 pb-6">
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            {/* Elevated Front Cover Card */}
            <div className="w-36 sm:w-44 aspect-[3/4] rounded-2xl overflow-hidden shadow-2xl border border-white/15 shrink-0 mx-auto sm:mx-0">
              <img
                src={manga.coverUrl}
                alt={manga.title}
                className="w-full h-full object-cover"
              />
            </div>

            {/* Metadata Block */}
            <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider text-white"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    {manga.format}
                  </span>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {manga.status}
                  </span>
                  {manga.rating > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {manga.rating.toFixed(1)} / 10
                      <span
                        className="text-[10px] font-medium ml-0.5"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        ({manga.ratingSource || 'AniList'})
                      </span>
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                  {manga.title}
                </h1>
                <p
                  className="text-xs sm:text-sm font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {manga.nativeTitle} • {manga.author}
                  {manga.artist && manga.artist !== manga.author
                    ? ` / ${manga.artist}`
                    : ''}
                </p>
              </div>

              {/* Dynamic Genre Badges */}
              <div className="flex flex-wrap justify-center sm:justify-start gap-1.5">
                {manga.genres.map((genre) => (
                  <span
                    key={genre}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {genre}
                  </span>
                ))}
              </div>

              <div className="max-w-2xl space-y-1">
                <p
                  className={`text-xs sm:text-sm leading-relaxed ${
                    synopsisExpanded ? '' : 'line-clamp-4'
                  }`}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {manga.synopsis}
                </p>
                {manga.synopsis.length > 220 && (
                  <button
                    type="button"
                    onClick={() => setSynopsisExpanded((v) => !v)}
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    {synopsisExpanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </div>

              {/* Compact Reading Status Dropdown + Primary Read CTA */}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openReader(manga.id)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold text-white shadow-lg transition active:scale-95"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    boxShadow: '0 6px 18px var(--accent-glow)',
                  }}
                >
                  <Play className="w-4 h-4 fill-current" />
                  {progress && progress.currentChapterNumber > 1
                    ? `Resume Ch. ${progress.currentChapterNumber}`
                    : 'Start Reading Ch. 1'}
                </button>

                <label className="sr-only" htmlFor="reading-status-select">
                  Reading Status
                </label>
                <select
                  id="reading-status-select"
                  value={currentReadingStatus}
                  onChange={(e) =>
                    setReadingStatus(
                      manga.id,
                      e.target.value as ReadingStatus
                    )
                  }
                  className="px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="None">Add to List...</option>
                  <option value="Reading">Reading</option>
                  <option value="Plan to Read">Plan to Read</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workers AI Universe Reading Order & Spoiler-Safe Glossary Section */}
      {(aiFeatures.universeOrder || aiFeatures.glossary) && (
        <section className="max-w-4xl mx-auto px-4 pb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Franchise / Universe Reading-Order Card (/universe-order) */}
          {aiFeatures.universeOrder && (
            <div className="yomi-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <GitBranch
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--accent-primary)' }}
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold truncate">
                      {universeOrder?.universeName ||
                        'Franchise & Universe Order'}
                    </h2>
                    <p
                      className="text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Chronological &amp; spin-off continuity guide (/universe-order)
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void fetchUniverseGuide()}
                  disabled={universeLoading}
                  title="Refresh universe order"
                  className="p-1.5 rounded-lg border shrink-0 disabled:opacity-50"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${universeLoading ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {universeLoading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs">
                  <Loader2
                    className="w-4 h-4 animate-spin"
                    style={{ color: 'var(--accent-primary)' }}
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Mapping author &amp; franchise continuity...
                  </span>
                </div>
              ) : universeOrder ? (
                <div className="space-y-2.5">
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {universeOrder.summary}
                  </p>

                  <div className="space-y-1.5">
                    {universeOrder.entries.map((entry) => {
                      const catalogMatch = !entry.isCurrent
                        ? catalog.find(
                            (c) =>
                              c.id !== manga.id &&
                              (entry.title
                                .toLowerCase()
                                .includes(c.title.toLowerCase()) ||
                                c.title
                                  .toLowerCase()
                                  .includes(entry.title.toLowerCase()))
                          )
                        : undefined;

                      return (
                        <div
                          key={`${entry.order}-${entry.title}`}
                          className="rounded-xl px-3 py-2 border flex items-start justify-between gap-2.5"
                          style={{
                            backgroundColor: entry.isCurrent
                              ? 'var(--accent-soft)'
                              : 'var(--bg-primary)',
                            borderColor: entry.isCurrent
                              ? 'var(--accent-primary)'
                              : 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className="w-5 h-5 rounded-full text-[10px] font-extrabold flex items-center justify-center shrink-0 mt-0.5 text-white"
                              style={{
                                backgroundColor: entry.isCurrent
                                  ? 'var(--accent-primary)'
                                  : 'rgba(148, 163, 184, 0.35)',
                              }}
                            >
                              {entry.order}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold">
                                  {entry.title}
                                </span>
                                <span
                                  className="px-1.5 py-0.2 rounded text-[10px] font-semibold border"
                                  style={{
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {entry.relation}
                                </span>
                              </div>
                              {entry.note && (
                                <p
                                  className="text-[11px] mt-0.5 leading-snug"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {entry.note}
                                </p>
                              )}
                            </div>
                          </div>

                          {catalogMatch && (
                            <button
                              type="button"
                              onClick={() => openBookDetail(catalogMatch.id)}
                              className="px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 text-white"
                              style={{
                                backgroundColor: 'var(--accent-primary)',
                              }}
                            >
                              Open
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {universeOrder.statusNote && (
                    <div
                      className="text-[10px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {universeOrder.statusNote}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* 2. Chapter-Bounded Character / Faction Glossary (/glossary) */}
          {aiFeatures.glossary && (
            <div className="yomi-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--accent-primary)' }}
                  />
                  <div>
                    <h2 className="text-sm font-bold">
                      Spoiler-Safe Lore Glossary
                    </h2>
                    <p
                      className="text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Never reveals events past your checkpoint (/glossary)
                    </p>
                  </div>
                </div>

                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  <ShieldCheck className="w-3 h-3" />
                  ≤ Ch. {currentBoundedChapter}
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runGlossaryLookup();
                }}
                className="flex items-center gap-1.5"
              >
                <div
                  className="flex items-center gap-2 flex-1 px-3 py-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Search
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={glossaryQuery}
                    onChange={(e) => setGlossaryQuery(e.target.value)}
                    placeholder="Character, faction, blade, skill..."
                    className="w-full bg-transparent text-xs focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {glossaryQuery && (
                    <button
                      type="button"
                      aria-label="Clear glossary query"
                      onClick={() => {
                        setGlossaryQuery('');
                        setGlossaryResult(null);
                      }}
                    >
                      <X
                        className="w-3.5 h-3.5"
                        style={{ color: 'var(--text-muted)' }}
                      />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={glossaryLoading || !glossaryQuery.trim()}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white shrink-0 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {glossaryLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    'Lookup'
                  )}
                </button>
              </form>

              {/* Quick-tap Character & Faction Chips */}
              <div className="flex flex-wrap gap-1.5">
                {suggestedGlossaryChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void runGlossaryLookup(chip)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {glossaryResult ? (
                <div
                  className="rounded-xl p-3 border space-y-2"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div>
                      <div className="text-xs font-extrabold">
                        {glossaryResult.queryTerm}
                      </div>
                      <div
                        className="text-[11px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {glossaryResult.shortRole}
                      </div>
                    </div>
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      {glossaryResult.category}
                    </span>
                  </div>

                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {glossaryResult.definition}
                  </p>

                  {glossaryResult.knownFacts.length > 0 && (
                    <ul
                      className="space-y-1 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {glossaryResult.knownFacts.map((fact, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <Sparkles
                            className="w-3 h-3 mt-0.5 shrink-0"
                            style={{ color: 'var(--accent-primary)' }}
                          />
                          <span>{fact}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div
                    className="text-[10px] pt-1 border-t flex flex-wrap items-center justify-between gap-1"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span>{glossaryResult.spoilerShieldNote}</span>
                    {glossaryResult.statusNote && (
                      <span>{glossaryResult.statusNote}</span>
                    )}
                  </div>
                </div>
              ) : (
                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Tap a character or faction above (or type any term) to get a
                  recall card strictly capped at Chapter {currentBoundedChapter}.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Chapters Section */}
      <section className="max-w-4xl mx-auto px-4 pb-16 space-y-4">
        {/* Source Diagnostics Badge for this series' source if an error occurred */}
        <SourceDiagnosticBadge
          sourceName={manga.sourceName}
          onRetry={reloadChapters}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold">
              Chapters ({chapters.length || manga.totalChapters})
            </h2>
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              • {manga.sourceName}
            </span>
          </div>

          {/* Fast Number-Based Search + Sort Toggle */}
          <div className="flex items-center gap-2">
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl border flex-1 sm:w-44"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Search
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="text"
                inputMode="numeric"
                value={chapterSearch}
                onChange={(e) => setChapterSearch(e.target.value)}
                placeholder="Jump to Ch. #"
                className="w-full bg-transparent text-xs focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              {chapterSearch && (
                <button
                  type="button"
                  aria-label="Clear chapter search"
                  onClick={() => setChapterSearch('')}
                >
                  <X
                    className="w-3.5 h-3.5"
                    style={{ color: 'var(--text-muted)' }}
                  />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedChapterIds(new Set());
              }}
              className="yomi-card inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
              style={
                selectMode
                  ? {
                      borderColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary)',
                    }
                  : undefined
              }
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {selectMode ? 'Done' : 'Select Chapters'}
            </button>

            <button
              type="button"
              onClick={() => setSortDesc((v) => !v)}
              className="yomi-card inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0"
            >
              <ArrowDownUp className="w-3.5 h-3.5" />
              {sortDesc ? 'Newest' : 'Oldest'}
            </button>
          </div>
        </div>

        {/* Manga-level Downloaded Summary + Web Fallback Note */}
        {(downloadSummary.count > 0 || !isNativeOffline) && (
          <div className="yomi-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <HardDriveDownload
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--accent-primary)' }}
              />
              {downloadSummary.count > 0 ? (
                <span className="font-semibold">
                  {downloadSummary.count} downloaded ·{' '}
                  {formatDownloadBytes(downloadSummary.totalBytes)}
                </span>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>
                  Offline downloads work best in the Android app.
                </span>
              )}
            </div>

            {downloadSummary.count > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteAllDownloads()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-400 border border-rose-500/30 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3 h-3" />
                Delete All Downloads
              </button>
            )}
          </div>
        )}

        {/* Select Chapters Quick Action Bar */}
        {selectMode && (
          <div className="yomi-card rounded-2xl p-3 space-y-2.5 border">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => selectNextUnread(5)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-primary)',
                }}
              >
                Select Next 5 Unread
              </button>
              <button
                type="button"
                onClick={() => selectNextUnread(10)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-primary)',
                }}
              >
                Select Next 10 Unread
              </button>
              <button
                type="button"
                onClick={() => setSelectedChapterIds(new Set())}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                Clear
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  selectedDownloadableCount === 0 || Boolean(batchDownloadProgress)
                }
                onClick={() => void handleDownloadSelected()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-45"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {batchDownloadProgress ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Downloading {batchDownloadProgress.currentChapterIdx}/
                    {batchDownloadProgress.totalChapters} — Page{' '}
                    {batchDownloadProgress.currentPage}/
                    {batchDownloadProgress.totalPages}
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    Download Selected ({selectedDownloadableCount})
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={
                  selectedDeletableCount === 0 || Boolean(batchDownloadProgress)
                }
                onClick={() => void handleDeleteSelected()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 border border-rose-500/30 disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected ({selectedDeletableCount})
              </button>
            </div>
          </div>
        )}

        {downloadError && (
          <div className="rounded-xl px-3 py-2 text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30">
            {downloadError}
          </div>
        )}

        {/* Chapter Range Pagination Tabs (e.g. 1-50, 51-100) */}
        {!chapterSearch && chapterRanges.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {chapterRanges.map((range, idx) => {
              const active = idx === selectedRangeIndex;
              return (
                <button
                  key={range.label}
                  type="button"
                  onClick={() => setSelectedRangeIndex(idx)}
                  className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition"
                  style={{
                    backgroundColor: active
                      ? 'var(--accent-primary)'
                      : 'var(--bg-card)',
                    borderColor: active
                      ? 'var(--accent-primary)'
                      : 'var(--border-subtle)',
                    color: active ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  {range.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Chapter List */}
        {loadingChapters ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="yomi-card h-14 rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : displayedChapters.length === 0 ? (
          <div className="yomi-card rounded-2xl p-8 text-center space-y-3">
            <p className="text-sm font-bold">No chapters returned by source</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Tap Retry to re-fetch live chapters from {manga.sourceName}.
            </p>
            <button
              type="button"
              onClick={reloadChapters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Chapter Fetch
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {displayedChapters.map((ch) => {
              const isCurrent = progress?.currentChapterNumber === ch.number;
              const isDownloaded = downloadedIds.has(ch.id);
              const isDownloading = downloadingChapterId === ch.id;
              const isSelected = selectedChapterIds.has(ch.id);

              return (
                <div
                  key={ch.id}
                  className="yomi-card rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                  style={{
                    borderColor: isSelected
                      ? 'var(--accent-primary)'
                      : isCurrent
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                  }}
                >
                  {selectMode && (
                    <button
                      type="button"
                      aria-label={`Select ${ch.title}`}
                      onClick={() => toggleChapterSelection(ch.id)}
                      className="p-1 rounded-lg shrink-0"
                      style={{
                        color: isSelected
                          ? 'var(--accent-primary)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      selectMode
                        ? toggleChapterSelection(ch.id)
                        : openReader(manga.id, ch.number)
                    }
                    className="flex-1 min-w-0 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-bold truncate">
                        {ch.title}
                      </span>
                      {isCurrent && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          Current
                        </span>
                      )}
                      {isDownloaded && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400">
                          <Check className="w-2.5 h-2.5" />
                          Offline Ready
                        </span>
                      )}
                    </div>
                    <div
                      className="text-[11px] mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {new Date(ch.uploadedAt).toLocaleDateString()} •{' '}
                      {ch.pageCount} pages
                    </div>
                  </button>

                  {isDownloaded ? (
                    <button
                      type="button"
                      aria-label={`Delete offline download for ${ch.title}`}
                      onClick={() => void handleDeleteSingleChapter(ch.id)}
                      className="p-2 rounded-lg border transition shrink-0 text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Download ${ch.title} offline`}
                      disabled={isDownloading || Boolean(batchDownloadProgress)}
                      onClick={() => void handleDownloadSingleChapter(ch)}
                      className="p-2 rounded-lg border transition shrink-0 disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: isDownloading
                          ? 'var(--accent-primary)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {isDownloading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
