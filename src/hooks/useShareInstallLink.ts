import { useCallback, useEffect, useRef, useState } from 'react';

export interface AppBundleSizes {
  installedAppBytes: number;
  installedAppLabel: string;
  androidZipBytes: number;
  androidZipLabel: string;
  desktopZipBytes: number;
  desktopZipLabel: string;
  launcherHtmlBytes: number;
  launcherHtmlLabel: string;
  serverZipBytes: number;
  serverZipLabel: string;
}

const DEFAULT_BUNDLE_SIZES: AppBundleSizes = {
  installedAppBytes: 5_221_335,
  installedAppLabel: '5,0 MB',
  androidZipBytes: 4_900_000,
  androidZipLabel: '4,7 MB',
  desktopZipBytes: 28_672,
  desktopZipLabel: '28 KB',
  launcherHtmlBytes: 25_600,
  launcherHtmlLabel: '25 KB',
  serverZipBytes: 1_887_436,
  serverZipLabel: '1,8 MB',
};

interface ShareLinkState {
  installUrl: string;
  publicInstallUrl: string;
  downloadPageUrl: string;
  publicDownloadPageUrl: string;
  appUrl: string;
  isPublicLive: boolean;
  hasCustomPublicUrl: boolean;
  isDevHost: boolean;
  sizes: AppBundleSizes;
}

function normalizeServerOrigin(raw?: string): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const withScheme = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

