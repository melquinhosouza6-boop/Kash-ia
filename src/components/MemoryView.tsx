import React, { useMemo, useState } from 'react';
import { Brain, Check, Edit3, FolderKanban, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import type { MemoryItem } from '../types/kash.ts';
import { GlassSelect } from './GlassSelect.tsx';

interface MemoryViewProps {
  memories: MemoryItem[];
  loading: boolean;
  projectNames?: string[];
  onCreate: (content: string, category: string, projectName?: string) => Promise<void>;
  onUpdate: (
    id: number,
    patch: { content?: string; category?: string; projectName?: string; active?: boolean }
  ) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  onClearAll: () => Promise<void>;
}

const CATEGORIES = [
  { id: 'todas', label: 'Todas' },
  { id: 'perfil', label: 'Perfil' },
  { id: 'preferencia', label: 'Preferências' },
  { id: 'projeto', label: 'Projetos' },
  { id: 'estudo', label: 'Estudos' },
  { id: 'geral', label: 'Geral' },
];

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  loading,
  projectNames = [],
  onCreate,
  onUpdate,
  onDelete,
  onClearAll,
}) => {
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('todas');
  const [filterProject, setFilterProject] = useState('todos');
  const [newText, setNewText] = useState('');
  const [newCat, setNewCat] = useState('preferencia');
  const [newProject, setNewProject] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [editCat, setEditCat] = useState('geral');
  const [editProject, setEditProject] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const knownProjects = useMemo(() => {
    const set = new Set<string>(projectNames.filter(Boolean));
    for (const m of memories) {
      if (m.projectName?.trim()) set.add(m.projectName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [memories, projectNames]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      const catMatch = filterCat === 'todas' || m.category === filterCat;
      const projMatch =
        filterProject === 'todos' ||
        (filterProject === '__geral__'
          ? !m.projectName?.trim()
          : (m.projectName || '') === filterProject);
      const textMatch =
        !q ||
        m.content.toLowerCase().includes(q) ||
        (m.projectName || '').toLowerCase().includes(q);
      return catMatch && projMatch && textMatch;
    });
  }, [memories, search, filterCat, filterProject]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newText.trim() || saving) return;
    setSaving(true);
    try {
      await onCreate(newText.trim(), newCat, newProject.trim());
      setNewText('');
      setNewProject('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id: number) => {
    if (!editText.trim()) return;
    await onUpdate(id, {
      content: editText.trim(),
      category: editCat,
      projectName: editProject.trim(),
    });
    setEditingId(null);
  };

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              KASH Memory
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Memória de longo prazo editável e organizada por projetos que orienta o Kash IA automaticamente.
            </p>
          </div>
          {memories.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAll();
                      setConfirmClear(false);
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-medium cursor-pointer"
                  >
                    Confirmar limpeza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="kash-ios-glass-pill-subtle min-h-[40px] px-3.5 py-2 rounded-xl text-slate-300 hover:text-red-300 text-xs font-medium cursor-pointer"
                >
                  Limpar memórias
                </button>
              )}
            </div>
          )}
        </div>

        {/* Add new memory form */}
        <form
          onSubmit={handleAdd}
          className="rounded-3xl kash-glass-panel border-0 p-4 sm:p-5 space-y-3"
        >
          <label className="block text-xs font-medium text-slate-300">
            Adicionar nova memória manualmente
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="Ex: Este projeto usa PostgreSQL e estilo minimalista escuro"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors"
            />
            <input
              type="text"
              list="kash-memory-projects"
              value={newProject}
              onChange={(e) => setNewProject(e.target.value)}
              placeholder="Projeto (opcional)"
              className="sm:w-44 min-h-[44px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors"
            />
            <datalist id="kash-memory-projects">
              {knownProjects.map((proj) => (
                <option key={proj} value={proj} />
              ))}
            </datalist>
            <GlassSelect
              ariaLabel="Categoria da nova memória"
              value={newCat}
              options={CATEGORIES.filter((c) => c.id !== 'todas').map((cat) => ({
                value: cat.id,
                label: cat.label,
                icon: Tag,
              }))}
              onChange={(val) => setNewCat(val)}
              align="left"
              menuWidthClass="w-[210px]"
              triggerClassName="min-h-[44px]"
            />
            <button
              type="submit"
              disabled={!newText.trim() || saving}
              className="min-h-[44px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Salvar</span>
            </button>
          </div>
        </form>

        {/* Search, project & category filters */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar nas memórias..."
                className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white/[0.06] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors"
              />
            </div>

            <GlassSelect
              ariaLabel="Filtrar memórias por projeto"
              value={filterProject}
              options={[
                { value: 'todos', label: 'Todos os projetos', icon: FolderKanban },
                { value: '__geral__', label: 'Memória global (sem projeto)', icon: Brain },
                ...knownProjects.map((p) => ({ value: p, label: p, icon: FolderKanban })),
              ]}
              onChange={(val) => setFilterProject(val)}
              menuWidthClass="w-[260px]"
              triggerClassName="min-h-[42px]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 kash-glass-panel border-0 rounded-2xl overflow-x-auto w-fit max-w-full">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilterCat(cat.id)}
                data-active={filterCat === cat.id ? 'true' : undefined}
                className={`kash-ios-glass-pill-subtle px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  filterCat === cat.id
                    ? 'text-white'
                    : 'text-slate-300 hover:text-white bg-transparent'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Memory list */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 rounded-2xl kash-ios-glass-item animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl kash-glass-panel border-0 p-8 text-center">
            <Brain className="w-9 h-9 text-slate-500 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-200">
              Nenhuma memória encontrada
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              Adicione fatos acima por projeto ou converse normalmente dizendo o que deseja que o Kash IA lembre.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] rounded-3xl kash-glass-panel border-0 overflow-hidden">
            {filtered.map((mem) => (
              <div key={mem.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {editingId === mem.id ? (
                  <div className="flex-1 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="flex-1 min-h-[40px] px-3 rounded-lg bg-white/[0.06] border border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                    />
                    <input
                      type="text"
                      list="kash-memory-projects"
                      value={editProject}
                      onChange={(e) => setEditProject(e.target.value)}
                      placeholder="Projeto (opcional)"
                      className="sm:w-40 min-h-[40px] px-3 rounded-lg bg-white/[0.06] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                    />
                    <GlassSelect
                      ariaLabel="Categoria da memória"
                      value={editCat}
                      options={CATEGORIES.filter((c) => c.id !== 'todas').map((c) => ({
                        value: c.id,
                        label: c.label,
                        icon: Tag,
                      }))}
                      onChange={(val) => setEditCat(val)}
                      align="left"
                      menuWidthClass="w-[200px]"
                      triggerClassName="min-h-[40px]"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(mem.id)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-blue-600 text-white cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-white/[0.06] text-slate-300 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm leading-relaxed ${mem.active ? 'text-slate-100' : 'text-slate-500 line-through'}`}>
                        {mem.content}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                        <span className="capitalize">{mem.category}</span>
                        {mem.projectName?.trim() && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-300">Projeto: {mem.projectName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{mem.active ? 'Ativa no contexto' : 'Pausada'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {new Date(mem.updatedAt).toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdate(mem.id, { active: !mem.active })}
                        data-active={!mem.active ? 'true' : undefined}
                        className={`kash-ios-glass-pill-subtle min-h-[36px] px-3 rounded-lg text-xs font-medium cursor-pointer ${
                          mem.active
                            ? 'text-slate-200'
                            : 'text-blue-200'
                        }`}
                      >
                        {mem.active ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(mem.id);
                          setEditText(mem.content);
                          setEditCat(mem.category);
                          setEditProject(mem.projectName || '');
                        }}
                        aria-label="Editar memória"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-white/[0.06] text-slate-400 hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(mem.id)}
                        aria-label="Excluir memória"
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
