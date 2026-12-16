import { create } from 'zustand';
import {
  type SourceFailureEvent,
  registerSourceErrorReporter,
} from '../api/suwayomi';
import {
  DEFAULT_WORKERS_AI_URL,
  type SourceDiagnosisResult,
  type WorkerHealthResult,
  checkWorkerHealth,
  clearWorkersAiCache,
  diagnoseSourceError,
  getWorkersAiUrl,
  getYomiApiKey,
  hydrateWorkersAiConfig,
  setWorkersAiUrlConfig,
  setYomiApiKeyConfig,
} from '../services/workersAi';
import type { AiFeatureKey, AiFeatureToggles } from '../types/manga';
import { yomiStorage } from '../utils/storage';

const AI_FEATURES_STORAGE_KEY = 'yomi_ai_features_v1';
const AI_TARGET_LANG_STORAGE_KEY = 'yomi_ai_target_lang_v1';

export const SUPPORTED_TRANSLATION_LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Japanese',
  'Korean',
  'Chinese (Simplified)',
  'Indonesian',
  'Arabic',
] as const;

export const DEFAULT_AI_FEATURES: AiFeatureToggles = {
  recap: true,
  pageTranslation: true,
  narration: true,
  vibeSearch: true,
  classification: true,
  universeOrder: true,
  glossary: true,
  sourceDiagnostics: true,
};

function loadInitialFeatures(): AiFeatureToggles {
  const raw = yomiStorage.getSync(AI_FEATURES_STORAGE_KEY);
  if (!raw) return DEFAULT_AI_FEATURES;
  try {
    return {
      ...DEFAULT_AI_FEATURES,
      ...(JSON.parse(raw) as Partial<AiFeatureToggles>),
    };
  } catch {
    return DEFAULT_AI_FEATURES;
  }
}

export interface SourceIssueItem {
  sourceName: string;
  rawError: string;
  httpCode?: number;
  occurredAt: number;
  diagnosing: boolean;
  diagnosis?: SourceDiagnosisResult;
}

interface AiStoreState {
  workersAiUrl: string;
  apiKey: string;
  targetLang: string;
  features: AiFeatureToggles;

  workerHealth: WorkerHealthResult | null;
  checkingWorkerHealth: boolean;

  sourceIssues: Record<string, SourceIssueItem>;

  hydrateAiSettings: () => Promise<void>;
  updateWorkersAiUrl: (url: string) => Promise<void>;
  resetWorkersAiUrl: () => Promise<void>;
  updateApiKey: (key: string) => Promise<void>;
  updateTargetLang: (lang: string) => Promise<void>;
  toggleFeature: (key: AiFeatureKey) => Promise<void>;
  setFeature: (key: AiFeatureKey, enabled: boolean) => Promise<void>;
  runHealthCheck: () => Promise<WorkerHealthResult>;

  recordSourceError: (event: SourceFailureEvent) => Promise<void>;
  diagnoseIssueNow: (sourceName: string) => Promise<void>;
  dismissSourceIssue: (sourceName: string) => void;
  clearAllSourceIssues: () => void;
}