function getFallbackShareState(): ShareLinkState {
  if (typeof window === 'undefined') {
    const appUrl = 'https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app';
    const publicOrigin = 'https://ais-pre-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app';
    return {
      appUrl,
      installUrl: `${appUrl}/?install=1`,
      publicInstallUrl: `${publicOrigin}/?install=1`,
      downloadPageUrl: `${appUrl}/baixar`,
      publicDownloadPageUrl: `${publicOrigin}/baixar`,
      isPublicLive: false,
      hasCustomPublicUrl: false,
      isDevHost: false,
      sizes: DEFAULT_BUNDLE_SIZES,
    };
  }

  const { protocol, host, hostname, origin } = window.location;
  const isDevHost = hostname.startsWith('ais-dev-');
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  const isAiStudioHost = isDevHost || hostname.startsWith('ais-pre-');

  const publicOrigin = isDevHost
    ? `${protocol}//${host.replace(/^ais-dev-/, 'ais-pre-')}`
    : isLocal
    ? 'https://ais-pre-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app'
    : origin;

  return {
    appUrl: origin,
    installUrl: `${origin}/?install=1`,
    publicInstallUrl: `${publicOrigin}/?install=1`,
    downloadPageUrl: `${origin}/baixar`,
    publicDownloadPageUrl: `${publicOrigin}/baixar`,
    isPublicLive: !isDevHost && !isLocal,
    hasCustomPublicUrl: !isAiStudioHost && !isLocal,
    isDevHost,
    sizes: DEFAULT_BUNDLE_SIZES,
  };
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function useShareInstallLink(customServerUrlInput?: string) {
  const [state, setState] = useState<ShareLinkState>(() => getFallbackShareState());
  const [copied, setCopied] = useState(false);
  const [copiedDownloadPage, setCopiedDownloadPage] = useState(false);
  const timerRef = useRef<number | null>(null);
  const downloadTimerRef = useRef<number | null>(null);

  const normalizedCustomOrigin = normalizeServerOrigin(customServerUrlInput);

  useEffect(() => {
    let active = true;
    const shareQuery = normalizedCustomOrigin
      ? `?serverUrl=${encodeURIComponent(normalizedCustomOrigin)}`
      : '';
    fetch(`/api/share-link${shareQuery}`)
      .then(async (res) => {
        if (!res.ok) return null;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) return null;
        return res.json().catch(() => null);
      })
      .then((data: Partial<ShareLinkState> | null) => {
        if (!active || !data?.installUrl || !data?.appUrl) return;
        setState({
          appUrl: data.appUrl,
          installUrl: data.installUrl,
          publicInstallUrl: data.publicInstallUrl || data.installUrl,
          downloadPageUrl: data.downloadPageUrl || `${data.appUrl}/baixar`,
          publicDownloadPageUrl:
            data.publicDownloadPageUrl || data.downloadPageUrl || `${data.appUrl}/baixar`,
          isPublicLive: Boolean(data.isPublicLive),
          hasCustomPublicUrl: Boolean(data.hasCustomPublicUrl),
          isDevHost: Boolean(data.isDevHost),
          sizes: data.sizes ? { ...DEFAULT_BUNDLE_SIZES, ...data.sizes } : DEFAULT_BUNDLE_SIZES,
        });
      })
      .catch(() => undefined);

    return () => {
      active = false;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (downloadTimerRef.current) window.clearTimeout(downloadTimerRef.current);
    };
  }, [normalizedCustomOrigin]);

  const effectiveAppUrl = normalizedCustomOrigin || state.appUrl;
  const effectiveInstallUrl = normalizedCustomOrigin
    ? `${normalizedCustomOrigin}/?install=1`
    : state.installUrl;
  const effectiveDownloadPageUrl = normalizedCustomOrigin
    ? `${normalizedCustomOrigin}/baixar`
    : state.downloadPageUrl;

  const markCopied = useCallback(() => {
    setCopied(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2200);
  }, []);

  const markCopiedDownloadPage = useCallback(() => {
    setCopiedDownloadPage(true);
    if (downloadTimerRef.current) window.clearTimeout(downloadTimerRef.current);
    downloadTimerRef.current = window.setTimeout(() => setCopiedDownloadPage(false), 2200);
  }, []);

  const copyLink = useCallback(async () => {
    const ok = await copyTextSafe(effectiveInstallUrl);
    if (ok) markCopied();
    return ok;
  }, [effectiveInstallUrl, markCopied]);

  const copyDownloadPageLink = useCallback(async () => {
    const ok = await copyTextSafe(effectiveDownloadPageUrl);
    if (ok) markCopiedDownloadPage();
    return ok;
  }, [effectiveDownloadPageUrl, markCopiedDownloadPage]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const shareLink = useCallback(async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Kash IA — Instalar aplicativo',
          text: 'Acesse e instale o aplicativo Kash IA diretamente no seu celular:',
          url: effectiveInstallUrl,
        });
        return true;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return false;
      }
    }
    return copyLink();
  }, [effectiveInstallUrl, copyLink]);

  const shareDownloadPageLink = useCallback(async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Baixar KASH IA App',
          text: 'Baixe ou instale o aplicativo KASH IA conectado à nuvem:',
          url: effectiveDownloadPageUrl,
        });
        return true;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return false;
      }
    }
    return copyDownloadPageLink();
  }, [effectiveDownloadPageUrl, copyDownloadPageLink]);

  const params = new URLSearchParams();
  if (typeof window !== 'undefined') {
    params.set('origin', window.location.origin);
  }
  if (normalizedCustomOrigin) {
    params.set('serverUrl', normalizedCustomOrigin);
  }
  const queryString = params.toString() ? `?${params.toString()}` : '';

  const downloadFileUrl = `/api/launcher.html${queryString}`;
  const downloadAndroidZipUrl = `/api/download/android-app.zip${queryString}`;
  const downloadDesktopZipUrl = `/api/download/desktop-app.zip${queryString}`;
  const downloadServerDeployUrl = '/api/download/server-deploy.zip';

  return {
    ...state,
    appUrl: effectiveAppUrl,
    installUrl: effectiveInstallUrl,
    downloadPageUrl: effectiveDownloadPageUrl,
    normalizedCustomOrigin,
    downloadFileUrl,
    downloadAndroidZipUrl,
    downloadDesktopZipUrl,
    downloadServerDeployUrl,
    copied,
    copiedDownloadPage,
    canNativeShare,
    copyLink,
    copyDownloadPageLink,
    shareLink,
    shareDownloadPageLink,
  };
}
