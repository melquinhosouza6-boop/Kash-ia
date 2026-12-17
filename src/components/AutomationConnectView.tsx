import React, { useEffect, useState } from 'react';
import {
  Bell,
  Brain,
  CheckCheck,
  Clock,
  Cpu,
  Globe,
  KeyRound,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AgentItem,
  AutomationItem,
  AutomationRunItem,
  IntegrationItem,
  ModelDefinition,
  NotificationItem,
  ProjectItem,
} from '../types/kash.ts';
import { GlassSelect } from './GlassSelect.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface AutomationConnectViewProps {
  initialTab?: 'automation' | 'connect' | 'notifications';
  models: ModelDefinition[];
  projects: ProjectItem[];
  onNotificationsChanged: (unreadCount: number) => void;
}

const SCHEDULE_LABELS: Record<string, string> = {
  interval: 'Recorrente (minutos)',
  daily: 'Diária (24h)',
  once: 'Agendada uma vez',
  manual: 'Execução manual',
};

const CONNECT_PRESETS: Array<{
  label: string;
  name: string;
  providerType: 'rest_api' | 'webhook' | 'rss';
  httpMethod: 'GET' | 'POST';
  endpointUrl: string;
  description: string;
}> = [
  {
    label: 'Frankfurter Câmbio USD/BRL',
    name: 'Cotação USD → BRL',
    providerType: 'rest_api',
    httpMethod: 'GET',
    endpointUrl: 'https://api.frankfurter.app/latest?from=USD&to=BRL',
    description: 'Consulta a cotação atual do dólar em reais via Banco Central Europeu.',
  },
  {
    label: 'Open-Meteo Clima SP',
    name: 'Clima São Paulo (Open-Meteo)',
    providerType: 'rest_api',
    httpMethod: 'GET',
    endpointUrl:
      'https://api.open-meteo.com/v1/forecast?latitude=-23.55&longitude=-46.63&current=temperature_2m,wind_speed_10m',
    description: 'Retorna temperatura e vento atuais em São Paulo em tempo real.',
  },
  {
    label: 'ViaCEP 01001-000',
    name: 'ViaCEP Endereços',
    providerType: 'rest_api',
    httpMethod: 'GET',
    endpointUrl: 'https://viacep.com.br/ws/01001000/json/',
    description: 'Consulta endereço completo por CEP brasileiro em JSON.',
  },
];

