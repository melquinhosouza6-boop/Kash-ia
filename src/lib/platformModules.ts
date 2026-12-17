import { and, desc, eq, lte } from 'drizzle-orm';
import { db, isTransientPgError } from '../db/index.ts';
import {
  DEFAULT_USER_PREFERENCES,
  agentRuns,
  agents,
  automationRuns,
  automations,
  marketplaceItems,
  notifications,
  users,
  type AgentStepResult,
} from '../db/schema.ts';
import { executeIntegrationRequest } from './integrationExecutor.ts';
import {
  checkModelAccess,
  checkUserQuota,
  estimateTokens,
  recordUsageLog,
} from './platformPlans.ts';
import { resolveUniversalModel, runUniversalChatWithTools } from './aiProviders.ts';
import type { KashToolContext, WorkspaceFileRow } from './kashToolsEngine.ts';

export { executeIntegrationRequest };

const DEFAULT_AGENT_TEMPLATES = [
  {
    name: 'Arquiteto de Soluções',
    role: 'Planejamento & Arquitetura',
    description:
      'Estrutura requisitos, arquitetura modular, modelo de dados e plano de execução técnica.',
    systemPrompt:
      'Você é o Arquiteto de Soluções da KASH IA. Quebre o objetivo em requisitos claros, arquitetura, riscos de segurança e especificações objetivas para os próximos agentes.',
    modelId: 'gemini-4-hydrogen',
    allowedTools: ['web_search', 'create_project_plan', 'generate_diagram'],
    accentColor: 'blue',
  },
  {
    name: 'Engenheiro Full-Stack',
    role: 'Implementação & Código',
    description:
      'Desenvolve sistemas, interfaces web, documentos e projetos empacotados em ZIP.',
    systemPrompt:
      'Você é o Engenheiro Full-Stack da KASH IA. Transforme especificações em código funcional completo ou arquivos reais usando `create_project`, `generate_document` e `execute_code_sandbox`.',
    modelId: 'gemini-4-hydrogen',
    allowedTools: ['create_project', 'generate_document', 'execute_code_sandbox', 'workspace_file_manager'],
    accentColor: 'emerald',
  },
  {
    name: 'Revisor & Segurança',
    role: 'Auditoria & Qualidade',
    description:
      'Revisa entregas buscando bugs, falhas de validação, segurança e melhorias práticas.',
    systemPrompt:
      'Você é o Revisor Técnico e de Segurança da KASH IA. Revise criticamente a entrega anterior, verifique validação de entradas, tratamento de erros, clareza e apresente um parecer objetivo e acionável.',
    modelId: 'gemini-4-hydrogen',
    allowedTools: ['execute_code_sandbox', 'smart_calculator', 'web_search'],
    accentColor: 'amber',
  },
];

export async function ensureUserDefaultAgents(userId: number) {
  const existing = await db
    .select()
    .from(agents)
    .where(eq(agents.userId, userId))
    .orderBy(agents.id);

  if (existing.length > 0) return existing;

  const inserted = await db
    .insert(agents)
    .values(
      DEFAULT_AGENT_TEMPLATES.map((tpl) => ({
        userId,
        name: tpl.name,
        role: tpl.role,
        description: tpl.description,
        systemPrompt: tpl.systemPrompt,
        modelId: tpl.modelId,
        allowedTools: tpl.allowedTools,
        accentColor: tpl.accentColor,
      }))
    )
    .returning();

  return inserted;
}

