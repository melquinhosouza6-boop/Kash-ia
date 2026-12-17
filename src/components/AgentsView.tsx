import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Loader2,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  apiFetch,
  downloadWorkspaceFileFromServer,
  streamAgentCollaboration,
} from '../lib/api.ts';
import type {
  AgentItem,
  AgentRunItem,
  AgentStepResult,
  ModelDefinition,
  ToolEvent,
  WorkspaceFile,
} from '../types/kash.ts';
import { GlassSelect } from './GlassSelect.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface AgentsViewProps {
  models: ModelDefinition[];
  onFileCreated: (file: WorkspaceFile) => void;
}

const AVAILABLE_AGENT_TOOLS: Array<{ id: string; label: string }> = [
  { id: 'web_search', label: 'Pesquisa Web' },
  { id: 'read_webpage', label: 'Ler Páginas' },
  { id: 'create_project', label: 'Criar Projeto' },
  { id: 'generate_document', label: 'Gerar Documentos' },
  { id: 'generate_image', label: 'Gerar Imagens' },
  { id: 'execute_code_sandbox', label: 'Sandbox JS' },
  { id: 'smart_calculator', label: 'Calculadora' },
  { id: 'generate_diagram', label: 'Diagramas' },
  { id: 'call_integration', label: 'KASH Connect' },
  { id: 'workspace_file_manager', label: 'Biblioteca' },
];

const ACCENT_OPTIONS: Array<{ id: 'blue' | 'emerald' | 'amber' | 'violet'; label: string; dot: string }> = [
  { id: 'blue', label: 'Azul', dot: 'bg-blue-400' },
  { id: 'violet', label: 'Violeta', dot: 'bg-violet-400' },
  { id: 'emerald', label: 'Esmeralda', dot: 'bg-emerald-400' },
  { id: 'amber', label: 'Âmbar', dot: 'bg-amber-400' },
];

const ACCENT_ICON_CLASS: Record<string, string> = {
  blue: 'text-blue-400',
  violet: 'text-violet-400',
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
};

