import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Languages,
  Loader2,
  MessageSquareQuote,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { fetchChapterPages, fetchChaptersForManga } from '../api/suwayomi';
import {
  cacheChapterLocally,
  getCachedChapterLocally,
  prefetchPagesAhead,
} from '../services/chapterCache';
import { getOfflineChapterPages } from '../services/offlineDownloads';
import {
  type ChapterRecapResult,
  type NarratePageResult,
  type TranslatePageResult,
  getChapterRecap,
  narratePage,
  translatePage,
} from '../services/workersAi';
import { useAiStore } from '../store/aiStore';
import { type ReaderSession, useLibraryStore } from '../store/libraryStore';
import type {
  ChapterItem,
  MangaEntry,
  ReaderLayoutMode,
  ReadingDirection,
  ScreenFitMode,
} from '../types/manga';

export const ReaderView: React.FC = () => {
  const readerSession = useLibraryStore((s) => s.readerSession);
  const catalog = useLibraryStore((s) => s.catalog);
  const recapFeatureEnabled = useAiStore((s) => s.features.recap);

  // Track initial series resume so Recap triggers once when resuming > Ch. 1,
  // without intrusively re-popping on every chapter turn inside the reader.
  const [autoRecapForMangaId, setAutoRecapForMangaId] = useState<string | null>(
    () =>
      readerSession && recapFeatureEnabled && readerSession.chapterNumber > 1
        ? `${readerSession.mangaId}:${readerSession.chapterNumber}`
        : null
  );

  const manga = useMemo(
    () =>
      readerSession
        ? catalog.find((m) => m.id === readerSession.mangaId) ?? null
        : null,
    [catalog, readerSession]
  );

  if (!readerSession || !manga) return null;

  const sessionKey = `${manga.id}:${readerSession.chapterNumber}`;
  const shouldAutoOpenRecap = autoRecapForMangaId === sessionKey;

  return (
    <ReaderCanvas
      key={`${manga.id}-${readerSession.chapterNumber}`}
      manga={manga}
      session={readerSession}
      initialRecapOpen={shouldAutoOpenRecap}
      onDismissInitialRecap={() => setAutoRecapForMangaId(null)}
    />
  );
};

