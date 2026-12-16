import React from 'react';
import { BookMarked, Compass, Home, Settings } from 'lucide-react';
import { useLibraryStore } from '../store/libraryStore';
import type { AppTab } from '../types/manga';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'library', label: 'Library', Icon: BookMarked },
  { id: 'discover', label: 'Discover', Icon: Compass },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export const BottomNav: React.FC = React.memo(() => {
  const activeTab = useLibraryStore((s) => s.activeTab);
  const setActiveTab = useLibraryStore((s) => s.setActiveTab);

  return (
    <nav
      aria-label="Primary navigation"
      className="yomi-glass-nav fixed bottom-0 inset-x-0 z-40 pb-[env(safe-area-inset-bottom)]"
    >
      <div className="max-w-5xl mx-auto grid grid-cols-4 h-16 px-2">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className="relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors duration-200 focus:outline-none"
              style={{
                color: isActive ? 'var(--accent-primary)' : 'var(--text-muted)',
              }}
            >
              {isActive && (
                <span
                  className="absolute top-0 w-8 h-0.5 rounded-full"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    boxShadow: '0 0 10px var(--accent-glow)',
                  }}
                />
              )}
              <Icon
                className={`w-5 h-5 transition-transform duration-200 ${
                  isActive ? 'yomi-glow-icon scale-110' : 'scale-100'
                }`}
              />
              <span className="tracking-wide">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});
