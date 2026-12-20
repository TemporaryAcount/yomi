import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Tags,
  WifiOff,
  X,
} from 'lucide-react';
import { MangaCard } from '../components/MangaCard';
import { SourceDiagnosticBadge } from '../components/SourceDiagnosticBadge';
import { SpotlightCarousel } from '../components/SpotlightCarousel';
import {
  type ClassifySeriesResult,
  type VibeSearchResult,
  classifySeries,
  searchByVibe,
} from '../services/workersAi';
import { useAiStore } from '../store/aiStore';
import { useLibraryStore } from '../store/libraryStore';
import type { MangaEntry, MediaFormat, SeriesStatus } from '../types/manga';
import { deduplicateMangaByTitle } from '../utils/titleUtils';

type CatalogTab = 'popular' | 'latest';

let savedDiscoverScrollY = 0;
let savedDiscoverState: {
  activeFeedTab: CatalogTab;
  searchQuery: string;
  currentPageNum: number;
  selectedGenre: string;
  selectedFormat: 'All' | 'Manga' | 'Manhwa/Manhua';
  selectedStatus: 'All' | SeriesStatus;
  selectedSource: string;
  sortOrder: 'mixed' | 'random' | 'source';
} | null = null;

const VIBE_PROMPT_PRESETS = [
  'Ruthless protagonist leveling up an army of shadows',
  'Cozy reflective fantasy journey after defeating the Demon King',
  'Chaotic occult comedy with ghosts, aliens, and high-speed action',
  'Philosophical samurai swordsmanship & inner enlightenment',
];

