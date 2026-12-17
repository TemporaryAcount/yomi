import React, { useMemo, useState } from 'react';
import { BookMarked, Compass, Lock, RefreshCw, Search, Settings, X } from 'lucide-react';
import { MangaCard } from '../components/MangaCard';
import { useLibraryStore } from '../store/libraryStore';
import type { ReadingStatus } from '../types/manga';

type LibraryFilter = 'All' | Exclude<ReadingStatus, 'None'>;

export const LibraryPage: React.FC = () => {
  const catalog = useLibraryStore((s) => s.catalog);
  const progressMap = useLibraryStore((s) => s.progressMap);
  const vaultEnabled = useLibraryStore((s) => s.vaultEnabled);
  const vaultUnlocked = useLibraryStore((s) => s.vaultUnlocked);
  const openBookDetail = useLibraryStore((s) => s.openBookDetail);
  const setActiveTab = useLibraryStore((s) => s.setActiveTab);
  const backendStatus = useLibraryStore((s) => s.backendStatus);
  const checkBackendAndAutoSync = useLibraryStore(
    (s) => s.checkBackendAndAutoSync
  );
  const watchlistMap = useLibraryStore((s) => s.watchlistMap);
  const checkingWatchlist = useLibraryStore((s) => s.checkingWatchlist);
  const checkWatchlistUpdates = useLibraryStore(
    (s) => s.checkWatchlistUpdates
  );
  const newWatchlistCount = Object.values(watchlistMap).filter(
    (w) => w.hasNewChapter
  ).length;

  const [statusFilter, setStatusFilter] = useState<LibraryFilter>('All');
  const [query, setQuery] = useState('');

  const libraryEntries = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    const q = query.trim().toLowerCase();

    return catalog
      .filter((manga) => {
        if (!allowNsfw && manga.isNsfw) return false;
        const prog = progressMap[manga.id];
        if (!prog || !prog.inLibrary || prog.readingStatus === 'None') {
          return false;
        }
        if (statusFilter !== 'All' && prog.readingStatus !== statusFilter) {
          return false;
        }
        if (q && !manga.title.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pa = progressMap[a.id]?.lastReadAt ?? 0;
        const pb = progressMap[b.id]?.lastReadAt ?? 0;
        return pb - pa;
      });
  }, [catalog, progressMap, vaultEnabled, vaultUnlocked, statusFilter, query]);

  const counts = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    const map: Record<LibraryFilter, number> = {
      All: 0,
      Reading: 0,
      'Plan to Read': 0,
      Completed: 0,
    };
    catalog.forEach((m) => {
      if (!allowNsfw && m.isNsfw) return;
      const p = progressMap[m.id];
      if (!p || !p.inLibrary || p.readingStatus === 'None') return;
      map.All += 1;
      if (p.readingStatus in map) {
        map[p.readingStatus as Exclude<ReadingStatus, 'None'>] += 1;
      }
    });
    return map;
  }, [catalog, progressMap, vaultEnabled, vaultUnlocked]);

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 pb-24 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Library</h1>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {counts.All} saved series
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={checkingWatchlist}
            onClick={() => void checkWatchlistUpdates()}
            className="yomi-card inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${checkingWatchlist ? 'animate-spin' : ''}`}
            />
            <span>
              {checkingWatchlist
                ? 'Checking...'
                : newWatchlistCount > 0
                  ? `Check Updates (${newWatchlistCount} new)`
                  : 'Check Updates'}
            </span>
          </button>

          {vaultEnabled && vaultUnlocked && (
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent-primary)',
              color: 'var(--accent-primary)',
            }}
          >
            <Lock className="w-3 h-3" />
            18+ Vault Active
          </span>
        )}
        </div>
      </div>

      {/* Status Filter Pills + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
          {(
            ['All', 'Reading', 'Plan to Read', 'Completed'] as LibraryFilter[]
          ).map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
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
                {tab} ({counts[tab]})
              </button>
            );
          })}
        </div>

        <div
          className="flex items-center gap-2 px-3 py-2 rounded-xl border sm:w-64"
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter library..."
            className="w-full bg-transparent text-xs focus:outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setQuery('')}
            >
              <X className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </button>
          )}
        </div>
      </div>

      {libraryEntries.length === 0 ? (
        <div className="yomi-card rounded-2xl p-10 text-center space-y-3">
          <BookMarked
            className="w-8 h-8 mx-auto"
            style={{ color: 'var(--accent-primary)' }}
          />
          <div className="space-y-1">
            <p className="text-sm font-bold">
              {backendStatus === 'offline'
                ? 'Suwayomi Server Offline'
                : 'Your Suwayomi Library is Empty'}
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {backendStatus === 'offline'
                ? 'Reconnect to Suwayomi to sync your saved library titles, or verify your server URL in Settings.'
                : 'Browse Discover to open any series from your installed sources and add it to your library.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {backendStatus === 'offline' && (
              <button
                type="button"
                onClick={() => void checkBackendAndAutoSync()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Connection
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Compass className="w-3.5 h-3.5" />
              Explore Discover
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
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {libraryEntries.map((manga) => (
            <MangaCard
              key={manga.id}
              manga={manga}
              progress={progressMap[manga.id]}
              onSelect={(id) => openBookDetail(id)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
