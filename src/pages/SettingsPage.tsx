import React, { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_SUWAYOMI_ORIGIN,
  type SourceHealthStatus,
  pingSourceHealth,
} from '../api/suwayomi';
import { SourceDiagnosticBadge } from '../components/SourceDiagnosticBadge';
import {
  INSTALLED_APP_VERSION,
  type UpdateCheckResult,
  applyUpdateAndReload,
  checkForAppUpdates,
} from '../services/updater';
import { DEFAULT_WORKERS_AI_URL } from '../services/workersAi';
import {
  SUPPORTED_TRANSLATION_LANGUAGES,
  useAiStore,
} from '../store/aiStore';
import { useLibraryStore } from '../store/libraryStore';
import { YOMI_THEMES, useThemeStore } from '../store/themeStore';
import type {
  AiFeatureKey,
  ReaderLayoutMode,
  ScreenFitMode,
} from '../types/manga';

function SegmentedPills<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (val: T) => void;
}) {
  return (
    <div
      className="inline-flex flex-wrap p-1 rounded-xl border gap-1"
      style={{
        backgroundColor: 'var(--bg-primary)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold transition"
            style={{
              backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
              color: active ? '#FFFFFF' : 'var(--text-secondary)',
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const AI_FEATURE_ITEMS: Array<{
  key: AiFeatureKey;
  label: string;
  endpoint: string;
  description: string;
}> = [
  {
    key: 'recap',
    label: 'Spoiler-Safe Chapter Recap',
    endpoint: '/recap',
    description: 'Story-so-far modal when resuming past Ch. 1',
  },
  {
    key: 'pageTranslation',
    label: 'Page Translation Overlay',
    endpoint: '/translate-page',
    description: 'Live speech-bubble translation overlay inside Reader',
  },
  {
    key: 'narration',
    label: 'Dramatic Page Narration',
    endpoint: '/narrate-page',
    description: 'Direction-aware prose & speaker continuity dialogue breakdown',
  },
  {
    key: 'vibeSearch',
    label: 'Natural-Language Vibe Search',
    endpoint: '/vibe-search',
    description: 'Semantic mood & trope discovery in Discover tab',
  },
  {
    key: 'classification',
    label: 'Metadata & 18+ Classifier',
    endpoint: '/classify',
    description: 'Automated genre, format & Mature 18+ Vault tagger',
  },
  {
    key: 'universeOrder',
    label: 'Franchise / Universe Order',
    endpoint: '/universe-order',
    description: 'Prequel, sequel & shared-universe timeline on Book Detail',
  },
  {
    key: 'glossary',
    label: 'Spoiler-Safe Lore Glossary',
    endpoint: '/glossary',
    description: 'Chapter-bounded character & faction lookup on Book Detail',
  },
  {
    key: 'sourceDiagnostics',
    label: 'Friendly Source Diagnostics',
    endpoint: '/diagnose-source',
    description: 'Translates failed source HTTP/GraphQL errors into guided fixes',
  },
];

export const SettingsPage: React.FC = () => {
  const { themeId, setTheme } = useThemeStore();

  const readerSettings = useLibraryStore((s) => s.readerSettings);
  const updateReaderSettings = useLibraryStore((s) => s.updateReaderSettings);
  const vaultEnabled = useLibraryStore((s) => s.vaultEnabled);
  const vaultUnlocked = useLibraryStore((s) => s.vaultUnlocked);
  const unlockVaultWithPin = useLibraryStore((s) => s.unlockVaultWithPin);
  const disableVault = useLibraryStore((s) => s.disableVault);

  const suwayomiUrl = useLibraryStore((s) => s.suwayomiUrl);
  const autoScanEnabled = useLibraryStore((s) => s.autoScanEnabled);
  const toggleAutoScan = useLibraryStore((s) => s.toggleAutoScan);
  const englishOnlySources = useLibraryStore((s) => s.englishOnlySources);
  const toggleEnglishOnlySources = useLibraryStore(
    (s) => s.toggleEnglishOnlySources
  );
  const backendStatus = useLibraryStore((s) => s.backendStatus);
  const backendLatencyMs = useLibraryStore((s) => s.backendLatencyMs);
  const backendVersion = useLibraryStore((s) => s.backendVersion);
  const updateSuwayomiServerUrl = useLibraryStore(
    (s) => s.updateSuwayomiServerUrl
  );
  const resetSuwayomiServerUrl = useLibraryStore(
    (s) => s.resetSuwayomiServerUrl
  );

  const repoSyncStatus = useLibraryStore((s) => s.repoSyncStatus);
  const sources = useLibraryStore((s) => s.sources);
  const selectedSourceId = useLibraryStore((s) => s.selectedSourceId);
  const setSelectedSourceId = useLibraryStore((s) => s.setSelectedSourceId);
  const loadDiscoverFeed = useLibraryStore((s) => s.loadDiscoverFeed);
  const extensions = useLibraryStore((s) => s.extensions);
  const installingPkg = useLibraryStore((s) => s.installingPkg);
  const refreshExtensions = useLibraryStore((s) => s.refreshExtensions);
  const installStarterExtension = useLibraryStore(
    (s) => s.installStarterExtension
  );
  const updateInstalledExtension = useLibraryStore(
    (s) => s.updateInstalledExtension
  );
  const uninstallInstalledExtension = useLibraryStore(
    (s) => s.uninstallInstalledExtension
  );
  const installExternalExtensionFile = useLibraryStore(
    (s) => s.installExternalExtensionFile
  );
  const [extSearch, setExtSearch] = useState('');
  const [aiFeaturesExpanded, setAiFeaturesExpanded] = useState(false);
  const [extensionsExpanded, setExtensionsExpanded] = useState(false);

  // Auto-sync extension sources when opening Settings if not yet synced
  React.useEffect(() => {
    if (
      repoSyncStatus === 'idle' ||
      (backendStatus === 'connected' && extensions.length === 0)
    ) {
      void refreshExtensions();
    }
  }, [repoSyncStatus, backendStatus, extensions.length, refreshExtensions]);

  // Workers AI Store state
  const workersAiUrl = useAiStore((s) => s.workersAiUrl);
  const apiKey = useAiStore((s) => s.apiKey);
  const targetLang = useAiStore((s) => s.targetLang);
  const aiFeatures = useAiStore((s) => s.features);
  const workerHealth = useAiStore((s) => s.workerHealth);
  const checkingWorkerHealth = useAiStore((s) => s.checkingWorkerHealth);
  const updateWorkersAiUrl = useAiStore((s) => s.updateWorkersAiUrl);
  const resetWorkersAiUrl = useAiStore((s) => s.resetWorkersAiUrl);
  const updateApiKey = useAiStore((s) => s.updateApiKey);
  const updateTargetLang = useAiStore((s) => s.updateTargetLang);
  const toggleFeature = useAiStore((s) => s.toggleFeature);
  const runHealthCheck = useAiStore((s) => s.runHealthCheck);
  const recordSourceError = useAiStore((s) => s.recordSourceError);

  // Local controlled drafts (null means untouched -> reflects hydrated store value)
  const [suwayomiEdited, setSuwayomiEdited] = useState<string | null>(null);
  const [workerUrlEdited, setWorkerUrlEdited] = useState<string | null>(null);
  const [apiKeyEdited, setApiKeyEdited] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savedAiToast, setSavedAiToast] = useState(false);

  const suwayomiDraft = suwayomiEdited ?? suwayomiUrl;
  const workerUrlDraft = workerUrlEdited ?? workersAiUrl;
  const apiKeyDraft = apiKeyEdited ?? apiKey;

  const visibleSources = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    return allowNsfw ? sources : sources.filter((s) => !s.isNsfw);
  }, [sources, vaultEnabled, vaultUnlocked]);

  const handleSelectActiveSource = (sourceId: string | null) => {
    setSelectedSourceId(sourceId);
    void loadDiscoverFeed({
      sourceId: sourceId ?? undefined,
      type: 'POPULAR',
      page: 1,
    });
  };
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Dual-tier Updater state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<{
    percent: number;
    stage: string;
  } | null>(null);
  const [checkingSourceHealth, setCheckingSourceHealth] = useState(false);
  const [sourceHealthMap, setSourceHealthMap] = useState<
    Record<string, { status: SourceHealthStatus; latencyMs: number }>
  >({});

  const visibleExtensions = useMemo(() => {
    const allowNsfw = vaultEnabled && vaultUnlocked;
    const q = extSearch.trim().toLowerCase();
    return extensions
      .filter((ext) => {
        if (!allowNsfw && ext.isNsfw) return false;
        if (ext.isObsolete && !ext.installed) return false;
        if (q) {
          return (
            ext.name.toLowerCase().includes(q) ||
            ext.lang.toLowerCase().includes(q) ||
            ext.pkgName.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice(0, q ? 40 : 18);
  }, [extensions, vaultEnabled, vaultUnlocked, extSearch]);

  const handleSaveAndTestSuwayomi = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSuwayomiServerUrl(suwayomiDraft);
    setSuwayomiEdited(null);
  };

  const handleSaveAndTestWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateApiKey(apiKeyDraft);
    await updateWorkersAiUrl(workerUrlDraft);
    setWorkerUrlEdited(null);
    setApiKeyEdited(null);
    setSavedAiToast(true);
    window.setTimeout(() => setSavedAiToast(false), 2200);
  };

  const handleVaultToggle = () => {
    if (vaultEnabled && vaultUnlocked) {
      disableVault();
      return;
    }
    setPinInput('');
    setPinError(false);
    setPinModalOpen(true);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = unlockVaultWithPin(pinInput);
    if (ok) {
      setPinModalOpen(false);
      setPinInput('');
      setPinError(false);
    } else {
      setPinError(true);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    const result = await checkForAppUpdates();
    setUpdateInfo(result);
    setCheckingUpdate(false);
  };

  const isSynced = repoSyncStatus === 'synced' || repoSyncStatus === 'idle';
  const isSyncing = repoSyncStatus === 'syncing';
  const suwayomiConnected = backendStatus === 'connected';
  const suwayomiChecking = backendStatus === 'checking';

  return (
    <div className="max-w-4xl mx-auto px-4 pt-4 pb-24 space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight">
          Settings &amp; More
        </h1>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Live Suwayomi server, Cloudflare Workers AI, themes, reader defaults &amp;
          vault privacy
        </p>
      </div>

      {/* 1. Live Suwayomi Server Connection */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Server
              className="w-4 h-4"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div>
              <h2 className="text-sm font-bold">Live Suwayomi Server</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Seeded to {DEFAULT_SUWAYOMI_ORIGIN} • Editable LAN or remote
                GraphQL endpoint
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
              suwayomiChecking
                ? 'bg-amber-500/15 text-amber-400'
                : suwayomiConnected
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-rose-500/15 text-rose-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                suwayomiChecking
                  ? 'bg-amber-400 animate-pulse'
                  : suwayomiConnected
                    ? 'bg-emerald-400'
                    : 'bg-rose-400'
              }`}
            />
            {suwayomiChecking
              ? 'Testing...'
              : suwayomiConnected
                ? `Connected${backendVersion ? ` • ${backendVersion}` : ''}${
                    backendLatencyMs ? ` (${backendLatencyMs}ms)` : ''
                  }`
                : 'Offline'}
          </span>
        </div>

        <form
          onSubmit={handleSaveAndTestSuwayomi}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={suwayomiDraft}
            onChange={(e) => setSuwayomiEdited(e.target.value)}
            placeholder={DEFAULT_SUWAYOMI_ORIGIN}
            aria-label="Suwayomi Server Base URL"
            className="flex-1 px-3 py-2 rounded-xl text-xs sm:text-sm font-mono border focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-primary)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={suwayomiChecking}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white transition active:scale-95 disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${suwayomiChecking ? 'animate-spin' : ''}`}
              />
              Save &amp; Test
            </button>

            <button
              type="button"
              onClick={() => {
                setSuwayomiEdited(null);
                void resetSuwayomiServerUrl();
              }}
              title="Reset to default LAN Suwayomi server"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Default
            </button>
          </div>
        </form>

        <SourceDiagnosticBadge
          sourceName="Suwayomi Server"
          onRetry={() => void updateSuwayomiServerUrl(suwayomiDraft)}
        />

        <div
          className="flex items-center justify-between gap-3 pt-2 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <div className="text-xs font-semibold">
              Auto-Scan Library &amp; Sources
            </div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Automatically scans on app launch and every 30 minutes
            </div>
          </div>
          <button
            type="button"
            onClick={toggleAutoScan}
            className="px-3 py-1.5 rounded-lg text-[11px] font-extrabold uppercase shrink-0 transition"
            style={{
              backgroundColor: autoScanEnabled
                ? 'var(--accent-primary)'
                : 'var(--bg-primary)',
              color: autoScanEnabled ? '#FFFFFF' : 'var(--text-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {autoScanEnabled ? 'On' : 'Off'}
          </button>
        </div>
      </section>

      {/* 2. Cloudflare Workers AI Controls (yomi-ai-worker) */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Bot
              className="w-4 h-4"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div>
              <h2 className="text-sm font-bold">
                Cloudflare Workers AI (yomi-ai-worker)
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Bearer auth persisted in localStorage &amp; Capacitor Preferences
              </p>
            </div>
          </div>

          {workerHealth && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                workerHealth.status === 'healthy'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : workerHealth.status === 'auth_required'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-rose-500/15 text-rose-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  workerHealth.status === 'healthy'
                    ? 'bg-emerald-400'
                    : workerHealth.status === 'auth_required'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
              />
              {workerHealth.status === 'healthy'
                ? `Healthy (${workerHealth.latencyMs ?? 0}ms)`
                : workerHealth.status === 'auth_required'
                  ? `Online • Key Needed (${workerHealth.httpCode ?? 401})`
                  : 'Unreachable'}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveAndTestWorker} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Workers AI Base URL */}
            <div className="space-y-1">
              <label
                htmlFor="workers-ai-url-input"
                className="text-[11px] font-semibold uppercase tracking-wide block"
                style={{ color: 'var(--text-muted)' }}
              >
                Workers AI Base URL
              </label>
              <input
                id="workers-ai-url-input"
                type="text"
                value={workerUrlDraft}
                onChange={(e) => setWorkerUrlEdited(e.target.value)}
                placeholder={DEFAULT_WORKERS_AI_URL}
                className="w-full px-3 py-2 rounded-xl text-xs font-mono border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* YOMI_API_KEY */}
            <div className="space-y-1">
              <label
                htmlFor="yomi-api-key-input"
                className="text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1"
                style={{ color: 'var(--text-muted)' }}
              >
                <KeyRound className="w-3 h-3" />
                YOMI_API_KEY (Bearer Token)
              </label>
              <div
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <input
                  id="yomi-api-key-input"
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyEdited(e.target.value)}
                  placeholder="Optional — omitted from header if empty"
                  className="w-full bg-transparent text-xs font-mono focus:outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                <button
                  type="button"
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  onClick={() => setShowApiKey((v) => !v)}
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showApiKey ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={checkingWorkerHealth}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white transition active:scale-95 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingWorkerHealth ? 'animate-spin' : ''}`}
                />
                {checkingWorkerHealth
                  ? 'Checking /health...'
                  : savedAiToast
                    ? 'Saved & Verified!'
                    : 'Save & Test /health'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setWorkerUrlEdited(null);
                  void resetWorkersAiUrl();
                }}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset URL
              </button>

              <button
                type="button"
                onClick={() => void runHealthCheck()}
                disabled={checkingWorkerHealth}
                className="px-3 py-2 rounded-xl text-xs font-semibold border disabled:opacity-50"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Ping Only
              </button>
            </div>

            {/* Target Translation Language */}
            <div className="flex items-center gap-2">
              <Languages
                className="w-3.5 h-3.5"
                style={{ color: 'var(--accent-primary)' }}
              />
              <label
                htmlFor="target-translation-lang"
                className="text-xs font-semibold"
              >
                Translation:
              </label>
              <select
                id="target-translation-lang"
                value={targetLang}
                onChange={(e) => void updateTargetLang(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold border focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {SUPPORTED_TRANSLATION_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {workerHealth && (
            <div
              className="text-xs px-3 py-2 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {workerHealth.message}
            </div>
          )}
        </form>

        {/* Collapsible Individual AI Feature Toggles */}
        <div
          className="space-y-2.5 pt-2 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setAiFeaturesExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left py-1"
          >
            <div className="flex items-center gap-2">
              <span
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Individual AI Feature Toggles
              </span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                {Object.values(aiFeatures).filter(Boolean).length}/
                {AI_FEATURE_ITEMS.length} On
              </span>
            </div>
            {aiFeaturesExpanded ? (
              <ChevronUp
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            )}
          </button>

          {aiFeaturesExpanded && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AI_FEATURE_ITEMS.map((item) => {
                const enabled = aiFeatures[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => void toggleFeature(item.key)}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor: enabled
                        ? 'var(--accent-primary)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold truncate">
                          {item.label}
                        </span>
                        <span
                          className="text-[10px] font-mono px-1.5 py-0.2 rounded"
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {item.endpoint}
                        </span>
                      </div>
                      <p
                        className="text-[11px] mt-0.5 truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {item.description}
                      </p>
                    </div>

                    <span
                      className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase shrink-0"
                      style={{
                        backgroundColor: enabled
                          ? 'var(--accent-primary)'
                          : 'var(--bg-card)',
                        color: enabled ? '#FFFFFF' : 'var(--text-muted)',
                      }}
                    >
                      {enabled ? 'On' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 3. 8-Theme Dynamic CSS System */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Palette
            className="w-4 h-4"
            style={{ color: 'var(--accent-primary)' }}
          />
          <div>
            <h2 className="text-sm font-bold">8-Theme Dynamic Engine</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Instant CSS custom property cascade with Capacitor Preferences sync
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {YOMI_THEMES.map((theme) => {
            const active = themeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => void setTheme(theme.id)}
                className="relative rounded-xl p-3 text-left border transition active:scale-[0.98]"
                style={{
                  backgroundColor: theme.bgCard,
                  borderColor: active
                    ? theme.accentPrimary
                    : 'rgba(148,163,184,0.18)',
                  color: theme.textPrimary,
                  boxShadow: active
                    ? `0 0 0 1px ${theme.accentPrimary}, 0 8px 18px rgba(0,0,0,0.22)`
                    : 'none',
                }}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1">
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/20"
                      style={{ backgroundColor: theme.bgPrimary }}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/20"
                      style={{ backgroundColor: theme.accentPrimary }}
                    />
                  </div>
                  {active && (
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: theme.accentPrimary }}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold leading-tight">
                  {theme.name}
                </div>
                <div
                  className="text-[10px] mt-0.5 opacity-70 truncate"
                  style={{ color: theme.textPrimary }}
                >
                  {theme.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Default Reader Settings */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders
            className="w-4 h-4"
            style={{ color: 'var(--accent-primary)' }}
          />
          <div>
            <h2 className="text-sm font-bold">Default Reader Settings</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Format-aware presets automatically applied per Manga or Manhwa
            </p>
          </div>
        </div>

        <div className="space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">Manga Default Mode</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Applied to Japanese Manga chapters
              </div>
            </div>
            <SegmentedPills<ReaderLayoutMode>
              value={readerSettings.mangaDefaultLayout}
              onChange={(val) =>
                updateReaderSettings({ mangaDefaultLayout: val })
              }
              options={[
                { value: 'rtl', label: 'Manga RTL' },
                { value: 'ltr', label: 'LTR' },
                { value: 'spread', label: '2-Page Spread' },
                { value: 'webtoon', label: 'Vertical' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">
                Manhwa / Manhua Default
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Applied to long-strip Webtoon series
              </div>
            </div>
            <SegmentedPills<ReaderLayoutMode>
              value={readerSettings.manhwaDefaultLayout}
              onChange={(val) =>
                updateReaderSettings({ manhwaDefaultLayout: val })
              }
              options={[
                { value: 'webtoon', label: 'Webtoon Strip' },
                { value: 'rtl', label: 'RTL' },
                { value: 'ltr', label: 'LTR' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">Default Screen Fit</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Controls image scaling inside the edge-to-edge canvas
              </div>
            </div>
            <SegmentedPills<ScreenFitMode>
              value={readerSettings.screenFit}
              onChange={(val) => updateReaderSettings({ screenFit: val })}
              options={[
                { value: 'fit', label: 'Fit' },
                { value: 'width', label: 'Width' },
                { value: 'crop', label: 'Crop' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-400" />
              <div>
                <div className="text-xs font-semibold">
                  Warm Amber Night Filter
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Reduces harsh white page glare during night sessions
                </div>
              </div>
            </div>
            <SegmentedPills<'off' | 'on'>
              value={readerSettings.nightFilterEnabled ? 'on' : 'off'}
              onChange={(val) =>
                updateReaderSettings({ nightFilterEnabled: val === 'on' })
              }
              options={[
                { value: 'off', label: 'Off' },
                { value: 'on', label: 'Amber On' },
              ]}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">
                Default Auto-Scroll Behavior
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Continuous scroll speed ({readerSettings.autoScrollSpeed}x)
              </div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={10}
                value={readerSettings.autoScrollSpeed}
                onChange={(e) =>
                  updateReaderSettings({
                    autoScrollSpeed: Number(e.target.value),
                  })
                }
                className="w-24 accent-[var(--accent-primary)]"
              />
              <SegmentedPills<'manual' | 'auto'>
                value={readerSettings.autoScrollEnabled ? 'auto' : 'manual'}
                onChange={(val) =>
                  updateReaderSettings({ autoScrollEnabled: val === 'auto' })
                }
                options={[
                  { value: 'manual', label: 'Manual' },
                  { value: 'auto', label: 'Auto' },
                ]}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 5. 18+ Content Vault */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{
              backgroundColor: vaultUnlocked
                ? 'var(--accent-soft)'
                : 'rgba(148, 163, 184, 0.12)',
              color: vaultUnlocked
                ? 'var(--accent-primary)'
                : 'var(--text-muted)',
            }}
          >
            {vaultUnlocked ? (
              <Unlock className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-bold">18+ Content Vault</h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {vaultUnlocked
                ? 'Unlocked — Mature 18+ catalog entries are visible'
                : 'PIN-protected vault (Default PIN: 1234). Hidden from main tabs.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleVaultToggle}
          className="px-4 py-2 rounded-xl text-xs font-bold border transition shrink-0"
          style={{
            backgroundColor: vaultUnlocked
              ? 'var(--accent-primary)'
              : 'transparent',
            borderColor: vaultUnlocked
              ? 'var(--accent-primary)'
              : 'var(--border-subtle)',
            color: vaultUnlocked ? '#FFFFFF' : 'var(--text-primary)',
          }}
        >
          {vaultUnlocked ? 'Lock Vault' : 'Unlock Vault'}
        </button>
      </section>

      {/* 6. Updates Panel */}
      <section className="yomi-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles
              className="w-4 h-4"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold">App Updates</h2>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  v{INSTALLED_APP_VERSION}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Dual-tier GitHub Releases &amp; OTA manifest updater
              </p>
            </div>
          </div>

          {updateInfo?.status === 'update-available' ? (
            <button
              type="button"
              disabled={applyingUpdate}
              onClick={async () => {
                setApplyingUpdate(true);
                setUpdateProgress({ percent: 0, stage: 'Starting update...' });
                try {
                  const errMsg = await applyUpdateAndReload(
                    updateInfo,
                    (percent, stage) => setUpdateProgress({ percent, stage })
                  );
                  if (errMsg) {
                    setUpdateInfo({
                      ...updateInfo,
                      status: 'error',
                      message: errMsg,
                    });
                  }
                } catch (e) {
                  setUpdateInfo({
                    ...updateInfo,
                    status: 'error',
                    message:
                      e instanceof Error
                        ? `OTA error: ${e.message}`
                        : `OTA error: ${String(e)}`,
                  });
                } finally {
                  setApplyingUpdate(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Download
                className={`w-3.5 h-3.5 ${applyingUpdate ? 'animate-bounce' : ''}`}
              />
              {applyingUpdate
                ? `${updateProgress?.percent ?? 0}% Updating...`
                : 'Update & Reload'}
            </button>
          ) : (
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdates()}
              className="yomi-card inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold active:scale-95 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
              />
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </button>
          )}
        </div>

        {applyingUpdate && updateProgress && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span>{updateProgress.stage}</span>
              <span>{updateProgress.percent}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/25">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${updateProgress.percent}%`,
                  backgroundColor: 'var(--accent-primary)',
                }}
              />
            </div>
          </div>
        )}

        {updateInfo && (
          <div
            className="text-xs px-3 py-2 rounded-xl border space-y-2"
            style={{
              backgroundColor: 'var(--bg-primary)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <div>{updateInfo.message}</div>
            {(updateInfo.apkUrl || updateInfo.downloadUrl) && (
              <a
                href={updateInfo.apkUrl || updateInfo.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[11px] font-bold underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                Download APK / Release
              </a>
            )}
          </div>
        )}
      </section>

        {/* English Only Sources Toggle */}
        <div
          className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 border"
          style={{
            backgroundColor: 'var(--bg-primary)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <div className="text-xs font-bold">English Only Sources</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Filter Discover &amp; Search to English (en) sources only
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={englishOnlySources}
            onClick={toggleEnglishOnlySources}
            className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
              englishOnlySources ? 'bg-emerald-500' : 'bg-slate-600'
            }`}
          >
            <div
              className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                englishOnlySources ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Source Health Check Results */}
        {Object.keys(sourceHealthMap).length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {sources.map((src) => {
              const health = sourceHealthMap[src.id];
              if (!health) return null;
              const badgeClass =
                health.status === 'healthy'
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : health.status === 'slow'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-rose-500/15 text-rose-400';
              const label =
                health.status === 'healthy'
                  ? `Healthy (${health.latencyMs}ms)`
                  : health.status === 'slow'
                    ? `Slow / Timeout (${health.latencyMs}ms)`
                    : 'Issue / Blocked';
              return (
                <div
                  key={src.id}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span className="font-semibold truncate">
                    {src.displayName}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badgeClass}`}
                  >
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

      {/* 7. Minimal Extension Sources Status Card */}
      <section
        aria-label="Extension Sources"
        className="yomi-card rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Shield
              className="w-5 h-5"
              style={{ color: 'var(--accent-primary)' }}
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold">Extension Sources</h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSyncing
                        ? 'bg-amber-400 animate-pulse'
                        : isSynced
                          ? 'bg-emerald-400'
                          : 'bg-rose-400'
                    }`}
                  />
                  {isSyncing ? 'Syncing...' : 'Synced'}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Verified source catalogs are auto-configured silently in the
                background
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {aiFeatures.sourceDiagnostics && (
              <button
                type="button"
                onClick={() =>
                  void recordSourceError({
                    sourceName: 'Asura Scans',
                    rawError:
                      'Cloudflare IUAM challenge HTTP 403 Forbidden on upstream source fetch',
                    httpCode: 403,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition active:scale-95"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <Wrench className="w-3.5 h-3.5" />
                Simulate Source Diag
              </button>
            )}

            <button
              type="button"
              disabled={checkingSourceHealth || sources.length === 0}
              onClick={async () => {
                setCheckingSourceHealth(true);
                const next: Record<
                  string,
                  { status: SourceHealthStatus; latencyMs: number }
                > = {};
                const englishRemoteSources = sources.filter(
                  (s) =>
                    s.lang?.toLowerCase() === 'en' &&
                    s.id !== '0' &&
                    s.name.toLowerCase() !== 'local source'
                );
                await Promise.allSettled(
                  englishRemoteSources.map(async (src) => {
                    const res = await pingSourceHealth(src);
                    next[src.id] = res;
                  })
                );
                setSourceHealthMap(next);
                setCheckingSourceHealth(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition active:scale-95 disabled:opacity-50"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingSourceHealth ? 'animate-spin' : ''}`}
              />
              {checkingSourceHealth ? 'Checking Health...' : 'Check Source Health'}
            </button>

            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void refreshExtensions()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white transition active:scale-95 disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              />
              Refresh Extensions
            </button>
          </div>
        </div>

        <SourceDiagnosticBadge onRetry={() => void refreshExtensions()} />

        {/* Active Suwayomi Source Selector (Default: All Installed Sources) */}
        {visibleSources.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <div
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Active Suwayomi Source ({visibleSources.length} available)
              </div>
              <span
                className="text-[11px] font-semibold"
                style={{ color: 'var(--accent-primary)' }}
              >
                {selectedSourceId
                  ? visibleSources.find((s) => s.id === selectedSourceId)
                      ?.displayName ?? 'Custom Source'
                  : 'All Installed Sources'}
              </span>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => handleSelectActiveSource(null)}
                className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition"
                style={{
                  backgroundColor: !selectedSourceId
                    ? 'var(--accent-primary)'
                    : 'var(--bg-primary)',
                  borderColor: !selectedSourceId
                    ? 'var(--accent-primary)'
                    : 'var(--border-subtle)',
                  color: !selectedSourceId ? '#FFFFFF' : 'var(--text-secondary)',
                }}
              >
                All Sources
              </button>

              {visibleSources.slice(0, 24).map((src) => {
                const active = selectedSourceId === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => handleSelectActiveSource(src.id)}
                    className="shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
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
                    {src.iconUrl && (
                      <img
                        src={src.iconUrl}
                        alt=""
                        className="w-4 h-4 rounded object-contain"
                      />
                    )}
                    <span>{src.displayName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Collapsible Live Suwayomi Extensions Search & External APK Install */}
        <div
          className="space-y-3 pt-2 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={() => setExtensionsExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left py-1"
          >
            <div className="flex items-center gap-2">
              <span
                className="text-[11px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Available &amp; Installed Extensions
              </span>
              <span
                className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-primary)',
                }}
              >
                {extensions.filter((e) => e.installed).length} installed /{' '}
                {extensions.length} total
              </span>
            </div>
            {extensionsExpanded ? (
              <ChevronUp
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
            )}
          </button>

          {extensionsExpanded && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border flex-1"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Search
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={extSearch}
                    onChange={(e) => setExtSearch(e.target.value)}
                    placeholder="Filter extensions (MangaDex, EN)..."
                    className="w-full bg-transparent text-xs focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </div>

                <label
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border cursor-pointer shrink-0 hover:opacity-85"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>APK</span>
                  <input
                    type="file"
                    accept=".apk"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void installExternalExtensionFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

          {visibleExtensions.length === 0 ? (
            <div
              className="rounded-xl p-5 border text-center space-y-2"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <p className="text-xs font-semibold">
                {suwayomiConnected
                  ? 'No extensions match your filter'
                  : 'Connect to Suwayomi Server to load live extensions'}
              </p>
              <button
                type="button"
                onClick={() => void refreshExtensions()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <RefreshCw className="w-3 h-3" />
                Retry Sync
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {visibleExtensions.map((ext) => {
                const isBusy = installingPkg === ext.pkgName;
                return (
                  <div
                    key={ext.pkgName}
                    className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--bg-primary)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {ext.iconUrl && (
                        <img
                          src={ext.iconUrl}
                          alt=""
                          className="w-7 h-7 rounded-lg object-contain shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">
                          {ext.name}
                        </div>
                        <div
                          className="text-[10px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {ext.lang.toUpperCase()} • v{ext.versionName}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {ext.hasUpdate && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void updateInstalledExtension(ext.pkgName)
                          }
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500 text-black disabled:opacity-50"
                        >
                          {isBusy ? '...' : 'Update'}
                        </button>
                      )}

                      {ext.installed ? (
                        <>
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            Installed
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Uninstall ${ext.name}`}
                            onClick={() =>
                              void uninstallInstalledExtension(ext.pkgName)
                            }
                            className="p-1.5 rounded-lg border hover:text-rose-400 disabled:opacity-50"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void installStarterExtension(ext.pkgName)
                          }
                          className="px-3 py-1 rounded-lg text-[11px] font-bold text-white transition active:scale-95 disabled:opacity-50"
                          style={{ backgroundColor: 'var(--accent-primary)' }}
                        >
                          {isBusy ? 'Installing...' : 'Install'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          )}
        </div>
      </section>

      {/* PIN Modal for 18+ Content Vault */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handlePinSubmit}
            className="yomi-card w-full max-w-xs rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2">
              <Lock
                className="w-4 h-4"
                style={{ color: 'var(--accent-primary)' }}
              />
              <h3 className="text-sm font-bold">Unlock 18+ Vault</h3>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Enter your 4-digit PIN (default: 1234) to enable mature series.
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError(false);
              }}
              placeholder="••••"
              className="w-full text-center tracking-[0.6em] text-lg font-bold py-2.5 rounded-xl border focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: pinError ? '#EF4444' : 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {pinError && (
              <p className="text-[11px] font-semibold text-rose-400 text-center">
                Incorrect PIN. Try 1234.
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="flex-1 py-2 rounded-xl text-xs font-semibold border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-xl text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
