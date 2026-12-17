import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  AudioLines,
  BookOpen,
  Calculator,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileSearch,
  FileText,
  FileUp,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Languages,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Play,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Table2,
  Terminal,
  Video,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { ImageLightboxModal, type LightboxImageItem } from './ImageLightboxModal.tsx';
import {
  INTELLIGENCE_MODES,
  KASH_TOOLS,
  type ChatMessage,
  type IntelligenceMode,
  type KashAccentColor,
  type MessageAttachment,
  type ToolEvent,
  type ToolId,
  type WorkspaceFile,
} from '../types/kash.ts';
import { downloadWorkspaceFileFromServer, resolveApiUrl } from '../lib/api.ts';
import { triggerHaptic } from '../lib/haptics.ts';

interface ChatStageProps {
  userName: string;
  accentColor: KashAccentColor;
  activeConversationId?: number | null;
  messages: ChatMessage[];
  pendingUserMessage: {
    text: string;
    attachments: MessageAttachment[];
  } | null;
  loadingMessages: boolean;
  hasMoreMessages?: boolean;
  loadingOlderMessages?: boolean;
  onLoadOlderMessages?: () => Promise<void>;
  workspaceFiles?: WorkspaceFile[];
  isStreaming: boolean;
  continuingMessageId?: number | null;
  streamingText: string;
  streamingSources: Array<{ title: string; uri: string }>;
  streamingImages: string[];
  streamingTools?: ToolEvent[];
  streamingFiles?: WorkspaceFile[];
  activeTool: ToolId;
  onChangeTool: (tool: ToolId) => void;
  intelligenceMode?: IntelligenceMode;
  onChangeIntelligenceMode?: (mode: IntelligenceMode) => void;
  onOpenTools: () => void;
  onSendMessage: (params: {
    text: string;
    attachments: MessageAttachment[];
    editMessageId?: number;
    imageOptions?: { aspectRatio?: string; quality?: 'padrao' | 'alta'; style?: string; model?: string };
    videoOptions?: { aspectRatio?: string; durationSeconds?: number; model?: string; filter?: string; speed?: number; captionText?: string };
  }) => Promise<void>;
  onRegenerate: (assistantMessageId: number) => Promise<void>;
  onContinueMessage?: (assistantMessageId: number) => Promise<void>;
  onStopStreaming: () => void;
  onSpeakMessage: (messageId: number, text: string) => Promise<void>;
  onStopSpeaking: () => void;
  speakingMessageId: number | null;
  loadingTtsId: number | null;
  onSaveCodeToWorkspace: (filename: string, language: string, content: string) => Promise<void>;
  onOpenWorkspace: () => void;
  onOpenInStudio?: (file: { fileId?: number; filename: string; language: string; content: string }) => void;
  onOpenCanvas?: (payload: { title: string; content: string; messageId: number }) => void;
  onTranscribeAudio: (audioBase64: string, mimeType: string) => Promise<string>;
  errorBanner: string | null;
  onDismissError: () => void;
  onOpenPremium?: () => void;
  chatSearchOpen?: boolean;
  onCloseChatSearch?: () => void;
  initialDraftText?: string | null;
  onClearInitialDraft?: () => void;
}

const MAX_ATTACHMENTS = 6;
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExtensionLabel(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return 'ARQUIVO';
  return parts.pop()!.toUpperCase().slice(0, 6);
}

function inferMimeType(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.jfif')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.opus')) return 'audio/opus';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.xml')) return 'application/xml';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.css')) return 'text/css';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.log') ||
    lower.endsWith('.js') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.py') ||
    lower.endsWith('.sql') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml') ||
    lower.endsWith('.sh') ||
    lower.endsWith('.env')
  ) {
    return 'text/plain';
  }
  return 'application/octet-stream';
}