const OFFICIAL_MARKETPLACE_CATALOG = [
  {
    slug: 'kash-agent-product-manager',
    title: 'Gerente de Produto KASH',
    description:
      'Agente especializado em PRDs, priorização de roadmap, métricas e exportação de cronogramas em XLSX/PDF.',
    kind: 'agent',
    category: 'Negócios & Produto',
    configJson: {
      name: 'Gerente de Produto KASH',
      role: 'Estratégia & Roadmap',
      systemPrompt:
        'Atue como Product Manager sênior. Estruture objetivos, escopo MVP, métricas de sucesso e gere planos exportáveis em XLSX ou PDF quando útil.',
      modelId: 'gemini-4-hydrogen',
      allowedTools: ['create_project_plan', 'generate_document', 'web_search'],
      accentColor: 'violet',
    },
  },
  {
    slug: 'kash-agent-data-analyst',
    title: 'Analista Financeiro e Dados',
    description:
      'Analisa planilhas XLSX/CSV, realiza cálculos exatos com juros compostos e gera relatórios executivos.',
    kind: 'agent',
    category: 'Finanças & Dados',
    configJson: {
      name: 'Analista de Dados KASH',
      role: 'BI & Finanças',
      systemPrompt:
        'Atue como analista quantitativo. Sempre use `smart_calculator` para números exatos e `generate_document` (xlsx/pdf) para entregar relatórios auditáveis.',
      modelId: 'gemini-4-hydrogen',
      allowedTools: ['smart_calculator', 'generate_document', 'execute_code_sandbox'],
      accentColor: 'emerald',
    },
  },
  {
    slug: 'kash-agent-ui-designer',
    title: 'Designer de Interfaces & Marca',
    description:
      'Cria protótipos HTML responsivos, banners, logotipos e diretrizes visuais completas.',
    kind: 'agent',
    category: 'Design & Web',
    configJson: {
      name: 'Designer UI KASH',
      role: 'Design & Protótipos',
      systemPrompt:
        'Atue como Designer UI/UX sênior. Crie protótipos HTML/CSS modernos no Studio e artes ou logos com `generate_image`.',
      modelId: 'gemini-4-hydrogen',
      allowedTools: ['create_project', 'generate_image', 'generate_diagram'],
      accentColor: 'blue',
    },
  },
  {
    slug: 'kash-agent-codex-fullstack',
    title: 'Engenheiro Codex Full-Stack',
    description:
      'Desenvolve aplicações completas, APIs, scripts TypeScript e empacota projetos em ZIP com validação.',
    kind: 'agent',
    category: 'Engenharia & Código',
    configJson: {
      name: 'Engenheiro Codex KASH',
      role: 'Arquitetura & Código',
      systemPrompt:
        'Atue como Engenheiro de Software Sênior. Produza código completo, modular, seguro e testável, usando `create_project` ou `execute_code_sandbox` sempre que solicitado.',
      modelId: 'gemini-4-hydrogen',
      allowedTools: ['create_project', 'execute_code_sandbox', 'workspace_file_manager'],
      accentColor: 'blue',
    },
  },
  {
    slug: 'kash-auto-daily-briefing',
    title: 'Briefing Diário de Tecnologia',
    description:
      'Automação agendada que pesquisa novidades de tecnologia e IA na web e envia um resumo nos Lembretes.',
    kind: 'automation',
    category: 'Monitoramento',
    configJson: {
      name: 'Briefing Diário de Tecnologia',
      description: 'Resumo automático das principais atualizações em tecnologia e desenvolvimento.',
      prompt:
        'Pesquise na web as 5 principais notícias recentes de tecnologia e desenvolvimento de software hoje e monte um resumo executivo curto com links.',
      scheduleType: 'daily',
      intervalMinutes: 1440,
      modelId: 'gemini-4-hydrogen',
    },
  },
  {
    slug: 'kash-auto-fx-summary',
    title: 'Radar Diário Dólar & Mercado',
    description:
      'Consulta fontes financeiras e resume variações de câmbio, juros e mercado em linguagem direta.',
    kind: 'automation',
    category: 'Finanças & Dados',
    configJson: {
      name: 'Radar Dólar & Mercado',
      description: 'Acompanhamento automático de câmbio e indicadores econômicos.',
      prompt:
        'Pesquise a cotação atual do Dólar (USD/BRL), Euro (EUR/BRL) e principais destaques econômicos de hoje e gere um boletim curto e objetivo.',
      scheduleType: 'daily',
      intervalMinutes: 1440,
      modelId: 'gemini-4-hydrogen',
    },
  },
  {
    slug: 'kash-connect-open-meteo',
    title: 'Open-Meteo Clima ao Vivo',
    description:
      'Integração KASH Connect pronta para consultar previsão do tempo e temperatura atual via API REST pública.',
    kind: 'integration',
    category: 'APIs & Clima',
    configJson: {
      name: 'Open-Meteo Clima (SP)',
      providerType: 'rest_api',
      endpointUrl:
        'https://api.open-meteo.com/v1/forecast?latitude=-23.5505&longitude=-46.6333&current_weather=true',
      httpMethod: 'GET',
      description:
        'Retorna temperatura atual, velocidade do vento e condições climáticas em JSON sem precisar de chave.',
    },
  },
  {
    slug: 'kash-connect-frankfurter-fx',
    title: 'Frankfurter Câmbio USD/BRL',
    description:
      'Conector REST oficial do Banco Central Europeu para consultar cotações USD, BRL e EUR em tempo real.',
    kind: 'integration',
    category: 'Finanças & Câmbio',
    configJson: {
      name: 'Câmbio USD → BRL/EUR',
      providerType: 'rest_api',
      endpointUrl: 'https://api.frankfurter.app/latest?from=USD&to=BRL,EUR',
      httpMethod: 'GET',
      description: 'Consulta taxa de câmbio atualizada entre Dólar, Real e Euro.',
    },
  },
  {
    slug: 'kash-connect-viacep',
    title: 'ViaCEP Consulta de Endereços',
    description:
      'API pública brasileira para validar e consultar logradouro, bairro, cidade e UF a partir de um CEP.',
    kind: 'integration',
    category: 'Utilidades Brasil',
    configJson: {
      name: 'ViaCEP Endereços',
      providerType: 'rest_api',
      endpointUrl: 'https://viacep.com.br/ws/01001000/json/',
      httpMethod: 'GET',
      description: 'Consulta dados completos de CEP brasileiro em formato JSON.',
    },
  },
  {
    slug: 'kash-ext-prompt-architect',
    title: 'Pacote Arquiteto de Prompts Pro',
    description:
      'Extensão de prompts avançados salva na sua Memória de Longo Prazo para respostas de nível especialista.',
    kind: 'prompt_pack',
    category: 'Engenharia de Prompts',
    configJson: {
      memoryContent:
        'Ao criar prompts ou arquiteturas complexas, sempre especifique: Contexto, Papel, Restrições, Formato de Saída e Critérios de Verificação.',
      category: 'preferencia',
      projectName: 'Engenharia de Prompts',
    },
  },
  {
    slug: 'kash-ext-senior-code-review',
    title: 'Pacote Revisão de Código Sênior',
    description:
      'Instrução permanente para respostas técnicas focadas em segurança, tipagem forte e código sem placeholders.',
    kind: 'prompt_pack',
    category: 'Engenharia & Código',
    configJson: {
      memoryContent:
        'Em respostas de programação: entregue código completo sem TODOs, valide entradas e permissões no servidor, trate erros explicitamente e evite dependências desnecessárias.',
      category: 'projeto',
      projectName: 'Engenharia de Software',
    },
  },
];

