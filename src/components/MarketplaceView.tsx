import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  Plug,
  Search,
  Sparkles,
  Store,
  Trash2,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AgentItem,
  AutomationItem,
  IntegrationItem,
  MarketplaceItem,
} from '../types/kash.ts';
import { GlassSelect } from './GlassSelect.tsx';

interface MarketplaceViewProps {
  currentUserId?: number;
  onInstalledItem: (kind: string) => Promise<void>;
  onOpenAgents: () => void;
  onOpenAutomations: () => void;
  onOpenConnect?: () => void;
  onOpenMemories?: () => void;
}

const KIND_FILTERS = [
  { id: 'todos', label: 'Todos' },
  { id: 'agent', label: 'Agentes' },
  { id: 'automation', label: 'Automações' },
  { id: 'integration', label: 'Connect' },
  { id: 'prompt_pack', label: 'Pacotes de Prompt' },
];

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  currentUserId,
  onInstalledItem,
  onOpenAgents,
  onOpenAutomations,
  onOpenConnect,
  onOpenMemories,
}) => {
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [installedIds, setInstalledIds] = useState<number[]>([]);
  const [userAgents, setUserAgents] = useState<AgentItem[]>([]);
  const [userAutomations, setUserAutomations] = useState<AutomationItem[]>([]);
  const [userIntegrations, setUserIntegrations] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('todos');
  const [installingId, setInstallingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [detailItem, setDetailItem] = useState<MarketplaceItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; kind: string } | null>(null);

  // Publish modal/panel
  const [showPublish, setShowPublish] = useState(false);
  const [publishKind, setPublishKind] = useState<
    'agent' | 'automation' | 'integration' | 'prompt_pack'
  >('agent');
  const [publishAgentId, setPublishAgentId] = useState<string>('');
  const [publishAutomationId, setPublishAutomationId] = useState<string>('');
  const [publishIntegrationId, setPublishIntegrationId] = useState<string>('');
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDescription, setPublishDescription] = useState('');
  const [publishMemoryContent, setPublishMemoryContent] = useState('');
  const [publishCategory, setPublishCategory] = useState('Produtividade');
  const [publishing, setPublishing] = useState(false);

  const loadMarketplace = async () => {
    setLoading(true);
    setError(null);
    try {
      const [mktRes, agRes, autoRes, intRes] = await Promise.all([
        apiFetch<{ items: MarketplaceItem[]; installedIds: number[] }>('/api/marketplace'),
        apiFetch<{ agents: AgentItem[] }>('/api/agents').catch(() => ({ agents: [] })),
        apiFetch<{ automations: AutomationItem[] }>('/api/automations').catch(() => ({
          automations: [],
        })),
        apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations').catch(() => ({
          integrations: [],
        })),
      ]);
      setItems(mktRes.items || []);
      setInstalledIds(mktRes.installedIds || []);
      setUserAgents(agRes.agents || []);
      setUserAutomations(autoRes.automations || []);
      setUserIntegrations(intRes.integrations || []);

      if (agRes.agents?.length && !publishAgentId) {
        setPublishAgentId(String(agRes.agents[0].id));
      }
      if (autoRes.automations?.length && !publishAutomationId) {
        setPublishAutomationId(String(autoRes.automations[0].id));
      }
      if (intRes.integrations?.length && !publishIntegrationId) {
        setPublishIntegrationId(String(intRes.integrations[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar KASH Marketplace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMarketplace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchKind = kindFilter === 'todos' || item.kind === kindFilter;
      const matchText =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.authorName.toLowerCase().includes(q);
      return matchKind && matchText;
    });
  }, [items, search, kindFilter]);

  const handleInstall = async (item: MarketplaceItem) => {
    setInstallingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; installedType: string }>(
        `/api/marketplace/${item.id}/install`,
        { method: 'POST' }
      );
      setInstalledIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id ? { ...it, installCount: (it.installCount || 0) + 1 } : it
        )
      );
      setDetailItem((prev) =>
        prev && prev.id === item.id
          ? { ...prev, installCount: (prev.installCount || 0) + 1 }
          : prev
      );
      const installedKind = res.installedType || item.kind;
      const text =
        item.kind === 'agent'
          ? `Agente "${item.title}" instalado em KASH Agents.`
          : item.kind === 'automation'
          ? `Automação "${item.title}" adicionada ao KASH Automation.`
          : item.kind === 'integration'
          ? `Conector "${item.title}" adicionado ao KASH Connect.`
          : `Pacote "${item.title}" salvo em Memória Inteligente.`;
      setNotice({ text, kind: installedKind });
      await onInstalledItem(installedKind);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao instalar item.');
    } finally {
      setInstallingId(null);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishing) return;

    const payload: Record<string, unknown> = {
      kind: publishKind,
      category: publishCategory.trim() || 'Comunidade',
      title: publishTitle.trim() || undefined,
      description: publishDescription.trim() || undefined,
    };

    if (publishKind === 'agent') {
      if (!publishAgentId) return;
      payload.agentId = Number(publishAgentId);
    } else if (publishKind === 'automation') {
      if (!publishAutomationId) return;
      payload.automationId = Number(publishAutomationId);
    } else if (publishKind === 'integration') {
      if (!publishIntegrationId) return;
      payload.integrationId = Number(publishIntegrationId);
    } else {
      if (!publishTitle.trim() || !publishMemoryContent.trim()) return;
      payload.title = publishTitle.trim();
      payload.memoryContent = publishMemoryContent.trim();
    }

    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/marketplace/publish', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setShowPublish(false);
      setPublishTitle('');
      setPublishDescription('');
      setPublishMemoryContent('');
      setNotice({
        text: 'Item publicado no catálogo do KASH Marketplace!',
        kind: publishKind,
      });
      await loadMarketplace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao publicar no Marketplace.');
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteCommunityItem = async (item: MarketplaceItem) => {
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/marketplace/${item.id}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      if (detailItem?.id === item.id) {
        setDetailItem(null);
      }
      setNotice({
        text: `Publicação "${item.title}" removida do catálogo.`,
        kind: item.kind,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover esta publicação.');
    } finally {
      setDeletingId(null);
    }
  };

  const canSubmitPublish =
    publishKind === 'agent'
      ? Boolean(publishAgentId)
      : publishKind === 'automation'
      ? Boolean(publishAutomationId)
      : publishKind === 'integration'
      ? Boolean(publishIntegrationId)
      : Boolean(publishTitle.trim() && publishMemoryContent.trim());

  const getKindMeta = (kind: string) => {
    if (kind === 'agent') return { label: 'Agente', Icon: Bot };
    if (kind === 'automation') return { label: 'Automação', Icon: Zap };
    if (kind === 'integration') return { label: 'Conector API', Icon: Plug };
    return { label: 'Pacote de Prompt', Icon: Sparkles };
  };

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">KASH Marketplace</h1>
            <p className="text-sm text-slate-400 mt-1">
              Instale agentes especializados, automações prontas, conectores KASH Connect e pacotes de instruções com 1 clique.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPublish((v) => !v)}
              className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {showPublish ? <X className="w-4 h-4" /> : <UploadCloud className="w-4 h-4" />}
              <span>{showPublish ? 'Fechar publicação' : 'Publicar no catálogo'}</span>
            </button>
          </div>
        </div>

        {showPublish && (
          <form
            onSubmit={handlePublish}
            className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Publicar no KASH Marketplace</h2>
              <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white/[0.05]">
                {(
                  [
                    { id: 'agent', label: 'Agente' },
                    { id: 'automation', label: 'Automação' },
                    { id: 'integration', label: 'Connect' },
                    { id: 'prompt_pack', label: 'Pacote de Prompt' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setPublishKind(k.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      publishKind === k.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {publishKind === 'agent' && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Escolha seu agente</label>
                  {userAgents.length === 0 ? (
                    <p className="text-xs text-amber-300 py-2">
                      Crie um agente em KASH Agents antes de publicar.
                    </p>
                  ) : (
                    <GlassSelect
                      ariaLabel="Agente para publicar"
                      value={publishAgentId}
                      options={userAgents.map((a) => ({
                        value: String(a.id),
                        label: `${a.name} · ${a.role}`,
                      }))}
                      onChange={(v) => setPublishAgentId(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  )}
                </div>
              )}

              {publishKind === 'automation' && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Escolha sua automação</label>
                  {userAutomations.length === 0 ? (
                    <p className="text-xs text-amber-300 py-2">
                      Crie uma automação em KASH Automation antes de publicar.
                    </p>
                  ) : (
                    <GlassSelect
                      ariaLabel="Automação para publicar"
                      value={publishAutomationId}
                      options={userAutomations.map((a) => ({
                        value: String(a.id),
                        label: a.name,
                      }))}
                      onChange={(v) => setPublishAutomationId(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  )}
                </div>
              )}

              {publishKind === 'integration' && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Conector KASH Connect (chaves secretas nunca são compartilhadas)
                  </label>
                  {userIntegrations.length === 0 ? (
                    <p className="text-xs text-amber-300 py-2">
                      Cadastre um conector em KASH Connect antes de publicar.
                    </p>
                  ) : (
                    <GlassSelect
                      ariaLabel="Integração para publicar"
                      value={publishIntegrationId}
                      options={userIntegrations.map((i) => ({
                        value: String(i.id),
                        label: `${i.name} (${i.httpMethod})`,
                      }))}
                      onChange={(v) => setPublishIntegrationId(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  )}
                </div>
              )}

              {publishKind === 'prompt_pack' && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Título do pacote</label>
                  <input
                    type="text"
                    value={publishTitle}
                    onChange={(e) => setPublishTitle(e.target.value)}
                    placeholder="Ex: Modo Revisor Sênior de Código"
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Categoria</label>
                <input
                  type="text"
                  value={publishCategory}
                  onChange={(e) => setPublishCategory(e.target.value)}
                  placeholder="Ex: Engenharia, Marketing, Jurídico"
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                />
              </div>
            </div>

            {publishKind !== 'prompt_pack' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Título público (opcional)
                  </label>
                  <input
                    type="text"
                    value={publishTitle}
                    onChange={(e) => setPublishTitle(e.target.value)}
                    placeholder="Se vazio, usa o nome original"
                    className="w-full min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Descrição pública (opcional)
                  </label>
                  <input
                    type="text"
                    value={publishDescription}
                    onChange={(e) => setPublishDescription(e.target.value)}
                    placeholder="Explique o benefício para outros usuários"
                    className="w-full min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            {publishKind === 'prompt_pack' && (
              <>
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Descrição curta</label>
                  <input
                    type="text"
                    value={publishDescription}
                    onChange={(e) => setPublishDescription(e.target.value)}
                    placeholder="Ex: Aplica checklist rigoroso de segurança e performance em todas as respostas."
                    className="w-full min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Instruções do Pacote de Prompt (salvo na Memória Inteligente ao instalar)
                  </label>
                  <textarea
                    rows={3}
                    value={publishMemoryContent}
                    onChange={(e) => setPublishMemoryContent(e.target.value)}
                    placeholder="Escreva a regra/instrução permanente que será aplicada às conversas..."
                    className="w-full p-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={publishing || !canSubmitPublish}
                className="min-h-[40px] px-5 rounded-xl bg-white text-[#0d0f14] hover:bg-slate-200 text-xs font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {publishing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Publicar agora</span>
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <span>{notice.text}</span>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenAgents}
                className="text-xs underline text-white cursor-pointer"
              >
                Abrir Agentes
              </button>
              <button
                type="button"
                onClick={onOpenAutomations}
                className="text-xs underline text-white cursor-pointer"
              >
                Abrir Automação
              </button>
              {onOpenConnect && (
                <button
                  type="button"
                  onClick={onOpenConnect}
                  className="text-xs underline text-white cursor-pointer"
                >
                  Abrir Connect
                </button>
              )}
              {onOpenMemories && (
                <button
                  type="button"
                  onClick={onOpenMemories}
                  className="text-xs underline text-white cursor-pointer"
                >
                  Abrir Memória
                </button>
              )}
            </div>
          </div>
        )}

        {/* Item detail preview drawer/panel */}
        {detailItem && (
          <div className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-blue-300 font-medium">
                  {getKindMeta(detailItem.kind).label} · {detailItem.category} ·{' '}
                  {detailItem.isOfficial ? 'Oficial KASH' : detailItem.authorName}
                </p>
                <h2 className="text-lg font-semibold text-white mt-0.5">{detailItem.title}</h2>
                <p className="text-xs text-slate-300 mt-1">{detailItem.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Fechar detalhes"
                className="kash-ios-glass-pill-subtle min-h-[34px] min-w-[34px] rounded-xl text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-white/[0.045] p-4 space-y-2 text-xs text-slate-300">
              {detailItem.kind === 'agent' && (
                <>
                  <p>
                    <span className="text-slate-500">Papel:</span>{' '}
                    {String(detailItem.configJson?.role || detailItem.category)} ·{' '}
                    <span className="text-slate-500">Modelo:</span>{' '}
                    {String(detailItem.configJson?.modelId || 'gemini-4-hydrogen')}
                  </p>
                  {Array.isArray(detailItem.configJson?.allowedTools) &&
                    detailItem.configJson.allowedTools.length > 0 && (
                      <p>
                        <span className="text-slate-500">Ferramentas:</span>{' '}
                        {(detailItem.configJson.allowedTools as string[]).join(', ')}
                      </p>
                    )}
                  <p className="text-slate-200 whitespace-pre-wrap leading-relaxed pt-1">
                    {String(detailItem.configJson?.systemPrompt || '')}
                  </p>
                </>
              )}
              {detailItem.kind === 'automation' && (
                <>
                  <p>
                    <span className="text-slate-500">Frequência:</span>{' '}
                    {String(detailItem.configJson?.scheduleType || 'daily')} (
                    {String(detailItem.configJson?.intervalMinutes || 1440)} min) ·{' '}
                    <span className="text-slate-500">Modelo:</span>{' '}
                    {String(detailItem.configJson?.modelId || 'gemini-4-hydrogen')}
                  </p>
                  <p className="text-slate-200 whitespace-pre-wrap leading-relaxed pt-1">
                    {String(detailItem.configJson?.prompt || '')}
                  </p>
                </>
              )}
              {detailItem.kind === 'integration' && (
                <>
                  <p className="font-mono">
                    {String(detailItem.configJson?.httpMethod || 'GET')} ·{' '}
                    {String(detailItem.configJson?.endpointUrl || '')}
                  </p>
                  <p className="text-slate-300">
                    Tipo: {String(detailItem.configJson?.providerType || 'rest_api')} (sem chaves
                    secretas embutidas)
                  </p>
                </>
              )}
              {detailItem.kind !== 'agent' &&
                detailItem.kind !== 'automation' &&
                detailItem.kind !== 'integration' && (
                  <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {String(detailItem.configJson?.memoryContent || detailItem.description)}
                  </p>
                )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={installingId === detailItem.id}
                onClick={() => void handleInstall(detailItem)}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {installingId === detailItem.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Instalar agora</span>
              </button>
            </div>
          </div>
        )}

        {/* Search & kind filter */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar agentes, conectores, rotinas..."
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-white/[0.06] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white placeholder:text-slate-500 focus:outline-none transition-colors"
            />
          </div>

          <div className="flex items-center gap-1 p-1 kash-glass-panel border-0 rounded-2xl overflow-x-auto">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setKindFilter(f.id)}
                data-active={kindFilter === f.id ? 'true' : undefined}
                className={`kash-ios-glass-pill-subtle px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                  kindFilter === f.id
                    ? 'text-white'
                    : 'text-slate-300 hover:text-white bg-transparent'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 rounded-3xl kash-ios-glass-item animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl kash-glass-panel border-0 p-10 text-center">
            <Store className="w-9 h-9 text-slate-500 mx-auto mb-3" />
            <p className="text-sm font-medium text-white">Nenhum item encontrado</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => {
              const isInstalled = installedIds.includes(item.id);
              const { label: kindLabel, Icon: KindIcon } = getKindMeta(item.kind);
              const isOwnerCommunity =
                !item.isOfficial &&
                Boolean(currentUserId) &&
                item.authorUserId === currentUserId;

              return (
                <div
                  key={item.id}
                  className="rounded-3xl kash-glass-panel border-0 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="w-10 h-10 rounded-xl bg-blue-500/18 flex items-center justify-center shrink-0">
                        <KindIcon className="w-5 h-5 text-blue-300" />
                      </div>
                      <span className="text-[11px] text-slate-400 tabular-nums text-right">
                        {item.isOfficial ? 'Oficial' : item.authorName} · {item.installCount}{' '}
                        instalações
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-semibold text-white leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {kindLabel} · {item.category}
                      </p>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{item.description}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={installingId === item.id}
                      onClick={() => void handleInstall(item)}
                      className={`flex-1 min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap ${
                        isInstalled
                          ? 'bg-white/[0.08] hover:bg-white/[0.12] text-emerald-300'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {installingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isInstalled ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>{isInstalled ? 'Instalar outra cópia' : 'Instalar agora'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDetailItem((prev) => (prev?.id === item.id ? null : item))
                      }
                      aria-label={`Ver detalhes de ${item.title}`}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Eye className="w-4 h-4" />
                    </button>

                    {isOwnerCommunity && (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleDeleteCommunityItem(item)}
                        aria-label={`Remover publicação ${item.title}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {deletingId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
