import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

export const APP_VERSION = '1.2.19';
export const INSTALLED_APP_VERSION = APP_VERSION;

export const VERSION_MANIFEST_URL =
  'https://yomi.rashidirogers.workers.dev/version.json';
export const DEFAULT_OTA_BUNDLE_URL =
  'https://yomi.rashidirogers.workers.dev/ota-bundle.zip';
export const GITHUB_RELEASES_URL =
  'https://api.github.com/repos/TemporaryAcount/yomi/releases/latest';

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  installedVersion: string;
  latestVersion: string;
  releaseNotes?: string;
  downloadUrl?: string;
  apkUrl?: string;
  bundleUrl?: string;
  checksum?: string;
  checkedAt: number;
  message: string;
}

export type UpdateProgressCallback = (percent: number, stage: string) => void;

export async function notifyOtaAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Ignore when running outside native shell
  }
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map(Number);
  const pb = b.replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function formatErrorDetail(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const msg =
      typeof rec.message === 'string'
        ? rec.message
        : typeof rec.error === 'string'
          ? rec.error
          : JSON.stringify(err);
    const code = typeof rec.code === 'string' ? ` [${rec.code}]` : '';
    return `${msg}${code}`;
  }
  return String(err);
}

export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();

  // Tier 1: Cloudflare Workers Static Assets OTA manifest
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const otaRes = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (otaRes.ok) {
      const contentType = otaRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const manifest = (await otaRes.json()) as {
          version?: string;
          releaseNotes?: string;
          notes?: string;
          bundleUrl?: string;
          checksum?: string;
          url?: string;
          apkUrl?: string;
        };
        if (manifest.version) {
          const cleanVersion = manifest.version.replace(/^v/i, '');
          const isNewer = compareSemver(cleanVersion, INSTALLED_APP_VERSION) > 0;
          const notes = manifest.releaseNotes ?? manifest.notes;
          return {
            status: isNewer ? 'update-available' : 'up-to-date',
            installedVersion: INSTALLED_APP_VERSION,
            latestVersion: cleanVersion,
            releaseNotes: notes,
            downloadUrl: manifest.url,
            apkUrl: manifest.apkUrl,
            bundleUrl: manifest.bundleUrl || DEFAULT_OTA_BUNDLE_URL,
            checksum: manifest.checksum,
            checkedAt,
            message: isNewer
              ? `Yomi v${cleanVersion} is ready via OTA${notes ? `: ${notes}` : '.'}`
              : `You are running the latest build (v${INSTALLED_APP_VERSION}).`,
          };
        }
      }
    }
  } catch {
    // Proceed to GitHub Releases tier
  }

  // Tier 2: GitHub Releases manifest + APK asset fallback
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const ghRes = await fetch(GITHUB_RELEASES_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (ghRes.ok) {
      const release = (await ghRes.json()) as {
        tag_name?: string;
        body?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const tag = (release.tag_name || INSTALLED_APP_VERSION).replace(
        /^v/i,
        ''
      );
      const isNewer = compareSemver(tag, INSTALLED_APP_VERSION) > 0;
      const apkAsset = release.assets?.find((a) =>
        a.name?.toLowerCase().endsWith('.apk')
      );

      return {
        status: isNewer ? 'update-available' : 'up-to-date',
        installedVersion: INSTALLED_APP_VERSION,
        latestVersion: tag,
        releaseNotes: release.body,
        downloadUrl: release.html_url,
        apkUrl: apkAsset?.browser_download_url,
        checkedAt,
        message: isNewer
          ? `Yomi v${tag} is available on GitHub Releases.`
          : `Yomi v${INSTALLED_APP_VERSION} is up to date.`,
      };
    }
  } catch {
    // Offline or unreachable
  }

  return {
    status: 'up-to-date',
    installedVersion: INSTALLED_APP_VERSION,
    latestVersion: INSTALLED_APP_VERSION,
    checkedAt,
    message: `Yomi v${INSTALLED_APP_VERSION} verified (no newer release found).`,
  };
}

export async function applyUpdateAndReload(
  update?: UpdateCheckResult | null,
  onProgress?: UpdateProgressCallback
): Promise<string | null> {
  if (Capacitor.isNativePlatform() && update?.bundleUrl) {
    let downloadHandle: { remove: () => Promise<void> } | null = null;
    try {
      onProgress?.(5, 'Connecting to OTA server...');
      downloadHandle = await CapacitorUpdater.addListener(
        'updaterEvent',
        (event) => {
          if (event.type === 'download') {
            const pct = Math.min(
              99,
              Math.max(5, Math.round(event.data.percent))
            );
            onProgress?.(pct, `Downloading OTA bundle (${pct}%)...`);
          }
        }
      );

      const bundle = await CapacitorUpdater.download({
        url: update.bundleUrl,
        version: update.latestVersion,
        checksum: update.checksum,
      });
      onProgress?.(100, 'Applying update & reloading...');
      await CapacitorUpdater.set(bundle);
      return null;
    } catch (err) {
      return `OTA update failed: ${formatErrorDetail(err)}`;
    } finally {
      if (downloadHandle) {
        void downloadHandle.remove();
      }
    }
  }

  if (Capacitor.isNativePlatform() && (update?.apkUrl || update?.downloadUrl)) {
    const target = update.apkUrl || update.downloadUrl;
    if (target) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return null;
    }
  }

  onProgress?.(50, 'Clearing web cache...');
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update()));
    }
  } catch {
    // Ignore cache clear failures
  }
  onProgress?.(100, 'Reloading...');
  window.location.reload();
  return null;
}
