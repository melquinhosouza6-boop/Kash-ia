import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth';
import {
  Archive,
  ArchiveRestore,
  Brain,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Fingerprint,
  FolderKanban,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Pin,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { apiFetch, downloadWorkspaceFileFromServer, resolveApiUrl } from '../lib/api.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useShareInstallLink } from '../hooks/useShareInstallLink.ts';
import {
  RESPONSE_LANGUAGES,
  normalizeResponseLanguage,
  type Conversation,
  type MessageAttachment,
  type UserPreferences,
  type UserProfile,
  type WorkspaceFile,
} from '../types/kash.ts';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-lg',
  children,
}) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-[70] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: 24, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 20, opacity: 0, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 460, damping: 36 }}
          style={{ willChange: 'transform, opacity' }}
          onClick={(e) => e.stopPropagation()}
          className={`w-full ${maxWidth} kash-glass-panel rounded-t-3xl sm:rounded-3xl max-h-[86vh] flex flex-col overflow-hidden`}
        >
          <div className="sm:hidden w-10 h-1.5 bg-white/30 rounded-full mx-auto mt-3" />
          <div className="px-5 py-4 border-b border-white/[0.1] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-white truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-300 mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] rounded-full kash-glass-control text-slate-200 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 overflow-y-auto kash-scroll pb-safe">{children}</div>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

