import React, { useState } from 'react';
import { motion } from 'motion/react';
import { signInWithPopup, signInWithRedirect } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import {
  authPost,
  getApiOrigin,
  isInAppWebViewBrowser,
  isNativeMobileShell,
  setNativeApiOrigin,
} from '../lib/api.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { UserProfile } from '../types/kash.ts';
import {
  ArrowDown,
  ArrowRight,
  Brain,
  Eye,
  EyeOff,
  FolderCode,
  Globe,
  Loader2,
  Lock,
  Mail,
  Mic,
  Server,
  UserRound,
} from 'lucide-react';

interface AuthScreenProps {
  onCustomAuthSuccess: (token: string, user: UserProfile) => Promise<void>;
  initialError?: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onCustomAuthSuccess,
  initialError = null,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [imgError, setImgError] = useState(false);

  React.useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);

  const isNativeShell = isNativeMobileShell();
  const isInAppWebView = !isNativeShell && isInAppWebViewBrowser();
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverInput, setServerInput] = useState(() => getApiOrigin());
  const [serverSavedMsg, setServerSavedMsg] = useState<string | null>(null);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Preencha e-mail e senha para continuar.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      setError('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register'
          ? { email: trimmedEmail, password, displayName: displayName.trim() }
          : { email: trimmedEmail, password };

      const res = await authPost<{ token: string; user: UserProfile }>(endpoint, payload);
      await onCustomAuthSuccess(res.token, res.user);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível entrar. Verifique seus dados e tente novamente.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    if (isNativeShell) {
      setError(
        'O aplicativo nativo usa login independente por E-mail e senha para abrir a qualquer hora sem depender do Google.'
      );
      return;
    }
    setGoogleLoading(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const inIframe =
        typeof window !== 'undefined' &&
        (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();

      if (
        !inIframe &&
        !isInAppWebView &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch {
          setError('Pop-up bloqueado. Use E-mail e senha acima ou libere pop-ups no navegador.');
        }
      } else if (code === 'auth/popup-blocked') {
        setError(
          'O navegador bloqueou o pop-up do Google. Libere pop-ups, abra no Chrome/Safari ou entre com E-mail e senha acima.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Login cancelado. Tente novamente ou use E-mail e senha acima.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          'Domínio não autorizado para login Google. Use E-mail e senha acima para acessar normalmente.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError('Sem conexão ao autenticar com Google. Verifique sua internet e tente novamente.');
      } else {
        setError('Não foi possível autenticar com o Google agora. Use E-mail e senha acima.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const anyLoading = loading || googleLoading;

  return (
    <div className="min-h-screen w-full bg-[#06070a] text-slate-100 flex flex-col lg:flex-row pt-safe pb-safe">
      {/* Left visual showcase column on desktop / streamlined mobile hero */}
      <div className="relative lg:w-1/2 flex flex-col justify-between p-5 sm:p-10 lg:p-14 border-b lg:border-b-0 lg:border-r border-white/[0.08] overflow-hidden bg-[#0a0c12]">
        {!imgError && (
          <img
            src="/src/assets/images/kash_surface_backdrop_1795304699276.webp"
            alt="Superfície arquitetônica Kash IA"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none select-none"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#06070a] via-[#06070a]/65 to-transparent pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
              alt="Emblema Kash IA"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-white/10"
            />
            <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Kash IA
            </span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="#kash-auth-card"
              className="lg:hidden min-h-[38px] px-3.5 rounded-full kash-glass-control text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>Entrar</span>
              <ArrowDown className="w-3.5 h-3.5 text-blue-300" />
            </a>
            <PWAInstallButton compactLabel="Instalar App" />
          </div>
        </div>

        <div className="relative z-10 my-5 sm:my-7 lg:my-0 max-w-xl">
          <p className="text-xs font-medium text-blue-300/90 tracking-wide mb-2.5">
            App Web & Celular · Voz Neural · KASH Studio
          </p>
          <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.12] text-balance">
            Inteligência artificial multimodal com memória contínua e ação real.
          </h1>
          <p className="mt-3 sm:mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-lg">
            Instale no celular para abrir em tela cheia com atalhos e compartilhamento direto, ou use no navegador com velocidade de desktop.
          </p>

          <div className="mt-6 sm:mt-8 hidden sm:grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-300">
            <div className="flex items-start gap-3">
              <Brain className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-white">Memória persistente</p>
                <p className="text-xs text-slate-400 mt-0.5">Lembra suas preferências e contexto entre sessões.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Globe className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-white">Pesquisa em tempo real</p>
                <p className="text-xs text-slate-400 mt-0.5">Respostas fundamentadas com referências da web.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Mic className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-white">Conversação por voz</p>
                <p className="text-xs text-slate-400 mt-0.5">Reconhecimento de fala e síntese neural em português.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <FolderCode className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-white">Studio e projetos</p>
                <p className="text-xs text-slate-400 mt-0.5">Crie sites, apps, PDFs, planilhas e exporte em ZIP.</p>
              </div>
            </div>
          </div>

          <div className="mt-5 sm:mt-6 max-w-xs space-y-2.5">
            <PWAInstallButton
              variant="hero"
              compactLabel="Instalar Kash IA no celular"
            />
            <a
              href="/baixar"
              className="w-full min-h-[40px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors"
            >
              <span>Abrir página de download e pacotes (.zip)</span>
            </a>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-500 hidden lg:flex items-center justify-between gap-4 leading-relaxed">
          <div>
            <span className="text-slate-300 font-medium">Melquis Souza</span>
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            <span>IG: @melquiskk</span>
          </div>
          <span className="text-slate-400">Multiplataforma · Android · iOS · Web</span>
        </div>
      </div>

      {/* Right login column */}
      <div
        id="kash-auth-card"
        className="flex-1 flex items-center justify-center p-4 sm:p-10 lg:p-16 bg-[#050609]"
      >
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md kash-glass-panel rounded-[28px] p-5 sm:p-8"
        >
          <div className="flex items-center gap-3.5 mb-5">
            <div className="w-11 h-11 rounded-[14px] overflow-hidden border border-white/15 bg-[#151822] shrink-0 shadow-lg">
              <img
                src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                alt="Kash IA"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-semibold text-white">
                {mode === 'login' ? 'Acesse sua conta' : 'Criar nova conta'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Histórico, memórias e arquivos sincronizados
              </p>
            </div>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-[#090b10] border border-white/[0.08] mb-4">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#06070a]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-[#06070a]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Criar conta
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs sm:text-sm text-red-200"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleEmailAuth} className="space-y-3">
            {mode === 'register' && (
              <div className="relative">
                <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Seu nome"
                  autoComplete="name"
                  maxLength={80}
                  className="w-full min-h-[46px] pl-10 pr-4 rounded-2xl bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
                />
              </div>
            )}

            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="email"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Seu e-mail"
                autoComplete="email"
                required
                maxLength={160}
                className="w-full min-h-[46px] pl-10 pr-4 rounded-2xl bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
              />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Crie uma senha (mín. 6 dígitos)' : 'Sua senha'}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                maxLength={128}
                className="w-full min-h-[46px] pl-10 pr-11 rounded-2xl bg-[#090b10] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              disabled={anyLoading}
              className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-950/40 transition-all disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{mode === 'register' ? 'Criando conta...' : 'Entrando...'}</span>
                </>
              ) : (
                <>
                  <span>{mode === 'register' ? 'Criar conta e entrar' : 'Entrar'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </motion.button>
          </form>

          {!isNativeShell && (
            <>
              <div className="my-4 flex items-center gap-3 text-[11px] text-slate-500">
                <div className="h-px flex-1 bg-white/[0.08]" />
                <span>ou</span>
                <div className="h-px flex-1 bg-white/[0.08]" />
              </div>

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={handleGoogleLogin}
                disabled={anyLoading}
                className="w-full min-h-[46px] px-5 py-2.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-slate-100 font-medium text-sm flex items-center justify-center gap-2.5 transition-all disabled:opacity-60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                {googleLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Conectando ao Google...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    <span>Continuar com Google</span>
                  </>
                )}
              </motion.button>

              {isInAppWebView && (
                <p className="mt-2.5 text-[11px] text-amber-200/90 leading-relaxed text-center">
                  Navegador interno detectado. Se o Google bloquear o pop-up aqui, entre com E-mail e senha acima ou abra no Chrome/Safari.
                </p>
              )}
            </>
          )}

          {isNativeShell && (
            <div className="mt-4 rounded-2xl bg-[#090b10] border border-white/[0.08] p-3 text-xs space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowServerConfig((v) => !v);
                  setServerSavedMsg(null);
                }}
                className="w-full flex items-center justify-between gap-2 text-slate-300 hover:text-white cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Server className="w-3.5 h-3.5 text-blue-400" />
                  <span>Servidor conectado na nuvem</span>
                </span>
                <span className="text-[11px] text-blue-300">
                  {showServerConfig ? 'Fechar' : 'Alterar'}
                </span>
              </button>

              {showServerConfig && (
                <div className="space-y-2 pt-1">
                  <input
                    type="url"
                    value={serverInput}
                    onChange={(e) => {
                      setServerInput(e.target.value);
                      setServerSavedMsg(null);
                    }}
                    placeholder="https://seu-kash-ia.onrender.com"
                    className="w-full min-h-[38px] px-3 rounded-xl bg-[#050609] border border-white/[0.12] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500/60"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const saved = setNativeApiOrigin(serverInput);
                        setServerInput(saved);
                        setServerSavedMsg(
                          saved
                            ? `Servidor atualizado para ${saved}`
                            : 'Usando servidor padrão integrado do app.'
                        );
                      }}
                      className="flex-1 min-h-[34px] rounded-xl bg-white text-[#06070a] text-xs font-semibold hover:bg-slate-200 cursor-pointer"
                    >
                      Salvar servidor
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNativeApiOrigin(null);
                        setServerInput(getApiOrigin());
                        setServerSavedMsg('Restaurado para o servidor padrão.');
                      }}
                      className="min-h-[34px] px-3 rounded-xl bg-white/[0.06] text-slate-300 text-xs hover:text-white cursor-pointer"
                    >
                      Padrão
                    </button>
                  </div>
                  {serverSavedMsg && (
                    <p className="text-[11px] text-emerald-300">{serverSavedMsg}</p>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="mt-4 text-xs text-slate-400 leading-relaxed">
            Suas conversas, arquivos da área de trabalho e memórias autorizadas ficam salvos na sua conta com isolamento total.
          </p>

          <div className="mt-4 pt-3.5 border-t border-white/[0.06] text-center text-[11px] leading-relaxed">
            <p className="text-slate-300 font-medium">Melquis Souza</p>
            <p className="text-slate-500">IG: @melquiskk</p>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
