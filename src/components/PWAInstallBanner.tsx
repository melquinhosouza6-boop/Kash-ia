import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line|TikTok|BytedanceWebview|; wv\)/i.test(ua);
}

const DISMISS_STORAGE_KEY = 'kash_pwa_banner_dismissed_at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function isRecentlyDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState<boolean>(() => isRecentlyDismissed());
  const [wantsInstall, setWantsInstall] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [delayElapsed, setDelayElapsed] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('install') === '1') {
        setWantsInstall(true);
        setDismissed(false);
        setDelayElapsed(true);
      }
      setIsInAppBrowser(detectInAppBrowser());
    }
    const timer = window.setTimeout(() => setDelayElapsed(true), 3500);
    return () => window.clearTimeout(timer);
  }, []);

  if (isInstalled || dismissed || isInIframe) {
    return null;
  }

  if (!wantsInstall && (!isInstallable || !delayElapsed)) {
    return null;
  }

  const handleClose = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined' && wantsInstall) {
      const url = new URL(window.location.href);
      url.searchParams.delete('install');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  };

  const handleInstall = async () => {
    const ok = await install();
    if (ok) {
      handleClose();
    }
  };

  // Dedicated centered install experience when opened via shared ?install=1 link
  if (wantsInstall) {
    return (
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4"
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-sm rounded-[26px] kash-glass-panel p-6 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-13 h-13 rounded-2xl overflow-hidden border border-white/15 bg-[#151822] shrink-0 shadow-lg">
                  <img
                    src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                    alt="Kash IA"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-white leading-tight">
                    Instalar Kash IA
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    App oficial na tela inicial
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Fechar"
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-4 text-xs text-slate-300 leading-relaxed">
              {isInstallable
                ? 'Toque no botão abaixo para instalar o Kash IA direto no seu dispositivo e usar em tela cheia.'
                : isInAppBrowser
                ? 'Você abriu este link dentro de um navegador interno (como WhatsApp ou Instagram). Para baixar/instalar, abra no navegador principal:'
                : isIOS
                ? 'No Safari do iPhone ou iPad, siga estes 2 passos rápidos para instalar:'
                : 'Se o aviso automático não aparecer em alguns segundos, instale direto pelo menu do navegador:'}
            </p>

            {isInstallable && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="mt-4 w-full min-h-[44px] px-4 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg"
              >
                <Download className="w-4 h-4" />
                <span>Baixar e instalar agora</span>
              </button>
            )}

            {!isInstallable && isInAppBrowser && (
              <div className="mt-3.5 rounded-xl bg-blue-500/10 border border-blue-400/25 p-3 text-xs text-blue-100 flex items-start gap-2.5 leading-relaxed">
                <ExternalLink className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
                <span>
                  Toque no menu <strong>⋮</strong> ou <strong>Compartilhar</strong> e escolha{' '}
                  <strong>Abrir no Chrome</strong> ou <strong>Abrir no Safari</strong>.
                </span>
              </div>
            )}

            {!isInstallable && !isInAppBrowser && isIOS && (
              <ol className="mt-3.5 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Toque em{' '}
                    <strong className="inline-flex items-center gap-1 text-white">
                      Compartilhar <Share className="w-3 h-3 inline" />
                    </strong>{' '}
                    na barra do Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Toque em <strong className="text-white">Adicionar à Tela de Início</strong>.
                  </span>
                </li>
              </ol>
            )}

            {!isInstallable && !isInAppBrowser && !isIOS && typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-') && (
              <div className="mt-3.5 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <p className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                  Neste link privado (<code className="text-amber-100">ais-dev-</code>), o Android bloqueia a instalação completa porque o acesso exige conta Google.
                </p>
                <p>
                  Para testar no seu celular agora, use <strong>⋮ → Adicionar à tela inicial → Criar atalho</strong>. Para liberar o download direto para outras pessoas, publique em <strong>Share / Deploy</strong> no AI Studio.
                </p>
              </div>
            )}

            {!isInstallable && !isInAppBrowser && !isIOS && !(typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-')) && (
              <ol className="mt-3.5 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Toque no menu <strong className="text-white">⋮</strong> no canto superior do navegador.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Toque em <strong className="text-white">Instalar aplicativo</strong> ou{' '}
                    <strong className="text-white">Adicionar à tela inicial</strong>.
                  </span>
                </li>
              </ol>
            )}

            <div className="mt-4 space-y-2">
              <a
                href={
                  typeof window !== 'undefined'
                    ? `/api/launcher.html?origin=${encodeURIComponent(window.location.origin)}`
                    : '/api/launcher.html'
                }
                download="Kash-IA.html"
                className="w-full min-h-[38px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-slate-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-400" />
                <span>Baixar arquivo para compartilhar (.html)</span>
              </a>

              <button
                type="button"
                onClick={handleClose}
                className="w-full min-h-[38px] rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
              >
                Continuar no navegador
              </button>
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="kash-glass-panel fixed bottom-[calc(env(safe-area-inset-bottom)+14px)] left-3 right-3 sm:left-auto sm:right-5 sm:w-[360px] z-50 rounded-2xl p-3.5"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl overflow-hidden border border-white/15 bg-[#151822] shrink-0">
            <img
              src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
              alt="Kash IA"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-white">Instalar Kash IA</p>
            <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
              {isInstallable
                ? 'Adicione na tela inicial para abrir em tela cheia como app.'
                : isIOS
                ? 'Toque em Compartilhar e depois em Adicionar à Tela de Início.'
                : 'Toque no menu ⋮ do navegador e escolha Instalar aplicativo.'}
            </p>

            {isInstallable && (
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="mt-2.5 min-h-[36px] px-4 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Instalar agora</span>
              </button>
            )}

            {!isInstallable && !isIOS && (
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-blue-300">
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>Menu ⋮ → Instalar aplicativo</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar aviso de instalação"
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
