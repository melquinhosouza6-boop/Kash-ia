import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ImageOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { triggerHaptic } from '../lib/haptics.ts';

export interface LightboxImageItem {
  src: string;
  alt?: string;
  filename?: string;
  subtitle?: string;
}

interface ImageLightboxModalProps {
  open: boolean;
  images: LightboxImageItem[];
  initialIndex?: number;
  onClose: () => void;
}

function inferDownloadFilename(item: LightboxImageItem, index: number): string {
  if (item.filename && item.filename.trim()) return item.filename.trim();
  const src = item.src || '';
  const ext = src.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(src)
    ? 'webp'
    : src.startsWith('data:image/jpeg') ||
      src.startsWith('data:image/jpg') ||
      /\.jpe?g(\?|$)/i.test(src)
    ? 'jpg'
    : 'png';
  return `kash_imagem_${index + 1}.${ext}`;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  open,
  images,
  initialIndex = 0,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [zoomed, setZoomed] = useState(false);
  const [imgError, setImgError] = useState(false);

  const safeImages = images.filter((img) => Boolean(img?.src));
  const total = safeImages.length;
  const clampedIndex = total > 0 ? Math.max(0, Math.min(index, total - 1)) : 0;
  const activeItem = safeImages[clampedIndex] || null;

  useEffect(() => {
    if (open) {
      setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1))));
      setZoomed(false);
      setImgError(false);
    }
  }, [open, initialIndex, images.length]);

  useEffect(() => {
    setZoomed(false);
    setImgError(false);
  }, [clampedIndex]);

  const goPrev = useCallback(() => {
    if (total <= 1) return;
    triggerHaptic(6);
    setIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  const goNext = useCallback(() => {
    if (total <= 1) return;
    triggerHaptic(6);
    setIndex((prev) => (prev + 1) % total);
  }, [total]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, goPrev, goNext]);

  const handleDownload = async () => {
    if (!activeItem) return;
    triggerHaptic(8);
    const filename = inferDownloadFilename(activeItem, clampedIndex);
    try {
      if (activeItem.src.startsWith('data:') || activeItem.src.startsWith('blob:')) {
        const a = document.createElement('a');
        a.href = activeItem.src;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }

      const downloadUrl = activeItem.src.includes('/api/media/')
        ? `${activeItem.src}${activeItem.src.includes('?') ? '&' : '?'}download=1`
        : activeItem.src;

      const res = await fetch(downloadUrl, { credentials: 'include' });
      if (res.ok) {
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        return;
      }
    } catch {
      // Fallback below
    }

    const a = document.createElement('a');
    a.href = activeItem.src;
    a.download = filename;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <AnimatePresence>
      {open && activeItem && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Visualizador de imagem em tela cheia"
          onClick={onClose}
          className="fixed inset-0 z-[95] bg-[#040508] flex flex-col select-none"
        >
          {/* Top Solid Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-20 pt-safe kash-liquid-header"
          >
            <div className="max-w-6xl mx-auto px-3.5 sm:px-6 min-h-[60px] flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs sm:text-sm font-semibold text-white truncate">
                  {activeItem.filename || activeItem.alt || 'Visualização da imagem'}
                </p>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-300 tabular-nums">
                  {activeItem.subtitle && <span className="truncate">{activeItem.subtitle}</span>}
                  {activeItem.subtitle && total > 1 && <span aria-hidden="true">·</span>}
                  {total > 1 && (
                    <span>
                      {clampedIndex + 1} de {total}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  aria-label={zoomed ? 'Reduzir zoom' : 'Ampliar zoom'}
                  title={zoomed ? 'Reduzir zoom' : 'Ampliar zoom'}
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] rounded-full kash-ios-pill text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => void handleDownload()}
                  aria-label="Baixar imagem"
                  className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-full kash-ios-pill text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span className="hidden sm:inline">Baixar</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Fechar tela cheia"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] rounded-full bg-white text-[#06070a] hover:bg-slate-200 flex items-center justify-center transition-colors cursor-pointer shadow-lg"
                >
                  <X className="w-4 h-4 stroke-[2.4]" />
                </button>
              </div>
            </div>
          </div>

          {/* Center Image Stage */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center p-3 sm:p-8 overflow-auto">
            {total > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label="Imagem anterior"
                className="fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] rounded-full kash-ios-pill text-white flex items-center justify-center transition-colors cursor-pointer shadow-xl"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <motion.div
              key={`${activeItem.src}-${clampedIndex}`}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => {
                e.stopPropagation();
                if (!imgError) {
                  setZoomed((z) => !z);
                }
              }}
              className={`relative flex items-center justify-center ${
                imgError ? '' : 'kash-alpha-checkerboard rounded-2xl overflow-hidden'
              } ${
                zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            >
              {imgError ? (
                <div className="rounded-2xl border border-white/15 bg-white/[0.04] px-6 py-8 text-center space-y-2 max-w-xs">
                  <ImageOff className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-xs text-slate-300">
                    Não foi possível carregar esta imagem em alta resolução.
                  </p>
                </div>
              ) : (
                <img
                  src={activeItem.src}
                  alt={activeItem.alt || 'Imagem em tela cheia'}
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  style={{
                    transform: zoomed ? 'scale(1.65)' : 'scale(1)',
                    transformOrigin: 'center center',
                  }}
                  className="max-h-[82dvh] max-w-[92vw] sm:max-w-[86vw] w-auto h-auto object-contain rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.85)] border border-white/[0.1] transition-transform duration-200 ease-out"
                />
              )}
            </motion.div>

            {total > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label="Próxima imagem"
                className="fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 min-h-[44px] min-w-[44px] rounded-full bg-black/70 hover:bg-black/90 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shadow-xl"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Bottom Thumbnail Strip for Multi-Image Messages */}
          {total > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-20 pb-safe px-4 py-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-center gap-2 overflow-x-auto"
            >
              {safeImages.map((img, i) => (
                <button
                  key={`${img.src}-${i}`}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Ver imagem ${i + 1}`}
                  className={`w-12 h-12 rounded-xl overflow-hidden border transition-all shrink-0 cursor-pointer ${
                    i === clampedIndex
                      ? 'border-blue-400 ring-2 ring-blue-400/40 scale-105'
                      : 'border-white/15 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={img.src}
                    alt={img.alt || `Miniatura ${i + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
