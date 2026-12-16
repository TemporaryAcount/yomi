import type { MediaFormat, ReadingDirection } from '../types/manga';
import { yomiStorage } from '../utils/storage';

export const DEFAULT_WORKERS_AI_URL =
  import.meta.env.VITE_WORKERS_AI_URL ||
  'https://yomi-ai-worker.rashidirogers.workers.dev';

export const WORKERS_AI_URL_STORAGE_KEY = 'yomi_workers_ai_url_v1';
export const YOMI_API_KEY_STORAGE_KEY = 'YOMI_API_KEY';

const AI_CACHE_PREFIX = 'yomi_workers_ai_cache_v1:';
const MAX_LOCAL_CACHE_KEYS = 80;

const memoryCache = new Map<string, unknown>();

function normalizeWorkerUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return DEFAULT_WORKERS_AI_URL;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

let activeWorkersAiUrl: string = (() => {
  const saved = yomiStorage.getSync(WORKERS_AI_URL_STORAGE_KEY);
  if (!saved) {
    void yomiStorage.set(WORKERS_AI_URL_STORAGE_KEY, DEFAULT_WORKERS_AI_URL);
    return DEFAULT_WORKERS_AI_URL;
  }
  return normalizeWorkerUrl(saved);
})();

let activeApiKey: string = yomiStorage.getSync(YOMI_API_KEY_STORAGE_KEY) ?? '';

export function getWorkersAiUrl(): string {
  return activeWorkersAiUrl;
}

export function getYomiApiKey(): string {
  return activeApiKey;
}

export async function setWorkersAiUrlConfig(url: string): Promise<string> {
  const normalized = normalizeWorkerUrl(url);
  activeWorkersAiUrl = normalized;
  await yomiStorage.set(WORKERS_AI_URL_STORAGE_KEY, normalized);
  return normalized;
}

export async function setYomiApiKeyConfig(apiKey: string): Promise<string> {
  const cleaned = apiKey.trim();
  activeApiKey = cleaned;
  if (cleaned) {
    await yomiStorage.set(YOMI_API_KEY_STORAGE_KEY, cleaned);
  } else {
    await yomiStorage.remove(YOMI_API_KEY_STORAGE_KEY);
  }
  return cleaned;
}

export async function hydrateWorkersAiConfig(): Promise<{
  workersAiUrl: string;
  apiKey: string;
}> {
  const [savedUrl, savedKey] = await Promise.all([
    yomiStorage.getAsync(WORKERS_AI_URL_STORAGE_KEY),
    yomiStorage.getAsync(YOMI_API_KEY_STORAGE_KEY),
  ]);

  if (savedUrl) {
    activeWorkersAiUrl = normalizeWorkerUrl(savedUrl);
  } else {
    activeWorkersAiUrl = DEFAULT_WORKERS_AI_URL;
    await yomiStorage.set(WORKERS_AI_URL_STORAGE_KEY, DEFAULT_WORKERS_AI_URL);
  }

  activeApiKey = (savedKey ?? '').trim();
  return {
    workersAiUrl: activeWorkersAiUrl,
    apiKey: activeApiKey,
  };
}

export function clearWorkersAiCache(): void {
  memoryCache.clear();
  try {
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(AI_CACHE_PREFIX)) {
        toDelete.push(k);
      }
    }
    toDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }
}

