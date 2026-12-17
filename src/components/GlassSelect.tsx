import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';

export interface GlassSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  categoryKey?: string;
  categoryLabel?: string;
  version?: string;
  providerLabel?: string;
  availabilityStatus?: 'disponivel' | 'limite_temporario' | 'indisponivel';
}

export interface GlassSelectCategoryTab {
  key: string;
  label: string;
}

interface GlassSelectProps<T extends string = string> {
  value: T;
  options: Array<GlassSelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  align?: 'left' | 'center' | 'right';
  menuWidthClass?: string;
  triggerClassName?: string;
  transparent?: boolean;
  categoryTabs?: GlassSelectCategoryTab[];
}

const AVAILABILITY_META: Record<
  'disponivel' | 'limite_temporario' | 'indisponivel',
  { label: string; dotClass: string; badgeClass: string }
> = {
  disponivel: {
    label: 'Disponível',
    dotClass: 'bg-emerald-400',
    badgeClass: 'text-emerald-300 bg-emerald-500/12 border-emerald-400/25',
  },
  limite_temporario: {
    label: 'Limite temporário',
    dotClass: 'bg-amber-400',
    badgeClass: 'text-amber-300 bg-amber-500/12 border-amber-400/25',
  },
  indisponivel: {
    label: 'Indisponível',
    dotClass: 'bg-rose-400',
    badgeClass: 'text-rose-300 bg-rose-500/12 border-rose-400/25',
  },
};