export const AutomationConnectView: React.FC<AutomationConnectViewProps> = ({
  initialTab = 'automation',
  models,
  projects,
  onNotificationsChanged,
}) => {
  const [tab, setTab] = useState<'automation' | 'connect' | 'notifications'>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [runs, setRuns] = useState<AutomationRunItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [agents, setAgents] = useState<AgentItem[]>([]);

  // Automation form (create + edit)
  const [showAutoForm, setShowAutoForm] = useState(false);
  const [editingAutoId, setEditingAutoId] = useState<number | null>(null);
  const [autoName, setAutoName] = useState('');
  const [autoDesc, setAutoDesc] = useState('');
  const [autoPrompt, setAutoPrompt] = useState('');
  const [autoModel, setAutoModel] = useState('gemini-4-hydrogen');
  const [autoAgentId, setAutoAgentId] = useState<string>('');
  const [autoProject, setAutoProject] = useState<string>('');
  const [autoIntegrationId, setAutoIntegrationId] = useState<string>('');
  const [autoSchedule, setAutoSchedule] = useState<'interval' | 'daily' | 'once' | 'manual'>('interval');
  const [autoInterval, setAutoInterval] = useState<number>(60);
  const [savingAuto, setSavingAuto] = useState(false);
  const [runningAutoId, setRunningAutoId] = useState<number | null>(null);

  // Integration form (create + edit)
  const [showIntegForm, setShowIntegForm] = useState(false);
  const [editingIntegId, setEditingIntegId] = useState<number | null>(null);
  const [intName, setIntName] = useState('');
  const [intType, setIntType] = useState<'rest_api' | 'webhook' | 'rss'>('rest_api');
  const [intUrl, setIntUrl] = useState('');
  const [intMethod, setIntMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [intDesc, setIntDesc] = useState('');
  const [intHeaderPairs, setIntHeaderPairs] = useState<Array<{ key: string; value: string }>>([
    { key: '', value: '' },
  ]);
  const [replaceHeadersOnEdit, setReplaceHeadersOnEdit] = useState(false);
  const [savingInteg, setSavingInteg] = useState(false);
  const [testingIntegId, setTestingIntegId] = useState<number | null>(null);
  const [testParamsOpenId, setTestParamsOpenId] = useState<number | null>(null);
  const [testQueryJson, setTestQueryJson] = useState('');
  const [testPayloadJson, setTestPayloadJson] = useState('');
  const [testOutput, setTestOutput] = useState<{ id: number; ok: boolean; text: string } | null>(null);

  // Manual reminder form
  const [showReminderForm, setShowReminderForm] = useState(false);
  const [remTitle, setRemTitle] = useState('');
  const [remBody, setRemBody] = useState('');
  const [savingReminder, setSavingReminder] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [autoRes, integRes, agentsRes] = await Promise.all([
        apiFetch<{
          automations: AutomationItem[];
          runs: AutomationRunItem[];
          notifications: NotificationItem[];
        }>('/api/automations'),
        apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations'),
        apiFetch<{ agents: AgentItem[] }>('/api/agents'),
      ]);
      setAutomations(autoRes.automations || []);
      setRuns(autoRes.runs || []);
      setNotifications(autoRes.notifications || []);
      onNotificationsChanged((autoRes.notifications || []).filter((n) => !n.isRead).length);
      setIntegrations(integRes.integrations || []);
      setAgents(agentsRes.agents || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar Automação e KASH Connect.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const readCount = notifications.filter((n) => n.isRead).length;

  const resetAutoForm = () => {
    setEditingAutoId(null);
    setAutoName('');
    setAutoDesc('');
    setAutoPrompt('');
    setAutoModel(models[0]?.id || 'gemini-4-hydrogen');
    setAutoAgentId('');
    setAutoProject('');
    setAutoIntegrationId('');
    setAutoSchedule('interval');
    setAutoInterval(60);
  };

  const openEditAutomation = (item: AutomationItem) => {
    setEditingAutoId(item.id);
    setAutoName(item.name);
    setAutoDesc(item.description || '');
    setAutoPrompt(item.prompt);
    setAutoModel(item.modelId || 'gemini-4-hydrogen');
    setAutoAgentId(item.agentId ? String(item.agentId) : '');
    setAutoProject(item.projectName || '');
    setAutoIntegrationId(item.integrationId ? String(item.integrationId) : '');
    setAutoSchedule(
      (['interval', 'daily', 'once', 'manual'].includes(item.scheduleType)
        ? item.scheduleType
        : 'interval') as 'interval' | 'daily' | 'once' | 'manual'
    );
    setAutoInterval(item.intervalMinutes || 60);
    setShowAutoForm(true);
    setError(null);
    setNotice(null);
  };

  const handleSaveAutomation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!autoName.trim() || !autoPrompt.trim() || savingAuto) return;
    setSavingAuto(true);
    setError(null);
    setNotice(null);
    try {
      const bodyPayload = {
        name: autoName.trim(),
        description: autoDesc.trim(),
        prompt: autoPrompt.trim(),
        modelId: autoModel,
        agentId: autoAgentId ? Number(autoAgentId) : null,
        projectName: autoProject,
        integrationId: autoIntegrationId ? Number(autoIntegrationId) : null,
        scheduleType: autoSchedule,
        intervalMinutes: autoInterval,
      };
      if (editingAutoId !== null) {
        await apiFetch(`/api/automations/${editingAutoId}`, {
          method: 'PATCH',
          body: JSON.stringify(bodyPayload),
        });
        setNotice('Automação atualizada com sucesso.');
      } else {
        await apiFetch('/api/automations', {
          method: 'POST',
          body: JSON.stringify(bodyPayload),
        });
        setNotice('Automação agendada criada e ativada.');
      }
      resetAutoForm();
      setShowAutoForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar automação.');
    } finally {
      setSavingAuto(false);
    }
  };

  const handleToggleAutomation = async (item: AutomationItem) => {
    setError(null);
    setNotice(null);
    const nextStatus = item.status === 'active' ? 'paused' : 'active';
    try {
      await apiFetch(`/api/automations/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao alterar status da automação.');
    }
  };

  const handleRunAutomationNow = async (id: number) => {
    setRunningAutoId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        automation?: AutomationItem;
        run?: AutomationRunItem;
      }>(`/api/automations/${id}/run`, { method: 'POST' });

      if (res?.run?.status === 'error') {
        setError(res.run.errorMessage || 'A execução da automação retornou erro.');
      } else {
        setNotice('Automação executada com sucesso. Confira o histórico e lembretes.');
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao executar automação.');
    } finally {
      setRunningAutoId(null);
    }
  };

  const handleDeleteAutomation = async (id: number) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/automations/${id}`, { method: 'DELETE' });
      setAutomations((prev) => prev.filter((a) => a.id !== id));
      if (editingAutoId === id) {
        resetAutoForm();
        setShowAutoForm(false);
      }
      setNotice('Automação removida.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir automação.');
    }
  };

  const resetIntegForm = () => {
    setEditingIntegId(null);
    setIntName('');
    setIntType('rest_api');
    setIntUrl('');
    setIntMethod('GET');
    setIntDesc('');
    setIntHeaderPairs([{ key: '', value: '' }]);
    setReplaceHeadersOnEdit(false);
  };

  const openEditIntegration = (item: IntegrationItem) => {
    setEditingIntegId(item.id);
    setIntName(item.name);
    setIntType(
      (['rest_api', 'webhook', 'rss'].includes(item.providerType)
        ? item.providerType
        : 'rest_api') as 'rest_api' | 'webhook' | 'rss'
    );
    setIntUrl(item.endpointUrl);
    setIntMethod(
      (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(item.httpMethod)
        ? item.httpMethod
        : 'GET') as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    );
    setIntDesc(item.description || '');
    setIntHeaderPairs([{ key: '', value: '' }]);
    setReplaceHeadersOnEdit(false);
    setShowIntegForm(true);
    setError(null);
    setNotice(null);
  };

  const applyConnectPreset = (preset: (typeof CONNECT_PRESETS)[number]) => {
    setIntName(preset.name);
    setIntType(preset.providerType);
    setIntMethod(preset.httpMethod);
    setIntUrl(preset.endpointUrl);
    setIntDesc(preset.description);
  };

  const handleSaveIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!intName.trim() || !intUrl.trim() || savingInteg) return;
    setSavingInteg(true);
    setError(null);
    setNotice(null);
    try {
      const headers: Record<string, string> = {};
      for (const pair of intHeaderPairs) {
        if (pair.key.trim() && pair.value.trim()) {
          headers[pair.key.trim()] = pair.value.trim();
        }
      }

      if (editingIntegId !== null) {
        const patchBody: Record<string, unknown> = {
          name: intName.trim(),
          providerType: intType,
          endpointUrl: intUrl.trim(),
          httpMethod: intMethod,
          description: intDesc.trim(),
        };
        if (Object.keys(headers).length > 0 || replaceHeadersOnEdit) {
          patchBody.headers = headers;
        }
        await apiFetch(`/api/integrations/${editingIntegId}`, {
          method: 'PATCH',
          body: JSON.stringify(patchBody),
        });
        setNotice('Integração atualizada com segurança.');
      } else {
        await apiFetch('/api/integrations', {
          method: 'POST',
          body: JSON.stringify({
            name: intName.trim(),
            providerType: intType,
            endpointUrl: intUrl.trim(),
            httpMethod: intMethod,
            headers,
            description: intDesc.trim(),
          }),
        });
        setNotice('Integração criptografada salva no KASH Connect.');
      }

      resetIntegForm();
      setShowIntegForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar integração.');
    } finally {
      setSavingInteg(false);
    }
  };

  const handleToggleIntegrationActive = async (item: IntegrationItem) => {
    setError(null);
    try {
      await apiFetch(`/api/integrations/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !item.active }),
      });
      setIntegrations((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, active: !item.active } : i))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao alternar status da integração.');
    }
  };

  const handleTestIntegration = async (item: IntegrationItem) => {
    setTestingIntegId(item.id);
    setTestOutput(null);
    setError(null);
    try {
      let queryParams: Record<string, string> | undefined;
      let payload: unknown;

      if (testParamsOpenId === item.id) {
        if (testQueryJson.trim()) {
          try {
            const parsed = JSON.parse(testQueryJson);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              queryParams = Object.fromEntries(
                Object.entries(parsed).map(([k, v]) => [k, String(v)])
              );
            }
          } catch {
            throw new Error('Parâmetros Query (JSON) inválidos.');
          }
        }
        if (testPayloadJson.trim()) {
          try {
            payload = JSON.parse(testPayloadJson);
          } catch {
            throw new Error('Corpo JSON de teste inválido.');
          }
        }
      }

      const res = await apiFetch<{
        ok?: boolean;
        status?: number;
        statusCode?: number;
        statusText?: string;
        bodyPreview?: string;
        responseText?: string;
        durationMs?: number;
      }>(`/api/integrations/${item.id}/test`, {
        method: 'POST',
        body: JSON.stringify({ queryParams, payload }),
      });
      const httpCode = res.status ?? res.statusCode ?? 200;
      const preview = res.responseText || res.bodyPreview || 'Conexão respondida sem corpo.';
      setTestOutput({
        id: item.id,
        ok: Boolean(res.ok),
        text: `HTTP ${httpCode}${res.statusText ? ` ${res.statusText}` : ''} · ${res.durationMs ?? 0} ms\n${preview.slice(0, 700)}`,
      });
      await loadAll();
    } catch (err) {
      setTestOutput({
        id: item.id,
        ok: false,
        text: err instanceof Error ? err.message : 'Falha ao conectar endpoint.',
      });
    } finally {
      setTestingIntegId(null);
    }
  };

  const handleDeleteIntegration = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/integrations/${id}`, { method: 'DELETE' });
      setIntegrations((prev) => prev.filter((i) => i.id !== id));
      if (editingIntegId === id) {
        resetIntegForm();
        setShowIntegForm(false);
      }
      setNotice('Integração removida.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover integração.');
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim() || savingReminder) return;
    setSavingReminder(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ notification: NotificationItem }>('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({ title: remTitle.trim(), body: remBody.trim() }),
      });
      setNotifications((prev) => {
        const next = [res.notification, ...prev];
        onNotificationsChanged(next.filter((n) => !n.isRead).length);
        return next;
      });
      setRemTitle('');
      setRemBody('');
      setShowReminderForm(false);
      setNotice('Lembrete adicionado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar lembrete.');
    } finally {
      setSavingReminder(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onNotificationsChanged(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao atualizar notificações.');
    }
  };

  const handleMarkOneRead = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, isRead: true } : n));
        onNotificationsChanged(next.filter((n) => !n.isRead).length);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao marcar notificação como lida.');
    }
  };

  const handleDeleteNotification = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}`, { method: 'DELETE' });
      setNotifications((prev) => {
        const next = prev.filter((n) => n.id !== id);
        onNotificationsChanged(next.filter((n) => !n.isRead).length);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir notificação.');
    }
  };

  const handleClearReadNotifications = async () => {
    try {
      await apiFetch('/api/notifications', { method: 'DELETE' });
      setNotifications((prev) => {
        const next = prev.filter((n) => !n.isRead);
        onNotificationsChanged(next.filter((n) => !n.isRead).length);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao limpar notificações.');
    }
  };

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              KASH Automation & Connect
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Automações agendadas, lembretes inteligentes e integrações criptografadas com APIs externas.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="kash-ios-glass-pill-subtle min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 kash-glass-panel border-0 rounded-2xl w-fit">
          <button
            type="button"
            onClick={() => setTab('automation')}
            data-active={tab === 'automation' ? 'true' : undefined}
            className={`kash-ios-glass-pill-subtle min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              tab === 'automation' ? 'text-white' : 'text-slate-300 hover:text-white bg-transparent'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="tabular-nums">KASH Automation ({automations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('connect')}
            data-active={tab === 'connect' ? 'true' : undefined}
            className={`kash-ios-glass-pill-subtle min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              tab === 'connect' ? 'text-white' : 'text-slate-300 hover:text-white bg-transparent'
            }`}
          >
            <Plug className="w-3.5 h-3.5" />
            <span className="tabular-nums">KASH Connect ({integrations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('notifications')}
            data-active={tab === 'notifications' ? 'true' : undefined}
            className={`kash-ios-glass-pill-subtle min-h-[38px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap ${
              tab === 'notifications' ? 'text-white' : 'text-slate-300 hover:text-white bg-transparent'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span className="tabular-nums">Lembretes ({unreadCount} não lidos)</span>
          </button>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        {tab === 'automation' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                O agendador verifica tarefas ativas automaticamente e entrega os resultados nos seus Lembretes ou Webhook Connect vinculado.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (showAutoForm && editingAutoId === null) {
                    setShowAutoForm(false);
                  } else {
                    resetAutoForm();
                    setShowAutoForm(true);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                {showAutoForm && editingAutoId === null ? (
                  <X className="w-4 h-4" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>
                  {showAutoForm && editingAutoId === null ? 'Fechar formulário' : 'Nova automação'}
                </span>
              </button>
            </div>

            {showAutoForm && (
              <form
                onSubmit={handleSaveAutomation}
                className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-white">
                    {editingAutoId !== null ? 'Editar automação' : 'Nova automação agendada'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      resetAutoForm();
                      setShowAutoForm(false);
                    }}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Nome da tarefa</label>
                    <input
                      type="text"
                      value={autoName}
                      onChange={(e) => setAutoName(e.target.value)}
                      placeholder="Ex: Resumo diário de notícias de IA"
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Descrição breve</label>
                    <input
                      type="text"
                      value={autoDesc}
                      onChange={(e) => setAutoDesc(e.target.value)}
                      placeholder="Opcional"
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">Instrução / Prompt executado pela IA</label>
                  <textarea
                    rows={3}
                    value={autoPrompt}
                    onChange={(e) => setAutoPrompt(e.target.value)}
                    placeholder="Ex: Pesquise as principais novidades de tecnologia hoje, resuma em 5 tópicos e crie um lembrete."
                    className="w-full p-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Frequência</label>
                    <GlassSelect
                      ariaLabel="Frequência da automação"
                      value={autoSchedule}
                      options={[
                        { value: 'interval', label: 'A cada X minutos' },
                        { value: 'daily', label: 'Diária (24h)' },
                        { value: 'once', label: 'Única vez' },
                        { value: 'manual', label: 'Somente manual' },
                      ]}
                      onChange={(v) =>
                        setAutoSchedule(v as 'interval' | 'daily' | 'once' | 'manual')
                      }
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>

                  {(autoSchedule === 'interval' || autoSchedule === 'once') && (
                    <div>
                      <label className="block text-xs text-slate-300 mb-1.5">
                        {autoSchedule === 'once' ? 'Executar em (minutos)' : 'Intervalo (min)'}
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={10080}
                        value={autoInterval}
                        onChange={(e) => setAutoInterval(Number(e.target.value) || 60)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white tabular-nums focus:outline-none"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Modelo de IA</label>
                    <GlassSelect
                      ariaLabel="Modelo"
                      value={
                        models.some((m) => m.id === autoModel)
                          ? autoModel
                          : (models[0]?.id || 'gemini-4-hydrogen')
                      }
                      options={models.map((m) => {
                        const planTag =
                          m.requiredPlan === 'ultra'
                            ? ' · ULTRA'
                            : m.requiredPlan === 'pro'
                            ? ' · PRO'
                            : '';
                        const availNote =
                          m.available === false ? ' · Indisponível no momento' : '';
                        return {
                          value: m.id,
                          label: `${m.label}${planTag}`,
                          description: `${m.description}${availNote}`,
                          icon: m.tier === 'raciocinio' ? Brain : m.tier === 'rapido' ? Zap : Cpu,
                        };
                      })}
                      onChange={(v) => setAutoModel(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Agente (opcional)</label>
                    <GlassSelect
                      ariaLabel="Agente opcional"
                      value={autoAgentId}
                      options={[
                        { value: '', label: 'Padrão KASH' },
                        ...agents.map((a) => ({ value: String(a.id), label: a.name })),
                      ]}
                      onChange={(v) => setAutoAgentId(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Projeto (opcional)</label>
                    <GlassSelect
                      ariaLabel="Projeto opcional"
                      value={autoProject}
                      options={[
                        { value: '', label: 'Sem projeto vinculado' },
                        ...projects.map((p) => ({ value: p.name, label: p.name })),
                      ]}
                      onChange={(v) => setAutoProject(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Integração Connect</label>
                    <GlassSelect
                      ariaLabel="Integração opcional"
                      value={autoIntegrationId}
                      options={[
                        { value: '', label: 'Nenhuma' },
                        ...integrations.map((i) => ({
                          value: String(i.id),
                          label: `${i.name} (${i.httpMethod})`,
                        })),
                      ]}
                      onChange={(v) => setAutoIntegrationId(v)}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingAuto || !autoName.trim() || !autoPrompt.trim()}
                    className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {savingAuto && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {editingAutoId !== null ? 'Salvar alterações' : 'Salvar automação'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-28 rounded-3xl kash-ios-glass-item animate-pulse" />
                ))}
              </div>
            ) : automations.length === 0 ? (
              <div className="rounded-3xl kash-glass-panel border-0 p-10 text-center">
                <Clock className="w-9 h-9 text-slate-500 mx-auto mb-3" />
                <p className="text-sm font-medium text-white">Nenhuma automação configurada</p>
                <p className="text-xs text-slate-400 mt-1">
                  Crie tarefas recorrentes ou instale rotinas prontas pelo KASH Marketplace.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-3xl kash-glass-panel border-0 overflow-hidden">
                {automations.map((auto) => {
                  const linkedAgent = auto.agentId
                    ? agents.find((a) => a.id === auto.agentId)
                    : null;
                  const linkedInteg = auto.integrationId
                    ? integrations.find((i) => i.id === auto.integrationId)
                    : null;

                  return (
                    <div
                      key={auto.id}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-white">{auto.name}</h3>
                          <span
                            className={`text-xs font-medium ${
                              auto.status === 'active'
                                ? 'text-emerald-400'
                                : auto.status === 'paused'
                                ? 'text-amber-300'
                                : 'text-slate-400'
                            }`}
                          >
                            {auto.status === 'active'
                              ? 'Ativa'
                              : auto.status === 'paused'
                              ? 'Pausada'
                              : 'Concluída'}
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-xs text-slate-400">
                            {SCHEDULE_LABELS[auto.scheduleType] || auto.scheduleType}
                            {auto.scheduleType === 'interval' && ` (${auto.intervalMinutes} min)`}
                          </span>
                        </div>
                        {auto.description && (
                          <p className="text-xs text-slate-400">{auto.description}</p>
                        )}
                        <p className="text-xs text-slate-300 line-clamp-2">{auto.prompt}</p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums pt-0.5">
                          <span>Modelo: {auto.modelId}</span>
                          {linkedAgent && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Agente: {linkedAgent.name}</span>
                            </>
                          )}
                          {auto.projectName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Projeto: {auto.projectName}</span>
                            </>
                          )}
                          {linkedInteg && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Connect: {linkedInteg.name}</span>
                            </>
                          )}
                          {auto.lastRunAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Última execução: {new Date(auto.lastRunAt).toLocaleString('pt-BR')}
                              </span>
                            </>
                          )}
                          {auto.nextRunAt && auto.status === 'active' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Próxima: {new Date(auto.nextRunAt).toLocaleString('pt-BR')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={runningAutoId === auto.id}
                          onClick={() => void handleRunAutomationNow(auto.id)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          {runningAutoId === auto.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          <span>Executar agora</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditAutomation(auto)}
                          className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleAutomation(auto)}
                          className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          {auto.status === 'active' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>Pausar</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              <span>Retomar</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAutomation(auto.id)}
                          aria-label="Excluir automação"
                          className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recent automation runs */}
            {runs.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white">Execuções recentes</h2>
                <div className="space-y-3">
                  {runs.slice(0, 10).map((run) => {
                    const parent = automations.find((a) => a.id === run.automationId);
                    const succeeded = run.status === 'success' || run.status === 'completed';
                    return (
                      <div
                        key={run.id}
                        className="rounded-2xl kash-glass-panel border-0 p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white">
                            {parent?.name || `Automação #${run.automationId}`}
                          </span>
                          <span className="tabular-nums text-slate-400">
                            <span className={succeeded ? 'text-emerald-400' : 'text-red-400'}>
                              {succeeded ? 'Concluída' : 'Erro'}
                            </span>{' '}
                            · {run.durationMs} ms ·{' '}
                            {new Date(run.createdAt).toLocaleString('pt-BR')}
                          </span>
                        </div>
                        {run.errorMessage ? (
                          <p className="text-xs text-red-300">{run.errorMessage}</p>
                        ) : (
                          <div className="text-xs text-slate-300 max-h-56 overflow-y-auto">
                            <MarkdownRenderer content={run.outputText} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'connect' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                Cabeçalhos secretos (Authorization, X-API-Key) são criptografados com AES-256-GCM no servidor. Proteção SSRF ativa em todos os endpoints.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (showIntegForm && editingIntegId === null) {
                    setShowIntegForm(false);
                  } else {
                    resetIntegForm();
                    setShowIntegForm(true);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                {showIntegForm && editingIntegId === null ? (
                  <X className="w-4 h-4" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>
                  {showIntegForm && editingIntegId === null ? 'Fechar' : 'Nova integração'}
                </span>
              </button>
            </div>

            {showIntegForm && (
              <form
                onSubmit={handleSaveIntegration}
                className="rounded-3xl kash-glass-panel border-0 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    {editingIntegId !== null
                      ? 'Editar integração KASH Connect'
                      : 'Conectar API externa / Webhook'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      resetIntegForm();
                      setShowIntegForm(false);
                    }}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>

                {editingIntegId === null && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-400">Modelos rápidos:</span>
                    {CONNECT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyConnectPreset(preset)}
                        className="kash-ios-glass-pill-subtle px-2.5 py-1.5 rounded-lg text-slate-200 hover:text-white cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Nome da conexão</label>
                    <input
                      type="text"
                      value={intName}
                      onChange={(e) => setIntName(e.target.value)}
                      placeholder="Ex: Webhook CRM / API Clima"
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Tipo</label>
                    <GlassSelect
                      ariaLabel="Tipo da integração"
                      value={intType}
                      options={[
                        { value: 'rest_api', label: 'API REST JSON' },
                        { value: 'webhook', label: 'Webhook de saída' },
                        { value: 'rss', label: 'Feed RSS / Atom' },
                      ]}
                      onChange={(v) => setIntType(v as 'rest_api' | 'webhook' | 'rss')}
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1.5">Método HTTP</label>
                    <GlassSelect
                      ariaLabel="Método HTTP"
                      value={intMethod}
                      options={[
                        { value: 'GET', label: 'GET' },
                        { value: 'POST', label: 'POST' },
                        { value: 'PUT', label: 'PUT' },
                        { value: 'PATCH', label: 'PATCH' },
                        { value: 'DELETE', label: 'DELETE' },
                      ]}
                      onChange={(v) =>
                        setIntMethod(v as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE')
                      }
                      triggerClassName="w-full min-h-[42px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">URL pública HTTPS</label>
                  <input
                    type="url"
                    value={intUrl}
                    onChange={(e) => setIntUrl(e.target.value)}
                    placeholder="https://api.exemplo.com/v1/recurso"
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1.5">
                    Descrição (ajuda a IA e as automações a saberem quando usar)
                  </label>
                  <input
                    type="text"
                    value={intDesc}
                    onChange={(e) => setIntDesc(e.target.value)}
                    placeholder="Ex: Consulta pedidos ativos ou envia notificação para o canal de vendas"
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs text-slate-300 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {editingIntegId !== null
                          ? 'Novos cabeçalhos secretos (opcional — preencha apenas para substituir)'
                          : 'Cabeçalhos de autenticação (criptografados no servidor)'}
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIntHeaderPairs((prev) => [...prev, { key: '', value: '' }])}
                      className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
                    >
                      + Adicionar cabeçalho
                    </button>
                  </div>

                  {editingIntegId !== null && (
                    <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replaceHeadersOnEdit}
                        onChange={(e) => setReplaceHeadersOnEdit(e.target.checked)}
                        className="rounded border-white/20 bg-white/[0.08]"
                      />
                      <span>Limpar cabeçalhos salvos anteriormente caso nenhum novo seja informado</span>
                    </label>
                  )}

                  {intHeaderPairs.map((pair, idx) => (
                    <div key={idx} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                      <input
                        type="text"
                        value={pair.key}
                        onChange={(e) =>
                          setIntHeaderPairs((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, key: e.target.value } : p))
                          )
                        }
                        placeholder="Chave (ex: Authorization)"
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                      />
                      <input
                        type="password"
                        value={pair.value}
                        onChange={(e) =>
                          setIntHeaderPairs((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p))
                          )
                        }
                        placeholder="Valor secreto (ex: Bearer ...)"
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                      />
                      {intHeaderPairs.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setIntHeaderPairs((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remover cabeçalho"
                          className="min-h-[38px] min-w-[38px] rounded-xl bg-white/[0.04] hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingInteg || !intName.trim() || !intUrl.trim()}
                    className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {savingInteg && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {editingIntegId !== null ? 'Salvar alterações' : 'Salvar conexão segura'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {integrations.length === 0 ? (
              <div className="rounded-3xl kash-glass-panel border-0 p-10 text-center">
                <Globe className="w-9 h-9 text-slate-500 mx-auto mb-3" />
                <p className="text-sm font-medium text-white">Nenhuma integração cadastrada</p>
                <p className="text-xs text-slate-400 mt-1">
                  Conecte APIs REST, webhooks ou feeds RSS para que seus agentes e automações acessem serviços externos, ou instale conectores no KASH Marketplace.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-3xl kash-glass-panel border-0 overflow-hidden">
                {integrations.map((item) => {
                  const paramsOpen = testParamsOpenId === item.id;
                  return (
                    <div key={item.id} className="p-5 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-white">{item.name}</h3>
                            <span
                              className={`text-xs font-medium ${
                                item.active ? 'text-emerald-400' : 'text-amber-300'
                              }`}
                            >
                              {item.active ? 'Ativa' : 'Pausada'}
                            </span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-xs font-mono text-slate-400">{item.httpMethod}</span>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-xs text-slate-400">{item.providerType}</span>
                          </div>
                          <p className="text-xs font-mono text-slate-400 truncate">{item.endpointUrl}</p>
                          {item.description && (
                            <p className="text-xs text-slate-300">{item.description}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                            <span>
                              Cabeçalhos protegidos:{' '}
                              {item.headerKeys?.length ? item.headerKeys.join(', ') : 'Nenhum'}
                            </span>
                            {item.lastStatus && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Último status: {item.lastStatus}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setTestParamsOpenId(paramsOpen ? null : item.id)
                            }
                            className="min-h-[38px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>Parâmetros</span>
                          </button>
                          <button
                            type="button"
                            disabled={testingIntegId === item.id || !item.active}
                            onClick={() => void handleTestIntegration(item)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {testingIntegId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Play className="w-3.5 h-3.5" />
                            )}
                            <span>Testar conexão</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditIntegration(item)}
                            className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleIntegrationActive(item)}
                            className="min-h-[38px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            {item.active ? (
                              <>
                                <Pause className="w-3.5 h-3.5" />
                                <span>Pausar</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Ativar</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteIntegration(item.id)}
                            aria-label="Excluir integração"
                            className="min-h-[38px] min-w-[38px] rounded-xl hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {paramsOpen && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">
                              Query params de teste (JSON opcional)
                            </label>
                            <textarea
                              rows={2}
                              value={testQueryJson}
                              onChange={(e) => setTestQueryJson(e.target.value)}
                              placeholder='{"from":"USD","to":"BRL"}'
                              className="w-full p-2.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] font-mono text-xs text-slate-200 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">
                              Payload JSON de teste (POST / PUT / PATCH)
                            </label>
                            <textarea
                              rows={2}
                              value={testPayloadJson}
                              onChange={(e) => setTestPayloadJson(e.target.value)}
                              placeholder='{"evento":"teste_kash","origem":"connect"}'
                              className="w-full p-2.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] font-mono text-xs text-slate-200 focus:outline-none"
                            />
                          </div>
                        </div>
                      )}

                      {testOutput && testOutput.id === item.id && (
                        <pre
                          className={`p-3 rounded-xl text-xs font-mono whitespace-pre-wrap overflow-x-auto border ${
                            testOutput.ok
                              ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                              : 'bg-red-950/30 border-red-500/30 text-red-200'
                          }`}
                        >
                          {testOutput.text}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'notifications' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400 tabular-nums">
                {unreadCount} notificações e lembretes pendentes de leitura
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowReminderForm((v) => !v)}
                  className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {showReminderForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{showReminderForm ? 'Fechar' : 'Novo lembrete'}</span>
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Marcar tudo como lido</span>
                  </button>
                )}
                {readCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearReadNotifications()}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-red-500/20 text-xs font-medium text-slate-200 hover:text-red-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar lidos</span>
                  </button>
                )}
              </div>
            </div>

            {showReminderForm && (
              <form
                onSubmit={handleCreateReminder}
                className="rounded-3xl kash-glass-panel border-0 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={remTitle}
                    onChange={(e) => setRemTitle(e.target.value)}
                    placeholder="Título do lembrete"
                    className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={remBody}
                    onChange={(e) => setRemBody(e.target.value)}
                    placeholder="Detalhes (opcional)"
                    className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.05] border border-transparent focus:border-[var(--kash-accent-focus)] text-sm text-white focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingReminder || !remTitle.trim()}
                    className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {savingReminder ? 'Salvando...' : 'Salvar lembrete'}
                  </button>
                </div>
              </form>
            )}

            {notifications.length === 0 ? (
              <div className="rounded-3xl kash-glass-panel border-0 p-10 text-center">
                <Bell className="w-9 h-9 text-slate-500 mx-auto mb-3" />
                <p className="text-sm font-medium text-white">Caixa de lembretes vazia</p>
                <p className="text-xs text-slate-400 mt-1">
                  Resultados de automações agendadas e lembretes manuais aparecem aqui.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-3xl kash-glass-panel border-0 overflow-hidden">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 flex items-start justify-between gap-4 ${
                      n.isRead ? 'opacity-75' : 'bg-blue-500/[0.04]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-white">{n.title}</p>
                        {!n.isRead && (
                          <span className="text-[11px] font-semibold text-blue-400">Novo</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-wrap">{n.body}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {new Date(n.createdAt).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => void handleMarkOneRead(n.id)}
                          className="min-h-[34px] px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Marcar lida
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteNotification(n.id)}
                        aria-label="Excluir lembrete"
                        className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
