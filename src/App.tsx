import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  AudioLines,
  Bell,
  Brain,
  Cpu,
  ExternalLink,
  Loader2,
  Lock,
  Menu,
  Plus,
  Zap,
} from 'lucide-react';
import { auth } from './lib/firebase.ts';
import {
  ApiRequestError,
  apiFetch,
  cancelChatRequest,
  exportConversationFile,
  exportCustomDocument,
  fetchWorkspaceFileDetail,
  generateRequestId,
  isNativeMobileShell,
  logoutSession,
  resolveApiUrl,
  restoreSession,
  setSessionToken,
  streamChatRequest,
} from './lib/api.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ChatStage } from './components/ChatStage.tsx';
import { ConversationMenu } from './components/ConversationMenu.tsx';
import { ToolsSheet } from './components/ToolsSheet.tsx';
import { GlassSelect } from './components/GlassSelect.tsx';
import { PWAInstallBanner } from './components/PWAInstallBanner.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { PWAUpdateToast } from './components/PWAUpdateToast.tsx';
import { AppStoreDownloadPage } from './components/AppStoreDownloadPage.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { MarkdownRenderer } from './components/MarkdownRenderer.tsx';
import { ImageLightboxModal, type LightboxImageItem } from './components/ImageLightboxModal.tsx';
import { useNativeOTA } from './hooks/useNativeOTA.ts';

const CanvasSidePanel = lazy(() =>
  import('./components/CanvasSidePanel.tsx').then((m) => ({
    default: m.CanvasSidePanel,
  }))
);

const VoiceConversationModal = lazy(() =>
  import('./components/VoiceConversationModal.tsx').then((m) => ({
    default: m.VoiceConversationModal,
  }))
);
const MemoryView = lazy(() =>
  import('./components/MemoryView.tsx').then((m) => ({ default: m.MemoryView }))
);
const WorkspaceView = lazy(() =>
  import('./components/WorkspaceView.tsx').then((m) => ({ default: m.WorkspaceView }))
);
const StudioView = lazy(() =>
  import('./components/StudioView.tsx').then((m) => ({ default: m.StudioView }))
);
const KashEditsView = lazy(() =>
  import('./components/KashEditsView.tsx').then((m) => ({ default: m.KashEditsView }))
);
const WorkspaceHubView = lazy(() =>
  import('./components/WorkspaceHubView.tsx').then((m) => ({
    default: m.WorkspaceHubView,
  }))
);
const AgentsView = lazy(() =>
  import('./components/AgentsView.tsx').then((m) => ({ default: m.AgentsView }))
);
const AutomationConnectView = lazy(() =>
  import('./components/AutomationConnectView.tsx').then((m) => ({
    default: m.AutomationConnectView,
  }))
);
const MarketplaceView = lazy(() =>
  import('./components/MarketplaceView.tsx').then((m) => ({ default: m.MarketplaceView }))
);
const PremiumView = lazy(() =>
  import('./components/PremiumView.tsx').then((m) => ({ default: m.PremiumView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView }))
);
import {
  AddShortcutModal,
  AllConversationsModal,
  ConversationAttachmentsModal,
  DeleteConfirmModal,
  ImagesGalleryModal,
  LockAuthModal,
  PersonalizeModal,
  ProjectAssignModal,
  ProjectsHubModal,
  RemoteControlModal,
  ShareConversationModal,
} from './components/KashModals.tsx';
import { triggerHaptic } from './lib/haptics.ts';
import type {
  AppView,
  ChatMessage,
  Conversation,
  IntelligenceMode,
  MemoryItem,
  MessageAttachment,
  ModelDefinition,
  NotificationItem,
  PlanDefinition,
  ProjectItem,
  ToolEvent,
  ToolId,
  UsageStats,
  UserPreferences,
  UserProfile,
  WorkspaceFile,
} from './types/kash.ts';

