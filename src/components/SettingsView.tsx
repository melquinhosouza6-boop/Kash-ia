import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  AudioLines,
  BookOpen,
  Brain,
  Check,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Database,
  Download,
  FileText,
  Film,
  Gauge,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MessageSquareText,
  Palette,
  RefreshCw,
  Scale,
  Share2,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserRound,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  KashAccentColor,
  KashChatWallpaper,
  KashSurfaceTheme,
  ModelDefinition,
  StorageSummary,
  SystemCapabilitiesStatus,
  UserPreferences,
  UserProfile,
} from '../types/kash.ts';
import {
  apiFetch,
  compactUserStorage,
  deleteStoredMediaAsset,
  fetchStorageSummary,
  fetchSystemCapabilities,
  resolveApiUrl,
} from '../lib/api.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useShareInstallLink } from '../hooks/useShareInstallLink.ts';
import { useNativeOTA } from '../hooks/useNativeOTA.ts';
import { GlassSelect, type GlassSelectOption } from './GlassSelect.tsx';

interface SettingsViewProps {
  profile: UserProfile;
  models: ModelDefinition[];
  onSaveProfile: (patch: {
    displayName?: string;
    avatarUrl?: string;
    preferences?: Partial<UserPreferences>;
  }) => Promise<void>;
  onPasswordUpdated?: (token: string, user: UserProfile) => void;
  onOpenMemories: () => void;
  onClearAllConversations: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onFilesChanged?: () => Promise<void> | void;
}

const VOICE_OPTIONS: Array<GlassSelectOption<UserPreferences['voiceName']>> = [
  { value: 'Kore', label: 'Kore · Clara', description: 'Tom limpo e articulado', icon: AudioLines },
  { value: 'Puck', label: 'Puck · Dinâmica', description: 'Ritmo expressivo e ágil', icon: AudioLines },
  { value: 'Charon', label: 'Charon · Grave', description: 'Voz profunda e serena', icon: AudioLines },
  { value: 'Fenrir', label: 'Fenrir · Firme', description: 'Presença forte e objetiva', icon: AudioLines },
  { value: 'Zephyr', label: 'Zephyr · Suave', description: 'Leve e acolhedora', icon: AudioLines },
];

const RESPONSE_TONE_OPTIONS: Array<GlassSelectOption<UserPreferences['responseTone']>> = [
  {
    value: 'equilibrado',
    label: 'Equilibrado',
    description: 'Natural, claro e versátil no dia a dia',
    icon: Scale,
  },
  {
    value: 'conciso',
    label: 'Conciso e direto',
    description: 'Respostas curtas e objetivas, sem rodeios',
    icon: Zap,
  },
  {
    value: 'detalhado',
    label: 'Detalhado com exemplos',
    description: 'Explicações completas passo a passo',
    icon: BookOpen,
  },
  {
    value: 'tecnico',
    label: 'Técnico e aprofundado',
    description: 'Precisão e rigor para especialistas',
    icon: Code2,
  },
];

