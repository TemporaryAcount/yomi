import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Play, Sparkles, Star } from 'lucide-react';
import type { SpotlightEntry } from '../store/libraryStore';
import type { LibraryProgress } from '../types/manga';

interface SpotlightCarouselProps {
  entries: SpotlightEntry[];
  progressMap: Record<string, LibraryProgress>;
  onReadNow: (mangaId: string) => void;
  onOpenDetails: (mangaId: string) => void;
  variant?: 'home' | 'discover';
}

const ROTATION_INTERVAL_MS = 5000;

/**
 * Isolated DOM & timer state guarantees auto-rotation every 5000ms
 * never triggers re-renders or scroll resets on sibling shelves.
 */
export const SpotlightCarousel: React.FC<SpotlightCarouselProps> = React.memo(
  ({ entries, progressMap, onReadNow, onOpenDetails, variant = 'home' }) => {
    const [activeIndex, setActiveIndex] = useState(0);
    const touchStartX = useRef<number | null>(null);
    const touchDeltaX = useRef<number>(0);
    const isPausedRef = useRef(false);

    const safeLength = entries.length;
    const boundedIndex = safeLength > 0 ? activeIndex % safeLength : 0;

    const goNext = useCallback(() => {
      if (safeLength <= 1) return;
      setActiveIndex((prev) => (prev + 1) % safeLength);
    }, [safeLength]);

    const goPrev = useCallback(() => {
      if (safeLength <= 1) return;
      setActiveIndex((prev) => (prev - 1 + safeLength) % safeLength);
    }, [safeLength]);

    useEffect(() => {
      if (safeLength <= 1) return;
      const timer = window.setInterval(() => {
        if (!isPausedRef.current) {
          setActiveIndex((prev) => (prev + 1) % safeLength);
        }
      }, ROTATION_INTERVAL_MS);

      return () => window.clearInterval(timer);
    }, [safeLength]);

    if (safeLength === 0) return null;

    const current = entries[boundedIndex];
    const progress = progressMap[current.manga.id];
    const hasStarted = Boolean(
      progress && progress.inLibrary && progress.currentChapterNumber > 1
    );

    const handleTouchStart = (e: React.TouchEvent) => {
      touchStartX.current = e.touches[0].clientX;
      touchDeltaX.current = 0;
      isPausedRef.current = true;
    };

    const handleTouchMove = (e: React.TouchEvent) => {
      if (touchStartX.current === null) return;
      touchDeltaX.current = e.touches[0].clientX - touchStartX.current;
    };

    const handleTouchEnd = () => {
      const delta = touchDeltaX.current;
      touchStartX.current = null;
      touchDeltaX.current = 0;
      isPausedRef.current = false;

      if (Math.abs(delta) > 42) {
        if (delta < 0) goNext();
        else goPrev();
      }
    };

    return (
      <section
        aria-label={
          variant === 'discover'
            ? 'Discover spotlight releases'
            : 'Featured spotlight carousel'
        }
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseEnter={() => {
          isPausedRef.current = true;
        }}
        onMouseLeave={() => {
          isPausedRef.current = false;
        }}
        className="relative overflow-hidden rounded-2xl border select-none theme-transition"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Background banner layer */}
        <div className="relative h-64 sm:h-72 md:h-80 w-full overflow-hidden">
          <img
            src={current.manga.bannerUrl || current.manga.coverUrl}
            alt={current.manga.title}
            className="h-full w-full object-cover transition-opacity duration-300"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(8,9,14,0.94) 0%, rgba(8,9,14,0.72) 55%, rgba(8,9,14,0.35) 100%), linear-gradient(180deg, rgba(8,9,14,0.18) 0%, rgba(8,9,14,0.92) 100%)',
            }}
          />

          {/* Prev / Next arrows */}
          {safeLength > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous spotlight"
                onClick={goPrev}
                className="hidden sm:flex items-center justify-center absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-md border border-white/10 transition"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next spotlight"
                onClick={goNext}
                className="hidden sm:flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-md border border-white/10 transition"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Foreground Content */}
          <div className="absolute inset-0 flex items-end p-4 sm:p-6 md:p-7">
            <div className="flex items-end gap-4 w-full">
              <img
                src={current.manga.coverUrl}
                alt={current.manga.title}
                onClick={() => onOpenDetails(current.manga.id)}
                className="hidden sm:block w-28 md:w-32 aspect-[3/4] rounded-xl object-cover shadow-2xl border border-white/15 cursor-pointer shrink-0"
              />

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {(current.isForYou || variant === 'discover') && (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase text-white"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        boxShadow: '0 0 12px var(--accent-glow)',
                      }}
                    >
                      <Sparkles className="w-3 h-3" />
                      {variant === 'discover'
                        ? 'TRENDING PICK'
                        : 'FOR YOU'}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/10 text-white/90 backdrop-blur-sm">
                    {current.manga.format}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-black/45 text-amber-300">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {current.manga.rating.toFixed(1)}
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white leading-tight truncate">
                  {current.manga.title}
                </h2>
                <p className="text-xs sm:text-sm text-white/70 line-clamp-2 mt-1 max-w-2xl">
                  {current.manga.synopsis}
                </p>

                <div className="flex flex-wrap items-center gap-2.5 mt-3.5">
                  <button
                    type="button"
                    onClick={() => onReadNow(current.manga.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white transition active:scale-95"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      boxShadow: '0 6px 18px var(--accent-glow)',
                    }}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {hasStarted
                      ? `Resume Ch. ${progress.currentChapterNumber}`
                      : 'Read Now'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDetails(current.manga.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white/12 hover:bg-white/20 text-white backdrop-blur-md border border-white/15 transition active:scale-95"
                  >
                    <Info className="w-3.5 h-3.5" />
                    Details
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Slide Dots */}
          {safeLength > 1 && (
            <div className="absolute top-3.5 right-4 flex items-center gap-1.5">
              {entries.map((entry, idx) => {
                const active = idx === boundedIndex;
                return (
                  <button
                    key={entry.manga.id}
                    type="button"
                    aria-label={`Spotlight slide ${idx + 1}`}
                    onClick={() => setActiveIndex(idx)}
                    className="h-1.5 rounded-full transition-all duration-300"
                    style={{
                      width: active ? '20px' : '6px',
                      backgroundColor: active
                        ? 'var(--accent-primary)'
                        : 'rgba(255,255,255,0.35)',
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      </section>
    );
  }
);
