import fs from 'node:fs';
import os from 'node:os';
import {
  getModelsWithAvailability,
  getProviderHealthSnapshot,
  isProviderConfigured,
  type AiProviderId,
} from './aiProviders.ts';
import { resolveChromeHeadlessPath } from './kashToolsEngine.ts';
import { getKashModelStatusSnapshot } from './kashModelClient.ts';
import type { FeatureKey } from './platformPlans.ts';

export const KASH_PLATFORM_VERSION = '2.5.0';
export const KASH_API_VERSION = 'v1';

export type KashToolRuntimeCategory =
  | 'pesquisa'
  | 'programacao'
  | 'documentos'
  | 'criacao_apps'
  | 'midia'
  | 'automacao';

export interface KashToolDescriptor {
  id: string;
  name: string;
  category: KashToolRuntimeCategory;
  description: string;
  available: boolean;
  requiresFeature?: FeatureKey;
  reasonIfUnavailable?: string;
  directExecutable: boolean;
}

export interface KashProviderDescriptor {
  id: AiProviderId | 'kash_model';
  label: string;
  kind: 'external_api' | 'custom_model';
  configured: boolean;
  status: 'healthy' | 'rate_limited' | 'error' | 'auth_invalid' | 'not_configured';
  cooldownSecondsRemaining: number;
  note: string;
}

export interface KashPlatformOverview {
  ok: true;
  apiVersion: 'v1';
  platform: {
    name: 'KASH Platform';
    version: string;
    budgetMode: 'zero_cost';
    runtime: {
      nodeVersion: string;
      cpus: number;
      totalMemoryMb: number;
      freeMemoryMb: number;
      hasGpu: boolean;
      pythonAvailable: boolean;
      ffmpegAvailable: boolean;
    };
  };
  kashModel: {
    officialName: 'KASH Model';
    baseModel: string;
    activeVersion: string;
    configured: boolean;
    endpointConfigured: boolean;
    status: 'not_configured' | 'online' | 'hibernating' | 'offline' | 'auth_error';
    latencyMs: number | null;
    originDisclosure: string;
    note: string;
  };
  providers: KashProviderDescriptor[];
  modelsSummary: {
    total: number;
    available: number;
    byCategory: Record<'geral' | 'raciocinio' | 'programacao' | 'multimodal', number>;
  };
  tools: KashToolDescriptor[];
  endpoints: Array<{
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    authRequired: boolean;
    purpose: string;
  }>;
}

