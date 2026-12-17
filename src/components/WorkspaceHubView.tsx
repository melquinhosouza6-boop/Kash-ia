import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckSquare,
  Cloud,
  Download,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Loader2,
  Pin,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  apiFetch,
  downloadCloudBackupFromServer,
  downloadWorkspaceFileFromServer,
} from '../lib/api.ts';
import type { ProjectItem, ProjectTask, UsageStats, WorkspaceFile } from '../types/kash.ts';

interface WorkspaceHubViewProps {
  initialTab?: 'projects' | 'cloud';
  projects: ProjectItem[];
  files: WorkspaceFile[];
  usageStats: UsageStats | null;
  storageLimitMb: number;
  onRefreshProjects: () => Promise<void>;
  onRefreshFiles: () => Promise<void>;
  onOpenProjectInChat: (projectName: string) => Promise<void>;
  onOpenStudio: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const WorkspaceHubView: React.FC<WorkspaceHubViewProps> = ({
  initialTab = 'projects',
  projects,
  files,
  usageStats,
  storageLimitMb,
  onRefreshProjects,
  onRefreshFiles,
  onOpenProjectInChat,
  onOpenStudio,
}) => {
  const [tab, setTab] = useState<'projects' | 'cloud'>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // KASH WORKSPACE states
  const [projName, setProjName] = useState('');
  const [projStack, setProjStack] = useState('Web / Full-Stack');
  const [projDesc, setProjDesc] = useState('');
  const [projInstructions, setProjInstructions] = useState('');
  const [creatingProj, setCreatingProj] = useState(false);
  const [selectedProjId, setSelectedProjId] = useState<number | null>(projects[0]?.id ?? null);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  // KASH CLOUD states
  const [cloudProjectFilter, setCloudProjectFilter] = useState('Todos');
  const [cloudFolderInput, setCloudFolderInput] = useState('/documentos');
  const [uploading, setUploading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjId) || projects[0] || null,
    [projects, selectedProjId]
  );

  const cloudProjects = useMemo(() => {
    const s = new Set<string>(['Todos']);
    files.forEach((f) => {
      if (f.projectName?.trim()) s.add(f.projectName.trim());
    });
    return Array.from(s);
  }, [files]);

  const filteredCloudFiles = useMemo(() => {
    return files.filter(
      (f) => cloudProjectFilter === 'Todos' || f.projectName === cloudProjectFilter
    );
  }, [files, cloudProjectFilter]);