// 1. Share Conversation Modal
export const ShareConversationModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversation: Conversation | null;
}> = ({ open, onClose, conversation }) => {
  const [loading, setLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !conversation) return;
    let active = true;
    setError(null);
    setCopied(false);
    setLoading(true);
    apiFetch<{ sharePath: string }>(`/api/conversations/${conversation.id}/share`, {
      method: 'POST',
    })
      .then((res) => {
        if (!active) return;
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        setShareUrl(`${origin}${res.sharePath}`);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Não foi possível gerar o link.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, conversation]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setError('Copie o link manualmente abaixo.');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !conversation) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `KASH IA · ${conversation.title}`,
          text: `Confira esta conversa na KASH IA: ${conversation.title}`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopy();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Compartilhar conversa"
      subtitle={conversation?.title}
    >
      {loading ? (
        <div className="py-10 flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-slate-200" />
          <span className="text-xs">Gerando link público de leitura...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
          {error}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-slate-400 leading-relaxed">
            Qualquer pessoa com este link poderá visualizar uma cópia somente leitura desta conversa, sem acesso aos seus dados privados ou outras conversas.
          </p>
          <div className="rounded-2xl bg-[#0e0f13] border border-white/[0.08] p-3 flex items-center gap-2">
            <Link2 className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-xs text-slate-200 truncate flex-1 select-all">
              {shareUrl}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex-1 min-h-[44px] px-4 rounded-xl kash-glass-control text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Link copiado' : 'Copiar link'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Enviar</span>
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
};

// 2. Real Lock / Unlock Authentication Modal
const WEBAUTHN_CRED_KEY = 'kash_webauthn_cred_id';

export const LockAuthModal: React.FC<{
  open: boolean;
  mode: 'unlock_open' | 'unlock_disable' | 'enable_lock';
  conversation: Conversation | null;
  profile: UserProfile;
  onClose: () => void;
  onVerified: () => Promise<void> | void;
}> = ({ open, mode, conversation, profile, onClose, onVerified }) => {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasWebAuthn =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials);

  const hasLocalBiometric =
    hasWebAuthn && Boolean(localStorage.getItem(WEBAUTHN_CRED_KEY));

  useEffect(() => {
    if (open) {
      setPassword('');
      setError(null);
      setLoading(false);
    }
  }, [open, conversation?.id]);

  const handlePasswordVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Digite sua senha da conta.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await apiFetch('/api/auth/verify-lock', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      await onVerified();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Senha incorreta.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleVerify = async () => {
    const user = auth.currentUser;
    if (!user) {
      setError('Sessão Google indisponível neste dispositivo.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const provider = new GoogleAuthProvider();
      await reauthenticateWithPopup(user, provider);
      const freshToken = await user.getIdToken(true);
      await apiFetch('/api/auth/verify-lock', {
        method: 'POST',
        body: JSON.stringify({ firebaseFreshToken: freshToken }),
      });
      await onVerified();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Confirmação com Google cancelada ou indisponível.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEnrollOrUseBiometric = async () => {
    if (!hasWebAuthn) {
      setError('Biometria / chave de acesso não suportada neste navegador.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const storedId = localStorage.getItem(WEBAUTHN_CRED_KEY);
      if (!storedId) {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = new TextEncoder().encode(profile.uid.slice(0, 32));
        const cred = (await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: 'KASH IA' },
            user: {
              id: userId,
              name: profile.email,
              displayName: profile.displayName,
            },
            pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
            authenticatorSelection: {
              authenticatorAttachment: 'platform',
              userVerification: 'required',
            },
            timeout: 45000,
          },
        })) as PublicKeyCredential | null;
        if (!cred) throw new Error('Verificação cancelada.');
        const rawBytes = new Uint8Array(cred.rawId);
        const b64 = btoa(String.fromCharCode(...rawBytes));
        localStorage.setItem(WEBAUTHN_CRED_KEY, b64);
      } else {
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const binStr = atob(storedId);
        const idBytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) idBytes[i] = binStr.charCodeAt(i);
        const assertion = await navigator.credentials.get({
          publicKey: {
            challenge,
            allowCredentials: [{ id: idBytes, type: 'public-key' }],
            userVerification: 'required',
            timeout: 45000,
          },
        });
        if (!assertion) throw new Error('Verificação cancelada.');
      }
      await onVerified();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar a biometria do aparelho.'
      );
    } finally {
      setLoading(false);
    }
  };

  const titleText =
    mode === 'enable_lock'
      ? 'Bloquear conversa'
      : mode === 'unlock_disable'
      ? 'Desativar bloqueio'
      : 'Conversa protegida';

  const descText =
    mode === 'enable_lock'
      ? 'Confirme sua identidade para ativar a proteção por autenticação nesta conversa.'
      : 'Esta conversa está bloqueada. Confirme sua identidade para continuar.';

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={titleText}
      subtitle={conversation?.title}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#0e0f13] border border-white/[0.08]">
          <Lock className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />
          <p className="text-xs text-slate-300 leading-relaxed">{descText}</p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        {profile.hasPassword && (
          <form onSubmit={(e) => void handlePasswordVerify(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Senha da conta ({profile.email})
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                autoFocus
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0e0f13] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/40"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Confirmar com senha</span>
            </button>
          </form>
        )}

        {!profile.hasPassword && auth.currentUser && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleVerify()}
            className="w-full min-h-[44px] rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Confirmar com conta Google</span>
          </button>
        )}

        {hasWebAuthn && (mode === 'enable_lock' || hasLocalBiometric) && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleEnrollOrUseBiometric()}
            className="w-full min-h-[44px] rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Fingerprint className="w-4 h-4" />
            <span>
              {hasLocalBiometric
                ? 'Desbloquear com biometria do aparelho'
                : 'Ativar biometria deste aparelho'}
            </span>
          </button>
        )}
      </div>
    </ModalShell>
  );
};

