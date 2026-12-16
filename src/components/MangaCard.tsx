import React from 'react';
import { ShieldAlert, Star } from 'lucide-react';
import type { LibraryProgress, MangaEntry } from '../types/manga';

interface MangaCardProps {
  manga: MangaEntry;
  progress?: LibraryProgress;
  onSelect: (mangaId: string) => void;
}

export const MangaCard: React.FC<MangaCardProps> = React.memo(
  ({ manga, progress, onSelect }) => {
    return (
      <button
        type="button"
        onClick={() => onSelect(manga.id)}
        className="yomi-card group rounded-2xl overflow-hidden text-left flex flex-col hover:-translate-y-0.5"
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
            <div className="w-full h-full flex items-center justify-center p-3 text-center text-xs font-bold text-white/60">
              {manga.title}
            </div>
          )}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.82) 100%)',
            }}
          />

          <div className="absolute top-2 left-2 flex items-center gap-1">
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-black/65 text-white backdrop-blur-sm">
              {manga.format}
            </span>
            {manga.isNsfw && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-600/90 text-white">
                <ShieldAlert className="w-2.5 h-2.5" />
                18+
              </span>
            )}
          </div>

          {manga.rating > 0 && (
            <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-black/65 text-amber-300 backdrop-blur-sm">
              <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
              {manga.rating.toFixed(1)}
            </span>
          )}

          <div className="absolute bottom-2 inset-x-2 flex items-center justify-between text-[10px] font-semibold text-white/90">
            <span>{manga.status}</span>
            {manga.totalChapters > 0 && <span>{manga.totalChapters} Ch</span>}
          </div>
        </div>

        <div className="p-2.5 space-y-1 w-full">
          <h3 className="text-xs sm:text-sm font-semibold line-clamp-1">
            {manga.title}
          </h3>
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-[11px] truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              {manga.sourceName}
            </span>
            {progress && progress.inLibrary && (
              <span
                className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                Ch.{progress.currentChapterNumber}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  }
);
