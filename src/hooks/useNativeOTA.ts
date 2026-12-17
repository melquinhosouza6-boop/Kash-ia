import { useCallback, useEffect, useState } from 'react';
import { getApiOrigin, isNativeMobileShell, resolveApiUrl } from '../lib/api.ts';

export interface OtaManifestFile {
  path: string;
  size: number;
  sha256: string;
}

export interface OtaManifestInfo {
  version: string;
  buildId: string;
  updatedAt: string;
  totalBytes: number;
  files: OtaManifestFile[];
}

export type OtaUpdateStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'ready'
  | 'up-to-date'
  | 'error';

export interface OtaUpdateState {
  isNative: boolean;
  currentVersion: string;
  currentBuildId: string;
  latestManifest: OtaManifestInfo | null;
  status: OtaUpdateStatus;
  progress: { done: number; total: number } | null;
  errorMessage: string | null;
  lastCheckedAt: number | null;
}

declare global {
  interface Window {
    __KASH_OTA_BUILD_ID__?: string;
    __KASH_APP_VERSION__?: string;
    __kashApplySwUpdate?: (reloadPage?: boolean) => Promise<void>;
  }
}

const OTA_CACHE_NAME = 'kash-native-ota-v1';
const OTA_HASH_MAP_KEY = 'kash_native_ota_file_hashes';
const OTA_ACTIVE_BUILD_KEY = 'kash_native_ota_active_build';
const DEFAULT_APP_VERSION = '2.4.6';

function getCurrentBuildId(): string {
  if (typeof window === 'undefined') return '';
  if (window.__KASH_OTA_BUILD_ID__) return window.__KASH_OTA_BUILD_ID__;
  try {
    return window.localStorage.getItem(OTA_ACTIVE_BUILD_KEY) || '';
  } catch {
    return '';
  }
}

function getCurrentAppVersion(): string {
  if (typeof window === 'undefined') return DEFAULT_APP_VERSION;
  return window.__KASH_APP_VERSION__ || DEFAULT_APP_VERSION;
}

let sharedState: OtaUpdateState = {
  isNative: typeof window !== 'undefined' ? isNativeMobileShell() : false,
  currentVersion: getCurrentAppVersion(),
  currentBuildId: getCurrentBuildId(),
  latestManifest: null,
  status: 'idle',
  progress: null,
  errorMessage: null,
  lastCheckedAt: null,
};

const listeners = new Set<() => void>();
let inFlightCheck: Promise<void> | null = null;
let startupCheckScheduled = false;
let loadedWebBaselineBuildId: string | null =
  typeof window !== 'undefined' && window.__KASH_OTA_BUILD_ID__
    ? window.__KASH_OTA_BUILD_ID__
    : null;