let marketplaceSeeded = false;

export async function ensureOfficialMarketplaceItems() {
  if (!marketplaceSeeded) {
    for (const item of OFFICIAL_MARKETPLACE_CATALOG) {
      await db
        .insert(marketplaceItems)
        .values({
          slug: item.slug,
          authorUserId: null,
          authorName: 'KASH Oficial',
          title: item.title,
          description: item.description,
          kind: item.kind,
          category: item.category,
          configJson: item.configJson,
          isOfficial: true,
          published: true,
        })
        .onConflictDoNothing();
    }
    marketplaceSeeded = true;
  }

  return await db
    .select()
    .from(marketplaceItems)
    .where(eq(marketplaceItems.published, true))
    .orderBy(desc(marketplaceItems.isOfficial), desc(marketplaceItems.installCount));
}

export async function runAgentCollaborationPipeline(params: {
  userId: number;
  goal: string;
  agentIds: number[];
  projectName?: string;
  onStepStart?: (step: { agentId: number; agentName: string; role: string; index: number; total: number }) => void;
  onStepComplete?: (step: AgentStepResult) => void;
  onToolEvent?: KashToolContext['onToolEvent'];
  onFileCreated?: (file: WorkspaceFileRow) => void;
}) {
  const startedAt = Date.now();
  const quota = await checkUserQuota(params.userId, 'agent');
  if (!quota.allowed) {
    throw new Error(quota.reason || 'Cota de agentes atingida.');
  }

  const allUserAgents = await ensureUserDefaultAgents(params.userId);
  const selectedAgents = params.agentIds
    .map((id) => allUserAgents.find((a) => a.id === id))
    .filter((a): a is (typeof allUserAgents)[number] => Boolean(a))
    .slice(0, 4);

  if (selectedAgents.length === 0) {
    throw new Error('Selecione ao menos um agente válido para executar.');
  }

  const [dbUser] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);

  const steps: AgentStepResult[] = [];
  const savedFiles: WorkspaceFileRow[] = [];
  let runningContext = '';

  for (let idx = 0; idx < selectedAgents.length; idx += 1) {
    const ag = selectedAgents[idx];
    const stepStart = Date.now();
    params.onStepStart?.({
      agentId: ag.id,
      agentName: ag.name,
      role: ag.role,
      index: idx + 1,
      total: selectedAgents.length,
    });

    const stepPrompt =
      idx === 0
        ? `OBJETIVO DO PROJETO:\n${params.goal}\n\nExecute sua parte como ${ag.name} (${ag.role}).`
        : `OBJETIVO ORIGINAL:\n${params.goal}\n\nENTREGAS DOS AGENTES ANTERIORES:\n${runningContext}\n\nAgora execute sua etapa como ${ag.name} (${ag.role}), refinando, implementando ou validando o trabalho anterior.`;

    const systemInstruction = [
      `Você está operando como o agente "${ag.name}" (${ag.role}) dentro do sistema multi-agente KASH AGENTS.`,
      ag.systemPrompt,
      params.projectName ? `Projeto ativo: ${params.projectName}.` : '',
      ag.allowedTools.length
        ? `Ferramentas preferenciais autorizadas para este agente: ${ag.allowedTools.join(', ')}.`
        : '',
      'Entregue sua contribuição de forma estruturada, prática e completa em português brasileiro.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const collectedSources = new Map<string, { title: string; uri: string }>();
    const collectedImages: string[] = [];
    const stepSavedFiles: WorkspaceFileRow[] = [];

    const toolCtx: KashToolContext = {
      userId: params.userId,
      conversationId: 0,
      projectTitle: params.projectName || `Agentes · ${ag.name}`,
      modelId: ag.modelId,
      attachments: [],
      collectedSources,
      collectedImages,
      collectedSavedFiles: stepSavedFiles,
      onToolEvent: params.onToolEvent,
      onFileCreated: (f) => {
        savedFiles.push(f);
        params.onFileCreated?.(f);
      },
    };

    try {
      let modelCfg = resolveUniversalModel(ag.modelId);
      const modelAccess = await checkModelAccess(params.userId, modelCfg.id);
      if (!modelAccess.allowed) {
        modelCfg = resolveUniversalModel('gemini-4-hydrogen');
      }
      const result = await runUniversalChatWithTools({
        modelCfg,
        effectiveThinkingLevel: modelCfg.thinkingLevel,
        systemInstruction,
        history: [{ role: 'user', content: stepPrompt, attachments: [] }],
        enableGoogleSearch: modelCfg.supportsSearch,
        toolCtx,
        onChunk: () => undefined,
      });

      const stepResult: AgentStepResult = {
        agentId: ag.id,
        agentName: ag.name,
        role: ag.role,
        modelId: result.providerUsed || modelCfg.id,
        output: result.fullText || 'Etapa concluída.',
        durationMs: Date.now() - stepStart,
        status: 'completed',
      };
      steps.push(stepResult);
      params.onStepComplete?.(stepResult);

      runningContext += `\n\n--- [${ag.name} · ${ag.role}] ---\n${stepResult.output.slice(0, 6000)}`;

      await recordUsageLog({
        userId: params.userId,
        actionType: 'agent',
        modelId: result.providerUsed || modelCfg.id,
        inputTokens: estimateTokens(systemInstruction + stepPrompt),
        outputTokens: estimateTokens(stepResult.output),
        detail: `Agente: ${ag.name}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao executar agente.';
      const stepResult: AgentStepResult = {
        agentId: ag.id,
        agentName: ag.name,
        role: ag.role,
        modelId: ag.modelId,
        output: `Falha nesta etapa: ${msg}`,
        durationMs: Date.now() - stepStart,
        status: 'error',
      };
      steps.push(stepResult);
      params.onStepComplete?.(stepResult);
    }
  }

  const finalSummary = steps[steps.length - 1]?.output || '';
  const hasAnySuccess = steps.some((s) => s.status === 'completed');

  const [runRow] = await db
    .insert(agentRuns)
    .values({
      userId: params.userId,
      goal: params.goal,
      projectName: params.projectName || '',
      agentIds: selectedAgents.map((a) => a.id),
      steps,
      finalSummary,
      status: hasAnySuccess ? 'completed' : 'error',
      durationMs: Date.now() - startedAt,
    })
    .returning();

  return { run: runRow, steps, savedFiles };
}

export async function executeSingleAutomation(automationId: number, userId?: number) {
  const whereClause =
    typeof userId === 'number'
      ? and(eq(automations.id, automationId), eq(automations.userId, userId))
      : eq(automations.id, automationId);

  const [auto] = await db.select().from(automations).where(whereClause).limit(1);
  if (!auto) throw new Error('Automação não encontrada.');

  const startedAt = Date.now();
  const quota = await checkUserQuota(auto.userId, 'automation');
  if (!quota.allowed) {
    const [runErr] = await db
      .insert(automationRuns)
      .values({
        automationId: auto.id,
        userId: auto.userId,
        status: 'error',
        errorMessage: quota.reason || 'Cota atingida.',
        durationMs: 0,
      })
      .returning();
    return { automation: auto, run: runErr };
  }

  const [dbUser] = await db
    .select()
    .from(users)
    .where(eq(users.id, auto.userId))
    .limit(1);

  let systemInstruction =
    'Você é o executor de automações da KASH IA. Execute a tarefa agendada de forma objetiva, verificável e clara em português brasileiro.';

  if (auto.agentId) {
    const [ag] = await db
      .select()
      .from(agents)
      .where(and(eq(agents.id, auto.agentId), eq(agents.userId, auto.userId)))
      .limit(1);
    if (ag) {
      systemInstruction = `Você está executando a automação "${auto.name}" como o agente ${ag.name} (${ag.role}).\n${ag.systemPrompt}`;
    }
  }

  const toolCtx: KashToolContext = {
    userId: auto.userId,
    conversationId: 0,
    projectTitle: auto.projectName || `Automação · ${auto.name}`,
    modelId: auto.modelId,
    attachments: [],
    collectedSources: new Map(),
    collectedImages: [],
    collectedSavedFiles: [],
  };

  try {
    let modelCfg = resolveUniversalModel(auto.modelId);
    const modelAccess = await checkModelAccess(auto.userId, modelCfg.id);
    if (!modelAccess.allowed) {
      modelCfg = resolveUniversalModel('gemini-4-hydrogen');
    }

    let linkedIntegrationMeta: { id: number; name: string; method: string; providerType: string } | null = null;
    let integrationContextBlock = '';
    if (auto.integrationId) {
      const { integrations: integrationsTable } = await import('../db/schema.ts');
      const [integ] = await db
        .select()
        .from(integrationsTable)
        .where(
          and(
            eq(integrationsTable.id, auto.integrationId),
            eq(integrationsTable.userId, auto.userId)
          )
        )
        .limit(1);
      if (integ) {
        linkedIntegrationMeta = {
          id: integ.id,
          name: integ.name,
          method: integ.httpMethod.toUpperCase(),
          providerType: integ.providerType,
        };
        if (linkedIntegrationMeta.method === 'GET' || linkedIntegrationMeta.providerType === 'rss') {
          try {
            const preRes = await executeIntegrationRequest({
              integrationId: integ.id,
              userId: auto.userId,
            });
            integrationContextBlock = `\n\nDADOS AO VIVO DA INTEGRAÇÃO "${integ.name}" (${preRes.statusText}):\n${preRes.bodyPreview.slice(0, 5000)}`;
          } catch (intErr) {
            integrationContextBlock = `\n\nAVISO: Falha ao consultar integração "${integ.name}": ${
              intErr instanceof Error ? intErr.message : 'erro desconhecido'
            }`;
          }
        }
      }
    }

    const result = await runUniversalChatWithTools({
      modelCfg,
      effectiveThinkingLevel: modelCfg.thinkingLevel,
      systemInstruction,
      history: [{ role: 'user', content: `${auto.prompt}${integrationContextBlock}`, attachments: [] }],
      enableGoogleSearch: modelCfg.supportsSearch,
      toolCtx,
      onChunk: () => undefined,
    });

    let webhookNote = '';
    if (
      auto.integrationId &&
      linkedIntegrationMeta &&
      linkedIntegrationMeta.method !== 'GET' &&
      linkedIntegrationMeta.providerType !== 'rss'
    ) {
      try {
        const whRes = await executeIntegrationRequest({
          integrationId: auto.integrationId,
          userId: auto.userId,
          payload: {
            automation: auto.name,
            output: result.fullText.slice(0, 4000),
            executedAt: new Date().toISOString(),
          },
        });
        webhookNote = `\n\n---\nWebhook **${linkedIntegrationMeta.name}**: HTTP ${whRes.status} (${whRes.durationMs} ms)`;
      } catch (intErr) {
        webhookNote = `\n\n---\nWebhook **${linkedIntegrationMeta.name}**: falha (${
          intErr instanceof Error ? intErr.message : 'erro'
        })`;
        console.warn('Webhook de automação falhou:', intErr);
      }
    }
    const finalOutputText = `${result.fullText}${webhookNote}`.trim();

    const durationMs = Date.now() - startedAt;
    const nextRunAt =
      auto.scheduleType === 'once' || auto.scheduleType === 'manual'
        ? null
        : new Date(
            Date.now() +
              Math.max(5, auto.scheduleType === 'daily' ? 1440 : auto.intervalMinutes || 60) *
                60 *
                1000
          );

    const nextStatus =
      auto.scheduleType === 'once' ? 'completed' : auto.status === 'paused' ? 'paused' : 'active';

    const [updatedAuto] = await db
      .update(automations)
      .set({
        lastRunAt: new Date(),
        nextRunAt,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(eq(automations.id, auto.id))
      .returning();

    const [runRow] = await db
      .insert(automationRuns)
      .values({
        automationId: auto.id,
        userId: auto.userId,
        status: 'success',
        outputText: finalOutputText.slice(0, 12000),
        durationMs,
      })
      .returning();

    await db.insert(notifications).values({
      userId: auto.userId,
      title: `Automação concluída: ${auto.name}`,
      body: finalOutputText.slice(0, 260),
      kind: 'automation',
      linkView: 'automation',
    });

    await recordUsageLog({
      userId: auto.userId,
      actionType: 'automation',
      modelId: result.providerUsed || modelCfg.id,
      inputTokens: estimateTokens(systemInstruction + auto.prompt),
      outputTokens: estimateTokens(result.fullText),
      detail: `Automação: ${auto.name}`,
    });

    return { automation: updatedAuto, run: runRow };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro na execução da automação.';
    const [runRow] = await db
      .insert(automationRuns)
      .values({
        automationId: auto.id,
        userId: auto.userId,
        status: 'error',
        errorMessage: msg,
        durationMs: Date.now() - startedAt,
      })
      .returning();

    await db
      .update(automations)
      .set({
        lastRunAt: new Date(),
        nextRunAt:
          auto.scheduleType === 'once' || auto.scheduleType === 'manual'
            ? null
            : new Date(Date.now() + Math.max(5, auto.intervalMinutes || 60) * 60 * 1000),
        updatedAt: new Date(),
      })
      .where(eq(automations.id, auto.id));

    return { automation: auto, run: runRow };
  }
}

let schedulerTimer: NodeJS.Timeout | null = null;
let schedulerRunning = false;
let consecutiveSqlWakeWarnings = 0;

function extractRootErrorDetail(err: unknown, depth = 0): string {
  if (!err || depth > 4) return '';
  if (typeof err !== 'object') return String(err);
  const rec = err as { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown };
  const parts: string[] = [];
  if (typeof rec.code === 'string' && rec.code) parts.push(rec.code);
  if (typeof rec.message === 'string' && rec.message) parts.push(rec.message);
  if (rec.cause && rec.cause !== err) {
    const nested = extractRootErrorDetail(rec.cause, depth + 1);
    if (nested) parts.push(`cause: ${nested}`);
  } else if (Array.isArray(rec.errors) && rec.errors.length > 0) {
    const nested = extractRootErrorDetail(rec.errors[0], depth + 1);
    if (nested) parts.push(`inner: ${nested}`);
  }
  return parts.join(' | ');
}

export function startAutomationScheduler() {
  if (schedulerTimer) return;
  const rawDbUrl = process.env.DATABASE_URL?.trim();
  const hasPgUrl = Boolean(rawDbUrl && /^postgres(?:ql)?:\/\//i.test(rawDbUrl));
  if (!hasPgUrl && !process.env.SQL_HOST?.trim()) {
    return;
  }

  const scheduleNext = (delayMs: number) => {
    schedulerTimer = setTimeout(async () => {
      if (schedulerRunning) {
        scheduleNext(30_000);
        return;
      }
      schedulerRunning = true;
      let nextDelayMs = 30_000;
      try {
        const now = new Date();
        const dueList = await db
          .select()
          .from(automations)
          .where(and(eq(automations.status, 'active'), lte(automations.nextRunAt, now)))
          .limit(5);

        consecutiveSqlWakeWarnings = 0;
        for (const item of dueList) {
          if (item.scheduleType === 'manual') continue;
          await executeSingleAutomation(item.id);
        }
      } catch (err) {
        const detail = extractRootErrorDetail(err) || (err instanceof Error ? err.message : String(err));
        if (isTransientPgError(err)) {
          consecutiveSqlWakeWarnings += 1;
          nextDelayMs = Math.min(120_000, 30_000 * Math.min(4, consecutiveSqlWakeWarnings));
          if (consecutiveSqlWakeWarnings === 1) {
            console.warn(`Agendador KASH Automation aguardando reconexão SQL: ${detail}`);
          }
        } else {
          console.error(`Erro no agendador KASH Automation: ${detail}`);
        }
      } finally {
        schedulerRunning = false;
        scheduleNext(nextDelayMs);
      }
    }, delayMs);
    schedulerTimer.unref?.();
  };

  scheduleNext(15_000);
}
