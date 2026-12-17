import React from 'react';
import { BookOpen, Play } from 'lucide-react';
import type { LibraryProgress, MangaEntry } from '../types/manga';

interface ContinueReadingShelfProps {
  items: Array<{ manga: MangaEntry; progress: LibraryProgress }>;
  onResume: (mangaId: string, chapterNumber: number, page: number) => void;
  onOpenDetail: (mangaId: string) => void;
}

export const ContinueReadingShelf: React.FC<ContinueReadingShelfProps> =
  React.memo(({ items, onResume }) => {
    if (items.length === 0) return null;

    return (
      <section aria-label="Continue Reading" className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen
              className="w-4 h-4"
              style={{ color: 'var(--accent-primary)' }}
            />
            <h2 className="text-base sm:text-lg font-bold tracking-tight">
              Continue Reading
            </h2>
          </div>
          <span
            className="text-xs font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {items.length} active
          </span>
        </div>

        <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory">
          {items.map(({ manga, progress }) => {
            const totalChapters = Math.max(manga.totalChapters, 1);
            const pct = Math.min(
              100,
              Math.max(
                4,
                Math.round((progress.currentChapterNumber / totalChapters) * 100)
              )
            );

            return (
              <div
                key={manga.id}
                className="yomi-card snap-start shrink-0 w-40 sm:w-44 rounded-2xl overflow-hidden flex flex-col"
              >
                <div
                  onClick={() =>
                    onResume(
                      manga.id,
                      progress.currentChapterNumber,
                      progress.currentPage
                    )
                  }
                  className="relative aspect-[3/4] w-full overflow-hidden cursor-pointer group"
                >
                  <img
                    src={manga.coverUrl}
                    alt={manga.title}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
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
                      onResume(
                        manga.id,
                        progress.currentChapterNumber,
                        progress.currentPage
                      );
                    }}
                    className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full flex items-center justify-center text-white shadow-lg transition active:scale-90"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      boxShadow: '0 4px 14px var(--accent-glow)',
                    }}
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                  <span className="absolute left-2.5 bottom-3 text-[11px] font-bold text-white/95">
                    {pct}%
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onResume(
                      manga.id,
                      progress.currentChapterNumber,
                      progress.currentPage
                    )
                  }
                  className="p-2.5 text-left space-y-1.5 flex-1 flex flex-col justify-between"
                >
                  <div className="text-xs font-semibold line-clamp-1">
                    {manga.title}
                  </div>
                  <div className="space-y-1.5 w-full">
                    <div
                      className="flex items-center justify-between text-[11px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>
                        Ch. {progress.currentChapterNumber} / {totalChapters}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        p.{progress.currentPage}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/25">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: 'var(--accent-primary)',
                        }}
                      />
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  });