function setSharedState(patch: Partial<OtaUpdateState>) {
  sharedState = { ...sharedState, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

function appendCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}`;
}

function readSavedFileHashes(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OTA_HASH_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeSavedFileHashes(hashes: Record<string, string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OTA_HASH_MAP_KEY, JSON.stringify(hashes));
  } catch {
    // ignore storage quota errors
  }
}

function injectNativeBootstrapIntoHtml(
  html: string,
  opts: { apiOrigin: string; buildId: string; version: string }
): string {
  let out = html.replace(/<link[^>]*rel=["']manifest["'][^>]*>/gi, '');
  const bootstrap = `<script>window.__KASH_NATIVE_APP__=true;window.__KASH_API_ORIGIN__=${JSON.stringify(
    opts.apiOrigin
  ).replace(/</g, '\\u003c')};window.__KASH_OTA_BUILD_ID__=${JSON.stringify(
    opts.buildId
  ).replace(/</g, '\\u003c')};window.__KASH_APP_VERSION__=${JSON.stringify(
    opts.version
  ).replace(/</g, '\\u003c')};if('serviceWorker' in navigator){navigator.serviceWorker.register('/ota-sw.js').catch(function(){});}</script>`;

  if (out.includes('<head>')) {
    return out.replace('<head>', `<head>\n    ${bootstrap}`);
  }
  return `${bootstrap}\n${out}`;
}

async function ensureOtaServiceWorkerReady(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/ota-sw.js');
    await Promise.race([
      navigator.serviceWorker.ready.then(() => undefined),
      new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
    ]);
  } catch {
    // non-fatal if WebView restricts SW registration
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

async function runNativeOtaCheck(manual = false): Promise<void> {
  const apiOrigin = getApiOrigin();
  if (!apiOrigin || typeof window === 'undefined') {
    setSharedState({
      status: 'error',
      errorMessage: 'Servidor na nuvem não configurado.',
      lastCheckedAt: Date.now(),
    });
    return;
  }

  const startedAt = Date.now();
  setSharedState({
    isNative: true,
    status: 'checking',
    errorMessage: null,
    progress: null,
  });

  const manifestRes = await fetchWithTimeout(
    appendCacheBuster(`${apiOrigin}/api/app/ota/manifest`),
    8000
  );
  if (!manifestRes.ok) {
    throw new Error(`Servidor retornou HTTP ${manifestRes.status}`);
  }
  const manifest = (await manifestRes.json()) as OtaManifestInfo;
  const activeBuild = getCurrentBuildId();

  if (manual) {
    const elapsed = Date.now() - startedAt;
    if (elapsed < 450) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 450 - elapsed));
    }
  }

  if (!manifest?.buildId || manifest.buildId === 'dev') {
    setSharedState({
      latestManifest: manifest,
      status: 'up-to-date',
      lastCheckedAt: Date.now(),
    });
    return;
  }

  if (activeBuild && manifest.buildId === activeBuild) {
    setSharedState({
      latestManifest: manifest,
      currentVersion: manifest.version || getCurrentAppVersion(),
      currentBuildId: activeBuild,
      status: 'up-to-date',
      lastCheckedAt: Date.now(),
    });
    return;
  }

  if (typeof caches === 'undefined') {
    setSharedState({
      latestManifest: manifest,
      status: 'error',
      errorMessage: 'Armazenamento offline indisponível neste aparelho.',
      lastCheckedAt: Date.now(),
    });
    return;
  }

  await ensureOtaServiceWorkerReady();
  const cache = await caches.open(OTA_CACHE_NAME);
  const savedHashes = readSavedFileHashes();
  const nextHashes: Record<string, string> = {};

  const filesToDownload: OtaManifestFile[] = [];
  for (const file of manifest.files || []) {
    const cacheKey = `/${file.path.replace(/^\/+/, '')}`;
    const hasHashMatch = savedHashes[file.path] === file.sha256;
    const cachedMatch = hasHashMatch ? await cache.match(cacheKey) : undefined;
    if (hasHashMatch && cachedMatch) {
      nextHashes[file.path] = file.sha256;
    } else {
      filesToDownload.push(file);
    }
  }

  const totalSteps = filesToDownload.length + 1; // +1 for index.html
  let completedSteps = 0;

  setSharedState({
    latestManifest: manifest,
    status: 'downloading',
    progress: { done: 0, total: totalSteps },
  });

  // Download missing or updated static assets in small concurrent batches
  const batchSize = 4;
  for (let i = 0; i < filesToDownload.length; i += batchSize) {
    const batch = filesToDownload.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (file) => {
        const assetUrl = `${apiOrigin}/api/app/ota/asset?path=${encodeURIComponent(file.path)}`;
        const res = await fetchWithTimeout(assetUrl, 20000);
        if (!res.ok) {
          throw new Error(`Falha ao baixar ${file.path} (${res.status})`);
        }
        const buf = await res.arrayBuffer();
        const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
        const cacheKey = `/${file.path.replace(/^\/+/, '')}`;
        await cache.put(
          cacheKey,
          new Response(buf, {
            status: 200,
            headers: {
              'Content-Type': contentType,
              'Cache-Control': 'public, max-age=31536000',
            },
          })
        );
        nextHashes[file.path] = file.sha256;
        completedSteps += 1;
        setSharedState({ progress: { done: completedSteps, total: totalSteps } });
      })
    );
  }

  // Fetch compiled index.html and re-inject native bootstrap
  const indexRes = await fetchWithTimeout(appendCacheBuster(`${apiOrigin}/api/app/ota/index`), 10000);
  if (!indexRes.ok) {
    throw new Error(`Falha ao baixar index.html (${indexRes.status})`);
  }
  const rawIndexHtml = await indexRes.text();
  const patchedHtml = injectNativeBootstrapIntoHtml(rawIndexHtml, {
    apiOrigin,
    buildId: manifest.buildId,
    version: manifest.version || getCurrentAppVersion(),
  });

  await cache.put(
    '/index.html',
    new Response(patchedHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      },
    })
  );

  // Prune stale assets from previous OTA builds
  const expectedPaths = new Set((manifest.files || []).map((f) => `/${f.path.replace(/^\/+/, '')}`));
  expectedPaths.add('/index.html');
  const existingRequests = await cache.keys();
  await Promise.all(
    existingRequests.map((req) => {
      try {
        const pathname = new URL(req.url).pathname;
        if (!expectedPaths.has(pathname)) {
          return cache.delete(req);
        }
      } catch {
        // ignore invalid URL
      }
      return Promise.resolve(false);
    })
  );

  writeSavedFileHashes(nextHashes);
  try {
    window.localStorage.setItem(OTA_ACTIVE_BUILD_KEY, manifest.buildId);
  } catch {
    // ignore storage errors
  }

  window.__kashApplySwUpdate = async () => {
    window.location.reload();
  };

  setSharedState({
    latestManifest: manifest,
    status: 'ready',
    progress: { done: totalSteps, total: totalSteps },
    errorMessage: null,
    lastCheckedAt: Date.now(),
  });

  window.dispatchEvent(new CustomEvent('kash:sw-update'));
}

async function runWebPwaCheck(manual = false): Promise<void> {
  if (typeof window === 'undefined') return;
  const startedAt = Date.now();
  setSharedState({
    isNative: false,
    status: 'checking',
    errorMessage: null,
    progress: null,
  });

  let updateDetected = sharedState.status === 'ready';

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        const previousController = navigator.serviceWorker.controller;
        await reg.update();

        // Wait briefly if a newly fetched SW is still installing
        if (reg.installing) {
          await new Promise<void>((resolve) => {
            const installingWorker = reg.installing;
            if (!installingWorker) {
              resolve();
              return;
            }
            const timer = window.setTimeout(resolve, 1600);
            installingWorker.addEventListener('statechange', () => {
              if (
                installingWorker.state === 'installed' ||
                installingWorker.state === 'activated' ||
                installingWorker.state === 'redundant'
              ) {
                window.clearTimeout(timer);
                resolve();
              }
            });
          });
        }

        if (reg.waiting || (previousController && navigator.serviceWorker.controller !== previousController)) {
          updateDetected = true;
        }
      }
    } catch {
      // ignore SW update check error in dev/restricted mode
    }
  }

  let fetchedManifest: OtaManifestInfo | null = null;
  let manifestError: Error | null = null;

  try {
    const res = await fetchWithTimeout(
      appendCacheBuster(resolveApiUrl('/api/app/ota/manifest')),
      6000
    );
    if (res.ok) {
      fetchedManifest = (await res.json()) as OtaManifestInfo;
    } else {
      manifestError = new Error(`Servidor retornou HTTP ${res.status}`);
    }
  } catch (err) {
    manifestError =
      err instanceof Error ? err : new Error('Sem conexão com o servidor para verificar atualizações.');
  }

  if (manual) {
    const elapsed = Date.now() - startedAt;
    if (elapsed < 450) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 450 - elapsed));
    }
  }

  if (fetchedManifest) {
    const serverBuildId = fetchedManifest.buildId || '';
    if (!loadedWebBaselineBuildId && serverBuildId) {
      loadedWebBaselineBuildId = serverBuildId;
    } else if (
      loadedWebBaselineBuildId &&
      serverBuildId &&
      serverBuildId !== 'dev' &&
      loadedWebBaselineBuildId !== 'dev' &&
      serverBuildId !== loadedWebBaselineBuildId
    ) {
      updateDetected = true;
    }

    if (updateDetected) {
      window.dispatchEvent(new CustomEvent('kash:sw-update'));
    }

    setSharedState({
      latestManifest: fetchedManifest,
      currentVersion: fetchedManifest.version || getCurrentAppVersion(),
      currentBuildId: loadedWebBaselineBuildId || serverBuildId || getCurrentBuildId(),
      status: updateDetected ? 'ready' : 'up-to-date',
      errorMessage: null,
      lastCheckedAt: Date.now(),
    });
    return;
  }

  if (updateDetected) {
    window.dispatchEvent(new CustomEvent('kash:sw-update'));
    setSharedState({
      status: 'ready',
      errorMessage: null,
      lastCheckedAt: Date.now(),
    });
    return;
  }

  if (manual && manifestError) {
    throw manifestError;
  }

  setSharedState({
    status: 'up-to-date',
    lastCheckedAt: Date.now(),
  });
}

export async function checkAppUpdate(options?: { manual?: boolean }): Promise<void> {
  if (inFlightCheck) return inFlightCheck;
  const native = isNativeMobileShell();
  const manual = Boolean(options?.manual);

  inFlightCheck = (async () => {
    try {
      if (native) {
        await runNativeOtaCheck(manual);
      } else {
        await runWebPwaCheck(manual);
      }
    } catch (err) {
      if (manual) {
        setSharedState({
          status: 'error',
          errorMessage:
            err instanceof Error ? err.message : 'Não foi possível verificar atualizações agora.',
          lastCheckedAt: Date.now(),
        });
      } else {
        // Fail silently on background checks so offline/cold-start UX stays seamless
        setSharedState({
          status: 'idle',
          errorMessage: null,
        });
      }
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export async function applyPendingAppUpdate(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (!isNativeMobileShell() && typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => /workbox|vite-pwa|kash-static/i.test(k))
          .map((k) => caches.delete(k))
      );
    }
  } catch {
    // non-fatal
  }

  if (typeof window.__kashApplySwUpdate === 'function') {
    await window.__kashApplySwUpdate(true);
    window.setTimeout(() => window.location.reload(), 350);
    return;
  }
  window.location.reload();
}

export function useNativeOTA(autoStart = false) {
  const [, setTick] = useState(0);

  useEffect(() => {
    const onChange = () => setTick((n) => n + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  useEffect(() => {
    if (!autoStart || startupCheckScheduled || typeof window === 'undefined') return;
    startupCheckScheduled = true;

    // Delay background update check slightly so first render stays instant
    const timer = window.setTimeout(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void checkAppUpdate({ manual: false });
    }, 2800);

    return () => window.clearTimeout(timer);
  }, [autoStart]);

  const checkForUpdate = useCallback(async (manual = true) => {
    await checkAppUpdate({ manual });
  }, []);

  const applyUpdate = useCallback(async () => {
    await applyPendingAppUpdate();
  }, []);

  return {
    ...sharedState,
    checkForUpdate,
    applyUpdate,
  };
}