export const DiscoverPage: React.FC = () => {
  const catalog = useLibraryStore((s) => s.catalog);
  const sources = useLibraryStore((s) => s.sources);
  const selectedSourceId = useLibraryStore((s) => s.selectedSourceId);
  const discoverLoading = useLibraryStore((s) => s.discoverLoading);
  const discoverHasNextPage = useLibraryStore((s) => s.discoverHasNextPage);
  const discoverError = useLibraryStore((s) => s.discoverError);
  const backendStatus = useLibraryStore((s) => s.backendStatus);
  const progressMap = useLibraryStore((s) => s.progressMap);
  const vaultEnabled = useLibraryStore((s) => s.vaultEnabled);
  const vaultUnlocked = useLibraryStore((s) => s.vaultUnlocked);
  const englishOnlySources = useLibraryStore((s) => s.englishOnlySources);
  const openReader = useLibraryStore((s) => s.openReader);
  const openBookDetail = useLibraryStore((s) => s.openBookDetail);
  const setReadingStatus = useLibraryStore((s) => s.setReadingStatus);
  const setActiveTab = useLibraryStore((s) => s.setActiveTab);
  const loadDiscoverFeed = useLibraryStore((s) => s.loadDiscoverFeed);
  const checkBackendAndAutoSync = useLibraryStore(
    (s) => s.checkBackendAndAutoSync
  );
  const applyMangaClassification = useLibraryStore(
    (s) => s.applyMangaClassification
  );

  const aiFeatures = useAiStore((s) => s.features);

  const [activeFeedTab, setActiveFeedTab] = useState<CatalogTab>(
    savedDiscoverState?.activeFeedTab ?? 'popular'
  );
  const [searchMode, setSearchMode] = useState<'standard' | 'vibe'>('standard');
  const [searchQuery, setSearchQuery] = useState(
    savedDiscoverState?.searchQuery ?? ''
  );
  const [currentPageNum, setCurrentPageNum] = useState(
    savedDiscoverState?.currentPageNum ?? 1
  );
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  // Vibe Search state (/vibe-search)
  const [vibePrompt, setVibePrompt] = useState('');
  const [vibeLoading, setVibeLoading] = useState(false);
  const [vibeResult, setVibeResult] = useState<VibeSearchResult | null>(null);

  // Metadata / Tag / 18+ Classifier state (/classify)
  const [classifierOpen, setClassifierOpen] = useState(false);
  const [classifyTargetId, setClassifyTargetId] = useState<string>(
    catalog[0]?.id ?? 'custom'
  );
  const [classifyTitle, setClassifyTitle] = useState(catalog[0]?.title ?? '');
  const [classifyDesc, setClassifyDesc] = useState(catalog[0]?.synopsis ?? '');
  const [classifyTagsText, setClassifyTagsText] = useState(
    (catalog[0]?.genres ?? []).join(', ')
  );
  const [classifying, setClassifying] = useState(false);
  const [classifyResult, setClassifyResult] =
    useState<ClassifySeriesResult | null>(null);
  const [appliedClassifyToast, setAppliedClassifyToast] = useState(false);

  const [selectedGenre, setSelectedGenre] = useState<string>(
    savedDiscoverState?.selectedGenre ?? 'All'
  );
  const [selectedFormat, setSelectedFormat] = useState<
    'All' | 'Manga' | 'Manhwa/Manhua'
  >(savedDiscoverState?.selectedFormat ?? 'All');
  const [selectedStatus, setSelectedStatus] = useState<'All' | SeriesStatus>(
    savedDiscoverState?.selectedStatus ?? 'All'
  );
  const [selectedSource, setSelectedSource] = useState<string>(
    savedDiscoverState?.selectedSource ?? 'All'
  );
  const [sortOrder, setSortOrder] = useState<'mixed' | 'random' | 'source'>(
    savedDiscoverState?.sortOrder ?? 'mixed'
  );

  useEffect(() => {
    if (savedDiscoverScrollY > 0) {
      const targetY = savedDiscoverScrollY;
      const raf = requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, []);

  const handleOpenManga = (id: string) => {
    savedDiscoverScrollY = window.scrollY;
    savedDiscoverState = {
      activeFeedTab,
      searchQuery,
      currentPageNum,
      selectedGenre,
      selectedFormat,
      selectedStatus,
      selectedSource,
      sortOrder,
    };
    openBookDetail(id);
  };
  const [shuffleSeed, setShuffleSeed] = useState<number>(1);

  const visibleSources = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    const nsfwFiltered = allowNsfw
      ? sources
      : sources.filter((s) => !s.isNsfw && s.contentWarning !== 'NSFW');
    return englishOnlySources
      ? nsfwFiltered.filter((s) => s.lang?.toLowerCase() === 'en')
      : nsfwFiltered;
  }, [sources, vaultEnabled, vaultUnlocked, englishOnlySources]);

  const activeSource = useMemo(
    () =>
      selectedSourceId
        ? visibleSources.find((s) => s.id === selectedSourceId) ?? null
        : null,
    [visibleSources, selectedSourceId]
  );

  const visibleCatalog = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    return allowNsfw ? catalog : catalog.filter((m) => !m.isNsfw);
  }, [catalog, vaultEnabled, vaultUnlocked]);

  const handleSwitchFeedTab = (tab: CatalogTab) => {
    setActiveFeedTab(tab);
    setCurrentPageNum(1);
    void loadDiscoverFeed({
      sourceId: activeSource?.id ?? undefined,
      type: tab === 'popular' ? 'POPULAR' : 'LATEST',
      page: 1,
    });
  };

  const handleLiveSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setCurrentPageNum(1);
    if (!q) {
      void loadDiscoverFeed({
        sourceId: activeSource?.id ?? undefined,
        type: activeFeedTab === 'popular' ? 'POPULAR' : 'LATEST',
        page: 1,
      });
      return;
    }
    void loadDiscoverFeed({
      sourceId: activeSource?.id ?? undefined,
      type: 'SEARCH',
      page: 1,
      query: q,
    });
  };

  const handleLoadMore = () => {
    const nextPage = currentPageNum + 1;
    setCurrentPageNum(nextPage);
    const q = searchQuery.trim();
    void loadDiscoverFeed({
      sourceId: activeSource?.id ?? undefined,
      type: q
        ? 'SEARCH'
        : activeFeedTab === 'popular'
          ? 'POPULAR'
          : 'LATEST',
      page: nextPage,
      query: q || undefined,
      append: true,
    });
  };

  const discoverSpotlightEntries = useMemo(() => {
    const unreadOrTrending = visibleCatalog
      .filter((m) => {
        const p = progressMap[m.id];
        return !p || !p.inLibrary || p.readingStatus === 'Plan to Read';
      })
      .sort((a, b) => (b.trendingScore ?? 0) - (a.trendingScore ?? 0));

    const pool =
      unreadOrTrending.length >= 3 ? unreadOrTrending : visibleCatalog;

    return pool.slice(0, 5).map((manga) => ({
      manga,
      isForYou: false,
    }));
  }, [visibleCatalog, progressMap]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    visibleCatalog.forEach((m) => m.genres.forEach((g) => set.add(g)));
    return ['All', ...Array.from(set).sort()];
  }, [visibleCatalog]);

  const availableSources = useMemo(() => {
    const set = new Set<string>();
    visibleCatalog.forEach((m) => set.add(m.sourceName));
    return ['All', ...Array.from(set).sort()];
  }, [visibleCatalog]);

  const activeFilterCount =
    (selectedGenre !== 'All' ? 1 : 0) +
    (selectedFormat !== 'All' ? 1 : 0) +
    (selectedStatus !== 'All' ? 1 : 0) +
    (selectedSource !== 'All' ? 1 : 0);

  const filteredCatalog = useMemo(() => {
    const q =
      searchMode === 'standard' ? searchQuery.trim().toLowerCase() : '';
    const list = visibleCatalog.filter((m) => {
      if (q) {
        const hit =
          m.title.toLowerCase().includes(q) ||
          m.nativeTitle.toLowerCase().includes(q) ||
          m.author.toLowerCase().includes(q) ||
          m.genres.some((g) => g.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (selectedGenre !== 'All' && !m.genres.includes(selectedGenre)) {
        return false;
      }
      if (selectedFormat === 'Manga' && m.format !== 'Manga') {
        return false;
      }
      if (
        selectedFormat === 'Manhwa/Manhua' &&
        m.format !== 'Manhwa' &&
        m.format !== 'Manhua'
      ) {
        return false;
      }
      if (selectedStatus !== 'All' && m.status !== selectedStatus) {
        return false;
      }
      if (selectedSource !== 'All' && m.sourceName !== selectedSource) {
        return false;
      }
      return true;
    });

    const deduped = !activeSource ? deduplicateMangaByTitle(list) : list;

    if (sortOrder === 'source') {
      return deduped.slice().sort((a, b) =>
        a.sourceName.localeCompare(b.sourceName) ||
        (b.trendingScore ?? 0) - (a.trendingScore ?? 0)
      );
    }

    if (sortOrder === 'random') {
      const arr = deduped.slice();
      let seed = shuffleSeed;
      for (let i = arr.length - 1; i > 0; i--) {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        const j = seed % (i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    // Default 'mixed': interleaved round-robin by source
    const sortedBase = deduped.slice().sort((a, b) => {
      if (activeFeedTab === 'popular') {
        return (b.trendingScore ?? 0) - (a.trendingScore ?? 0);
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    const buckets = new Map<string, MangaEntry[]>();
    for (const item of sortedBase) {
      const key = item.sourceName || 'Other';
      const arr = buckets.get(key) ?? [];
      arr.push(item);
      buckets.set(key, arr);
    }
    const queues = Array.from(buckets.values());
    const mixed: MangaEntry[] = [];
    let idx = 0;
    let added = true;
    while (added) {
      added = false;
      for (const q of queues) {
        if (idx < q.length) {
          mixed.push(q[idx]);
          added = true;
        }
      }
      idx++;
    }
    return mixed;
  }, [
    visibleCatalog,
    searchMode,
    searchQuery,
    selectedGenre,
    selectedFormat,
    selectedStatus,
    selectedSource,
    activeFeedTab,
    activeSource,
    sortOrder,
    shuffleSeed,
  ]);

  const sourceMatchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of visibleCatalog) {
      counts.set(m.sourceName, (counts.get(m.sourceName) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [visibleCatalog]);

  const vibeMatchedEntries = useMemo(() => {
    if (!vibeResult) return [];
    const byId = new Map(filteredCatalog.map((m) => [m.id, m]));
    return vibeResult.matches
      .map((match) => {
        const manga = byId.get(match.id);
        return manga ? { manga, match } : null;
      })
      .filter(
        (
          entry
        ): entry is {
          manga: (typeof filteredCatalog)[number];
          match: VibeSearchResult['matches'][number];
        } => entry !== null
      );
  }, [vibeResult, filteredCatalog]);

  const resetFilters = () => {
    setSelectedGenre('All');
    setSelectedFormat('All');
    setSelectedStatus('All');
    setSelectedSource('All');
  };

  const runVibeSearch = async (promptOverride?: string) => {
    const q = (promptOverride ?? vibePrompt).trim();
    if (!q) return;
    if (promptOverride) setVibePrompt(promptOverride);

    setVibeLoading(true);
    const candidates = visibleCatalog.map((m) => ({
      id: m.id,
      title: m.title,
      description: m.synopsis,
      synopsis: m.synopsis,
      tags: m.genres,
      genres: m.genres,
      format: m.format,
      status: m.status,
      author: m.author,
    }));
    const res = await searchByVibe({ query: q, candidates });
    setVibeResult(res);
    setVibeLoading(false);
  };

  const handleSelectClassifyPreset = (id: string) => {
    setClassifyTargetId(id);
    setClassifyResult(null);
    setAppliedClassifyToast(false);
    if (id === 'custom') {
      setClassifyTitle('');
      setClassifyDesc('');
      setClassifyTagsText('');
      return;
    }
    const found = catalog.find((m) => m.id === id);
    if (found) {
      setClassifyTitle(found.title);
      setClassifyDesc(found.synopsis);
      setClassifyTagsText(found.genres.join(', '));
    }
  };

  const handleRunClassifier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classifyTitle.trim()) return;
    setClassifying(true);
    setAppliedClassifyToast(false);
    const parsedTags = classifyTagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const res = await classifySeries({
      title: classifyTitle.trim(),
      description: classifyDesc.trim(),
      tags: parsedTags,
    });
    setClassifyResult(res);
    setClassifying(false);
  };

  const handleApplyClassification = () => {
    if (!classifyResult || classifyTargetId === 'custom') return;
    applyMangaClassification(classifyTargetId, {
      genres: classifyResult.suggestedGenres,
      format: classifyResult.predictedFormat,
      isNsfw: classifyResult.isNsfw,
    });
    setAppliedClassifyToast(true);
  };

  const effectiveVibeMode = aiFeatures.vibeSearch && searchMode === 'vibe';

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 pb-24 space-y-5">
      {/* Page Title + AI Classifier Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Discover</h1>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Curated releases, natural-language Vibe Search &amp; AI metadata tools
          </p>
        </div>

        {aiFeatures.classification && (
          <button
            type="button"
            onClick={() => setClassifierOpen((v) => !v)}
            className="yomi-card inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95"
            style={{
              borderColor: classifierOpen
                ? 'var(--accent-primary)'
                : 'var(--border-subtle)',
              color: classifierOpen
                ? 'var(--accent-primary)'
                : 'var(--text-primary)',
            }}
          >
            <Tags className="w-3.5 h-3.5" />
            AI Classify &amp; 18+ Check
          </button>
        )}
      </div>

      {/* Friendly Source Diagnostics Banner if any source request failed */}
      <SourceDiagnosticBadge
        sourceName={activeSource?.displayName}
        onRetry={() =>
          void loadDiscoverFeed({
            sourceId: activeSource?.id ?? undefined,
            type: activeFeedTab === 'popular' ? 'POPULAR' : 'LATEST',
            page: 1,
          })
        }
        compact
      />

      {/* AI Metadata / Tag / 18+ Classification Helper (/classify) */}
      {classifierOpen && aiFeatures.classification && (
        <section
          aria-label="AI Series Classifier"
          className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles
                className="w-4 h-4"
                style={{ color: 'var(--accent-primary)' }}
              />
              <div>
                <h2 className="text-sm font-bold">
                  AI Metadata, Tag &amp; 18+ Classifier
                </h2>
                <p
                  className="text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Predicts canonical genres, format &amp; Mature 18+ Vault gating via
                  Workers AI (/classify)
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close AI classifier"
              onClick={() => setClassifierOpen(false)}
            >
              <X
                className="w-4 h-4"
                style={{ color: 'var(--text-muted)' }}
              />
            </button>
          </div>

          <form onSubmit={handleRunClassifier} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="classify-preset-select"
                  className="text-[11px] font-semibold uppercase tracking-wide block"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Inspect Catalog Entry or Custom Series
                </label>
                <select
                  id="classify-preset-select"
                  value={classifyTargetId}
                  onChange={(e) => handleSelectClassifyPreset(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {catalog.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title} ({m.format})
                    </option>
                  ))}
                  <option value="custom">+ Custom Title / Imported Synopsis</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="classify-title-input"
                  className="text-[11px] font-semibold uppercase tracking-wide block"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Series Title
                </label>
                <input
                  id="classify-title-input"
                  type="text"
                  required
                  value={classifyTitle}
                  onChange={(e) => setClassifyTitle(e.target.value)}
                  placeholder="Enter manga or manhwa title..."
                  className="w-full px-3 py-2 rounded-xl text-xs border focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="classify-desc-input"
                className="text-[11px] font-semibold uppercase tracking-wide block"
                style={{ color: 'var(--text-muted)' }}
              >
                Description / Synopsis
              </label>
              <textarea
                id="classify-desc-input"
                rows={2}
                value={classifyDesc}
                onChange={(e) => setClassifyDesc(e.target.value)}
                placeholder="Paste series synopsis or raw source summary..."
                className="w-full px-3 py-2 rounded-xl text-xs border focus:outline-none resize-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 space-y-1">
                <label
                  htmlFor="classify-tags-input"
                  className="text-[11px] font-semibold uppercase tracking-wide block"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Existing / Raw Tags (comma-separated)
                </label>
                <input
                  id="classify-tags-input"
                  type="text"
                  value={classifyTagsText}
                  onChange={(e) => setClassifyTagsText(e.target.value)}
                  placeholder="Action, Dark Fantasy, Seinen..."
                  className="w-full px-3 py-2 rounded-xl text-xs border focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={classifying || !classifyTitle.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shrink-0 transition active:scale-95 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {classifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {classifying ? 'Classifying...' : 'Run AI Classify'}
              </button>
            </div>
          </form>

          {classifyResult && (
            <div
              className="rounded-xl p-3.5 border space-y-3"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      classifyResult.isNsfw
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/35'
                        : classifyResult.contentRating === 'Suggestive'
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/35'
                          : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/35'
                    }`}
                  >
                    {classifyResult.isNsfw ? (
                      <ShieldAlert className="w-3 h-3" />
                    ) : (
                      <ShieldCheck className="w-3 h-3" />
                    )}
                    {classifyResult.contentRating}
                  </span>

                  <span
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-white"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    {classifyResult.predictedFormat}
                  </span>

                  <span
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {classifyResult.confidence}% confidence
                  </span>
                </div>

                {classifyTargetId !== 'custom' && (
                  <button
                    type="button"
                    onClick={handleApplyClassification}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-bold border transition"
                    style={{
                      backgroundColor: appliedClassifyToast
                        ? 'var(--accent-soft)'
                        : 'transparent',
                      borderColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    {appliedClassifyToast ? (
                      <>
                        <Check className="w-3 h-3" />
                        Applied to Catalog
                      </>
                    ) : (
                      'Apply Tags & Rating'
                    )}
                  </button>
                )}
              </div>

              <p
                className="text-xs leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {classifyResult.reasoning}
              </p>

              <div className="flex flex-wrap gap-1.5">
                {classifyResult.suggestedGenres.map((g) => (
                  <span
                    key={g}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold border"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {g}
                  </span>
                ))}
                {classifyResult.moodTags.map((m) => (
                  <span
                    key={m}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    #{m}
                  </span>
                ))}
              </div>

              {classifyResult.statusNote && (
                <div
                  className="text-[10px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {classifyResult.statusNote}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Discover Spotlight Banner (5000ms auto-rotating with swipe & one-tap routing) */}
      <SpotlightCarousel
        entries={discoverSpotlightEntries}
        progressMap={progressMap}
        onReadNow={(id) => openReader(id)}
        onOpenDetails={(id) => handleOpenManga(id)}
        variant="discover"
      />

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
          {/* Popular / Latest + Vibe Mode Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex p-1 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => handleSwitchFeedTab('popular')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition"
                style={{
                  backgroundColor:
                    activeFeedTab === 'popular'
                      ? 'var(--accent-primary)'
                      : 'transparent',
                  color:
                    activeFeedTab === 'popular'
                      ? '#FFFFFF'
                      : 'var(--text-secondary)',
                }}
              >
                <Flame className="w-3.5 h-3.5" />
                Popular
              </button>
              <button
                type="button"
                onClick={() => handleSwitchFeedTab('latest')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition"
                style={{
                  backgroundColor:
                    activeFeedTab === 'latest'
                      ? 'var(--accent-primary)'
                      : 'transparent',
                  color:
                    activeFeedTab === 'latest'
                      ? '#FFFFFF'
                      : 'var(--text-secondary)',
                }}
              >
                <Clock className="w-3.5 h-3.5" />
                Latest
              </button>
            </div>

            {aiFeatures.vibeSearch && (
              <div
                className="inline-flex p-1 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setSearchMode('standard')}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold transition"
                  style={{
                    backgroundColor:
                      searchMode === 'standard'
                        ? 'var(--accent-soft)'
                        : 'transparent',
                    color:
                      searchMode === 'standard'
                        ? 'var(--accent-primary)'
                        : 'var(--text-secondary)',
                  }}
                >
                  Standard
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('vibe')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition"
                  style={{
                    backgroundColor:
                      searchMode === 'vibe'
                        ? 'var(--accent-primary)'
                        : 'transparent',
                    color:
                      searchMode === 'vibe'
                        ? '#FFFFFF'
                        : 'var(--text-secondary)',
                  }}
                >
                  <Sparkles className="w-3 h-3" />
                  Vibe Search
                </button>
              </div>
            )}
          </div>

          {/* Search + Filter Drawer Trigger */}
          <div className="flex items-center gap-2 flex-1 sm:max-w-md">
            {!effectiveVibeMode ? (
              <form
                onSubmit={handleLiveSearchSubmit}
                className="flex items-center gap-1.5 flex-1"
              >
                <div
                  className="flex items-center gap-2 flex-1 px-3 py-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Search
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      activeSource
                        ? `Search ${activeSource.name}...`
                        : 'Search across all installed sources...'
                    }
                    className="w-full bg-transparent text-xs sm:text-sm focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearchQuery('');
                        void loadDiscoverFeed({
                          sourceId: activeSource?.id,
                          type: activeFeedTab === 'popular' ? 'POPULAR' : 'LATEST',
                          page: 1,
                        });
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
                  disabled={discoverLoading}
                  className="px-3 py-2 rounded-xl text-xs font-bold text-white shrink-0 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {discoverLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    'Go'
                  )}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runVibeSearch();
                }}
                className="flex items-center gap-1.5 flex-1"
              >
                <div
                  className="flex items-center gap-2 flex-1 px-3 py-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--accent-primary)',
                  }}
                >
                  <Sparkles
                    className="w-4 h-4 shrink-0"
                    style={{ color: 'var(--accent-primary)' }}
                  />
                  <input
                    type="text"
                    value={vibePrompt}
                    onChange={(e) => setVibePrompt(e.target.value)}
                    placeholder="Describe a mood, plot trope, or vibe..."
                    className="w-full bg-transparent text-xs sm:text-sm focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {vibePrompt && (
                    <button
                      type="button"
                      aria-label="Clear vibe query"
                      onClick={() => {
                        setVibePrompt('');
                        setVibeResult(null);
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
                  disabled={vibeLoading || !vibePrompt.trim()}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white shrink-0 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {vibeLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    'Match'
                  )}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => setFilterDrawerOpen((v) => !v)}
              className="yomi-card relative inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
              style={{
                borderColor: filterDrawerOpen
                  ? 'var(--accent-primary)'
                  : 'var(--border-subtle)',
                color: filterDrawerOpen
                  ? 'var(--accent-primary)'
                  : 'var(--text-primary)',
              }}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span
                  className="px-1.5 py-0.2 rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Natural-Language Vibe Preset Prompts */}
        {effectiveVibeMode && (
          <div className="yomi-card rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Natural-Language Vibe Search (/vibe-search)
              </span>
              {vibeResult && (
                <button
                  type="button"
                  onClick={() => setVibeResult(null)}
                  className="text-[11px] font-semibold"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Reset Vibe Results
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {VIBE_PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void runVibeSearch(preset)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium border text-left transition hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  “{preset}”
                </button>
              ))}
            </div>

            {vibeResult && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span className="font-semibold">{vibeResult.moodSummary}</span>
                {vibeResult.statusNote && (
                  <span
                    className="text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {vibeResult.statusNote}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable Filter Drawer */}
      {filterDrawerOpen && (
        <div className="yomi-card rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider">
              Catalog Filters
            </h3>
            <div className="flex items-center gap-3">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs font-semibold"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Reset All
                </button>
              )}
              <button
                type="button"
                aria-label="Close filters"
                onClick={() => setFilterDrawerOpen(false)}
              >
                <X
                  className="w-4 h-4"
                  style={{ color: 'var(--text-muted)' }}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Format Filter */}
            <div className="space-y-1.5">
              <label
                className="text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                Format
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(['All', 'Manga', 'Manhwa/Manhua'] as const).map((fmt) => {
                  const active = selectedFormat === fmt;
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setSelectedFormat(fmt)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold border transition"
                      style={{
                        backgroundColor: active
                          ? 'var(--accent-primary)'
                          : 'transparent',
                        borderColor: active
                          ? 'var(--accent-primary)'
                          : 'var(--border-subtle)',
                        color: active ? '#FFFFFF' : 'var(--text-secondary)',
                      }}
                    >
                      {fmt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status Filter */}
            <div className="space-y-1.5">
              <label
                className="text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-muted)' }}
              >
                Status
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(['All', 'Ongoing', 'Completed', 'Hiatus'] as const).map(
                  (st) => {
                    const active = selectedStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSelectedStatus(st)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold border transition"
                        style={{
                          backgroundColor: active
                            ? 'var(--accent-primary)'
                            : 'transparent',
                          borderColor: active
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                          color: active ? '#FFFFFF' : 'var(--text-secondary)',
                        }}
                      >
                        {st}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Genre Filter */}
            <div className="space-y-1.5">
              <label
                htmlFor="discover-genre-select"
                className="text-[11px] font-semibold uppercase tracking-wide block"
                style={{ color: 'var(--text-muted)' }}
              >
                Genre
              </label>
              <select
                id="discover-genre-select"
                value={selectedGenre}
                onChange={(e) => setSelectedGenre(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg text-xs font-medium border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {availableGenres.map((genre) => (
                  <option key={genre} value={genre}>
                    {genre}
                  </option>
                ))}
              </select>
            </div>

            {/* Source Filter */}
            <div className="space-y-1.5">
              <label
                htmlFor="discover-source-select"
                className="text-[11px] font-semibold uppercase tracking-wide block"
                style={{ color: 'var(--text-muted)' }}
              >
                Source
              </label>
              <select
                id="discover-source-select"
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg text-xs font-medium border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {availableSources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* AI Vibe Search Ranked Results vs Standard Catalog Grid */}
      {effectiveVibeMode && vibeResult ? (
        vibeMatchedEntries.length === 0 ? (
          <div className="yomi-card rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-semibold">
              No vibe matches fit your current filters
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Reset catalog filters or try another natural-language vibe prompt.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {vibeMatchedEntries.map(({ manga, match }) => (
              <div key={manga.id} className="flex flex-col gap-1.5">
                <div className="relative">
                  <MangaCard
                    manga={manga}
                    progress={progressMap[manga.id]}
                    onSelect={(id) => handleOpenManga(id)}
                  />
                  <button
                    type="button"
                    aria-label="Plan to Read"
                    onClick={(e) => {
                      e.stopPropagation();
                      const isPlanned =
                        progressMap[manga.id]?.readingStatus === 'Plan to Read';
                      setReadingStatus(
                        manga.id,
                        isPlanned ? 'None' : 'Plan to Read'
                      );
                    }}
                    className="absolute top-2 right-2 z-10 p-1.5 rounded-full backdrop-blur-md transition active:scale-90"
                    style={{
                      backgroundColor:
                        progressMap[manga.id]?.readingStatus === 'Plan to Read'
                          ? 'var(--accent-primary)'
                          : 'rgba(15, 23, 42, 0.65)',
                      color: '#ffffff',
                    }}
                  >
                    <Bookmark
                      className="w-3.5 h-3.5"
                      fill={
                        progressMap[manga.id]?.readingStatus === 'Plan to Read'
                          ? 'currentColor'
                          : 'none'
                      }
                    />
                  </button>
                </div>
                <div className="yomi-card rounded-xl p-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-extrabold"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      {match.score}% Vibe Match
                    </span>
                  </div>
                  <p
                    className="text-[11px] leading-snug line-clamp-2"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {match.reason}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : discoverLoading && filteredCatalog.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="yomi-card aspect-[3/4] rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : filteredCatalog.length === 0 ? (
        <div className="yomi-card rounded-2xl p-10 text-center space-y-3">
          <WifiOff
            className="w-8 h-8 mx-auto"
            style={{ color: 'var(--text-muted)' }}
          />
          <p className="text-sm font-semibold">
            {backendStatus === 'offline'
              ? 'Suwayomi Server Offline'
              : discoverError || 'No titles returned by source'}
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {backendStatus === 'offline'
              ? 'Check your LAN connection to Suwayomi, or manage Extension Sources in Settings.'
              : 'Try switching sources, adjusting filters, or searching a keyword.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                resetFilters();
                void checkBackendAndAutoSync();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Settings className="w-3.5 h-3.5" />
              Extension Sources
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Sort / Order Selector + Source Filter Chips */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedSource('All')}
                className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border transition"
                style={{
                  backgroundColor:
                    selectedSource === 'All'
                      ? 'var(--accent-primary)'
                      : 'var(--bg-card)',
                  borderColor:
                    selectedSource === 'All'
                      ? 'var(--accent-primary)'
                      : 'var(--border-subtle)',
                  color:
                    selectedSource === 'All'
                      ? '#FFFFFF'
                      : 'var(--text-secondary)',
                }}
              >
                All ({visibleCatalog.length})
              </button>
              {sourceMatchCounts.map(([srcName, count]) => (
                <button
                  key={srcName}
                  type="button"
                  onClick={() => setSelectedSource(srcName)}
                  className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition"
                  style={{
                    backgroundColor:
                      selectedSource === srcName
                        ? 'var(--accent-primary)'
                        : 'var(--bg-card)',
                    borderColor:
                      selectedSource === srcName
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                    color:
                      selectedSource === srcName
                        ? '#FFFFFF'
                        : 'var(--text-secondary)',
                  }}
                >
                  {srcName} ({count})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <select
                aria-label="Sort order"
                value={sortOrder}
                onChange={(e) =>
                  setSortOrder(e.target.value as 'mixed' | 'random' | 'source')
                }
                className="px-2.5 py-1 rounded-xl text-[11px] font-semibold border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="mixed">Mixed (Round-Robin)</option>
                <option value="random">Random / Shuffle</option>
                <option value="source">By Source</option>
              </select>
              {sortOrder === 'random' && (
                <button
                  type="button"
                  onClick={() => setShuffleSeed((s) => s + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Shuffle className="w-3 h-3" />
                  Shuffle
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
            {filteredCatalog.map((manga) => {
              const isPlanned =
                progressMap[manga.id]?.readingStatus === 'Plan to Read';
              return (
                <div key={manga.id} className="relative">
                  <MangaCard
                    manga={manga}
                    progress={progressMap[manga.id]}
                    onSelect={(id) => handleOpenManga(id)}
                  />
                  <button
                    type="button"
                    aria-label="Plan to Read"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReadingStatus(
                        manga.id,
                        isPlanned ? 'None' : 'Plan to Read'
                      );
                    }}
                    className="absolute top-2 right-2 z-10 p-1.5 rounded-full backdrop-blur-md transition active:scale-90"
                    style={{
                      backgroundColor: isPlanned
                        ? 'var(--accent-primary)'
                        : 'rgba(15, 23, 42, 0.65)',
                      color: '#ffffff',
                    }}
                  >
                    <Bookmark
                      className="w-3.5 h-3.5"
                      fill={isPlanned ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {discoverHasNextPage && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={discoverLoading}
                onClick={handleLoadMore}
                className="yomi-card inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {discoverLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {discoverLoading ? 'Loading more...' : 'Load More Series'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// Keep MediaFormat imported cleanly if needed by consumers
export type { MediaFormat };