export const useAiStore = create<AiStoreState>((set, get) => ({
  workersAiUrl: getWorkersAiUrl(),
  apiKey: getYomiApiKey(),
  targetLang: yomiStorage.getSync(AI_TARGET_LANG_STORAGE_KEY) || 'English',
  features: loadInitialFeatures(),

  workerHealth: null,
  checkingWorkerHealth: false,

  sourceIssues: {},

  hydrateAiSettings: async () => {
    const [{ workersAiUrl, apiKey }, savedLang, savedFeatures] =
      await Promise.all([
        hydrateWorkersAiConfig(),
        yomiStorage.getAsync(AI_TARGET_LANG_STORAGE_KEY),
        yomiStorage.getAsync(AI_FEATURES_STORAGE_KEY),
      ]);

    let parsedFeatures = get().features;
    if (savedFeatures) {
      try {
        parsedFeatures = {
          ...DEFAULT_AI_FEATURES,
          ...(JSON.parse(savedFeatures) as Partial<AiFeatureToggles>),
        };
      } catch {
        // Keep defaults
      }
    }

    set({
      workersAiUrl,
      apiKey,
      targetLang: savedLang || get().targetLang || 'English',
      features: parsedFeatures,
    });

    void get().runHealthCheck();
  },

  updateWorkersAiUrl: async (url) => {
    const normalized = await setWorkersAiUrlConfig(url);
    clearWorkersAiCache();
    set({ workersAiUrl: normalized });
    await get().runHealthCheck();
  },

  resetWorkersAiUrl: async () => {
    const normalized = await setWorkersAiUrlConfig(DEFAULT_WORKERS_AI_URL);
    clearWorkersAiCache();
    set({ workersAiUrl: normalized });
    await get().runHealthCheck();
  },

  updateApiKey: async (key) => {
    const cleaned = await setYomiApiKeyConfig(key);
    clearWorkersAiCache();
    set({ apiKey: cleaned });
  },

  updateTargetLang: async (lang) => {
    set({ targetLang: lang });
    await yomiStorage.set(AI_TARGET_LANG_STORAGE_KEY, lang);
  },

  toggleFeature: async (key) => {
    const next = {
      ...get().features,
      [key]: !get().features[key],
    };
    set({ features: next });
    await yomiStorage.set(AI_FEATURES_STORAGE_KEY, JSON.stringify(next));
  },

  setFeature: async (key, enabled) => {
    const next = {
      ...get().features,
      [key]: enabled,
    };
    set({ features: next });
    await yomiStorage.set(AI_FEATURES_STORAGE_KEY, JSON.stringify(next));
  },

  runHealthCheck: async () => {
    set({ checkingWorkerHealth: true });
    const health = await checkWorkerHealth();
    set({ workerHealth: health, checkingWorkerHealth: false });
    return health;
  },

  recordSourceError: async ({ sourceName, rawError, httpCode }) => {
    const existing = get().sourceIssues[sourceName];
    if (
      existing &&
      existing.rawError === rawError &&
      Date.now() - existing.occurredAt < 15000 &&
      (existing.diagnosing || existing.diagnosis)
    ) {
      return;
    }

    const shouldDiagnose = get().features.sourceDiagnostics;

    set((state) => ({
      sourceIssues: {
        ...state.sourceIssues,
        [sourceName]: {
          sourceName,
          rawError,
          httpCode,
          occurredAt: Date.now(),
          diagnosing: shouldDiagnose,
          diagnosis: existing?.diagnosis,
        },
      },
    }));

    if (!shouldDiagnose) return;

    const diagnosis = await diagnoseSourceError({
      sourceName,
      rawError,
      httpCode,
    });

    set((state) => {
      const current = state.sourceIssues[sourceName];
      if (!current) return state;
      return {
        sourceIssues: {
          ...state.sourceIssues,
          [sourceName]: {
            ...current,
            diagnosing: false,
            diagnosis,
          },
        },
      };
    });
  },

  diagnoseIssueNow: async (sourceName) => {
    const issue = get().sourceIssues[sourceName];
    if (!issue) return;

    set((state) => ({
      sourceIssues: {
        ...state.sourceIssues,
        [sourceName]: {
          ...issue,
          diagnosing: true,
        },
      },
    }));

    const diagnosis = await diagnoseSourceError({
      sourceName: issue.sourceName,
      rawError: issue.rawError,
      httpCode: issue.httpCode,
    });

    set((state) => {
      const current = state.sourceIssues[sourceName];
      if (!current) return state;
      return {
        sourceIssues: {
          ...state.sourceIssues,
          [sourceName]: {
            ...current,
            diagnosing: false,
            diagnosis,
          },
        },
      };
    });
  },

  dismissSourceIssue: (sourceName) => {
    set((state) => {
      const copy = { ...state.sourceIssues };
      delete copy[sourceName];
      return { sourceIssues: copy };
    });
  },

  clearAllSourceIssues: () => set({ sourceIssues: {} }),
}));

// Register Suwayomi / source failure listener automatically
registerSourceErrorReporter((event) => {
  void useAiStore.getState().recordSourceError(event);
});
