import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Cloud,
  Code2,
  Compass,
  Crown,
  Edit3,
  FolderKanban,
  Image as ImageIcon,
  ListFilter,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Store,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { triggerHaptic } from '../lib/haptics.ts';
import type { AppView, Conversation, UserProfile } from '../types/kash.ts';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  unreadNotificationsCount?: number;
  conversations: Conversation[];
  activeConversationId: number | null;
  onSelectConversation: (id: number) => void;
  onNewConversation: () => void;
  onRenameConversation: (id: number, title: string) => Promise<void>;
  onTogglePinConversation: (id: number, pinned: boolean) => Promise<void>;
  onToggleArchiveConversation: (id: number, archived: boolean) => Promise<void>;
  onRequestDeleteConversation: (conv: Conversation) => void;
  onOpenImages: () => void;
  onOpenPersonalize: () => void;
  onOpenProjects: () => void;
  onOpenRemoteControl: () => void;
  onOpenExplore: () => void;
  onOpenAllConversations: () => void;
  profile: UserProfile;
}

type DateGroupKey = 'Fixadas' | 'Hoje' | 'Ontem' | 'Últimos 7 dias' | 'Anteriores';

function classifyConversationGroup(conv: Conversation): DateGroupKey {
  if (conv.pinned) return 'Fixadas';
  const now = new Date();
  const updated = new Date(conv.updatedAt);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfUpdated = new Date(
    updated.getFullYear(),
    updated.getMonth(),
    updated.getDate()
  ).getTime();
  const diffDays = Math.floor((startOfToday - startOfUpdated) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Hoje';
  if (diffDays === 1) return 'Ontem';
  if (diffDays <= 7) return 'Últimos 7 dias';
  return 'Anteriores';
}

export const Sidebar: React.FC<SidebarProps> = memo(({
  open,
  onClose,
  activeView,
  onSelectView,
  unreadNotificationsCount = 0,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onRenameConversation,
  onTogglePinConversation,
  onToggleArchiveConversation,
  onRequestDeleteConversation,
  onOpenImages,
  onOpenPersonalize,
  onOpenProjects,
  onOpenRemoteControl,
  onOpenExplore,
  onOpenAllConversations,
  profile,
}) => {
  const [search, setSearch] = useState('');
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const sheenOrbRef = useRef<HTMLDivElement | null>(null);
  const sheenRafRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const clearInlineTimerRef = useRef<number | null>(null);
  const justDraggedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const panel = panelRef.current;
    const backdrop = backdropRef.current;

    if (!open) {
      if (sheenOrbRef.current) {
        sheenOrbRef.current.style.opacity = '0';
      }
      if (clearInlineTimerRef.current !== null) {
        window.clearTimeout(clearInlineTimerRef.current);
      }
      clearInlineTimerRef.current = window.setTimeout(() => {
        if (panel) {
          panel.style.transition = '';
          panel.style.transform = '';
        }
        if (backdrop) {
          backdrop.style.transition = '';
          backdrop.style.opacity = '';
        }
        clearInlineTimerRef.current = null;
      }, 250);
      return;
    }

    if (clearInlineTimerRef.current !== null) {
      window.clearTimeout(clearInlineTimerRef.current);
      clearInlineTimerRef.current = null;
    }
    if (panel) {
      panel.style.transition = '';
      panel.style.transform = '';
    }
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (sheenRafRef.current !== null) {
        cancelAnimationFrame(sheenRafRef.current);
        sheenRafRef.current = null;
      }
    };
  }, [open]);

  useEffect(() => {
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop || !open) return;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDx = 0;
    let locked: 'horizontal' | 'vertical' | null = null;
    let trackingTouch = false;
    let trackingMouse = false;

    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const applyDragTransform = (offsetX: number) => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
      }
      dragRafRef.current = requestAnimationFrame(() => {
        const width = Math.max(260, panel.offsetWidth || window.innerWidth || 360);
        const progress = Math.min(1, Math.abs(offsetX) / width);
        panel.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
        backdrop.style.opacity = `${Math.max(0.12, 1 - progress * 0.85).toFixed(3)}`;
        dragRafRef.current = null;
      });
    };

    const finishDrag = (dx: number) => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      if (locked !== 'horizontal') {
        locked = null;
        return;
      }

      const elapsed = Math.max(16, performance.now() - startTime);
      const velocityX = dx / elapsed;
      const width = panel.offsetWidth || window.innerWidth || 360;
      const shouldDismiss = dx < -width * 0.24 || (velocityX < -0.38 && dx < -24);

      if (shouldDismiss) {
        triggerHaptic(6);
        panel.style.transition = 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)';
        backdrop.style.transition = 'opacity 210ms cubic-bezier(0.22, 1, 0.36, 1)';
        panel.style.transform = 'translate3d(-104%, 0, 0)';
        backdrop.style.opacity = '0';
        onCloseRef.current();
      } else {
        panel.style.transition = '';
        backdrop.style.transition = '';
        panel.style.transform = '';
        backdrop.style.opacity = '';
      }

      locked = null;
      window.setTimeout(() => {
        justDraggedRef.current = false;
      }, 90);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isEditableTarget(e.target)) return;
      const t = e.touches[0];
      if (!t) return;
      startX = t.clientX;
      startY = t.clientY;
      startTime = performance.now();
      lastDx = 0;
      locked = null;
      trackingTouch = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!trackingTouch || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      lastDx = dx;

      if (locked === null) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.1) {
          locked = 'vertical';
          return;
        }
        if (dx < -6 && Math.abs(dx) >= Math.abs(dy) * 1.1) {
          locked = 'horizontal';
          justDraggedRef.current = true;
          panel.style.transition = 'none';
          backdrop.style.transition = 'none';
        } else {
          locked = 'vertical';
          return;
        }
      }

      if (locked === 'horizontal') {
        if (e.cancelable) e.preventDefault();
        applyDragTransform(Math.min(0, dx));
      }
    };

    const onTouchEnd = () => {
      if (!trackingTouch) return;
      trackingTouch = false;
      finishDrag(lastDx);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || isEditableTarget(e.target)) return;
      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      lastDx = 0;
      locked = null;
      trackingMouse = true;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!trackingMouse) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      lastDx = dx;

      if (locked === null) {
        if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.2) {
          locked = 'vertical';
          trackingMouse = false;
          return;
        }
        if (dx < -14 && Math.abs(dx) >= Math.abs(dy) * 1.2) {
          locked = 'horizontal';
          justDraggedRef.current = true;
          panel.style.transition = 'none';
          backdrop.style.transition = 'none';
        } else {
          locked = 'vertical';
          trackingMouse = false;
          return;
        }
      }

      if (locked === 'horizontal') {
        e.preventDefault();
        applyDragTransform(Math.min(0, dx));
      }
    };

    const onMouseUp = () => {
      if (!trackingMouse) return;
      trackingMouse = false;
      finishDrag(lastDx);
    };

    panel.addEventListener('touchstart', onTouchStart, { passive: true });
    panel.addEventListener('touchmove', onTouchMove, { passive: false });
    panel.addEventListener('touchend', onTouchEnd, { passive: true });
    panel.addEventListener('touchcancel', onTouchEnd, { passive: true });
    panel.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      panel.removeEventListener('touchstart', onTouchStart);
      panel.removeEventListener('touchmove', onTouchMove);
      panel.removeEventListener('touchend', onTouchEnd);
      panel.removeEventListener('touchcancel', onTouchEnd);
      panel.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
  }, [open]);

  const handleGlassPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const panel = panelRef.current;
    const orb = sheenOrbRef.current;
    if (!panel || !orb) return;
    const rect = panel.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (sheenRafRef.current !== null) {
      cancelAnimationFrame(sheenRafRef.current);
    }
    sheenRafRef.current = requestAnimationFrame(() => {
      orb.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      orb.style.opacity = '1';
      sheenRafRef.current = null;
    });
  };

  const handleGlassPointerLeave = () => {
    if (sheenRafRef.current !== null) {
      cancelAnimationFrame(sheenRafRef.current);
      sheenRafRef.current = null;
    }
    if (sheenOrbRef.current) {
      sheenOrbRef.current.style.opacity = '0';
    }
  };

  const query = search.trim().toLowerCase();

  const { groupedActive, totalActiveCount, archivedList } = useMemo(() => {
    const active: Conversation[] = [];
    const archived: Conversation[] = [];

    for (const conv of conversations) {
      const matches =
        !query ||
        conv.title.toLowerCase().includes(query) ||
        (conv.projectName || '').toLowerCase().includes(query);
      if (!matches) continue;
      if (conv.archived) {
        archived.push(conv);
      } else {
        active.push(conv);
      }
    }

    const sortedActive = [...active].sort((a, b) => {
      if (a.pinned !== b.pinned) return Number(b.pinned) - Number(a.pinned);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    const visibleSlice = query ? sortedActive : sortedActive.slice(0, 8);

    const order: DateGroupKey[] = [
      'Fixadas',
      'Hoje',
      'Ontem',
      'Últimos 7 dias',
      'Anteriores',
    ];
    const groups = new Map<DateGroupKey, Conversation[]>();
    for (const key of order) groups.set(key, []);

    for (const conv of visibleSlice) {
      const g = classifyConversationGroup(conv);
      groups.get(g)!.push(conv);
    }

    return {
      groupedActive: order
        .map((label) => ({ label, items: groups.get(label)! }))
        .filter((g) => g.items.length > 0),
      totalActiveCount: active.length,
      archivedList: archived,
    };
  }, [conversations, query]);

  const handleRenameSubmit = async (id: number) => {
    if (renameText.trim()) {
      await onRenameConversation(id, renameText.trim());
    }
    setRenamingId(null);
  };

  const quickActions: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    iconTint: string;
    active?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'images',
      label: 'Imagens',
      icon: ImageIcon,
      iconTint: 'bg-sky-500/20 text-sky-300',
      onClick: () => {
        onClose();
        onOpenImages();
      },
    },
    {
      id: 'library',
      label: 'Biblioteca',
      icon: BookOpen,
      iconTint: 'bg-emerald-500/20 text-emerald-300',
      active: activeView === 'workspace',
      onClick: () => {
        onSelectView('workspace');
        onClose();
      },
    },
    {
      id: 'projects',
      label: 'Projetos',
      icon: FolderKanban,
      iconTint: 'bg-amber-500/20 text-amber-300',
      onClick: () => {
        onClose();
        onOpenProjects();
      },
    },
    {
      id: 'explore',
      label: 'Explorar',
      icon: Compass,
      iconTint: 'bg-violet-500/20 text-violet-300',
      onClick: () => {
        onClose();
        onOpenExplore();
      },
    },
  ];

  const groupedSettingsAndPlatform: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    iconTint: string;
    active?: boolean;
    badgeCount?: number;
    onClick: () => void;
  }> = [
    {
      id: 'personalize',
      label: 'Personalizar',
      icon: SlidersHorizontal,
      iconTint: 'bg-indigo-500/20 text-indigo-300',
      onClick: () => {
        onClose();
        onOpenPersonalize();
      },
    },
    {
      id: 'remote',
      label: 'Controle remoto',
      icon: Smartphone,
      iconTint: 'bg-cyan-500/20 text-cyan-300',
      onClick: () => {
        onClose();
        onOpenRemoteControl();
      },
    },
    {
      id: 'studio',
      label: 'KASH Studio',
      icon: Code2,
      iconTint: 'bg-blue-500/20 text-blue-300',
      active: activeView === 'studio',
      onClick: () => {
        onSelectView('studio');
        onClose();
      },
    },
    {
      id: 'edits',
      label: 'KASH Edits',
      icon: Clapperboard,
      iconTint: 'bg-violet-500/20 text-violet-300',
      active: activeView === 'edits',
      onClick: () => {
        onSelectView('edits');
        onClose();
      },
    },
    {
      id: 'projects',
      label: 'Workspace & Cloud',
      icon: Cloud,
      iconTint: 'bg-sky-500/20 text-sky-300',
      active: activeView === 'projects',
      onClick: () => {
        onSelectView('projects');
        onClose();
      },
    },
    {
      id: 'agents',
      label: 'KASH Agents',
      icon: Bot,
      iconTint: 'bg-emerald-500/20 text-emerald-300',
      active: activeView === 'agents',
      onClick: () => {
        onSelectView('agents');
        onClose();
      },
    },
    {
      id: 'memories',
      label: 'KASH Memory',
      icon: Brain,
      iconTint: 'bg-purple-500/20 text-purple-300',
      active: activeView === 'memories',
      onClick: () => {
        onSelectView('memories');
        onClose();
      },
    },
    {
      id: 'automation',
      label: 'Automação & Connect',
      icon: Zap,
      iconTint: 'bg-amber-500/20 text-amber-300',
      active: activeView === 'automation',
      badgeCount: unreadNotificationsCount,
      onClick: () => {
        onSelectView('automation');
        onClose();
      },
    },
    {
      id: 'marketplace',
      label: 'Marketplace',
      icon: Store,
      iconTint: 'bg-pink-500/20 text-pink-300',
      active: activeView === 'marketplace',
      onClick: () => {
        onSelectView('marketplace');
        onClose();
      },
    },
    {
      id: 'premium',
      label: 'KASH Premium',
      icon: Crown,
      iconTint: 'bg-yellow-500/20 text-yellow-300',
      active: activeView === 'premium',
      onClick: () => {
        onSelectView('premium');
        onClose();
      },
    },
  ];

  const renderConversationRow = (conv: Conversation, isArchivedSection = false) => {
    const isSelected = activeConversationId === conv.id && activeView === 'chat';

    if (renamingId === conv.id) {
      return (
        <div key={conv.id} className="flex items-center gap-1.5 px-1 py-1">
          <input
            type="text"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRenameSubmit(conv.id);
              if (e.key === 'Escape') setRenamingId(null);
            }}
            autoFocus
            className="kash-liquid-input flex-1 min-w-0 min-h-[38px] px-3 rounded-full text-xs text-white focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleRenameSubmit(conv.id)}
            aria-label="Salvar título"
            className="min-h-[38px] min-w-[38px] rounded-full bg-white/95 hover:bg-white text-[#141519] shadow-[0_4px_14px_-4px_rgba(255,255,255,0.3)] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
          </button>
        </div>
      );
    }

    return (
      <div
        key={conv.id}
        data-active={isSelected ? 'true' : 'false'}
        className="group rounded-2xl kash-liquid-row"
      >
        <div className="flex items-center gap-1 pr-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(5);
              onSelectConversation(conv.id);
              onSelectView('chat');
              onClose();
            }}
            className="flex-1 min-w-0 min-h-[44px] sm:min-h-[40px] px-3 py-1.5 text-left flex items-center gap-2.5 cursor-pointer"
          >
            {conv.locked ? (
              <Lock className="w-3.5 h-3.5 text-slate-300 shrink-0" strokeWidth={1.8} />
            ) : conv.pinned ? (
              <Pin className="w-3.5 h-3.5 text-slate-100 shrink-0" strokeWidth={1.8} />
            ) : (
              <MessageSquare
                className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                  isSelected ? 'text-white' : 'text-slate-300/75'
                }`}
                strokeWidth={1.75}
              />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={`text-[13.5px] sm:text-[13px] truncate leading-snug ${
                  isSelected ? 'text-white font-semibold' : 'text-slate-100/95'
                }`}
              >
                {conv.title}
              </p>
              {conv.projectName && (
                <p className="text-[11px] text-slate-300/75 truncate leading-tight">
                  {conv.projectName}
                </p>
              )}
            </div>
          </button>

          <div
            className={`flex items-center gap-0.5 shrink-0 transition-opacity duration-150 ${
              isSelected
                ? 'opacity-100'
                : 'hidden sm:flex sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
            }`}
          >
            {!isArchivedSection && (
              <button
                type="button"
                onClick={() => void onTogglePinConversation(conv.id, !conv.pinned)}
                aria-label={conv.pinned ? 'Desafixar' : 'Fixar conversa'}
                className="min-h-[36px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] rounded-full hover:bg-white/[0.15] active:scale-90 text-slate-300 hover:text-white flex items-center justify-center transition-[background-color,color,transform] duration-120 cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            )}
            {isArchivedSection ? (
              <button
                type="button"
                onClick={() => void onToggleArchiveConversation(conv.id, false)}
                aria-label="Desarquivar conversa"
                className="min-h-[36px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] rounded-full hover:bg-white/[0.15] active:scale-90 text-slate-300 hover:text-white flex items-center justify-center transition-[background-color,color,transform] duration-120 cursor-pointer"
              >
                <ArchiveRestore className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setRenamingId(conv.id);
                  setRenameText(conv.title);
                }}
                aria-label="Renomear conversa"
                className="min-h-[36px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] rounded-full hover:bg-white/[0.15] active:scale-90 text-slate-300 hover:text-white flex items-center justify-center transition-[background-color,color,transform] duration-120 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            )}
            <button
              type="button"
              onClick={() => onRequestDeleteConversation(conv)}
              aria-label="Excluir conversa"
              className="min-h-[36px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] rounded-full hover:bg-red-500/25 active:scale-90 text-slate-300 hover:text-red-300 flex items-center justify-center transition-[background-color,color,transform] duration-120 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={backdropRef}
      data-open={open ? 'true' : 'false'}
      aria-hidden={!open}
      className="kash-drawer-backdrop fixed inset-0 z-50 flex"
      onClick={onClose}
    >
      <aside
        ref={panelRef}
        data-open={open ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
        onClickCapture={(e) => {
          if (justDraggedRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onPointerMove={handleGlassPointerMove}
        onPointerLeave={handleGlassPointerLeave}
        aria-label="Menu lateral KASH IA"
        className="kash-drawer-panel w-[86vw] max-w-[324px] h-full flex flex-col select-none pt-safe overflow-hidden"
      >
        <div ref={sheenOrbRef} aria-hidden="true" className="kash-liquid-sheen-orb" />

        {/* CABEÇALHO */}
        <div className="relative z-10 px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
              alt="KASH IA"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-[11px] object-cover shrink-0 ring-1 ring-white/25 shadow-[0_4px_14px_-4px_rgba(0,0,0,0.65)]"
            />
            <span className="font-display text-[16px] font-bold tracking-tight text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]">
              KASH IA
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(5);
              onClose();
            }}
            aria-label="Fechar menu"
            className="kash-liquid-pill min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] flex items-center justify-center rounded-full text-slate-200 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-[17px] h-[17px]" strokeWidth={2} />
          </button>
        </div>

        {/* PESQUISA RÁPIDA INLINE */}
        <div className="relative z-10 px-3.5 pb-3 shrink-0">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-300/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.85}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar conversas..."
              className="kash-liquid-input w-full min-h-[40px] pl-9 pr-8 rounded-2xl text-[13px] text-white placeholder:text-slate-300/65 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[32px] min-w-[32px] flex items-center justify-center rounded-full text-slate-300 hover:text-white hover:bg-white/[0.12] active:scale-90 transition-all cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* ÁREA ROLÁVEL */}
        <div className="relative z-10 flex-1 overflow-y-auto kash-scroll px-3.5 pb-4 space-y-5">
          {/* ATALHOS RÁPIDOS 2x2 LIMPOS */}
          {!query && (
            <nav aria-label="Acesso rápido" className="grid grid-cols-2 gap-2">
              {quickActions.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-active={item.active ? 'true' : 'false'}
                    onClick={() => {
                      triggerHaptic(5);
                      item.onClick();
                    }}
                    className={`kash-liquid-pill min-h-[48px] px-3 py-2 rounded-2xl flex items-center gap-2.5 text-left cursor-pointer ${
                      item.active ? 'text-white' : 'text-slate-100/90 hover:text-white'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-[10px] flex items-center justify-center shrink-0 ring-1 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] ${item.iconTint}`}
                    >
                      <Icon className="w-[15px] h-[15px]" strokeWidth={1.9} />
                    </span>
                    <span className="text-[13px] font-medium truncate">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* CONVERSAS RECENTES */}
          <section aria-label="Histórico de conversas">
            <div className="flex items-center justify-between gap-2 px-1 mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-300/75">
                {query ? 'Resultados' : 'Conversas'}
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(4);
                  onClose();
                  onOpenAllConversations();
                }}
                className="kash-liquid-pill min-h-[28px] text-[11px] font-medium text-slate-200 hover:text-white px-2.5 py-1 rounded-xl flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ListFilter className="w-3 h-3" strokeWidth={1.8} />
                <span>Ver todas</span>
              </button>
            </div>

            {groupedActive.length === 0 ? (
              <p className="px-3 py-5 text-center text-xs text-slate-300/75">
                {query
                  ? 'Nenhuma conversa encontrada.'
                  : 'Suas conversas recentes aparecerão aqui.'}
              </p>
            ) : (
              <div className="space-y-3">
                {groupedActive.map((group) => (
                  <div key={group.label} className="space-y-0.5">
                    <p className="px-2 pb-0.5 text-[11px] font-medium text-slate-300/70">
                      {group.label}
                    </p>
                    {group.items.map((conv) => renderConversationRow(conv, false))}
                  </div>
                ))}
              </div>
            )}

            {totalActiveCount > 8 && !query && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(4);
                  onClose();
                  onOpenAllConversations();
                }}
                className="kash-liquid-pill mt-2.5 w-full min-h-[40px] px-4 rounded-2xl text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
              >
                Visualizar todas ({totalActiveCount})
              </button>
            )}

            {archivedList.length > 0 && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(4);
                    setArchivedExpanded((v) => !v);
                  }}
                  className="kash-liquid-pill w-full min-h-[40px] px-3.5 rounded-2xl flex items-center justify-between text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Archive className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Arquivadas ({archivedList.length})</span>
                  </span>
                  {archivedExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>

                {archivedExpanded && (
                  <div className="mt-1.5 space-y-0.5">
                    {archivedList.map((conv) => renderConversationRow(conv, true))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* PLATAFORMA & FERRAMENTAS EM LISTA AGRUPADA ESTILO AJUSTES iOS 26 */}
          {!query && (
            <section aria-label="Plataforma e ajustes">
              <p className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-300/75">
                Plataforma KASH
              </p>
              <div className="kash-liquid-group rounded-[20px] overflow-hidden divide-y divide-white/[0.07]">
                {groupedSettingsAndPlatform.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-active={item.active ? 'true' : 'false'}
                      onClick={() => {
                        triggerHaptic(5);
                        item.onClick();
                      }}
                      className={`kash-liquid-group-row w-full min-h-[46px] px-3.5 py-2 flex items-center justify-between gap-2.5 text-left cursor-pointer ${
                        item.active ? 'text-white font-semibold' : 'text-slate-100/90 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-[10px] flex items-center justify-center shrink-0 ring-1 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] ${item.iconTint}`}
                        >
                          <Icon className="w-[15px] h-[15px]" strokeWidth={1.9} />
                        </span>
                        <span className="text-[13.5px] font-medium truncate">
                          {item.label}
                        </span>
                      </span>

                      <span className="flex items-center gap-1.5 shrink-0">
                        {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                          <span className="kash-liquid-pill min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold text-white tabular-nums flex items-center justify-center">
                            {item.badgeCount}
                          </span>
                        )}
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            item.active ? 'text-white/90 translate-x-0.5' : 'text-slate-400/80'
                          }`}
                          strokeWidth={2}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* RODAPÉ FIXO NA ZONA DO POLEGAR */}
        <div className="kash-liquid-footer relative z-10 p-3.5 pt-3 space-y-2 pb-safe shrink-0">
          <PWAInstallButton variant="block" compactLabel="Instalar app no dispositivo" />

          <motion.button
            whileTap={{ scale: 0.975 }}
            type="button"
            onClick={() => {
              triggerHaptic(8);
              onNewConversation();
              onSelectView('chat');
              onClose();
            }}
            className="w-full min-h-[44px] px-4 rounded-full bg-white/95 hover:bg-white text-[#08090c] text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(255,255,255,0.32),inset_0_1px_0_#ffffff] transition-[background-color,box-shadow] duration-150 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={2.2} />
            <span>Nova conversa</span>
          </motion.button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(5);
              onSelectView('settings');
              onClose();
            }}
            data-active={activeView === 'settings' ? 'true' : 'false'}
            className="kash-liquid-row w-full min-h-[48px] px-2.5 py-1.5 rounded-2xl flex items-center gap-3 text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full overflow-hidden bg-white/[0.09] border border-white/[0.18] shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] shrink-0 flex items-center justify-center">
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-white">
                  {profile.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-white truncate">
                {profile.displayName}
              </p>
              <p className="text-[11px] text-slate-300/75 truncate">
                Configurações da conta
              </p>
            </div>
            <Settings
              className={`w-4 h-4 shrink-0 mr-1 transition-colors ${
                activeView === 'settings' ? 'text-white' : 'text-slate-300/80'
              }`}
              strokeWidth={1.75}
            />
          </button>
        </div>
      </aside>
    </div>
  );
});
