import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect } from 'react';
import { notifyOtaAppReady } from './services/updater';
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
  const checkBackendAndAutoSync = useLibraryStore(
    (s) => s.checkBackendAndAutoSync
  );
  const autoScanEnabled = useLibraryStore((s) => s.autoScanEnabled);
  const hydrateTheme = useThemeStore((s) => s.hydrateTheme);
  const hydrateAiSettings = useAiStore((s) => s.hydrateAiSettings);
  const dismissSourceIssue = useAiStore((s) => s.dismissSourceIssue);

  useEffect(() => {
    void notifyOtaAppReady();
    void hydrateTheme();
    void hydrateAiSettings();
    if (autoScanEnabled) {
      void checkBackendAndAutoSync();
    }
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

  return (
    <div
      className="min-h-screen theme-transition"
      style={{
        backgroundColor: 'var(--bg-primary)',
        color: 'var(--text-primary)',
      }}
    >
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