async function readFileAsAttachment(file: File): Promise<MessageAttachment> {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (
    file.name.toLowerCase().endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(file);
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        const plainText = docXml
          .replace(/<w:p[^>]*>/g, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim();
        return {
          id,
          name: file.name,
          mimeType: 'text/plain',
          sizeBytes: file.size,
          textPreview: plainText.slice(0, 60000),
        };
      }
    } catch {
      // fall through
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      resolve({
        id,
        name: file.name,
        mimeType: inferMimeType(file),
        sizeBytes: file.size,
        dataBase64: base64,
      });
    };
    reader.onerror = () => reject(new Error(`Falha ao ler ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function appearsTruncated(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  const fences = trimmed.match(/```/g);
  if (fences && fences.length % 2 === 1) return true;
  if (trimmed.length >= 650 && !/[.!?:`)\]"'»…\n]$/.test(trimmed)) return true;
  return false;
}

function mergePreviewText(base: string, tail: string): string {
  if (!tail) return base;
  if (!base) return tail;
  const needsSpace =
    /[A-Za-zÀ-ÿ0-9,;:\)]$/.test(base) && /^[A-Za-zÀ-ÿ0-9\(]/.test(tail);
  return needsSpace ? `${base} ${tail}` : `${base}${tail}`;
}

/**
 * 120fps adaptive typewriter/progressive interpolator for SSE AI responses.
 * Smooths out bursty network chunks into a fluid progressive reveal aligned to
 * word boundaries when possible, accelerating automatically on large bursts.
 */
function useSmoothStreamingText(targetText: string, active: boolean): string {
  const [renderedLen, setRenderedLen] = useState<number>(() =>
    active ? 0 : targetText.length
  );
  const renderedLenRef = useRef<number>(renderedLen);
  const targetRef = useRef<string>(targetText);
  const prevTargetRef = useRef<string>(targetText);
  const activeRef = useRef<boolean>(active);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);

  targetRef.current = targetText;
  activeRef.current = active;

  useEffect(() => {
    const prev = prevTargetRef.current;
    prevTargetRef.current = targetText;

    if (!active) {
      renderedLenRef.current = targetText.length;
      setRenderedLen(targetText.length);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    // Reset if a brand new stream started or text was cleared
    if (!targetText || (prev && !targetText.startsWith(prev.slice(0, Math.min(24, prev.length))))) {
      renderedLenRef.current = 0;
      setRenderedLen(0);
    }

    if (renderedLenRef.current >= targetText.length || rafRef.current !== null) {
      return;
    }

    lastTsRef.current = performance.now();

    const tick = (now: number) => {
      rafRef.current = null;
      const target = targetRef.current;
      const currentLen = renderedLenRef.current;

      if (!activeRef.current) {
        renderedLenRef.current = target.length;
        setRenderedLen(target.length);
        return;
      }

      const backlog = target.length - currentLen;
      if (backlog <= 0) return;

      const dtMs = Math.min(34, Math.max(4, now - lastTsRef.current));
      lastTsRef.current = now;

      // Adaptive speed: silky word/char cadence on normal streams, brisk catch-up on bursts
      const baseRate = backlog > 260 ? backlog * 0.24 : backlog > 80 ? backlog * 0.14 : 2.2;
      let step = Math.max(1, Math.round((baseRate * dtMs) / 10.5));
      let nextLen = Math.min(target.length, currentLen + step);

      // Snap cleanly to whitespace/punctuation within a small lookahead so words reveal crisply
      if (nextLen < target.length && backlog > 6 && backlog <= 140) {
        const ch = target[nextLen - 1];
        if (ch && !/[\s\n.,;:!?]/.test(ch)) {
          for (let k = 1; k <= 5 && nextLen + k <= target.length; k++) {
            if (/[\s\n]/.test(target[nextLen + k - 1])) {
              nextLen += k;
              break;
            }
          }
        }
      }

      renderedLenRef.current = nextLen;
      setRenderedLen(nextLen);

      if (nextLen < target.length && activeRef.current) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [targetText, active]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  if (!active) return targetText;
  return targetText.slice(0, renderedLen);
}

interface MessageRowProps {
  msg: ChatMessage;
  accentColor?: KashAccentColor;
  workspaceFiles?: WorkspaceFile[];
  isCopied: boolean;
  isEditing: boolean;
  editDraft: string;
  isStreaming: boolean;
  isContinuingThis?: boolean;
  continuingTail?: string;
  isSpeaking: boolean;
  isLoadingTts: boolean;
  onCopy: (id: number, text: string) => void | Promise<void>;
  onStartEdit: (id: number, content: string) => void;
  onChangeEditDraft: (text: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (msg: ChatMessage) => void | Promise<void>;
  onRegenerate: (assistantMessageId: number) => Promise<void>;
  onContinueMessage?: (assistantMessageId: number) => Promise<void>;
  onStopStreaming?: () => void;
  onSpeakMessage: (messageId: number, text: string) => Promise<void>;
  onStopSpeaking: () => void;
  onSaveCodeToWorkspace: (filename: string, language: string, content: string) => Promise<void>;
  onOpenWorkspace: () => void;
  onOpenInStudio?: (file: { fileId?: number; filename: string; language: string; content: string }) => void;
  onOpenCanvas?: (payload: { title: string; content: string; messageId: number }) => void;
  onOpenLightbox: (images: LightboxImageItem[], initialIndex?: number) => void;
  isSearchMatch?: boolean;
  isActiveSearchMatch?: boolean;
}

const MessageRow: React.FC<MessageRowProps> = memo(({
  msg,
  accentColor = 'emerald',
  workspaceFiles,
  isCopied,
  isEditing,
  editDraft,
  isStreaming,
  isContinuingThis = false,
  continuingTail = '',
  isSpeaking,
  isLoadingTts,
  onCopy,
  onStartEdit,
  onChangeEditDraft,
  onCancelEdit,
  onSubmitEdit,
  onRegenerate,
  onContinueMessage,
  onStopStreaming,
  onSpeakMessage,
  onStopSpeaking,
  onSaveCodeToWorkspace,
  onOpenWorkspace,
  onOpenInStudio,
  onOpenCanvas,
  onOpenLightbox,
  isSearchMatch,
  isActiveSearchMatch,
}) => {
  const isUser = msg.role === 'user';
  const safeContent = typeof msg.content === 'string' ? msg.content : '';
  const displayedAssistantContent = isContinuingThis
    ? mergePreviewText(safeContent, continuingTail)
    : safeContent;
  const canContinue =
    !isUser &&
    !isStreaming &&
    msg.id > 0 &&
    Boolean(onContinueMessage) &&
    (Boolean(msg.isPartial) || appearsTruncated(safeContent));
  const safeAttachments = Array.isArray(msg.attachments) ? msg.attachments : [];
  const safeGeneratedImages = Array.isArray(msg.generatedImages) ? msg.generatedImages : [];
  const safeSources = Array.isArray(msg.sources) ? msg.sources : [];

  const userImageItems = useMemo<Array<{ att: MessageAttachment; item: LightboxImageItem }>>(() => {
    const out: Array<{ att: MessageAttachment; item: LightboxImageItem }> = [];
    for (const att of safeAttachments) {
      const resolvedSrc =
        (att.mediaUrl ? resolveApiUrl(att.mediaUrl) : '') ||
        (att.dataBase64 ? `data:${att.mimeType};base64,${att.dataBase64}` : '');
      if (att.mimeType?.startsWith('image/') && resolvedSrc) {
        out.push({
          att,
          item: {
            src: resolvedSrc,
            alt: att.name || 'Foto enviada',
            filename: att.name || 'foto_enviada.png',
            subtitle: 'Enviada por você',
          },
        });
      }
    }
    return out;
  }, [safeAttachments]);

  const otherAttachments = useMemo(
    () =>
      safeAttachments.filter((att) => {
        const hasImgSrc = Boolean(att.mediaUrl || att.dataBase64);
        return !(att.mimeType?.startsWith('image/') && hasImgSrc);
      }),
    [safeAttachments]
  );

  const generatedLightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      safeGeneratedImages.map((src, i) => {
        const imgExt = src.startsWith('data:image/webp')
          ? 'webp'
          : src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')
          ? 'jpg'
          : 'png';
        return {
          src: resolveApiUrl(src),
          alt: 'Imagem gerada pelo Kash IA',
          filename: `kash_imagem_${msg.id}_${i + 1}.${imgExt}`,
          subtitle: 'Criada pela KASH IA',
        };
      }),
    [safeGeneratedImages, msg.id]
  );

  const hasText = Boolean(safeContent.trim());
  const hasImages = userImageItems.length > 0;
  const userBubbleSurfaceClass =
    accentColor === 'violet'
      ? 'kash-glass-bubble-user kash-glass-bubble-user-violet'
      : 'kash-glass-bubble-user';
  const userBubblePaddingClass =
    hasImages && !isEditing ? 'p-1.5' : 'px-4 py-2.5';

  return (
    <motion.div
      data-msg-id={msg.id}
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.11, ease: [0.16, 1, 0.3, 1] }}
      style={{ willChange: 'transform, opacity' }}
      className={`kash-msg-item flex gap-3 transition-[background-color,box-shadow] duration-120 ${
        isUser ? 'justify-end' : 'justify-start'
      } ${
        isActiveSearchMatch
          ? 'ring-2 ring-white/45 bg-white/[0.04] rounded-2xl p-2 -m-2'
          : isSearchMatch
          ? 'ring-1 ring-white/20 rounded-2xl p-1.5 -m-1.5'
          : ''
      }`}
    >
      {!isUser && (
        <div className="w-8 h-8 rounded-[11px] overflow-hidden border border-white/15 bg-[#0e1017] shrink-0 mt-0.5 hidden sm:block shadow-sm">
          <img
            src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
            alt="Kash IA"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      )}

      <div
        className={`min-w-0 ${
          isUser ? 'max-w-[85%] sm:max-w-[74%] flex flex-col items-end group' : 'flex-1 max-w-full'
        }`}
      >
        {isUser ? (
          <>
            <div
              className={`${userBubbleSurfaceClass} ${userBubblePaddingClass} rounded-[22px] rounded-br-[6px] text-[15px] text-slate-50 overflow-hidden`}
            >
              {hasImages && (
                <div
                  className={
                    userImageItems.length === 1
                      ? 'flex flex-col'
                      : 'grid grid-cols-2 gap-1.5 max-w-[340px]'
                  }
                >
                  {userImageItems.map(({ att, item }, idx) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() =>
                        onOpenLightbox(
                          userImageItems.map((u) => u.item),
                          idx
                        )
                      }
                      aria-label={`Ver ${att.name || 'foto'} em tela cheia`}
                      className={`group/img relative overflow-hidden bg-black/40 border border-white/[0.1] cursor-zoom-in text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                        userImageItems.length === 1
                          ? 'rounded-[17px] max-w-[320px]'
                          : 'rounded-[16px] aspect-square'
                      }`}
                    >
                      <img
                        src={item.src}
                        alt={att.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={`block transition-transform duration-200 group-hover/img:scale-[1.02] ${
                          userImageItems.length === 1
                            ? 'w-full max-h-72 object-cover'
                            : 'w-full h-full object-cover'
                        }`}
                      />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 to-transparent opacity-0 group-hover/img:opacity-100 transition-opacity" />
                      <span className="pointer-events-none absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover/img:opacity-100 transition-opacity">
                        <Maximize2 className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {otherAttachments.length > 0 && (
                <div
                  className={`flex flex-wrap gap-1.5 ${
                    hasImages ? 'px-2 pt-2' : ''
                  } ${hasText || isEditing ? 'mb-2' : ''}`}
                >
                  {otherAttachments.map((att) => {
                    const isAudio =
                      att.mimeType?.startsWith('audio/') ||
                      /\.(mp3|wav|m4a|ogg|aac|flac|opus)$/i.test(att.name);
                    const isVideo =
                      att.mimeType?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(att.name);
                    const audioSrc = isAudio
                      ? att.mediaUrl
                        ? resolveApiUrl(att.mediaUrl)
                        : att.dataBase64
                        ? `data:${att.mimeType || 'audio/mpeg'};base64,${att.dataBase64}`
                        : ''
                      : '';
                    const badge = (
                      <div className="flex flex-col gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/[0.12] text-xs text-slate-100">
                        <div className="flex items-center gap-2">
                          {isAudio ? (
                            <AudioLines className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                          ) : isVideo ? (
                            <Video className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                          )}
                          <span className="truncate max-w-[180px]">{att.name}</span>
                          {att.mediaUrl && (
                            <a
                              href={resolveApiUrl(`${att.mediaUrl}?download=1`)}
                              download={att.name}
                              aria-label={`Baixar ${att.name}`}
                              className="text-slate-300 hover:text-white shrink-0"
                            >
                              <Download className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        {audioSrc && (
                          <audio
                            controls
                            preload="metadata"
                            src={audioSrc}
                            className="w-full max-w-[240px] h-8"
                          />
                        )}
                      </div>
                    );
                    return att.mediaUrl && !isAudio ? (
                      <a
                        key={att.id}
                        href={resolveApiUrl(`${att.mediaUrl}?download=1`)}
                        download={att.name}
                        className="hover:opacity-90 transition-opacity"
                      >
                        {badge}
                      </a>
                    ) : (
                      <React.Fragment key={att.id}>{badge}</React.Fragment>
                    );
                  })}
                </div>
              )}

              {isEditing ? (
                <div className={`space-y-2.5 min-w-[220px] sm:min-w-[300px] ${hasImages ? 'p-2' : ''}`}>
                  <textarea
                    value={editDraft}
                    onChange={(e) => onChangeEditDraft(e.target.value)}
                    rows={3}
                    className="w-full p-2.5 rounded-xl bg-[#090b10] border border-white/[0.14] focus:border-white/[0.28] text-sm text-white focus:outline-none transition-colors"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs text-slate-300 transition-colors cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSubmitEdit(msg)}
                      className="px-3.5 py-1.5 rounded-full bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Salvar e reenviar
                    </button>
                  </div>
                </div>
              ) : hasText ? (
                <p
                  className={`whitespace-pre-wrap leading-relaxed tracking-[-0.005em] ${
                    hasImages ? 'px-2.5 pt-2 pb-1.5' : ''
                  }`}
                >
                  {safeContent}
                </p>
              ) : null}
            </div>

            {!isEditing && (
              <div className="mt-1 flex items-center justify-end gap-0.5 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-150">
                {hasText && (
                  <button
                    type="button"
                    onClick={() => void onCopy(msg.id, safeContent)}
                    aria-label="Copiar mensagem"
                    className="kash-action-ghost min-h-[32px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] rounded-lg text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-pointer"
                  >
                    {isCopied ? (
                      <Check className="w-3.5 h-3.5 text-blue-300" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartEdit(msg.id, safeContent)}
                  aria-label="Editar mensagem"
                  className="kash-action-ghost min-h-[32px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] rounded-lg text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3">
            {safeGeneratedImages.length > 0 && (
              <div
                className={`grid gap-3 ${
                  safeGeneratedImages.length === 1
                    ? 'grid-cols-1 max-w-md'
                    : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {generatedLightboxItems.map((item, i) => {
                  const downloadHref = item.src.includes('/api/media/')
                    ? `${item.src}${item.src.includes('?') ? '&' : '?'}download=1`
                    : item.src;
                  return (
                    <div
                      key={i}
                      className="relative group rounded-[22px] overflow-hidden border border-white/[0.12] kash-alpha-checkerboard shadow-xl"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenLightbox(generatedLightboxItems, i)}
                        aria-label="Ver imagem gerada em tela cheia"
                        className="block w-full cursor-zoom-in text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                      >
                        <img
                          src={item.src}
                          alt={item.alt || 'Imagem gerada pelo Kash IA'}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-auto object-cover transition-transform duration-200 group-hover:scale-[1.015]"
                        />
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 via-black/25 to-transparent opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity" />
                        <span className="pointer-events-none absolute top-3 right-3 w-8 h-8 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <Maximize2 className="w-3.5 h-3.5" />
                        </span>
                      </button>
                      <a
                        href={downloadHref}
                        download={item.filename}
                        className="absolute bottom-3 right-3 px-3.5 py-1.5 rounded-full bg-black/80 border border-white/15 text-xs font-medium text-white flex items-center gap-1.5 hover:bg-black/95 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar</span>
                      </a>
                    </div>
                  );
                })}
              </div>
            )}

            {displayedAssistantContent.trim() ? (
              <MarkdownRenderer
                content={displayedAssistantContent}
                streaming={isContinuingThis}
                workspaceFiles={workspaceFiles}
                onSaveToWorkspace={onSaveCodeToWorkspace}
                onOpenWorkspace={onOpenWorkspace}
                onOpenInStudio={onOpenInStudio}
                onOpenImage={(src, alt) =>
                  onOpenLightbox(
                    [{ src, alt: alt || 'Imagem na resposta', subtitle: 'KASH IA' }],
                    0
                  )
                }
              />
            ) : safeGeneratedImages.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-slate-400">
                A resposta veio vazia ou foi encerrada antes de gerar conteúdo. Você pode regenerar abaixo.
              </div>
            ) : null}

            {isContinuingThis && (
              <div className="flex items-center gap-2.5 pt-1">
                <div className="kash-ios-glass-pill-subtle inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] text-slate-200">
                  <span className="w-2 h-2 rounded-full bg-blue-400 kash-live-dot" />
                  <span>Continuando resposta...</span>
                </div>
                {onStopStreaming && (
                  <button
                    type="button"
                    onClick={onStopStreaming}
                    className="kash-ios-glass-pill-subtle min-h-[28px] px-2.5 rounded-full text-[11px] text-slate-200 hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-2.5 h-2.5 fill-current" />
                    <span>Parar</span>
                  </button>
                )}
              </div>
            )}

            {safeSources.length > 0 && (
              <div className="pt-2.5 border-t border-white/[0.06]">
                <p className="text-xs font-medium text-slate-400 mb-2 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-blue-400" />
                  <span>Fontes consultadas na internet</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {safeSources.map((src, i) => (
                    <a
                      key={i}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="kash-glass-control inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-blue-300 max-w-[260px]"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-white/[0.05]">
              {msg.modelUsed && (
                <span
                  title={`Modelo utilizado: ${msg.modelUsed}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] font-medium text-slate-300/90 mr-1 max-w-full"
                >
                  <Cpu className="w-3 h-3 text-blue-300/80 shrink-0" />
                  <span className="truncate">
                    {(() => {
                      const raw = msg.modelUsed.trim();
                      if (raw.startsWith('kash_model/')) {
                        return `KASH Model · ${raw.slice(11)}`;
                      }
                      if (raw.startsWith('gemini/gemma-')) {
                        return `Google Gemma · ${raw.slice(7)}`;
                      }
                      if (raw.startsWith('gemini/')) {
                        return `Google Gemini · ${raw.slice(7)}`;
                      }
                      if (raw.includes('/')) {
                        const idx = raw.indexOf('/');
                        return `${raw.slice(0, idx).toUpperCase()} · ${raw.slice(idx + 1)}`;
                      }
                      return raw;
                    })()}
                  </span>
                </span>
              )}

              {msg.isPartial && !isContinuingThis && (
                <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 text-[11px] font-medium text-amber-300">
                  Interrompida
                </span>
              )}

              {canContinue && (
                <button
                  type="button"
                  onClick={() => void onContinueMessage?.(msg.id)}
                  className="min-h-[34px] sm:min-h-[30px] px-3 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 text-xs font-semibold text-blue-100 hover:text-white active:scale-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Continuar resposta</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void onCopy(msg.id, safeContent)}
                disabled={!safeContent.trim()}
                className="kash-action-ghost min-h-[34px] sm:min-h-[30px] px-2.5 rounded-xl text-[12px] font-medium text-slate-400 hover:text-slate-100 active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-blue-400" />
                    <span className="text-blue-400">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void onRegenerate(msg.id)}
                disabled={isStreaming}
                className="kash-action-ghost min-h-[34px] sm:min-h-[30px] px-2.5 rounded-xl text-[12px] font-medium text-slate-400 hover:text-slate-100 active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Regenerar</span>
              </button>

              {safeContent.trim() && (
                isSpeaking ? (
                  <button
                    type="button"
                    onClick={onStopSpeaking}
                    className="min-h-[34px] sm:min-h-[30px] px-2.5 rounded-xl bg-[#36161d] border border-red-400/35 text-[12px] font-medium text-red-100 active:scale-95 transition-transform duration-100 flex items-center gap-1.5 cursor-pointer"
                  >
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Interromper fala</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onSpeakMessage(msg.id, safeContent)}
                    disabled={isLoadingTts}
                    className="kash-action-ghost min-h-[34px] sm:min-h-[30px] px-2.5 rounded-xl text-[12px] font-medium text-slate-400 hover:text-slate-100 active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingTts ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    <span>Ouvir</span>
                  </button>
                )
              )}

              {safeContent.trim() && onOpenCanvas && (
                <button
                  type="button"
                  onClick={() => {
                    const firstHeading = safeContent
                      .split('\n')
                      .map((l) => l.trim())
                      .find((l) => l.length > 0)
                      ?.replace(/^#+\s*/, '')
                      .replace(/[*_`]/g, '')
                      .slice(0, 56);
                    onOpenCanvas({
                      title: firstHeading || 'Documento Canvas',
                      content: safeContent,
                      messageId: msg.id,
                    });
                  }}
                  className="kash-action-ghost min-h-[34px] sm:min-h-[30px] px-2.5 rounded-xl text-[12px] font-medium text-slate-400 hover:text-slate-100 active:scale-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Canvas</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
});

export interface ChatComposerHandle {
  applyPrompt: (text: string) => void;
  appendFiles: (files: File[]) => Promise<void>;
}

interface ChatComposerProps {
  activeTool: ToolId;
  intelligenceMode: IntelligenceMode;
  accentColor: KashAccentColor;
  isStreaming: boolean;
  onChangeTool: (tool: ToolId) => void;
  onChangeIntelligenceMode?: (mode: IntelligenceMode) => void;
  onOpenTools: () => void;
  onSendMessage: ChatStageProps['onSendMessage'];
  onStopStreaming: () => void;
  onTranscribeAudio: ChatStageProps['onTranscribeAudio'];
  onOpenLightbox: (images: LightboxImageItem[], initialIndex?: number) => void;
}

const ChatComposer = memo(
  forwardRef<ChatComposerHandle, ChatComposerProps>(
    (
      {
        activeTool,
        intelligenceMode,
        accentColor,
        isStreaming,
        onChangeTool,
        onChangeIntelligenceMode,
        onOpenTools,
        onSendMessage,
        onStopStreaming,
        onTranscribeAudio,
        onOpenLightbox,
      },
      ref
    ) => {
      const [input, setInput] = useState('');
      const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
      const [imageAspectRatio, setImageAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');
      const [imageQuality, setImageQuality] = useState<'padrao' | 'alta'>('padrao');
      const [imageStyle, setImageStyle] = useState<string>('padrao');
      const [imageModel, setImageModel] = useState<'auto' | 'flux-schnell' | 'gemini-imagen' | 'sd-3.5'>('auto');
      const [videoAspectRatio, setVideoAspectRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');
      const [videoDuration, setVideoDuration] = useState<2 | 3 | 4 | 5>(3);
      const [videoModel, setVideoModel] = useState<'auto' | 'ui-motion' | 'capcut-studio' | 'ltx-video' | 'wan-2.1'>('auto');
      const [videoFilter, setVideoFilter] = useState<'original' | 'cinematografico' | 'vibrante' | 'pb' | 'neon'>('original');
      const [videoSpeed, setVideoSpeed] = useState<0.75 | 1 | 1.25 | 1.5>(1);
      const [videoCaption, setVideoCaption] = useState('');
      const [isRecording, setIsRecording] = useState(false);
      const [transcribing, setTranscribing] = useState(false);
      const [attachMenuOpen, setAttachMenuOpen] = useState(false);
      const [uploadNotice, setUploadNotice] = useState<string | null>(null);
      const [slashActiveIndex, setSlashActiveIndex] = useState(0);
      const [slashDismissed, setSlashDismissed] = useState(false);

      const fileInputRef = useRef<HTMLInputElement | null>(null);
      const imageInputRef = useRef<HTMLInputElement | null>(null);
      const cameraInputRef = useRef<HTMLInputElement | null>(null);
      const codeInputRef = useRef<HTMLInputElement | null>(null);
      const attachMenuContainerRef = useRef<HTMLDivElement | null>(null);
      const textareaRef = useRef<HTMLTextAreaElement | null>(null);
      const resizeRafRef = useRef<number | null>(null);
      const mediaRecorderRef = useRef<MediaRecorder | null>(null);
      const audioChunksRef = useRef<Blob[]>([]);

      const slashCommands = useMemo<
        Array<{
          command: string;
          label: string;
          description: string;
          tool?: ToolId;
          intelligenceMode?: IntelligenceMode;
          openTools?: boolean;
          icon: React.ComponentType<{ className?: string }>;
        }>
      >(
        () => [
          { command: '/imagem', label: 'Gerar Imagem', description: 'FLUX.1, Gemini Imagen e SD 3.5', tool: 'image_generation', icon: ImageIcon },
          { command: '/video', label: 'Vídeo & Animação UI', description: 'Vídeos MP4 com IA, Android/iOS Motion e CapCut', tool: 'video_generation', icon: Video },
          { command: '/audio', label: 'Áudio, Voz e Música', description: 'Narração TTS natural, diálogos e transcrição', tool: 'audio_generation', icon: Volume2 },
          { command: '/agente', label: 'Modo Agente', description: 'Planejamento em etapas e automação segura', intelligenceMode: 'agent', icon: Cpu },
          { command: '/pesquisar', label: 'Pesquisar na Web', description: 'Busca ao vivo com fontes citadas', tool: 'web_search', icon: Globe },
          { command: '/codigo', label: 'Programação', description: 'Sistemas, APIs e pacotes ZIP', tool: 'coding', icon: Code2 },
          { command: '/app', label: 'Criar App / Site', description: 'Apps web, React e Android', tool: 'app_builder', icon: LayoutGrid },
          { command: '/documento', label: 'Documento PDF / DOCX', description: 'Gera arquivos para baixar', tool: 'file_creation', icon: FilePlus2 },
          { command: '/planilha', label: 'Planilha Excel', description: 'Gera planilhas XLSX e CSV', tool: 'spreadsheet', icon: Table2 },
          { command: '/slides', label: 'Apresentação PPTX', description: 'Cria slides em PowerPoint', tool: 'presentation', icon: Presentation },
          { command: '/diagrama', label: 'Diagramas Mermaid', description: 'Fluxogramas e arquiteturas', tool: 'diagram', icon: GitBranch },
          { command: '/resumir', label: 'Resumo Automático', description: 'Condensa textos e arquivos', tool: 'summarize', icon: FileText },
          { command: '/analisar', label: 'Analisar Docs', description: 'Leitura de PDF, DOCX e XLSX', tool: 'document_analysis', icon: FileSearch },
          { command: '/ocr', label: 'Ler Imagem / OCR', description: 'Extrai texto de fotos e prints', tool: 'image_analysis', icon: Camera },
          { command: '/traduzir', label: 'Traduzir', description: 'Tradução técnica fiel', tool: 'translate', icon: Languages },
          { command: '/calcular', label: 'Calculadora', description: 'Cálculos exatos e finanças', tool: 'calculator', icon: Calculator },
          { command: '/planejar', label: 'Planejamento', description: 'Cronogramas e sprints', tool: 'planning', icon: BookOpen },
          { command: '/estudar', label: 'Estudos', description: 'Aulas passo a passo e exercícios', tool: 'study', icon: BookOpen },
          { command: '/criativo', label: 'Modo Criativo', description: 'Roteiros, textos e campanhas', tool: 'creative', icon: Sparkles },
          { command: '/prompt', label: 'Engenharia de Prompts', description: 'Prompts avançados para IAs', tool: 'prompt_engineering', icon: Wand2 },
          { command: '/sandbox', label: 'Sandbox JS/TS/Py', description: 'Executa JS, TS e Python 3 isolado', tool: 'sandbox', icon: Terminal },
          { command: '/chat', label: 'Chat Padrão', description: 'Voltar para conversa normal', tool: 'chat', icon: Sparkles },
          { command: '/ferramentas', label: 'Todas as Ferramentas', description: 'Abrir painel completo', openTools: true, icon: LayoutGrid },
        ],
        []
      );

      const slashQueryMatch = input.match(/^\/([^\s]*)$/);
      const filteredSlashCommands = useMemo(() => {
        if (!slashQueryMatch || slashDismissed) return [];
        const q = slashQueryMatch[1].toLowerCase();
        if (!q) return slashCommands;
        return slashCommands.filter(
          (c) =>
            c.command.slice(1).includes(q) ||
            c.label.toLowerCase().includes(q) ||
            c.description.toLowerCase().includes(q)
        );
      }, [slashQueryMatch, slashDismissed, slashCommands]);

      const slashMenuOpen = Boolean(slashQueryMatch && !slashDismissed && filteredSlashCommands.length > 0);

      useEffect(() => {
        setSlashActiveIndex(0);
        if (!input.startsWith('/')) {
          setSlashDismissed(false);
        }
      }, [input]);

      const applySlashCommand = useCallback(
        (cmd: (typeof slashCommands)[number]) => {
          triggerHaptic(6);
          if (cmd.openTools) {
            onOpenTools();
          } else if (cmd.intelligenceMode) {
            onChangeIntelligenceMode?.(cmd.intelligenceMode);
          } else if (cmd.tool) {
            onChangeTool(cmd.tool);
          }
          setInput('');
          setSlashDismissed(false);
          requestAnimationFrame(() => textareaRef.current?.focus());
        },
        [onChangeIntelligenceMode, onChangeTool, onOpenTools]
      );

      const activeToolMeta = useMemo(
        () => KASH_TOOLS.find((t) => t.id === activeTool),
        [activeTool]
      );

      useEffect(() => {
        return () => {
          if (resizeRafRef.current !== null) cancelAnimationFrame(resizeRafRef.current);
        };
      }, []);

      useEffect(() => {
        if (resizeRafRef.current !== null) {
          cancelAnimationFrame(resizeRafRef.current);
        }
        resizeRafRef.current = requestAnimationFrame(() => {
          resizeRafRef.current = null;
          const el = textareaRef.current;
          if (!el) return;
          if (!input) {
            if (el.style.height && el.style.height !== 'auto') {
              el.style.height = 'auto';
            }
            return;
          }
          el.style.height = 'auto';
          el.style.height = `${Math.min(el.scrollHeight, 152)}px`;
        });
      }, [input]);

      useEffect(() => {
        if (!attachMenuOpen) return;
        const handlePointerDown = (e: MouseEvent | TouchEvent) => {
          if (
            attachMenuContainerRef.current &&
            !attachMenuContainerRef.current.contains(e.target as Node)
          ) {
            setAttachMenuOpen(false);
          }
        };
        const handleEsc = (e: KeyboardEvent) => {
          if (e.key === 'Escape') setAttachMenuOpen(false);
        };
        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        document.addEventListener('keydown', handleEsc);
        return () => {
          document.removeEventListener('mousedown', handlePointerDown);
          document.removeEventListener('touchstart', handlePointerDown);
          document.removeEventListener('keydown', handleEsc);
        };
      }, [attachMenuOpen]);

      const addFiles = useCallback(
        async (rawFiles: File[]) => {
          if (!rawFiles.length) return;
          setUploadNotice(null);

          const remainingSlots = MAX_ATTACHMENTS - attachments.length;
          if (remainingSlots <= 0) {
            setUploadNotice(`Limite máximo de ${MAX_ATTACHMENTS} anexos por mensagem.`);
            return;
          }

          const oversized = rawFiles.filter((f) => f.size > MAX_FILE_BYTES);
          const validFiles = rawFiles
            .filter((f) => f.size <= MAX_FILE_BYTES)
            .slice(0, remainingSlots);

          if (oversized.length > 0) {
            setUploadNotice(
              `${oversized[0].name} excede o limite de 20 MB por arquivo.`
            );
          } else if (rawFiles.length > remainingSlots) {
            setUploadNotice(
              `Adicionados ${remainingSlots} arquivos (máximo de ${MAX_ATTACHMENTS}).`
            );
          }

          if (!validFiles.length) return;
          const loaded = await Promise.all(validFiles.map(readFileAsAttachment));
          setAttachments((prev) => [...prev, ...loaded].slice(0, MAX_ATTACHMENTS));
        },
        [attachments.length]
      );

      useImperativeHandle(
        ref,
        () => ({
          applyPrompt: (text: string) => {
            setInput(text);
            requestAnimationFrame(() => textareaRef.current?.focus());
          },
          appendFiles: addFiles,
        }),
        [addFiles]
      );

      const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        setAttachMenuOpen(false);
        await addFiles(files);
      };

      const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const clipboardFiles = Array.from(e.clipboardData?.files || []);
        if (clipboardFiles.length > 0) {
          e.preventDefault();
          void addFiles(clipboardFiles);
        }
      };

      const handleSend = async () => {
        if (isStreaming) return;
        if (!input.trim() && attachments.length === 0) return;
        triggerHaptic(8);
        const textToSend = input.trim();
        const attsToSend = [...attachments];
        const captionToSend = videoCaption.trim();
        setInput('');
        setAttachments([]);
        setUploadNotice(null);
        setAttachMenuOpen(false);
        if (activeTool === 'video_generation') {
          setVideoCaption('');
        }
        await onSendMessage({
          text: textToSend,
          attachments: attsToSend,
          ...(activeTool === 'image_generation'
            ? {
                imageOptions: {
                  aspectRatio: imageAspectRatio,
                  quality: imageQuality,
                  style: imageStyle,
                  model: imageModel,
                },
              }
            : {}),
          ...(activeTool === 'video_generation'
            ? {
                videoOptions: {
                  aspectRatio: videoAspectRatio,
                  durationSeconds: videoDuration,
                  model: videoModel,
                  filter: videoFilter,
                  speed: videoSpeed,
                  ...(captionToSend ? { captionText: captionToSend } : {}),
                },
              }
            : {}),
        });
      };

      const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (slashMenuOpen && filteredSlashCommands.length > 0) {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSlashActiveIndex((idx) => (idx + 1) % filteredSlashCommands.length);
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSlashActiveIndex(
              (idx) => (idx - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
            );
            return;
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            const chosen = filteredSlashCommands[slashActiveIndex % filteredSlashCommands.length];
            if (chosen) applySlashCommand(chosen);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            setSlashDismissed(true);
            return;
          }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          void handleSend();
        }
      };

      const handleDictateToggle = async () => {
        triggerHaptic(8);
        if (isRecording) {
          mediaRecorderRef.current?.stop();
          setIsRecording(false);
          return;
        }
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const recorder = new MediaRecorder(stream);
          audioChunksRef.current = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) audioChunksRef.current.push(e.data);
          };
          recorder.onstop = () => {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(audioChunksRef.current, {
              type: recorder.mimeType || 'audio/webm',
            });
            if (blob.size < 300) return;
            setTranscribing(true);
            const reader = new FileReader();
            reader.onloadend = async () => {
              const base64 = String(reader.result || '').split(',')[1] || '';
              try {
                const text = await onTranscribeAudio(base64, blob.type || 'audio/webm');
                if (text) {
                  setInput((prev) => (prev ? `${prev} ${text}` : text));
                }
              } finally {
                setTranscribing(false);
              }
            };
            reader.readAsDataURL(blob);
          };
          mediaRecorderRef.current = recorder;
          setIsRecording(true);
          recorder.start();
        } catch {
          setIsRecording(false);
        }
      };

      const canSend = Boolean(input.trim() || attachments.length > 0);
      const activeToolChipClass =
        accentColor === 'electric'
          ? 'bg-blue-500/22 text-blue-100'
          : accentColor === 'violet'
          ? 'bg-violet-500/22 text-violet-100'
          : accentColor === 'white'
          ? 'bg-white/[0.18] text-white'
          : accentColor === 'carbon'
          ? 'bg-white/[0.15] text-slate-100'
          : 'bg-emerald-500/22 text-emerald-100';

      const sendButtonClass = canSend
        ? accentColor === 'electric'
          ? 'bg-blue-500 text-white hover:bg-blue-400 active:scale-90 cursor-pointer'
          : accentColor === 'violet'
          ? 'bg-violet-500 text-white hover:bg-violet-400 active:scale-90 cursor-pointer'
          : accentColor === 'emerald'
          ? 'bg-emerald-500 text-[#04130d] hover:bg-emerald-400 active:scale-90 cursor-pointer'
          : 'bg-white text-[#08090a] hover:bg-slate-200 active:scale-90 cursor-pointer'
        : 'bg-[#1c1f27] text-slate-500 cursor-default';

      const stopButtonClass =
        accentColor === 'electric'
          ? 'bg-[#1a345c] border border-blue-400/35 text-blue-100 hover:bg-[#224375]'
          : accentColor === 'violet'
          ? 'bg-[#2c1d52] border border-violet-400/35 text-violet-100 hover:bg-[#382569]'
          : accentColor === 'emerald'
          ? 'bg-[#133b2e] border border-emerald-400/35 text-emerald-100 hover:bg-[#194c3b]'
          : 'bg-white text-[#08090a] hover:bg-slate-200';

      return (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 sm:px-6 pt-8 pb-safe bg-gradient-to-t from-[var(--kash-bg)] via-[var(--kash-bg)]/92 to-transparent">
          <div className="max-w-3xl mx-auto pointer-events-auto">
            <AnimatePresence>
              {activeTool !== 'chat' && activeToolMeta && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="kash-glass-panel mb-2 flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 rounded-2xl text-xs"
                >
                  <span className="text-slate-200 font-medium truncate">
                    {activeToolMeta.label}
                  </span>

                  {activeTool === 'image_generation' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label="Modelo de foto"
                        value={imageModel}
                        onChange={(e) =>
                          setImageModel(
                            e.target.value as 'auto' | 'flux-schnell' | 'gemini-imagen' | 'sd-3.5'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="auto" className="bg-[#141519]">Auto · Multi-Motor</option>
                        <option value="flux-schnell" className="bg-[#141519]">FLUX.1 Schnell</option>
                        <option value="gemini-imagen" className="bg-[#141519]">Gemini Imagen 2K</option>
                        <option value="sd-3.5" className="bg-[#141519]">Stable Diffusion 3.5</option>
                      </select>
                      <select
                        aria-label="Estilo da imagem"
                        value={imageStyle}
                        onChange={(e) => setImageStyle(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="padrao" className="bg-[#141519]">Estilo Automático</option>
                        <option value="realista" className="bg-[#141519]">Fotorrealista</option>
                        <option value="ilustracao" className="bg-[#141519]">Ilustração Digital</option>
                        <option value="logo" className="bg-[#141519]">Logotipo Vetorial</option>
                        <option value="banner" className="bg-[#141519]">Banner / Arte</option>
                        <option value="3d" className="bg-[#141519]">Render 3D</option>
                        <option value="cinematografico" className="bg-[#141519]">Cinematográfico</option>
                        <option value="aprimorar_4k" className="bg-[#141519]">Aprimorar para 4K</option>
                        <option value="remover_fundo" className="bg-[#141519]">Remover Fundo</option>
                        <option value="variacao" className="bg-[#141519]">Variação da Foto</option>
                      </select>
                      <select
                        aria-label="Proporção da imagem"
                        value={imageAspectRatio}
                        onChange={(e) =>
                          setImageAspectRatio(
                            e.target.value as '1:1' | '16:9' | '9:16' | '4:3' | '3:4'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="1:1" className="bg-[#141519]">1:1 Quadrada</option>
                        <option value="16:9" className="bg-[#141519]">16:9 Banner</option>
                        <option value="9:16" className="bg-[#141519]">9:16 Vertical</option>
                        <option value="4:3" className="bg-[#141519]">4:3 Paisagem</option>
                        <option value="3:4" className="bg-[#141519]">3:4 Retrato</option>
                      </select>
                      <select
                        aria-label="Qualidade da imagem"
                        value={imageQuality}
                        onChange={(e) =>
                          setImageQuality(e.target.value as 'padrao' | 'alta')
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="padrao" className="bg-[#141519]">Qualidade Padrão</option>
                        <option value="alta" className="bg-[#141519]">Ultra Qualidade (4K)</option>
                      </select>
                      <span className="px-2 py-0.5 rounded-md bg-[#122645] border border-blue-400/35 text-[10px] font-medium text-blue-200">
                        10 criações/dia (Free)
                      </span>
                    </div>
                  )}

                  {activeTool === 'video_generation' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label="Modelo ou editor de vídeo"
                        value={videoModel}
                        onChange={(e) =>
                          setVideoModel(
                            e.target.value as 'auto' | 'ui-motion' | 'capcut-studio' | 'ltx-video' | 'wan-2.1'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="auto" className="bg-[#141519]">Auto · Vídeo IA</option>
                        <option value="ui-motion" className="bg-[#141519]">Animação UI / App (24fps MP4)</option>
                        <option value="capcut-studio" className="bg-[#141519]">CapCut Studio (Vídeo IA + Edição)</option>
                        <option value="ltx-video" className="bg-[#141519]">LTX-Video 2</option>
                        <option value="wan-2.1" className="bg-[#141519]">Wan 2.1 Motion</option>
                      </select>
                      <select
                        aria-label="Proporção do vídeo"
                        value={videoAspectRatio}
                        onChange={(e) =>
                          setVideoAspectRatio(e.target.value as '16:9' | '9:16' | '1:1')
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="16:9" className="bg-[#141519]">16:9 Horizontal</option>
                        <option value="9:16" className="bg-[#141519]">9:16 Reels / CapCut</option>
                        <option value="1:1" className="bg-[#141519]">1:1 Quadrado</option>
                      </select>
                      <select
                        aria-label="Filtro visual CapCut"
                        value={videoFilter}
                        onChange={(e) =>
                          setVideoFilter(
                            e.target.value as 'original' | 'cinematografico' | 'vibrante' | 'pb' | 'neon'
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="original" className="bg-[#141519]">Filtro Original</option>
                        <option value="cinematografico" className="bg-[#141519]">Cinematográfico</option>
                        <option value="vibrante" className="bg-[#141519]">Vibrante</option>
                        <option value="pb" className="bg-[#141519]">Preto &amp; Branco</option>
                        <option value="neon" className="bg-[#141519]">Neon / Night</option>
                      </select>
                      <select
                        aria-label="Velocidade do vídeo"
                        value={videoSpeed}
                        onChange={(e) =>
                          setVideoSpeed(Number(e.target.value) as 0.75 | 1 | 1.25 | 1.5)
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value={0.75} className="bg-[#141519]">0.75x Lento</option>
                        <option value={1} className="bg-[#141519]">1x Normal</option>
                        <option value={1.25} className="bg-[#141519]">1.25x Ágil</option>
                        <option value={1.5} className="bg-[#141519]">1.5x Rápido</option>
                      </select>
                      <select
                        aria-label="Duração do vídeo"
                        value={videoDuration}
                        onChange={(e) =>
                          setVideoDuration(Number(e.target.value) as 2 | 3 | 4 | 5)
                        }
                        className="px-2 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value={2} className="bg-[#141519]">2s Rápido</option>
                        <option value={3} className="bg-[#141519]">3s Padrão</option>
                        <option value={4} className="bg-[#141519]">4s Longo</option>
                        <option value={5} className="bg-[#141519]">5s Máx</option>
                      </select>
                      <input
                        type="text"
                        aria-label="Legenda CapCut opcional"
                        value={videoCaption}
                        onChange={(e) => setVideoCaption(e.target.value)}
                        placeholder="Legenda na tela (opcional)..."
                        maxLength={72}
                        className="px-2.5 py-1 rounded-lg bg-[#15181f] border border-white/[0.14] text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-violet-400/50 w-40 sm:w-44"
                      />
                      <span className="px-2 py-0.5 rounded-md bg-[#261a44] border border-violet-400/35 text-[10px] font-medium text-violet-200">
                        10 criações/dia (Free)
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onChangeTool('chat')}
                    className="text-slate-400 hover:text-white font-medium shrink-0 transition-colors cursor-pointer"
                  >
                    Desativar
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {uploadNotice && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="mb-2 flex items-center justify-between gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-400/25 text-xs text-amber-200"
                >
                  <span className="truncate">{uploadNotice}</span>
                  <button
                    type="button"
                    onClick={() => setUploadNotice(null)}
                    className="text-amber-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {slashMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  role="listbox"
                  aria-label="Comandos rápidos"
                  className="kash-glass-panel mb-2 rounded-[22px] p-1.5 max-h-[248px] overflow-y-auto kash-scroll"
                >
                  <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                    <span>Comandos rápidos (/)</span>
                    <span className="hidden sm:inline">↑↓ · Enter</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {filteredSlashCommands.map((cmd, idx) => {
                      const CmdIcon = cmd.icon;
                      const isActive = idx === slashActiveIndex % filteredSlashCommands.length;
                      return (
                        <button
                          key={cmd.command}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setSlashActiveIndex(idx)}
                          onClick={() => applySlashCommand(cmd)}
                          className={`min-h-[44px] px-3 py-2 rounded-2xl text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#2a3140] text-white'
                              : 'text-slate-200 hover:bg-[#202530] hover:text-white'
                          }`}
                        >
                          <div className="w-8 h-8 rounded-xl kash-ios-glass-pill-subtle flex items-center justify-center shrink-0 text-slate-100">
                            <CmdIcon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-white">
                                {cmd.command}
                              </span>
                              <span className="text-[11px] text-slate-300 truncate">
                                · {cmd.label}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 truncate">
                              {cmd.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="kash-liquid-composer rounded-[26px] px-3.5 pt-2.5 pb-2 flex flex-col gap-1.5">

              <AnimatePresence>
                {attachments.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.14 }}
                    className="flex items-center gap-2.5 overflow-x-auto px-1 pt-0.5 pb-2.5 mb-0.5 border-b border-white/[0.08]"
                  >
                    {attachments.map((att) => {
                      const isImage = att.mimeType.startsWith('image/') && Boolean(att.dataBase64);
                      const extLabel = getFileExtensionLabel(att.name);
                      const sizeLabel = formatFileSize(att.sizeBytes);
                      const metaText = sizeLabel ? `${extLabel} · ${sizeLabel}` : extLabel;

                      if (isImage) {
                        const composerImageItems: LightboxImageItem[] = attachments
                          .filter((a) => a.mimeType.startsWith('image/') && Boolean(a.dataBase64))
                          .map((a) => ({
                            src: `data:${a.mimeType};base64,${a.dataBase64}`,
                            alt: a.name,
                            filename: a.name,
                            subtitle: 'Prévia antes de enviar',
                          }));
                        const imgIdx = Math.max(
                          0,
                          composerImageItems.findIndex(
                            (item) => item.src === `data:${att.mimeType};base64,${att.dataBase64}`
                          )
                        );
                        return (
                          <div
                            key={att.id}
                            className="relative group/thumb shrink-0 w-[72px] h-[72px] rounded-[18px] overflow-hidden border border-white/[0.16] bg-white/[0.04] shadow-md"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenLightbox(composerImageItems, imgIdx)}
                              aria-label={`Visualizar ${att.name} em tela cheia`}
                              className="w-full h-full block cursor-zoom-in"
                            >
                              <img
                                src={`data:${att.mimeType};base64,${att.dataBase64}`}
                                alt={att.name}
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                              }
                              aria-label={`Remover ${att.name}`}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/80 hover:bg-black border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer shadow"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={att.id}
                          className="relative shrink-0 h-14 min-w-[164px] max-w-[220px] pl-2.5 pr-7 py-2 rounded-2xl kash-ios-glass-pill-subtle flex items-center gap-2.5"
                        >
                          <div className="w-9 h-9 rounded-xl bg-[#272c38] border border-white/[0.12] flex items-center justify-center shrink-0 text-slate-200">
                            {att.mimeType?.startsWith('audio/') ||
                            ['MP3', 'WAV', 'M4A', 'OGG', 'AAC', 'FLAC'].includes(extLabel) ? (
                              <AudioLines className="w-4 h-4 text-emerald-300" />
                            ) : att.mimeType?.startsWith('video/') ||
                            ['MP4', 'WEBM', 'MOV'].includes(extLabel) ? (
                              <Video className="w-4 h-4 text-violet-300" />
                            ) : ['JS', 'JSX', 'TS', 'TSX', 'PY', 'HTML', 'CSS', 'JSON', 'SQL'].includes(
                              extLabel
                            ) ? (
                              <FileCode2 className="w-4 h-4" />
                            ) : (
                              <FileText className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-slate-100 truncate">
                              {att.name}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {metaText}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                            }
                            aria-label={`Remover ${att.name}`}
                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setSlashDismissed(false);
                  setInput(e.target.value);
                }}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={activeToolMeta?.placeholder || 'Mensagem para o Kash IA...'}
                className="w-full px-1.5 py-1 bg-transparent text-[15px] leading-relaxed text-white placeholder:text-slate-400 resize-none focus:outline-none max-h-40"
              />

              <div className="flex items-center justify-between gap-1.5 min-w-0 w-full">
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,audio/*,.mp3,.wav,.m4a,.ogg,.aac,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.pdf,.txt,.md,.csv,.json,.html,.css,.js,.jsx,.ts,.tsx,.py,.sql,.xml,.yaml,.yml,.docx,.xlsx,.pptx,.zip"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <input
                    ref={imageInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <input
                    ref={codeInputRef}
                    type="file"
                    multiple
                    accept=".html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.json,.sql,.xml,.yaml,.yml,.sh,.md,.txt,.zip,.csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  <div ref={attachMenuContainerRef} className="relative">
                    <AnimatePresence>
                      {attachMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 8, scale: 0.96 }}
                          transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                          style={{ willChange: 'transform, opacity' }}
                          className="kash-glass-panel absolute bottom-full left-0 mb-3 w-[256px] rounded-[22px] p-1.5 z-40 origin-bottom-left"
                        >
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full min-h-[44px] px-3 py-2 rounded-[16px] hover:bg-white/[0.07] active:bg-white/[0.1] flex items-center gap-3 text-left transition-colors cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-slate-200 shrink-0">
                              <FileUp className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-slate-100 leading-tight">
                                Enviar arquivos
                              </p>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                PDF, DOCX, XLSX, ZIP, áudios, fotos, MP4
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => imageInputRef.current?.click()}
                            className="w-full min-h-[44px] px-3 py-2 rounded-[16px] hover:bg-white/[0.07] active:bg-white/[0.1] flex items-center gap-3 text-left transition-colors cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-slate-200 shrink-0">
                              <ImageIcon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-slate-100 leading-tight">
                                Fotos e imagens
                              </p>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                Galeria, PNG, JPG, WebP
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => cameraInputRef.current?.click()}
                            className="w-full min-h-[44px] px-3 py-2 rounded-[16px] hover:bg-white/[0.07] active:bg-white/[0.1] flex items-center gap-3 text-left transition-colors cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-slate-200 shrink-0">
                              <Camera className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-slate-100 leading-tight">
                                Tirar foto
                              </p>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                Usar câmera do aparelho
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => codeInputRef.current?.click()}
                            className="w-full min-h-[44px] px-3 py-2 rounded-[16px] hover:bg-white/[0.07] active:bg-white/[0.1] flex items-center gap-3 text-left transition-colors cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.08] flex items-center justify-center text-slate-200 shrink-0">
                              <FileCode2 className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-slate-100 leading-tight">
                                Arquivos de código
                              </p>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                HTML, JS, TS, Python, JSON
                              </p>
                            </div>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <button
                      type="button"
                      onClick={() => setAttachMenuOpen((prev) => !prev)}
                      aria-label="Adicionar arquivos, fotos ou usar câmera"
                      aria-expanded={attachMenuOpen}
                      title="Adicionar arquivos ou fotos"
                      data-active={attachMenuOpen ? 'true' : undefined}
                      className={`h-[38px] w-[38px] shrink-0 flex items-center justify-center rounded-full transition-colors active:scale-95 cursor-pointer ${
                        attachMenuOpen
                          ? 'kash-ios-pill text-white'
                          : 'kash-ios-glass-pill-subtle text-slate-100 hover:text-white'
                      }`}
                    >
                      <Plus
                        className={`w-[19px] h-[19px] stroke-[2] transition-transform duration-150 ${
                          attachMenuOpen ? 'rotate-45' : 'rotate-0'
                        }`}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    aria-label="Enviar foto da galeria"
                    title="Enviar foto"
                    className="hidden min-[420px]:flex kash-ios-glass-pill-subtle h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-slate-100 hover:text-white transition-colors active:scale-95 cursor-pointer"
                  >
                    <ImageIcon className="w-[18px] h-[18px]" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenTools}
                    aria-label="Abrir ferramentas do chat"
                    className={`h-[38px] px-2.5 sm:px-3 min-w-0 shrink flex items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-colors active:scale-95 cursor-pointer whitespace-nowrap ${
                      activeTool !== 'chat'
                        ? activeToolChipClass
                        : 'kash-ios-glass-pill-subtle text-slate-100 hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {activeTool !== 'chat' && activeToolMeta
                        ? activeToolMeta.shortLabel
                        : 'Ferramentas'}
                    </span>
                  </button>

                  {onChangeIntelligenceMode && (
                    <select
                      aria-label="Modo de inteligência"
                      title={
                        INTELLIGENCE_MODES.find((m) => m.id === intelligenceMode)?.description ||
                        'Modo de inteligência'
                      }
                      value={intelligenceMode}
                      onChange={(e) => onChangeIntelligenceMode(e.target.value as IntelligenceMode)}
                      className={`h-[38px] px-2 sm:px-2.5 rounded-full text-xs font-medium transition-colors cursor-pointer focus:outline-none w-[86px] sm:w-auto sm:max-w-[160px] min-w-0 shrink truncate ${
                        intelligenceMode !== 'auto'
                          ? activeToolChipClass
                          : 'kash-ios-glass-pill-subtle text-slate-100 hover:text-white'
                      }`}
                    >
                      {INTELLIGENCE_MODES.map((m) => (
                        <option key={m.id} value={m.id} className="bg-[#141519] text-white">
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDictateToggle()}
                    disabled={transcribing}
                    aria-label={isRecording ? 'Parar gravação' : 'Ditar por voz'}
                    title={isRecording ? 'Parar gravação' : 'Ditar por voz'}
                    className={`h-[38px] w-[38px] shrink-0 flex items-center justify-center rounded-full transition-colors active:scale-95 cursor-pointer ${
                      isRecording
                        ? 'bg-[#5c1622] border border-red-400/55 text-red-100'
                        : 'kash-ios-glass-pill-subtle text-slate-100 hover:text-white'
                    }`}
                  >
                    {transcribing ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin text-slate-200" />
                    ) : isRecording ? (
                      <MicOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Mic className="w-[18px] h-[18px]" />
                    )}
                  </button>

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={onStopStreaming}
                      aria-label="Interromper resposta"
                      title="Parar"
                      className={`h-[38px] w-[38px] rounded-full flex items-center justify-center active:scale-90 transition-[transform,background-color] duration-150 cursor-pointer ${stopButtonClass}`}
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={!canSend}
                      aria-label="Enviar mensagem"
                      className={`h-[38px] w-[38px] rounded-full flex items-center justify-center transition-[transform,background-color,color,opacity] duration-150 ${sendButtonClass}`}
                    >
                      <ArrowUp className="w-[18px] h-[18px] stroke-[2.4]" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }
  )
);

export const ChatStage: React.FC<ChatStageProps> = memo(({
  userName,
  accentColor,
  activeConversationId = null,
  messages = [],
  pendingUserMessage,
  loadingMessages,
  hasMoreMessages = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
  workspaceFiles = [],
  isStreaming,
  continuingMessageId = null,
  streamingText = '',
  streamingSources = [],
  streamingImages = [],
  streamingTools = [],
  streamingFiles = [],
  activeTool,
  onChangeTool,
  intelligenceMode = 'auto',
  onChangeIntelligenceMode,
  onOpenTools,
  onSendMessage,
  onRegenerate,
  onContinueMessage,
  onStopStreaming,
  onSpeakMessage,
  onStopSpeaking,
  speakingMessageId,
  loadingTtsId,
  onSaveCodeToWorkspace,
  onOpenWorkspace,
  onOpenInStudio,
  onOpenCanvas,
  onTranscribeAudio,
  errorBanner,
  onDismissError,
  onOpenPremium,
  chatSearchOpen = false,
  onCloseChatSearch,
  initialDraftText,
  onClearInitialDraft,
}) => {
  const safeMessages = useMemo(
    () => (Array.isArray(messages) ? messages.filter(Boolean) : []),
    [messages]
  );
  const rawStreamingText = typeof streamingText === 'string' ? streamingText : '';
  const smoothStreamingText = useSmoothStreamingText(
    rawStreamingText,
    Boolean(isStreaming && continuingMessageId == null)
  );
  const smoothContinuingTail = useSmoothStreamingText(
    rawStreamingText,
    Boolean(isStreaming && continuingMessageId != null)
  );
  const safeStreamingText =
    continuingMessageId == null ? smoothStreamingText : rawStreamingText;
  const safeStreamingSources = Array.isArray(streamingSources) ? streamingSources : [];
  const safeStreamingImages = Array.isArray(streamingImages) ? streamingImages : [];
  const safeStreamingTools = Array.isArray(streamingTools) ? streamingTools : [];
  const safeStreamingFiles = Array.isArray(streamingFiles) ? streamingFiles : [];

  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    open: boolean;
    images: LightboxImageItem[];
    index: number;
  }>({ open: false, images: [], index: 0 });

  const openLightbox = useCallback((images: LightboxImageItem[], initialIndex = 0) => {
    if (!images || images.length === 0) return;
    triggerHaptic(6);
    setLightboxState({ open: true, images, index: initialIndex });
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxState((prev) => ({ ...prev, open: false }));
  }, []);

  const composerRef = useRef<ChatComposerHandle | null>(null);
  const dragCounterRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const chatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const isNearBottomRef = useRef(true);
  const showScrollDownRef = useRef(false);
  const scrollEventRafRef = useRef<number | null>(null);
  const streamScrollRafRef = useRef<number | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const pendingPrependScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const prevConvIdRef = useRef<number | null | undefined>(activeConversationId);
  const prevFirstMsgIdRef = useRef<number | null>(null);
  const prevLastMsgIdRef = useRef<number | null>(null);
  const hadPendingUserMsgRef = useRef<boolean>(false);
  const editDraftRef = useRef(editDraft);
  editDraftRef.current = editDraft;

  const isViolet = accentColor === 'violet';

  useEffect(() => {
    if (!initialDraftText) return;
    composerRef.current?.applyPrompt(initialDraftText);
    onClearInitialDraft?.();
  }, [initialDraftText, onClearInitialDraft]);

  const matchedMessageIds = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q || !chatSearchOpen) return [] as number[];
    return safeMessages
      .filter((msg) => {
        const textMatch = String(msg.content || '').toLowerCase().includes(q);
        const attMatch = (msg.attachments || []).some((att) =>
          String(att.name || '').toLowerCase().includes(q)
        );
        return textMatch || attMatch;
      })
      .map((m) => m.id);
  }, [chatSearchOpen, chatSearchQuery, safeMessages]);

  const matchedMessageIdSet = useMemo(() => new Set(matchedMessageIds), [matchedMessageIds]);

  const activeMatchedMessageId =
    matchedMessageIds.length > 0
      ? matchedMessageIds[activeMatchIndex % matchedMessageIds.length]
      : null;

  useEffect(() => {
    if (chatSearchOpen) {
      setActiveMatchIndex(0);
      setTimeout(() => chatSearchInputRef.current?.focus(), 50);
    } else {
      setChatSearchQuery('');
    }
  }, [chatSearchOpen]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [chatSearchQuery]);

  useEffect(() => {
    if (!activeMatchedMessageId || !scrollContainerRef.current) return;
    const node = scrollContainerRef.current.querySelector(
      `[data-msg-id="${activeMatchedMessageId}"]`
    ) as HTMLElement | null;
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeMatchedMessageId, activeMatchIndex]);

  const handleThreadScroll = useCallback(() => {
    if (scrollEventRafRef.current !== null) return;
    scrollEventRafRef.current = requestAnimationFrame(() => {
      scrollEventRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el) return;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      isNearBottomRef.current = distFromBottom < 140;
      const shouldShow = distFromBottom > 240;
      if (shouldShow !== showScrollDownRef.current) {
        showScrollDownRef.current = shouldShow;
        setShowScrollDown(shouldShow);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollEventRafRef.current !== null) cancelAnimationFrame(scrollEventRafRef.current);
      if (streamScrollRafRef.current !== null) cancelAnimationFrame(streamScrollRafRef.current);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const convChanged = activeConversationId !== prevConvIdRef.current;
    const firstId = safeMessages[0]?.id ?? null;
    const lastId = safeMessages[safeMessages.length - 1]?.id ?? null;
    const prevLastId = prevLastMsgIdRef.current;
    const wasPrepend =
      !convChanged &&
      pendingPrependScrollRef.current !== null &&
      prevLastId !== null &&
      lastId === prevLastId &&
      firstId !== prevFirstMsgIdRef.current;
    const userJustSent = Boolean(pendingUserMessage) && !hadPendingUserMsgRef.current;

    prevConvIdRef.current = activeConversationId;
    prevFirstMsgIdRef.current = firstId;
    prevLastMsgIdRef.current = lastId;
    hadPendingUserMsgRef.current = Boolean(pendingUserMessage);

    if (convChanged) {
      pendingPrependScrollRef.current = null;
      isNearBottomRef.current = true;
      showScrollDownRef.current = false;
      setShowScrollDown(false);
      const rafId = requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      });
      return () => cancelAnimationFrame(rafId);
    }

    if (wasPrepend && pendingPrependScrollRef.current) {
      const snap = pendingPrependScrollRef.current;
      pendingPrependScrollRef.current = null;
      const rafId = requestAnimationFrame(() => {
        const delta = el.scrollHeight - snap.prevHeight;
        el.scrollTop = Math.max(0, snap.prevTop + delta);
      });
      return () => cancelAnimationFrame(rafId);
    }

    pendingPrependScrollRef.current = null;

    if (userJustSent) {
      isNearBottomRef.current = true;
      const rafId = requestAnimationFrame(() => {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      });
      return () => cancelAnimationFrame(rafId);
    }

    if (lastId !== prevLastId && isNearBottomRef.current) {
      const rafId = requestAnimationFrame(() => {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [activeConversationId, safeMessages, pendingUserMessage]);

  const handleLoadOlderClick = useCallback(async () => {
    if (!onLoadOlderMessages || loadingOlderMessages) return;
    const el = scrollContainerRef.current;
    if (el) {
      pendingPrependScrollRef.current = {
        prevHeight: el.scrollHeight,
        prevTop: el.scrollTop,
      };
    }
    try {
      await onLoadOlderMessages();
    } catch {
      pendingPrependScrollRef.current = null;
    }
  }, [onLoadOlderMessages, loadingOlderMessages]);

  useEffect(() => {
    if (!isStreaming || !isNearBottomRef.current) return;
    if (streamScrollRafRef.current !== null) return;
    streamScrollRafRef.current = requestAnimationFrame(() => {
      streamScrollRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el || !isNearBottomRef.current) return;
      el.scrollTop = el.scrollHeight;
    });
  }, [smoothStreamingText, smoothContinuingTail, isStreaming]);

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    const dropped = Array.from(e.dataTransfer?.files || []);
    if (dropped.length > 0) {
      void composerRef.current?.appendFiles(dropped);
    }
  };

  const copyText = useCallback(async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  }, []);

  const handleStartEdit = useCallback((id: number, content: string) => {
    setEditingMsgId(id);
    setEditDraft(content);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingMsgId(null);
  }, []);

  const handleSubmitEdit = useCallback(
    async (msg: ChatMessage) => {
      const nextText = editDraftRef.current.trim();
      setEditingMsgId(null);
      if (nextText) {
        await onSendMessage({
          text: nextText,
          attachments: msg.attachments || [],
          editMessageId: msg.id,
        });
      }
    },
    [onSendMessage]
  );

  const quickStarters: Array<{
    tool: ToolId;
    title: string;
    prompt: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      tool: 'video_generation',
      title: 'Criar vídeo grátis',
      prompt: 'Crie um vídeo cinematográfico de um carro esportivo iluminado por luzes neon dirigindo na chuva à noite.',
      icon: Video,
    },
    {
      tool: 'web_search',
      title: 'Pesquisa atualizada',
      prompt: 'Quais são as principais novidades de tecnologia e IA desta semana?',
      icon: Globe,
    },
    {
      tool: 'coding',
      title: 'Programação e projeto',
      prompt: 'Crie uma página HTML responsiva moderna de portfólio em um único arquivo pronto para baixar.',
      icon: Code2,
    },
    {
      tool: 'document_analysis',
      title: 'Analisar documento',
      prompt: 'Vou anexar um PDF ou documento para você extrair os pontos principais.',
      icon: FileSearch,
    },
  ];

  const renderedMessages = useMemo(
    () =>
      safeMessages.map((msg) => {
        const isContinuingThis = Boolean(isStreaming && continuingMessageId === msg.id);
        return (
          <MessageRow
            key={msg.id}
            msg={msg}
            accentColor={accentColor}
            workspaceFiles={workspaceFiles}
            isCopied={copiedId === msg.id}
            isEditing={editingMsgId === msg.id}
            editDraft={editingMsgId === msg.id ? editDraft : ''}
            isStreaming={isStreaming}
            isContinuingThis={isContinuingThis}
            continuingTail={isContinuingThis ? smoothContinuingTail : ''}
            isSpeaking={speakingMessageId === msg.id}
            isLoadingTts={loadingTtsId === msg.id}
            onCopy={copyText}
            onStartEdit={handleStartEdit}
            onChangeEditDraft={setEditDraft}
            onCancelEdit={handleCancelEdit}
            onSubmitEdit={handleSubmitEdit}
            onRegenerate={onRegenerate}
            onContinueMessage={onContinueMessage}
            onStopStreaming={onStopStreaming}
            onSpeakMessage={onSpeakMessage}
            onStopSpeaking={onStopSpeaking}
            onSaveCodeToWorkspace={onSaveCodeToWorkspace}
            onOpenWorkspace={onOpenWorkspace}
            onOpenInStudio={onOpenInStudio}
            onOpenCanvas={onOpenCanvas}
            onOpenLightbox={openLightbox}
            isSearchMatch={matchedMessageIdSet.has(msg.id)}
            isActiveSearchMatch={activeMatchedMessageId === msg.id}
          />
        );
      }),
    [
      safeMessages,
      accentColor,
      workspaceFiles,
      copiedId,
      editingMsgId,
      editDraft,
      isStreaming,
      continuingMessageId,
      continuingMessageId != null ? smoothContinuingTail : '',
      speakingMessageId,
      loadingTtsId,
      copyText,
      handleStartEdit,
      handleCancelEdit,
      handleSubmitEdit,
      onRegenerate,
      onContinueMessage,
      onStopStreaming,
      onSpeakMessage,
      onStopSpeaking,
      onSaveCodeToWorkspace,
      onOpenWorkspace,
      onOpenInStudio,
      onOpenCanvas,
      openLightbox,
      matchedMessageIdSet,
      activeMatchedMessageId,
    ]
  );

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex-1 flex flex-col overflow-hidden relative bg-transparent transition-colors duration-200"
    >
      <div
        aria-hidden="true"
        style={{ transform: 'translateZ(0)' }}
        className={`pointer-events-none absolute inset-0 ${
          accentColor === 'violet'
            ? 'bg-[radial-gradient(ellipse_at_top,_rgba(124,58,237,0.12),_transparent_54%),radial-gradient(ellipse_at_bottom,_rgba(59,130,246,0.06),_transparent_50%)]'
            : accentColor === 'electric'
            ? 'bg-[radial-gradient(ellipse_at_top,_rgba(59,130,246,0.12),_transparent_54%),radial-gradient(ellipse_at_bottom,_rgba(124,58,237,0.06),_transparent_50%)]'
            : accentColor === 'white' || accentColor === 'carbon'
            ? 'bg-[radial-gradient(ellipse_at_top,_rgba(255,255,255,0.05),_transparent_54%)]'
            : 'bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.1),_transparent_54%),radial-gradient(ellipse_at_bottom,_rgba(16,185,129,0.04),_transparent_50%)]'
        }`}
      />
      <AnimatePresence>
        {isDraggingFiles && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute inset-3 z-50 rounded-[28px] border border-dashed border-blue-300/35 kash-glass-panel flex flex-col items-center justify-center gap-3 text-center px-6"
          >
            <div className="w-12 h-12 rounded-2xl kash-glass-control flex items-center justify-center text-white">
              <FileUp className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                Solte arquivos ou imagens aqui
              </p>
              <p className="text-xs text-slate-400 mt-1">
                PDFs, documentos, códigos e fotografias até 20 MB
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {chatSearchOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.16 }}
            className="absolute top-[58px] inset-x-0 px-3.5 sm:px-6 py-2.5 kash-liquid-header z-20"
          >
            <div className="max-w-3xl mx-auto flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={chatSearchInputRef}
                  type="text"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') onCloseChatSearch?.();
                    if (e.key === 'Enter' && matchedMessageIds.length > 0) {
                      setActiveMatchIndex((i) => (i + 1) % matchedMessageIds.length);
                    }
                  }}
                  placeholder="Buscar palavras ou mensagens neste chat..."
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#0e1015] border border-white/[0.14] text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/30"
                />
              </div>

              {chatSearchQuery.trim() && (
                <span className="text-xs text-slate-400 whitespace-nowrap px-1.5">
                  {matchedMessageIds.length > 0
                    ? `${(activeMatchIndex % matchedMessageIds.length) + 1} de ${matchedMessageIds.length}`
                    : '0 resultados'}
                </span>
              )}

              <button
                type="button"
                disabled={matchedMessageIds.length === 0}
                onClick={() =>
                  setActiveMatchIndex((i) =>
                    matchedMessageIds.length > 0
                      ? (i - 1 + matchedMessageIds.length) % matchedMessageIds.length
                      : 0
                  )
                }
                aria-label="Resultado anterior"
                className="min-h-[38px] min-w-[38px] rounded-xl kash-ios-glass-pill-subtle text-slate-200 disabled:opacity-40 flex items-center justify-center cursor-pointer"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={matchedMessageIds.length === 0}
                onClick={() =>
                  setActiveMatchIndex((i) =>
                    matchedMessageIds.length > 0 ? (i + 1) % matchedMessageIds.length : 0
                  )
                }
                aria-label="Próximo resultado"
                className="min-h-[38px] min-w-[38px] rounded-xl kash-ios-glass-pill-subtle text-slate-200 disabled:opacity-40 flex items-center justify-center cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onCloseChatSearch?.()}
                aria-label="Fechar busca no chat"
                className="min-h-[38px] min-w-[38px] rounded-xl kash-ios-glass-pill-subtle text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {errorBanner && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.2 }}
            role="alert"
            className={`absolute ${chatSearchOpen ? 'top-[122px]' : 'top-[68px]'} inset-x-3.5 sm:inset-x-4 max-w-3xl mx-auto z-20 rounded-2xl border border-red-400/45 bg-[#281117] px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-red-50 shadow-2xl`}
          >
            <span className="flex-1 min-w-0">{errorBanner}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenPremium &&
                /kash (pro|ultra|premium)|plano|cota|upgrade|limite diário|limite mensal/i.test(
                  errorBanner
                ) && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismissError();
                      onOpenPremium();
                    }}
                    className="px-3 py-1 rounded-lg bg-gradient-to-r from-blue-500 to-violet-500 hover:from-blue-400 hover:to-violet-400 text-white text-xs font-semibold cursor-pointer"
                  >
                    Ver planos
                  </button>
                )}
              {!isStreaming && safeMessages[safeMessages.length - 1]?.role === 'user' && (
                <button
                  type="button"
                  onClick={() => {
                    const lastUser = safeMessages[safeMessages.length - 1];
                    if (lastUser?.role === 'user') {
                      void onSendMessage({
                        text: lastUser.content || '',
                        attachments: lastUser.attachments || [],
                        editMessageId: lastUser.id,
                      });
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-[#06070a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Tentar novamente</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDismissError}
                className="p-1.5 rounded-full hover:bg-white/[0.1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrollable Message Thread (glides cleanly beneath floating Preto Carbono Liquid Glass pills & composer) */}
      <div
        ref={scrollContainerRef}
        onScroll={handleThreadScroll}
        className={`flex-1 overflow-y-auto kash-scroll px-3.5 sm:px-6 ${
          chatSearchOpen ? 'pt-[130px]' : 'pt-[74px]'
        } pb-[164px] sm:pb-[176px]`}
      >
        <div className="max-w-3xl mx-auto">
          {loadingMessages ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
              <Loader2
                className={`w-6 h-6 animate-spin ${
                  accentColor === 'electric'
                    ? 'text-blue-400'
                    : accentColor === 'violet'
                    ? 'text-violet-400'
                    : accentColor === 'white' || accentColor === 'carbon'
                    ? 'text-slate-200'
                    : 'text-emerald-400'
                }`}
              />
              <span className="text-xs">Carregando conversa...</span>
            </div>
          ) : safeMessages.length === 0 && !pendingUserMessage && !isStreaming ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="py-5 sm:py-12 flex flex-col items-center text-center"
            >
              <div className="relative mb-4 sm:mb-5">
                <div
                  aria-hidden="true"
                  className={`absolute -inset-6 rounded-full ${
                    accentColor === 'violet'
                      ? 'bg-[radial-gradient(circle,_rgba(124,58,237,0.3)_0%,_transparent_70%)]'
                      : accentColor === 'electric'
                      ? 'bg-[radial-gradient(circle,_rgba(59,130,246,0.28)_0%,_transparent_70%)]'
                      : accentColor === 'white' || accentColor === 'carbon'
                      ? 'bg-[radial-gradient(circle,_rgba(255,255,255,0.14)_0%,_transparent_70%)]'
                      : 'bg-[radial-gradient(circle,_rgba(16,185,129,0.24)_0%,_transparent_70%)]'
                  }`}
                />
                <img
                  src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                  alt="Kash IA"
                  referrerPolicy="no-referrer"
                  className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-[18px] sm:rounded-[20px] object-cover border border-white/15 shadow-2xl"
                />
              </div>

              <h1 className="font-display text-xl sm:text-3xl font-bold text-white tracking-tight text-balance">
                Olá, {userName.split(' ')[0]}. Como posso ajudar?
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-2 max-w-md leading-relaxed">
                Converse por texto ou voz, envie imagens e PDFs, pesquise na internet ou crie projetos completos.
              </p>

              <div className="mt-5 sm:mt-7 grid grid-cols-2 gap-2.5 w-full max-w-xl text-left">
                {quickStarters.map((starter, idx) => {
                  const Icon = starter.icon;
                  return (
                    <motion.button
                      key={starter.tool}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.04 + idx * 0.03, duration: 0.2 }}
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => {
                        onChangeTool(starter.tool);
                        composerRef.current?.applyPrompt(starter.prompt);
                      }}
                      className="kash-ios-glass-item p-3 sm:p-3.5 rounded-[20px] flex flex-col items-start gap-1.5 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 w-full min-w-0">
                        <div
                          className={`w-8 h-8 rounded-[10px] sm:rounded-[11px] flex items-center justify-center shrink-0 ${
                            accentColor === 'violet'
                              ? 'bg-violet-500/20 text-violet-200'
                              : accentColor === 'electric'
                              ? 'bg-blue-500/20 text-blue-200'
                              : accentColor === 'white' || accentColor === 'carbon'
                              ? 'bg-white/[0.12] text-slate-100'
                              : 'bg-emerald-500/20 text-emerald-200'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <p className="text-[12.5px] sm:text-[13px] font-semibold text-white leading-tight line-clamp-2">
                          {starter.title}
                        </p>
                      </div>
                      <p className="text-[11px] text-slate-300 line-clamp-1 sm:line-clamp-2 leading-snug w-full">
                        {starter.prompt}
                      </p>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          ) : (
            <div className="space-y-6 pb-6">
              {hasMoreMessages && onLoadOlderMessages && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingOlderMessages}
                    onClick={() => void handleLoadOlderClick()}
                    className="kash-ios-glass-item min-h-[36px] px-4 py-1.5 rounded-full text-xs font-medium text-slate-100 hover:text-white flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {loadingOlderMessages ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                        <span>Carregando anteriores...</span>
                      </>
                    ) : (
                      <span>Carregar mensagens anteriores</span>
                    )}
                  </button>
                </div>
              )}
              {renderedMessages}

              {/* Optimistic User Bubble immediately on Send */}
              <AnimatePresence>
                {pendingUserMessage && (() => {
                  const pAtts = pendingUserMessage.attachments || [];
                  const pImageAtts = pAtts.filter(
                    (att) => att.mimeType.startsWith('image/') && Boolean(att.dataBase64)
                  );
                  const pOtherAtts = pAtts.filter(
                    (att) => !(att.mimeType.startsWith('image/') && Boolean(att.dataBase64))
                  );
                  const pLightboxItems: LightboxImageItem[] = pImageAtts.map((att) => ({
                    src: `data:${att.mimeType};base64,${att.dataBase64}`,
                    alt: att.name,
                    filename: att.name,
                    subtitle: 'Enviada por você',
                  }));
                  const hasPendingText = Boolean(pendingUserMessage.text?.trim());
                  const hasPendingImages = pLightboxItems.length > 0;

                  return (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="flex justify-end"
                    >
                      <div
                        className={`${
                          isViolet
                            ? 'kash-glass-bubble-user kash-glass-bubble-user-violet'
                            : 'kash-glass-bubble-user'
                        } max-w-[85%] sm:max-w-[74%] rounded-[22px] rounded-br-[6px] ${
                          hasPendingImages ? 'p-1.5' : 'px-4 py-2.5'
                        } text-[15px] text-slate-50 overflow-hidden`}
                      >
                        {hasPendingImages && (
                          <div
                            className={
                              pLightboxItems.length === 1
                                ? 'flex flex-col'
                                : 'grid grid-cols-2 gap-1.5 max-w-[340px]'
                            }
                          >
                            {pLightboxItems.map((item, idx) => (
                              <button
                                key={pImageAtts[idx].id}
                                type="button"
                                onClick={() => openLightbox(pLightboxItems, idx)}
                                aria-label={`Ver ${item.alt} em tela cheia`}
                                className={`group/img relative overflow-hidden bg-black/40 border border-white/[0.1] cursor-zoom-in text-left ${
                                  pLightboxItems.length === 1
                                    ? 'rounded-[17px] max-w-[320px]'
                                    : 'rounded-[16px] aspect-square'
                                }`}
                              >
                                <img
                                  src={item.src}
                                  alt={item.alt || 'Foto enviada'}
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className={
                                    pLightboxItems.length === 1
                                      ? 'w-full max-h-72 object-cover'
                                      : 'w-full h-full object-cover'
                                  }
                                />
                                <span className="pointer-events-none absolute bottom-2 right-2 w-7 h-7 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover/img:opacity-100 transition-opacity">
                                  <Maximize2 className="w-3.5 h-3.5" />
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {pOtherAtts.length > 0 && (
                          <div
                            className={`flex flex-wrap gap-1.5 ${
                              hasPendingImages ? 'px-2 pt-2' : ''
                            } ${hasPendingText ? 'mb-2' : ''}`}
                          >
                            {pOtherAtts.map((att) => {
                              const isAudio =
                                att.mimeType?.startsWith('audio/') ||
                                /\.(mp3|wav|m4a|ogg|aac|flac|opus)$/i.test(att.name);
                              const audioSrc = isAudio
                                ? att.dataBase64
                                  ? `data:${att.mimeType || 'audio/mpeg'};base64,${att.dataBase64}`
                                  : ''
                                : '';
                              return (
                                <div
                                  key={att.id}
                                  className="flex flex-col gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/[0.12] text-xs text-slate-100"
                                >
                                  <div className="flex items-center gap-2">
                                    {isAudio ? (
                                      <AudioLines className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                                    )}
                                    <span className="truncate max-w-[180px]">{att.name}</span>
                                  </div>
                                  {audioSrc && (
                                    <audio
                                      controls
                                      preload="metadata"
                                      src={audioSrc}
                                      className="w-full max-w-[240px] h-8"
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {hasPendingText && (
                          <p
                            className={`whitespace-pre-wrap leading-relaxed tracking-[-0.005em] ${
                              hasPendingImages ? 'px-2.5 pt-2 pb-1.5' : ''
                            }`}
                          >
                            {pendingUserMessage.text}
                          </p>
                        )}
                      </div>
                    </motion.div>
                  );
                })()}
              </AnimatePresence>

              {/* Smooth Streaming / Thinking State */}
              <AnimatePresence>
                {isStreaming && continuingMessageId == null && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="flex gap-3 justify-start"
                  >
                    <div className="w-8 h-8 rounded-[11px] overflow-hidden border border-white/15 bg-[#0e1017] shrink-0 mt-0.5 hidden sm:block">
                      <img
                        src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                        alt="Kash IA"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-3">
                      {safeStreamingTools.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {safeStreamingTools.map((ev, idx) => (
                            <div
                              key={`${ev.toolName}-${idx}`}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium ${
                                ev.status === 'error'
                                  ? 'bg-red-500/10 border-red-400/30 text-red-200'
                                  : ev.status === 'completed'
                                  ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                                  : 'bg-blue-500/10 border-blue-400/30 text-blue-200'
                              }`}
                            >
                              {ev.status === 'running' ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              <span>{ev.label}</span>
                              {ev.detail && <span className="text-slate-400">· {ev.detail}</span>}
                            </div>
                          ))}
                        </div>
                      )}

                      {!safeStreamingText && safeStreamingImages.length === 0 ? (
                        <div className="kash-ios-glass-item inline-flex items-center gap-2.5 px-4 py-2 rounded-full">
                          <Loader2
                            className={`w-4 h-4 animate-spin ${
                              accentColor === 'electric'
                                ? 'text-blue-400'
                                : accentColor === 'violet'
                                ? 'text-violet-400'
                                : accentColor === 'white' || accentColor === 'carbon'
                                ? 'text-slate-200'
                                : 'text-emerald-400'
                            }`}
                          />
                          <span className="text-xs font-medium kash-shimmer-text">
                            {safeStreamingTools.some((t) => t.status === 'running')
                              ? 'Executando ferramentas da KASH IA...'
                              : 'Kash IA está pensando...'}
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {safeStreamingImages.length > 0 && (() => {
                            const streamItems: LightboxImageItem[] = safeStreamingImages.map(
                              (src, idx) => ({
                                src: resolveApiUrl(src),
                                alt: 'Imagem gerada',
                                filename: `kash_imagem_${idx + 1}.png`,
                                subtitle: 'Criada pela KASH IA',
                              })
                            );
                            return (
                              <div
                                className={`grid gap-3 ${
                                  streamItems.length === 1
                                    ? 'grid-cols-1 max-w-md'
                                    : 'grid-cols-1 sm:grid-cols-2'
                                }`}
                              >
                                {streamItems.map((item, i) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() => openLightbox(streamItems, i)}
                                    aria-label="Ver imagem gerada em tela cheia"
                                    className="group relative rounded-[22px] overflow-hidden border border-white/[0.12] bg-[#0e1017] cursor-zoom-in text-left"
                                  >
                                    <img
                                      src={item.src}
                                      alt={item.alt || 'Imagem gerada'}
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-auto object-cover"
                                    />
                                    <span className="pointer-events-none absolute top-3 right-3 w-8 h-8 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                      <Maximize2 className="w-3.5 h-3.5" />
                                    </span>
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                          <MarkdownRenderer
                            content={safeStreamingText}
                            streaming
                            workspaceFiles={workspaceFiles}
                            onOpenWorkspace={onOpenWorkspace}
                            onOpenInStudio={onOpenInStudio}
                            onOpenImage={(src, alt) =>
                              openLightbox(
                                [{ src, alt: alt || 'Imagem na resposta', subtitle: 'KASH IA' }],
                                0
                              )
                            }
                          />
                          {(() => {
                            const unembeddedFiles = safeStreamingFiles.filter(
                              (file) => !safeStreamingText.includes(`<<<SAVED_FILE:${file.id}:`)
                            );
                            if (unembeddedFiles.length === 0) return null;
                            return (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {unembeddedFiles.map((file) => (
                                  <button
                                    key={file.id}
                                    type="button"
                                    onClick={() =>
                                      void downloadWorkspaceFileFromServer(file.id, file.filename)
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-xs text-emerald-200 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span className="font-mono">{file.filename}</span>
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                          {safeStreamingSources.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-2">
                              {safeStreamingSources.map((src, i) => (
                                <a
                                  key={i}
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full ios-card border border-white/[0.08] text-xs text-blue-300"
                                >
                                  <span className="truncate max-w-[200px]">{src.title}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ))}
                            </div>
                          )}
                          <div className="inline-flex items-center gap-2 pt-0.5 text-[11px] text-slate-400">
                            <span
                              className={`w-2 h-2 rounded-full kash-live-dot ${
                                accentColor === 'electric'
                                  ? 'bg-blue-400'
                                  : accentColor === 'violet'
                                  ? 'bg-violet-400'
                                  : accentColor === 'white' || accentColor === 'carbon'
                                  ? 'bg-white'
                                  : 'bg-emerald-400'
                              }`}
                            />
                            <span>Gerando resposta em tempo real</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div ref={bottomAnchorRef} />
            </div>
          )}
        </div>
      </div>

      {/* Floating Scroll-to-Bottom Glass Pill Button */}
      <AnimatePresence>
        {showScrollDown && safeMessages.length > 0 && (
          <motion.button
            initial={{ opacity: 0, y: 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={() => {
              const el = scrollContainerRef.current;
              if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            }}
            aria-label="Rolar para a mensagem mais recente"
            className="kash-ios-pill absolute right-4 sm:right-8 bottom-[138px] z-20 w-11 h-11 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-white cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Floating Preto Carbono Apple Liquid Glass Composer */}
      <ChatComposer
        ref={composerRef}
        activeTool={activeTool}
        intelligenceMode={intelligenceMode}
        accentColor={accentColor}
        isStreaming={isStreaming}
        onChangeTool={onChangeTool}
        onChangeIntelligenceMode={onChangeIntelligenceMode}
        onOpenTools={onOpenTools}
        onSendMessage={onSendMessage}
        onStopStreaming={onStopStreaming}
        onTranscribeAudio={onTranscribeAudio}
        onOpenLightbox={openLightbox}
      />

      {/* Fullscreen Image Viewer (user photos + AI generated images + previews) */}
      <ImageLightboxModal
        open={lightboxState.open}
        images={lightboxState.images}
        initialIndex={lightboxState.index}
        onClose={closeLightbox}
      />
    </div>
  );
});
