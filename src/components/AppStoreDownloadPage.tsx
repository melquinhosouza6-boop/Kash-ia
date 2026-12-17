import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  Laptop,
  Server,
  Share,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useShareInstallLink } from '../hooks/useShareInstallLink.ts';

interface AppStoreDownloadPageProps {
  onOpenApp?: () => void;
}

const CUSTOM_SERVER_STORAGE_KEY = 'kash_custom_server_url';

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line|TikTok|BytedanceWebview|; wv\)/i.test(ua);
}

export const AppStoreDownloadPage: React.FC<AppStoreDownloadPageProps> = ({ onOpenApp }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [customServerInput, setCustomServerInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(CUSTOM_SERVER_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const trimmed = customServerInput.trim();
      if (trimmed) {
        window.localStorage.setItem(CUSTOM_SERVER_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(CUSTOM_SERVER_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [customServerInput]);

  const {
    appUrl,
    downloadPageUrl,
    downloadFileUrl,
    downloadAndroidZipUrl,
    downloadDesktopZipUrl,
    downloadServerDeployUrl,
    normalizedCustomOrigin,
    isPublicLive,
    hasCustomPublicUrl,
    isDevHost,
    sizes,
    copiedDownloadPage,
    canNativeShare,
    copyDownloadPageLink,
    shareDownloadPageLink,
  } = useShareInstallLink(customServerInput);

  const [installSuccess, setInstallSuccess] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(false);
  const isInAppBrowser = detectInAppBrowser();
  const isHostedOnAiStudio =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('ais-dev-') ||
      window.location.hostname.startsWith('ais-pre-'));

  const handlePrimaryInstall = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        setInstallSuccess(true);
      }
      return;
    }
    setShowManualGuide((v) => !v);
  };

  const handleGoToApp = () => {
    if (onOpenApp) {
      onOpenApp();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#050609] text-slate-100 relative overflow-x-hidden">
      {/* Subtle ambient glow matching KASH IA dark obsidian aesthetic */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(99,102,241,0.10),transparent_50%)]"
      />

      <header className="sticky top-0 z-30 kash-liquid-header pt-safe">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 min-h-[60px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
              alt="KASH IA"
              className="w-8 h-8 rounded-[10px] object-cover border border-white/15 shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white truncate">KASH IA App</p>
              <p className="text-[11px] text-slate-400 truncate">Central Oficial de Instalação</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoToApp}
            className="min-h-[38px] px-3.5 rounded-full bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span>Abrir na Web</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 pb-[calc(env(safe-area-inset-bottom)+32px)]">
        {/* Store Hero Card */}
        <section className="kash-glass-panel rounded-[28px] p-5 sm:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[24px] overflow-hidden border border-white/15 bg-[#0e111a] shadow-2xl shadow-blue-600/20 shrink-0">
              <img
                src="/pwa-512x512.png"
                alt="Ícone oficial KASH IA"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  KASH IA
                </h1>
                <span className="px-2.5 py-0.5 rounded-lg bg-blue-500/15 border border-blue-400/30 text-[11px] font-semibold text-blue-300">
                  v2.4.6 · Sync Automático (OTA)
                </span>
              </div>

              <p className="text-xs sm:text-sm text-slate-300">
                Por <strong className="text-white font-semibold">Melquis Souza</strong> (@melquiskk) · Inteligência Artificial &amp; Ferramentas
              </p>

              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-2xl">
                App oficial conectado diretamente à nuvem do KASH IA. Instala com o pacote completo da interface ({sizes.installedAppLabel}), login estabilizado e sincronização automática (OTA) para receber melhorias no site e no app nativo v2.4.6 sem precisar reinstalar.
              </p>
            </div>
          </div>

          {/* Store Specs Row */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4 py-3.5 border-y border-white/[0.08] text-center">
            <div className="space-y-0.5">
              <div className="flex items-center justify-center gap-1 text-xs sm:text-sm font-bold text-white">
                <Cloud className="w-3.5 h-3.5 text-blue-400" />
                <span>{sizes.installedAppLabel}</span>
              </div>
              <p className="text-[11px] text-slate-400">Tamanho real do app</p>
            </div>
            <div className="space-y-0.5 border-x border-white/[0.08]">
              <div className="flex items-center justify-center gap-1 text-xs sm:text-sm font-bold text-white">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Nuvem 24/7</span>
              </div>
              <p className="text-[11px] text-slate-400">Atualizações automáticas</p>
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center justify-center gap-1 text-xs sm:text-sm font-bold text-white">
                <Smartphone className="w-3.5 h-3.5 text-violet-400" />
                <span>Multiplataforma</span>
              </div>
              <p className="text-[11px] text-slate-400">Android · iOS · PC</p>
            </div>
          </div>

          {/* Primary Store Install CTA */}
          <div className="space-y-3">
            {isInstalled || installSuccess ? (
              <div className="rounded-2xl bg-emerald-500/12 border border-emerald-400/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Check className="w-5 h-5 text-emerald-300 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-white">
                      KASH IA instalado neste dispositivo
                    </p>
                    <p className="text-xs text-emerald-200/80">
                      Você já pode abrir o app direto da tela inicial em tela cheia.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleGoToApp}
                  className="min-h-[40px] px-4 rounded-xl bg-white text-[#06070a] text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer shrink-0"
                >
                  Abrir aplicativo
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3">
                {isInIframe ? (
                  <a
                    href={
                      typeof window !== 'undefined'
                        ? `${isPublicLive ? appUrl : window.location.origin}/baixar`
                        : '/baixar'
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[48px] px-5 rounded-2xl bg-white text-[#06070a] hover:bg-slate-200 text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-lg cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Abrir fora do editor para instalar</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handlePrimaryInstall()}
                    className="flex-1 min-h-[48px] px-5 rounded-2xl bg-white text-[#06070a] hover:bg-slate-200 text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-lg cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {isInstallable
                        ? 'Instalar App Agora (1 toque)'
                        : isIOS
                        ? 'Instalar no iPhone / iPad'
                        : 'Instalar como App no Dispositivo'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleGoToApp}
                  className="min-h-[48px] px-5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Globe className="w-4 h-4 text-blue-400" />
                  <span>Usar direto no navegador</span>
                </button>
              </div>
            )}

            {/* Guided Installation Instructions when browser doesn't fire automatic prompt */}
            {!isInstalled && !installSuccess && (!isInstallable || showManualGuide) && (
              <div className="rounded-2xl bg-[#090c14] border border-white/[0.1] p-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
                {isInAppBrowser ? (
                  <div className="flex items-start gap-2.5 text-blue-100">
                    <ExternalLink className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <span>
                      Você abriu este link dentro do navegador interno de outro aplicativo (WhatsApp, Instagram, etc.). Toque em <strong>⋮</strong> ou <strong>Compartilhar</strong> e escolha <strong>Abrir no Chrome</strong> ou <strong>Abrir no Safari</strong> para liberar a instalação direta.
                    </span>
                  </div>
                ) : isIOS ? (
                  <div className="space-y-2">
                    <p className="font-semibold text-white">Como instalar no iPhone ou iPad (Safari):</p>
                    <ol className="space-y-1.5 list-decimal list-inside text-slate-300">
                      <li>
                        Toque em <strong className="inline-flex items-center gap-1 text-white">Compartilhar <Share className="w-3 h-3 inline" /></strong> na barra do Safari.
                      </li>
                      <li>
                        Role e toque em <strong className="text-white">Adicionar à Tela de Início</strong> e confirme em <strong>Adicionar</strong>.
                      </li>
                    </ol>
                  </div>
                ) : isDevHost && !isPublicLive ? (
                  <div className="space-y-2">
                    <p className="text-amber-200 font-medium">
                      Você está acessando pelo link privado de edição (<code className="text-amber-100">ais-dev-</code>).
                    </p>
                    <p>
                      Para instalar como atalho agora no Android/PC, abra o menu <strong>⋮ → Adicionar à tela inicial</strong> (ou <strong>Instalar aplicativo</strong>). Para liberar a instalação automática de 1 toque para outras pessoas, publique em <strong>Share / Deploy</strong> no AI Studio.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="font-semibold text-white">Instalação rápida no Android, Windows ou Mac:</p>
                    <ol className="space-y-1.5 list-decimal list-inside text-slate-300">
                      <li>
                        No Chrome ou Edge, toque no menu <strong className="text-white">⋮</strong> (ou no ícone de instalar na barra de endereço).
                      </li>
                      <li>
                        Selecione <strong className="text-white">Instalar aplicativo</strong> (ou <strong className="text-white">Adicionar à tela inicial</strong>). O KASH IA aparecerá na sua lista de apps igual a um app baixado de loja.
                      </li>
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Independent Hosting & Zero-Google-Lock Explanation */}
        <section className="kash-glass-panel rounded-[26px] p-5 sm:p-6 space-y-4 border border-amber-400/20">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
              {isHostedOnAiStudio && !hasCustomPublicUrl ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <Server className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white">
                Abrir a qualquer hora sem a tela do Google carregando
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Aquela tela branca/preta com o ícone colorido e{' '}
                <em className="text-slate-200">"Please wait while your application starts..."</em> aparece porque os links{' '}
                <code className="text-amber-200">ais-dev-</code> / <code className="text-amber-200">ais-pre-</code> passam pelo servidor do Google AI Studio, que adormece ou pede verificação do Google após um tempo inativo.
              </p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Dentro do próprio app o login por <strong className="text-slate-200">E-mail e Senha</strong> já é 100% independente do Google. Para o <strong className="text-slate-200">link nunca mais travar na tela do Google</strong>, basta subir o servidor abaixo em uma hospedagem própria (Render, Railway, Fly.io ou VPS) e colar a sua URL aqui embaixo:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end pt-1">
            <div className="lg:col-span-7 space-y-1.5">
              <label
                htmlFor="custom-server-url"
                className="block text-[11px] font-medium text-slate-300"
              >
                URL do seu servidor próprio (opcional — ex.: https://kash-ia.onrender.com)
              </label>
              <div className="flex gap-2">
                <input
                  id="custom-server-url"
                  type="url"
                  value={customServerInput}
                  onChange={(e) => setCustomServerInput(e.target.value)}
                  placeholder="https://seu-kash-ia.onrender.com"
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-xl bg-[#07090e] border border-white/[0.12] focus:border-blue-400/60 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
                {customServerInput.trim() && (
                  <button
                    type="button"
                    onClick={() => setCustomServerInput('')}
                    className="min-h-[42px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-slate-300 cursor-pointer shrink-0"
                  >
                    Limpar
                  </button>
                )}
              </div>
              {normalizedCustomOrigin ? (
                <p className="text-[11px] text-emerald-300">
                  Pacotes abaixo configurados para abrir direto em: <code>{normalizedCustomOrigin}</code>
                </p>
              ) : customServerInput.trim() ? (
                <p className="text-[11px] text-amber-300">
                  Informe uma URL válida (ex.: https://kash-ia.onrender.com).
                </p>
              ) : null}
            </div>

            <div className="lg:col-span-5">
              <a
                href={downloadServerDeployUrl}
                download="KASH-IA-Servidor-Independente.zip"
                className="w-full min-h-[42px] px-4 rounded-xl bg-amber-400 text-[#06070a] hover:bg-amber-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Servidor Independente ({sizes.serverZipLabel})</span>
              </a>
            </div>
          </div>
        </section>

        {/* Downloadable Cloud-Connected Packages */}
        <section className="space-y-3">
          <div className="px-1">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">
              Arquivos e Pacotes para Baixar (Tamanho Real · Conectados na Nuvem)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Android Full Frontend + Cloud Capacitor Project */}
            <div className="kash-glass-panel rounded-[22px] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/12 border border-emerald-400/25 text-[11px] font-semibold text-emerald-300 tabular-nums">
                    {sizes.androidZipLabel}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">App Android Nativo v2.4.6 (Capacitor 9 + OTA)</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Versão mais recente (v2.4.6 · Capacitor 9 · SDK 37) com atualização automática OTA: futuras melhorias do site são baixadas direto no celular sem precisar gerar outro APK, mantendo abertura local em{' '}
                    <code className="text-slate-300">www/</code> e conexão com a nuvem em{' '}
                    <code className="text-slate-300 break-all">{appUrl}</code>.
                  </p>
                </div>
              </div>

              <a
                href={downloadAndroidZipUrl}
                download="KASH-IA-Android-Cloud.zip"
                className="w-full min-h-[42px] px-4 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Baixar Android v2.4.6 (.zip · {sizes.androidZipLabel})</span>
              </a>
            </div>

            {/* Desktop Thin-Client */}
            <div className="kash-glass-panel rounded-[22px] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center text-blue-300">
                    <Laptop className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-lg bg-blue-500/12 border border-blue-400/25 text-[11px] font-semibold text-blue-300 tabular-nums">
                    {sizes.desktopZipLabel}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Pacote Desktop (PC / Mac / Linux)</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Contém atalho nativo para Windows (<code className="text-slate-300">.url</code>), Linux (<code className="text-slate-300">.desktop</code>) e inicializador rápido conectado direto ao servidor em nuvem.
                  </p>
                </div>
              </div>

              <a
                href={downloadDesktopZipUrl}
                download="KASH-IA-Desktop-Cloud.zip"
                className="w-full min-h-[42px] px-4 rounded-xl bg-white/[0.09] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-blue-400" />
                <span>Baixar Desktop (.zip · {sizes.desktopZipLabel})</span>
              </a>
            </div>

            {/* Single-file Launcher */}
            <div className="kash-glass-panel rounded-[22px] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center text-violet-300">
                    <FileCode2 className="w-5 h-5" />
                  </div>
                  <span className="px-2.5 py-0.5 rounded-lg bg-violet-500/12 border border-violet-400/25 text-[11px] font-semibold text-violet-300 tabular-nums">
                    {sizes.launcherHtmlLabel}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Arquivo Único Portátil</h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Inicializador portátil (<code className="text-slate-300">Kash-IA.html</code>) de {sizes.launcherHtmlLabel} para mandar no WhatsApp ou guardar no celular/PC e abrir o KASH IA na nuvem.
                  </p>
                </div>
              </div>

              <a
                href={downloadFileUrl}
                download="Kash-IA.html"
                className="w-full min-h-[42px] px-4 rounded-xl bg-white/[0.09] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-violet-400" />
                <span>Baixar Kash-IA.html ({sizes.launcherHtmlLabel})</span>
              </a>
            </div>
          </div>
        </section>

        {/* Shareable Link Box */}
        <section className="kash-glass-panel rounded-[22px] p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-white">Link direto desta página de download</h2>
              <p className="text-xs text-slate-400">
                Compartilhe este link para qualquer pessoa baixar e instalar o KASH IA no celular ou PC.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-[#07090e] border border-white/[0.09] p-2.5">
            <code className="flex-1 min-w-0 text-xs text-slate-200 truncate select-all px-1">
              {downloadPageUrl}
            </code>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copyDownloadPageLink()}
                className="min-h-[36px] px-3.5 rounded-lg bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedDownloadPage ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar link</span>
                  </>
                )}
              </button>

              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void shareDownloadPageLink()}
                  className="min-h-[36px] px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Compartilhar</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
