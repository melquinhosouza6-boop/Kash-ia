import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  AudioLines,
  FileDown,
  FileText,
  FolderPlus,
  Loader2,
  Lock,
  MoreVertical,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  Search,
  Share2,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { Conversation } from '../types/kash.ts';

interface ConversationMenuProps {
  conversation: Conversation | null;
  transparent?: boolean;
  exportingFormat?: 'pdf' | 'docx' | null;
  onNewConversation?: () => void;
  onOpenVoice?: () => void;
  onShare: () => void;
  onExportPdf?: () => void;
  onExportDocx?: () => void;
  onTogglePin: () => void;
  onToggleLock: () => void;
  onAddToProject: () => void;
  onViewAttachments: () => void;
  onSearchInChat: () => void;
  onAddToHomeScreen: () => void;
  onToggleArchive: () => void;
  onRequestDelete: () => void;
}

export const ConversationMenu: React.FC<ConversationMenuProps> = ({
  conversation,
  transparent = false,
  exportingFormat = null,
  onNewConversation,
  onOpenVoice,
  onShare,
  onExportPdf,
  onExportDocx,
  onTogglePin,
  onToggleLock,
  onAddToProject,
  onViewAttachments,
  onSearchInChat,
  onAddToHomeScreen,
  onToggleArchive,
  onRequestDelete,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const hasSavedConversation = Boolean(conversation);

  const items: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    action: () => void;
    disabled?: boolean;
    loading?: boolean;
    danger?: boolean;
    dividerBefore?: boolean;
  }> = [
    ...(onNewConversation
      ? [
          {
            id: 'new_chat',
            label: 'Nova conversa',
            icon: Plus,
            action: onNewConversation,
          },
        ]
      : []),
    ...(onOpenVoice
      ? [
          {
            id: 'voice',
            label: 'Conversa por voz',
            icon: AudioLines,
            action: onOpenVoice,
          },
        ]
      : []),
    {
      id: 'share',
      label: 'Compartilhar',
      icon: Share2,
      action: onShare,
      disabled: !hasSavedConversation || Boolean(conversation?.locked),
      dividerBefore: Boolean(onNewConversation || onOpenVoice),
    },
    ...(onExportPdf
      ? [
          {
            id: 'export_pdf',
            label: exportingFormat === 'pdf' ? 'Gerando PDF...' : 'Exportar em PDF',
            icon: exportingFormat === 'pdf' ? Loader2 : FileDown,
            action: onExportPdf,
            disabled: !hasSavedConversation || exportingFormat !== null,
            loading: exportingFormat === 'pdf',
          },
        ]
      : []),
    ...(onExportDocx
      ? [
          {
            id: 'export_docx',
            label: exportingFormat === 'docx' ? 'Gerando Word...' : 'Exportar em Word (.docx)',
            icon: exportingFormat === 'docx' ? Loader2 : FileText,
            action: onExportDocx,
            disabled: !hasSavedConversation || exportingFormat !== null,
            loading: exportingFormat === 'docx',
          },
        ]
      : []),
    {
      id: 'pin',
      label: conversation?.pinned ? 'Desafixar' : 'Fixar',
      icon: conversation?.pinned ? PinOff : Pin,
      action: onTogglePin,
      disabled: !hasSavedConversation,
      dividerBefore: Boolean(onExportPdf || onExportDocx),
    },
    {
      id: 'lock',
      label: conversation?.locked ? 'Desbloquear chat' : 'Bloquear chat',
      icon: conversation?.locked ? Unlock : Lock,
      action: onToggleLock,
      disabled: !hasSavedConversation,
    },
    {
      id: 'project',
      label: conversation?.projectName
        ? `Projeto · ${conversation.projectName}`
        : 'Adicionar ao projeto',
      icon: FolderPlus,
      action: onAddToProject,
      disabled: !hasSavedConversation,
    },
    {
      id: 'attachments',
      label: 'Arquivos enviados',
      icon: Paperclip,
      action: onViewAttachments,
      disabled: !hasSavedConversation,
    },
    {
      id: 'search',
      label: 'Buscar no chat',
      icon: Search,
      action: onSearchInChat,
    },
    {
      id: 'shortcut',
      label: 'Adicionar à tela inicial',
      icon: Smartphone,
      action: onAddToHomeScreen,
    },
    {
      id: 'archive',
      label: conversation?.archived ? 'Desarquivar' : 'Arquivar',
      icon: conversation?.archived ? ArchiveRestore : Archive,
      action: onToggleArchive,
      disabled: !hasSavedConversation,
      dividerBefore: true,
    },
    {
      id: 'delete',
      label: 'Excluir',
      icon: Trash2,
      action: onRequestDelete,
      disabled: !hasSavedConversation,
      danger: true,
    },
  ];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Opções da conversa"
        aria-expanded={open}
        aria-haspopup="menu"
        data-open={open ? 'true' : undefined}
        className={`min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-full text-slate-100 hover:text-white active:scale-90 cursor-pointer ${
          transparent ? 'kash-ios-pill' : 'kash-glass-control'
        }`}
      >
        <MoreVertical className="w-[19px] h-[19px]" strokeWidth={1.9} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            style={{ willChange: 'transform, opacity' }}
            role="menu"
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-64 rounded-[22px] kash-glass-panel p-1.5"
          >
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <React.Fragment key={item.id}>
                  {item.dividerBefore && (
                    <div className="my-1 border-t border-white/[0.1]" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      if (item.disabled) return;
                      setOpen(false);
                      item.action();
                    }}
                    className={`w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-left text-[13px] font-medium transition-colors ${
                      item.disabled
                        ? 'opacity-45 cursor-not-allowed text-slate-400'
                        : item.danger
                        ? 'text-red-300 hover:bg-[#3a1620] cursor-pointer'
                        : 'text-slate-100 hover:bg-[#191d25] hover:text-white cursor-pointer'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${item.loading ? 'animate-spin' : ''}`}
                      strokeWidth={1.85}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
