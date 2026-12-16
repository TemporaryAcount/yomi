import React, { useMemo } from 'react';
import { ArrowRight, Flame, History, Play, RefreshCw, Settings, WifiOff } from 'lucide-react';
import { ContinueReadingShelf } from '../components/ContinueReadingShelf';
import { MangaCard } from '../components/MangaCard';
import { SourceDiagnosticBadge } from '../components/SourceDiagnosticBadge';
import { SpotlightCarousel } from '../components/SpotlightCarousel';
import { useLibraryStore } from '../store/libraryStore';

export const HomePage: React.FC = () => {
  const catalog = useLibraryStore((s) => s.catalog);
  const progressMap = useLibraryStore((s) => s.progressMap);
  const vaultEnabled = useLibraryStore((s) => s.vaultEnabled);
  const vaultUnlocked = useLibraryStore((s) => s.vaultUnlocked);
  const backendStatus = useLibraryStore((s) => s.backendStatus);
  const backendLatencyMs = useLibraryStore((s) => s.backendLatencyMs);
  const backendVersion = useLibraryStore((s) => s.backendVersion);
  const checkBackendAndAutoSync = useLibraryStore(
    (s) => s.checkBackendAndAutoSync
  );
  const openReader = useLibraryStore((s) => s.openReader);
  const openBookDetail = useLibraryStore((s) => s.openBookDetail);
  const setActiveTab = useLibraryStore((s) => s.setActiveTab);
  const getSpotlightQueue = useLibraryStore((s) => s.getSpotlightQueue);
  const getContinueReadingList = useLibraryStore(
    (s) => s.getContinueReadingList
  );
  const getReadingHistoryList = useLibraryStore(
    (s) => s.getReadingHistoryList
  );

  const spotlightEntries = useMemo(
    () => getSpotlightQueue(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, progressMap, vaultEnabled, vaultUnlocked]
  );

  const continueReadingItems = useMemo(
    () => getContinueReadingList(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, progressMap, vaultEnabled, vaultUnlocked]
  );

  const readingHistoryItems = useMemo(
    () => getReadingHistoryList(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, progressMap, vaultEnabled, vaultUnlocked]
  );

  const trendingSample = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    return (allowNsfw ? catalog : catalog.filter((m) => !m.isNsfw))
      .slice()
      .sort((a, b) => (b.trendingScore ?? 0) - (a.trendingScore ?? 0))
      .slice(0, 12);
  }, [catalog, vaultEnabled, vaultUnlocked]);

  const isConnected = backendStatus === 'connected';
  const isChecking = backendStatus === 'checking';

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 pb-24 space-y-6">
      {/* Header: Brand Wordmark + Live Backend Ping */}
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center font-black text-sm text-white shadow-md"
            style={{
              backgroundColor: 'var(--accent-primary)',
              boxShadow: '0 4px 14px var(--accent-glow)',
            }}
          >
            よ
          </div>
          <div>
            <h1 className="text-xl font-black tracking-[0.22em] leading-none">
              YOMI
            </h1>
            <p
              className="text-[10px] font-medium tracking-wider uppercase mt-0.5"
              style={{ color: 'var(--text-muted)' }}
            >
              Manga &amp; Manhwa Reader
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void checkBackendAndAutoSync()}
          title="Ping Suwayomi backend"
          className="yomi-card inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isChecking
                ? 'bg-amber-400 animate-pulse'
                : isConnected
                  ? 'bg-emerald-400 shadow-[0_0_8px_#10B981]'
                  : 'bg-rose-500 shadow-[0_0_8px_#EF4444]'
            }`}
          />
          <span>
            {isChecking
              ? 'Pinging...'
              : isConnected
                ? `Suwayomi${backendVersion ? ` ${backendVersion}` : ''}${backendLatencyMs ? ` (${backendLatencyMs}ms)` : ''}`
                : 'Offline'}
          </span>
          <RefreshCw
            className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`}
            style={{ color: 'var(--text-muted)' }}
          />
        </button>
      </header>

      {/* Friendly AI Source Diagnostics Badge if any source request failed */}
      <SourceDiagnosticBadge
        onRetry={() => void checkBackendAndAutoSync()}
        compact
      />

      {/* Featured Spotlight Carousel (Isolated DOM state) */}
      <SpotlightCarousel
        entries={spotlightEntries}
        progressMap={progressMap}
        onReadNow={(id) => openReader(id)}
        onOpenDetails={(id) => openBookDetail(id)}
        variant="home"
      />

      {/* Reading History Horizontal Slider */}
      {readingHistoryItems.length > 0 && (
        <section aria-label="Reading History" className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History
                className="w-4 h-4"
                style={{ color: 'var(--accent-primary)' }}
              />
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                Reading History
              </h2>
            </div>
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--text-muted)' }}
            >
              {readingHistoryItems.length} recent
            </span>
          </div>

          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory">
            {readingHistoryItems.map(({ manga, progress }) => (
              <div
                key={manga.id}
                onClick={() => openBookDetail(manga.id)}
                className="yomi-card snap-start shrink-0 w-32 sm:w-36 rounded-2xl overflow-hidden cursor-pointer group flex flex-col"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden bg-slate-900">
                  {manga.coverUrl ? (
                    <img
                      src={manga.coverUrl}
                      alt={manga.title}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center text-[11px] font-bold text-white/60">
                      {manga.title}
                    </div>
                  )}
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(0,0,0,0) 45%, rgba(0,0,0,0.88) 100%)',
                    }}
                  />
                  <button
                    type="button"
                    aria-label={`Resume ${manga.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openReader(
                        manga.id,
                        progress.currentChapterNumber,
                        progress.currentPage
                      );
                    }}
                    className="absolute right-2 bottom-2 w-8 h-8 rounded-full flex items-center justify-center text-white shadow-lg transition active:scale-90"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      boxShadow: '0 4px 14px var(--accent-glow)',
                    }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  </button>
                  <span className="absolute left-2 bottom-2 text-[10px] font-bold text-white/95">
                    Ch. {progress.currentChapterNumber}
                  </span>
                </div>
                <div className="p-2">
                  <div className="text-xs font-semibold line-clamp-1">
                    {manga.title}
                  </div>
                  <div
                    className="text-[10px] mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Page {progress.currentPage}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Continue Reading Shelf */}
      <ContinueReadingShelf
        items={continueReadingItems}
        onResume={(mangaId, chapterNum, page) =>
          openReader(mangaId, chapterNum, page)
        }
        onOpenDetail={(mangaId) => openBookDetail(mangaId)}
      />

      {/* Trending Catalog Preview */}
      <section aria-label="Popular Picks" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame
              className="w-4 h-4"
              style={{ color: 'var(--accent-primary)' }}
            />
            <h2 className="text-base sm:text-lg font-bold tracking-tight">
              Popular Right Now
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="inline-flex items-center gap-1 text-xs font-semibold transition hover:opacity-80"
            style={{ color: 'var(--accent-primary)' }}
          >
            Browse Catalog
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {trendingSample.length === 0 ? (
          <div className="yomi-card rounded-2xl p-8 text-center space-y-3">
            <WifiOff
              className="w-8 h-8 mx-auto"
              style={{ color: 'var(--text-muted)' }}
            />
            <div className="space-y-1">
              <p className="text-sm font-bold">
                {isChecking
                  ? 'Connecting to Suwayomi...'
                  : isConnected
                    ? 'No series loaded yet'
                    : 'Suwayomi Server Offline'}
              </p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {isConnected
                  ? 'Open Discover to browse installed sources or check Extension Sources in Settings.'
                  : 'Ensure your Suwayomi server is reachable on your LAN, then retry or configure the URL in Settings.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void checkBackendAndAutoSync()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                Retry Connection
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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            {trendingSample.map((manga) => (
              <MangaCard
                key={manga.id}
                manga={manga}
                progress={progressMap[manga.id]}
                onSelect={(id) => openBookDetail(id)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