export async function getModularToolCatalog(
  allowedFeatures?: FeatureKey[]
): Promise<KashToolDescriptor[]> {
  const geminiReady = isProviderConfigured('gemini');
  const pythonAvailable = fs.existsSync('/usr/bin/python3');
  const ffmpegAvailable = fs.existsSync('/usr/bin/ffmpeg');
  const chromePath = await resolveChromeHeadlessPath().catch(() => null);
  const hasHf = Boolean(process.env.HF_TOKEN?.trim());

  const hasAccess = (feat?: FeatureKey) =>
    !feat || !allowedFeatures || allowedFeatures.includes(feat);

  const buildReason = (feat?: FeatureKey, missingDep?: string) => {
    if (missingDep) return missingDep;
    if (feat && !hasAccess(feat)) return `Requer recurso habilitado (${feat}).`;
    return undefined;
  };

  return [
    {
      id: 'web_search',
      name: 'Pesquisa na Internet',
      category: 'pesquisa',
      description: 'Busca web em tempo real e consulta de múltiplas fontes.',
      available: geminiReady && hasAccess('web_search'),
      requiresFeature: 'web_search',
      reasonIfUnavailable: buildReason(
        'web_search',
        geminiReady ? undefined : 'Requer GEMINI_API_KEY ativa.'
      ),
      directExecutable: true,
    },
    {
      id: 'read_webpage',
      name: 'Leitura de Páginas Web',
      category: 'pesquisa',
      description: 'Extrai e analisa conteúdo textual seguro de páginas públicas.',
      available: hasAccess('web_search'),
      requiresFeature: 'web_search',
      reasonIfUnavailable: buildReason('web_search'),
      directExecutable: true,
    },
    {
      id: 'execute_code_sandbox',
      name: 'Sandbox de Código (JS / Python)',
      category: 'programacao',
      description: 'Execução isolada com timeout e testes automatizados em JS ou Python.',
      available: hasAccess('app_builder'),
      requiresFeature: 'app_builder',
      reasonIfUnavailable: buildReason('app_builder'),
      directExecutable: true,
    },
    {
      id: 'create_project',
      name: 'Construtor de Aplicativos e Sites',
      category: 'criacao_apps',
      description: 'Gera projetos Web, PWA e scaffold Android Capacitor com prévia ao vivo.',
      available: hasAccess('app_builder'),
      requiresFeature: 'app_builder',
      reasonIfUnavailable: buildReason('app_builder'),
      directExecutable: false,
    },
    {
      id: 'generate_document',
      name: 'Gerador Real de Documentos (PDF, DOCX, XLSX, PPTX, ZIP)',
      category: 'documentos',
      description: 'Compila documentos binários reais disponíveis para download imediato.',
      available: hasAccess('document_generation'),
      requiresFeature: 'document_generation',
      reasonIfUnavailable: buildReason('document_generation'),
      directExecutable: true,
    },
    {
      id: 'document_analysis',
      name: 'Análise de Documentos e Arquivos',
      category: 'documentos',
      description: 'Leitura estruturada de PDFs, planilhas, DOCX, código e anexos.',
      available: geminiReady,
      reasonIfUnavailable: geminiReady ? undefined : 'Requer provedor de IA ativo.',
      directExecutable: false,
    },
    {
      id: 'generate_image',
      name: 'Geração e Edição de Imagens',
      category: 'midia',
      description: 'Criação, logos, ilustrações e edição multimodal com Gemini/HF.',
      available: (geminiReady || hasHf) && hasAccess('image_generation'),
      requiresFeature: 'image_generation',
      reasonIfUnavailable: buildReason(
        'image_generation',
        geminiReady || hasHf ? undefined : 'Sem motor de imagem configurado.'
      ),
      directExecutable: false,
    },
    {
      id: 'generate_video',
      name: 'Geração e Edição de Vídeos (MP4)',
      category: 'midia',
      description: 'Vídeos IA, animações UI e renderização real em MP4 via FFmpeg.',
      available:
        (geminiReady || hasHf || (Boolean(chromePath) && ffmpegAvailable)) &&
        hasAccess('video_generation'),
      requiresFeature: 'video_generation',
      reasonIfUnavailable: buildReason(
        'video_generation',
        ffmpegAvailable ? undefined : 'FFmpeg não encontrado no ambiente.'
      ),
      directExecutable: false,
    },
    {
      id: 'generate_audio',
      name: 'Áudio, Voz Natural (TTS) e Transcrição (STT)',
      category: 'midia',
      description: 'Síntese de fala multilíngue e transcrição de áudio real.',
      available: geminiReady,
      reasonIfUnavailable: geminiReady ? undefined : 'Requer GEMINI_API_KEY ativa.',
      directExecutable: false,
    },
    {
      id: 'smart_calculator',
      name: 'Calculadora Científica e Financeira',
      category: 'programacao',
      description: 'Avaliação determinística segura de expressões matemáticas.',
      available: true,
      directExecutable: true,
    },
    {
      id: 'generate_diagram',
      name: 'Gerador de Diagramas e Arquitetura',
      category: 'programacao',
      description: 'Produz diagramas Mermaid estruturados para fluxos e sistemas.',
      available: true,
      directExecutable: false,
    },
    {
      id: 'create_project_plan',
      name: 'Planejador de Projetos e Etapas',
      category: 'automacao',
      description: 'Estrutura metas, requisitos e lista de tarefas rastreáveis.',
      available: true,
      directExecutable: false,
    },
    {
      id: 'call_integration',
      name: 'KASH Connect & Automações',
      category: 'automacao',
      description: 'Executa chamadas REST autenticadas e webhooks configurados pelo usuário.',
      available: hasAccess('automations'),
      requiresFeature: 'automations',
      reasonIfUnavailable: buildReason('automations'),
      directExecutable: false,
    },
    {
      id: 'python_runtime',
      name: 'Runtime Python 3 do Servidor',
      category: 'programacao',
      description: 'Interpretador Python disponível para scripts isolados no sandbox.',
      available: pythonAvailable && hasAccess('app_builder'),
      requiresFeature: 'app_builder',
      reasonIfUnavailable: buildReason(
        'app_builder',
        pythonAvailable ? undefined : 'Python 3 não localizado.'
      ),
      directExecutable: false,
    },
  ];
}

export function getPlatformProvidersSnapshot(): KashProviderDescriptor[] {
  const healthMap = getProviderHealthSnapshot();
  const externalOrder: Array<{ id: AiProviderId; label: string }> = [
    { id: 'gemini', label: 'Google Gemini & Gemma' },
    { id: 'groq', label: 'Groq Free Tier' },
    { id: 'openrouter', label: 'OpenRouter (:free)' },
    { id: 'cohere', label: 'Cohere' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'anthropic', label: 'Anthropic Claude' },
  ];

  const list: KashProviderDescriptor[] = externalOrder.map((item) => {
    const rec = healthMap[item.id];
    return {
      id: item.id,
      label: item.label,
      kind: 'external_api',
      configured: rec.configured,
      status: rec.configured ? rec.status : 'not_configured',
      cooldownSecondsRemaining: rec.cooldownSecondsRemaining,
      note: rec.configured
        ? rec.status === 'healthy'
          ? 'Provedor ativo no servidor.'
          : `Estado atual: ${rec.status}`
        : 'Chave não configurada no ambiente (orçamento R$ 0 preservado).',
    };
  });

  const kashSnap = getKashModelStatusSnapshot();
  list.unshift({
    id: 'kash_model',
    label: `KASH Model (${kashSnap.activeVersion})`,
    kind: 'custom_model',
    configured: kashSnap.configured,
    status: !kashSnap.configured
      ? 'not_configured'
      : kashSnap.status === 'online'
      ? 'healthy'
      : kashSnap.status === 'auth_error'
      ? 'auth_invalid'
      : 'error',
    cooldownSecondsRemaining: 0,
    note: kashSnap.note,
  });

  return list;
}

