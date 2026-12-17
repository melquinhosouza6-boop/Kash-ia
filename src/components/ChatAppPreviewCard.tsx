import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Code2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  downloadPwaBundleFromServer,
  fetchWorkspaceFileDetail,
} from '../lib/api.ts';
import {
  buildMultiFilePreviewDocument,
  extractHtmlTitle,
  type PreviewProjectFile,
} from '../lib/appPreviewBuilder.ts';
import type { WorkspaceFile } from '../types/kash.ts';

export interface SavedWebFileRef {
  id: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

interface ChatAppPreviewCardProps {
  projectName?: string;
  inlineFiles: PreviewProjectFile[];
  savedFileRefs: SavedWebFileRef[];
  workspaceFiles?: WorkspaceFile[];
  onOpenWorkspace?: () => void;
  onOpenInStudio?: (file: {
    fileId?: number;
    filename: string;
    language: string;
    content: string;
  }) => void;
}

export const ChatAppPreviewCard: React.FC<ChatAppPreviewCardProps> = memo(
  ({
    projectName,
    inlineFiles,
    savedFileRefs,
    workspaceFiles,
    onOpenWorkspace,
    onOpenInStudio,
  }) => {
    const [previewOpen, setPreviewOpen] = useState(false);
    const [fullscreenOpen, setFullscreenOpen] = useState(false);
    const [deviceMode, setDeviceMode] = useState<'mobile' | 'desktop'>('desktop');
    const [reloadTick, setReloadTick] = useState(0);
    const [loadingFiles, setLoadingFiles] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [fetchedById, setFetchedById] = useState<Record<number, PreviewProjectFile>>({});

    const [downloadingPwa, setDownloadingPwa] = useState(false);
    const [pwaSuccess, setPwaSuccess] = useState(false);
    const [pwaError, setPwaError] = useState<string | null>(null);

    const workspaceContentById = useMemo(() => {
      const map = new Map<number, WorkspaceFile>();
      for (const wf of workspaceFiles || []) {
        map.set(wf.id, wf);
      }
      return map;
    }, [workspaceFiles]);

    const resolvedFiles = useMemo(() => {
      const byName = new Map<string, PreviewProjectFile>();

      for (const ref of savedFileRefs) {
        const fetched = fetchedById[ref.id];
        if (fetched && fetched.content) {
          byName.set(fetched.filename.toLowerCase(), fetched);
          continue;
        }
        const cached = workspaceContentById.get(ref.id);
        if (cached && cached.content) {
          byName.set(cached.filename.toLowerCase(), {
            filename: cached.filename,
            content: cached.content,
          });
        }
      }

      for (const inf of inlineFiles) {
        if (inf.filename && inf.content) {
          byName.set(inf.filename.toLowerCase(), inf);
        }
      }

      return Array.from(byName.values());
    }, [savedFileRefs, fetchedById, workspaceContentById, inlineFiles]);

    const allKnownFilenames = useMemo(() => {
      const names = new Set<string>();
      for (const ref of savedFileRefs) names.add(ref.filename);
      for (const inf of inlineFiles) names.add(inf.filename);
      return Array.from(names);
    }, [savedFileRefs, inlineFiles]);

    const displayTitle = useMemo(() => {
      const trimmedProp = projectName?.trim();
      if (trimmedProp) return trimmedProp;
      const fromHtml = extractHtmlTitle(resolvedFiles, '');
      if (fromHtml) return fromHtml;
      const cachedProj = savedFileRefs
        .map((r) => workspaceContentById.get(r.id)?.projectName)
        .find((p) => p && p.trim());
      return cachedProj || 'App / Site KASH IA';
    }, [projectName, resolvedFiles, savedFileRefs, workspaceContentById]);

    const ensureSavedFilesLoaded = useCallback(async () => {
      const missingIds = savedFileRefs
        .filter((ref) => {
          if (fetchedById[ref.id]?.content) return false;
          const cached = workspaceContentById.get(ref.id);
          if (cached?.content) return false;
          return true;
        })
        .map((r) => r.id);

      if (missingIds.length === 0) return;

      setLoadingFiles(true);
      setLoadError(null);
      try {
        const details = await Promise.all(missingIds.map((id) => fetchWorkspaceFileDetail(id)));
        const patch: Record<number, PreviewProjectFile> = {};
        for (const d of details) {
          if (d?.id && typeof d.content === 'string') {
            patch[d.id] = { filename: d.filename, content: d.content };
          }
        }
        setFetchedById((prev) => ({ ...prev, ...patch }));
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Não foi possível carregar os arquivos da prévia.'
        );
      } finally {
        setLoadingFiles(false);
      }
    }, [savedFileRefs, fetchedById, workspaceContentById]);

    useEffect(() => {
      if ((previewOpen || fullscreenOpen) && savedFileRefs.length > 0) {
        void ensureSavedFilesLoaded();
      }
    }, [previewOpen, fullscreenOpen, savedFileRefs.length, ensureSavedFilesLoaded]);

    useEffect(() => {
      if (!fullscreenOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setFullscreenOpen(false);
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [fullscreenOpen]);

    const entryFile = useMemo(() => {
      return (
        resolvedFiles.find((f) => /^index\.html?$/i.test(f.filename)) ||
        resolvedFiles.find((f) => /\.(html|htm)$/i.test(f.filename)) ||
        resolvedFiles.find((f) => /\.(jsx|tsx)$/i.test(f.filename)) ||
        resolvedFiles.find((f) => /\.svg$/i.test(f.filename)) ||
        resolvedFiles[0] ||
        null
      );
    }, [resolvedFiles]);

    const previewDoc = useMemo(() => {
      if (!entryFile || (!previewOpen && !fullscreenOpen)) return '';
      return buildMultiFilePreviewDocument({
        activeFilename: entryFile.filename,
        activeCode: entryFile.content,
        projectFiles: resolvedFiles,
        includeConsoleBridge: false,
      });
    }, [entryFile, previewOpen, fullscreenOpen, resolvedFiles]);

    const handleTogglePreview = () => {
      setPreviewOpen((v) => !v);
    };

    const handleDownloadPwa = async () => {
      if (downloadingPwa) return;
      setDownloadingPwa(true);
      setPwaError(null);
      setPwaSuccess(false);
      try {
        await downloadPwaBundleFromServer({
          projectName: displayTitle,
          files: inlineFiles,
          fileIds: savedFileRefs.map((r) => r.id),
        });
        setPwaSuccess(true);
        setTimeout(() => setPwaSuccess(false), 3200);
      } catch (err) {
        setPwaError(err instanceof Error ? err.message : 'Falha ao gerar pacote PWA.');
      } finally {
        setDownloadingPwa(false);
      }
    };

    const handleOpenStudioClick = () => {
      if (!onOpenInStudio) return;
      const targetSaved =
        savedFileRefs.find((r) => /^index\.html?$/i.test(r.filename)) ||
        savedFileRefs.find((r) => /\.(html|htm|jsx|tsx)$/i.test(r.filename)) ||
        savedFileRefs[0];
      if (targetSaved) {
        const ext = targetSaved.filename.split('.').pop()?.toLowerCase() || 'html';
        onOpenInStudio({
          fileId: targetSaved.id,
          filename: targetSaved.filename,
          language: ext,
          content: '',
        });
        return;
      }
      if (entryFile) {
        const ext = entryFile.filename.split('.').pop()?.toLowerCase() || 'html';
        onOpenInStudio({
          filename: entryFile.filename,
          language: ext,
          content: entryFile.content,
        });
      }
    };

    const renderPreviewViewport = (isFullscreen: boolean) => {
      if (loadingFiles && !previewDoc) {
        return (
          <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-slate-400 bg-[#090b10]">
            <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            <span className="text-xs">Montando prévia interativa do app...</span>
          </div>
        );
      }
      if (loadError) {
        return (
          <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 text-center bg-[#090b10]">
            <p className="text-xs text-red-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void ensureSavedFilesLoaded()}
              className="px-3.5 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tentar novamente</span>
            </button>
          </div>
        );
      }
      if (!previewDoc) {
        return (
          <div className="flex items-center justify-center py-12 text-xs text-slate-400 bg-[#090b10]">
            Prévia ainda carregando...
          </div>
        );
      }
      return (
        <div
          className={`w-full bg-[#06080d] flex justify-center overflow-hidden ${
            isFullscreen ? 'flex-1 h-full p-2 sm:p-5' : 'p-2 sm:p-3'
          }`}
        >
          <iframe
            key={`chat-preview-${reloadTick}-${isFullscreen ? 'fs' : 'inline'}`}
            title={`Prévia: ${displayTitle}`}
            sandbox="allow-scripts allow-forms allow-modals allow-downloads"
            srcDoc={previewDoc}
            className={`bg-white border-0 transition-all duration-200 ${
              deviceMode === 'mobile'
                ? `w-[390px] max-w-full rounded-[26px] shadow-2xl ${
                    isFullscreen ? 'h-full' : 'h-[520px]'
                  }`
                : `w-full rounded-xl ${isFullscreen ? 'h-full' : 'h-[440px]'}`
            }`}
          />
        </div>
      );
    };

    return (
      <div className="my-3 rounded-2xl overflow-hidden border border-blue-400/25 bg-[#0c101b] shadow-lg">
        {/* Header Bar */}
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#12192b] via-[#101626] to-[#0e1320] border-b border-white/[0.07]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center text-blue-300 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{displayTitle}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {allKnownFilenames.length}{' '}
                {allKnownFilenames.length === 1 ? 'arquivo' : 'arquivos'} ·{' '}
                {allKnownFilenames.slice(0, 3).join(', ')}
                {allKnownFilenames.length > 3 ? ` +${allKnownFilenames.length - 3}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePreview}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                previewOpen
                  ? 'bg-white text-[#08090a] hover:bg-slate-200'
                  : 'bg-blue-500/25 hover:bg-blue-500/35 border border-blue-400/35 text-blue-100'
              }`}
            >
              {previewOpen ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ocultar Prévia</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Ver Prévia</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={downloadingPwa}
              onClick={() => void handleDownloadPwa()}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
            >
              {downloadingPwa ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Gerando PWA...</span>
                </>
              ) : pwaSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span>PWA Baixado</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Baixar PWA</span>
                </>
              )}
            </button>

            {onOpenInStudio && (
              <button
                type="button"
                onClick={handleOpenStudioClick}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-slate-100 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Code2 className="w-3.5 h-3.5 text-blue-300" />
                <span>Studio</span>
              </button>
            )}

            {onOpenWorkspace && savedFileRefs.length > 0 && (
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 text-xs font-medium cursor-pointer whitespace-nowrap transition-colors"
              >
                Biblioteca
              </button>
            )}
          </div>
        </div>

        {pwaError && (
          <div className="px-4 py-2 bg-red-500/15 border-b border-red-400/25 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{pwaError}</span>
            <button
              type="button"
              onClick={() => setPwaError(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Collapsible Live Preview Pane */}
        {previewOpen && (
          <div>
            <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 bg-[#0b0e17] border-b border-white/[0.06]">
              <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.05]">
                <button
                  type="button"
                  onClick={() => setDeviceMode('desktop')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                    deviceMode === 'desktop'
                      ? 'bg-white/[0.16] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceMode('mobile')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                    deviceMode === 'mobile'
                      ? 'bg-white/[0.16] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>Celular</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReloadTick((n) => n + 1)}
                  title="Recarregar prévia"
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Recarregar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-[11px] text-white font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Tela cheia</span>
                </button>
              </div>
            </div>

            {renderPreviewViewport(false)}
          </div>
        )}

        {/* Fullscreen Interactive Modal */}
        {fullscreenOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Prévia em tela cheia: ${displayTitle}`}
              className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-xl flex flex-col"
            >
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#0d111b] border-b border-white/[0.08]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="text-sm font-semibold text-white truncate">
                    {displayTitle}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => setDeviceMode('desktop')}
                      className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 cursor-pointer ${
                        deviceMode === 'desktop'
                          ? 'bg-white/[0.18] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeviceMode('mobile')}
                      className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 cursor-pointer ${
                        deviceMode === 'mobile'
                          ? 'bg-white/[0.18] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Celular</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setReloadTick((n) => n + 1)}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Recarregar</span>
                  </button>

                  <button
                    type="button"
                    disabled={downloadingPwa}
                    onClick={() => void handleDownloadPwa()}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {downloadingPwa ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>{downloadingPwa ? 'Gerando PWA...' : 'Baixar PWA'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFullscreenOpen(false)}
                    aria-label="Fechar prévia"
                    className="px-3 py-1.5 rounded-xl bg-white text-[#08090a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Fechar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFullscreenOpen(false)}
                    aria-label="Fechar modal"
                    className="sm:hidden p-1.5 rounded-full bg-white/[0.08] text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {renderPreviewViewport(true)}
            </div>,
            document.body
          )}
      </div>
    );
  }
);
