import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
// Initialize global beforeinstallprompt capture immediately on page load
import './hooks/usePWAInstall.ts';

declare global {
  interface Window {
    __kashBootMounted?: boolean;
    __kashHardReload?: () => Promise<void>;
    __kashApplySwUpdate?: (reloadPage?: boolean) => Promise<void>;
  }
}

if (typeof window !== 'undefined') {
  window.__kashBootMounted = true;

  // Recover cleanly once if a stale cached chunk triggers Vite preload failure
  window.addEventListener('vite:preloadError', () => {
    const key = 'kash_preload_retried';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      if (window.__kashHardReload) {
        void window.__kashHardReload();
      } else {
        window.location.reload();
      }
    }
  });
}

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  // Clean up any stale dev-sw.js registered previously so dev/mobile previews never serve stale bundles
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => undefined);
  if (typeof caches !== 'undefined') {
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => /workbox|vite-pwa/i.test(k)).map((k) => caches.delete(k)))
      )
      .catch(() => undefined);
  }
} else if (!import.meta.env.DEV) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('kash:sw-update'));
    },
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('kash:sw-offline-ready'));
    },
  });

  if (typeof window !== 'undefined') {
    window.__kashApplySwUpdate = updateSW;
  }
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado ao renderizar a interface.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#06070a] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-3xl kash-glass-panel p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center mx-auto text-lg font-bold text-blue-300">
              K
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-bold text-white">Algo interrompeu a tela do KASH IA</h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-white text-[#06070a] text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Recarregar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.__kashHardReload) {
                    void window.__kashHardReload();
                  } else {
                    window.location.reload();
                  }
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/[0.06] text-slate-200 text-xs font-medium hover:bg-white/[0.1] transition-colors cursor-pointer"
              >
                Limpar cache e abrir
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