export const AgentsView: React.FC<AgentsViewProps> = ({ models, onFileCreated }) => {
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [runs, setRuns] = useState<AgentRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit agent form
  const [showForm, setShowForm] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [modelId, setModelId] = useState('gemini-4-hydrogen');
  const [allowedTools, setAllowedTools] = useState<string[]>([
    'web_search',
    'generate_document',
  ]);
  const [accentColor, setAccentColor] = useState<'blue' | 'emerald' | 'amber' | 'violet'>('blue');
  const [saving, setSaving] = useState(false);

  // Collaboration pipeline runner
  const [selectedAgentIds, setSelectedAgentIds] = useState<number[]>([]);
  const [goal, setGoal] = useState('');
  const [projectName, setProjectName] = useState('');
  const [running, setRunning] = useState(false);
  const [activeAgentName, setActiveAgentName] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<AgentStepResult[]>([]);
  const [liveTools, setLiveTools] = useState<ToolEvent[]>([]);
  const [liveFiles, setLiveFiles] = useState<WorkspaceFile[]>([]);
  const [expandedRunId, setExpandedRunId] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const goalInputRef = useRef<HTMLInputElement | null>(null);

  const resetForm = () => {
    setEditingAgentId(null);
    setName('');
    setRole('');
    setDescription('');
    setSystemPrompt('');
    setModelId(models[0]?.id || 'gemini-4-hydrogen');
    setAllowedTools(['web_search', 'generate_document']);
    setAccentColor('blue');
  };

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ agents: AgentItem[]; runs: AgentRunItem[] }>('/api/agents');
      setAgents(res.agents || []);
      setRuns(res.runs || []);
      if (res.agents?.length && selectedAgentIds.length === 0) {
        setSelectedAgentIds(res.agents.slice(0, 3).map((a) => a.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agentes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleAgentSelection = (id: number) => {
    setSelectedAgentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 4)
    );
  };

  const toggleToolChip = (toolId: string) => {
    setAllowedTools((prev) =>
      prev.includes(toolId) ? prev.filter((t) => t !== toolId) : [...prev, toolId]
    );
  };

  const openCreateForm = () => {
    if (showForm && editingAgentId === null) {
      setShowForm(false);
      return;
    }
    resetForm();
    setShowForm(true);
    setNotice(null);
    setError(null);
  };

  const openEditForm = (ag: AgentItem) => {
    setEditingAgentId(ag.id);
    setName(ag.name);
    setRole(ag.role);
    setDescription(ag.description || '');
    setSystemPrompt(ag.systemPrompt);
    setModelId(ag.modelId || 'gemini-4-hydrogen');
    setAllowedTools(Array.isArray(ag.allowedTools) ? ag.allowedTools : []);
    setAccentColor(
      (['blue', 'emerald', 'amber', 'violet'].includes(ag.accentColor)
        ? ag.accentColor
        : 'blue') as 'blue' | 'emerald' | 'amber' | 'violet'
    );
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !systemPrompt.trim() || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        name: name.trim(),
        role: role.trim() || 'Especialista',
        description: description.trim(),
        systemPrompt: systemPrompt.trim(),
        modelId,
        allowedTools,
        accentColor,
      };
      if (editingAgentId !== null) {
        const res = await apiFetch<{ agent: AgentItem }>(`/api/agents/${editingAgentId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setAgents((prev) => prev.map((a) => (a.id === editingAgentId ? res.agent : a)));
        setNotice(`Agente "${res.agent.name}" atualizado com sucesso.`);
      } else {
        const res = await apiFetch<{ agent: AgentItem }>('/api/agents', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setAgents((prev) => [...prev, res.agent]);
        setSelectedAgentIds((prev) =>
          prev.length < 4 ? [...prev, res.agent.id] : prev
        );
        setNotice(`Agente "${res.agent.name}" criado e pronto para uso.`);
      }
      resetForm();
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar agente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAgent = async (ag: AgentItem) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/agents/${ag.id}`, { method: 'DELETE' });
      setAgents((prev) => prev.filter((a) => a.id !== ag.id));
      setSelectedAgentIds((prev) => prev.filter((x) => x !== ag.id));
      if (editingAgentId === ag.id) {
        resetForm();
        setShowForm(false);
      }
      setNotice(`Agente "${ag.name}" removido.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir agente.');
    }
  };

  const runWithAgentIds = async (ids: number[], missionText: string) => {
    if (!missionText.trim() || ids.length === 0 || running) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    setLiveSteps([]);
    setLiveTools([]);
    setLiveFiles([]);
    setActiveAgentName(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamAgentCollaboration(
        {
          goal: missionText.trim(),
          agentIds: ids,
          projectName: projectName.trim() || undefined,
          signal: controller.signal,
        },
        {
          onStepStart: (s) => {
            setActiveAgentName(`${s.agentName} (${s.index}/${s.total})`);
          },
          onStepComplete: (step) => {
            setLiveSteps((prev) => [...prev, step]);
          },
          onToolEvent: (ev) => {
            setLiveTools((prev) => {
              const idx = prev.findIndex(
                (t) => t.toolName === ev.toolName && t.status === 'running'
              );
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = ev;
                return next;
              }
              return [...prev, ev];
            });
          },
          onFileCreated: (file) => {
            if (!file?.id) return;
            setLiveFiles((prev) => (prev.some((f) => f.id === file.id) ? prev : [...prev, file]));
            onFileCreated(file);
          },
          onDone: (payload) => {
            setActiveAgentName(null);
            if (payload?.run) {
              setRuns((prev) => [payload.run, ...prev]);
              setExpandedRunId(payload.run.id);
            }
          },
          onError: (msg) => {
            setError(msg);
          },
        }
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Erro na execução colaborativa.');
      }
    } finally {
      setRunning(false);
      setActiveAgentName(null);
      abortRef.current = null;
    }
  };

  const handleRunPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    await runWithAgentIds(selectedAgentIds, goal);
  };

  const handleRunSingleAgent = async (ag: AgentItem) => {
    if (running) return;
    setSelectedAgentIds([ag.id]);
    if (!goal.trim()) {
      setNotice(`Agente "${ag.name}" selecionado. Digite a missão abaixo e clique em Executar.`);
      goalInputRef.current?.focus();
      return;
    }
    await runWithAgentIds([ag.id], goal);
  };

  const handleStopPipeline = () => {
    abortRef.current?.abort();
  };

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">KASH Agents</h1>
            <p className="text-sm text-slate-400 mt-1">
              Crie, edite e execute agentes individuais ou pipelines multi-agente com acesso às ferramentas KASH IA.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateForm}
            className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-2 self-start cursor-pointer whitespace-nowrap shrink-0"
          >
            {showForm && editingAgentId === null ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showForm && editingAgentId === null ? 'Fechar formulário' : 'Novo Agente'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        {showForm && (
          <form
            onSubmit={handleSaveAgent}
            className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">
                {editingAgentId !== null ? 'Editar agente personalizado' : 'Criar novo agente'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowForm(false);
                }}
                className="min-h-[32px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Nome</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Copywriter Pro"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Papel</label>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Ex: Estratégia & Copy"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Modelo de IA</label>
                <GlassSelect
                  ariaLabel="Modelo do agente"
                  value={
                    models.some((m) => m.id === modelId)
                      ? modelId
                      : (models[0]?.id || 'gemini-4-hydrogen')
                  }
                  options={models.map((m) => {
                    const planTag =
                      m.requiredPlan === 'ultra'
                        ? ' · ULTRA'
                        : m.requiredPlan === 'pro'
                        ? ' · PRO'
                        : '';
                    const availNote = m.available === false ? ' · Indisponível no momento' : '';
                    return {
                      value: m.id,
                      label: `${m.label}${planTag}`,
                      description: `${m.description}${availNote}`,
                      icon: m.tier === 'raciocinio' ? Brain : m.tier === 'rapido' ? Zap : Cpu,
                    };
                  })}
                  onChange={(v) => setModelId(v)}
                  menuWidthClass="w-[280px]"
                  triggerClassName="w-full min-h-[42px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-300 mb-1.5">Descrição</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Resumo curto do foco e entregas deste agente"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Cor de destaque</label>
                <div className="flex items-center gap-1.5 min-h-[42px]">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccentColor(opt.id)}
                      data-active={accentColor === opt.id ? 'true' : undefined}
                      className={`kash-ios-glass-pill-subtle flex-1 min-h-[38px] px-2 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                        accentColor === opt.id
                          ? 'text-white font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${opt.dot}`} />
                      <span className="hidden md:inline">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Ferramentas habilitadas ({allowedTools.length} selecionadas)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {AVAILABLE_AGENT_TOOLS.map((tool) => {
                  const active = allowedTools.includes(tool.id);
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => toggleToolChip(tool.id)}
                      data-active={active ? 'true' : undefined}
                      className={`kash-ios-glass-pill-subtle min-h-[34px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Wrench className="w-3 h-3" />
                      <span>{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">Instruções de sistema</label>
              <textarea
                rows={4}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Descreva persona, critérios de qualidade, formato de entrega e como usar as ferramentas..."
                className="w-full p-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={saving || !name.trim() || !systemPrompt.trim()}
                className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {saving
                    ? 'Salvando...'
                    : editingAgentId !== null
                    ? 'Salvar alterações'
                    : 'Criar agente'}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Agent Pipeline Orchestrator */}
        <form
          onSubmit={handleRunPipeline}
          className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-white">
                Agentes e Orquestração em Cadeia
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>{selectedAgentIds.length}/4 selecionados</span>
              {selectedAgentIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedAgentIds([])}
                  className="text-slate-400 hover:text-white underline cursor-pointer"
                >
                  Limpar seleção
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-32 rounded-2xl kash-ios-glass-item animate-pulse"
                />
              ))}
            </div>
          ) : agents.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.04] p-8 text-center">
              <Bot className="w-8 h-8 text-slate-500 mx-auto mb-2" />
              <p className="text-sm font-medium text-white">Nenhum agente disponível</p>
              <p className="text-xs text-slate-400 mt-1">
                Crie um agente personalizado ou instale especialistas prontos no KASH Marketplace.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {agents.map((ag) => {
                const orderIdx = selectedAgentIds.indexOf(ag.id);
                const selected = orderIdx >= 0;
                const iconClass = ACCENT_ICON_CLASS[ag.accentColor] || 'text-blue-400';
                const toolLabels = (ag.allowedTools || [])
                  .map((tid) => AVAILABLE_AGENT_TOOLS.find((t) => t.id === tid)?.label || tid)
                  .slice(0, 3);

                return (
                  <div
                    key={ag.id}
                    data-active={selected ? 'true' : undefined}
                    className="kash-ios-glass-item rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => toggleAgentSelection(ag.id)}
                      className="text-left cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Bot className={`w-4 h-4 shrink-0 ${iconClass}`} />
                          <span className="text-sm font-semibold text-white truncate">
                            {ag.name}
                          </span>
                        </div>
                        {selected && (
                          <span className="text-xs font-bold text-blue-300 tabular-nums shrink-0">
                            #{orderIdx + 1}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">
                        {ag.role} · {ag.modelId}
                      </p>
                      {ag.description && (
                        <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                          {ag.description}
                        </p>
                      )}
                      {toolLabels.length > 0 && (
                        <p className="text-[11px] text-slate-500 truncate">
                          Ferramentas: {toolLabels.join(' · ')}
                          {(ag.allowedTools?.length || 0) > 3
                            ? ` +${ag.allowedTools.length - 3}`
                            : ''}
                        </p>
                      )}
                    </button>

                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        disabled={running}
                        onClick={() => void handleRunSingleAgent(ag)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-slate-200 flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3" />
                        <span>Executar só este</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(ag)}
                          aria-label={`Editar ${ag.name}`}
                          className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAgent(ag)}
                          aria-label={`Excluir ${ag.name}`}
                          className="min-h-[32px] min-w-[32px] rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="Projeto (opcional)"
              className="sm:w-48 min-h-[44px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white placeholder:text-slate-500 focus:outline-none"
            />
            <input
              ref={goalInputRef}
              type="text"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Descreva a missão completa para os agentes selecionados executarem..."
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            {running ? (
              <button
                type="button"
                onClick={handleStopPipeline}
                className="min-h-[44px] px-5 rounded-xl bg-red-600/80 hover:bg-red-600 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Parar ({activeAgentName || 'executando...'})</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!goal.trim() || selectedAgentIds.length === 0}
                className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                <span>
                  {selectedAgentIds.length <= 1 ? 'Executar Agente' : 'Executar Equipe'}
                </span>
              </button>
            )}
          </div>
        </form>

        {/* Live pipeline steps & tools */}
        {(running || liveSteps.length > 0 || liveTools.length > 0 || liveFiles.length > 0) && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Execução Atual</h2>
              {running && activeAgentName && (
                <span className="text-xs text-blue-300 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{activeAgentName}</span>
                </span>
              )}
            </div>

            {liveTools.length > 0 && (
              <div className="flex flex-wrap gap-2 text-xs text-slate-300">
                {liveTools.map((ev, i) => (
                  <span
                    key={`${ev.toolName}-${i}`}
                    className="kash-ios-glass-pill-subtle px-3 py-1.5 rounded-xl flex items-center gap-1.5"
                  >
                    {ev.status === 'running' ? (
                      <Loader2 className="w-3 h-3 animate-spin text-blue-400" />
                    ) : (
                      <Wrench className="w-3 h-3 text-emerald-400" />
                    )}
                    <span>{ev.label}</span>
                  </span>
                ))}
              </div>
            )}

            {liveFiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {liveFiles.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => void downloadWorkspaceFileFromServer(f.id, f.filename)}
                    className="px-3 py-2 rounded-xl bg-emerald-500/18 text-xs text-emerald-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{f.filename}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-3">
              {liveSteps.map((step, i) => (
                <div
                  key={`${step.agentId}-${i}`}
                  className="rounded-3xl kash-glass-panel border-0 p-5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>
                        Etapa {i + 1} · {step.agentName} ({step.role})
                      </span>
                    </span>
                    <span className="text-slate-400 tabular-nums shrink-0">
                      {step.modelId} · {(step.durationMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <MarkdownRenderer content={step.output} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent runs history */}
        {runs.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-300">Execuções Recentes</h2>
            <div className="rounded-3xl kash-glass-panel border-0 divide-y divide-white/[0.06] overflow-hidden">
              {runs.map((r) => {
                const isExpanded = expandedRunId === r.id;
                return (
                  <div key={r.id} className="p-4 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setExpandedRunId(isExpanded ? null : r.id)}
                      className="w-full text-left flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">{r.goal}</p>
                        {!isExpanded && r.finalSummary && (
                          <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                            {r.finalSummary}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-xs text-slate-400 tabular-nums">
                        <span>
                          {r.steps.length} etapas · {(r.durationMs / 1000).toFixed(1)}s ·{' '}
                          {new Date(r.createdAt).toLocaleDateString('pt-BR')}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                        {r.steps.map((st, idx) => (
                          <div key={`${r.id}-step-${idx}`} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs text-slate-400">
                              <span className="font-semibold text-slate-200">
                                Etapa {idx + 1} · {st.agentName} ({st.role})
                              </span>
                              <span className="tabular-nums">
                                {st.modelId} · {(st.durationMs / 1000).toFixed(1)}s
                              </span>
                            </div>
                            <div className="text-xs text-slate-200">
                              <MarkdownRenderer content={st.output} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
