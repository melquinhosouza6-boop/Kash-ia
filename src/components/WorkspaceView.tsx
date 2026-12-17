import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Check,
  Code2,
  Download,
  FileArchive,
  FilePlus2,
  FolderOpen,
  Save,
  Smartphone,
  Trash2,
  Video,
} from 'lucide-react';
import type { WorkspaceFile } from '../types/kash.ts';
import {
  downloadAsDocx,
  downloadAsPdf,
  downloadAsTxt,
  downloadOriginalFile,
  downloadProjectAsZip,
} from '../lib/fileExport.ts';
import {
  downloadWorkspaceFileFromServer,
  executeDirectTool,
  fetchWorkspaceFileBlobUrl,
  resolveApiUrl,
} from '../lib/api.ts';

interface WorkspaceViewProps {
  files: WorkspaceFile[];
  loading: boolean;
  onCreateFile: (payload: {
    filename: string;
    projectName: string;
    content: string;
  }) => Promise<WorkspaceFile>;
  onUpdateFile: (
    id: number,
    patch: { filename?: string; projectName?: string; content?: string }
  ) => Promise<void>;
  onDeleteFile: (id: number) => Promise<void>;
  onEnsureFileContent?: (fileId: number) => Promise<WorkspaceFile | null>;
  onFileGenerated?: (file: WorkspaceFile) => void;
  onOpenInStudio?: (file: WorkspaceFile) => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  files,
  loading,
  onCreateFile,
  onUpdateFile,
  onDeleteFile,
  onEnsureFileContent,
  onFileGenerated,
  onOpenInStudio,
}) => {
  const [selectedProject, setSelectedProject] = useState<string>('Todos');
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [editorFilename, setEditorFilename] = useState('');
  const [editorProject, setEditorProject] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [convertTarget, setConvertTarget] = useState<string>('pdf');
  const [converting, setConverting] = useState(false);
  const [exportingAndroid, setExportingAndroid] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [creating, setCreating] = useState(false);
  const [newFilename, setNewFilename] = useState('');
  const [newProjectName, setNewProjectName] = useState('Projeto Principal');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [loadingVideoPreview, setLoadingVideoPreview] = useState(false);

  const projects = useMemo(() => {
    const set = new Set<string>(['Todos']);
    for (const f of files) {
      if (f.projectName) set.add(f.projectName);
    }
    return Array.from(set);
  }, [files]);

  const visibleFiles = useMemo(() => {
    if (selectedProject === 'Todos') return files;
    return files.filter((f) => f.projectName === selectedProject);
  }, [files, selectedProject]);

  const activeFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) || visibleFiles[0] || null,
    [files, selectedFileId, visibleFiles]
  );

  const selectFile = (file: WorkspaceFile) => {
    setSelectedFileId(file.id);
    setEditorContent(file.content);
    setEditorFilename(file.filename);
    setEditorProject(file.projectName);
    setConfirmDeleteId(null);
    if (!file.isBinary && file.hasContent && !file.content && onEnsureFileContent) {
      void onEnsureFileContent(file.id).then((loaded) => {
        if (loaded) setEditorContent(loaded.content || '');
      });
    }
  };

  React.useEffect(() => {
    if (activeFile && activeFile.id !== selectedFileId) {
      setSelectedFileId(activeFile.id);
      setEditorContent(activeFile.content);
      setEditorFilename(activeFile.filename);
      setEditorProject(activeFile.projectName);
      setConfirmDeleteId(null);
      if (
        !activeFile.isBinary &&
        activeFile.hasContent &&
        !activeFile.content &&
        onEnsureFileContent
      ) {
        void onEnsureFileContent(activeFile.id).then((loaded) => {
          if (loaded) setEditorContent(loaded.content || '');
        });
      }
    }
  }, [activeFile, selectedFileId, onEnsureFileContent]);

  useEffect(() => {
    const isVideo =
      Boolean(activeFile?.isBinary) &&
      (activeFile!.mimeType.toLowerCase().startsWith('video/') ||
        /\.(mp4|webm|mov)$/i.test(activeFile!.filename));

    if (!activeFile || !isVideo) {
      setVideoPreviewUrl(null);
      setLoadingVideoPreview(false);
      return;
    }

    if (activeFile.mediaUrl) {
      setVideoPreviewUrl(resolveApiUrl(activeFile.mediaUrl));
      setLoadingVideoPreview(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoadingVideoPreview(true);
    setVideoPreviewUrl(null);

    fetchWorkspaceFileBlobUrl(activeFile.id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setVideoPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setVideoPreviewUrl(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingVideoPreview(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeFile]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilename.trim()) return;
    const created = await onCreateFile({
      filename: newFilename.trim(),
      projectName: newProjectName.trim() || 'Projeto Principal',
      content: '',
    });
    setNewFilename('');
    setCreating(false);
    selectFile(created);
  };

  const handleSave = async () => {
    if (!activeFile || activeFile.isBinary) return;
    await onUpdateFile(activeFile.id, {
      filename: editorFilename,
      projectName: editorProject,
      content: editorContent,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleConvertFile = async () => {
    if (!activeFile || activeFile.isBinary) return;
    setConverting(true);
    setStatusMessage(null);
    try {
      const res = await executeDirectTool<{ file: WorkspaceFile }>('convert_file', {
        fileId: activeFile.id,
        targetFormat: convertTarget,
      });
      if (res.file) {
        onFileGenerated?.(res.file);
        setStatusMessage(`Arquivo convertido para ${res.file.filename}.`);
        selectFile(res.file);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Falha na conversão.');
    } finally {
      setConverting(false);
    }
  };

  const handleExportAndroidBundle = async () => {
    setExportingAndroid(true);
    setStatusMessage(null);
    try {
      const res = await executeDirectTool<{ file: WorkspaceFile }>('export_android_zip', {
        projectName: selectedProject,
      });
      if (res.file) {
        onFileGenerated?.(res.file);
        setStatusMessage(`Pacote Android pronto: ${res.file.filename}`);
        await downloadWorkspaceFileFromServer(res.file.id, res.file.filename);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Falha ao gerar pacote Android.');
    } finally {
      setExportingAndroid(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[var(--kash-bg)]">
      {/* Top toolbar */}
      <div className="px-4 sm:px-6 py-4 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3 bg-[var(--kash-header-bg)]">
        <div>
          <h1 className="font-display text-xl font-bold text-white">
            Biblioteca e Área de Trabalho
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Edite códigos, converta formatos e exporte em PDF, DOCX, XLSX, PPTX, ZIP ou Android APK
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleFiles.some((f) => !f.isBinary) && (
            <button
              type="button"
              disabled={exportingAndroid}
              onClick={() => void handleExportAndroidBundle()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Smartphone className="w-4 h-4" />
              <span>{exportingAndroid ? 'Gerando...' : 'Preparar Android APK'}</span>
            </button>
          )}
          {visibleFiles.length > 0 && (
            <button
              type="button"
              onClick={() =>
                downloadProjectAsZip(
                  selectedProject === 'Todos' ? 'kash-biblioteca' : selectedProject,
                  visibleFiles
                )
              }
              className="kash-ios-glass-pill-subtle min-h-[40px] px-3.5 py-2 rounded-xl text-slate-200 text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Archive className="w-4 h-4 text-violet-400" />
              <span>Baixar ZIP</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>Novo arquivo</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 sm:px-6 py-2 bg-blue-500/10 border-b border-blue-400/20 text-xs text-blue-200 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-blue-300 hover:text-white cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {creating && (
        <form
          onSubmit={handleCreate}
          className="px-4 sm:px-6 py-3 bg-[var(--kash-panel-bg)] border-b border-white/[0.06] flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={newFilename}
            onChange={(e) => setNewFilename(e.target.value)}
            placeholder="Nome do arquivo (ex: app.py, index.html, resumo.md)"
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <input
            type="text"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="Nome do projeto"
            className="sm:w-52 min-h-[40px] px-3 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
          >
            Criar
          </button>
        </form>
      )}

      {/* Main split */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Project & file sidebar */}
        <div className="lg:w-72 border-b lg:border-b-0 lg:border-r border-white/[0.06] bg-white/[0.02] flex flex-col max-h-56 lg:max-h-none overflow-hidden shrink-0">
          <div className="p-3 border-b border-white/[0.06] flex items-center gap-1.5 overflow-x-auto">
            {projects.map((proj) => (
              <button
                key={proj}
                type="button"
                onClick={() => setSelectedProject(proj)}
                data-active={selectedProject === proj ? 'true' : undefined}
                className={`kash-ios-glass-pill-subtle px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedProject === proj
                    ? 'text-white'
                    : 'text-slate-400 hover:text-white bg-transparent'
                }`}
              >
                {proj}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto kash-scroll divide-y divide-white/[0.05]">
            {loading ? (
              <div className="p-4 text-xs text-slate-500">Carregando arquivos...</div>
            ) : visibleFiles.length === 0 ? (
              <div className="p-6 text-center">
                <FolderOpen className="w-7 h-7 text-slate-600 mx-auto mb-2" />
                <p className="text-xs text-slate-400">
                  Nenhum arquivo salvo ainda. Peça à KASH IA para gerar documentos, planilhas, apresentações ou projetos.
                </p>
              </div>
            ) : (
              visibleFiles.map((file) => {
                const isSelected = activeFile?.id === file.id;
                return (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => selectFile(file)}
                    className={`w-full px-3.5 py-3 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-600/12' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className={`text-xs font-mono truncate ${isSelected ? 'text-blue-300 font-semibold' : 'text-slate-200'}`}>
                        {file.filename}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5 tabular-nums">
                        {file.projectName} · {file.sizeBytes} B
                      </p>
                    </div>
                    {file.mimeType.toLowerCase().startsWith('video/') ||
                    /\.(mp4|webm|mov)$/i.test(file.filename) ? (
                      <Video className="w-4 h-4 text-violet-400 shrink-0" />
                    ) : file.isBinary ? (
                      <FileArchive className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Code2 className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* File editor / binary viewer */}
        <div className="flex-1 flex flex-col overflow-hidden bg-[var(--kash-bg)]">
          {activeFile ? (
            <>
              <div className="px-4 py-3 border-b border-white/[0.06] bg-white/[0.025] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={editorFilename}
                    onChange={(e) => setEditorFilename(e.target.value)}
                    disabled={activeFile.isBinary}
                    aria-label="Nome do arquivo"
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] font-mono text-xs text-white focus:outline-none w-44 sm:w-56 disabled:opacity-70"
                  />
                  <input
                    type="text"
                    value={editorProject}
                    onChange={(e) => setEditorProject(e.target.value)}
                    disabled={activeFile.isBinary}
                    aria-label="Projeto"
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-slate-300 focus:outline-none w-36 disabled:opacity-70"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!activeFile.isBinary && (
                    <>
                      {onOpenInStudio && (
                        <button
                          type="button"
                          onClick={() => onOpenInStudio(activeFile)}
                          className="min-h-[36px] px-3 rounded-lg bg-violet-600/20 border border-violet-400/30 hover:bg-violet-600/30 text-violet-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>Abrir no Studio</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSave}
                        className="min-h-[36px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        {savedNotice ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{savedNotice ? 'Salvo' : 'Salvar'}</span>
                      </button>

                      <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.08] rounded-lg px-1.5">
                        <select
                          aria-label="Formato para converter"
                          value={convertTarget}
                          onChange={(e) => setConvertTarget(e.target.value)}
                          className="bg-transparent text-xs text-slate-200 py-1.5 focus:outline-none"
                        >
                          <option value="pdf" className="bg-[#141519]">PDF</option>
                          <option value="docx" className="bg-[#141519]">DOCX</option>
                          <option value="xlsx" className="bg-[#141519]">XLSX</option>
                          <option value="pptx" className="bg-[#141519]">PPTX</option>
                          <option value="html" className="bg-[#141519]">HTML</option>
                          <option value="csv" className="bg-[#141519]">CSV</option>
                          <option value="zip" className="bg-[#141519]">ZIP</option>
                        </select>
                        <button
                          type="button"
                          disabled={converting}
                          onClick={() => void handleConvertFile()}
                          className="px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-xs text-white flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>{converting ? '...' : 'Converter'}</span>
                        </button>
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      activeFile.isBinary
                        ? void downloadWorkspaceFileFromServer(activeFile.id, activeFile.filename)
                        : downloadOriginalFile(editorFilename, editorContent, activeFile.mimeType)
                    }
                    className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar</span>
                  </button>

                  {!activeFile.isBinary && (
                    <>
                      <button
                        type="button"
                        onClick={() => downloadAsTxt(editorFilename, editorContent)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer"
                      >
                        .TXT
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadAsPdf(editorFilename, editorContent)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer"
                      >
                        .PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadAsDocx(editorFilename, editorContent)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer"
                      >
                        .DOCX
                      </button>
                    </>
                  )}

                  {confirmDeleteId === activeFile.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void onDeleteFile(activeFile.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirmar exclusão
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-2 rounded-lg bg-white/[0.06] text-xs text-slate-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeFile.id)}
                      aria-label="Excluir arquivo"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {activeFile.isBinary ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center overflow-y-auto">
                  {activeFile.mimeType.toLowerCase().startsWith('video/') ||
                  /\.(mp4|webm|mov)$/i.test(activeFile.filename) ? (
                    <div className="w-full max-w-xl mb-4">
                      {loadingVideoPreview ? (
                        <div className="h-56 rounded-2xl border border-white/10 bg-black/60 flex items-center justify-center text-xs text-slate-400">
                          Carregando prévia do vídeo...
                        </div>
                      ) : videoPreviewUrl ? (
                        <video
                          src={videoPreviewUrl}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-[360px] rounded-2xl border border-white/10 bg-black"
                        />
                      ) : (
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300">
                          <Video className="w-8 h-8" />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 mb-4">
                      <FileArchive className="w-8 h-8" />
                    </div>
                  )}
                  <p className="font-mono text-sm font-semibold text-white">
                    {activeFile.filename}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Arquivo binário pronto ({activeFile.sizeBytes} bytes · {activeFile.mimeType})
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadWorkspaceFileFromServer(activeFile.id, activeFile.filename)
                    }
                    className="mt-5 min-h-[42px] px-5 rounded-xl bg-white text-[#141519] hover:bg-slate-200 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Baixar arquivo real</span>
                  </button>
                </div>
              ) : (
                <textarea
                  value={editorContent}
                  onChange={(e) => setEditorContent(e.target.value)}
                  spellCheck={false}
                  className="flex-1 w-full p-4 sm:p-6 bg-transparent text-slate-200 font-mono text-[13px] leading-relaxed resize-none focus:outline-none"
                  placeholder="Conteúdo do arquivo..."
                />
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <FolderOpen className="w-10 h-10 text-slate-600 mb-3" />
              <p className="text-sm font-medium text-slate-300">
                Selecione ou crie um arquivo para editar, converter e exportar
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">
                Arquivos gerados pelo KASH IA (PDF, DOCX, XLSX, PPTX, ZIP, código ou projetos) aparecem automaticamente aqui.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