const LANGUAGE_OPTIONS: Array<GlassSelectOption<string>> = [
  {
    value: 'pt-BR',
    label: 'Português (Brasil)',
    description: 'Padrão brasileiro natural',
    icon: Globe,
  },
  {
    value: 'en-US',
    label: 'English',
    description: 'Respostas padrão em inglês',
    icon: Globe,
  },
  {
    value: 'es-ES',
    label: 'Español',
    description: 'Respostas padrão em espanhol',
    icon: Globe,
  },
  {
    value: 'fr-FR',
    label: 'Français',
    description: 'Respostas padrão em francês',
    icon: Globe,
  },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer ${
      checked
        ? 'bg-white border-white'
        : 'bg-white/[0.08] border-white/[0.12] hover:bg-white/[0.12]'
    }`}
  >
    <motion.span
      initial={false}
      animate={{ x: checked ? 24 : 4 }}
      transition={{ type: 'spring', stiffness: 520, damping: 34 }}
      className={`inline-block h-5 w-5 rounded-full shadow-sm transition-colors ${
        checked ? 'bg-[#06070a]' : 'bg-slate-300'
      }`}
    />
  </button>
);

const SURFACE_THEME_OPTIONS: Array<{
  value: KashSurfaceTheme;
  label: string;
  description: string;
  previewBg: string;
  previewCard: string;
}> = [
  {
    value: 'carbon-black',
    label: 'Preto Carbono',
    description: 'Fundo ultra escuro e contraste máximo',
    previewBg: '#08090a',
    previewCard: '#121416',
  },
  {
    value: 'carbon-gray',
    label: 'Cinza Carbono',
    description: 'Grafite fosco suave estilo estúdio',
    previewBg: '#14161b',
    previewCard: '#20242b',
  },
];

const ACCENT_COLOR_OPTIONS: Array<{
  value: KashAccentColor;
  label: string;
  dotClass: string;
  sendPreviewClass: string;
  bubblePreviewClass: string;
}> = [
  {
    value: 'emerald',
    label: 'Esmeralda',
    dotClass: 'bg-emerald-500',
    sendPreviewClass: 'bg-emerald-500 text-[#04130d]',
    bubblePreviewClass: 'bg-[#102e26] border-emerald-400/25',
  },
  {
    value: 'electric',
    label: 'Azul',
    dotClass: 'bg-blue-500',
    sendPreviewClass: 'bg-blue-500 text-white',
    bubblePreviewClass: 'bg-[#1e386c] border-blue-400/25',
  },
  {
    value: 'violet',
    label: 'Roxo',
    dotClass: 'bg-violet-500',
    sendPreviewClass: 'bg-violet-500 text-white',
    bubblePreviewClass: 'bg-[#3c2169] border-violet-400/25',
  },
  {
    value: 'white',
    label: 'Branco',
    dotClass: 'bg-white',
    sendPreviewClass: 'bg-white text-[#08090a]',
    bubblePreviewClass: 'bg-[#2a2d35] border-white/20',
  },
  {
    value: 'carbon',
    label: 'Preto Carbono',
    dotClass: 'bg-[#121417] ring-1 ring-white/35',
    sendPreviewClass: 'bg-[#121417] text-white border border-white/25',
    bubblePreviewClass: 'bg-[#1b1d22] border-white/15',
  },
];

const CHAT_WALLPAPER_OPTIONS: Array<{
  value: KashChatWallpaper;
  label: string;
  previewClass: string;
}> = [
  {
    value: 'none',
    label: 'Padrão sólido',
    previewClass: 'bg-[#090b0d]',
  },
  {
    value: 'aurora',
    label: 'Aurora',
    previewClass:
      'bg-[radial-gradient(circle_at_25%_25%,rgba(16,185,129,0.55),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(59,130,246,0.55),#090b0f_75%)]',
  },
  {
    value: 'midnight',
    label: 'Noite Azul',
    previewClass:
      'bg-[radial-gradient(circle_at_25%_25%,rgba(37,99,235,0.6),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(14,165,233,0.45),#080b14_78%)]',
  },
  {
    value: 'violet-mist',
    label: 'Névoa Violeta',
    previewClass:
      'bg-[radial-gradient(circle_at_25%_25%,rgba(139,92,246,0.6),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(236,72,153,0.4),#0a0912_78%)]',
  },
  {
    value: 'emerald-mist',
    label: 'Brisa Esmeralda',
    previewClass:
      'bg-[radial-gradient(circle_at_25%_25%,rgba(16,185,129,0.58),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(20,184,166,0.45),#080f0d_78%)]',
  },
  {
    value: 'ocean',
    label: 'Oceano',
    previewClass:
      'bg-[radial-gradient(circle_at_25%_25%,rgba(14,165,233,0.58),transparent_60%),radial-gradient(circle_at_80%_75%,rgba(99,102,241,0.48),#070b14_78%)]',
  },
];

const RowIcon: React.FC<{
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'neutral' | 'blue' | 'violet' | 'emerald' | 'danger';
}> = ({ icon: Icon, tone = 'neutral' }) => {
  const toneClass =
    tone === 'blue'
      ? 'bg-blue-500/18 text-blue-300'
      : tone === 'violet'
      ? 'bg-violet-500/18 text-violet-300'
      : tone === 'emerald'
      ? 'bg-emerald-500/18 text-emerald-300'
      : tone === 'danger'
      ? 'bg-red-500/18 text-red-300'
      : 'bg-white/[0.08] text-slate-200';

  return (
    <div
      className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${toneClass}`}
    >
      <Icon className="w-4 h-4" />
    </div>
  );
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  models,
  onSaveProfile,
  onPasswordUpdated,
  onOpenMemories,
  onClearAllConversations,
  onSignOut,
  onFilesChanged,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [prefs, setPrefs] = useState<UserPreferences>(profile.preferences);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [storageSummary, setStorageSummary] = useState<StorageSummary | null>(null);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [compactingStorage, setCompactingStorage] = useState(false);
  const [capabilities, setCapabilities] = useState<SystemCapabilitiesStatus | null>(null);

  const refreshStorage = useCallback(async () => {
    try {
      const summary = await fetchStorageSummary();
      if (summary && typeof summary.totalBytes === 'number' && summary.breakdown) {
        setStorageSummary(summary);
      }
    } catch {
      // non-critical
    }
  }, []);

  useEffect(() => {
    void refreshStorage();
    fetchSystemCapabilities()
      .then((res) => setCapabilities(res))
      .catch(() => undefined);
  }, [refreshStorage]);

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [confirmClearConvs, setConfirmClearConvs] = useState(false);
  const [clearingConvs, setClearingConvs] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const {
    installUrl,
    downloadPageUrl,
    downloadFileUrl,
    downloadAndroidZipUrl,
    downloadDesktopZipUrl,
    downloadServerDeployUrl,
    isPublicLive,
    isDevHost,
    sizes,
    copied,
    copiedDownloadPage,
    canNativeShare,
    copyLink,
    copyDownloadPageLink,
    shareLink,
    shareDownloadPageLink,
  } = useShareInstallLink();
  const ota = useNativeOTA(false);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (savedTimerRef.current) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const persistPatch = async (patch: {
    displayName?: string;
    avatarUrl?: string;
    preferences?: Partial<UserPreferences>;
  }) => {
    setSaveState('saving');
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    try {
      await onSaveProfile(patch);
      setSaveState('saved');
      savedTimerRef.current = window.setTimeout(() => setSaveState('idle'), 1800);
    } catch {
      setSaveState('idle');
    }
  };

  const updatePref = <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    const nextPrefs = { ...prefs, [key]: value };
    setPrefs(nextPrefs);
    void persistPatch({ preferences: { [key]: value } });
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 256;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          const nextAvatar = canvas.toDataURL('image/jpeg', 0.85);
          setAvatarUrl(nextAvatar);
          void persistPatch({ avatarUrl: nextAvatar });
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          setPrefs((prev) => ({
            ...prev,
            chatWallpaper: 'custom',
            chatWallpaperImage: dataUrl,
          }));
          void persistPatch({
            preferences: {
              chatWallpaper: 'custom',
              chatWallpaperImage: dataUrl,
            },
          });
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const stopVoicePreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPreviewPlaying(false);
  };

  const handlePreviewVoice = async () => {
    if (previewPlaying) {
      stopVoicePreview();
      return;
    }
    setPreviewLoading(true);
    const activeLang = (prefs.responseLanguage || 'pt-BR').trim();
    const langLower = activeLang.toLowerCase();
    const sampleText = langLower.startsWith('fr')
      ? 'Bonjour, je suis KASH IA. Comment puis-je vous aider aujourd’hui ?'
      : langLower.startsWith('en')
      ? 'Hello, I am KASH IA. How can I help you today?'
      : langLower.startsWith('es')
      ? 'Hola, soy KASH IA. ¿Cómo puedo ayudarte hoy?'
      : 'Olá, eu sou o KASH IA. Como posso ajudar hoje?';
    try {
      const res = await apiFetch<{ audioDataUrl: string }>('/api/audio/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: sampleText,
          voiceName: prefs.voiceName,
          language: activeLang,
        }),
      });
      const audio = new Audio(res.audioDataUrl);
      audio.playbackRate = prefs.speechRate;
      previewAudioRef.current = audio;
      setPreviewPlaying(true);
      audio.onended = () => {
        previewAudioRef.current = null;
        setPreviewPlaying(false);
      };
      audio.onerror = () => {
        previewAudioRef.current = null;
        setPreviewPlaying(false);
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(sampleText);
        utter.lang = activeLang || 'pt-BR';
        utter.rate = prefs.speechRate;
        setPreviewPlaying(true);
        utter.onend = () => setPreviewPlaying(false);
        utter.onerror = () => setPreviewPlaying(false);
        window.speechSynthesis.speak(utter);
      }
    } finally {
      setPreviewLoading(false);
    }
  };


  const hasNameChanged = displayName.trim() !== '' && displayName.trim() !== profile.displayName;
  const hasInstructionsChanged =
    prefs.customInstructions !== profile.preferences.customInstructions;

  const categoryLabels: Record<string, string> = {
    geral: 'Inteligência geral',
    raciocinio: 'Raciocínio',
    programacao: 'Programação',
    multimodal: 'Modelos multimodais',
  };

  const modelCategoryTabs = [
    { key: 'geral', label: 'Inteligência geral' },
    { key: 'raciocinio', label: 'Raciocínio' },
    { key: 'programacao', label: 'Programação' },
    { key: 'multimodal', label: 'Modelos multimodais' },
  ];

  const modelOptions: Array<GlassSelectOption<string>> = models.map((m) => {
    const planTag =
      m.requiredPlan === 'ultra'
        ? ' · ULTRA'
        : m.requiredPlan === 'pro'
        ? ' · PRO'
        : '';
    const catKey =
      m.category ||
      (m.tier === 'raciocinio' ? 'raciocinio' : m.supportsMultimodal ? 'geral' : 'geral');
    return {
      value: m.id,
      label: `${m.label}${planTag}`,
      description: m.description,
      icon: m.tier === 'raciocinio' ? Brain : m.tier === 'rapido' ? Zap : Cpu,
      categoryKey: catKey,
      categoryLabel: categoryLabels[catKey] || 'Inteligência geral',
      version: m.version || m.id,
      providerLabel: m.providerLabel || 'Google Gemini',
      availabilityStatus:
        m.availabilityStatus ?? (m.available === false ? 'indisponivel' : 'disponivel'),
    };
  });

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-6 py-5 sm:py-8">
      <div className="max-w-2xl mx-auto pb-14 space-y-6">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-4 px-1">
          <div>
            <h1 className="font-display text-2xl font-bold text-white tracking-tight">
              Ajustes
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Todas as opções organizadas em uma lista contínua e rápida de configurar.
            </p>
          </div>

          <AnimatePresence mode="wait">
            {saveState === 'saving' && (
              <motion.span
                key="saving"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-xs text-slate-400 flex items-center gap-1.5 shrink-0"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Salvando</span>
              </motion.span>
            )}
            {saveState === 'saved' && (
              <motion.span
                key="saved"
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="text-xs text-slate-200 flex items-center gap-1.5 shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Salvo</span>
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* Section 1: Conta (iPhone Settings Hero Profile Card + Name) */}
        <section aria-label="Conta" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Conta
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Profile Hero Row */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-13 h-13 rounded-full overflow-hidden bg-white/[0.06] border border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] shrink-0 flex items-center justify-center">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-lg font-bold text-slate-200">
                      {displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-white truncate">
                    {displayName || profile.displayName}
                  </p>
                  <p className="text-xs text-slate-400 truncate mt-0.5">{profile.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="kash-glass-control min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Foto</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setAvatarUrl('');
                      void persistPatch({ avatarUrl: '' });
                    }}
                    className="min-h-[36px] px-2.5 rounded-xl text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            {/* Nome de exibição */}
            <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={UserRound} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Nome de exibição</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Como o Kash IA se dirige a você
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto pl-11 sm:pl-0">
                <input
                  type="text"
                  aria-label="Nome de exibição"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && hasNameChanged) {
                      e.preventDefault();
                      void persistPatch({ displayName: displayName.trim() });
                    }
                  }}
                  className="flex-1 sm:w-48 min-h-[38px] px-3 rounded-xl bg-white/[0.045] border border-white/[0.11] focus:border-blue-400/45 text-xs font-medium text-white focus:outline-none transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                />
                {hasNameChanged && (
                  <button
                    type="button"
                    onClick={() =>
                      void persistPatch({ displayName: displayName.trim() })
                    }
                    className="min-h-[38px] px-3.5 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Salvar
                  </button>
                )}
              </div>
            </div>

            {/* Senha de acesso (para login por E-mail e App Android Nativo) */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={Lock} tone="blue" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">
                      {profile.hasPassword ? 'Senha de acesso' : 'Definir senha de acesso'}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {profile.hasPassword
                        ? 'Permite entrar com e-mail e senha na Web e no app Android nativo'
                        : 'Crie uma senha para também entrar no app Android sem depender do Google'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPasswordForm((v) => !v);
                    setPasswordStatus(null);
                  }}
                  className="kash-glass-control min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-100 cursor-pointer shrink-0"
                >
                  {showPasswordForm ? 'Fechar' : profile.hasPassword ? 'Alterar' : 'Criar senha'}
                </button>
              </div>

              {showPasswordForm && (
                <div className="pl-11 space-y-2.5">
                  {profile.hasPassword && (
                    <input
                      type="password"
                      value={currentPasswordInput}
                      onChange={(e) => setCurrentPasswordInput(e.target.value)}
                      placeholder="Senha atual"
                      autoComplete="current-password"
                      className="w-full min-h-[38px] px-3 rounded-xl bg-white/[0.045] border border-white/[0.11] focus:border-blue-400/45 text-xs text-white focus:outline-none"
                    />
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="Nova senha (mínimo 6 caracteres)"
                      autoComplete="new-password"
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-white/[0.045] border border-white/[0.11] focus:border-blue-400/45 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={passwordSaving}
                      onClick={async () => {
                        setPasswordStatus(null);
                        if (newPasswordInput.length < 6) {
                          setPasswordStatus({
                            type: 'err',
                            text: 'A senha precisa ter pelo menos 6 caracteres.',
                          });
                          return;
                        }
                        setPasswordSaving(true);
                        try {
                          const res = await apiFetch<{
                            ok: boolean;
                            token: string;
                            user: UserProfile;
                          }>('/api/auth/password', {
                            method: 'POST',
                            body: JSON.stringify({
                              currentPassword: currentPasswordInput,
                              newPassword: newPasswordInput,
                            }),
                          });
                          setCurrentPasswordInput('');
                          setNewPasswordInput('');
                          setShowPasswordForm(false);
                          setPasswordStatus({
                            type: 'ok',
                            text: 'Senha salva! Agora você pode entrar com E-mail e senha na Web e no APK.',
                          });
                          onPasswordUpdated?.(res.token, res.user);
                        } catch (err) {
                          setPasswordStatus({
                            type: 'err',
                            text:
                              err instanceof Error
                                ? err.message
                                : 'Não foi possível salvar a senha.',
                          });
                        } finally {
                          setPasswordSaving(false);
                        }
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {passwordSaving ? 'Salvando...' : 'Salvar senha'}
                    </button>
                  </div>
                </div>
              )}

              {passwordStatus && (
                <p
                  className={`pl-11 text-xs ${
                    passwordStatus.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {passwordStatus.text}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Geral */}
        <section aria-label="Geral" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Geral
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Modelo principal */}
            <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Cpu} tone="blue" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Modelo principal</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Modelo padrão usado ao iniciar novas conversas
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-auto pl-11 sm:pl-0 shrink-0">
                <GlassSelect
                  ariaLabel="Modelo principal"
                  value={
                    models.some((m) => m.id === prefs.defaultModel)
                      ? prefs.defaultModel
                      : (models[0]?.id || 'gemini-4-hydrogen')
                  }
                  options={modelOptions}
                  categoryTabs={modelCategoryTabs}
                  onChange={(val) => updatePref('defaultModel', val)}
                  menuWidthClass="w-[356px]"
                  triggerClassName="w-full sm:w-auto"
                  align="center"
                />
              </div>
            </div>

            {/* Aparência & Personalização de Cores */}
            <div className="p-4 sm:p-5 space-y-5">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Palette} tone="emerald" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Aparência e cores do app</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Personalize o fundo, o botão de envio e os detalhes do chat
                  </p>
                </div>
              </div>

              <div className="pl-0 sm:pl-11 space-y-4">
                {/* Superfície de fundo */}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                    Fundo do app
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SURFACE_THEME_OPTIONS.map((surf) => {
                      const activeSurface = (prefs.surfaceTheme || 'carbon-black') === surf.value;
                      return (
                        <button
                          key={surf.value}
                          type="button"
                          onClick={() => updatePref('surfaceTheme', surf.value)}
                          aria-pressed={activeSurface}
                          data-active={activeSurface ? 'true' : undefined}
                          className={`kash-ios-glass-item min-h-[54px] px-3.5 py-2.5 rounded-2xl text-left cursor-pointer flex items-center justify-between gap-3 ${
                            activeSurface ? 'text-white' : 'text-slate-200 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-7 h-7 rounded-xl shrink-0 flex items-end justify-end p-1 shadow-inner"
                              style={{ backgroundColor: surf.previewBg }}
                            >
                              <span
                                className="w-3 h-3 rounded-md"
                                style={{ backgroundColor: surf.previewCard }}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold leading-tight">
                                {surf.label}
                              </p>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {surf.description}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              activeSurface
                                ? 'bg-white text-[#08090a]'
                                : 'bg-white/[0.08] text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Cor do botão de envio e detalhes */}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                    Cor do botão de envio e detalhes
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {ACCENT_COLOR_OPTIONS.map((opt) => {
                      const activeAccent = (prefs.accentColor || 'emerald') === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updatePref('accentColor', opt.value)}
                          aria-pressed={activeAccent}
                          data-active={activeAccent ? 'true' : undefined}
                          className={`kash-ios-glass-item min-h-[44px] px-3 py-2 rounded-xl text-left cursor-pointer flex items-center gap-2 ${
                            activeAccent ? 'text-white' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-full shrink-0 ${opt.dotClass}`}
                          />
                          <span className="text-xs font-medium truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fundo opcional do Chat (efeito vidro fosco) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                      Fundo do chat (opcional)
                    </p>
                    <div className="flex items-center gap-1.5">
                      <label className="kash-ios-glass-pill-subtle min-h-[30px] px-3 rounded-full text-[11px] font-medium text-slate-100 hover:text-white flex items-center gap-1.5 cursor-pointer">
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Escolher foto</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleWallpaperUpload}
                          className="hidden"
                        />
                      </label>
                      {prefs.chatWallpaper === 'custom' && prefs.chatWallpaperImage && (
                        <button
                          type="button"
                          onClick={() => {
                            setPrefs((prev) => ({
                              ...prev,
                              chatWallpaper: 'none',
                              chatWallpaperImage: '',
                            }));
                            void persistPatch({
                              preferences: {
                                chatWallpaper: 'none',
                                chatWallpaperImage: '',
                              },
                            });
                          }}
                          className="min-h-[30px] px-2.5 rounded-full text-[11px] text-slate-400 hover:text-white cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {CHAT_WALLPAPER_OPTIONS.map((wp) => {
                      const activeWp = (prefs.chatWallpaper || 'none') === wp.value;
                      return (
                        <button
                          key={wp.value}
                          type="button"
                          onClick={() => updatePref('chatWallpaper', wp.value)}
                          aria-pressed={activeWp}
                          data-active={activeWp ? 'true' : undefined}
                          className={`kash-ios-glass-item min-h-[44px] px-3 py-2 rounded-xl text-left cursor-pointer flex items-center justify-between gap-2 ${
                            activeWp ? 'text-white' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              aria-hidden="true"
                              className={`w-6 h-6 rounded-lg shrink-0 ${wp.previewClass}`}
                            />
                            <span className="text-xs font-medium truncate">{wp.label}</span>
                          </div>
                          {activeWp && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Mini prévia ao vivo */}
                {(() => {
                  const currentSurface =
                    SURFACE_THEME_OPTIONS.find(
                      (s) => s.value === (prefs.surfaceTheme || 'carbon-black')
                    ) || SURFACE_THEME_OPTIONS[0];
                  const currentAccent =
                    ACCENT_COLOR_OPTIONS.find(
                      (a) => a.value === (prefs.accentColor || 'emerald')
                    ) || ACCENT_COLOR_OPTIONS[0];
                  const currentWp = CHAT_WALLPAPER_OPTIONS.find(
                    (w) => w.value === (prefs.chatWallpaper || 'none')
                  );

                  return (
                    <div
                      aria-label="Prévia do tema"
                      className="relative overflow-hidden rounded-2xl p-3.5 space-y-2.5 transition-colors"
                      style={{ backgroundColor: currentSurface.previewBg }}
                    >
                      {prefs.chatWallpaper === 'custom' && prefs.chatWallpaperImage ? (
                        <img
                          src={prefs.chatWallpaperImage}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-md scale-110 opacity-50"
                        />
                      ) : currentWp && currentWp.value !== 'none' ? (
                        <div
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-0 opacity-75 ${currentWp.previewClass}`}
                        />
                      ) : null}

                      <div className="relative z-10 flex justify-between items-center pb-1">
                        <span className="px-2.5 py-1 rounded-full bg-white/[0.12] text-[10px] font-semibold text-white">
                          Kash 4 · Vidro Fosco
                        </span>
                        <span
                          className={`px-3 py-1.5 rounded-2xl rounded-br-sm border text-[11px] text-slate-100 ${currentAccent.bubblePreviewClass}`}
                        >
                          Olá, KASH IA!
                        </span>
                      </div>
                      <div
                        className="relative z-10 rounded-2xl px-3 py-2 flex items-center justify-between gap-2 bg-white/[0.09]"
                      >
                        <span className="text-[11px] text-slate-300 truncate">
                          Mensagem para o Kash IA...
                        </span>
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${currentAccent.sendPreviewClass}`}
                        >
                          <ArrowUp className="w-3.5 h-3.5 stroke-[2.4]" />
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Idioma das respostas */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Globe} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Idioma das respostas</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Idioma padrão utilizado pelo assistente
                  </p>
                </div>
              </div>

              <div className="pl-0 sm:pl-11 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {LANGUAGE_OPTIONS.map((lang) => {
                  const isActive = (prefs.responseLanguage || 'pt-BR') === lang.value;
                  return (
                    <button
                      key={lang.value}
                      type="button"
                      onClick={() => updatePref('responseLanguage', lang.value)}
                      aria-pressed={isActive}
                      data-active={isActive ? 'true' : undefined}
                      className={`kash-ios-glass-item h-full min-h-[64px] px-3.5 py-3 rounded-2xl text-left cursor-pointer flex items-center justify-between gap-2.5 ${
                        isActive ? 'text-white' : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold leading-snug">{lang.label}</p>
                        {lang.description && (
                          <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                            {lang.description}
                          </p>
                        )}
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          isActive
                            ? 'bg-white text-[#08090a]'
                            : 'bg-white/[0.08] text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instalar aplicativo */}
            <div className="p-4 sm:px-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={Smartphone} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">
                      Aplicativo no dispositivo
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isInstalled
                        ? 'Kash IA está instalado neste dispositivo'
                        : isInIframe
                        ? 'Abra fora do editor para instalar em 1 toque'
                        : 'Instale direto na tela inicial como app normal'}
                    </p>
                  </div>
                </div>

                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    className="min-h-[36px] px-3.5 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Instalar</span>
                  </button>
                )}

                {!isInstalled && !isInstallable && isInIframe && (
                  <a
                    href={typeof window !== 'undefined' ? `${window.location.origin}/?install=1` : '/?install=1'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3.5 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Abrir p/ instalar</span>
                  </a>
                )}

                {!isInstalled && !isInstallable && !isInIframe && (
                  <button
                    type="button"
                    onClick={() => setShowInstallGuide((v) => !v)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Como instalar</span>
                  </button>
                )}

                {isInstalled && (
                  <span className="text-xs font-semibold text-emerald-300 shrink-0">
                    Modo Nativo Ativo
                  </span>
                )}
              </div>

              {isInstalled && (
                <div className="ml-11 text-xs text-slate-400 leading-relaxed">
                  <span>Tela cheia ativa</span>
                  <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                  <span>Atalhos no ícone do app</span>
                  <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                  <span>Recebe compartilhamentos do sistema</span>
                </div>
              )}

              {showInstallGuide && !isInstalled && (
                <div className="ml-11 rounded-xl bg-[#07090e] border border-white/[0.08] p-3 text-xs text-slate-300 space-y-2 leading-relaxed">
                  {isIOS ? (
                    <p>
                      No Safari do iPhone, toque em <strong>Compartilhar</strong> e depois em{' '}
                      <strong>Adicionar à Tela de Início</strong>.
                    </p>
                  ) : (
                    <p>
                      No menu <strong>⋮</strong> do navegador, toque em{' '}
                      <strong>Instalar aplicativo</strong> (ou{' '}
                      <strong>Adicionar à tela inicial</strong>) para instalar direto no celular.
                    </p>
                  )}
                  {typeof window !== 'undefined' &&
                    window.location.hostname.startsWith('ais-dev-') && (
                      <p className="text-[11px] text-amber-300/90">
                        Este é o preview privado do editor. Para instalar no Android e liberar o acesso para outras pessoas, publique em <strong>Share / Deploy</strong> no AI Studio e abra o site publicado.
                      </p>
                    )}
                </div>
              )}
            </div>

            {/* Enviar link de instalação para outras pessoas */}
            <div className="p-4 sm:px-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={Link2} tone="blue" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">
                      Link para enviar e baixar o app
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Envie este link para qualquer pessoa clicar e instalar o Kash IA direto
                    </p>
                  </div>
                </div>
              </div>

              <div className="pl-11 space-y-3">
                {/* Link estilo loja (/baixar) */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-300">
                    Página oficial de download (estilo loja · abre sem login):
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-[#07090e] border border-white/[0.09] p-2.5">
                    <code className="flex-1 min-w-0 text-xs text-slate-200 truncate select-all px-1">
                      {downloadPageUrl}
                    </code>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void copyDownloadPageLink()}
                        className="min-h-[34px] px-3 rounded-lg bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copiedDownloadPage ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>

                      {canNativeShare && (
                        <button
                          type="button"
                          onClick={() => void shareDownloadPageLink()}
                          className="min-h-[34px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Enviar</span>
                        </button>
                      )}

                      <a
                        href="/baixar"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] px-3 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-400/30 text-xs font-medium text-blue-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <span>Abrir página</span>
                      </a>
                    </div>
                  </div>
                </div>

                {/* Link rápido de instalação direta (?install=1) */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-400">
                    Link rápido de instalação direta:
                  </p>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl bg-[#07090e] border border-white/[0.09] p-2.5">
                    <code className="flex-1 min-w-0 text-xs text-slate-300 truncate select-all px-1">
                      {installUrl}
                    </code>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void copyLink()}
                        className="min-h-[34px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar</span>
                          </>
                        )}
                      </button>

                      {canNativeShare && (
                        <button
                          type="button"
                          onClick={() => void shareLink()}
                          className="min-h-[34px] px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Enviar</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Arquivos conectados à nuvem */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <a
                    href={downloadAndroidZipUrl}
                    download="KASH-IA-Android-Cloud.zip"
                    className="min-h-[36px] px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>App Android v2.4.6 ({sizes.androidZipLabel})</span>
                  </a>

                  <a
                    href={downloadDesktopZipUrl}
                    download="KASH-IA-Desktop-Cloud.zip"
                    className="min-h-[36px] px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-400" />
                    <span>Desktop ({sizes.desktopZipLabel})</span>
                  </a>

                  <a
                    href={downloadFileUrl}
                    download="Kash-IA.html"
                    className="min-h-[36px] px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-violet-400" />
                    <span>Kash-IA.html ({sizes.launcherHtmlLabel})</span>
                  </a>

                  <a
                    href={downloadServerDeployUrl}
                    download="KASH-IA-Servidor-Independente.zip"
                    className="min-h-[36px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-xs font-medium text-amber-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-300" />
                    <span>Servidor ({sizes.serverZipLabel})</span>
                  </a>
                </div>

                {!isPublicLive && isDevHost && (
                  <p className="text-[11px] text-amber-300/90 leading-relaxed">
                    Este link já abre na sua conta agora. Para liberar o link público para outras pessoas instalarem no celular, clique em{' '}
                    <strong>Share / Deploy</strong> no topo do AI Studio uma vez.
                  </p>
                )}
              </div>
            </div>

            {/* Atualizações Automáticas (Site + App Nativo OTA) */}
            <div className="p-4 sm:px-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={RefreshCw} tone="blue" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-slate-100">
                        Atualizações automáticas (Site &amp; App Nativo)
                      </p>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/25 text-[11px] font-semibold text-emerald-300 tabular-nums">
                        v{ota.currentVersion}
                        {ota.currentBuildId && ota.currentBuildId !== 'dev'
                          ? ` · ${ota.currentBuildId.slice(0, 8)}`
                          : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {ota.isNative
                        ? 'Modo Nativo OTA ativo: novidades do servidor sincronizam automaticamente no APK'
                        : 'Web PWA e App Android v2.4.6 sincronizam atualizações direto da nuvem'}
                    </p>
                  </div>
                </div>

                {ota.status === 'ready' ? (
                  <button
                    type="button"
                    onClick={() => void ota.applyUpdate()}
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-500 text-[#06070a] hover:bg-emerald-400 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Aplicar atualização</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={ota.status === 'checking' || ota.status === 'downloading'}
                    onClick={() => void ota.checkForUpdate(true)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] disabled:opacity-60 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-emerald-300 ${
                        ota.status === 'checking' || ota.status === 'downloading'
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>
                      {ota.status === 'checking'
                        ? 'Procurando...'
                        : ota.status === 'downloading'
                        ? ota.progress
                          ? `Baixando (${ota.progress.done}/${ota.progress.total})`
                          : 'Baixando...'
                        : 'Verificar atualização'}
                    </span>
                  </button>
                )}
              </div>

              {ota.status === 'checking' && (
                <p className="pl-11 text-[11px] text-blue-300">
                  Consultando servidor da KASH IA para verificar novas versões...
                </p>
              )}
              {ota.status === 'ready' && (
                <p className="pl-11 text-[11px] text-emerald-300 font-medium">
                  Nova atualização disponível
                  {ota.latestManifest?.version ? ` (v${ota.latestManifest.version}` : ''}
                  {ota.latestManifest?.buildId && ota.latestManifest.buildId !== 'dev'
                    ? ` · ${ota.latestManifest.buildId.slice(0, 8)})`
                    : ota.latestManifest?.version
                    ? ')'
                    : ''}
                  . Clique em &ldquo;Aplicar atualização&rdquo; para carregar agora.
                </p>
              )}
              {ota.status === 'up-to-date' && (
                <div className="pl-11 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-emerald-300">
                  <span>
                    Você já está usando a versão mais recente da KASH IA
                    {ota.lastCheckedAt
                      ? ` (verificado às ${new Date(ota.lastCheckedAt).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })})`
                      : ''}
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => void ota.applyUpdate()}
                    className="text-slate-300 hover:text-white underline underline-offset-2 cursor-pointer"
                  >
                    Limpar cache e recarregar
                  </button>
                </div>
              )}
              {ota.status === 'error' && ota.errorMessage && (
                <p className="pl-11 text-[11px] text-amber-300">{ota.errorMessage}</p>
              )}
            </div>
          </div>
        </section>

        {/* Section 3: Personalização */}
        <section aria-label="Personalização" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Personalização
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Estilo das respostas */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Sparkles} tone="violet" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Estilo das respostas</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Controla o tom e a profundidade das explicações
                  </p>
                </div>
              </div>

              <div className="pl-0 sm:pl-11 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {RESPONSE_TONE_OPTIONS.map((tone) => {
                  const Icon = tone.icon || Sparkles;
                  const isActive = prefs.responseTone === tone.value;
                  return (
                    <button
                      key={tone.value}
                      type="button"
                      onClick={() => updatePref('responseTone', tone.value)}
                      aria-pressed={isActive}
                      data-active={isActive ? 'true' : undefined}
                      className={`kash-ios-glass-item h-full min-h-[76px] p-3.5 rounded-2xl text-left cursor-pointer flex items-start gap-3 ${
                        isActive ? 'text-white' : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                          isActive
                            ? 'bg-white/[0.16] text-white'
                            : 'bg-white/[0.08] text-slate-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold leading-snug">
                            {tone.label}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              isActive
                                ? 'bg-white text-[#08090a]'
                                : 'bg-white/[0.08] text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        </div>
                        {tone.description && (
                          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                            {tone.description}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instruções personalizadas */}
            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={MessageSquareText} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">
                      Instruções personalizadas
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      O que o Kash IA deve saber ou seguir em todas as respostas
                    </p>
                  </div>
                </div>
                {hasInstructionsChanged && (
                  <button
                    type="button"
                    onClick={() =>
                      void persistPatch({
                        preferences: { customInstructions: prefs.customInstructions },
                      })
                    }
                    className="min-h-[34px] px-3.5 rounded-full bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Salvar
                  </button>
                )}
              </div>
              <div className="pl-0 sm:pl-11">
                <textarea
                  rows={3}
                  value={prefs.customInstructions}
                  onChange={(e) =>
                    setPrefs({ ...prefs, customInstructions: e.target.value })
                  }
                  onBlur={() => {
                    if (hasInstructionsChanged) {
                      void persistPatch({
                        preferences: { customInstructions: prefs.customInstructions },
                      });
                    }
                  }}
                  placeholder="Ex: Sempre responda com passos numerados e inclua exemplos práticos em TypeScript."
                  className="w-full p-3.5 rounded-2xl bg-white/[0.045] border border-white/[0.1] focus:border-blue-400/45 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none transition-colors shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Voz */}
        <section aria-label="Voz" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Voz e Áudio
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Voz do assistente */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RowIcon icon={AudioLines} tone="blue" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100">Voz do assistente</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Timbre usado no modo voz e na leitura de mensagens
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handlePreviewVoice()}
                  disabled={previewLoading}
                  className="kash-glass-control ml-11 sm:ml-0 self-start sm:self-auto min-h-[38px] px-4 rounded-full text-xs font-semibold text-blue-200 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  {previewLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : previewPlaying ? (
                    <Square className="w-3 h-3 fill-current" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>{previewPlaying ? 'Parar' : 'Ouvir amostra'}</span>
                </button>
              </div>

              <div className="pl-0 sm:pl-11 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {VOICE_OPTIONS.map((voice) => {
                  const isActive = prefs.voiceName === voice.value;
                  const [voiceTitle, voiceTag] = voice.label.split(' · ');
                  return (
                    <button
                      key={voice.value}
                      type="button"
                      onClick={() => {
                        stopVoicePreview();
                        updatePref('voiceName', voice.value);
                      }}
                      aria-pressed={isActive}
                      data-active={isActive ? 'true' : undefined}
                      className={`kash-ios-glass-item h-full min-h-[68px] p-3.5 rounded-2xl text-left cursor-pointer flex items-center justify-between gap-3 ${
                        isActive ? 'text-white' : 'text-slate-200 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div
                          className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
                            isActive
                              ? 'bg-white/[0.16] text-white'
                              : 'bg-white/[0.08] text-slate-300'
                          }`}
                        >
                          <AudioLines className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold leading-snug truncate">
                            {voiceTitle}
                            {voiceTag ? (
                              <span className="font-normal text-slate-400"> · {voiceTag}</span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-slate-400 leading-snug mt-0.5 truncate">
                            {voice.description || voiceTag}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                          isActive
                            ? 'bg-white text-[#08090a]'
                            : 'bg-white/[0.08] text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Velocidade da fala */}
            <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Gauge} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Velocidade da fala</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ritmo da leitura em voz alta
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 pl-11 sm:pl-0 w-full sm:w-56 shrink-0">
                <input
                  type="range"
                  aria-label="Velocidade da fala"
                  min="0.7"
                  max="1.5"
                  step="0.1"
                  value={prefs.speechRate ?? 1}
                  onChange={(e) => {
                    const nextRate = parseFloat(e.target.value);
                    setPrefs({ ...prefs, speechRate: nextRate });
                  }}
                  onMouseUp={() =>
                    void persistPatch({ preferences: { speechRate: prefs.speechRate ?? 1 } })
                  }
                  onTouchEnd={() =>
                    void persistPatch({ preferences: { speechRate: prefs.speechRate ?? 1 } })
                  }
                  className="flex-1 accent-white cursor-pointer"
                />
                <span className="px-2.5 py-1 rounded-lg bg-[#171a22] border border-white/[0.16] text-xs font-semibold text-slate-100 tabular-nums min-w-[46px] text-center">
                  {Number(prefs.speechRate ?? 1).toFixed(1)}x
                </span>
              </div>
            </div>

            {/* Leitura automática */}
            <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Volume2} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">
                    Ler respostas automaticamente
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Reproduz em voz alta ao concluir respostas no chat
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={prefs.autoReadResponses}
                onChange={(next) => updatePref('autoReadResponses', next)}
                ariaLabel="Ler respostas automaticamente"
              />
            </div>
          </div>
        </section>

        {/* Section: Armazenamento e Mídia */}
        <section aria-label="Armazenamento e Mídia" className="space-y-2.5">
          <div className="flex items-center justify-between px-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              Armazenamento e Mídia
            </h2>
            <button
              type="button"
              onClick={() => void refreshStorage()}
              className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Atualizar</span>
            </button>
          </div>

          <div className="kash-glass-panel rounded-[22px] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={HardDrive} tone="blue" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Uso do Armazenamento</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {storageSummary && typeof storageSummary.totalBytes === 'number'
                      ? `${((storageSummary.totalBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB usados de ${storageSummary.limitMb ?? 500} MB (${storageSummary.usedPercent ?? 0}%)`
                      : 'Calculando uso...'}
                  </p>
                </div>
              </div>
              {storageSummary && (storageSummary.legacyInlineCount ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={compactingStorage}
                  onClick={async () => {
                    setCompactingStorage(true);
                    try {
                      const res = await compactUserStorage();
                      if (res?.summary?.breakdown) {
                        setStorageSummary(res.summary);
                      }
                      await onFilesChanged?.();
                    } finally {
                      setCompactingStorage(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {compactingStorage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Otimizar mídia antiga</span>
                </button>
              )}
            </div>

            {/* Visual Progress Bar */}
            <div className="w-full h-2.5 rounded-full bg-[#171a22] overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500 transition-all duration-500"
                style={{ width: `${storageSummary?.usedPercent ?? 0}%` }}
              />
            </div>

            {storageSummary?.breakdown && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                <div className="p-2.5 rounded-xl bg-[#101218] border border-white/[0.10]">
                  <p className="text-slate-400">Imagens</p>
                  <p className="font-semibold text-white mt-0.5">
                    {((storageSummary.breakdown?.imagesBytes ?? 0) / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-[#101218] border border-white/[0.10]">
                  <p className="text-slate-400">Vídeos</p>
                  <p className="font-semibold text-white mt-0.5">
                    {((storageSummary.breakdown?.videosBytes ?? 0) / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-[#101218] border border-white/[0.10]">
                  <p className="text-slate-400">Documentos</p>
                  <p className="font-semibold text-white mt-0.5">
                    {((storageSummary.breakdown?.documentsBytes ?? 0) / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-[#101218] border border-white/[0.10]">
                  <p className="text-slate-400">Anexos / Código</p>
                  <p className="font-semibold text-white mt-0.5">
                    {(((storageSummary.breakdown?.attachmentsBytes ?? 0) + (storageSummary.breakdown?.codeBytes ?? 0)) / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
              </div>
            )}

            {storageSummary?.assets && storageSummary.assets.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                <p className="text-xs font-medium text-slate-300">Arquivos e mídias salvos ({storageSummary.assets.length})</p>
                <div className="max-h-56 overflow-y-auto space-y-1.5 kash-scroll pr-1">
                  {storageSummary.assets.map((asset) => (
                    <div
                      key={`${asset.source}-${asset.id}`}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.06] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {asset.mimeType.startsWith('image/') ? (
                          <ImageIcon className="w-4 h-4 text-blue-400 shrink-0" />
                        ) : asset.mimeType.startsWith('video/') ? (
                          <Film className="w-4 h-4 text-violet-400 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-white truncate">{asset.filename}</p>
                          <p className="text-[11px] text-slate-400">
                            {(asset.sizeBytes / 1024).toFixed(1)} KB {asset.projectName ? `· ${asset.projectName}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={resolveApiUrl(`${asset.url}${asset.source === 'media' ? '?download=1' : ''}`)}
                          download={asset.filename}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-xs text-slate-200 transition-colors"
                        >
                          Baixar
                        </a>
                        <button
                          type="button"
                          onClick={async () => {
                            if (asset.source === 'media') {
                              await deleteStoredMediaAsset(asset.id);
                            } else {
                              await apiFetch(`/api/files/${asset.id}`, { method: 'DELETE' });
                            }
                            await refreshStorage();
                            await onFilesChanged?.();
                          }}
                          aria-label={`Excluir ${asset.filename}`}
                          className="p-1.5 rounded-lg hover:bg-red-500/20 text-slate-400 hover:text-red-300 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Section 5: Memória e Dados */}
        <section aria-label="Memória e dados" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Memória e Dados
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Memória inteligente */}
            <div className="p-4 sm:px-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Brain} tone="violet" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Memória inteligente</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Lembra contexto relevante entre conversas quando autorizado
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={prefs.memoryEnabled}
                onChange={(next) => updatePref('memoryEnabled', next)}
                ariaLabel="Ativar memória inteligente"
              />
            </div>

            {/* Gerenciar memórias */}
            <button
              type="button"
              onClick={onOpenMemories}
              className="w-full p-4 sm:px-5 flex items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Database} />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">Memórias salvas</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Visualize, edite ou apague itens memorizados
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            </button>

            {/* Excluir todas as conversas */}
            <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Trash2} tone="danger" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">
                    Excluir todas as conversas
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Remove permanentemente todo o histórico de chats
                  </p>
                </div>
              </div>

              {confirmClearConvs ? (
                <div className="flex items-center gap-2 pl-11 sm:pl-0 shrink-0">
                  <button
                    type="button"
                    disabled={clearingConvs}
                    onClick={async () => {
                      setClearingConvs(true);
                      try {
                        await onClearAllConversations();
                        setConfirmClearConvs(false);
                      } finally {
                        setClearingConvs(false);
                      }
                    }}
                    className="min-h-[36px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {clearingConvs ? 'Excluindo...' : 'Confirmar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearConvs(false)}
                    className="min-h-[36px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-300 text-xs transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearConvs(true)}
                  className="ml-11 sm:ml-0 min-h-[36px] px-3.5 rounded-xl border border-red-500/35 bg-red-500/10 hover:bg-red-500/20 text-xs font-medium text-red-200 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir tudo</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Section: Capacidades e Motores da Plataforma */}
        {capabilities && (
          <section aria-label="Capacidades e Motores da Plataforma" className="space-y-2.5">
            <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              Capacidades e Motores da Plataforma
            </h2>

            <div className="kash-glass-panel rounded-[22px] p-4 sm:p-5 space-y-4">
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={Cpu} tone="violet" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-100">
                    Motores Reais Conectados no Servidor
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Status real de execução de voz, vídeo, sandbox, documentos e provedores
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {[
                  { label: 'Gemini Principal', ok: capabilities.providers.gemini },
                  {
                    label: 'Provedores Extras',
                    ok:
                      capabilities.providers.openai ||
                      capabilities.providers.anthropic ||
                      capabilities.providers.groq ||
                      capabilities.providers.openrouter ||
                      capabilities.providers.cohere,
                  },
                  { label: 'Voz TTS & Transcrição STT', ok: capabilities.engines.tts && capabilities.engines.stt },
                  { label: 'Música Lyria', ok: capabilities.engines.music },
                  { label: 'Imagens 4K & Fundo RGBA', ok: capabilities.engines.image },
                  { label: 'Vídeos IA & Animação UI 24fps', ok: capabilities.engines.uiMotionVideo || capabilities.engines.videoAi },
                  { label: 'Edição KASH Edits (FFmpeg)', ok: capabilities.engines.ffmpeg },
                  { label: 'Sandbox JS/TS & Python 3', ok: capabilities.engines.jsSandbox && capabilities.engines.pythonSandbox },
                  { label: 'Docs PDF/DOCX/XLSX & PWA', ok: capabilities.engines.documents && capabilities.engines.pwaExport },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/[0.035] border border-white/[0.08]"
                  >
                    <span className="text-slate-200 font-medium truncate">{item.label}</span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        item.ok ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {item.ok ? 'Ativo' : 'Indisponível'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Section 6: Sessão & Créditos */}
        <section aria-label="Sessão e créditos" className="space-y-2.5">
          <h2 className="px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Sobre e Sessão
          </h2>

          <div className="kash-glass-panel rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
            {/* Créditos */}
            <div className="p-4 sm:px-5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-100">Créditos do criador</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Idealização e desenvolvimento do Kash IA
                </p>
              </div>
              <div className="text-right shrink-0 leading-tight">
                <p className="text-xs font-semibold text-white">Melquis Souza</p>
                <p className="text-[11px] text-slate-400 mt-1">IG: @melquiskk</p>
              </div>
            </div>

            {/* Sair da conta */}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full p-4 sm:px-5 flex items-center justify-between gap-4 hover:bg-red-500/[0.06] transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <RowIcon icon={LogOut} tone="danger" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-red-200">Sair da conta</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Encerra sua sessão ativa neste dispositivo
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-red-300/60 shrink-0" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