export function GlassSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  align = 'right',
  menuWidthClass = 'w-[264px]',
  triggerClassName = '',
  transparent = false,
  categoryTabs,
}: GlassSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
    originY: 'top' | 'bottom';
  }>({ top: 0, left: 0, originY: 'top' });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((opt) => opt.value === value) || options[0];

  const derivedCategories = useMemo(() => {
    if (categoryTabs && categoryTabs.length > 0) return categoryTabs;
    const seen = new Map<string, string>();
    for (const opt of options) {
      if (opt.categoryKey && !seen.has(opt.categoryKey)) {
        seen.set(opt.categoryKey, opt.categoryLabel || opt.categoryKey);
      }
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [categoryTabs, options]);

  const hasCategories = derivedCategories.length > 0;

  const groupedOptions = useMemo(() => {
    if (!hasCategories) {
      return [{ key: 'default', label: '', items: options }];
    }
    const orderedKeys = derivedCategories.map((c) => c.key);
    const labelMap = new Map(derivedCategories.map((c) => [c.key, c.label]));
    const filtered =
      activeCategory === 'all'
        ? options
        : options.filter((o) => o.categoryKey === activeCategory);

    const groups: Array<{ key: string; label: string; items: Array<GlassSelectOption<T>> }> = [];
    for (const k of orderedKeys) {
      const items = filtered.filter((o) => o.categoryKey === k);
      if (items.length > 0) {
        groups.push({ key: k, label: labelMap.get(k) || k, items });
      }
    }
    const uncategorized = filtered.filter(
      (o) => !o.categoryKey || !orderedKeys.includes(o.categoryKey)
    );
    if (uncategorized.length > 0) {
      groups.push({ key: 'other', label: 'Outros', items: uncategorized });
    }
    return groups;
  }, [activeCategory, derivedCategories, hasCategories, options]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < (hasCategories ? 280 : 240) && spaceAbove > spaceBelow;
    const widthMatch = menuWidthClass.match(/w-\[(\d+)px\]/);
    const desiredWidth = widthMatch ? Number(widthMatch[1]) : 280;
    const menuWidth = Math.min(desiredWidth, window.innerWidth - 24);

    if (align === 'center') {
      const centerLeft = rect.left + rect.width / 2 - menuWidth / 2;
      const clampedLeft = Math.max(
        12,
        Math.min(centerLeft, window.innerWidth - menuWidth - 12)
      );
      setCoords({
        top: openUpward ? undefined : rect.bottom + 8,
        bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
        left: clampedLeft,
        originY: openUpward ? 'bottom' : 'top',
      });
    } else if (align === 'right') {
      const rightEdgeDist = window.innerWidth - rect.right;
      const clampedRight = Math.max(
        12,
        Math.min(rightEdgeDist, window.innerWidth - menuWidth - 12)
      );
      setCoords({
        top: openUpward ? undefined : rect.bottom + 8,
        bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
        right: clampedRight,
        originY: openUpward ? 'bottom' : 'top',
      });
    } else {
      setCoords({
        top: openUpward ? undefined : rect.bottom + 8,
        bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
        left: Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12)),
        originY: openUpward ? 'bottom' : 'top',
      });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, align, hasCategories, menuWidthClass]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleViewportChange = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open]);

  const portalContent =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                initial={{
                  opacity: 0,
                  y: coords.originY === 'top' ? -5 : 5,
                  scale: 0.97,
                }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: coords.originY === 'top' ? -5 : 5,
                  scale: 0.97,
                }}
                transition={{ type: 'spring', stiffness: 580, damping: 38, mass: 0.7 }}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  bottom: coords.bottom,
                  left: coords.left,
                  right: coords.right,
                  maxWidth: 'calc(100vw - 24px)',
                  maxHeight: hasCategories ? 'min(460px, 68vh)' : 'min(360px, 62vh)',
                  willChange: 'transform, opacity',
                }}
                className={`${menuWidthClass} flex flex-col overflow-hidden rounded-[22px] kash-glass-panel z-[90]`}
              >
                {hasCategories && (
                  <div className="shrink-0 px-2 pt-2 pb-1.5 border-b border-white/[0.08] bg-[#0d1017]/80 backdrop-blur-md">
                    <div
                      role="tablist"
                      aria-label="Filtrar modelos por categoria"
                      className="flex items-center gap-1 overflow-x-auto kash-scroll pb-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeCategory === 'all'}
                        onClick={() => setActiveCategory('all')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                          activeCategory === 'all'
                            ? 'bg-blue-500/25 text-blue-100 border border-blue-400/35'
                            : 'text-slate-300 hover:text-white hover:bg-white/[0.07] border border-transparent'
                        }`}
                      >
                        Todos
                      </button>
                      {derivedCategories.map((cat) => {
                        const active = activeCategory === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setActiveCategory(cat.key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                              active
                                ? 'bg-blue-500/25 text-blue-100 border border-blue-400/35'
                                : 'text-slate-300 hover:text-white hover:bg-white/[0.07] border border-transparent'
                            }`}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto kash-scroll p-1.5 space-y-2">
                  {groupedOptions.map((group) => (
                    <div key={group.key} className="space-y-0.5">
                      {hasCategories && group.label && (
                        <div className="px-2.5 pt-1 pb-0.5 flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            {group.label}
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium">
                            {group.items.length}
                          </span>
                        </div>
                      )}

                      {group.items.map((opt) => {
                        const Icon = opt.icon;
                        const isSelected = opt.value === value;
                        const avail = opt.availabilityStatus
                          ? AVAILABILITY_META[opt.availabilityStatus]
                          : null;
                        const hasRichMeta = Boolean(opt.providerLabel || opt.version || avail);

                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              onChange(opt.value);
                              setOpen(false);
                            }}
                            className={`w-full min-h-[46px] sm:min-h-[42px] px-3 py-2 rounded-[16px] flex items-start justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[var(--kash-accent-active-bg)] text-white'
                                : 'hover:bg-[#191d25] active:bg-[#222732] text-slate-100'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              {Icon && (
                                <div
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                    isSelected
                                      ? 'bg-[#252b38] border border-white/[0.2] text-white'
                                      : 'bg-[#171a22] border border-white/[0.14] text-slate-200'
                                  }`}
                                >
                                  <Icon className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-[13px] font-semibold leading-tight truncate">
                                    {opt.label}
                                  </p>
                                </div>

                                {hasRichMeta && (
                                  <div className="flex flex-wrap items-center gap-1 mt-1">
                                    {opt.providerLabel && (
                                      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[10px] font-medium text-slate-300">
                                        {opt.providerLabel}
                                      </span>
                                    )}
                                    {opt.version && (
                                      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] font-mono text-[10px] text-slate-400 truncate max-w-[165px]">
                                        {opt.version}
                                      </span>
                                    )}
                                    {avail && (
                                      <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-medium ${avail.badgeClass}`}
                                      >
                                        <span className={`w-1.5 h-1.5 rounded-full ${avail.dotClass}`} />
                                        <span>{avail.label}</span>
                                      </span>
                                    )}
                                  </div>
                                )}

                                {opt.description && (
                                  <p
                                    className={`text-[11px] text-slate-300/80 mt-1 ${
                                      hasRichMeta ? 'line-clamp-2 leading-snug' : 'truncate'
                                    }`}
                                  >
                                    {opt.description}
                                  </p>
                                )}
                              </div>
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 text-blue-300 shrink-0 mt-1" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-open={open ? 'true' : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`min-h-[42px] sm:min-h-[38px] px-3.5 rounded-full text-xs sm:text-[13px] font-semibold text-white flex items-center justify-between gap-1.5 cursor-pointer shrink-0 active:scale-95 ${
          transparent
            ? 'kash-ios-pill'
            : `kash-glass-control ${open ? 'border-blue-400/50 bg-[#1b2336]' : ''}`
        } ${triggerClassName}`}
      >
        <span className="truncate">{selected?.label || value}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-300 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-white' : ''
          }`}
        />
      </button>
      {portalContent}
    </>
  );
}