  const usedBytes =
    usageStats?.storageBytes ?? files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
  const limitBytes = Math.max(1, storageLimitMb) * 1024 * 1024;
  const usedPct = Math.min(100, Math.round((usedBytes / limitBytes) * 100));

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim() || creatingProj) return;
    setCreatingProj(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ project: ProjectItem }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: projName.trim(),
          targetStack: projStack.trim() || 'Web / Full-Stack',
          description: projDesc.trim(),
          instructions: projInstructions.trim(),
          tasks: [],
        }),
      });
      setProjName('');
      setProjDesc('');
      setProjInstructions('');
      await onRefreshProjects();
      setSelectedProjId(res.project.id);
      setStatusMsg(`Projeto "${res.project.name}" criado no KASH Workspace.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar projeto.');
    } finally {
      setCreatingProj(false);
    }
  };

  const handleUpdateProjectTasks = async (proj: ProjectItem, tasks: ProjectTask[]) => {
    try {
      await apiFetch(`/api/projects/${proj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tasks }),
      });
      await onRefreshProjects();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar tarefas.');
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !newTaskTitle.trim()) return;
    const next: ProjectTask[] = [
      ...(selectedProject.tasks || []),
      {
        id: `${Date.now()}`,
        title: newTaskTitle.trim(),
        done: false,
        priority: 'media',
      },
    ];
    setNewTaskTitle('');
    await handleUpdateProjectTasks(selectedProject, next);
  };

  const handleDeleteProject = async (id: number) => {
    try {
      await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
      await onRefreshProjects();
      if (selectedProjId === id) setSelectedProjId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir projeto.');
    }
  };

  const handleCloudUpload = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    setUploading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let count = 0;
      for (const file of Array.from(fileList)) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
          reader.readAsDataURL(file);
        });
        await apiFetch('/api/cloud/upload', {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            projectName:
              cloudProjectFilter !== 'Todos'
                ? cloudProjectFilter
                : selectedProject?.name || 'KASH Cloud',
            folderPath: cloudFolderInput || '/',
            mimeType: file.type || 'application/octet-stream',
            dataBase64: dataUrl,
          }),
        });
        count += 1;
      }
      await onRefreshFiles();
      setStatusMsg(`${count} arquivo(s) salvo(s) no KASH Cloud.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro no upload.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadBackup = async () => {
    setBackingUp(true);
    setErrorMsg(null);
    try {
      await downloadCloudBackupFromServer();
      setStatusMsg('Backup completo (.zip) baixado com sucesso.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao baixar backup.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreZip = async (file: File | null) => {
    if (!file) return;
    setRestoring(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler arquivo ZIP.'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{
        restored: { projects: number; memories: number; files: number };
      }>('/api/cloud/restore', {
        method: 'POST',
        body: JSON.stringify({ zipBase64: dataUrl }),
      });
      await Promise.all([onRefreshProjects(), onRefreshFiles()]);
      setStatusMsg(
        `Backup restaurado: ${res.restored.projects} projetos, ${res.restored.memories} memórias e ${res.restored.files} arquivos.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao restaurar backup.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              {tab === 'projects' ? 'KASH Workspace · Projetos' : 'KASH Cloud · Arquivos & Backup'}
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              {tab === 'projects'
                ? 'Ambientes de longa duração com instruções persistentes, tarefas e contexto compartilhado.'
                : 'Organize arquivos em pastas, faça upload e gere backups completos em ZIP.'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-2xl kash-glass-panel border-0 self-start">
            <button
              type="button"
              onClick={() => setTab('projects')}
              data-active={tab === 'projects' ? 'true' : undefined}
              className={`kash-ios-glass-pill-subtle px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 cursor-pointer ${
                tab === 'projects' ? 'text-white' : 'text-slate-300 hover:text-white bg-transparent'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>Workspace ({projects.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('cloud')}
              data-active={tab === 'cloud' ? 'true' : undefined}
              className={`kash-ios-glass-pill-subtle px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 cursor-pointer ${
                tab === 'cloud' ? 'text-white' : 'text-slate-300 hover:text-white bg-transparent'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>KASH Cloud ({files.length})</span>
            </button>
          </div>
        </div>

        {(errorMsg || statusMsg) && (
          <div
            className={`rounded-2xl px-4 py-3 text-sm border ${
              errorMsg
                ? 'bg-red-500/10 border-red-500/30 text-red-200'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            }`}
          >
            {errorMsg || statusMsg}
          </div>
        )}

        {tab === 'projects' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left column: Create + Project list */}
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleCreateProject}
                className="rounded-3xl kash-glass-panel border-0 p-5 space-y-3"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Novo Projeto de Longa Duração
                </p>
                <input
                  type="text"
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Nome do projeto (ex: SaaS Financeiro)"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={projStack}
                  onChange={(e) => setProjStack(e.target.value)}
                  placeholder="Stack alvo (ex: React, Node, PostgreSQL)"
                  className="w-full min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                />
                <textarea
                  rows={2}
                  value={projInstructions}
                  onChange={(e) => setProjInstructions(e.target.value)}
                  placeholder="Diretrizes persistentes que a IA deve seguir neste projeto..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none resize-none"
                />
                <button
                  type="submit"
                  disabled={!projName.trim() || creatingProj}
                  className="w-full min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {creatingProj ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FolderPlus className="w-4 h-4" />
                  )}
                  <span>Criar Projeto</span>
                </button>
              </form>

              <div className="rounded-3xl kash-glass-panel border-0 divide-y divide-white/[0.06] overflow-hidden">
                {projects.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    Nenhum projeto estruturado criado ainda.
                  </p>
                ) : (
                  projects.map((p) => {
                    const active = selectedProject?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProjId(p.id)}
                        className={`w-full text-left p-4 transition-colors cursor-pointer ${
                          active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white truncate">
                            {p.name}
                          </span>
                          {p.pinned && <Pin className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">
                          {p.targetStack} · {p.status} · {p.stats?.filesCount ?? 0} arquivos
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right column: Selected project details */}
            <div className="lg:col-span-7">
              {selectedProject ? (
                <div className="rounded-3xl kash-glass-panel border-0 p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.06]">
                    <div>
                      <h2 className="font-display text-xl font-bold text-white">
                        {selectedProject.name}
                      </h2>
                      <p className="text-xs text-slate-400 mt-1 tabular-nums">
                        {selectedProject.targetStack} · {selectedProject.stats?.conversationsCount ?? 0}{' '}
                        conversas · {selectedProject.stats?.memoriesCount ?? 0} memórias ·{' '}
                        {formatBytes(selectedProject.stats?.totalBytes ?? 0)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void onOpenProjectInChat(selectedProject.name)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        Abrir Chat no Projeto
                      </button>
                      <button
                        type="button"
                        onClick={onOpenStudio}
                        className="min-h-[38px] px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        Studio
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(selectedProject.id)}
                        aria-label="Excluir projeto"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-red-500/15 text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {selectedProject.instructions && (
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                        Instruções Persistentes da IA
                      </p>
                      <p className="text-sm text-slate-200 bg-white/[0.045] rounded-2xl p-3.5 whitespace-pre-wrap">
                        {selectedProject.instructions}
                      </p>
                    </div>
                  )}

                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Checklist de Entregas ({selectedProject.tasks?.length || 0})
                    </p>
                    <form onSubmit={handleAddTask} className="flex gap-2">
                      <input
                        type="text"
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="Adicionar nova tarefa ao projeto..."
                        className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white placeholder:text-slate-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!newTaskTitle.trim()}
                        className="kash-ios-glass-pill-subtle min-h-[40px] px-4 rounded-xl text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar</span>
                      </button>
                    </form>

                    <div className="divide-y divide-white/[0.06] rounded-2xl bg-white/[0.045] overflow-hidden">
                      {(selectedProject.tasks || []).length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">
                          Nenhuma tarefa cadastrada neste projeto.
                        </p>
                      ) : (
                        selectedProject.tasks.map((t) => (
                          <div
                            key={t.id}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateProjectTasks(
                                  selectedProject,
                                  selectedProject.tasks.map((x) =>
                                    x.id === t.id ? { ...x, done: !x.done } : x
                                  )
                                )
                              }
                              className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                            >
                              {t.done ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-500 shrink-0" />
                              )}
                              <span
                                className={`text-sm truncate ${
                                  t.done ? 'line-through text-slate-500' : 'text-slate-200'
                                }`}
                              >
                                {t.title}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateProjectTasks(
                                  selectedProject,
                                  selectedProject.tasks.filter((x) => x.id !== t.id)
                                )
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-3xl kash-glass-panel border-0 p-10 text-center text-sm text-slate-400">
                  Crie ou selecione um projeto ao lado para gerenciar instruções, tarefas e contexto.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Storage quota + Upload + Backup/Restore bar */}
            <div className="rounded-3xl kash-glass-panel border-0 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2 flex-1 max-w-md">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-blue-400" />
                    Armazenamento KASH Cloud
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    {formatBytes(usedBytes)} / {storageLimitMb} MB ({usedPct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="text"
                  value={cloudFolderInput}
                  onChange={(e) => setCloudFolderInput(e.target.value)}
                  placeholder="/pasta"
                  aria-label="Pasta de destino no Cloud"
                  className="w-32 min-h-[40px] px-3 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs font-mono text-white focus:outline-none"
                />

                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleCloudUpload(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => uploadInputRef.current?.click()}
                  disabled={uploading}
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Enviar arquivo</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleDownloadBackup()}
                  disabled={backingUp}
                  className="kash-ios-glass-pill-subtle min-h-[40px] px-4 rounded-xl text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {backingUp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                  <span>Backup ZIP</span>
                </button>

                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => {
                    void handleRestoreZip(e.target.files?.[0] || null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  disabled={restoring}
                  className="kash-ios-glass-pill-subtle min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-slate-200 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {restoring ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5" />
                  )}
                  <span>Restaurar ZIP</span>
                </button>
              </div>
            </div>

            {/* Project filter row */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {cloudProjects.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCloudProjectFilter(p)}
                  data-active={cloudProjectFilter === p ? 'true' : undefined}
                  className={`kash-ios-glass-pill-subtle px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                    cloudProjectFilter === p
                      ? 'text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Files table */}
            <div className="rounded-3xl kash-glass-panel border-0 divide-y divide-white/[0.06] overflow-hidden">
              {filteredCloudFiles.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-400">
                  Nenhum arquivo armazenado nesta seleção.
                </p>
              ) : (
                filteredCloudFiles.map((f) => (
                  <div
                    key={f.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Folder className="w-4 h-4 text-blue-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{f.filename}</p>
                        <p className="text-xs text-slate-400 truncate tabular-nums">
                          {f.projectName} · {f.folderPath || '/'} · {formatBytes(f.sizeBytes)} ·{' '}
                          {new Date(f.updatedAt).toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void downloadWorkspaceFileFromServer(f.id, f.filename)}
                        className="min-h-[36px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Baixar</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/files/${f.id}`, { method: 'DELETE' });
                            await onRefreshFiles();
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir arquivo.');
                          }
                        }}
                        aria-label="Excluir arquivo"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