function SharedConversationViewer({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    open: boolean;
    images: LightboxImageItem[];
    index: number;
  }>({ open: false, images: [], index: 0 });
  const [data, setData] = useState<{
    conversation: { title: string; updatedAt: string };
    messages: Array<{
      id: number;
      role: 'user' | 'assistant';
      content: string;
      generatedImages?: string[];
      createdAt: string;
    }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(resolveApiUrl(`/api/shared/${encodeURIComponent(token)}`))
      .then(async (res) => {
        const raw = await res.text();
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith('<')) {
          throw new Error('Link inválido ou resposta inesperada do servidor.');
        }
        const json = JSON.parse(trimmed);
        if (!res.ok) throw new Error(json?.error || 'Link inválido ou expirado.');
        return json;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Conversa indisponível.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-[#050609] text-slate-100 flex flex-col">
      <header className="min-h-[56px] px-4 sm:px-6 kash-liquid-header flex items-center justify-between gap-3 sticky top-0 z-20 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
            alt="KASH IA"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-[10px] object-cover border border-white/15 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-white truncate">
              {data?.conversation.title || 'Conversa compartilhada · KASH IA'}
            </p>
            <p className="text-[11px] text-slate-400">Visualização pública somente leitura</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compactLabel="Instalar" />
          <a
            href="/"
            className="min-h-[38px] px-3.5 rounded-full bg-white text-[#141519] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <span>Abrir KASH IA</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6">
        {loading ? (
          <div className="py-24 flex flex-col items-center gap-3 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-white" />
            <span className="text-xs">Carregando conversa compartilhada...</span>
          </div>
        ) : error ? (
          <div className="py-16 text-center space-y-3">
            <Lock className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-white">Conversa indisponível</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">{error}</p>
            <a
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#141519] text-xs font-semibold"
            >
              Ir para a KASH IA
            </a>
          </div>
        ) : (
          <div className="space-y-6">
            {data?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] rounded-[22px] rounded-br-[6px] px-4 py-2.5 text-[15px] text-slate-50 kash-glass-bubble-user">
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  </div>
                ) : (
                  <div className="flex-1 min-w-0 space-y-3">
                    {msg.generatedImages && msg.generatedImages.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {msg.generatedImages.map((src, i) => {
                          const items: LightboxImageItem[] = (msg.generatedImages || []).map(
                            (itemSrc, idx) => ({
                              src: resolveApiUrl(itemSrc),
                              alt: 'Imagem gerada',
                              filename: `kash_imagem_${msg.id}_${idx + 1}.png`,
                              subtitle: 'Conversa compartilhada · KASH IA',
                            })
                          );
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setLightbox({ open: true, images: items, index: i })}
                              className="rounded-2xl overflow-hidden border border-white/[0.12] bg-[#0e1017] cursor-zoom-in text-left"
                            >
                              <img
                                src={resolveApiUrl(src)}
                                alt="Imagem gerada"
                                referrerPolicy="no-referrer"
                                className="w-full h-auto object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <MarkdownRenderer
                      content={msg.content}
                      onOpenImage={(src, alt) =>
                        setLightbox({
                          open: true,
                          images: [{ src, alt: alt || 'Imagem', subtitle: 'KASH IA' }],
                          index: 0,
                        })
                      }
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
      <ImageLightboxModal
        open={lightbox.open}
        images={lightbox.images}
        initialIndex={lightbox.index}
        onClose={() => setLightbox((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}

export default function App() {
  useNativeOTA(true);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [customSessionActive, setCustomSessionActive] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [models, setModels] = useState<ModelDefinition[]>([
    {
      id: 'gemini-4-hydrogen',
      provider: 'gemini',
      providerLabel: 'Google Gemini',
      version: 'gemini-4-hydrogen · Medium',
      category: 'geral',
      label: 'Gemini 4 Hydrogen · Equilibrado',
      description: 'Motor principal Gemini 4 real com raciocínio equilibrado, visão multimodal, prévia de apps e ferramentas.',
      supportsSearch: true,
      supportsMultimodal: true,
      tier: 'padrao',
      available: true,
      availabilityStatus: 'disponivel',
    },
  ]);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window === 'undefined') return 'chat';
    const params = new URLSearchParams(window.location.search);
    const v = params.get('view');
    const chk = params.get('checkout');
    if (v === 'premium' || chk === 'success' || chk === 'canceled') {
      return 'premium';
    }
    if (
      v === 'studio' ||
      v === 'projects' ||
      v === 'agents' ||
      v === 'memories' ||
      v === 'workspace' ||
      v === 'automation' ||
      v === 'marketplace' ||
      v === 'settings'
    ) {
      return v;
    }
    return 'chat';
  });
  const [sharedDraftText, setSharedDraftText] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingUserMessage, setPendingUserMessage] = useState<{
    text: string;
    attachments: MessageAttachment[];
  } | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);

  const [activeTool, setActiveTool] = useState<ToolId>('chat');
  const [selectedModel, setSelectedModel] = useState<string>('gemini-4-hydrogen');
  const [intelligenceMode, setIntelligenceMode] = useState<IntelligenceMode>(() => {
    if (typeof window === 'undefined') return 'auto';
    try {
      const saved = window.localStorage.getItem('kash_intelligence_mode');
      if (
        saved === 'auto' ||
        saved === 'fast' ||
        saved === 'advanced' ||
        saved === 'reasoning' ||
        saved === 'coder' ||
        saved === 'creative' ||
        saved === 'research' ||
        saved === 'agent'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingConversationId, setStreamingConversationId] = useState<number | null>(null);
  const [continuingMessageId, setContinuingMessageId] = useState<number | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [streamingSources, setStreamingSources] = useState<Array<{ title: string; uri: string }>>([]);
  const [streamingImages, setStreamingImages] = useState<string[]>([]);
  const [streamingTools, setStreamingTools] = useState<ToolEvent[]>([]);
  const [streamingFiles, setStreamingFiles] = useState<WorkspaceFile[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [profileBootError, setProfileBootError] = useState<string | null>(null);
  const [initialAuthError, setInitialAuthError] = useState<string | null>(null);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loadingMemories, setLoadingMemories] = useState(false);

  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [studioTargetFileId, setStudioTargetFileId] = useState<number | null>(null);

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [currentPlan, setCurrentPlan] = useState<PlanDefinition | null>(null);
  const [usageStats, setUsageStats] = useState<UsageStats | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [automationInitialTab, setAutomationInitialTab] = useState<
    'automation' | 'connect' | 'notifications'
  >('automation');

  const [speakingMessageId, setSpeakingMessageId] = useState<number | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<number | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | null>(null);
  const [canvasDoc, setCanvasDoc] = useState<{
    open: boolean;
    title: string;
    content: string;
  } | null>(null);

  // Menu Lateral + Menu de Opções da Conversa states
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [shareModalConv, setShareModalConv] = useState<Conversation | null>(null);
  const [projectModalConv, setProjectModalConv] = useState<Conversation | null>(null);
  const [attachmentsModalConv, setAttachmentsModalConv] = useState<Conversation | null>(null);
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false);
  const [shortcutModalConv, setShortcutModalConv] = useState<Conversation | null>(null);
  const [deleteConfirmConv, setDeleteConfirmConv] = useState<Conversation | null>(null);
  const [imagesModalOpen, setImagesModalOpen] = useState(false);
  const [personalizeModalOpen, setPersonalizeModalOpen] = useState(false);
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [remoteControlModalOpen, setRemoteControlModalOpen] = useState(false);
  const [allConversationsModalOpen, setAllConversationsModalOpen] = useState(false);
  const [lockModalState, setLockModalState] = useState<{
    open: boolean;
    mode: 'unlock_open' | 'unlock_disable' | 'enable_lock';
    conversation: Conversation | null;
  }>({ open: false, mode: 'unlock_open', conversation: null });

  const unlockedIdsRef = useRef<Set<number>>(new Set());

  const shareTokenFromUrl = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('share');
  }, []);

  const [showDownloadPage, setShowDownloadPage] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.toLowerCase();
    const q = new URLSearchParams(window.location.search);
    return (
      p === '/baixar' ||
      p === '/download' ||
      q.get('download') === '1' ||
      q.get('baixar') === '1'
    );
  });

  const abortRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const streamingConversationIdRef = useRef<number | null>(null);
  const sendLockRef = useRef<boolean>(false);
  const stopTimeoutRef = useRef<number | null>(null);
  const loadConvAbortRef = useRef<AbortController | null>(null);
  const conversationLoadSeqRef = useRef<number>(0);
  const conversationCacheRef = useRef<
    Map<
      number,
      {
        conversation?: Conversation;
        messages: ChatMessage[];
        hasMore: boolean;
        nextBeforeId: number | null;
        updatedAt: number;
      }
    >
  >(new Map());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const profileRef = useRef<UserProfile | null>(profile);
  const activeConversationIdRef = useRef<number | null>(activeConversationId);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const hasMoreMessagesRef = useRef<boolean>(hasMoreMessages);
  const nextBeforeIdRef = useRef<number | null>(nextBeforeId);
  const activeToolRef = useRef<ToolId>(activeTool);
  const selectedModelRef = useRef<string>(selectedModel);
  const intelligenceModeRef = useRef<IntelligenceMode>(intelligenceMode);
  const modelsRef = useRef<ModelDefinition[]>(models);
  const isStreamingRef = useRef<boolean>(isStreaming);
  const conversationsRef = useRef<Conversation[]>(conversations);
  const customSessionActiveRef = useRef<boolean>(customSessionActive);

  profileRef.current = profile;
  activeConversationIdRef.current = activeConversationId;
  messagesRef.current = messages;
  hasMoreMessagesRef.current = hasMoreMessages;
  nextBeforeIdRef.current = nextBeforeId;
  activeToolRef.current = activeTool;
  selectedModelRef.current = selectedModel;
  intelligenceModeRef.current = intelligenceMode;
  modelsRef.current = models;
  isStreamingRef.current = isStreaming;
  conversationsRef.current = conversations;
  customSessionActiveRef.current = customSessionActive;

  const handleChangeIntelligenceMode = useCallback((mode: IntelligenceMode) => {
    intelligenceModeRef.current = mode;
    setIntelligenceMode(mode);
    try {
      window.localStorage.setItem('kash_intelligence_mode', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const pwaIntentHandledRef = useRef(false);

  const upsertConversationCache = useCallback(
    (
      convId: number,
      patch: {
        conversation?: Conversation;
        messages?: ChatMessage[];
        hasMore?: boolean;
        nextBeforeId?: number | null;
      }
    ) => {
      const cache = conversationCacheRef.current;
      const existing = cache.get(convId);
      if (existing) cache.delete(convId);
      cache.set(convId, {
        conversation: patch.conversation ?? existing?.conversation,
        messages: patch.messages ?? existing?.messages ?? [],
        hasMore: patch.hasMore ?? existing?.hasMore ?? false,
        nextBeforeId:
          patch.nextBeforeId !== undefined
            ? patch.nextBeforeId
            : existing?.nextBeforeId ?? null,
        updatedAt: Date.now(),
      });
      while (cache.size > 20) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey === undefined) break;
        cache.delete(oldestKey);
      }
    },
    []
  );

  const updateMessagesForConv = useCallback(
    (targetConvId: number | null, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      const isActiveView =
        targetConvId === null
          ? activeConversationIdRef.current === null
          : activeConversationIdRef.current === targetConvId;

      if (targetConvId !== null) {
        const cached = conversationCacheRef.current.get(targetConvId);
        const base = isActiveView ? messagesRef.current : cached?.messages ?? [];
        const next = updater(base);
        upsertConversationCache(targetConvId, { messages: next });
        if (isActiveView) {
          messagesRef.current = next;
          setMessages(next);
        }
        return next;
      }

      const next = updater(messagesRef.current);
      messagesRef.current = next;
      setMessages(next);
      return next;
    },
    [upsertConversationCache]
  );

  const handleClearSharedDraft = useCallback(() => {
    setSharedDraftText(null);
  }, []);

  const refreshModels = useCallback(async () => {
    try {
      const modRes = await apiFetch<{ models: ModelDefinition[] }>('/api/models');
      if (modRes.models?.length) {
        setModels(modRes.models);
        modelsRef.current = modRes.models;
        if (!modRes.models.some((m) => m.id === selectedModelRef.current)) {
          setSelectedModel(modRes.models[0].id);
        }
      }
    } catch {
      // ignore non-critical refresh errors
    }
  }, []);

  const handlePlanUpdated = useCallback(
    (plan: PlanDefinition, stats: UsageStats) => {
      setCurrentPlan(plan);
      setUsageStats(stats);
      void refreshModels();
    },
    [refreshModels]
  );

  const loadConversationMessages = useCallback(
    async (id: number) => {
      loadConvAbortRef.current?.abort();
      const ctrl = new AbortController();
      loadConvAbortRef.current = ctrl;
      const seq = ++conversationLoadSeqRef.current;

      setActiveConversationId(id);
      activeConversationIdRef.current = id;
      setChatSearchOpen(false);
      setErrorBanner(null);

      const cached = conversationCacheRef.current.get(id);
      if (cached) {
        // Touch LRU entry and hydrate instantly without blocking UI
        upsertConversationCache(id, {});
        messagesRef.current = cached.messages;
        setMessages(cached.messages);
        setHasMoreMessages(cached.hasMore);
        setNextBeforeId(cached.nextBeforeId);
        setLoadingMessages(false);
        const cachedModel =
          cached.conversation?.model ||
          conversationsRef.current.find((c) => c.id === id)?.model;
        if (cachedModel) {
          const unlocked = modelsRef.current;
          const allowed = unlocked.some((m) => m.id === cachedModel);
          setSelectedModel(allowed ? cachedModel : unlocked[0]?.id || 'gemini-4-hydrogen');
        }
      } else {
        messagesRef.current = [];
        setMessages([]);
        setLoadingMessages(true);
        setHasMoreMessages(false);
        setNextBeforeId(null);
      }

      try {
        const res = await apiFetch<{
          conversation: Conversation;
          messages: ChatMessage[];
          hasMore: boolean;
          nextBeforeId: number | null;
        }>(`/api/conversations/${id}/messages?limit=40`, {
          signal: ctrl.signal,
          deduplicate: false,
        });

        if (seq !== conversationLoadSeqRef.current) return;
        const freshMessages = Array.isArray(res.messages) ? res.messages : [];
        // Preserve already-prepended older history if user already had a deeper scroll cache
        const shouldKeepCachedTail =
          isStreamingRef.current && streamingConversationIdRef.current === id && cached;

        if (!shouldKeepCachedTail) {
          messagesRef.current = freshMessages;
          setMessages(freshMessages);
          setHasMoreMessages(Boolean(res.hasMore));
          setNextBeforeId(res.nextBeforeId ?? null);
          upsertConversationCache(id, {
            conversation: res.conversation,
            messages: freshMessages,
            hasMore: Boolean(res.hasMore),
            nextBeforeId: res.nextBeforeId ?? null,
          });
        }

        if (res.conversation?.model) {
          const unlocked = modelsRef.current;
          const allowed = unlocked.some((m) => m.id === res.conversation.model);
          setSelectedModel(
            allowed ? res.conversation.model : unlocked[0]?.id || 'gemini-4-hydrogen'
          );
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (seq === conversationLoadSeqRef.current && !cached) {
          setErrorBanner(
            err instanceof Error ? err.message : 'Falha ao carregar mensagens.'
          );
        }
      } finally {
        if (seq === conversationLoadSeqRef.current) {
          setLoadingMessages(false);
        }
      }
    },
    [upsertConversationCache]
  );

  const loadOlderMessages = useCallback(async () => {
    const convId = activeConversationIdRef.current;
    const seq = conversationLoadSeqRef.current;
    const beforeId = nextBeforeIdRef.current;
    if (!convId || !beforeId || loadingOlderMessages) return;
    setLoadingOlderMessages(true);
    try {
      const res = await apiFetch<{
        messages: ChatMessage[];
        hasMore: boolean;
        nextBeforeId: number | null;
      }>(`/api/conversations/${convId}/messages?limit=40&beforeId=${beforeId}`, {
        deduplicate: false,
      });
      if (
        activeConversationIdRef.current !== convId ||
        seq !== conversationLoadSeqRef.current
      ) {
        return;
      }
      const nextList = updateMessagesForConv(convId, (prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        const older = (res.messages || []).filter((m) => !existingIds.has(m.id));
        return [...older, ...prev];
      });
      setHasMoreMessages(Boolean(res.hasMore));
      setNextBeforeId(res.nextBeforeId ?? null);
      upsertConversationCache(convId, {
        messages: nextList,
        hasMore: Boolean(res.hasMore),
        nextBeforeId: res.nextBeforeId ?? null,
      });
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Falha ao carregar mensagens anteriores.'
      );
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [loadingOlderMessages, updateMessagesForConv, upsertConversationCache]);

  const ensureWorkspaceFileContent = useCallback(async (fileId: number): Promise<WorkspaceFile | null> => {
    const existing = workspaceFiles.find((f) => f.id === fileId);
    if (existing && (!existing.isBinary && (existing.content || !existing.hasContent))) {
      return existing;
    }
    try {
      const detail = await fetchWorkspaceFileDetail(fileId);
      setWorkspaceFiles((prev) => prev.map((f) => (f.id === fileId ? detail : f)));
      return detail;
    } catch {
      return null;
    }
  }, [workspaceFiles]);

  const selectConversation = useCallback(
    async (id: number) => {
      const target = conversationsRef.current.find((c) => c.id === id);
      if (target?.locked && !unlockedIdsRef.current.has(id)) {
        setLockModalState({
          open: true,
          mode: 'unlock_open',
          conversation: target,
        });
        return;
      }
      await loadConversationMessages(id);
    },
    [loadConversationMessages]
  );

  const refreshProjects = useCallback(async () => {
    const res = await apiFetch<{ projects: ProjectItem[] }>('/api/projects');
    setProjects(res.projects || []);
  }, []);

  const refreshFiles = useCallback(async () => {
    const res = await apiFetch<{ files: WorkspaceFile[] }>('/api/files');
    setWorkspaceFiles(res.files || []);
  }, []);

  const refreshMemories = useCallback(async () => {
    const res = await apiFetch<{ memories: MemoryItem[] }>('/api/memories');
    setMemories(res.memories || []);
  }, []);

  const bootstrapUserData = useCallback(async () => {
    setProfileBootError(null);
    try {
      const [meRes, convRes, memRes, fileRes, modRes, projRes, plansRes, notifRes] =
        await Promise.all([
          apiFetch<{ user: UserProfile }>('/api/me'),
          apiFetch<{ conversations: Conversation[] }>('/api/conversations').catch(() => ({
            conversations: [],
          })),
          apiFetch<{ memories: MemoryItem[] }>('/api/memories').catch(() => ({
            memories: [],
          })),
          apiFetch<{ files: WorkspaceFile[] }>('/api/files').catch(() => ({
            files: [],
          })),
          apiFetch<{ models: ModelDefinition[] }>('/api/models').catch(() => ({
            models: [],
          })),
          apiFetch<{ projects: ProjectItem[] }>('/api/projects').catch(() => ({ projects: [] })),
          apiFetch<{ currentPlan: PlanDefinition; stats: UsageStats }>('/api/plans').catch(
            () => null
          ),
          apiFetch<{ notifications: NotificationItem[] }>('/api/notifications').catch(() => ({
            notifications: [],
          })),
        ]);

      const unlockedModels = modRes.models?.length ? modRes.models : modelsRef.current;
      if (modRes.models?.length) {
        setModels(modRes.models);
        modelsRef.current = modRes.models;
      }
      setProfile(meRes.user);
      const preferredModel = meRes.user.preferences.defaultModel || 'gemini-4-hydrogen';
      setSelectedModel(
        unlockedModels.some((m) => m.id === preferredModel)
          ? preferredModel
          : (unlockedModels[0]?.id || 'gemini-4-hydrogen')
      );
      setConversations(Array.isArray(convRes.conversations) ? convRes.conversations : []);
      conversationsRef.current = Array.isArray(convRes.conversations) ? convRes.conversations : [];
      setMemories(Array.isArray(memRes.memories) ? memRes.memories : []);
      setWorkspaceFiles(Array.isArray(fileRes.files) ? fileRes.files : []);
      setProjects(Array.isArray(projRes.projects) ? projRes.projects : []);
      if (plansRes) {
        setCurrentPlan(plansRes.currentPlan);
        setUsageStats(plansRes.stats);
      }
      setUnreadNotifications(
        (notifRes.notifications || []).filter((n) => !n.isRead).length
      );

      const chatParam =
        typeof window !== 'undefined'
          ? Number(new URLSearchParams(window.location.search).get('chat') || '0')
          : 0;
      const requestedConv = chatParam
        ? convRes.conversations.find((c) => c.id === chatParam)
        : undefined;

      if (requestedConv) {
        if (requestedConv.locked && !unlockedIdsRef.current.has(requestedConv.id)) {
          setActiveConversationId(null);
          setMessages([]);
          setLockModalState({
            open: true,
            mode: 'unlock_open',
            conversation: requestedConv,
          });
        } else {
          await loadConversationMessages(requestedConv.id);
        }
        return;
      }

      const firstOpenable = convRes.conversations.find(
        (c) => !c.archived && !c.locked
      );
      if (firstOpenable) {
        await loadConversationMessages(firstOpenable.id);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 401 || err.code === 'AUTH_ERROR')
      ) {
        setSessionToken(null);
        customSessionActiveRef.current = false;
        setCustomSessionActive(false);
        setProfile(null);
        void logoutSession();
        void signOut(auth).catch(() => undefined);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Erro ao carregar dados da conta.';
      setProfileBootError(msg);
      setErrorBanner(msg);
    }
  }, [loadConversationMessages]);

  useEffect(() => {
    let active = true;
    let resolvedOnce = false;
    const isNativeShell = isNativeMobileShell();
    if (!isNativeShell) {
      void getRedirectResult(auth).catch((err: unknown) => {
        if (!active) return;
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/unauthorized-domain') {
          setInitialAuthError(
            'Este domínio ainda não está liberado para login Google. Use E-mail e senha acima para entrar imediatamente.'
          );
        } else if (code && code !== 'auth/popup-closed-by-user') {
          setInitialAuthError(
            'Não foi possível concluir o retorno do Google. Tente entrar por E-mail e senha acima.'
          );
        }
      });
    }

    const activateCustomSession = async (restored: { token: string; user: UserProfile }) => {
      if (!active) return;
      resolvedOnce = true;
      window.clearTimeout(authBootTimer);
      setSessionToken(restored.token);
      customSessionActiveRef.current = true;
      setCustomSessionActive(true);
      setProfile(restored.user);
      setSelectedModel(restored.user.preferences?.defaultModel || 'gemini-4-hydrogen');
      setAuthReady(true);
      await bootstrapUserData();
    };

    // Immediate parallel restore of KASH native Email/Password session so users never wait on Google Auth
    const customSessionPromise = restoreSession<UserProfile>()
      .then(async (restored) => {
        if (restored && active && !customSessionActiveRef.current) {
          await activateCustomSession(restored);
        }
        return restored;
      })
      .catch(() => null);

    if (isNativeShell) {
      void customSessionPromise.finally(() => {
        if (active) setAuthReady(true);
      });
      return () => {
        active = false;
      };
    }

    // Safety timeout: if Firebase Auth persistence stalls in a mobile WebView or restricted network,
    // recover cleanly without hanging on the loading screen.
    const authBootTimer = window.setTimeout(async () => {
      if (!active || resolvedOnce) return;
      resolvedOnce = true;
      const restored = await customSessionPromise;
      if (!active) return;
      if (restored && !customSessionActiveRef.current) {
        await activateCustomSession(restored);
        return;
      }
      if (active) setAuthReady(true);
    }, 2500);

    const unsub = onAuthStateChanged(
      auth,
      async (user) => {
        resolvedOnce = true;
        window.clearTimeout(authBootTimer);
        if (!active) return;
        try {
          setFirebaseUser(user);
          if (user) {
            if (!customSessionActiveRef.current) {
              setSessionToken(null);
              setAuthReady(true);
              await bootstrapUserData();
            }
            return;
          }

          if (!customSessionActiveRef.current) {
            const restored = await customSessionPromise;
            if (!active) return;
            if (restored) {
              await activateCustomSession(restored);
              return;
            }

            setProfile(null);
            setConversations([]);
            setMessages([]);
            setMemories([]);
            setWorkspaceFiles([]);
            setActiveConversationId(null);
          }
        } catch {
          // ensure authReady releases to AuthScreen or retry state
        } finally {
          if (active) setAuthReady(true);
        }
      },
      () => {
        resolvedOnce = true;
        window.clearTimeout(authBootTimer);
        if (active) setAuthReady(true);
      }
    );

    return () => {
      active = false;
      window.clearTimeout(authBootTimer);
      unsub();
    };
  }, [bootstrapUserData]);

  const handleCustomAuthSuccess = useCallback(
    async (token: string, user: UserProfile) => {
      setProfileBootError(null);
      setInitialAuthError(null);
      setErrorBanner(null);
      setSessionToken(token);
      customSessionActiveRef.current = true;
      setCustomSessionActive(true);
      setProfile(user);
      setSelectedModel(user.preferences?.defaultModel || 'gemini-4-hydrogen');
      await bootstrapUserData();
    },
    [bootstrapUserData]
  );

  // Handle PWA launcher shortcuts (?action=new_chat|voice|tools), ?view=..., and Android share_target
  useEffect(() => {
    if (!profile || pwaIntentHandledRef.current || typeof window === 'undefined') return;
    pwaIntentHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    const shareTitle = (params.get('share_title') || '').trim();
    const shareText = (params.get('share_text') || '').trim();
    const shareUrl = (params.get('share_url') || '').trim();

    if (shareTitle || shareText || shareUrl) {
      const parts = [shareTitle, shareText, shareUrl].filter(Boolean);
      setActiveConversationId(null);
      setMessages([]);
      setPendingUserMessage(null);
      setActiveView('chat');
      setSharedDraftText(parts.join('\n\n'));
    } else if (action === 'new_chat') {
      setActiveConversationId(null);
      setMessages([]);
      setPendingUserMessage(null);
      setActiveTool('chat');
      setActiveView('chat');
    } else if (action === 'voice') {
      setActiveView('chat');
      setVoiceModalOpen(true);
    } else if (action === 'tools') {
      setActiveView('chat');
      setToolsOpen(true);
    }

    if (action || shareTitle || shareText || shareUrl || (params.get('view') && params.get('view') !== 'premium')) {
      const clean = new URL(window.location.href);
      clean.searchParams.delete('action');
      clean.searchParams.delete('share_title');
      clean.searchParams.delete('share_text');
      clean.searchParams.delete('share_url');
      if (clean.searchParams.get('view') !== 'premium') {
        clean.searchParams.delete('view');
      }
      window.history.replaceState({}, '', `${clean.pathname}${clean.search}${clean.hash}`);
    }
  }, [profile]);

  // Desktop Web keyboard shortcuts (Cmd/Ctrl+K sidebar, Cmd/Ctrl+Shift+O new chat)
  useEffect(() => {
    if (!profile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setSidebarOpen((prev) => !prev);
      } else if (e.shiftKey && key === 'o') {
        e.preventDefault();
        setActiveConversationId(null);
        setMessages([]);
        setPendingUserMessage(null);
        setActiveTool('chat');
        setActiveView('chat');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile]);

  const handleNewConversation = () => {
    triggerHaptic(8);
    loadConvAbortRef.current?.abort();
    conversationLoadSeqRef.current += 1;
    setActiveConversationId(null);
    activeConversationIdRef.current = null;
    messagesRef.current = [];
    setMessages([]);
    setPendingUserMessage(null);
    setLoadingMessages(false);
    setHasMoreMessages(false);
    setNextBeforeId(null);
    setActiveTool('chat');
    setChatSearchOpen(false);
    setErrorBanner(null);
  };

  const handleRenameConversation = async (id: number, title: string) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao renomear conversa.');
    }
  };

  const handleTogglePinConversation = async (id: number, pinned: boolean) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ pinned }),
      });
      setConversations((prev) =>
        prev
          .map((c) => (c.id === id ? res.conversation : c))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned))
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao fixar conversa.');
    }
  };

  const handleToggleArchiveConversation = async (id: number, archived: boolean) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      });
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
      if (archived && activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
        setChatSearchOpen(false);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao arquivar conversa.');
    }
  };

  const handleAssignProjectConversation = async (id: number, projectName: string) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectName }),
      });
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao vincular projeto.');
    }
  };

  const handleCreateConversationInProject = async (projectName: string) => {
    try {
      const res = await apiFetch<{ conversation: Conversation }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({
          title: `${projectName} · Nova conversa`,
          model: selectedModel,
          projectName,
        }),
      });
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveView('chat');
      await loadConversationMessages(res.conversation.id);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao criar conversa no projeto.');
    }
  };

  const handleRequestToggleLock = (conv: Conversation) => {
    setLockModalState({
      open: true,
      mode: conv.locked ? 'unlock_disable' : 'enable_lock',
      conversation: conv,
    });
  };

  const handleLockVerified = async () => {
    const { mode, conversation } = lockModalState;
    if (!conversation) return;
    try {
      if (mode === 'unlock_open') {
        unlockedIdsRef.current.add(conversation.id);
        setActiveView('chat');
        await loadConversationMessages(conversation.id);
        return;
      }
      const nextLocked = mode === 'enable_lock';
      const res = await apiFetch<{ conversation: Conversation }>(
        `/api/conversations/${conversation.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ locked: nextLocked }),
        }
      );
      if (nextLocked) {
        unlockedIdsRef.current.add(conversation.id);
      }
      setConversations((prev) =>
        prev.map((c) => (c.id === conversation.id ? res.conversation : c))
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao atualizar bloqueio da conversa.');
    }
  };

  const handleDeleteConversation = async (id: number) => {
    try {
      await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
      conversationCacheRef.current.delete(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        activeConversationIdRef.current = null;
        messagesRef.current = [];
        setMessages([]);
        setHasMoreMessages(false);
        setNextBeforeId(null);
        setChatSearchOpen(false);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Falha ao excluir conversa.');
    }
  };

  const handleStopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  const handleSpeakMessage = useCallback(async (messageId: number, text: string) => {
    handleStopSpeaking();
    setLoadingTtsId(messageId);
    const currentProfile = profileRef.current;
    try {
      const preferredLang = currentProfile?.preferences.responseLanguage || 'pt-BR';
      const res = await apiFetch<{ audioDataUrl: string }>('/api/audio/tts', {
        method: 'POST',
        body: JSON.stringify({
          text,
          voiceName: currentProfile?.preferences.voiceName || 'Kore',
          language: preferredLang,
        }),
      });
      const audio = new Audio(res.audioDataUrl);
      audio.playbackRate = currentProfile?.preferences.speechRate || 1.0;
      audioRef.current = audio;
      setSpeakingMessageId(messageId);
      audio.onended = () => {
        audioRef.current = null;
        setSpeakingMessageId(null);
      };
      audio.onerror = () => {
        audioRef.current = null;
        setSpeakingMessageId(null);
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = currentProfile?.preferences.responseLanguage || 'pt-BR';
        utter.rate = currentProfile?.preferences.speechRate || 1.0;
        setSpeakingMessageId(messageId);
        utter.onend = () => setSpeakingMessageId(null);
        utter.onerror = () => setSpeakingMessageId(null);
        window.speechSynthesis.speak(utter);
      }
    } finally {
      setLoadingTtsId(null);
    }
  }, [handleStopSpeaking]);

  const handleSendMessage = useCallback(
    async (params: {
      text: string;
      attachments: MessageAttachment[];
      editMessageId?: number;
      imageOptions?: {
        aspectRatio?: string;
        quality?: 'padrao' | 'alta';
        style?: string;
        model?: string;
      };
      videoOptions?: {
        aspectRatio?: string;
        durationSeconds?: number;
        model?: string;
        filter?: string;
        speed?: number;
        captionText?: string;
      };
    }) => {
      if (sendLockRef.current || isStreamingRef.current) return;
      if (!params.text.trim() && params.attachments.length === 0) return;

      sendLockRef.current = true;
      setErrorBanner(null);

      let streamConvId: number | null = activeConversationIdRef.current;
      const initialConvId = streamConvId;

      if (params.editMessageId && streamConvId !== null) {
        updateMessagesForConv(streamConvId, (prev) => {
          const idx = prev.findIndex((m) => m.id === params.editMessageId);
          return idx >= 0 ? prev.slice(0, idx) : prev;
        });
      } else if (params.editMessageId) {
        updateMessagesForConv(null, (prev) => {
          const idx = prev.findIndex((m) => m.id === params.editMessageId);
          return idx >= 0 ? prev.slice(0, idx) : prev;
        });
      }

      const reqId = generateRequestId();
      activeRequestIdRef.current = reqId;
      streamingConversationIdRef.current = streamConvId;
      setStreamingConversationId(streamConvId);
      setContinuingMessageId(null);
      setPendingUserMessage({
        text: params.text,
        attachments: params.attachments,
      });
      setIsStreaming(true);
      setStreamingText('');
      setStreamingSources([]);
      setStreamingImages([]);
      setStreamingTools([]);
      setStreamingFiles([]);

      const controller = new AbortController();
      abortRef.current = controller;
      let accumulatedText = '';
      let rafId: number | null = null;
      let handledTerminal = false;

      const flushStreamingText = () => {
        rafId = null;
        setStreamingText(accumulatedText);
      };

      const appendDedupMessage = (convTarget: number | null, msg: ChatMessage) => {
        updateMessagesForConv(convTarget, (prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
      };

      try {
        await streamChatRequest(
          {
            requestId: reqId,
            conversationId: streamConvId ?? undefined,
            message: params.text,
            tool: activeToolRef.current,
            model: selectedModelRef.current,
            intelligenceMode: intelligenceModeRef.current,
            attachments: params.attachments,
            editMessageId: params.editMessageId,
            imageOptions: params.imageOptions,
            videoOptions: params.videoOptions,
            signal: controller.signal,
          },
          {
            onRequestId: (confirmedId) => {
              activeRequestIdRef.current = confirmedId;
            },
            onConversation: (conv) => {
              const userStayedOnSameChat =
                activeConversationIdRef.current === initialConvId;
              streamConvId = conv.id;
              streamingConversationIdRef.current = conv.id;
              setStreamingConversationId(conv.id);
              if (userStayedOnSameChat) {
                activeConversationIdRef.current = conv.id;
                setActiveConversationId(conv.id);
              }
              upsertConversationCache(conv.id, { conversation: conv });
              setConversations((prev) => {
                const exists = prev.some((c) => c.id === conv.id);
                if (exists) return prev.map((c) => (c.id === conv.id ? conv : c));
                return [conv, ...prev];
              });
            },
            onUserMessage: (msg) => {
              setPendingUserMessage(null);
              appendDedupMessage(msg.conversationId ?? streamConvId, msg);
            },
            onChunk: (chunk) => {
              accumulatedText += chunk;
              if (rafId === null) {
                rafId = requestAnimationFrame(flushStreamingText);
              }
            },
            onSources: (sources) => setStreamingSources(sources),
            onImages: (images) => setStreamingImages(images),
            onToolEvent: (ev) => {
              setStreamingTools((prev) => {
                const idx = prev.findIndex(
                  (item) => item.toolName === ev.toolName && item.status === 'running'
                );
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = ev;
                  return next;
                }
                return [...prev, ev];
              });
            },
            onFileCreated: (file) => {
              if (!file?.id) return;
              setStreamingFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [...prev, file]
              );
              setWorkspaceFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
              );
            },
            onDone: ({ assistantMessage, savedFiles, newMemories }) => {
              handledTerminal = true;
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                appendDedupMessage(
                  assistantMessage.conversationId ?? streamConvId,
                  assistantMessage
                );
              }
              const safeFiles = Array.isArray(savedFiles) ? savedFiles.filter(Boolean) : [];
              if (safeFiles.length > 0) {
                setWorkspaceFiles((prev) => {
                  const existingIds = new Set(prev.map((f) => f.id));
                  const fresh = safeFiles.filter((f) => !existingIds.has(f.id));
                  return [...fresh, ...prev];
                });
                void apiFetch<{ currentPlan: PlanDefinition; stats: UsageStats }>('/api/plans')
                  .then((res) => {
                    setCurrentPlan(res.currentPlan);
                    setUsageStats(res.stats);
                  })
                  .catch(() => undefined);
              }
              const safeMemories = Array.isArray(newMemories) ? newMemories.filter(Boolean) : [];
              if (safeMemories.length > 0) {
                setMemories((prev) => [...safeMemories, ...prev]);
              }
              if (
                profileRef.current?.preferences.autoReadResponses &&
                assistantMessage?.content
              ) {
                void handleSpeakMessage(assistantMessage.id, assistantMessage.content);
              }
            },
            onAborted: ({ assistantMessage }) => {
              handledTerminal = true;
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                appendDedupMessage(
                  assistantMessage.conversationId ?? streamConvId,
                  { ...assistantMessage, isPartial: true }
                );
              }
            },
            onError: (errMsg) => {
              handledTerminal = true;
              setPendingUserMessage(null);
              if (accumulatedText.trim() && streamConvId) {
                appendDedupMessage(streamConvId, {
                  id: -Date.now(),
                  conversationId: streamConvId,
                  role: 'assistant',
                  content: accumulatedText,
                  toolUsed: activeToolRef.current,
                  attachments: [],
                  sources: [],
                  generatedImages: [],
                  isPartial: true,
                  createdAt: new Date().toISOString(),
                });
              }
              setErrorBanner(errMsg);
            },
          }
        );
      } catch (err) {
        setPendingUserMessage(null);
        const isAbort = (err as { name?: string })?.name === 'AbortError';
        if (isAbort && !handledTerminal && accumulatedText.trim() && streamConvId) {
          appendDedupMessage(streamConvId, {
            id: -Date.now(),
            conversationId: streamConvId,
            role: 'assistant',
            content: accumulatedText,
            toolUsed: activeToolRef.current,
            attachments: [],
            sources: [],
            generatedImages: [],
            isPartial: true,
            createdAt: new Date().toISOString(),
          });
        } else if (!isAbort) {
          setErrorBanner(
            err instanceof Error ? err.message : 'Erro na comunicação com a IA.'
          );
        }
      } finally {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (stopTimeoutRef.current !== null) {
          window.clearTimeout(stopTimeoutRef.current);
          stopTimeoutRef.current = null;
        }
        sendLockRef.current = false;
        activeRequestIdRef.current = null;
        streamingConversationIdRef.current = null;
        setStreamingConversationId(null);
        setContinuingMessageId(null);
        setPendingUserMessage(null);
        setIsStreaming(false);
        setStreamingText('');
        setStreamingSources([]);
        setStreamingImages([]);
        setStreamingTools([]);
        setStreamingFiles([]);
        abortRef.current = null;
      }
    },
    [handleSpeakMessage, updateMessagesForConv, upsertConversationCache]
  );

  const handleRegenerate = useCallback(
    async (assistantMessageId: number) => {
      const convId = activeConversationIdRef.current;
      if (!convId || sendLockRef.current || isStreamingRef.current) return;
      sendLockRef.current = true;
      setErrorBanner(null);

      updateMessagesForConv(convId, (prev) => {
        const idx = prev.findIndex((m) => m.id === assistantMessageId);
        return idx >= 0 ? prev.slice(0, idx) : prev;
      });

      const reqId = generateRequestId();
      activeRequestIdRef.current = reqId;
      streamingConversationIdRef.current = convId;
      setStreamingConversationId(convId);
      setContinuingMessageId(null);
      setIsStreaming(true);
      setStreamingText('');
      setStreamingSources([]);
      setStreamingImages([]);
      setStreamingTools([]);
      setStreamingFiles([]);

      const controller = new AbortController();
      abortRef.current = controller;
      let accumulated = '';
      let rafId: number | null = null;
      let handledTerminal = false;

      const flushRegenerateText = () => {
        rafId = null;
        setStreamingText(accumulated);
      };

      const appendDedup = (msg: ChatMessage) => {
        updateMessagesForConv(convId, (prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
        );
      };

      try {
        await streamChatRequest(
          {
            requestId: reqId,
            conversationId: convId,
            message: '',
            tool: activeToolRef.current,
            model: selectedModelRef.current,
            intelligenceMode: intelligenceModeRef.current,
            regenerateFromMessageId: assistantMessageId,
            signal: controller.signal,
          },
          {
            onRequestId: (confirmedId) => {
              activeRequestIdRef.current = confirmedId;
            },
            onChunk: (chunk) => {
              accumulated += chunk;
              if (rafId === null) {
                rafId = requestAnimationFrame(flushRegenerateText);
              }
            },
            onSources: (sources) => setStreamingSources(sources),
            onImages: (images) => setStreamingImages(images),
            onToolEvent: (ev) => {
              setStreamingTools((prev) => {
                const idx = prev.findIndex(
                  (item) => item.toolName === ev.toolName && item.status === 'running'
                );
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = ev;
                  return next;
                }
                return [...prev, ev];
              });
            },
            onFileCreated: (file) => {
              if (!file?.id) return;
              setStreamingFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [...prev, file]
              );
              setWorkspaceFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
              );
            },
            onDone: ({ assistantMessage, savedFiles }) => {
              handledTerminal = true;
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                appendDedup(assistantMessage);
              }
              const safeFiles = Array.isArray(savedFiles) ? savedFiles.filter(Boolean) : [];
              if (safeFiles.length > 0) {
                setWorkspaceFiles((prev) => {
                  const existingIds = new Set(prev.map((f) => f.id));
                  const fresh = safeFiles.filter((f) => !existingIds.has(f.id));
                  return [...fresh, ...prev];
                });
              }
            },
            onAborted: ({ assistantMessage }) => {
              handledTerminal = true;
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                appendDedup({ ...assistantMessage, isPartial: true });
              }
            },
            onError: (errMsg) => {
              handledTerminal = true;
              setErrorBanner(errMsg);
            },
          }
        );
      } catch (err) {
        const isAbort = (err as { name?: string })?.name === 'AbortError';
        if (isAbort && !handledTerminal && accumulated.trim()) {
          appendDedup({
            id: -Date.now(),
            conversationId: convId,
            role: 'assistant',
            content: accumulated,
            toolUsed: activeToolRef.current,
            attachments: [],
            sources: [],
            generatedImages: [],
            isPartial: true,
            createdAt: new Date().toISOString(),
          });
        } else if (!isAbort) {
          setErrorBanner(
            err instanceof Error ? err.message : 'Falha ao regenerar resposta.'
          );
        }
      } finally {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (stopTimeoutRef.current !== null) {
          window.clearTimeout(stopTimeoutRef.current);
          stopTimeoutRef.current = null;
        }
        sendLockRef.current = false;
        activeRequestIdRef.current = null;
        streamingConversationIdRef.current = null;
        setStreamingConversationId(null);
        setContinuingMessageId(null);
        setIsStreaming(false);
        setStreamingText('');
        setStreamingSources([]);
        setStreamingImages([]);
        setStreamingTools([]);
        setStreamingFiles([]);
        abortRef.current = null;
      }
    },
    [updateMessagesForConv]
  );

  const handleContinueMessage = useCallback(
    async (assistantMessageId: number) => {
      const convId = activeConversationIdRef.current;
      if (!convId || assistantMessageId <= 0 || sendLockRef.current || isStreamingRef.current) {
        return;
      }
      sendLockRef.current = true;
      setErrorBanner(null);

      const reqId = generateRequestId();
      activeRequestIdRef.current = reqId;
      streamingConversationIdRef.current = convId;
      setStreamingConversationId(convId);
      setContinuingMessageId(assistantMessageId);
      setIsStreaming(true);
      setStreamingText('');
      setStreamingSources([]);
      setStreamingImages([]);
      setStreamingTools([]);
      setStreamingFiles([]);

      const controller = new AbortController();
      abortRef.current = controller;
      let deltaText = '';
      let rafId: number | null = null;

      const flushContinuationText = () => {
        rafId = null;
        setStreamingText(deltaText);
      };

      const replaceAssistantMessage = (updated: ChatMessage) => {
        updateMessagesForConv(convId, (prev) => {
          const exists = prev.some((m) => m.id === updated.id);
          if (exists) {
            return prev.map((m) => (m.id === updated.id ? updated : m));
          }
          return [...prev, updated];
        });
      };

      try {
        await streamChatRequest(
          {
            requestId: reqId,
            conversationId: convId,
            message: '',
            tool: activeToolRef.current,
            model: selectedModelRef.current,
            intelligenceMode: intelligenceModeRef.current,
            continueFromMessageId: assistantMessageId,
            signal: controller.signal,
          },
          {
            onRequestId: (confirmedId) => {
              activeRequestIdRef.current = confirmedId;
            },
            onChunk: (chunk) => {
              deltaText += chunk;
              if (rafId === null) {
                rafId = requestAnimationFrame(flushContinuationText);
              }
            },
            onSources: (sources) => setStreamingSources(sources),
            onImages: (images) => setStreamingImages(images),
            onToolEvent: (ev) => {
              setStreamingTools((prev) => {
                const idx = prev.findIndex(
                  (item) => item.toolName === ev.toolName && item.status === 'running'
                );
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = ev;
                  return next;
                }
                return [...prev, ev];
              });
            },
            onFileCreated: (file) => {
              if (!file?.id) return;
              setStreamingFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [...prev, file]
              );
              setWorkspaceFiles((prev) =>
                prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
              );
            },
            onDone: ({ assistantMessage, savedFiles }) => {
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                replaceAssistantMessage({ ...assistantMessage, isPartial: false });
              }
              const safeFiles = Array.isArray(savedFiles) ? savedFiles.filter(Boolean) : [];
              if (safeFiles.length > 0) {
                setWorkspaceFiles((prev) => {
                  const existingIds = new Set(prev.map((f) => f.id));
                  const fresh = safeFiles.filter((f) => !existingIds.has(f.id));
                  return [...fresh, ...prev];
                });
              }
            },
            onAborted: ({ assistantMessage }) => {
              if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
              if (assistantMessage) {
                replaceAssistantMessage({ ...assistantMessage, isPartial: true });
              }
            },
            onError: (errMsg) => setErrorBanner(errMsg),
          }
        );
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setErrorBanner(
            err instanceof Error ? err.message : 'Falha ao continuar resposta.'
          );
        }
      } finally {
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (stopTimeoutRef.current !== null) {
          window.clearTimeout(stopTimeoutRef.current);
          stopTimeoutRef.current = null;
        }
        sendLockRef.current = false;
        activeRequestIdRef.current = null;
        streamingConversationIdRef.current = null;
        setStreamingConversationId(null);
        setContinuingMessageId(null);
        setIsStreaming(false);
        setStreamingText('');
        setStreamingSources([]);
        setStreamingImages([]);
        setStreamingTools([]);
        setStreamingFiles([]);
        abortRef.current = null;
      }
    },
    [updateMessagesForConv]
  );

  const handleSaveCodeToWorkspace = useCallback(async (
    filename: string,
    language: string,
    content: string
  ) => {
    const convId = activeConversationIdRef.current;
    const activeConv = conversationsRef.current.find((c) => c.id === convId);
    const res = await apiFetch<{ file: WorkspaceFile }>('/api/files', {
      method: 'POST',
      body: JSON.stringify({
        filename,
        language,
        content,
        projectName: activeConv?.title || 'Projeto Principal',
        conversationId: convId ?? undefined,
      }),
    });
    setWorkspaceFiles((prev) => [res.file, ...prev]);
  }, []);

  const handleOpenTools = useCallback(() => setToolsOpen(true), []);
  const handleOpenWorkspace = useCallback(() => setActiveView('workspace'), []);
  const handleOpenWorkspaceFileInStudio = useCallback((file: WorkspaceFile) => {
    setStudioTargetFileId(file.id);
    setActiveView('studio');
  }, []);
  const handleOpenCodeInStudio = useCallback(async (file: {
    fileId?: number;
    filename: string;
    language: string;
    content: string;
  }) => {
    if (file.fileId) {
      setStudioTargetFileId(file.fileId);
      setActiveView('studio');
      return;
    }
    const convId = activeConversationIdRef.current;
    const activeConv = conversationsRef.current.find((c) => c.id === convId);
    const res = await apiFetch<{ file: WorkspaceFile }>('/api/files', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.filename,
        language: file.language || 'text',
        content: file.content,
        projectName: activeConv?.title || 'Projeto Principal',
        conversationId: convId ?? undefined,
      }),
    });
    if (!res?.file) return;
    setWorkspaceFiles((prev) =>
      prev.some((f) => f.id === res.file.id) ? prev : [res.file, ...prev]
    );
    setStudioTargetFileId(res.file.id);
    setActiveView('studio');
  }, []);
  const handleStopStreaming = useCallback(() => {
    const reqId = activeRequestIdRef.current;
    const convId = streamingConversationIdRef.current ?? activeConversationIdRef.current;
    const ctrl = abortRef.current;
    if (reqId || convId) {
      void cancelChatRequest({ requestId: reqId, conversationId: convId });
      if (stopTimeoutRef.current !== null) {
        window.clearTimeout(stopTimeoutRef.current);
      }
      stopTimeoutRef.current = window.setTimeout(() => {
        if (abortRef.current === ctrl && ctrl && !ctrl.signal.aborted) {
          ctrl.abort();
        }
      }, 1200);
    } else {
      ctrl?.abort();
    }
  }, []);
  const handleDismissError = useCallback(() => setErrorBanner(null), []);
  const handleOpenSidebar = useCallback(() => setSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);
  const handleCloseChatSearch = useCallback(() => setChatSearchOpen(false), []);
  const handleSelectSidebarView = useCallback((v: AppView) => {
    if (v === 'automation') setAutomationInitialTab('automation');
    setActiveView(v);
  }, []);
  const handleSelectSidebarConv = useCallback((id: number) => {
    void selectConversation(id);
  }, [selectConversation]);
  const handleRequestDeleteConv = useCallback((conv: Conversation) => {
    setDeleteConfirmConv(conv);
  }, []);
  const handleOpenImagesModal = useCallback(() => setImagesModalOpen(true), []);
  const handleOpenPersonalizeModal = useCallback(() => setPersonalizeModalOpen(true), []);
  const handleOpenProjectsModal = useCallback(() => setProjectsModalOpen(true), []);
  const handleOpenRemoteModal = useCallback(() => setRemoteControlModalOpen(true), []);
  const handleOpenAllConvsModal = useCallback(() => setAllConversationsModalOpen(true), []);

  const handleTranscribeAudio = useCallback(async (audioBase64: string, mimeType: string) => {
    const res = await apiFetch<{ text: string }>('/api/audio/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType }),
    });
    return res.text;
  }, []);

  const handleExportConversation = useCallback(async (format: 'pdf' | 'docx') => {
    const convId = activeConversationIdRef.current;
    if (!convId) return;
    const conv = conversationsRef.current.find((c) => c.id === convId);
    setExportingFormat(format);
    try {
      await exportConversationFile(convId, format, conv?.title);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : `Não foi possível exportar em ${format.toUpperCase()}.`
      );
    } finally {
      setExportingFormat(null);
    }
  }, []);

  const handleOpenCanvas = useCallback(
    (payload: { title: string; content: string; messageId: number }) => {
      triggerHaptic(6);
      setCanvasDoc({
        open: true,
        title: payload.title || 'Documento Canvas',
        content: payload.content,
      });
    },
    []
  );

  const handleSaveCanvasToWorkspace = useCallback(async (title: string, content: string) => {
    const convId = activeConversationIdRef.current;
    const activeConv = conversationsRef.current.find((c) => c.id === convId);
    const safeSlug = title
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42);
    const filename = `${safeSlug || 'canvas_kash'}.md`;
    const res = await apiFetch<{ file: WorkspaceFile }>('/api/files', {
      method: 'POST',
      body: JSON.stringify({
        filename,
        language: 'markdown',
        content,
        projectName: activeConv?.title || 'Projeto Principal',
        conversationId: convId ?? undefined,
      }),
    });
    if (res?.file) {
      setWorkspaceFiles((prev) =>
        prev.some((f) => f.id === res.file.id) ? prev : [res.file, ...prev]
      );
    }
  }, []);

  const handleExportCanvasFile = useCallback(
    async (title: string, content: string, format: 'pdf' | 'docx') => {
      await exportCustomDocument({ title, content, format });
    },
    []
  );

  useEffect(() => {
    const root = document.documentElement;
    const surface = profile?.preferences?.surfaceTheme || 'carbon-black';
    const accent = profile?.preferences?.accentColor || 'emerald';
    root.dataset.kashSurface = surface;
    root.dataset.kashAccent = accent;
  }, [profile?.preferences?.surfaceTheme, profile?.preferences?.accentColor]);

  const handleSaveProfile = async (patch: {
    displayName?: string;
    avatarUrl?: string;
    preferences?: Partial<UserPreferences>;
  }) => {
    if (patch.preferences || patch.displayName !== undefined || patch.avatarUrl !== undefined) {
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
              ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
              preferences: patch.preferences
                ? { ...prev.preferences, ...patch.preferences }
                : prev.preferences,
            }
          : prev
      );
    }
    const res = await apiFetch<{ user: UserProfile }>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setProfile(res.user);
    if (res.user.preferences.defaultModel) {
      setSelectedModel(res.user.preferences.defaultModel);
    }
  };

  const existingProjects = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      if (p.name?.trim()) set.add(p.name.trim());
    }
    for (const c of conversations) {
      if (c.projectName?.trim()) set.add(c.projectName.trim());
    }
    for (const f of workspaceFiles) {
      if (f.projectName?.trim()) set.add(f.projectName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [projects, conversations, workspaceFiles]);

  const modelCategoryTabs = useMemo(
    () => [
      { key: 'geral', label: 'Inteligência geral' },
      { key: 'raciocinio', label: 'Raciocínio' },
      { key: 'programacao', label: 'Programação' },
      { key: 'multimodal', label: 'Modelos multimodais' },
    ],
    []
  );

  const headerModelOptions = useMemo(() => {
    const categoryLabels: Record<string, string> = {
      geral: 'Inteligência geral',
      raciocinio: 'Raciocínio',
      programacao: 'Programação',
      multimodal: 'Modelos multimodais',
    };
    return models.map((m) => {
      const planTag =
        m.requiredPlan === 'ultra'
          ? ' · ULTRA'
          : m.requiredPlan === 'pro'
          ? ' · PRO'
          : '';
      const catKey = m.category || (m.tier === 'raciocinio' ? 'raciocinio' : 'geral');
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
  }, [models]);

  if (showDownloadPage) {
    return (
      <MotionConfig reducedMotion="user">
        <AppStoreDownloadPage
          onOpenApp={() => {
            setShowDownloadPage(false);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
        <OfflineIndicator />
      </MotionConfig>
    );
  }

  if (shareTokenFromUrl) {
    return (
      <MotionConfig reducedMotion="user">
        <SharedConversationViewer token={shareTokenFromUrl} />
        <OfflineIndicator />
      </MotionConfig>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] bg-[#06070a] flex flex-col items-center justify-center gap-3.5 px-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center font-extrabold text-lg text-white shadow-lg shadow-blue-600/25">
          K
        </div>
        <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
        <p className="text-xs text-slate-400">Conectando ao KASH IA...</p>
      </div>
    );
  }

  if (!firebaseUser && !customSessionActive) {
    return (
      <MotionConfig reducedMotion="user">
        <PWAUpdateToast />
        <AuthScreen
          onCustomAuthSuccess={handleCustomAuthSuccess}
          initialError={initialAuthError}
        />
        <PWAInstallBanner />
        <OfflineIndicator />
      </MotionConfig>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-[100dvh] bg-[#06070a] flex flex-col items-center justify-center gap-4 px-6 text-center text-slate-300">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center font-extrabold text-lg text-white shadow-lg shadow-blue-600/25">
          K
        </div>
        {profileBootError ? (
          <div className="w-full max-w-sm rounded-3xl kash-glass-panel p-5 space-y-3">
            <p className="text-sm font-semibold text-white">Não foi possível abrir sua conta</p>
            <p className="text-xs text-slate-400 leading-relaxed">{profileBootError}</p>
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => void bootstrapUserData()}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-white text-[#06070a] text-xs font-semibold hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileBootError(null);
                  setSessionToken(null);
                  customSessionActiveRef.current = false;
                  setCustomSessionActive(false);
                  void logoutSession();
                  void signOut(auth).catch(() => undefined);
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/[0.06] text-slate-200 text-xs font-medium hover:bg-white/[0.1] transition-colors cursor-pointer"
              >
                Voltar ao login
              </button>
            </div>
          </div>
        ) : (
          <>
            <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            <p className="text-sm text-slate-300">Preparando seu ambiente Kash IA...</p>
          </>
        )}
      </div>
    );
  }

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) || null;

  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
    >
      <div
        onTouchStart={(e) => {
          if (sidebarOpen || e.touches.length !== 1) return;
          const t = e.touches[0];
          if (t && t.clientX <= 28) {
            edgeSwipeStartRef.current = { x: t.clientX, y: t.clientY };
          }
        }}
        onTouchEnd={(e) => {
          const start = edgeSwipeStartRef.current;
          edgeSwipeStartRef.current = null;
          if (!start || sidebarOpen) return;
          const t = e.changedTouches[0];
          if (!t) return;
          const dx = t.clientX - start.x;
          const dy = Math.abs(t.clientY - start.y);
          if (dx > 52 && dx > dy * 1.4) {
            triggerHaptic(6);
            setSidebarOpen(true);
          }
        }}
        className="h-[100dvh] w-full bg-[var(--kash-bg)] text-slate-100 flex overflow-hidden transition-colors duration-200"
      >
        <Sidebar
          open={sidebarOpen}
          onClose={handleCloseSidebar}
          activeView={activeView}
          onSelectView={handleSelectSidebarView}
          unreadNotificationsCount={unreadNotifications}
          conversations={conversations}
          activeConversationId={activeConversationId}
          onSelectConversation={handleSelectSidebarConv}
          onNewConversation={handleNewConversation}
          onRenameConversation={handleRenameConversation}
          onTogglePinConversation={handleTogglePinConversation}
          onToggleArchiveConversation={handleToggleArchiveConversation}
          onRequestDeleteConversation={handleRequestDeleteConv}
          onOpenImages={handleOpenImagesModal}
          onOpenPersonalize={handleOpenPersonalizeModal}
          onOpenProjects={handleOpenProjectsModal}
          onOpenRemoteControl={handleOpenRemoteModal}
          onOpenExplore={handleOpenTools}
          onOpenAllConversations={handleOpenAllConvsModal}
          profile={profile}
        />

        {/* Main Content Stage */}
        <div className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {/* Ambient Light Backdrop (subtle out-of-the-box depth for Liquid Glass even when chatWallpaper is 'none') */}
          {(!profile.preferences.chatWallpaper ||
            profile.preferences.chatWallpaper === 'none' ||
            activeView !== 'chat') && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 z-0 ${
                profile.preferences.accentColor === 'violet'
                  ? 'bg-[radial-gradient(ellipse_at_18%_12%,rgba(139,92,246,0.16),transparent_48%),radial-gradient(ellipse_at_84%_88%,rgba(168,85,247,0.11),transparent_52%)]'
                  : profile.preferences.accentColor === 'electric'
                  ? 'bg-[radial-gradient(ellipse_at_18%_12%,rgba(59,130,246,0.16),transparent_48%),radial-gradient(ellipse_at_84%_88%,rgba(14,165,233,0.11),transparent_52%)]'
                  : profile.preferences.accentColor === 'white' ||
                    profile.preferences.accentColor === 'carbon'
                  ? 'bg-[radial-gradient(ellipse_at_18%_12%,rgba(255,255,255,0.08),transparent_46%),radial-gradient(ellipse_at_84%_88%,rgba(148,163,184,0.06),transparent_52%)]'
                  : 'bg-[radial-gradient(ellipse_at_18%_12%,rgba(16,185,129,0.15),transparent_48%),radial-gradient(ellipse_at_84%_88%,rgba(20,184,166,0.10),transparent_52%)]'
              }`}
            />
          )}

          {/* Optional Softly Blurred Chat Wallpaper (maintains high text contrast + feeds frosted glass pills) */}
          {activeView === 'chat' &&
            profile.preferences.chatWallpaper &&
            profile.preferences.chatWallpaper !== 'none' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
              >
                {profile.preferences.chatWallpaper === 'custom' &&
                profile.preferences.chatWallpaperImage ? (
                  <img
                    src={profile.preferences.chatWallpaperImage}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover scale-110 blur-2xl opacity-55"
                  />
                ) : (
                  <div
                    className={`w-full h-full scale-110 blur-xl opacity-85 ${
                      profile.preferences.chatWallpaper === 'aurora'
                        ? 'bg-[radial-gradient(circle_at_18%_22%,rgba(16,185,129,0.34),transparent_50%),radial-gradient(circle_at_82%_26%,rgba(59,130,246,0.3),transparent_52%),radial-gradient(circle_at_50%_84%,rgba(139,92,246,0.24),transparent_55%)]'
                        : profile.preferences.chatWallpaper === 'midnight'
                        ? 'bg-[radial-gradient(circle_at_25%_20%,rgba(37,99,235,0.38),transparent_54%),radial-gradient(circle_at_80%_78%,rgba(14,165,233,0.24),transparent_52%)]'
                        : profile.preferences.chatWallpaper === 'violet-mist'
                        ? 'bg-[radial-gradient(circle_at_24%_24%,rgba(139,92,246,0.38),transparent_52%),radial-gradient(circle_at_80%_74%,rgba(236,72,153,0.22),transparent_54%)]'
                        : profile.preferences.chatWallpaper === 'emerald-mist'
                        ? 'bg-[radial-gradient(circle_at_22%_20%,rgba(16,185,129,0.36),transparent_52%),radial-gradient(circle_at_78%_76%,rgba(20,184,166,0.26),transparent_52%)]'
                        : 'bg-[radial-gradient(circle_at_20%_25%,rgba(14,165,233,0.34),transparent_52%),radial-gradient(circle_at_82%_75%,rgba(99,102,241,0.28),transparent_52%)]'
                    }`}
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-b from-black/38 via-black/48 to-black/68" />
              </div>
            )}

          {/* Top Navigation Bar (floating matte iPhone capsules in Chat view; solid bar on secondary views) */}
          <header
            className={`${
              activeView === 'chat'
                ? 'absolute top-0 inset-x-0 z-30 bg-gradient-to-b from-[var(--kash-bg)] via-[var(--kash-bg)]/88 to-transparent pt-[max(0.625rem,env(safe-area-inset-top))] pb-3 pointer-events-none'
                : 'relative z-20 kash-liquid-header pt-safe'
            } min-h-[58px] px-3.5 sm:px-5 flex items-center justify-between gap-2.5 shrink-0`}
          >
            <div
              className={`flex items-center gap-2.5 min-w-0 ${
                activeView === 'chat' ? 'pointer-events-auto' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(6);
                  handleOpenSidebar();
                }}
                aria-label="Abrir menu lateral"
                className="kash-ios-pill min-h-[42px] min-w-[42px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-full text-slate-100 hover:text-white active:scale-90 cursor-pointer shrink-0"
              >
                <Menu className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>

              {activeView === 'chat' ? (
                <div className="min-w-0 max-w-[228px] sm:max-w-[270px]">
                  <GlassSelect
                    ariaLabel="Modelo de IA"
                    value={selectedModel}
                    options={headerModelOptions}
                    categoryTabs={modelCategoryTabs}
                    onChange={setSelectedModel}
                    align="left"
                    transparent
                    menuWidthClass="w-[356px]"
                    triggerClassName="w-full min-h-[42px] sm:min-h-[40px]"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(6);
                      setActiveView('chat');
                    }}
                    aria-label="Voltar para o chat"
                    className="kash-ios-pill sm:hidden min-h-[40px] px-3 rounded-full text-slate-100 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Chat</span>
                  </button>
                  <span className="font-display text-sm sm:text-base font-semibold text-white truncate drop-shadow-[0_1px_8px_rgba(0,0,0,0.45)]">
                    {activeView === 'studio'
                      ? 'KASH Studio'
                      : activeView === 'edits'
                      ? 'KASH Edits'
                      : activeView === 'projects'
                      ? 'KASH Workspace & Cloud'
                      : activeView === 'agents'
                      ? 'KASH Agents'
                      : activeView === 'memories'
                      ? 'KASH Memory'
                      : activeView === 'workspace'
                      ? 'Biblioteca'
                      : activeView === 'automation'
                      ? 'Automação & Connect'
                      : activeView === 'marketplace'
                      ? 'KASH Marketplace'
                      : activeView === 'premium'
                      ? 'KASH Premium'
                      : 'Ajustes'}
                  </span>
                </div>
              )}
            </div>

            <div
              className={`flex items-center gap-1.5 sm:gap-2 shrink-0 ${
                activeView === 'chat' ? 'pointer-events-auto' : ''
              }`}
            >
              {activeView !== 'chat' && (
                <>
                  <PWAInstallButton />

                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    type="button"
                    onClick={() => {
                      setAutomationInitialTab('notifications');
                      setActiveView('automation');
                    }}
                    aria-label="Abrir lembretes e notificações"
                    className="kash-ios-pill flex relative min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] px-2.5 rounded-full text-slate-100 hover:text-white items-center justify-center gap-1 cursor-pointer"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadNotifications > 0 && (
                      <span className="text-[11px] font-bold text-blue-300 tabular-nums">
                        {unreadNotifications}
                      </span>
                    )}
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      setVoiceModalOpen(true);
                    }}
                    aria-label="Abrir conversa por voz"
                    className="kash-ios-pill min-h-[44px] min-w-[44px] sm:min-h-[40px] px-2.5 min-[410px]:px-3 sm:px-3.5 rounded-full text-slate-100 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <AudioLines className="w-4 h-4 text-slate-100 shrink-0" />
                    <span className="hidden min-[410px]:inline">Voz</span>
                  </motion.button>
                </>
              )}

              {activeView === 'chat' && (
                <div>
                  <ConversationMenu
                    conversation={activeConversation}
                    transparent
                    exportingFormat={exportingFormat}
                    onNewConversation={handleNewConversation}
                    onOpenVoice={() => {
                      triggerHaptic(8);
                      setVoiceModalOpen(true);
                    }}
                    onShare={() => activeConversation && setShareModalConv(activeConversation)}
                    onExportPdf={() => void handleExportConversation('pdf')}
                    onExportDocx={() => void handleExportConversation('docx')}
                    onTogglePin={() => {
                      if (activeConversation) {
                        void handleTogglePinConversation(
                          activeConversation.id,
                          !activeConversation.pinned
                        );
                      }
                    }}
                    onToggleLock={() => {
                      if (activeConversation) {
                        handleRequestToggleLock(activeConversation);
                      }
                    }}
                    onAddToProject={() =>
                      activeConversation && setProjectModalConv(activeConversation)
                    }
                    onViewAttachments={() =>
                      activeConversation && setAttachmentsModalConv(activeConversation)
                    }
                    onSearchInChat={() => setChatSearchOpen(true)}
                    onAddToHomeScreen={() => {
                      setShortcutModalConv(activeConversation);
                      setShortcutModalOpen(true);
                    }}
                    onToggleArchive={() => {
                      if (activeConversation) {
                        void handleToggleArchiveConversation(
                          activeConversation.id,
                          !activeConversation.archived
                        );
                      }
                    }}
                    onRequestDelete={() =>
                      activeConversation && setDeleteConfirmConv(activeConversation)
                    }
                  />
                </div>
              )}
            </div>
          </header>

          <PWAUpdateToast />

          {/* Smooth Cross-Fade View Transitions */}
          <AnimatePresence mode="wait">
            {activeView === 'chat' && (
              <motion.div
                key="view-chat"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="relative z-10 flex-1 flex flex-col overflow-hidden"
              >
                <ChatStage
                  userName={profile.displayName}
                  accentColor={profile.preferences.accentColor}
                  activeConversationId={activeConversationId}
                  messages={messages}
                  pendingUserMessage={
                    isStreaming && streamingConversationId === activeConversationId
                      ? pendingUserMessage
                      : null
                  }
                  loadingMessages={loadingMessages}
                  hasMoreMessages={hasMoreMessages}
                  loadingOlderMessages={loadingOlderMessages}
                  onLoadOlderMessages={loadOlderMessages}
                  workspaceFiles={workspaceFiles}
                  isStreaming={isStreaming && streamingConversationId === activeConversationId}
                  continuingMessageId={
                    isStreaming && streamingConversationId === activeConversationId
                      ? continuingMessageId
                      : null
                  }
                  streamingText={streamingText}
                  streamingSources={streamingSources}
                  streamingImages={streamingImages}
                  streamingTools={streamingTools}
                  streamingFiles={streamingFiles}
                  activeTool={activeTool}
                  onChangeTool={setActiveTool}
                  intelligenceMode={intelligenceMode}
                  onChangeIntelligenceMode={handleChangeIntelligenceMode}
                  onOpenTools={handleOpenTools}
                  onSendMessage={handleSendMessage}
                  onRegenerate={handleRegenerate}
                  onContinueMessage={handleContinueMessage}
                  onStopStreaming={handleStopStreaming}
                  onSpeakMessage={handleSpeakMessage}
                  onStopSpeaking={handleStopSpeaking}
                  speakingMessageId={speakingMessageId}
                  loadingTtsId={loadingTtsId}
                  onSaveCodeToWorkspace={handleSaveCodeToWorkspace}
                  onOpenWorkspace={handleOpenWorkspace}
                  onOpenInStudio={handleOpenCodeInStudio}
                  onOpenCanvas={handleOpenCanvas}
                  onTranscribeAudio={handleTranscribeAudio}
                  errorBanner={errorBanner}
                  onDismissError={handleDismissError}
                  onOpenPremium={() => setActiveView('premium')}
                  chatSearchOpen={chatSearchOpen}
                  onCloseChatSearch={handleCloseChatSearch}
                  initialDraftText={sharedDraftText}
                  onClearInitialDraft={handleClearSharedDraft}
                />
              </motion.div>
            )}

            {activeView === 'studio' && (
              <motion.div
                key="view-studio"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[#050609]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <StudioView
                    files={workspaceFiles}
                    models={models}
                    selectedModel={selectedModel}
                    initialFileId={studioTargetFileId}
                    onEnsureFileContent={ensureWorkspaceFileContent}
                    onCreateFile={async (payload) => {
                      const res = await apiFetch<{ file: WorkspaceFile }>('/api/files', {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                      setWorkspaceFiles((prev) => [res.file, ...prev]);
                      return res.file;
                    }}
                    onUpdateFile={async (id, patch) => {
                      const res = await apiFetch<{ file: WorkspaceFile }>(`/api/files/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify(patch),
                      });
                      setWorkspaceFiles((prev) => prev.map((f) => (f.id === id ? res.file : f)));
                    }}
                    onDeleteFile={async (id) => {
                      await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
                      setWorkspaceFiles((prev) => prev.filter((f) => f.id !== id));
                    }}
                    onFileGenerated={(file) => {
                      setWorkspaceFiles((prev) =>
                        prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
                      );
                    }}
                    onFilesBatchCreated={(createdFiles) => {
                      setWorkspaceFiles((prev) => {
                        const byId = new Map<number, WorkspaceFile>();
                        for (const f of createdFiles) byId.set(f.id, f);
                        const kept = prev.filter((f) => !byId.has(f.id));
                        return [...createdFiles, ...kept];
                      });
                    }}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'edits' && (
              <motion.div
                key="view-edits"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[#050609]">
                      <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                    </div>
                  }
                >
                  <KashEditsView
                    models={models}
                    onMediaCreated={() => {
                      void refreshFiles();
                      void apiFetch<{ currentPlan: PlanDefinition; stats: UsageStats }>('/api/plans')
                        .then((res) => {
                          setCurrentPlan(res.currentPlan);
                          setUsageStats(res.stats);
                        })
                        .catch(() => undefined);
                    }}
                    onOpenPremium={() => setActiveView('premium')}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'projects' && (
              <motion.div
                key="view-projects"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[#050609]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <WorkspaceHubView
                    projects={projects}
                    files={workspaceFiles}
                    usageStats={usageStats}
                    storageLimitMb={currentPlan?.storageLimitMb ?? 50}
                    onRefreshProjects={refreshProjects}
                    onRefreshFiles={refreshFiles}
                    onOpenProjectInChat={handleCreateConversationInProject}
                    onOpenStudio={() => setActiveView('studio')}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'agents' && (
              <motion.div
                key="view-agents"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <AgentsView
                    models={models}
                    onFileCreated={(file) => {
                      setWorkspaceFiles((prev) =>
                        prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
                      );
                    }}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'memories' && (
              <motion.div
                key="view-memories"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <MemoryView
                    memories={memories}
                    loading={loadingMemories}
                    projectNames={existingProjects}
                    onCreate={async (content, category, projectName) => {
                      const res = await apiFetch<{ memory: MemoryItem }>('/api/memories', {
                        method: 'POST',
                        body: JSON.stringify({ content, category, projectName }),
                      });
                      setMemories((prev) => [res.memory, ...prev]);
                    }}
                    onUpdate={async (id, patch) => {
                      const res = await apiFetch<{ memory: MemoryItem }>(`/api/memories/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify(patch),
                      });
                      setMemories((prev) => prev.map((m) => (m.id === id ? res.memory : m)));
                    }}
                    onDelete={async (id) => {
                      await apiFetch(`/api/memories/${id}`, { method: 'DELETE' });
                      setMemories((prev) => prev.filter((m) => m.id !== id));
                    }}
                    onClearAll={async () => {
                      setLoadingMemories(true);
                      try {
                        await apiFetch('/api/memories', { method: 'DELETE' });
                        setMemories([]);
                      } finally {
                        setLoadingMemories(false);
                      }
                    }}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'workspace' && (
              <motion.div
                key="view-workspace"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <WorkspaceView
                    files={workspaceFiles}
                    loading={loadingFiles}
                    onEnsureFileContent={ensureWorkspaceFileContent}
                    onCreateFile={async (payload) => {
                      const res = await apiFetch<{ file: WorkspaceFile }>('/api/files', {
                        method: 'POST',
                        body: JSON.stringify(payload),
                      });
                      setWorkspaceFiles((prev) => [res.file, ...prev]);
                      return res.file;
                    }}
                    onUpdateFile={async (id, patch) => {
                      const res = await apiFetch<{ file: WorkspaceFile }>(`/api/files/${id}`, {
                        method: 'PATCH',
                        body: JSON.stringify(patch),
                      });
                      setWorkspaceFiles((prev) => prev.map((f) => (f.id === id ? res.file : f)));
                    }}
                    onDeleteFile={async (id) => {
                      setLoadingFiles(true);
                      try {
                        await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
                        setWorkspaceFiles((prev) => prev.filter((f) => f.id !== id));
                      } finally {
                        setLoadingFiles(false);
                      }
                    }}
                    onFileGenerated={(file) => {
                      setWorkspaceFiles((prev) =>
                        prev.some((f) => f.id === file.id) ? prev : [file, ...prev]
                      );
                    }}
                    onOpenInStudio={handleOpenWorkspaceFileInStudio}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'automation' && (
              <motion.div
                key="view-automation"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <AutomationConnectView
                    initialTab={automationInitialTab}
                    models={models}
                    projects={projects}
                    onNotificationsChanged={(unread) => setUnreadNotifications(unread)}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'marketplace' && (
              <motion.div
                key="view-marketplace"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <MarketplaceView
                    currentUserId={profile.id}
                    onInstalledItem={async (kind) => {
                      if (kind === 'memory') await refreshMemories();
                    }}
                    onOpenAgents={() => setActiveView('agents')}
                    onOpenAutomations={() => {
                      setAutomationInitialTab('automation');
                      setActiveView('automation');
                    }}
                    onOpenConnect={() => {
                      setAutomationInitialTab('connect');
                      setActiveView('automation');
                    }}
                    onOpenMemories={() => setActiveView('memories')}
                  />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'premium' && (
              <motion.div
                key="view-premium"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <PremiumView onPlanUpdated={handlePlanUpdated} />
                </Suspense>
              </motion.div>
            )}

            {activeView === 'settings' && (
              <motion.div
                key="view-settings"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.13, ease: [0.16, 1, 0.3, 1] }}
                style={{ willChange: 'transform, opacity' }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                <Suspense
                  fallback={
                    <div className="flex-1 flex items-center justify-center bg-[var(--kash-bg)]">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                    </div>
                  }
                >
                  <SettingsView
                    profile={profile}
                    models={models}
                    onSaveProfile={handleSaveProfile}
                    onPasswordUpdated={(token, updatedUser) => {
                      setSessionToken(token);
                      setProfile(updatedUser);
                    }}
                    onOpenMemories={() => setActiveView('memories')}
                    onFilesChanged={refreshFiles}
                    onClearAllConversations={async () => {
                      await apiFetch('/api/conversations', { method: 'DELETE' });
                      conversationCacheRef.current.clear();
                      setConversations([]);
                      setActiveConversationId(null);
                      activeConversationIdRef.current = null;
                      messagesRef.current = [];
                      setMessages([]);
                    }}
                    onSignOut={async () => {
                      handleStopSpeaking();
                      abortRef.current?.abort();
                      loadConvAbortRef.current?.abort();
                      conversationCacheRef.current.clear();
                      customSessionActiveRef.current = false;
                      setCustomSessionActive(false);
                      setProfile(null);
                      setModels([
                        {
                          id: 'gemini-4-hydrogen',
                          label: 'Gemini 4 Flash (Equilibrado)',
                          description:
                            'Versão Gemini 4 mais recente — equilíbrio ideal de inteligência, busca web e multimodal.',
                          supportsSearch: true,
                          supportsMultimodal: true,
                          tier: 'padrao',
                        },
                      ]);
                      setSelectedModel('gemini-4-hydrogen');
                      setConversations([]);
                      setActiveConversationId(null);
                      activeConversationIdRef.current = null;
                      messagesRef.current = [];
                      setMessages([]);
                      setMemories([]);
                      setWorkspaceFiles([]);
                      setProjects([]);
                      setCurrentPlan(null);
                      setUsageStats(null);
                      setUnreadNotifications(0);
                      await Promise.all([
                        logoutSession(),
                        signOut(auth).catch(() => undefined),
                      ]);
                    }}
                  />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {activeView === 'chat' && canvasDoc?.open && (
            <Suspense fallback={null}>
              <CanvasSidePanel
                title={canvasDoc.title}
                content={canvasDoc.content}
                modelId={selectedModel}
                accentColor={profile.preferences.accentColor}
                onChangeTitle={(next) =>
                  setCanvasDoc((prev) => (prev ? { ...prev, title: next } : prev))
                }
                onChangeContent={(next) =>
                  setCanvasDoc((prev) => (prev ? { ...prev, content: next } : prev))
                }
                onClose={() => setCanvasDoc(null)}
                onSaveToWorkspace={handleSaveCanvasToWorkspace}
                onExportFile={handleExportCanvasFile}
              />
            </Suspense>
          )}
        </AnimatePresence>

        <ToolsSheet
          open={toolsOpen}
          activeTool={activeTool}
          onSelectTool={(tool) => setActiveTool(tool)}
          onOpenStudio={() => setActiveView('studio')}
          onOpenEdits={() => setActiveView('edits')}
          onClose={() => setToolsOpen(false)}
        />

        {voiceModalOpen && (
          <Suspense fallback={null}>
            <VoiceConversationModal
              open={voiceModalOpen}
              onClose={() => setVoiceModalOpen(false)}
              conversationId={activeConversationId ?? undefined}
              model={selectedModel}
              voiceName={profile.preferences.voiceName}
              speechRate={profile.preferences.speechRate}
              responseLanguage={profile.preferences.responseLanguage}
              onChangeVoice={(voiceName) =>
                void handleSaveProfile({ preferences: { voiceName } })
              }
              onConversationCreated={(conv) => {
                setActiveConversationId(conv.id);
                setConversations((prev) =>
                  prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]
                );
              }}
              onTurnCompleted={(userMsg, assistantMsg) => {
                setMessages((prev) => [
                  ...prev,
                  ...(userMsg ? [userMsg] : []),
                  assistantMsg,
                ]);
              }}
            />
          </Suspense>
        )}
        <PWAInstallBanner />
        <OfflineIndicator />

        {/* Conversation Menu & Sidebar Modals */}
        <ShareConversationModal
          open={Boolean(shareModalConv)}
          onClose={() => setShareModalConv(null)}
          conversation={shareModalConv}
        />

        <LockAuthModal
          open={lockModalState.open}
          mode={lockModalState.mode}
          conversation={lockModalState.conversation}
          profile={profile}
          onClose={() =>
            setLockModalState((prev) => ({ ...prev, open: false }))
          }
          onVerified={handleLockVerified}
        />

        <ProjectAssignModal
          open={Boolean(projectModalConv)}
          onClose={() => setProjectModalConv(null)}
          conversation={projectModalConv}
          existingProjects={existingProjects}
          onSaveProject={handleAssignProjectConversation}
        />

        <ConversationAttachmentsModal
          open={Boolean(attachmentsModalConv)}
          onClose={() => setAttachmentsModalConv(null)}
          conversation={attachmentsModalConv}
        />

        <AddShortcutModal
          open={shortcutModalOpen}
          onClose={() => setShortcutModalOpen(false)}
          conversation={shortcutModalConv}
        />

        <DeleteConfirmModal
          open={Boolean(deleteConfirmConv)}
          conversation={deleteConfirmConv}
          onClose={() => setDeleteConfirmConv(null)}
          onConfirm={async () => {
            if (deleteConfirmConv) {
              await handleDeleteConversation(deleteConfirmConv.id);
            }
          }}
        />

        <ImagesGalleryModal
          open={imagesModalOpen}
          onClose={() => setImagesModalOpen(false)}
          onOpenConversation={(id) => {
            setActiveView('chat');
            void selectConversation(id);
          }}
          onStartImageGen={() => {
            handleNewConversation();
            setActiveTool('image_generation');
            setActiveView('chat');
          }}
        />

        <ProjectsHubModal
          open={projectsModalOpen}
          onClose={() => setProjectsModalOpen(false)}
          conversations={conversations}
          workspaceFiles={workspaceFiles}
          onSelectConversation={(id) => {
            setActiveView('chat');
            void selectConversation(id);
          }}
          onCreateConversationInProject={handleCreateConversationInProject}
          onAssignConversationProject={handleAssignProjectConversation}
        />

        <PersonalizeModal
          open={personalizeModalOpen}
          onClose={() => setPersonalizeModalOpen(false)}
          profile={profile}
          onSavePreferences={(prefs) => handleSaveProfile({ preferences: prefs })}
          onOpenMemories={() => setActiveView('memories')}
        />

        <RemoteControlModal
          open={remoteControlModalOpen}
          onClose={() => setRemoteControlModalOpen(false)}
          activeConversationId={activeConversationId}
        />

        <AllConversationsModal
          open={allConversationsModalOpen}
          onClose={() => setAllConversationsModalOpen(false)}
          conversations={conversations}
          activeConversationId={activeConversationId}
          onSelectConversation={(id) => {
            setActiveView('chat');
            void selectConversation(id);
          }}
          onToggleArchive={handleToggleArchiveConversation}
          onTogglePin={handleTogglePinConversation}
          onRequestDelete={(conv) => setDeleteConfirmConv(conv)}
        />
      </div>
    </MotionConfig>
  );
}