export async function buildKashPlatformOverview(
  allowedFeatures?: FeatureKey[]
): Promise<KashPlatformOverview> {
  const models = getModelsWithAvailability(allowedFeatures);
  const tools = await getModularToolCatalog(allowedFeatures);
  const providers = getPlatformProvidersSnapshot();
  const kashSnap = getKashModelStatusSnapshot();

  const byCategory: Record<'geral' | 'raciocinio' | 'programacao' | 'multimodal', number> = {
    geral: 0,
    raciocinio: 0,
    programacao: 0,
    multimodal: 0,
  };
  for (const m of models) {
    if (m.category in byCategory) {
      byCategory[m.category] += 1;
    }
  }

  return {
    ok: true,
    apiVersion: KASH_API_VERSION,
    platform: {
      name: 'KASH Platform',
      version: KASH_PLATFORM_VERSION,
      budgetMode: 'zero_cost',
      runtime: {
        nodeVersion: process.version,
        cpus: os.cpus().length,
        totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
        freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
        hasGpu: false,
        pythonAvailable: fs.existsSync('/usr/bin/python3'),
        ffmpegAvailable: fs.existsSync('/usr/bin/ffmpeg'),
      },
    },
    kashModel: {
      officialName: 'KASH Model',
      baseModel: kashSnap.baseModel,
      activeVersion: kashSnap.activeVersion,
      configured: kashSnap.configured,
      endpointConfigured: kashSnap.endpointConfigured,
      status: kashSnap.status,
      latencyMs: kashSnap.latencyMs,
      originDisclosure: kashSnap.originDisclosure,
      note: kashSnap.note,
    },
    providers,
    modelsSummary: {
      total: models.length,
      available: models.filter((m) => m.available !== false).length,
      byCategory,
    },
    tools,
    endpoints: [
      { method: 'GET', path: '/api/v1/health', authRequired: false, purpose: 'Saúde da API própria KASH v1' },
      { method: 'GET', path: '/api/v1/platform/overview', authRequired: true, purpose: 'Manifesto da plataforma, hardware, provedores e ferramentas' },
      { method: 'GET', path: '/api/v1/kash-model', authRequired: true, purpose: 'Status ao vivo, versões e registro de experimentos do KASH Model' },
      { method: 'POST', path: '/api/v1/kash-model/probe', authRequired: true, purpose: 'Verificação ativa de disponibilidade e hibernação do KASH Model' },
      { method: 'POST', path: '/api/v1/intelligence/plan', authRequired: true, purpose: 'Interpretação de intenção, seleção de ferramentas, memória e roteamento pelo KASH Intelligence Engine' },
      { method: 'GET', path: '/api/v1/models', authRequired: true, purpose: 'Catálogo de modelos categorizados e disponibilidade real' },
      { method: 'GET', path: '/api/v1/providers/health', authRequired: true, purpose: 'Diagnóstico ao vivo dos provedores' },
      { method: 'GET', path: '/api/v1/conversations', authRequired: true, purpose: 'Listar conversas persistentes' },
      { method: 'POST', path: '/api/v1/conversations', authRequired: true, purpose: 'Criar conversa independente' },
      { method: 'GET', path: '/api/v1/conversations/:id/messages', authRequired: true, purpose: 'Histórico persistente de mensagens' },
      { method: 'GET', path: '/api/v1/memories', authRequired: true, purpose: 'Listar memórias persistentes' },
      { method: 'POST', path: '/api/v1/memories', authRequired: true, purpose: 'Salvar memória contextual' },
      { method: 'DELETE', path: '/api/v1/memories/:id', authRequired: true, purpose: 'Remover memória' },
      { method: 'GET', path: '/api/v1/files', authRequired: true, purpose: 'Listar arquivos do workspace' },
      { method: 'POST', path: '/api/v1/files', authRequired: true, purpose: 'Criar/salvar arquivo de projeto' },
      { method: 'DELETE', path: '/api/v1/files/:id', authRequired: true, purpose: 'Excluir arquivo do workspace' },
      { method: 'GET', path: '/api/v1/tools', authRequired: true, purpose: 'Catálogo modular de ferramentas reais' },
      { method: 'POST', path: '/api/v1/tools/execute', authRequired: true, purpose: 'Execução modular segura de ferramentas' },
    ],
  };
}