// 3. Assign Conversation to Project Modal
export const ProjectAssignModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversation: Conversation | null;
  existingProjects: string[];
  onSaveProject: (conversationId: number, projectName: string) => Promise<void>;
}> = ({ open, onClose, conversation, existingProjects, onSaveProject }) => {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(conversation?.projectName || '');
    }
  }, [open, conversation]);

  const handleSave = async (targetName: string) => {
    if (!conversation) return;
    setSaving(true);
    try {
      await onSaveProject(conversation.id, targetName.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Adicionar ao projeto"
      subtitle={conversation?.title}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do projeto (ex: Trabalho, Faculdade)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0e0f13] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/40"
          />
          <button
            type="button"
            disabled={saving || !name.trim()}
            onClick={() => void handleSave(name)}
            className="min-h-[44px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            Salvar
          </button>
        </div>

        {existingProjects.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-400">Projetos existentes</p>
            <div className="space-y-1 max-h-52 overflow-y-auto kash-scroll">
              {existingProjects.map((proj) => {
                const isCurrent = conversation?.projectName === proj;
                return (
                  <button
                    key={proj}
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave(proj)}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between gap-2 text-left text-sm transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-white/[0.12] text-white font-semibold'
                        : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <FolderKanban className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="truncate">{proj}</span>
                    </span>
                    {isCurrent && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {conversation?.projectName && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave('')}
            className="w-full min-h-[42px] rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-slate-300 cursor-pointer"
          >
            Remover do projeto atual
          </button>
        )}
      </div>
    </ModalShell>
  );
};

// 4. Conversation Sent Attachments Modal
export const ConversationAttachmentsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversation: Conversation | null;
}> = ({ open, onClose, conversation }) => {
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<
    Array<MessageAttachment & { messageId: number; createdAt: string }>
  >([]);
  const [generatedImages, setGeneratedImages] = useState<
    Array<{ id: string; dataUrl: string; createdAt: string }>
  >([]);
  const [files, setFiles] = useState<WorkspaceFile[]>([]);

  useEffect(() => {
    if (!open || !conversation) return;
    let active = true;
    setLoading(true);
    apiFetch<{
      messageAttachments: Array<MessageAttachment & { messageId: number; createdAt: string }>;
      generatedImages: Array<{ id: string; dataUrl: string; createdAt: string }>;
      workspaceFiles: WorkspaceFile[];
    }>(`/api/conversations/${conversation.id}/attachments`)
      .then((res) => {
        if (!active) return;
        setAttachments(res.messageAttachments || []);
        setGeneratedImages(res.generatedImages || []);
        setFiles(res.workspaceFiles || []);
      })
      .catch(() => {
        if (!active) return;
        setAttachments([]);
        setGeneratedImages([]);
        setFiles([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, conversation]);

  const downloadDataUrl = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const downloadTextFile = async (file: WorkspaceFile) => {
    if (file.isBinary || file.mediaUrl || !file.content) {
      await downloadWorkspaceFileFromServer(file.id, file.filename);
      return;
    }
    const blob = new Blob([file.content], { type: file.mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    downloadDataUrl(url, file.filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const totalCount = attachments.length + generatedImages.length + files.length;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Arquivos enviados"
      subtitle={conversation?.title}
    >
      {loading ? (
        <div className="py-10 flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-slate-200" />
          <span className="text-xs">Carregando anexos desta conversa...</span>
        </div>
      ) : totalCount === 0 ? (
        <div className="py-10 text-center space-y-2">
          <Paperclip className="w-7 h-7 text-slate-500 mx-auto" />
          <p className="text-sm font-medium text-slate-200">
            Nenhum arquivo enviado nesta conversa
          </p>
          <p className="text-xs text-slate-400">
            Imagens, PDFs e documentos anexados ou gerados aqui aparecerão nesta lista.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {attachments.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">
                Anexos enviados ({attachments.length})
              </p>
              {attachments.map((att) => {
                const resolvedSrc =
                  (att.mediaUrl ? resolveApiUrl(att.mediaUrl) : '') ||
                  (att.dataBase64 ? `data:${att.mimeType};base64,${att.dataBase64}` : '');
                const downloadHref = att.mediaUrl ? resolveApiUrl(`${att.mediaUrl}?download=1`) : resolvedSrc;
                const isImg = Boolean(att.mimeType?.startsWith('image/') && resolvedSrc);
                return (
                  <div
                    key={`${att.messageId}_${att.id}`}
                    className="p-3 rounded-2xl bg-[#0e0f13] border border-white/[0.08] flex items-center gap-3"
                  >
                    {isImg ? (
                      <img
                        src={resolvedSrc}
                        alt={att.name}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-slate-300" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-white truncate">{att.name}</p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {att.mimeType || 'Arquivo'}
                      </p>
                    </div>
                    {downloadHref && (
                      <button
                        type="button"
                        onClick={() => downloadDataUrl(downloadHref, att.name)}
                        aria-label={`Baixar ${att.name}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl bg-white/[0.07] hover:bg-white/[0.14] flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {generatedImages.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">
                Imagens geradas ({generatedImages.length})
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {generatedImages.map((img, idx) => (
                  <div
                    key={img.id}
                    className="rounded-2xl overflow-hidden bg-[#0e0f13] border border-white/[0.08] flex flex-col"
                  >
                    <img
                      src={resolveApiUrl(img.dataUrl)}
                      alt={`Imagem ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-32 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => downloadDataUrl(resolveApiUrl(img.dataUrl), `kash-imagem-${idx + 1}.png`)}
                      className="min-h-[38px] px-3 text-xs font-medium text-slate-200 hover:bg-white/[0.06] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {files.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-400">
                Arquivos criados na conversa ({files.length})
              </p>
              {files.map((file) => (
                <div
                  key={file.id}
                  className="p-3 rounded-2xl bg-[#0e0f13] border border-white/[0.08] flex items-center gap-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-white/[0.06] flex items-center justify-center shrink-0">
                    <FileCode2 className="w-4 h-4 text-slate-300" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white truncate">{file.filename}</p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {file.projectName} · {file.language}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void downloadTextFile(file)}
                    aria-label={`Baixar ${file.filename}`}
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-white/[0.07] hover:bg-white/[0.14] flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </ModalShell>
  );
};

// 5. Add Conversation to Home Screen Modal
export const AddShortcutModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversation: Conversation | null;
}> = ({ open, onClose, conversation }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copied, setCopied] = useState(false);

  const shortcutUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return conversation
      ? `${window.location.origin}/?chat=${conversation.id}`
      : `${window.location.origin}/?install=1`;
  }, [conversation]);

  const launcherHref = useMemo(() => {
    const originParam =
      typeof window !== 'undefined'
        ? `origin=${encodeURIComponent(window.location.origin)}`
        : '';
    const chatParam = conversation ? `chat=${conversation.id}` : '';
    const qs = [originParam, chatParam].filter(Boolean).join('&');
    return qs ? `/api/launcher.html?${qs}` : '/api/launcher.html';
  }, [conversation]);

  const handleCopy = async () => {
    if (!shortcutUrl) return;
    try {
      await navigator.clipboard.writeText(shortcutUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Adicionar à tela inicial"
      subtitle={conversation?.title || 'Atalho rápido KASH IA'}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-300 leading-relaxed">
          Crie um atalho direto para abrir esta conversa na tela inicial do seu celular ou baixe o arquivo de acesso rápido.
        </p>

        {isInstallable && !isInstalled && (
          <button
            type="button"
            onClick={() => void install()}
            className="w-full min-h-[46px] rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Smartphone className="w-4 h-4" />
            <span>Instalar app KASH IA agora</span>
          </button>
        )}

        <div className="rounded-2xl bg-[#0e0f13] border border-white/[0.08] p-3.5 space-y-2 text-xs text-slate-300">
          <p className="font-semibold text-white">
            {isIOS ? 'No iPhone / iPad (Safari):' : 'No Android (Chrome / Samsung Internet):'}
          </p>
          {isIOS ? (
            <p className="text-slate-400 leading-relaxed">
              Toque no ícone de compartilhar do Safari e selecione <strong>Adicionar à Tela de Início</strong>.
            </p>
          ) : (
            <p className="text-slate-400 leading-relaxed">
              Abra o menu <strong>⋮</strong> do navegador e toque em <strong>Adicionar à tela inicial</strong> para fixar este chat direto.
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Link do atalho copiado' : 'Copiar link direto'}</span>
          </button>
          <a
            href={launcherHref}
            download={conversation ? `Kash-IA-Chat-${conversation.id}.html` : 'Kash-IA.html'}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Baixar atalho (.html)</span>
          </a>
        </div>
      </div>
    </ModalShell>
  );
};

// 6. Delete Confirmation Modal
export const DeleteConfirmModal: React.FC<{
  open: boolean;
  conversation: Conversation | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}> = ({ open, conversation, onClose, onConfirm }) => {
  const [deleting, setDeleting] = useState(false);

  const handleConfirm = async () => {
    setDeleting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Excluir conversa"
      maxWidth="max-w-sm"
    >
      <div className="space-y-4">
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Tem certeza que deseja excluir <strong className="text-white">{conversation?.title}</strong>? Todas as mensagens desta conversa serão apagadas permanentemente.
        </p>
        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirm()}
            className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            <span>Excluir</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

// 7. Sidebar Support Modal: Imagens
export const ImagesGalleryModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onOpenConversation: (id: number) => void;
  onStartImageGen: () => void;
}> = ({ open, onClose, onOpenConversation, onStartImageGen }) => {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<
    Array<{
      id: string;
      conversationId: number;
      conversationTitle: string;
      dataUrl: string;
      name: string;
      kind: 'generated' | 'uploaded';
      createdAt: string;
    }>
  >([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    apiFetch<{ images: typeof items }>('/api/images/gallery')
      .then((res) => {
        if (active) setItems(res.images || []);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Imagens"
      subtitle="Imagens criadas e enviadas nas suas conversas"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-slate-400">
            {items.length} {items.length === 1 ? 'imagem encontrada' : 'imagens encontradas'}
          </p>
          <button
            type="button"
            onClick={() => {
              onStartImageGen();
              onClose();
            }}
            className="min-h-[40px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova imagem</span>
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center gap-3 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-slate-200" />
            <span className="text-xs">Carregando suas imagens...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <ImageIcon className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-200">Nenhuma imagem ainda</p>
            <p className="text-xs text-slate-400">
              Gere artes ou envie fotos em uma conversa para vê-las aqui.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {items.map((img) => (
              <div
                key={img.id}
                className="rounded-2xl overflow-hidden bg-[#0e0f13] border border-white/[0.08] flex flex-col"
              >
                <div className="kash-alpha-checkerboard">
                  <img
                    src={resolveApiUrl(img.dataUrl)}
                    alt={img.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-cover"
                  />
                </div>
                <div className="p-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenConversation(img.conversationId);
                      onClose();
                    }}
                    className="text-[11px] text-slate-200 hover:text-white truncate text-left flex-1 cursor-pointer"
                  >
                    {img.conversationTitle}
                  </button>
                  <a
                    href={
                      img.dataUrl.includes('/api/media/')
                        ? `${resolveApiUrl(img.dataUrl)}${img.dataUrl.includes('?') ? '&' : '?'}download=1`
                        : resolveApiUrl(img.dataUrl)
                    }
                    download={`kash-${img.id}.png`}
                    aria-label="Baixar imagem"
                    className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

// 8. Sidebar Support Modal: Projetos
export const ProjectsHubModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  workspaceFiles: WorkspaceFile[];
  onSelectConversation: (id: number) => void;
  onCreateConversationInProject: (projectName: string) => Promise<void>;
  onAssignConversationProject: (id: number, projectName: string) => Promise<void>;
}> = ({
  open,
  onClose,
  conversations,
  workspaceFiles,
  onSelectConversation,
  onCreateConversationInProject,
  onAssignConversationProject,
}) => {
  const [newProject, setNewProject] = useState('');
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const projectGroups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; chats: Conversation[]; fileCount: number }
    >();
    for (const conv of conversations) {
      if (conv.projectName?.trim()) {
        const key = conv.projectName.trim();
        const entry = map.get(key) || { name: key, chats: [], fileCount: 0 };
        entry.chats.push(conv);
        map.set(key, entry);
      }
    }
    for (const file of workspaceFiles) {
      if (file.projectName?.trim()) {
        const key = file.projectName.trim();
        const entry = map.get(key) || { name: key, chats: [], fileCount: 0 };
        entry.fileCount += 1;
        map.set(key, entry);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [conversations, workspaceFiles]);

  const ungroupedChats = useMemo(
    () => conversations.filter((c) => !c.projectName?.trim() && !c.archived),
    [conversations]
  );

  const handleCreateProjectChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProject.trim()) return;
    setCreating(true);
    try {
      await onCreateConversationInProject(newProject.trim());
      setNewProject('');
      onClose();
    } finally {
      setCreating(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Projetos"
      subtitle="Organize suas conversas e arquivos por tema"
      maxWidth="max-w-xl"
    >
      <div className="space-y-5">
        <form onSubmit={(e) => void handleCreateProjectChat(e)} className="flex gap-2">
          <input
            type="text"
            value={newProject}
            onChange={(e) => setNewProject(e.target.value)}
            placeholder="Criar novo projeto (ex: Marketing, TCC)"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#0e0f13] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/40"
          />
          <button
            type="submit"
            disabled={creating || !newProject.trim()}
            className="min-h-[44px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Criar</span>
          </button>
        </form>

        {projectGroups.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <FolderKanban className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-200">Nenhum projeto criado</p>
            <p className="text-xs text-slate-400">
              Crie um projeto acima ou use “Adicionar ao projeto” no menu de qualquer conversa.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {projectGroups.map((group) => {
              const isExpanded = selectedProject === group.name;
              return (
                <div
                  key={group.name}
                  className="rounded-2xl bg-[#0e0f13] border border-white/[0.08] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedProject(isExpanded ? null : group.name)
                    }
                    className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderKanban className="w-4 h-4 text-slate-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">
                          {group.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {group.chats.length}{' '}
                          {group.chats.length === 1 ? 'conversa' : 'conversas'}
                          {group.fileCount > 0 ? ` · ${group.fileCount} arquivos` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-slate-400">
                      {isExpanded ? 'Ocultar' : 'Abrir'}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-white/[0.06] p-2.5 space-y-1.5">
                      {group.chats.map((chat) => (
                        <button
                          key={chat.id}
                          type="button"
                          onClick={() => {
                            onSelectConversation(chat.id);
                            onClose();
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl hover:bg-white/[0.06] flex items-center justify-between gap-2 text-left text-xs text-slate-200 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{chat.title}</span>
                          </span>
                          {chat.locked && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          void onCreateConversationInProject(group.name).then(onClose);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nova conversa neste projeto</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {ungroupedChats.length > 0 && projectGroups.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/[0.07]">
            <p className="text-xs font-medium text-slate-400">
              Mover conversa para um projeto
            </p>
            <div className="space-y-1 max-h-40 overflow-y-auto kash-scroll">
              {ungroupedChats.slice(0, 8).map((chat) => (
                <div
                  key={chat.id}
                  className="px-3 py-2 rounded-xl bg-white/[0.03] flex items-center justify-between gap-2"
                >
                  <span className="text-xs text-slate-300 truncate">{chat.title}</span>
                  <select
                    aria-label={`Mover ${chat.title} para projeto`}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        void onAssignConversationProject(chat.id, e.target.value);
                      }
                    }}
                    className="min-h-[32px] px-2 rounded-lg bg-[#16171c] border border-white/[0.1] text-[11px] text-slate-200 cursor-pointer"
                  >
                    <option value="">Mover para...</option>
                    {projectGroups.map((g) => (
                      <option key={g.name} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

// 9. Sidebar Support Modal: Personalizar
export const PersonalizeModal: React.FC<{
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSavePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
  onOpenMemories: () => void;
}> = ({ open, onClose, profile, onSavePreferences, onOpenMemories }) => {
  const [tone, setTone] = useState<UserPreferences['responseTone']>(
    profile.preferences.responseTone
  );
  const [language, setLanguage] = useState<string>(
    normalizeResponseLanguage(profile.preferences.responseLanguage)
  );
  const [instructions, setInstructions] = useState(
    profile.preferences.customInstructions || ''
  );
  const [memoryEnabled, setMemoryEnabled] = useState(
    profile.preferences.memoryEnabled
  );
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (open) {
      setTone(profile.preferences.responseTone);
      setLanguage(normalizeResponseLanguage(profile.preferences.responseLanguage));
      setInstructions(profile.preferences.customInstructions || '');
      setMemoryEnabled(profile.preferences.memoryEnabled);
      setSaved(false);
    }
  }, [open, profile]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSavePreferences({
        responseTone: tone,
        responseLanguage: language,
        customInstructions: instructions,
        memoryEnabled,
      });
      setSaved(true);
      setTimeout(() => onClose(), 650);
    } finally {
      setSaving(false);
    }
  };

  const tones: Array<{ id: UserPreferences['responseTone']; label: string }> = [
    { id: 'equilibrado', label: 'Equilibrado' },
    { id: 'conciso', label: 'Direto' },
    { id: 'detalhado', label: 'Detalhado' },
    { id: 'tecnico', label: 'Técnico' },
  ];

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Personalizar KASH IA"
      subtitle="Defina como a IA deve responder e lembrar de você"
    >
      <div className="space-y-4">
        <div className="space-y-2.5">
          <p className="text-xs font-medium text-slate-300">Estilo das respostas</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {tones.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTone(item.id)}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                  tone === item.id
                    ? 'bg-gradient-to-br from-blue-500/25 to-indigo-500/20 text-white border-blue-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                    : 'kash-glass-control text-slate-200 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-medium text-slate-300">Idioma das respostas</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {RESPONSE_LANGUAGES.map((lang) => (
              <button
                key={lang.value}
                type="button"
                onClick={() => setLanguage(lang.value)}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                  language === lang.value
                    ? 'bg-gradient-to-br from-blue-500/25 to-indigo-500/20 text-white border-blue-400/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                    : 'kash-glass-control text-slate-200 hover:text-white'
                }`}
              >
                {lang.shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Instruções personalizadas
          </label>
          <textarea
            rows={4}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Ex: Responda sempre em tópicos objetivos, priorize exemplos práticos em JavaScript..."
            className="w-full p-3 rounded-2xl bg-[#0e0f13] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/40 resize-none"
          />
        </div>

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0e0f13] border border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white">Memória inteligente</p>
            <p className="text-[11px] text-slate-400">
              Lembrar preferências entre conversas
            </p>
          </div>
          <input
            type="checkbox"
            checked={memoryEnabled}
            onChange={(e) => setMemoryEnabled(e.target.checked)}
            className="w-4 h-4 accent-white cursor-pointer"
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              onOpenMemories();
              onClose();
            }}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Brain className="w-4 h-4" />
            <span>Gerenciar memórias</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : saved ? (
              <Check className="w-4 h-4" />
            ) : (
              <SlidersHorizontal className="w-4 h-4" />
            )}
            <span>{saved ? 'Personalização salva' : 'Salvar alterações'}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

// 10. Sidebar Support Modal: Controle remoto
export const RemoteControlModal: React.FC<{
  open: boolean;
  onClose: () => void;
  activeConversationId: number | null;
}> = ({ open, onClose, activeConversationId }) => {
  const { installUrl, downloadFileUrl, copied, copyLink, shareLink } = useShareInstallLink();

  const remoteChatUrl = useMemo(() => {
    if (typeof window === 'undefined') return installUrl;
    return activeConversationId
      ? `${window.location.origin}/?chat=${activeConversationId}`
      : installUrl;
  }, [activeConversationId, installUrl]);

  const [copiedChat, setCopiedChat] = useState(false);

  const handleCopyRemote = async () => {
    try {
      await navigator.clipboard.writeText(remoteChatUrl);
      setCopiedChat(true);
      setTimeout(() => setCopiedChat(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Controle remoto"
      subtitle="Continue e controle sua sessão em outro aparelho"
    >
      <div className="space-y-4">
        <div className="rounded-2xl bg-[#0e0f13] border border-white/[0.08] p-4 space-y-2">
          <p className="text-xs font-semibold text-white">
            Abrir esta sessão no celular ou PC
          </p>
          <p className="text-xs text-slate-400 leading-relaxed">
            Use o link direto abaixo para abrir a KASH IA imediatamente em outro dispositivo ou compartilhar o acesso com quem precisa utilizar o app.
          </p>
          <div className="mt-2 rounded-xl bg-[#16171c] border border-white/[0.07] px-3 py-2 flex items-center gap-2">
            <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-xs text-slate-200 truncate flex-1">{remoteChatUrl}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopyRemote()}
            className="min-h-[44px] px-4 rounded-xl bg-white text-[#121317] hover:bg-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            {copiedChat ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedChat ? 'Link copiado' : 'Copiar link da sessão'}</span>
          </button>
          <button
            type="button"
            onClick={() => void shareLink()}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>{copied ? 'Link de instalação copiado' : 'Enviar link do app'}</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => void copyLink()}
            className="flex-1 min-h-[42px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Link2 className="w-4 h-4" />
            <span>Copiar link de instalação</span>
          </button>
          <a
            href={downloadFileUrl}
            download="Kash-IA.html"
            className="flex-1 min-h-[42px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Baixar arquivo (.html)</span>
          </a>
        </div>
      </div>
    </ModalShell>
  );
};

// 11. Sidebar Support Modal: Ver todas as conversas
export const AllConversationsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeConversationId: number | null;
  onSelectConversation: (id: number) => void;
  onToggleArchive: (id: number, archived: boolean) => Promise<void>;
  onTogglePin: (id: number, pinned: boolean) => Promise<void>;
  onRequestDelete: (conv: Conversation) => void;
}> = ({
  open,
  onClose,
  conversations,
  activeConversationId,
  onSelectConversation,
  onToggleArchive,
  onTogglePin,
  onRequestDelete,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'pinned' | 'archived'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (tab === 'archived' && !c.archived) return false;
      if (tab === 'pinned' && (!c.pinned || c.archived)) return false;
      if (tab === 'all' && c.archived) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.projectName || '').toLowerCase().includes(q)
      );
    });
  }, [conversations, query, tab]);

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Todas as conversas"
      subtitle={`${conversations.length} conversas salvas`}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar por título ou projeto..."
            autoFocus
            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#0e0f13] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/35"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0e0f13] border border-white/[0.08]">
          {[
            { id: 'all', label: 'Ativas' },
            { id: 'pinned', label: 'Fixadas' },
            { id: 'archived', label: 'Arquivadas' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`flex-1 min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-[#121317]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            Nenhuma conversa encontrada nesta seção.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-[50vh] overflow-y-auto kash-scroll">
            {filtered.map((conv) => {
              const isSelected = activeConversationId === conv.id;
              return (
                <div
                  key={conv.id}
                  className={`rounded-xl border px-3 py-2 flex items-center gap-2 ${
                    isSelected
                      ? 'bg-white/[0.09] border-white/[0.18]'
                      : 'bg-[#0e0f13] border-white/[0.06] hover:bg-white/[0.04]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onClose();
                    }}
                    className="flex-1 min-w-0 text-left py-1 cursor-pointer"
                  >
                    <p className="text-sm text-white truncate font-medium">
                      {conv.title}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {new Date(conv.updatedAt).toLocaleDateString('pt-BR')}
                      {conv.projectName ? ` · ${conv.projectName}` : ''}
                      {conv.locked ? ' · Protegida' : ''}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onTogglePin(conv.id, !conv.pinned)}
                    aria-label={conv.pinned ? 'Desafixar' : 'Fixar'}
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                  >
                    <Pin className={`w-4 h-4 ${conv.pinned ? 'text-white' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleArchive(conv.id, !conv.archived)}
                    aria-label={conv.archived ? 'Desarquivar' : 'Arquivar'}
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                  >
                    {conv.archived ? (
                      <ArchiveRestore className="w-4 h-4" />
                    ) : (
                      <Archive className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestDelete(conv);
                    }}
                    aria-label="Excluir"
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-red-500/15 flex items-center justify-center text-slate-400 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