function readAiCache<T>(key: string): T | null {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) as T;
  }
  try {
    const raw = window.localStorage.getItem(`${AI_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    memoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeAiCache<T>(key: string, value: T): void {
  memoryCache.set(key, value);
  try {
    const existingKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(AI_CACHE_PREFIX)) {
        existingKeys.push(k);
      }
    }
    if (existingKeys.length >= MAX_LOCAL_CACHE_KEYS) {
      existingKeys
        .slice(0, Math.max(10, existingKeys.length - MAX_LOCAL_CACHE_KEYS + 1))
        .forEach((k) => window.localStorage.removeItem(k));
    }
    window.localStorage.setItem(
      `${AI_CACHE_PREFIX}${key}`,
      JSON.stringify(value)
    );
  } catch {
    // Ignore localStorage quota limits
  }
}

function buildWorkerHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const key = activeApiKey.trim();
  // Omit Authorization header ONLY when YOMI_API_KEY is empty
  if (key.length > 0) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

class WorkerHttpError extends Error {
  readonly status: number;
  readonly rawBody: string;

  constructor(status: number, message: string, rawBody = '') {
    super(message);
    this.name = 'WorkerHttpError';
    this.status = status;
    this.rawBody = rawBody;
  }
}

function unwrapWorkerPayload(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '');
    try {
      const parsed = JSON.parse(cleaned) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return { text: raw };
    }
    return { text: raw };
  }

  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const nestedCandidate = obj.result ?? obj.data ?? obj.output;
    if (typeof nestedCandidate === 'string') {
      const inner = unwrapWorkerPayload(nestedCandidate);
      return { ...obj, ...inner };
    }
    if (
      nestedCandidate &&
      typeof nestedCandidate === 'object' &&
      !Array.isArray(nestedCandidate)
    ) {
      return { ...obj, ...(nestedCandidate as Record<string, unknown>) };
    }
    if (typeof obj.response === 'string') {
      const inner = unwrapWorkerPayload(obj.response);
      return { ...obj, ...inner };
    }
    return obj;
  }

  if (Array.isArray(raw)) {
    return { items: raw };
  }

  return {};
}

async function callWorkerJson(
  path: string,
  options: {
    method: 'GET' | 'POST';
    body?: Record<string, unknown>;
    timeoutMs?: number;
  }
): Promise<{ payload: Record<string, unknown>; latencyMs: number; status: number }> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 18000;
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();

  try {
    const url = `${getWorkersAiUrl()}${path.startsWith('/') ? path : `/${path}`}`;
    const res = await fetch(url, {
      method: options.method,
      headers: buildWorkerHeaders(options.method === 'POST'),
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - start);
    const rawText = await res.text();

    if (!res.ok) {
      throw new WorkerHttpError(
        res.status,
        `Workers AI HTTP ${res.status}`,
        rawText
      );
    }

    let parsed: unknown = {};
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { text: rawText };
      }
    }

    return {
      payload: unwrapWorkerPayload(parsed),
      latencyMs,
      status: res.status,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Fetches a local/LAN image URL (e.g. http://192.168.68.65:4567/api/v1/manga/...)
 * directly on the client and converts it to a base64 data URL so yomi-ai-worker
 * never attempts to fetch a private 192.168.x.x IP remotely.
 */
async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image blob'));
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function prepareImageForWorker(imageSrc: string): Promise<string> {
  if (!imageSrc) return '';
  if (
    imageSrc.startsWith('data:image/jpeg;base64,') ||
    imageSrc.startsWith('data:image/png;base64,') ||
    imageSrc.startsWith('data:image/webp;base64,')
  ) {
    return imageSrc;
  }

  // Prefer direct client-side fetch -> Blob -> base64 data URL (plus optional resize)
  if (/^https?:\/\//i.test(imageSrc) && typeof fetch !== 'undefined') {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      const res = await fetch(imageSrc, { signal: controller.signal });
      window.clearTimeout(timer);
      if (res.ok) {
        const blob = await res.blob();
        const rawDataUrl = await blobToDataUrl(blob);
        if (typeof document === 'undefined' || typeof Image === 'undefined') {
          return rawDataUrl;
        }
        // Downscale oversized manga scans to <=1024px JPEG for fast Workers AI inference
        const compressed = await new Promise<string>((resolve) => {
          const img = new Image();
          img.onload = () => {
            try {
              const maxEdge = 1024;
              const scale = Math.min(
                1,
                maxEdge / Math.max(img.naturalWidth || 800, img.naturalHeight || 1200)
              );
              const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
              const h = Math.max(1, Math.round((img.naturalHeight || 1200) * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(rawDataUrl);
                return;
              }
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.82));
            } catch {
              resolve(rawDataUrl);
            }
          };
          img.onerror = () => resolve(rawDataUrl);
          img.src = rawDataUrl;
        });
        return compressed;
      }
    } catch {
      // Fall through to <img> canvas fallback
    }
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return imageSrc;
  }

  try {
    const dataUri = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeout = window.setTimeout(
        () => reject(new Error('Image encode timeout')),
        4000
      );
      img.onload = () => {
        window.clearTimeout(timeout);
        try {
          const maxEdge = 1024;
          const naturalW = img.naturalWidth || 800;
          const naturalH = img.naturalHeight || 1200;
          const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
          const w = Math.max(1, Math.round(naturalW * scale));
          const h = Math.max(1, Math.round(naturalH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(imageSrc);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch {
          resolve(imageSrc);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeout);
        resolve(imageSrc);
      };
      img.src = imageSrc;
    });
    return dataUri;
  } catch {
    return imageSrc;
  }
}

function extractTextFromSvgDataUri(imageSrc: string): string[] {
  if (!imageSrc.startsWith('data:image/svg+xml')) return [];
  try {
    const commaIdx = imageSrc.indexOf(',');
    if (commaIdx < 0) return [];
    const decoded = decodeURIComponent(imageSrc.slice(commaIdx + 1));
    const matches = Array.from(decoded.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi));
    return matches
      .map((m) =>
        m[1]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .trim()
      )
      .filter((t) => t.length > 0 && !/^YOMI READER/i.test(t));
  } catch {
    return [];
  }
}

function formatFallbackStatus(err: unknown): string {
  if (err instanceof WorkerHttpError) {
    if (err.status === 401 || err.status === 403) {
      return activeApiKey.trim()
        ? `Workers AI rejected API key (HTTP ${err.status}) — showing local preview`
        : 'Add YOMI_API_KEY in Settings for live Workers AI inference';
    }
    return `Workers AI HTTP ${err.status} — showing resilient fallback`;
  }
  return 'Workers AI unreachable — showing offline fallback';
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val
      .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
      .filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

// ============================================================================
// 1. GET /health -> checkWorkerHealth()
// ============================================================================

export interface WorkerHealthResult {
  ok: boolean;
  reachable: boolean;
  authenticated: boolean;
  status: 'healthy' | 'auth_required' | 'error' | 'offline';
  httpCode?: number;
  latencyMs?: number;
  version?: string;
  service?: string;
  message: string;
}

export async function checkWorkerHealth(): Promise<WorkerHealthResult> {
  const start = performance.now();
  try {
    const { payload, latencyMs, status } = await callWorkerJson('/health', {
      method: 'GET',
      timeoutMs: 6500,
    });

    const service =
      typeof payload.service === 'string'
        ? payload.service
        : typeof payload.worker === 'string'
          ? payload.worker
          : 'yomi-ai-worker';
    const version =
      typeof payload.version === 'string' ? payload.version : undefined;

    return {
      ok: true,
      reachable: true,
      authenticated: true,
      status: 'healthy',
      httpCode: status,
      latencyMs,
      version,
      service,
      message: `Connected to ${service}${version ? ` (v${version})` : ''} in ${latencyMs}ms`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    if (err instanceof WorkerHttpError) {
      if (err.status === 401 || err.status === 403) {
        return {
          ok: false,
          reachable: true,
          authenticated: false,
          status: 'auth_required',
          httpCode: err.status,
          latencyMs,
          message: activeApiKey.trim()
            ? `Worker reachable (${latencyMs}ms) — YOMI_API_KEY unauthorized (${err.status})`
            : `Worker online (${latencyMs}ms) — enter YOMI_API_KEY to authenticate`,
        };
      }
      return {
        ok: false,
        reachable: true,
        authenticated: false,
        status: 'error',
        httpCode: err.status,
        latencyMs,
        message: `Worker returned HTTP ${err.status}`,
      };
    }

    return {
      ok: false,
      reachable: false,
      authenticated: false,
      status: 'offline',
      message: 'Workers AI endpoint unreachable — offline fallback active',
    };
  }
}

// ============================================================================
// 2. POST /translate-page -> translatePage({ image, targetLang, cacheKey })
// ============================================================================

export interface TranslatePageInput {
  image: string;
  targetLang: string;
  cacheKey: string;
}

export interface TranslatedBubbleSegment {
  id: string;
  originalText?: string;
  translatedText: string;
  speaker?: string;
  type: 'dialogue' | 'sfx' | 'narration';
  xPercent: number;
  yPercent: number;
}

export interface TranslatePageResult {
  cacheKey: string;
  targetLang: string;
  segments: TranslatedBubbleSegment[];
  pageNote?: string;
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

const LOCAL_PHRASE_TRANSLATIONS: Record<string, Record<string, string>> = {
  Spanish: {
    'The threshold has finally opened...': 'El umbral finalmente se ha abierto...',
    'To be continued in the next chapter.': 'Continuará en el próximo capítulo.',
    'Watch the shadows! Something is moving!': '¡Cuidado con las sombras! ¡Algo se mueve!',
    'Focus your stance. Every strike counts.': 'Concentra tu postura. Cada golpe cuenta.',
  },
  French: {
    'The threshold has finally opened...': 'Le seuil est enfin ouvert...',
    'To be continued in the next chapter.': 'À suivre dans le prochain chapitre.',
    'Watch the shadows! Something is moving!': 'Attention aux ombres ! Quelque chose bouge !',
    'Focus your stance. Every strike counts.': 'Concentre ta garde. Chaque coup compte.',
  },
  Japanese: {
    'The threshold has finally opened...': 'ついに境界の扉が開かれた…',
    'To be continued in the next chapter.': '次話へ続く。',
    'Watch the shadows! Something is moving!': '影に気をつけろ！何かが動いている！',
    'Focus your stance. Every strike counts.': '構えを集中しろ。一撃一撃が勝負だ。',
  },
  Korean: {
    'The threshold has finally opened...': '마침내 경계의 문이 열렸다...',
    'To be continued in the next chapter.': '다음 화에 계속됩니다.',
    'Watch the shadows! Something is moving!': '그림자를 조심해! 무언가 움직이고 있어!',
    'Focus your stance. Every strike counts.': '자세를 집중해라. 모든 일격이 중요하다.',
  },
  German: {
    'The threshold has finally opened...': 'Die Schwelle hat sich endlich geöffnet...',
    'To be continued in the next chapter.': 'Fortsetzung im nächsten Kapitel.',
    'Watch the shadows! Something is moving!': 'Achte auf die Schatten! Etwas bewegt sich!',
    'Focus your stance. Every strike counts.': 'Konzentriere deine Haltung. Jeder Schlag zählt.',
  },
  Portuguese: {
    'The threshold has finally opened...': 'O limiar finalmente se abriu...',
    'To be continued in the next chapter.': 'Continua no próximo capítulo.',
    'Watch the shadows! Something is moving!': 'Cuidado com as sombras! Algo está se movendo!',
    'Focus your stance. Every strike counts.': 'Foque sua postura. Cada golpe importa.',
  },
};

const DEFAULT_BUBBLE_POSITIONS = [
  { xPercent: 50, yPercent: 16 },
  { xPercent: 30, yPercent: 48 },
  { xPercent: 70, yPercent: 54 },
  { xPercent: 50, yPercent: 78 },
];

export async function translatePage({
  image,
  targetLang,
  cacheKey,
}: TranslatePageInput): Promise<TranslatePageResult> {
  const effectiveCacheKey = `translate:${cacheKey}:${targetLang}`;
  const cached = readAiCache<TranslatePageResult>(effectiveCacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const encodedImage = await prepareImageForWorker(image);
    const { payload } = await callWorkerJson('/translate-page', {
      method: 'POST',
      body: {
        image: encodedImage,
        targetLang,
        cacheKey,
      },
      timeoutMs: 24000,
    });

    const rawBlocks =
      (Array.isArray(payload.segments) && payload.segments) ||
      (Array.isArray(payload.blocks) && payload.blocks) ||
      (Array.isArray(payload.bubbles) && payload.bubbles) ||
      (Array.isArray(payload.translations) && payload.translations) ||
      (Array.isArray(payload.lines) && payload.lines) ||
      [];

    let segments: TranslatedBubbleSegment[] = rawBlocks
      .map((item, idx): TranslatedBubbleSegment | null => {
        if (typeof item === 'string') {
          const pos = DEFAULT_BUBBLE_POSITIONS[idx % DEFAULT_BUBBLE_POSITIONS.length];
          return {
            id: `seg-${idx + 1}`,
            translatedText: item,
            type: 'dialogue',
            ...pos,
          };
        }
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const translated =
          (typeof rec.translatedText === 'string' && rec.translatedText) ||
          (typeof rec.translated === 'string' && rec.translated) ||
          (typeof rec.translation === 'string' && rec.translation) ||
          (typeof rec.text === 'string' && rec.text) ||
          '';
        if (!translated.trim()) return null;

        const box =
          rec.box && typeof rec.box === 'object'
            ? (rec.box as Record<string, unknown>)
            : rec.bbox && typeof rec.bbox === 'object'
              ? (rec.bbox as Record<string, unknown>)
              : null;

        const rawX = Number(box?.x ?? rec.x ?? rec.xPercent);
        const rawY = Number(box?.y ?? rec.y ?? rec.yPercent);
        const pos = DEFAULT_BUBBLE_POSITIONS[idx % DEFAULT_BUBBLE_POSITIONS.length];
        const xPercent = Number.isFinite(rawX)
          ? rawX <= 1
            ? Math.round(rawX * 100)
            : Math.min(90, Math.max(10, Math.round(rawX)))
          : pos.xPercent;
        const yPercent = Number.isFinite(rawY)
          ? rawY <= 1
            ? Math.round(rawY * 100)
            : Math.min(90, Math.max(10, Math.round(rawY)))
          : pos.yPercent;

        const rawType = String(rec.type ?? 'dialogue').toLowerCase();
        const type: 'dialogue' | 'sfx' | 'narration' =
          rawType === 'sfx'
            ? 'sfx'
            : rawType === 'narration'
              ? 'narration'
              : 'dialogue';

        return {
          id: `seg-${idx + 1}`,
          originalText:
            typeof rec.originalText === 'string'
              ? rec.originalText
              : typeof rec.original === 'string'
                ? rec.original
                : typeof rec.sourceText === 'string'
                  ? rec.sourceText
                  : undefined,
          translatedText: translated.trim(),
          speaker: typeof rec.speaker === 'string' ? rec.speaker : undefined,
          type,
          xPercent,
          yPercent,
        };
      })
      .filter((item): item is TranslatedBubbleSegment => item !== null);

    if (segments.length === 0) {
      const singleText =
        (typeof payload.translatedText === 'string' && payload.translatedText) ||
        (typeof payload.translation === 'string' && payload.translation) ||
        (typeof payload.text === 'string' && payload.text) ||
        '';
      if (singleText.trim()) {
        segments = [
          {
            id: 'seg-1',
            translatedText: singleText.trim(),
            type: 'dialogue',
            xPercent: 50,
            yPercent: 18,
          },
        ];
      }
    }

    if (segments.length === 0) {
      segments = [
        {
          id: 'seg-empty',
          translatedText: `No untranslated dialogue detected on this page (${targetLang}).`,
          type: 'narration',
          xPercent: 50,
          yPercent: 16,
        },
      ];
    }

    const result: TranslatePageResult = {
      cacheKey,
      targetLang,
      segments,
      pageNote:
        typeof payload.note === 'string'
          ? payload.note
          : typeof payload.summary === 'string'
            ? payload.summary
            : undefined,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(effectiveCacheKey, result);
    return result;
  } catch (err) {
    const svgLines = extractTextFromSvgDataUri(image);
    const sourceDialogue = svgLines[0] || 'Focus your stance. Every strike counts.';
    const sceneLine = svgLines[1] || 'Dramatic panel confrontation';
    const langDict = LOCAL_PHRASE_TRANSLATIONS[targetLang];
    const localizedDialogue =
      langDict?.[sourceDialogue] ??
      (targetLang === 'English'
        ? sourceDialogue
        : `[${targetLang}] ${sourceDialogue}`);

    return {
      cacheKey,
      targetLang,
      segments: [
        {
          id: 'fallback-1',
          originalText: sourceDialogue,
          translatedText: localizedDialogue,
          type: 'dialogue',
          xPercent: 50,
          yPercent: 15,
        },
        {
          id: 'fallback-2',
          originalText: sceneLine,
          translatedText:
            targetLang === 'English'
              ? sceneLine
              : `[${targetLang}] ${sceneLine}`,
          type: 'narration',
          xPercent: 50,
          yPercent: 53,
        },
      ],
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 3. POST /recap -> getChapterRecap({ seriesTitle, chapterNumber, synopses })
// ============================================================================

export interface ChapterRecapInput {
  seriesTitle: string;
  chapterNumber: number;
  synopses: string[];
}

export interface ChapterRecapResult {
  seriesTitle: string;
  chapterNumber: number;
  coveredThroughChapter: number;
  headline: string;
  recap: string;
  keyPoints: string[];
  activeCharacters: string[];
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

export async function getChapterRecap({
  seriesTitle,
  chapterNumber,
  synopses,
}: ChapterRecapInput): Promise<ChapterRecapResult> {
  const safeChapter = Math.max(1, Math.floor(chapterNumber));
  const coveredThrough = Math.max(1, safeChapter - 1);
  const cacheKey = `recap:${seriesTitle.toLowerCase()}:ch${safeChapter}`;

  const cached = readAiCache<ChapterRecapResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/recap', {
      method: 'POST',
      body: {
        seriesTitle,
        chapterNumber: safeChapter,
        synopses,
      },
      timeoutMs: 18000,
    });

    const recapText =
      (typeof payload.recap === 'string' && payload.recap) ||
      (typeof payload.summary === 'string' && payload.summary) ||
      (typeof payload.text === 'string' && payload.text) ||
      '';

    if (!recapText.trim()) {
      throw new Error('Empty recap response');
    }

    const keyPoints = toStringArray(
      payload.keyPoints ?? payload.bullets ?? payload.highlights ?? payload.events
    );
    const activeCharacters = toStringArray(
      payload.activeCharacters ?? payload.characters ?? payload.cast
    );

    const result: ChapterRecapResult = {
      seriesTitle,
      chapterNumber: safeChapter,
      coveredThroughChapter: coveredThrough,
      headline:
        typeof payload.headline === 'string' && payload.headline.trim()
          ? payload.headline.trim()
          : `Story So Far — Up to Chapter ${coveredThrough}`,
      recap: recapText.trim(),
      keyPoints:
        keyPoints.length > 0
          ? keyPoints
          : [`Events strictly bounded prior to Chapter ${safeChapter}.`],
      activeCharacters,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const basePremise =
      synopses[0] ||
      `${seriesTitle} builds toward a pivotal turning point entering Chapter ${safeChapter}.`;
    const recentArcs = synopses.slice(1, 4);

    return {
      seriesTitle,
      chapterNumber: safeChapter,
      coveredThroughChapter: coveredThrough,
      headline: `Previously on ${seriesTitle} (Through Ch. ${coveredThrough})`,
      recap: `${basePremise} Heading into Chapter ${safeChapter}, tensions from Chapters ${Math.max(1, safeChapter - 5)}–${coveredThrough} have converged without revealing any events from Chapter ${safeChapter} onward.`,
      keyPoints:
        recentArcs.length > 0
          ? recentArcs
          : [
              `Core conflict established across Chapters 1–${coveredThrough}.`,
              `All spoilers from Chapter ${safeChapter}+ are strictly filtered out.`,
            ],
      activeCharacters: [],
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 4. POST /vibe-search -> searchByVibe({ query, candidates })
// ============================================================================

export interface VibeSearchCandidate {
  id: string;
  title: string;
  description: string;
  synopsis?: string;
  tags: string[];
  genres?: string[];
  format?: string;
  status?: string;
  author?: string;
}

export interface VibeSearchInput {
  query: string;
  candidates: VibeSearchCandidate[];
}

export interface VibeMatchItem {
  id: string;
  score: number; // 0..100
  reason: string;
  matchedVibes: string[];
}

export interface VibeSearchResult {
  query: string;
  moodSummary: string;
  matches: VibeMatchItem[];
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

export async function searchByVibe({
  query,
  candidates,
}: VibeSearchInput): Promise<VibeSearchResult> {
  const cleanQuery = query.trim();
  const candidateSignature = candidates.map((c) => c.id).sort().join(',');
  const cacheKey = `vibe:${cleanQuery.toLowerCase()}:${candidateSignature.length}`;

  const cached = readAiCache<VibeSearchResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/vibe-search', {
      method: 'POST',
      body: {
        query: cleanQuery,
        candidates,
      },
      timeoutMs: 18000,
    });

    const rawMatches =
      (Array.isArray(payload.matches) && payload.matches) ||
      (Array.isArray(payload.results) && payload.results) ||
      (Array.isArray(payload.recommendations) && payload.recommendations) ||
      (Array.isArray(payload.items) && payload.items) ||
      [];

    const byTitle = new Map(
      candidates.map((c) => [c.title.toLowerCase(), c.id])
    );
    const validIds = new Set(candidates.map((c) => c.id));

    const matches: VibeMatchItem[] = rawMatches
      .map((item, idx): VibeMatchItem | null => {
        if (typeof item === 'string') {
          const id = validIds.has(item)
            ? item
            : byTitle.get(item.toLowerCase());
          if (!id) return null;
          return {
            id,
            score: Math.max(65, 96 - idx * 5),
            reason: `Matches "${cleanQuery}" tone and narrative pacing.`,
            matchedVibes: [],
          };
        }
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const rawId = typeof rec.id === 'string' ? rec.id : '';
        const rawTitle = typeof rec.title === 'string' ? rec.title : '';
        const resolvedId = validIds.has(rawId)
          ? rawId
          : byTitle.get(rawTitle.toLowerCase()) ||
            candidates.find((c) =>
              rawTitle
                ? c.title.toLowerCase().includes(rawTitle.toLowerCase())
                : false
            )?.id;

        if (!resolvedId) return null;

        const rawScore = Number(rec.score ?? rec.confidence ?? rec.similarity);
        const normalizedScore = Number.isFinite(rawScore)
          ? rawScore <= 1
            ? Math.round(rawScore * 100)
            : Math.min(100, Math.max(1, Math.round(rawScore)))
          : Math.max(68, 95 - idx * 6);

        return {
          id: resolvedId,
          score: normalizedScore,
          reason:
            (typeof rec.reason === 'string' && rec.reason) ||
            (typeof rec.explanation === 'string' && rec.explanation) ||
            (typeof rec.why === 'string' && rec.why) ||
            `Strong thematic alignment with "${cleanQuery}".`,
          matchedVibes: toStringArray(rec.vibeTags ?? rec.tags ?? rec.moods),
        };
      })
      .filter((m): m is VibeMatchItem => m !== null);

    if (matches.length === 0) {
      throw new Error('No structured vibe matches returned');
    }

    const result: VibeSearchResult = {
      query: cleanQuery,
      moodSummary:
        (typeof payload.moodSummary === 'string' && payload.moodSummary) ||
        (typeof payload.summary === 'string' && payload.summary) ||
        `Ranked ${matches.length} series matching "${cleanQuery}"`,
      matches,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    // Semantic keyword + mood synonym fallback scorer
    const tokens = cleanQuery
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .filter((t) => t.length >= 2);

    const synonymBoosts: Record<string, string[]> = {
      cozy: ['slice of life', 'frieren', 'healing', 'journey', 'warm', 'comedy'],
      chill: ['slice of life', 'comedy', 'frieren', 'eleceed', 'store'],
      dark: ['dark fantasy', 'horror', 'revenge', 'hatred', 'berserk', 'demon', 'apocalypse'],
      ruthless: ['emperor', 'demonic', 'leveling', 'shadow', 'betrayed', 'hatred'],
      op: ['level', 'monarch', 'emperor', 'nanomachine', 'awakened', 'strongest'],
      sword: ['swordplay', 'blade', 'musashi', 'martial', 'katana', 'samurai'],
      funny: ['comedy', 'cat', 'hitman', 'occult', 'absurd', 'ghosts', 'aliens'],
      smart: ['psychological', 'omniscient', 'reader', 'calculation', 'scenarios'],
      apocalypse: ['omniscient', 'gates', 'scenarios', 'dungeon', 'monsters'],
    };

    const expandedTerms = new Set(tokens);
    tokens.forEach((tok) => {
      Object.entries(synonymBoosts).forEach(([key, list]) => {
        if (tok.includes(key) || key.includes(tok)) {
          list.forEach((s) => expandedTerms.add(s));
        }
      });
    });

    const scored = candidates
      .map((cand) => {
        const haystack =
          `${cand.title} ${cand.description} ${cand.tags.join(' ')} ${cand.format ?? ''} ${cand.author ?? ''}`.toLowerCase();
        let hits = 0;
        const matched: string[] = [];
        expandedTerms.forEach((term) => {
          if (haystack.includes(term)) {
            hits += tokens.includes(term) ? 22 : 12;
            if (matched.length < 3) matched.push(term);
          }
        });
        const baseScore = Math.min(98, 52 + hits);
        return {
          cand,
          hits,
          score: baseScore,
          matched,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    return {
      query: cleanQuery,
      moodSummary: `Semantic vibe ranking for "${cleanQuery}"`,
      matches: scored.map(({ cand, score, matched }) => ({
        id: cand.id,
        score,
        reason:
          matched.length > 0
            ? `Blends ${cand.tags.slice(0, 2).join(' & ')} themes resonating with ${matched.join(', ')}.`
            : `High-affinity ${cand.format ?? 'series'} featuring ${cand.tags.slice(0, 3).join(', ')}.`,
        matchedVibes: cand.tags.slice(0, 3),
      })),
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 5. POST /classify -> classifySeries({ title, description, tags })
// ============================================================================

export interface ClassifySeriesInput {
  title: string;
  description: string;
  tags: string[];
}

export interface ClassifySeriesResult {
  title: string;
  predictedFormat: MediaFormat;
  suggestedGenres: string[];
  moodTags: string[];
  contentRating: 'Safe' | 'Suggestive' | 'Mature 18+';
  isNsfw: boolean;
  confidence: number; // 0..100
  contentWarnings: string[];
  reasoning: string;
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

export async function classifySeries({
  title,
  description,
  tags,
}: ClassifySeriesInput): Promise<ClassifySeriesResult> {
  const cacheKey = `classify:${title.trim().toLowerCase()}:${tags.join(',').toLowerCase()}`;
  const cached = readAiCache<ClassifySeriesResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/classify', {
      method: 'POST',
      body: {
        title,
        description,
        tags,
      },
      timeoutMs: 15000,
    });

    const rawFormat = String(payload.format ?? payload.predictedFormat ?? 'Manga');
    const predictedFormat: MediaFormat = /manhwa|webtoon/i.test(rawFormat)
      ? 'Manhwa'
      : /manhua/i.test(rawFormat)
        ? 'Manhua'
        : 'Manga';

    const isNsfw = Boolean(
      payload.isNsfw ??
        payload.nsfw ??
        payload.mature ??
        payload.isAdult ??
        /18\+|nsfw|adult|explicit|erotica/i.test(
          String(payload.contentRating ?? payload.ageRating ?? '')
        )
    );

    const rawRating = String(
      payload.contentRating ?? payload.ageRating ?? (isNsfw ? 'Mature 18+' : 'Safe')
    );
    const contentRating: 'Safe' | 'Suggestive' | 'Mature 18+' = isNsfw
      ? 'Mature 18+'
      : /suggestive|teen\+|ecchi|16\+/i.test(rawRating)
        ? 'Suggestive'
        : 'Safe';

    const rawConf = Number(payload.confidence ?? 0.92);
    const confidence = Number.isFinite(rawConf)
      ? rawConf <= 1
        ? Math.round(rawConf * 100)
        : Math.min(100, Math.round(rawConf))
      : 92;

    const suggestedGenres = toStringArray(
      payload.genres ?? payload.suggestedGenres ?? payload.tags ?? tags
    );
    const moodTags = toStringArray(payload.moodTags ?? payload.vibes ?? payload.themes);
    const contentWarnings = toStringArray(
      payload.contentWarnings ?? payload.warnings
    );

    const result: ClassifySeriesResult = {
      title,
      predictedFormat,
      suggestedGenres:
        suggestedGenres.length > 0 ? suggestedGenres : ['Action', 'Fantasy'],
      moodTags: moodTags.length > 0 ? moodTags : ['High Stakes', 'Character Driven'],
      contentRating,
      isNsfw,
      confidence,
      contentWarnings,
      reasoning:
        (typeof payload.reasoning === 'string' && payload.reasoning) ||
        (typeof payload.explanation === 'string' && payload.explanation) ||
        (typeof payload.summary === 'string' && payload.summary) ||
        `Classified "${title}" from synopsis and tag signals.`,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const combined = `${title} ${description} ${tags.join(' ')}`.toLowerCase();
    const isNsfw =
      /18\+|nsfw|mature|explicit|gore|sacrifice to demons|brutal|erotica|adult|smut/i.test(
        combined
      );
    const isSuggestive = /horror|blood|absurd|occult|revenge|hatred/i.test(combined);
    const predictedFormat: MediaFormat =
      /manhwa|webtoon|hunter|dungeon|murim|gates/i.test(combined)
        ? 'Manhwa'
        : /manhua|cultivation|steward|demon emperor/i.test(combined)
          ? 'Manhua'
          : 'Manga';

    const inferredGenres = new Set<string>(tags);
    if (/sword|blade|strike|hitman|battle|hunter|fight/.test(combined))
      inferredGenres.add('Action');
    if (/magic|demon|elf|dungeon|enchanted|system/.test(combined))
      inferredGenres.add('Fantasy');
    if (/laugh|cat|store|absurd|dare/.test(combined))
      inferredGenres.add('Comedy');
    if (/apocalypse|mind|novel|scenarios/.test(combined))
      inferredGenres.add('Psychological');

    const warnings: string[] = [];
    if (isNsfw) warnings.push('Graphic Violence / Mature 18+ Themes');
    else if (isSuggestive) warnings.push('Intense Combat / Supernatural Peril');

    return {
      title,
      predictedFormat,
      suggestedGenres: Array.from(inferredGenres).slice(0, 6),
      moodTags: isNsfw
        ? ['Grimdark', 'Visceral', 'Seinen']
        : ['Dynamic Pacing', 'Immersive Worldbuilding'],
      contentRating: isNsfw
        ? 'Mature 18+'
        : isSuggestive
          ? 'Suggestive'
          : 'Safe',
      isNsfw,
      confidence: 87,
      contentWarnings: warnings,
      reasoning: isNsfw
        ? 'Detected mature/dark thematic markers suitable for Yomi 18+ Vault gating.'
        : `Evaluated narrative tone and ${predictedFormat} structural cues; safe for general catalog shelves.`,
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 6. POST /narrate-page -> narratePage({ image, readingDirection, previousPageSpeakers })
// ============================================================================

export interface NarratePageInput {
  image: string;
  readingDirection: ReadingDirection;
  previousPageSpeakers: string[];
}

export interface DialogueBreakdownLine {
  panelOrder: number;
  speaker: string;
  line: string;
  emotion: string;
}

export interface NarratePageResult {
  readingDirection: ReadingDirection;
  sceneSetting: string;
  mood: string;
  dramaticNarration: string;
  dialogueLines: DialogueBreakdownLine[];
  detectedSpeakers: string[];
  sfxNotes: string[];
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

export async function narratePage({
  image,
  readingDirection,
  previousPageSpeakers,
}: NarratePageInput): Promise<NarratePageResult> {
  const imageHash = `${image.slice(0, 48)}:${image.slice(-48)}:${image.length}`;
  const cacheKey = `narrate:${readingDirection}:${previousPageSpeakers.join(',')}:${imageHash}`;
  const cached = readAiCache<NarratePageResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const encodedImage = await prepareImageForWorker(image);
    const { payload } = await callWorkerJson('/narrate-page', {
      method: 'POST',
      body: {
        image: encodedImage,
        readingDirection,
        previousPageSpeakers,
      },
      timeoutMs: 24000,
    });

    const rawDialogue =
      (Array.isArray(payload.dialogueLines) && payload.dialogueLines) ||
      (Array.isArray(payload.dialogue) && payload.dialogue) ||
      (Array.isArray(payload.lines) && payload.lines) ||
      (Array.isArray(payload.panels) && payload.panels) ||
      [];

    const dialogueLines: DialogueBreakdownLine[] = rawDialogue
      .map((item, idx): DialogueBreakdownLine | null => {
        if (typeof item === 'string') {
          return {
            panelOrder: idx + 1,
            speaker: previousPageSpeakers[0] || `Speaker ${idx + 1}`,
            line: item,
            emotion: 'Focused',
          };
        }
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const line =
          (typeof rec.line === 'string' && rec.line) ||
          (typeof rec.text === 'string' && rec.text) ||
          (typeof rec.dialogue === 'string' && rec.dialogue) ||
          '';
        if (!line.trim()) return null;
        return {
          panelOrder: Number(rec.panelOrder ?? rec.panel ?? idx + 1) || idx + 1,
          speaker:
            (typeof rec.speaker === 'string' && rec.speaker) ||
            (typeof rec.character === 'string' && rec.character) ||
            previousPageSpeakers[idx % Math.max(1, previousPageSpeakers.length)] ||
            'Unattributed Speaker',
          line: line.trim(),
          emotion:
            (typeof rec.emotion === 'string' && rec.emotion) ||
            (typeof rec.tone === 'string' && rec.tone) ||
            'Intense',
        };
      })
      .filter((d): d is DialogueBreakdownLine => d !== null);

    const narrationText =
      (typeof payload.dramaticNarration === 'string' && payload.dramaticNarration) ||
      (typeof payload.narration === 'string' && payload.narration) ||
      (typeof payload.description === 'string' && payload.description) ||
      (typeof payload.text === 'string' && payload.text) ||
      'Silence hangs across the panels before the decisive exchange unfolds.';

    const explicitSpeakers = toStringArray(
      payload.detectedSpeakers ?? payload.speakers
    );
    const detectedSpeakers =
      explicitSpeakers.length > 0
        ? explicitSpeakers
        : Array.from(new Set(dialogueLines.map((d) => d.speaker)));

    const result: NarratePageResult = {
      readingDirection,
      sceneSetting:
        (typeof payload.sceneSetting === 'string' && payload.sceneSetting) ||
        (typeof payload.setting === 'string' && payload.setting) ||
        'High-contrast sequential panel layout',
      mood:
        (typeof payload.mood === 'string' && payload.mood) || 'Cinematic Tension',
      dramaticNarration: narrationText.trim(),
      dialogueLines,
      detectedSpeakers,
      sfxNotes: toStringArray(payload.sfxNotes ?? payload.sfx),
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const svgLines = extractTextFromSvgDataUri(image);
    const spokenLine =
      svgLines[0] || 'Keep your eyes locked on the target—this ends right here.';
    const sceneHeader = svgLines[1] || 'Pivotal mid-chapter clash';
    const leadSpeaker = previousPageSpeakers[0] || 'Protagonist';
    const secondSpeaker = previousPageSpeakers[1] || 'Companion';
    const dirLabel =
      readingDirection === 'rtl'
        ? 'right-to-left manga panel flow'
        : readingDirection === 'vertical'
          ? 'top-to-bottom webtoon scroll flow'
          : 'left-to-right panel progression';

    return {
      readingDirection,
      sceneSetting: `${sceneHeader} (${dirLabel})`,
      mood: 'Dramatic Momentum',
      dramaticNarration: `Following ${dirLabel}, the camera cuts sharply into ${sceneHeader.toLowerCase()}. ${
        previousPageSpeakers.length > 0
          ? `Carrying over from the previous page with ${previousPageSpeakers.join(' & ')}, `
          : ''
      }shadows fracture across the frame as ${leadSpeaker} steadies their breath and delivers a decisive warning.`,
      dialogueLines: [
        {
          panelOrder: 1,
          speaker: leadSpeaker,
          line: spokenLine,
          emotion: 'Resolute',
        },
        {
          panelOrder: 2,
          speaker: secondSpeaker,
          line:
            readingDirection === 'rtl'
              ? 'Right flank is clear—move on my signal!'
              : 'Stay sharp, the pressure in the room just shifted.',
          emotion: 'Urgent',
        },
      ],
      detectedSpeakers: [leadSpeaker, secondSpeaker],
      sfxNotes: ['WHOOSH (Motion burst)', 'THUD (Footstep impact)'],
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 7. POST /universe-order -> getUniverseOrder({ seriesTitle, author })
// ============================================================================

export interface UniverseOrderInput {
  seriesTitle: string;
  author?: string;
}

export interface UniverseOrderEntry {
  order: number;
  title: string;
  relation: string;
  format?: string;
  note?: string;
  isCurrent: boolean;
}

export interface UniverseOrderResult {
  seriesTitle: string;
  universeName: string;
  hasSharedUniverse: boolean;
  summary: string;
  entries: UniverseOrderEntry[];
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

const KNOWN_UNIVERSE_GUIDES: Record<
  string,
  Omit<UniverseOrderResult, 'seriesTitle' | 'cached' | 'fromFallback' | 'statusNote'>
> = {
  'solo leveling': {
    universeName: 'Solo Leveling / Shadow Monarch Saga',
    hasSharedUniverse: true,
    summary:
      'Read the main 179-chapter Solo Leveling story first, followed by the 21 epilogue side stories, before starting the next-generation sequel Solo Leveling: Ragnarok.',
    entries: [
      {
        order: 1,
        title: 'Solo Leveling (Main Story Ch. 1–179)',
        relation: 'Main Series',
        format: 'Manhwa',
        note: 'Sung Jinwoo’s awakening through the Monarch War conclusion.',
        isCurrent: true,
      },
      {
        order: 2,
        title: 'Solo Leveling: Side Stories (Ch. 180–200)',
        relation: 'Epilogue Arc',
        format: 'Manhwa',
        note: 'Essential post-reset timeline epilogue bridging directly to Suho.',
        isCurrent: false,
      },
      {
        order: 3,
        title: 'Solo Leveling: Ragnarok',
        relation: 'Direct Sequel',
        format: 'Manhwa',
        note: 'Follows Sung Suho against the Outer Gods / Itarim.',
        isCurrent: false,
      },
    ],
  },
  'nano machine': {
    universeName: 'Cheonma (Heavenly Demon) Shared Murim Universe',
    hasSharedUniverse: true,
    summary:
      'Author Han-Joong-Wueol-Ya connects five Murim series across centuries of the Demonic Cult’s history. You can read Nano Machine first or follow historical chronology.',
    entries: [
      {
        order: 1,
        title: 'Invincible Mumu',
        relation: 'Distant Era',
        format: 'Novel / Manhwa',
        note: 'Earliest mythological roots of the shared Murim world.',
        isCurrent: false,
      },
      {
        order: 2,
        title: 'Absolute Sword Sense',
        relation: 'Prequel Era',
        format: 'Manhwa',
        note: 'Centuries prior to Nano Machine; introduces key martial bloodlines.',
        isCurrent: false,
      },
      {
        order: 3,
        title: 'Myst, Might, Mayhem',
        relation: 'Origin Prequel',
        format: 'Manhwa',
        note: 'Chronicles Cheon Ma, the First Heavenly Demon and Yeo-Woon’s ancestor.',
        isCurrent: false,
      },
      {
        order: 4,
        title: 'Nano Machine',
        relation: 'Main Series',
        format: 'Manhwa',
        note: 'Cheon Yeo-Woon’s rise with 7th-gen future nanotechnology.',
        isCurrent: true,
      },
      {
        order: 5,
        title: 'Descent of the Demon God',
        relation: 'Direct Sequel',
        format: 'Novel / Adaptation',
        note: 'Continues Cheon Yeo-Woon’s journey in the future era.',
        isCurrent: false,
      },
    ],
  },
  "omniscient reader's viewpoint": {
    universeName: 'Sing Shong Star Stream & Tree of Imagery Multiverse',
    hasSharedUniverse: true,
    summary:
      'Sing Shong’s works share a broader cosmological multiverse with subtle crossover cameos, though each story stands completely on its own.',
    entries: [
      {
        order: 1,
        title: "Omniscient Reader's Viewpoint",
        relation: 'Main Series',
        format: 'Manhwa',
        note: 'Primary Star Stream narrative following Kim Dokja.',
        isCurrent: true,
      },
      {
        order: 2,
        title: 'The World After the Fall',
        relation: 'Shared Multiverse',
        format: 'Manhwa',
        note: 'Parallel Sing Shong series featuring Jaehwan (cameo connection).',
        isCurrent: false,
      },
    ],
  },
};

export async function getUniverseOrder({
  seriesTitle,
  author,
}: UniverseOrderInput): Promise<UniverseOrderResult> {
  const cacheKey = `universe:${seriesTitle.trim().toLowerCase()}:${(author ?? '').trim().toLowerCase()}`;
  const cached = readAiCache<UniverseOrderResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/universe-order', {
      method: 'POST',
      body: {
        seriesTitle,
        author: author ?? '',
      },
      timeoutMs: 16000,
    });

    const rawEntries =
      (Array.isArray(payload.entries) && payload.entries) ||
      (Array.isArray(payload.order) && payload.order) ||
      (Array.isArray(payload.readingOrder) && payload.readingOrder) ||
      (Array.isArray(payload.series) && payload.series) ||
      (Array.isArray(payload.items) && payload.items) ||
      [];

    const entries: UniverseOrderEntry[] = rawEntries
      .map((item, idx): UniverseOrderEntry | null => {
        if (typeof item === 'string') {
          return {
            order: idx + 1,
            title: item,
            relation:
              item.toLowerCase().includes(seriesTitle.toLowerCase())
                ? 'Main Series'
                : 'Related Entry',
            isCurrent: item.toLowerCase().includes(seriesTitle.toLowerCase()),
          };
        }
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const entryTitle =
          (typeof rec.title === 'string' && rec.title) ||
          (typeof rec.name === 'string' && rec.name) ||
          '';
        if (!entryTitle.trim()) return null;

        const isCurrent =
          typeof rec.isCurrent === 'boolean'
            ? rec.isCurrent
            : entryTitle.toLowerCase() === seriesTitle.toLowerCase();

        return {
          order: Number(rec.order ?? rec.step ?? idx + 1) || idx + 1,
          title: entryTitle.trim(),
          relation:
            (typeof rec.relation === 'string' && rec.relation) ||
            (typeof rec.type === 'string' && rec.type) ||
            (isCurrent ? 'Main Series' : 'Franchise Entry'),
          format: typeof rec.format === 'string' ? rec.format : undefined,
          note:
            (typeof rec.note === 'string' && rec.note) ||
            (typeof rec.description === 'string' && rec.description) ||
            (typeof rec.recommendedWhen === 'string' && rec.recommendedWhen) ||
            undefined,
          isCurrent,
        };
      })
      .filter((e): e is UniverseOrderEntry => e !== null);

    if (entries.length === 0) {
      throw new Error('No universe entries returned');
    }

    const result: UniverseOrderResult = {
      seriesTitle,
      universeName:
        (typeof payload.universeName === 'string' && payload.universeName) ||
        (typeof payload.franchise === 'string' && payload.franchise) ||
        `${seriesTitle} Continuity`,
      hasSharedUniverse:
        typeof payload.hasSharedUniverse === 'boolean'
          ? payload.hasSharedUniverse
          : entries.length > 1,
      summary:
        (typeof payload.summary === 'string' && payload.summary) ||
        (typeof payload.note === 'string' && payload.note) ||
        `Recommended reading progression for ${seriesTitle}.`,
      entries,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const known = KNOWN_UNIVERSE_GUIDES[seriesTitle.trim().toLowerCase()];
    if (known) {
      return {
        seriesTitle,
        ...known,
        fromFallback: true,
        statusNote: formatFallbackStatus(err),
      };
    }

    return {
      seriesTitle,
      universeName: `${seriesTitle} Standalone Continuity`,
      hasSharedUniverse: false,
      summary: `${seriesTitle}${author ? ` by ${author}` : ''} is a self-contained continuity—start directly at Chapter 1 with no required prequels or spin-offs.`,
      entries: [
        {
          order: 1,
          title: `${seriesTitle} (Chapters 1 – Latest)`,
          relation: 'Main Series',
          note: 'Primary standalone serialization; read in chapter release order.',
          isCurrent: true,
        },
      ],
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 8. POST /glossary -> getSpoilerSafeGlossary({ seriesTitle, currentChapter, queryTerm })
// ============================================================================

export interface SpoilerSafeGlossaryInput {
  seriesTitle: string;
  currentChapter: number;
  queryTerm: string;
}

export interface SpoilerSafeGlossaryResult {
  seriesTitle: string;
  queryTerm: string;
  maxChapterAllowed: number;
  category: string;
  shortRole: string;
  definition: string;
  knownFacts: string[];
  spoilerShieldNote: string;
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

const OFFLINE_GLOSSARY_SNIPPETS: Record<
  string,
  { category: string; shortRole: string; earlyBio: string; midBio?: string; midMinCh?: number }
> = {
  'sung jinwoo': {
    category: 'Character',
    shortRole: 'Awakened Hunter & System Player',
    earlyBio:
      'Originally nicknamed the World’s Weakest Hunter at E-Rank, Jinwoo survives a deadly Double Dungeon and becomes the sole Player able to level up through daily quests and instant dungeons.',
    midBio:
      'Having cleared the Job Change Quest to become a Necromancer / Shadow Monarch candidate, Jinwoo commands an expanding army of extracted shadow soldiers across S-rank gates.',
    midMinCh: 45,
  },
  igris: {
    category: 'Character',
    shortRole: 'Blood-Red Commander / Shadow Knight',
    earlyBio:
      'A formidable crimson-armored knight guarding an empty throne inside the Job Change Dungeon who tests challengers with honorable swordsmanship.',
    midBio:
      'One of Jinwoo’s most loyal elite shadow soldiers, serving as vanguard swordsman of the shadow legion.',
    midMinCh: 45,
  },
  'taro sakamoto': {
    category: 'Character',
    shortRole: 'Retired Legendary Hitman & Store Owner',
    earlyBio:
      'Once the undisputed ace of the assassin world and former Order member, Sakamoto retired after falling in love and vowed never to kill again while defending his family’s store.',
  },
  'kim dokja': {
    category: 'Character',
    shortRole: 'Sole Reader of Three Ways to Survive',
    earlyBio:
      'An ordinary office worker who was the only reader to finish all 3,149 chapters of a web novel before the Star Stream scenarios turned Seoul into a survival arena.',
  },
  frieren: {
    category: 'Character',
    shortRole: 'Elven Mage of the Hero Party',
    earlyBio:
      'A thousand-year-old elf mage who defeated the Demon King alongside Himmel, Eisen, and Heiter, now retracing their path northward to Aureole with her apprentice Fern.',
  },
  'chihiro rokuhira': {
    category: 'Character',
    shortRole: 'Wielder of Enchanted Blade Enten',
    earlyBio:
      'Son of famed swordsmith Kunishige Rokuhira, Chihiro wields the seventh enchanted katana Enten to reclaim the six stolen blades from the Hishaku.',
  },
};

export async function getSpoilerSafeGlossary({
  seriesTitle,
  currentChapter,
  queryTerm,
}: SpoilerSafeGlossaryInput): Promise<SpoilerSafeGlossaryResult> {
  const safeChapter = Math.max(1, Math.floor(currentChapter));
  const cleanTerm = queryTerm.trim();
  const cacheKey = `glossary:${seriesTitle.trim().toLowerCase()}:ch${safeChapter}:${cleanTerm.toLowerCase()}`;

  const cached = readAiCache<SpoilerSafeGlossaryResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/glossary', {
      method: 'POST',
      body: {
        seriesTitle,
        currentChapter: safeChapter,
        queryTerm: cleanTerm,
      },
      timeoutMs: 16000,
    });

    const definition =
      (typeof payload.definition === 'string' && payload.definition) ||
      (typeof payload.description === 'string' && payload.description) ||
      (typeof payload.summary === 'string' && payload.summary) ||
      (typeof payload.entry === 'string' && payload.entry) ||
      (typeof payload.text === 'string' && payload.text) ||
      '';

    if (!definition.trim()) {
      throw new Error('Empty glossary definition');
    }

    const facts = toStringArray(
      payload.knownFacts ?? payload.facts ?? payload.highlights ?? payload.notes
    );

    const result: SpoilerSafeGlossaryResult = {
      seriesTitle,
      queryTerm:
        (typeof payload.term === 'string' && payload.term.trim()) || cleanTerm,
      maxChapterAllowed: safeChapter,
      category:
        (typeof payload.category === 'string' && payload.category) ||
        (typeof payload.type === 'string' && payload.type) ||
        'Lore Entry',
      shortRole:
        (typeof payload.shortRole === 'string' && payload.shortRole) ||
        (typeof payload.role === 'string' && payload.role) ||
        `Referenced in ${seriesTitle}`,
      definition: definition.trim(),
      knownFacts:
        facts.length > 0
          ? facts
          : [`All details strictly capped at Chapter ${safeChapter}.`],
      spoilerShieldNote: `Spoiler Shield Active: No events after Chapter ${safeChapter} are included.`,
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const preset = OFFLINE_GLOSSARY_SNIPPETS[cleanTerm.toLowerCase()];
    if (preset) {
      const bio =
        preset.midBio && preset.midMinCh && safeChapter >= preset.midMinCh
          ? `${preset.earlyBio} ${preset.midBio}`
          : preset.earlyBio;

      return {
        seriesTitle,
        queryTerm: cleanTerm,
        maxChapterAllowed: safeChapter,
        category: preset.category,
        shortRole: preset.shortRole,
        definition: bio,
        knownFacts: [
          `Knowledge strictly bounded to Chapters 1–${safeChapter} of ${seriesTitle}.`,
          `Future plot twists past Chapter ${safeChapter} are masked.`,
        ],
        spoilerShieldNote: `Spoiler Shield Active: Locked at Chapter ${safeChapter}.`,
        fromFallback: true,
        statusNote: formatFallbackStatus(err),
      };
    }

    return {
      seriesTitle,
      queryTerm: cleanTerm,
      maxChapterAllowed: safeChapter,
      category: 'Character / Lore Term',
      shortRole: `${seriesTitle} Glossary Entry (≤ Ch. ${safeChapter})`,
      definition: `"${cleanTerm}" in ${seriesTitle} — spoiler-guarded reference locked to your reading progress at Chapter ${safeChapter}. Connect YOMI_API_KEY in Settings for deep chapter-accurate Workers AI lore synthesis.`,
      knownFacts: [
        `Spoiler ceiling enforced at Chapter ${safeChapter}.`,
        'Zero revelations beyond your current reading checkpoint.',
      ],
      spoilerShieldNote: `Spoiler Shield Active: Locked at Chapter ${safeChapter}.`,
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}

// ============================================================================
// 9. POST /diagnose-source -> diagnoseSourceError({ sourceName, rawError, httpCode })
// ============================================================================

export interface DiagnoseSourceErrorInput {
  sourceName: string;
  rawError: string;
  httpCode?: number;
}

export interface SourceDiagnosisResult {
  sourceName: string;
  httpCode?: number;
  severity: 'info' | 'warning' | 'critical';
  badgeLabel: string;
  friendlySummary: string;
  suggestedFix: string;
  actionSteps: string[];
  cached?: boolean;
  fromFallback?: boolean;
  statusNote?: string;
}

export async function diagnoseSourceError({
  sourceName,
  rawError,
  httpCode,
}: DiagnoseSourceErrorInput): Promise<SourceDiagnosisResult> {
  const cacheKey = `diag:${sourceName.toLowerCase()}:${httpCode ?? 0}:${rawError.slice(0, 64).toLowerCase()}`;
  const cached = readAiCache<SourceDiagnosisResult>(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const { payload } = await callWorkerJson('/diagnose-source', {
      method: 'POST',
      body: {
        sourceName,
        rawError,
        httpCode: httpCode ?? 0,
      },
      timeoutMs: 12000,
    });

    const friendlySummary =
      (typeof payload.friendlySummary === 'string' && payload.friendlySummary) ||
      (typeof payload.friendlyMessage === 'string' && payload.friendlyMessage) ||
      (typeof payload.diagnosis === 'string' && payload.diagnosis) ||
      (typeof payload.summary === 'string' && payload.summary) ||
      (typeof payload.message === 'string' && payload.message) ||
      '';

    if (!friendlySummary.trim()) {
      throw new Error('Empty source diagnosis');
    }

    const rawSeverity = String(payload.severity ?? 'warning').toLowerCase();
    const severity: 'info' | 'warning' | 'critical' =
      rawSeverity === 'critical' || rawSeverity === 'error'
        ? 'critical'
        : rawSeverity === 'info' || rawSeverity === 'low'
          ? 'info'
          : 'warning';

    const result: SourceDiagnosisResult = {
      sourceName,
      httpCode,
      severity,
      badgeLabel:
        (typeof payload.badgeLabel === 'string' && payload.badgeLabel) ||
        (typeof payload.badge === 'string' && payload.badge) ||
        (typeof payload.category === 'string' && payload.category) ||
        (httpCode ? `${sourceName} • HTTP ${httpCode}` : `${sourceName} Issue`),
      friendlySummary: friendlySummary.trim(),
      suggestedFix:
        (typeof payload.suggestedFix === 'string' && payload.suggestedFix) ||
        (typeof payload.fix === 'string' && payload.fix) ||
        (typeof payload.recommendation === 'string' && payload.recommendation) ||
        'Refresh extension sources in Settings or verify your Suwayomi LAN connection.',
      actionSteps: toStringArray(payload.actionSteps ?? payload.steps),
      cached: false,
      fromFallback: false,
    };

    writeAiCache(cacheKey, result);
    return result;
  } catch (err) {
    const lower = rawError.toLowerCase();
    let badgeLabel = `${sourceName} Connection Alert`;
    let severity: 'info' | 'warning' | 'critical' = 'warning';
    let friendlySummary = `${sourceName} did not respond in time while Yomi fell back to cached/local content.`;
    let suggestedFix =
      'Verify your Suwayomi server is running on the same Wi-Fi LAN and tap Retry.';
    let actionSteps = [
      'Confirm Suwayomi Server is active at your configured LAN URL in Settings.',
      'Tap Refresh Extensions in Settings to pull the latest source APK updates.',
    ];

    if (httpCode === 403 || lower.includes('cloudflare') || lower.includes('cf-')) {
      badgeLabel = 'Upstream Protection (403)';
      friendlySummary = `${sourceName} is temporarily blocking automated requests with an upstream firewall check.`;
      suggestedFix =
        'Configure FlareSolverr in Suwayomi Server settings or switch to an alternate mirror source like MangaDex / Comick.';
      actionSteps = [
        'Enable FlareSolverr in your Suwayomi Server WebUI settings.',
        'Or open Discover and select an alternate source for this series.',
      ];
    } else if (httpCode === 429 || lower.includes('rate')) {
      badgeLabel = 'Source Rate Limited (429)';
      severity = 'info';
      friendlySummary = `${sourceName} throttled rapid requests to protect upstream bandwidth.`;
      suggestedFix =
        'Wait 30–60 seconds before retrying, or read chapters already saved in Yomi Offline Cache.';
    } else if (httpCode === 404) {
      badgeLabel = 'Series Moved or Updated (404)';
      friendlySummary = `${sourceName} changed its URL structure or requires an extension update.`;
      suggestedFix =
        'Open Settings → Extension Sources and tap Refresh Extensions to update the source parser.';
    } else if (
      lower.includes('abort') ||
      lower.includes('timeout') ||
      lower.includes('failed to fetch') ||
      lower.includes('network')
    ) {
      badgeLabel = 'LAN Server Unreachable';
      severity = 'critical';
      friendlySummary = `Could not reach ${sourceName} on your local network (${rawError}).`;
      suggestedFix =
        'Ensure your device is on the 192.168.68.x LAN and Suwayomi is listening on port 4567 with non-localhost binding (0.0.0.0).';
      actionSteps = [
        'Check Settings → Live Backend Servers and click Test Suwayomi.',
        'Verify Suwayomi server.ip is set to 0.0.0.0 and firewall allows TCP 4567.',
      ];
    }

    return {
      sourceName,
      httpCode,
      severity,
      badgeLabel,
      friendlySummary,
      suggestedFix,
      actionSteps,
      fromFallback: true,
      statusNote: formatFallbackStatus(err),
    };
  }
}