const ReaderCanvas: React.FC<{
  manga: MangaEntry;
  session: ReaderSession;
  initialRecapOpen: boolean;
  onDismissInitialRecap: () => void;
}> = ({ manga, session, initialRecapOpen, onDismissInitialRecap }) => {
  const readerSettings = useLibraryStore((s) => s.readerSettings);
  const closeReader = useLibraryStore((s) => s.closeReader);
  const openReader = useLibraryStore((s) => s.openReader);
  const updateReadingProgress = useLibraryStore((s) => s.updateReadingProgress);
  const flushReadingProgressSync = useLibraryStore(
    (s) => s.flushReadingProgressSync
  );
  const updateReaderSettings = useLibraryStore((s) => s.updateReaderSettings);
  const getDefaultLayoutForManga = useLibraryStore(
    (s) => s.getDefaultLayoutForManga
  );

  const aiFeatures = useAiStore((s) => s.features);
  const targetLang = useAiStore((s) => s.targetLang);

  const [chapters, setChapters] = useState<ChapterItem[]>([]);
  const [loadedChapterState, setLoadedChapterState] = useState<{
    chapterId: string;
    pages: string[];
    cached: boolean;
  }>({ chapterId: '', pages: [], cached: false });
  const [currentPage, setCurrentPage] = useState<number>(() => {
    if (session.page > 1) return session.page;
    const saved = useLibraryStore.getState().progressMap[manga.id];
    if (
      saved &&
      saved.currentChapterNumber === session.chapterNumber &&
      saved.currentPage > 1
    ) {
      return saved.currentPage;
    }
    return 1;
  });
  const hasUserNavigatedRef = useRef(false);
  const hasRestoredSuwayomiPageRef = useRef(false);
  const hasRestoredScrollRef = useRef<string | null>(null);
  const isRestoringScrollRef = useRef(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Smart format-aware layout mode initialized per Manga (RTL) vs Manhwa (Webtoon)
  const [layoutMode, setLayoutMode] = useState<ReaderLayoutMode>(() =>
    getDefaultLayoutForManga(manga)
  );
  const [screenFit, setScreenFit] = useState<ScreenFitMode>(
    readerSettings.screenFit
  );
  const [brightness, setBrightness] = useState<number>(
    readerSettings.brightness
  );
  const [nightFilter, setNightFilter] = useState<boolean>(
    readerSettings.nightFilterEnabled
  );
  const [nightWarmth, setNightWarmth] = useState<number>(
    readerSettings.nightFilterWarmth
  );
  const [autoScroll, setAutoScroll] = useState<boolean>(
    readerSettings.autoScrollEnabled
  );
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(
    readerSettings.autoScrollSpeed
  );

  // Reader AI States (key-derived loading states prevent cascading setState-in-effect renders)
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [translationState, setTranslationState] = useState<{
    key: string;
    result: TranslatePageResult | null;
  }>({ key: '', result: null });

  const [recapModalOpen, setRecapModalOpen] = useState<boolean>(
    initialRecapOpen && aiFeatures.recap && session.chapterNumber > 1
  );
  const [recapState, setRecapState] = useState<{
    key: string;
    result: ChapterRecapResult | null;
  }>({ key: '', result: null });
  const [manualRecapRefreshing, setManualRecapRefreshing] = useState(false);

  const [narrationOpen, setNarrationOpen] = useState(false);
  const [narrationState, setNarrationState] = useState<{
    key: string;
    result: NarratePageResult | null;
    inheritedSpeakers: string[];
  }>({ key: '', result: null, inheritedSpeakers: [] });
  const [manualNarrationRefreshing, setManualNarrationRefreshing] =
    useState(false);
  const [speakingTts, setSpeakingTts] = useState(false);

  // Speaker continuity map keyed by 1-based page number -> detected speakers
  const pageSpeakersRef = useRef<Record<number, string[]>>({});

  const webtoonContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const touchStartX = useRef<number | null>(null);
  const lastTapTimeRef = useRef<number>(0);

  // Stop any browser TTS when closing narration or unmounting
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Load chapter list once per manga
  useEffect(() => {
    let cancelled = false;
    fetchChaptersForManga(manga).then((list) => {
      if (!cancelled) setChapters(list);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manga.id]);

  const currentChapter = useMemo(() => {
    const fromLoaded = chapters.find((c) => c.number === session.chapterNumber);
    if (fromLoaded) return fromLoaded;
    const fromManga = manga.chapters?.find(
      (c) => c.number === session.chapterNumber
    );
    if (fromManga) return fromManga;
    const saved = useLibraryStore.getState().progressMap[manga.id];
    const fallbackId =
      session.chapterId ??
      (saved?.currentChapterNumber === session.chapterNumber &&
      saved.currentChapterId
        ? saved.currentChapterId
        : `${session.mangaId}-ch-${session.chapterNumber}`);
    return {
      id: fallbackId,
      mangaId: session.mangaId,
      number: session.chapterNumber,
      title: `Chapter ${session.chapterNumber}`,
      uploadedAt: manga.updatedAt,
      pageCount: manga.format === 'Manga' ? 19 : 14,
    };
  }, [
    chapters,
    manga.chapters,
    manga.id,
    session.chapterId,
    session.chapterNumber,
    session.mangaId,
    manga.format,
    manga.updatedAt,
  ]);

  // If Suwayomi chapter metadata arrives with lastPageRead and user hasn't navigated yet,
  // restore from chapter.lastPageRead if we were still at page 1 with no local progress.
  useEffect(() => {
    if (hasRestoredSuwayomiPageRef.current || hasUserNavigatedRef.current) return;
    if (session.page > 1) {
      hasRestoredSuwayomiPageRef.current = true;
      return;
    }
    const saved = useLibraryStore.getState().progressMap[manga.id];
    if (
      saved &&
      saved.currentChapterNumber === session.chapterNumber &&
      saved.currentPage > 1
    ) {
      hasRestoredSuwayomiPageRef.current = true;
      return;
    }
    const suwayomiLastPage =
      'lastPageRead' in currentChapter ? currentChapter.lastPageRead : undefined;
    if (typeof suwayomiLastPage === 'number' && suwayomiLastPage > 0) {
      hasRestoredSuwayomiPageRef.current = true;
      setCurrentPage(suwayomiLastPage + 1);
    }
  }, [currentChapter, manga.id, session.chapterNumber, session.page]);

  const mangaRef = useRef(manga);
  useEffect(() => {
    mangaRef.current = manga;
  }, [manga]);

  const loadChapterPages = useCallback(async () => {
    setLoadedChapterState({
      chapterId: '',
      pages: [],
      cached: false,
    });

    const offlinePages = await getOfflineChapterPages(
      currentChapter.id,
      mangaRef.current.id,
      currentChapter.number
    );
    if (offlinePages && offlinePages.length > 0) {
      setLoadedChapterState({
        chapterId: currentChapter.id,
        pages: offlinePages,
        cached: true,
      });
      setCurrentPage((p) => Math.min(Math.max(p, 1), offlinePages.length));
      return;
    }

    const cached = await getCachedChapterLocally(currentChapter.id);
    if (cached && cached.length > 0) {
      setLoadedChapterState({
        chapterId: currentChapter.id,
        pages: cached,
        cached: true,
      });
      setCurrentPage((p) => Math.min(Math.max(p, 1), cached.length));
      return;
    }

    const fetched = await fetchChapterPages(mangaRef.current, currentChapter);
    setLoadedChapterState({
      chapterId: currentChapter.id,
      pages: fetched,
      cached: false,
    });
    if (fetched.length > 0) {
      setCurrentPage((p) => Math.min(Math.max(p, 1), fetched.length));
      void cacheChapterLocally(currentChapter.id, mangaRef.current.id, fetched).then(() => {
        setLoadedChapterState((prev) =>
          prev.chapterId === currentChapter.id ? { ...prev, cached: true } : prev
        );
      });
    }
  }, [currentChapter]);

  // Load pages from offlineDownloads -> local cache -> Suwayomi
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const offlinePages = await getOfflineChapterPages(
        currentChapter.id,
        mangaRef.current.id,
        currentChapter.number
      );
      if (offlinePages && offlinePages.length > 0) {
        if (!cancelled) {
          setLoadedChapterState({
            chapterId: currentChapter.id,
            pages: offlinePages,
            cached: true,
          });
          setCurrentPage((p) => Math.min(Math.max(p, 1), offlinePages.length));
        }
        return;
      }

      const cached = await getCachedChapterLocally(currentChapter.id);
      if (cached && cached.length > 0) {
        if (!cancelled) {
          setLoadedChapterState({
            chapterId: currentChapter.id,
            pages: cached,
            cached: true,
          });
          setCurrentPage((p) => Math.min(Math.max(p, 1), cached.length));
        }
        return;
      }

      const fetched = await fetchChapterPages(mangaRef.current, currentChapter);
      if (cancelled) return;
      setLoadedChapterState({
        chapterId: currentChapter.id,
        pages: fetched,
        cached: false,
      });
      if (fetched.length > 0) {
        setCurrentPage((p) => Math.min(Math.max(p, 1), fetched.length));
      }

      // Persist chapter pages quietly in IndexedDB / Capacitor Filesystem
      if (fetched.length > 0) {
        void cacheChapterLocally(
          currentChapter.id,
          mangaRef.current.id,
          fetched
        ).then(() => {
          if (!cancelled) {
            setLoadedChapterState((prev) =>
              prev.chapterId === currentChapter.id
                ? { ...prev, cached: true }
                : prev
            );
          }
        });
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [currentChapter]);

  const loadingPages = loadedChapterState.chapterId !== currentChapter.id;
  const pages = loadedChapterState.pages;
  const chapterCached = loadedChapterState.cached;

  const readingDirection: ReadingDirection =
    layoutMode === 'webtoon'
      ? 'vertical'
      : layoutMode === 'ltr'
        ? 'ltr'
        : 'rtl';

  // Build strictly spoiler-safe synopses (< currentChapter.number) for /recap
  const priorSynopses = useMemo(() => {
    const list: string[] = [manga.synopsis];
    const priorChapters = chapters
      .filter((c) => c.number < currentChapter.number)
      .sort((a, b) => a.number - b.number)
      .slice(-5);
    priorChapters.forEach((ch) => {
      list.push(`Ch. ${ch.number}: ${ch.title}`);
    });
    return list;
  }, [manga.synopsis, chapters, currentChapter.number]);

  const recapRequestKey = `${manga.id}:ch${currentChapter.number}`;
  const recapData =
    recapState.key === recapRequestKey ? recapState.result : null;
  const recapLoading =
    recapModalOpen &&
    (recapState.key !== recapRequestKey || manualRecapRefreshing);

  const loadChapterRecap = useCallback(async () => {
    setManualRecapRefreshing(true);
    const result = await getChapterRecap({
      seriesTitle: manga.title,
      chapterNumber: currentChapter.number,
      synopses: priorSynopses,
    });
    setRecapState({ key: recapRequestKey, result });
    setManualRecapRefreshing(false);
  }, [manga.title, currentChapter.number, priorSynopses, recapRequestKey]);

  useEffect(() => {
    if (!recapModalOpen || recapState.key === recapRequestKey) return;
    let cancelled = false;
    void getChapterRecap({
      seriesTitle: manga.title,
      chapterNumber: currentChapter.number,
      synopses: priorSynopses,
    }).then((result) => {
      if (!cancelled) {
        setRecapState({ key: recapRequestKey, result });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    recapModalOpen,
    recapState.key,
    recapRequestKey,
    manga.title,
    currentChapter.number,
    priorSynopses,
  ]);

  // Page Translation Overlay effect: translates active page whenever toggled on
  const translationRequestKey = `${manga.id}:${currentChapter.id}:p${currentPage}:${targetLang}`;
  const translationResult =
    translationState.key === translationRequestKey
      ? translationState.result
      : null;
  const translatingPage =
    translationEnabled &&
    aiFeatures.pageTranslation &&
    !loadingPages &&
    pages.length > 0 &&
    translationState.key !== translationRequestKey;

  useEffect(() => {
    if (
      !translationEnabled ||
      !aiFeatures.pageTranslation ||
      loadingPages ||
      pages.length === 0
    ) {
      return;
    }

    const activeImage = pages[currentPage - 1];
    if (!activeImage) return;

    let cancelled = false;
    const cacheKey = `${manga.id}:${currentChapter.id}:p${currentPage}`;
    void translatePage({
      image: activeImage,
      targetLang,
      cacheKey,
    }).then((res) => {
      if (!cancelled) {
        setTranslationState({ key: translationRequestKey, result: res });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    translationEnabled,
    aiFeatures.pageTranslation,
    loadingPages,
    pages,
    currentPage,
    manga.id,
    currentChapter.id,
    targetLang,
    translationRequestKey,
  ]);

  // Dramatic Page Narration effect: respects readingDirection and previousPageSpeakers
  const narrationRequestKey = `${manga.id}:${currentChapter.id}:p${currentPage}:${readingDirection}`;
  const narrationData =
    narrationState.key === narrationRequestKey ? narrationState.result : null;
  const inheritedSpeakers =
    narrationState.key === narrationRequestKey
      ? narrationState.inheritedSpeakers
      : [];
  const narrationLoading =
    narrationOpen &&
    aiFeatures.narration &&
    !loadingPages &&
    pages.length > 0 &&
    (narrationState.key !== narrationRequestKey || manualNarrationRefreshing);

  const runPageNarration = useCallback(async () => {
    if (loadingPages || pages.length === 0) return;
    const activeImage = pages[currentPage - 1];
    if (!activeImage) return;

    const prevSpeakers = pageSpeakersRef.current[currentPage - 1] ?? [];
    setManualNarrationRefreshing(true);

    const res = await narratePage({
      image: activeImage,
      readingDirection,
      previousPageSpeakers: prevSpeakers,
    });

    if (res.detectedSpeakers.length > 0) {
      pageSpeakersRef.current[currentPage] = res.detectedSpeakers;
    }
    setNarrationState({
      key: narrationRequestKey,
      result: res,
      inheritedSpeakers: prevSpeakers,
    });
    setManualNarrationRefreshing(false);
  }, [
    loadingPages,
    pages,
    currentPage,
    readingDirection,
    narrationRequestKey,
  ]);

  useEffect(() => {
    if (!narrationOpen || !aiFeatures.narration || loadingPages || pages.length === 0) {
      return;
    }
    let cancelled = false;
    const activeImage = pages[currentPage - 1];
    if (!activeImage) return;

    const prevSpeakers = pageSpeakersRef.current[currentPage - 1] ?? [];

    void narratePage({
      image: activeImage,
      readingDirection,
      previousPageSpeakers: prevSpeakers,
    }).then((res) => {
      if (cancelled) return;
      if (res.detectedSpeakers.length > 0) {
        pageSpeakersRef.current[currentPage] = res.detectedSpeakers;
      }
      setNarrationState({
        key: narrationRequestKey,
        result: res,
        inheritedSpeakers: prevSpeakers,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    narrationOpen,
    aiFeatures.narration,
    loadingPages,
    pages,
    currentPage,
    readingDirection,
    narrationRequestKey,
  ]);

  const handleToggleSpeech = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingTts) {
      window.speechSynthesis.cancel();
      setSpeakingTts(false);
      return;
    }
    if (!narrationData) return;

    window.speechSynthesis.cancel();
    const scriptParts = [
      narrationData.dramaticNarration,
      ...narrationData.dialogueLines.map((d) => `${d.speaker} says: ${d.line}`),
    ];
    const utterance = new SpeechSynthesisUtterance(scriptParts.join(' '));
    utterance.rate = 0.98;
    utterance.onend = () => setSpeakingTts(false);
    utterance.onerror = () => setSpeakingTts(false);
    setSpeakingTts(true);
    window.speechSynthesis.speak(utterance);
  };

  // Silent background prefetcher: buffer 3 pages ahead
  useEffect(() => {
    if (pages.length === 0) return;
    prefetchPagesAhead(pages, currentPage - 1, 3);
  }, [pages, currentPage]);

  // Persist reading progress whenever page or chapter updates
  const latestProgressRef = useRef({
    mangaId: manga.id,
    chapterNumber: currentChapter.number,
    chapterId: currentChapter.id,
    page: currentPage,
    totalPages: pages.length,
  });
  latestProgressRef.current = {
    mangaId: manga.id,
    chapterNumber: currentChapter.number,
    chapterId: currentChapter.id,
    page: currentPage,
    totalPages: pages.length,
  };

  useEffect(() => {
    if (pages.length === 0) return;
    updateReadingProgress(
      manga.id,
      currentChapter.number,
      currentChapter.id,
      currentPage,
      pages.length
    );
  }, [
    manga.id,
    currentChapter.id,
    currentChapter.number,
    currentPage,
    pages.length,
    updateReadingProgress,
  ]);

  // Immediately persist & flush to Suwayomi on background, lock, or pagehide
  useEffect(() => {
    const flushNow = () => {
      const snap = latestProgressRef.current;
      if (snap.totalPages <= 0) return;
      flushReadingProgressSync(
        snap.mangaId,
        snap.chapterNumber,
        snap.chapterId,
        snap.page,
        snap.totalPages
      );
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    const onPageHide = () => {
      flushNow();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    let appStateHandle: Promise<{ remove: () => Promise<void> }> | null = null;
    if (Capacitor.isNativePlatform()) {
      appStateHandle = CapacitorApp.addListener(
        'appStateChange',
        ({ isActive }) => {
          if (!isActive) {
            flushNow();
          }
        }
      );
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      if (appStateHandle) {
        void appStateHandle.then((h) => h.remove());
      }
    };
  }, [flushReadingProgressSync]);

  const totalPages = Math.max(pages.length, 1);

  const goToChapter = useCallback(
    (targetNumber: number) => {
      const clamped = Math.max(
        1,
        Math.min(targetNumber, Math.max(manga.totalChapters, chapters.length))
      );
      onDismissInitialRecap();
      openReader(manga.id, clamped, 1);
      if (webtoonContainerRef.current) {
        webtoonContainerRef.current.scrollTop = 0;
      }
    },
    [
      manga.id,
      manga.totalChapters,
      chapters.length,
      openReader,
      onDismissInitialRecap,
    ]
  );

  const stepPage = useCallback(
    (delta: number) => {
      const increment = layoutMode === 'spread' ? delta * 2 : delta;
      const next = currentPage + increment;
      if (next > totalPages) {
        if (currentChapter.number < manga.totalChapters) {
          goToChapter(currentChapter.number + 1);
        }
        return;
      }
      if (next < 1) {
        if (currentChapter.number > 1) {
          goToChapter(currentChapter.number - 1);
        }
        return;
      }
      hasUserNavigatedRef.current = true;
      setCurrentPage(next);
    },
    [
      layoutMode,
      currentPage,
      totalPages,
      manga.totalChapters,
      currentChapter.number,
      goToChapter,
    ]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (recapModalOpen) {
          setRecapModalOpen(false);
          onDismissInitialRecap();
        } else if (narrationOpen) {
          setNarrationOpen(false);
        } else if (drawerOpen) {
          setDrawerOpen(false);
        } else {
          closeReader();
        }
        return;
      }
      if (recapModalOpen || layoutMode === 'webtoon') return;
      if (e.key === 'ArrowRight') {
        stepPage(layoutMode === 'rtl' ? -1 : 1);
      } else if (e.key === 'ArrowLeft') {
        stepPage(layoutMode === 'rtl' ? 1 : -1);
      } else if (e.key === ' ') {
        e.preventDefault();
        stepPage(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    recapModalOpen,
    narrationOpen,
    drawerOpen,
    closeReader,
    layoutMode,
    stepPage,
    onDismissInitialRecap,
  ]);

  // Continuous auto-scroll in Webtoon mode (or smooth paged timer)
  useEffect(() => {
    if (!autoScroll || loadingPages || recapModalOpen) return;
    if (layoutMode === 'webtoon') {
      let rafId = 0;
      const tick = () => {
        const el = webtoonContainerRef.current;
        if (el) {
          el.scrollTop += autoScrollSpeed * 0.65;
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(rafId);
    }

    const intervalMs = Math.max(1200, 6500 - autoScrollSpeed * 500);
    const timer = window.setInterval(() => {
      stepPage(1);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    autoScroll,
    autoScrollSpeed,
    layoutMode,
    loadingPages,
    recapModalOpen,
    stepPage,
  ]);

  // Scroll to saved page element once images mount in vertical/webtoon mode
  useEffect(() => {
    if (
      layoutMode !== 'webtoon' ||
      loadingPages ||
      pages.length === 0 ||
      hasRestoredScrollRef.current === currentChapter.id
    ) {
      return;
    }

    const targetIdx = Math.min(Math.max(currentPage - 1, 0), pages.length - 1);
    if (targetIdx === 0) {
      hasRestoredScrollRef.current = currentChapter.id;
      return;
    }

    isRestoringScrollRef.current = true;
    const scrollToTarget = () => {
      const node = pageRefs.current[targetIdx];
      const container = webtoonContainerRef.current;
      if (node && container) {
        container.scrollTop = node.offsetTop;
      }
    };

    const rafId = window.requestAnimationFrame(() => {
      scrollToTarget();
    });
    const timerId = window.setTimeout(() => {
      scrollToTarget();
      hasRestoredScrollRef.current = currentChapter.id;
      isRestoringScrollRef.current = false;
    }, 280);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [layoutMode, loadingPages, pages.length, currentChapter.id, currentPage]);

  // Track visible page while scrolling Webtoon continuous strip
  const handleWebtoonScroll = useCallback(() => {
    if (isRestoringScrollRef.current) return;
    const container = webtoonContainerRef.current;
    if (!container || pages.length === 0) return;

    const midY = container.scrollTop + container.clientHeight * 0.4;
    let bestPage = 1;
    for (let i = 0; i < pageRefs.current.length; i++) {
      const node = pageRefs.current[i];
      if (!node) continue;
      if (node.offsetTop <= midY) {
        bestPage = i + 1;
      } else {
        break;
      }
    }
    hasUserNavigatedRef.current = true;
    setCurrentPage(bestPage);
  }, [pages.length]);

  const progressPct = Math.min(
    100,
    Math.max(2, (currentPage / totalPages) * 100)
  );

  // Double-tap anywhere on the canvas to reveal/hide right-side controls;
  // single-tap left/right edges steps pages in paged/spread modes.
  const handleCanvasTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (drawerOpen) {
      setDrawerOpen(false);
      return;
    }

    const now = Date.now();
    if (now - lastTapTimeRef.current < 300) {
      lastTapTimeRef.current = 0;
      setControlsVisible((v) => !v);
      return;
    }
    lastTapTimeRef.current = now;

    if (layoutMode === 'webtoon') return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.35) {
      stepPage(layoutMode === 'rtl' ? 1 : -1);
    } else if (relX > 0.65) {
      stepPage(layoutMode === 'rtl' ? -1 : 1);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (layoutMode === 'webtoon' || touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) > 48) {
      if (dx < 0) stepPage(layoutMode === 'rtl' ? -1 : 1);
      else stepPage(layoutMode === 'rtl' ? 1 : -1);
    }
  };

  const imageFitClass =
    screenFit === 'width'
      ? 'w-full h-auto max-w-4xl mx-auto object-contain'
      : screenFit === 'crop'
        ? 'w-screen h-screen object-cover'
        : 'max-w-full max-h-screen w-auto h-auto object-contain mx-auto';

  const currentIdx = currentPage - 1;
  const spreadPair =
    layoutMode === 'spread'
      ? currentIdx + 1 < pages.length
        ? [pages[currentIdx + 1], pages[currentIdx]]
        : [pages[currentIdx]]
      : [];

  const anyReaderAiEnabled =
    aiFeatures.pageTranslation || aiFeatures.narration || aiFeatures.recap;

  return (
    <div className="fixed inset-0 z-50 bg-black select-none overflow-hidden">
      {/* Razor-thin 1.5px Left Progress Rail flush against left screen boundary */}
      <div
        aria-hidden="true"
        className="fixed left-0 top-0 bottom-0 w-[1.5px] z-30 pointer-events-none bg-white/10"
      >
        <div
          className="w-full transition-all duration-150"
          style={{
            height: `${progressPct}%`,
            backgroundColor: '#3B82F6',
            boxShadow: '0 0 8px rgba(59, 130, 246, 0.85)',
          }}
        />
      </div>

      {/* 100% Full-Bleed Edge-to-Edge Canvas (zero intrusive popups on tap) */}
      <div
        onClick={handleCanvasTap}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="w-full h-full relative"
        style={{
          filter: `brightness(${brightness})`,
        }}
      >
        {loadingPages ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white/70">
            <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-blue-500 animate-spin" />
            <span className="text-xs font-medium tracking-wide">
              Loading Ch. {currentChapter.number}...
            </span>
          </div>
        ) : pages.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
            <p className="text-sm font-bold">
              Could not load chapter pages from {manga.sourceName}
            </p>
            <p className="text-xs text-white/60 max-w-sm">
              Check your Suwayomi LAN connection or verify the source extension
              in Settings.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void loadChapterPages()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
              <button
                type="button"
                onClick={closeReader}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-white/20"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            </div>
          </div>
        ) : layoutMode === 'webtoon' ? (
          <div
            ref={webtoonContainerRef}
            onScroll={handleWebtoonScroll}
            className="w-full h-full overflow-y-auto no-scrollbar"
          >
            <div className="w-full max-w-3xl mx-auto flex flex-col">
              {pages.map((src, idx) => (
                <div
                  key={`${currentChapter.id}-p-${idx}`}
                  ref={(el) => {
                    pageRefs.current[idx] = el;
                  }}
                  className="w-full relative"
                >
                  <img
                    src={src}
                    alt={`Page ${idx + 1}`}
                    loading="eager"
                    className={
                      screenFit === 'crop'
                        ? 'w-full h-auto object-cover block'
                        : 'w-full h-auto object-contain block'
                    }
                  />
                </div>
              ))}

              {/* End-of-Chapter Previous / Next Navigation */}
              <div className="w-full px-4 py-8 flex items-center justify-between gap-3 bg-black/90 border-t border-white/10">
                <button
                  type="button"
                  disabled={currentChapter.number <= 1}
                  onClick={() => goToChapter(currentChapter.number - 1)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-bold border border-white/15 text-white bg-white/5 hover:bg-white/10 disabled:opacity-35"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous Chapter
                </button>
                <button
                  type="button"
                  disabled={
                    currentChapter.number >=
                    Math.max(manga.totalChapters, chapters.length)
                  }
                  onClick={() => goToChapter(currentChapter.number + 1)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-bold text-white disabled:opacity-35"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  Next Chapter
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : layoutMode === 'spread' ? (
          <div className="w-full h-full flex items-center justify-center gap-1 px-1">
            {spreadPair.map((src, idx) => (
              <img
                key={`${currentChapter.id}-sp-${idx}`}
                src={src}
                alt={`Spread page ${idx + 1}`}
                className="max-h-screen max-w-[49.5vw] w-auto h-auto object-contain"
              />
            ))}
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center overflow-auto no-scrollbar">
            <img
              src={pages[currentIdx]}
              alt={`Page ${currentPage}`}
              className={imageFitClass}
            />
          </div>
        )}
      </div>

      {/* Page Translation Overlay Layer (/translate-page) */}
      {translationEnabled && aiFeatures.pageTranslation && !loadingPages && (
        <div className="fixed inset-0 z-25 pointer-events-none">
          {/* Top-left Translation Status Pill */}
          <div className="pointer-events-auto fixed top-3.5 left-3.5 max-w-xs rounded-2xl px-3 py-2 bg-black/82 backdrop-blur-md border border-emerald-400/35 text-white shadow-2xl space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                {translatingPage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Languages className="w-3.5 h-3.5" />
                )}
                {translatingPage
                  ? `Translating Page ${currentPage} → ${targetLang}...`
                  : `${targetLang} Overlay • Page ${currentPage}`}
              </span>
              <button
                type="button"
                aria-label="Hide translation overlay"
                onClick={() => setTranslationEnabled(false)}
                className="p-0.5 rounded hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5 text-white/70" />
              </button>
            </div>
            {translationResult?.statusNote && (
              <p className="text-[10px] text-amber-300/90 leading-snug">
                {translationResult.statusNote}
              </p>
            )}
          </div>

          {/* Positioned Speech-Bubble Overlays */}
          {!translatingPage &&
            translationResult?.segments.map((seg) => (
              <div
                key={seg.id}
                style={{
                  left: `${seg.xPercent}%`,
                  top: `${seg.yPercent}%`,
                }}
                className="-translate-x-1/2 -translate-y-1/2 absolute max-w-[78vw] sm:max-w-sm px-3.5 py-2 rounded-2xl bg-slate-950/88 backdrop-blur-md border border-white/25 text-white shadow-2xl"
              >
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 py-0.2 rounded bg-emerald-500/25 text-emerald-300">
                    {seg.speaker || seg.type}
                  </span>
                  {translationResult.cached && (
                    <span className="text-[9px] text-white/50">Cached</span>
                  )}
                </div>
                <p className="text-xs sm:text-sm font-semibold leading-snug">
                  {seg.translatedText}
                </p>
                {seg.originalText &&
                  seg.originalText !== seg.translatedText && (
                    <p className="text-[10px] text-white/55 mt-0.5 line-clamp-1">
                      {seg.originalText}
                    </p>
                  )}
              </div>
            ))}
        </div>
      )}

      {/* Warm Amber Night Filter Overlay */}
      {nightFilter && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-20 pointer-events-none"
          style={{
            backgroundColor: `rgba(245, 158, 11, ${nightWarmth})`,
            mixBlendMode: 'multiply',
          }}
        />
      )}

      {/* Dramatic Page Narration & Dialogue Breakdown Panel (/narrate-page) */}
      {narrationOpen && aiFeatures.narration && (
        <section
          aria-label="AI Page Narration"
          className="fixed left-3.5 bottom-16 z-35 w-[calc(100vw-1.75rem)] sm:w-96 max-h-[62vh] overflow-y-auto rounded-2xl p-4 bg-slate-950/92 backdrop-blur-xl border border-white/15 text-white shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquareQuote className="w-4 h-4 text-violet-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">
                  Page {currentPage} Narration
                </div>
                <div className="text-[10px] text-white/60">
                  {readingDirection === 'rtl'
                    ? 'RTL Manga Order'
                    : readingDirection === 'vertical'
                      ? 'Vertical Webtoon Order'
                      : 'LTR Comic Order'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleToggleSpeech}
                disabled={narrationLoading || !narrationData}
                title={speakingTts ? 'Stop voice playback' : 'Speak narration'}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40"
              >
                {speakingTts ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-violet-300" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void runPageNarration()}
                disabled={narrationLoading}
                title="Re-analyze page"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${narrationLoading ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                aria-label="Close narration panel"
                onClick={() => {
                  if (
                    typeof window !== 'undefined' &&
                    'speechSynthesis' in window
                  ) {
                    window.speechSynthesis.cancel();
                  }
                  setSpeakingTts(false);
                  setNarrationOpen(false);
                }}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {inheritedSpeakers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-[10px] text-violet-200/85">
              <span className="text-white/50">Prev. page speakers:</span>
              {inheritedSpeakers.map((sp) => (
                <span
                  key={sp}
                  className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/25 font-semibold"
                >
                  {sp}
                </span>
              ))}
            </div>
          )}

          {narrationLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/70">
              <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
              <span>Analyzing panel flow &amp; speakers...</span>
            </div>
          ) : narrationData ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/25 text-violet-200">
                  {narrationData.mood}
                </span>
                <span className="text-[10px] text-white/60 truncate">
                  {narrationData.sceneSetting}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-white/90 italic border-l-2 border-violet-400/70 pl-2.5">
                {narrationData.dramaticNarration}
              </p>

              {narrationData.dialogueLines.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-white/50">
                    Panel Dialogue Breakdown
                  </div>
                  {narrationData.dialogueLines.map((line, i) => (
                    <div
                      key={`${line.panelOrder}-${i}`}
                      className="rounded-xl p-2.5 bg-white/6 border border-white/10 space-y-0.5"
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-bold text-violet-300">
                          #{line.panelOrder} • {line.speaker}
                        </span>
                        <span className="text-white/55">{line.emotion}</span>
                      </div>
                      <p className="text-xs text-white/95 leading-snug">
                        “{line.line}”
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {narrationData.sfxNotes.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {narrationData.sfxNotes.map((sfx) => (
                    <span
                      key={sfx}
                      className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-amber-500/15 text-amber-300 border border-amber-400/20"
                    >
                      SFX: {sfx}
                    </span>
                  ))}
                </div>
              )}

              {narrationData.statusNote && (
                <p className="text-[10px] text-amber-300/85">
                  {narrationData.statusNote}
                </p>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* End-of-Chapter Previous / Next Bar for Paged & Spread Modes */}
      {!loadingPages &&
        pages.length > 0 &&
        layoutMode !== 'webtoon' &&
        currentPage >= totalPages && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-2 rounded-2xl bg-black/85 backdrop-blur-md border border-white/15 shadow-2xl">
            <button
              type="button"
              disabled={currentChapter.number <= 1}
              onClick={() => goToChapter(currentChapter.number - 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white border border-white/15 disabled:opacity-35"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev Ch.
            </button>
            <button
              type="button"
              disabled={
                currentChapter.number >=
                Math.max(manga.totalChapters, chapters.length)
              }
              onClick={() => goToChapter(currentChapter.number + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-35"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              Next Ch.
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      {/* Right-Side Reader Controls (hidden by default; double-tap screen to reveal) */}
      {controlsVisible && (
        <div className="fixed right-3.5 bottom-4 z-30 flex flex-col items-end gap-2">
          {anyReaderAiEnabled && (
            <div className="flex flex-col items-end gap-1.5">
              {aiFeatures.pageTranslation && (
                <button
                  type="button"
                  onClick={() => setTranslationEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold backdrop-blur-md border shadow-xl transition active:scale-95 ${
                    translationEnabled
                      ? 'bg-emerald-600/90 text-white border-emerald-400/60'
                      : 'bg-black/75 text-white/90 border-white/15 hover:bg-black/90'
                  }`}
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span>Translate</span>
                </button>
              )}

              {aiFeatures.narration && (
                <button
                  type="button"
                  onClick={() => setNarrationOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold backdrop-blur-md border shadow-xl transition active:scale-95 ${
                    narrationOpen
                      ? 'bg-violet-600/90 text-white border-violet-400/60'
                      : 'bg-black/75 text-white/90 border-white/15 hover:bg-black/90'
                  }`}
                >
                  <MessageSquareQuote className="w-3.5 h-3.5" />
                  <span>Narrate</span>
                </button>
              )}

              {aiFeatures.recap && currentChapter.number > 1 && (
                <button
                  type="button"
                  onClick={() => setRecapModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold text-white/90 bg-black/75 hover:bg-black/90 backdrop-blur-md border border-white/15 shadow-xl transition active:scale-95"
                >
                  <BookOpenCheck className="w-3.5 h-3.5 text-amber-400" />
                  <span>Recap</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open reader controls"
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-bold tracking-wide text-white/95 bg-black/75 backdrop-blur-md border border-white/15 shadow-xl transition hover:bg-black/90 active:scale-95"
          >
            <span>
              Ch. {currentChapter.number} • Page {currentPage}/{totalPages}
            </span>
            <SlidersHorizontal className="w-3 h-3 text-blue-400" />
          </button>
        </div>
      )}

      {/* Spoiler-Safe Chapter Recap Modal when resuming a series (/recap) */}
      {recapModalOpen && aiFeatures.recap && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Spoiler-safe story recap"
            className="yomi-card w-full max-w-lg rounded-2xl p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={manga.coverUrl}
                  alt={manga.title}
                  className="w-11 h-14 rounded-xl object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0">
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    Spoiler-Safe • Locked Before Ch. {currentChapter.number}
                  </span>
                  <h3 className="text-sm sm:text-base font-extrabold truncate mt-1">
                    Resuming {manga.title}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close recap"
                onClick={() => {
                  setRecapModalOpen(false);
                  onDismissInitialRecap();
                }}
                className="p-1.5 rounded-lg border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {recapLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2.5">
                <Loader2
                  className="w-6 h-6 animate-spin"
                  style={{ color: 'var(--accent-primary)' }}
                />
                <p
                  className="text-xs font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Synthesizing spoiler-guarded recap up to Ch.{' '}
                  {Math.max(1, currentChapter.number - 1)}...
                </p>
              </div>
            ) : recapData ? (
              <div className="space-y-3">
                <div className="text-xs font-bold">{recapData.headline}</div>
                <p
                  className="text-xs sm:text-sm leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {recapData.recap}
                </p>

                {recapData.keyPoints.length > 0 && (
                  <div
                    className="rounded-xl p-3 border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Key Story Threads So Far
                    </div>
                    <ul className="space-y-1 text-xs">
                      {recapData.keyPoints.map((pt, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span style={{ color: 'var(--accent-primary)' }}>
                            •
                          </span>
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {pt}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recapData.activeCharacters.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {recapData.activeCharacters.map((char) => (
                      <span
                        key={char}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold border"
                        style={{
                          backgroundColor: 'var(--bg-primary)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        {char}
                      </span>
                    ))}
                  </div>
                )}

                {recapData.statusNote && (
                  <p
                    className="text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {recapData.statusNote}
                  </p>
                )}
              </div>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => void loadChapterRecap()}
                disabled={recapLoading}
                className="px-3 py-2 rounded-xl text-xs font-semibold border disabled:opacity-50"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecapModalOpen(false);
                  onDismissInitialRecap();
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Continue Ch. {currentChapter.number}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slim Slide-Out Control Drawer */}
      {drawerOpen && (
        <aside
          aria-label="Reader drawer"
          className="fixed top-0 right-0 bottom-0 z-40 w-80 max-w-[86vw] border-l shadow-2xl flex flex-col overflow-y-auto p-4 space-y-5"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Drawer Header */}
          <div
            className="flex items-center justify-between gap-2 pb-2 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={closeReader}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border hover:opacity-80"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Exit
            </button>
            <div className="text-xs font-bold truncate flex-1 text-center">
              {manga.title}
            </div>
            <button
              type="button"
              aria-label="Close drawer"
              onClick={() => setDrawerOpen(false)}
              className="p-1.5 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Workers AI Reader Tools Section */}
          {anyReaderAiEnabled && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Sparkles
                  className="w-3.5 h-3.5"
                  style={{ color: 'var(--accent-primary)' }}
                />
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Workers AI Reader Tools
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {aiFeatures.pageTranslation && (
                  <button
                    type="button"
                    onClick={() => setTranslationEnabled((v) => !v)}
                    className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: translationEnabled
                        ? 'var(--accent-soft)'
                        : 'var(--bg-primary)',
                      borderColor: translationEnabled
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      color: translationEnabled
                        ? 'var(--accent-primary)'
                        : 'var(--text-primary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Languages className="w-3.5 h-3.5" />
                      Translate Overlay ({targetLang})
                    </span>
                    <span className="text-[10px] font-bold uppercase">
                      {translationEnabled ? 'On' : 'Off'}
                    </span>
                  </button>
                )}

                {aiFeatures.narration && (
                  <button
                    type="button"
                    onClick={() => {
                      setNarrationOpen((v) => !v);
                      setDrawerOpen(false);
                    }}
                    className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: narrationOpen
                        ? 'var(--accent-soft)'
                        : 'var(--bg-primary)',
                      borderColor: narrationOpen
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      color: narrationOpen
                        ? 'var(--accent-primary)'
                        : 'var(--text-primary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <MessageSquareQuote className="w-3.5 h-3.5" />
                      Dramatic Narration &amp; Dialogue
                    </span>
                    <span className="text-[10px] font-bold uppercase">
                      {narrationOpen ? 'Open' : 'View'}
                    </span>
                  </button>
                )}

                {aiFeatures.recap && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecapModalOpen(true);
                      setDrawerOpen(false);
                    }}
                    className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookOpenCheck className="w-3.5 h-3.5 text-amber-400" />
                      Spoiler-Safe Recap (≤ Ch.{' '}
                      {Math.max(1, currentChapter.number - 1)})
                    </span>
                    <span
                      className="text-[10px] font-bold"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      Open
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Chapter Jump Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Chapter Jump
              </span>
              {chapterCached && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                  <Download className="w-3 h-3" />
                  Cached Offline
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentChapter.number <= 1}
                onClick={() => goToChapter(currentChapter.number - 1)}
                className="p-2 rounded-xl border disabled:opacity-35"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                aria-label="Jump to chapter"
                value={currentChapter.number}
                onChange={(e) => goToChapter(Number(e.target.value))}
                className="flex-1 min-w-0 w-full truncate px-2.5 py-2 rounded-xl text-xs font-semibold border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {chapters.length > 0 ? (
                  chapters.map((ch) => (
                    <option key={ch.id} value={ch.number}>
                      {ch.title}
                    </option>
                  ))
                ) : (
                  <option value={currentChapter.number}>
                    Chapter {currentChapter.number}
                  </option>
                )}
              </select>
              <button
                type="button"
                disabled={currentChapter.number >= manga.totalChapters}
                onClick={() => goToChapter(currentChapter.number + 1)}
                className="p-2 rounded-xl border disabled:opacity-35"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Layout Modes */}
          <div className="space-y-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Layout Mode
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'rtl', label: 'Manga RTL' },
                  { id: 'ltr', label: 'LTR Paged' },
                  { id: 'webtoon', label: 'Webtoon Strip' },
                  { id: 'spread', label: '2-Page Spread' },
                ] as Array<{ id: ReaderLayoutMode; label: string }>
              ).map((m) => {
                const active = layoutMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLayoutMode(m.id)}
                    className="px-2.5 py-2 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: active
                        ? 'var(--accent-primary)'
                        : 'var(--bg-primary)',
                      borderColor: active
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Screen Fit */}
          <div className="space-y-2">
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-muted)' }}
            >
              Screen Fit
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'fit', label: 'Fit' },
                  { id: 'width', label: 'Width' },
                  { id: 'crop', label: 'Crop' },
                ] as Array<{ id: ScreenFitMode; label: string }>
              ).map((fit) => {
                const active = screenFit === fit.id;
                return (
                  <button
                    key={fit.id}
                    type="button"
                    onClick={() => {
                      setScreenFit(fit.id);
                      updateReaderSettings({ screenFit: fit.id });
                    }}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition"
                    style={{
                      backgroundColor: active
                        ? 'var(--accent-primary)'
                        : 'var(--bg-primary)',
                      borderColor: active
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {fit.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Brightness Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Brightness</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {Math.round(brightness * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.35}
              max={1}
              step={0.05}
              value={brightness}
              onChange={(e) => {
                const val = Number(e.target.value);
                setBrightness(val);
                updateReaderSettings({ brightness: val });
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>

          {/* Warm Amber Night Filter */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Warm Amber Filter</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !nightFilter;
                  setNightFilter(next);
                  updateReaderSettings({ nightFilterEnabled: next });
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold"
                style={{
                  backgroundColor: nightFilter
                    ? '#F59E0B'
                    : 'var(--bg-primary)',
                  color: nightFilter ? '#000000' : 'var(--text-secondary)',
                }}
              >
                {nightFilter ? 'On' : 'Off'}
              </button>
            </div>
            {nightFilter && (
              <input
                type="range"
                min={0.1}
                max={0.65}
                step={0.05}
                value={nightWarmth}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setNightWarmth(val);
                  updateReaderSettings({ nightFilterWarmth: val });
                }}
                className="w-full accent-amber-500"
              />
            )}
          </div>

          {/* Continuous Auto-Scroll Speed Controls */}
          <div
            className="space-y-2 pt-1 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                Auto-Scroll ({autoScrollSpeed}x)
              </span>
              <button
                type="button"
                onClick={() => setAutoScroll((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold text-white"
                style={{
                  backgroundColor: autoScroll
                    ? '#EF4444'
                    : 'var(--accent-primary)',
                }}
              >
                {autoScroll ? (
                  <>
                    <Pause className="w-3 h-3" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-current" />
                    Start
                  </>
                )}
              </button>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              value={autoScrollSpeed}
              onChange={(e) => {
                const val = Number(e.target.value);
                setAutoScrollSpeed(val);
                updateReaderSettings({ autoScrollSpeed: val });
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>
        </aside>
      )}
    </div>
  );
};
