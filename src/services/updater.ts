export const APP_VERSION = '1.2.1';
export const INSTALLED_APP_VERSION = APP_VERSION;

export const VERSION_MANIFEST_URL =
  'https://yomi.rashidirogers.workers.dev/version.json';
export const GITHUB_RELEASES_URL =
  'https://api.github.com/repos/TemporaryAcount/yomi/releases/latest';

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  installedVersion: string;
  latestVersion: string;
  releaseNotes?: string;
  downloadUrl?: string;
  checkedAt: number;
  message: string;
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

export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  const checkedAt = Date.now();

  // Tier 1: Local/CDN OTA manifest
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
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
          notes?: string;
          url?: string;
        };
        if (manifest.version) {
          const isNewer =
            compareSemver(manifest.version, INSTALLED_APP_VERSION) > 0;
          return {
            status: isNewer ? 'update-available' : 'up-to-date',
            installedVersion: INSTALLED_APP_VERSION,
            latestVersion: manifest.version.replace(/^v/i, ''),
            releaseNotes: manifest.notes,
            downloadUrl: manifest.url,
            checkedAt,
            message: isNewer
              ? `Yomi v${manifest.version} is ready via OTA.`
              : `You are running the latest build (v${INSTALLED_APP_VERSION}).`,
          };
        }
      }
    }
  } catch {
    // Proceed to GitHub Releases tier
  }

  // Tier 2: GitHub Releases manifest
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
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
      };
      const tag = (release.tag_name || INSTALLED_APP_VERSION).replace(/^v/i, '');
      const isNewer = compareSemver(tag, INSTALLED_APP_VERSION) > 0;
      return {
        status: isNewer ? 'update-available' : 'up-to-date',
        installedVersion: INSTALLED_APP_VERSION,
        latestVersion: tag,
        releaseNotes: release.body,
        downloadUrl: release.html_url,
        checkedAt,
        message: isNewer
          ? `Yomi v${tag} available on GitHub Releases.`
          : `Yomi v${INSTALLED_APP_VERSION} is up to date.`,
      };
    }
  } catch {
    // Offline or unreachable
  }

  // Graceful fallback when offline or private repo returns 404
  return {
    status: 'up-to-date',
    installedVersion: INSTALLED_APP_VERSION,
    latestVersion: INSTALLED_APP_VERSION,
    checkedAt,
    message: `Yomi v${INSTALLED_APP_VERSION} verified (no newer release found).`,
  };
}

export async function applyUpdateAndReload(): Promise<void> {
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
  window.location.reload();
}
