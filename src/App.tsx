import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Download, ExternalLink, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type UpdateCheckResult,
  applyUpdateAndReload,
  checkForAppUpdates,
  notifyOtaAppReady,
} from './services/updater';
import { BookDetailView } from './components/BookDetailView';
import { BottomNav } from './components/BottomNav';
import { ReaderView } from './components/ReaderView';
import { DiscoverPage } from './pages/DiscoverPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { useAiStore } from './store/aiStore';
import { useLibraryStore } from './store/libraryStore';
import { useThemeStore } from './store/themeStore';

export function App() {
  const activeTab = useLibraryStore((s) => s.activeTab);
  const selectedMangaId = useLibraryStore((s) => s.selectedMangaId);
  const readerSession = useLibraryStore((s) => s.readerSession);
  const backendStatus = useLibraryStore((s) => s.backendStatus);
  const watchlistMap = useLibraryStore((s) => s.watchlistMap);
  const openBookDetail = useLibraryStore((s) => s.openBookDetail);
  const checkBackendAndAutoSync = useLibraryStore(
    (s) => s.checkBackendAndAutoSync
  );
  const autoScanEnabled = useLibraryStore((s) => s.autoScanEnabled);
  const hydrateTheme = useThemeStore((s) => s.hydrateTheme);
  const hydrateAiSettings = useAiStore((s) => s.hydrateAiSettings);
  const dismissSourceIssue = useAiStore((s) => s.dismissSourceIssue);

  const [launchUpdate, setLaunchUpdate] = useState<UpdateCheckResult | null>(
    null
  );
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [bannerApplying, setBannerApplying] = useState(false);
  const [bannerProgress, setBannerProgress] = useState<{
    percent: number;
    stage: string;
  } | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    void notifyOtaAppReady();
    void hydrateTheme();
    void hydrateAiSettings();
    if (autoScanEnabled) {
      void checkBackendAndAutoSync();
    }
    void checkForAppUpdates().then((res) => {
      if (res.status === 'update-available') {
        setLaunchUpdate(res);
      }
    });
    void useLibraryStore.getState().checkWatchlistUpdates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrateTheme, hydrateAiSettings]);

  // Periodic 30-minute auto-scan when enabled
  useEffect(() => {
    if (!autoScanEnabled) return;
    const intervalId = window.setInterval(() => {
      void checkBackendAndAutoSync();
    }, 30 * 60 * 1000);
    return () => window.clearInterval(intervalId);
  }, [autoScanEnabled, checkBackendAndAutoSync]);

  useEffect(() => {
    if (backendStatus === 'connected') {
      dismissSourceIssue('Suwayomi Server');
    }
  }, [backendStatus, dismissSourceIssue]);

  // Native Android hardware back button: Reader -> Book Detail -> Home -> Exit
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      const state = useLibraryStore.getState();
      if (state.readerSession !== null) {
        state.closeReader();
        return;
      }
      if (state.selectedMangaId !== null) {
        state.closeBookDetail();
        return;
      }
      if (state.activeTab !== 'home') {
        state.setActiveTab('home');
        return;
      }
      void CapacitorApp.exitApp();
    });

    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  const inReader = readerSession !== null;
  const inBookDetail = selectedMangaId !== null && !inReader;
  const newChapterAlerts = Object.values(watchlistMap).filter(
    (w) => w.hasNewChapter
  );

  return (
    <div
      className="min-h-screen theme-transition"
      style={{
        backgroundColor: 'var(--bg-primary)',
        color: 'var(--text-primary)',
      }}
    >
      {!inReader &&
        !inBookDetail &&
        launchUpdate?.status === 'update-available' &&
        !bannerDismissed && (
          <div className="max-w-4xl mx-auto px-4 pt-3">
            <div
              className="yomi-card rounded-2xl p-3.5 border space-y-2.5"
              style={{ borderColor: 'var(--accent-primary)' }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold">
                    Yomi v{launchUpdate.latestVersion} is ready
                  </div>
                  {launchUpdate.releaseNotes && (
                    <p
                      className="text-[11px] line-clamp-2 mt-0.5"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {launchUpdate.releaseNotes}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss update banner"
                  onClick={() => setBannerDismissed(true)}
                  className="p-1 rounded-lg hover:bg-white/10 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {bannerProgress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-semibold">
                    <span>{bannerProgress.stage}</span>
                    <span>{bannerProgress.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/25">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${bannerProgress.percent}%`,
                        backgroundColor: 'var(--accent-primary)',
                      }}
                    />
                  </div>
                </div>
              )}

              {bannerError && (
                <div className="text-[11px] text-rose-400">{bannerError}</div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bannerApplying}
                  onClick={async () => {
                    setBannerApplying(true);
                    setBannerError(null);
                    const err = await applyUpdateAndReload(
                      launchUpdate,
                      (percent, stage) => setBannerProgress({ percent, stage })
                    );
                    if (err) {
                      setBannerError(err);
                      setBannerApplying(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Download className="w-3.5 h-3.5" />
                  {bannerApplying ? 'Updating...' : 'Update Now'}
                </button>

                {(launchUpdate.apkUrl || launchUpdate.downloadUrl) && (
                  <a
                    href={launchUpdate.apkUrl || launchUpdate.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Download APK
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

      {!inReader && !inBookDetail && newChapterAlerts.length > 0 && (
        <div className="max-w-4xl mx-auto px-4 pt-3">
          <div
            className="yomi-card rounded-2xl p-3 border flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--accent-primary)' }}
          >
            <div className="text-xs">
              <span
                className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold text-white mr-2"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                New Chapter
              </span>
              <span className="font-semibold">
                {newChapterAlerts[0].title}
                {newChapterAlerts.length > 1
                  ? ` + ${newChapterAlerts.length - 1} more`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openBookDetail(newChapterAlerts[0].mangaId)}
              className="px-3 py-1 rounded-xl text-[11px] font-bold text-white"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              Open
            </button>
          </div>
        </div>
      )}

      {!inReader && !inBookDetail && (
        <main className="min-h-screen yomi-main-safe">
          {activeTab === 'home' && <HomePage />}
          {activeTab === 'library' && <LibraryPage />}
          {activeTab === 'discover' && <DiscoverPage />}
          {activeTab === 'settings' && <SettingsPage />}
        </main>
      )}

      {/* Full-Screen Book Detail View */}
      {inBookDetail && <BookDetailView />}

      {/* Fixed 4-Tab Bottom Navigation Bar (unmounted inside Reader) */}
      {!inReader && !inBookDetail && <BottomNav />}

      {/* Distraction-Free Edge-to-Edge Reader */}
      {inReader && <ReaderView />}
    </div>
  );
}

export default App;
