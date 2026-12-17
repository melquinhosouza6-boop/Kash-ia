import React, { useState } from 'react';
import { Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useShareInstallLink } from '../hooks/useShareInstallLink.ts';

interface PWAInstallButtonProps {
  variant?: 'pill' | 'block' | 'hero';
  compactLabel?: string;
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line|TikTok|BytedanceWebview|; wv\)/i.test(ua);
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'pill',
  compactLabel,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const { installUrl } = useShareInstallLink();
  const [showGuide, setShowGuide] = useState(false);
  const isDevPreview =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');
  const isInAppBrowser = detectInAppBrowser();

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'hero'
      ? 'w-full min-h-[48px] px-4 rounded-2xl bg-white text-[#06070a] hover:bg-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg'
      : variant === 'block'
      ? 'kash-liquid-pill w-full min-h-[42px] px-4 rounded-full text-[13px] font-medium text-slate-100 hover:text-white flex items-center justify-center gap-2 cursor-pointer'
      : 'min-h-[36px] px-3.5 rounded-full bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap';

  const secondaryClasses =
    variant === 'hero'
      ? 'w-full min-h-[48px] px-4 rounded-2xl bg-white text-[#06070a] hover:bg-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg'
      : variant === 'block'
      ? 'kash-liquid-pill w-full min-h-[42px] px-4 rounded-full text-[13px] font-medium text-slate-100 hover:text-white flex items-center justify-center gap-2 cursor-pointer'
      : 'kash-ios-pill min-h-[38px] px-3 rounded-full text-xs font-medium text-slate-100 hover:text-white flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Instalar Kash IA"
        className={buttonClasses}
      >
        <Download className="w-4 h-4" />
        <span>{compactLabel || (variant === 'pill' ? 'Instalar' : 'Instalar aplicativo')}</span>
      </button>
    );
  }

  if (isInIframe) {
    return (
      <a
        href={installUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={secondaryClasses}
      >
        <Download className={variant === 'hero' ? 'w-4 h-4' : 'w-3.5 h-3.5 text-blue-400'} />
        <span>{compactLabel || (variant === 'pill' ? 'Instalar' : 'Instalar aplicativo')}</span>
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        aria-label="Instalar Kash IA no celular"
        className={secondaryClasses}
      >
        {variant === 'hero' ? (
          <Download className="w-4 h-4" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-blue-400" />
        )}
        <span>{compactLabel || (variant === 'pill' ? 'Instalar' : 'Instalar aplicativo')}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl kash-glass-panel p-5 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl overflow-hidden border border-white/15 bg-[#151822] shrink-0">
                  <img
                    src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                    alt="Kash IA"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">Instalar Kash IA</h3>
                  <p className="text-xs text-slate-400">App direto na tela inicial</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar"
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable ? (
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) setShowGuide(false);
                }}
                className="mt-4 w-full min-h-[42px] rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Instalar agora</span>
              </button>
            ) : isInAppBrowser ? (
              <div className="mt-4 rounded-xl bg-blue-500/10 border border-blue-400/25 p-3 text-xs text-blue-100 flex items-start gap-2.5 leading-relaxed">
                <ExternalLink className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
                <span>
                  Você abriu pelo navegador interno de outro app. Toque em <strong>⋮</strong> ou{' '}
                  <strong>Compartilhar</strong> e escolha <strong>Abrir no Chrome</strong> ou{' '}
                  <strong>Abrir no Safari</strong> para instalar.
                </span>
              </div>
            ) : isIOS ? (
              <ol className="mt-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Toque no botão{' '}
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
                    Role e toque em <strong className="text-white">Adicionar à Tela de Início</strong>.
                  </span>
                </li>
              </ol>
            ) : isDevPreview && !isIOS ? (
              <div className="mt-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <p className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                  Neste link privado (<code className="text-amber-100">ais-dev-</code>), o Android bloqueia a instalação completa de app porque exige login do Google.
                </p>
                <ol className="space-y-2">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span>
                      Para usar como atalho agora no seu celular: toque em <strong className="text-white">⋮</strong> →{' '}
                      <strong className="text-white">Adicionar à tela inicial</strong> →{' '}
                      <strong className="text-white">Criar atalho</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>
                      Para liberar a instalação completa e o link para outras pessoas: publique em{' '}
                      <strong className="text-white">Share / Deploy</strong> no AI Studio.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <ol className="mt-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-white/[0.08] text-white font-semibold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Abra o menu <strong className="text-white">⋮</strong> no canto superior direito do navegador.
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

            <div className="mt-5 space-y-2">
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
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[38px] rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
