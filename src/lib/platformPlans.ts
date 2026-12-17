import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agents,
  automations,
  mediaAssets,
  memories,
  planConfigs,
  subscriptions,
  usageLogs,
  userSubscriptions,
  workspaceFiles,
} from '../db/schema.ts';

export type PlanId = 'free' | 'pro' | 'ultra';
export type BillingInterval = 'monthly' | 'annual' | 'none';

export type FeatureKey =
  | 'basic_chat'
  | 'web_search'
  | 'image_generation'
  | 'video_generation'
  | 'app_builder'
  | 'document_generation'
  | 'advanced_memory'
  | 'advanced_models'
  | 'ultra_models'
  | 'agents'
  | 'automations'
  | 'studio_ai'
  | 'priority_queue';

export const ALL_FEATURE_KEYS: Array<{
  key: FeatureKey;
  label: string;
  description: string;
}> = [
  { key: 'basic_chat', label: 'Chat e Ferramentas Gratuitas', description: 'Conversas, calculadora, tradução, resumos e estudo.' },
  { key: 'web_search', label: 'Pesquisa na Internet', description: 'Busca web em tempo real e leitura de páginas.' },
  { key: 'image_generation', label: 'Geração de Imagens', description: 'Criação, edição e variação de imagens com IA.' },
  { key: 'video_generation', label: 'KASH Edits & Vídeos IA', description: 'Criação e edição de vídeos MP4 com takes, cortes, efeitos e legendas automáticas.' },
  { key: 'app_builder', label: 'Programação e Apps', description: 'Criação de aplicativos, sites e exportação Android/ZIP.' },
  { key: 'document_generation', label: 'Geração de Documentos', description: 'Arquivos reais em PDF, DOCX, XLSX, PPTX e ZIP.' },
  { key: 'advanced_memory', label: 'Memória Avançada', description: 'Memórias ilimitadas e segmentadas por projeto.' },
  { key: 'advanced_models', label: 'Modelos Pro', description: 'Acesso a Gemini 3 Flash Preview, Gemini 3.6/3.5 Flash, Google Gemma 4 31B e Gemini Flash Latest.' },
  { key: 'ultra_models', label: 'Modelos Ultra', description: 'Acesso completo a Gemini 4 Hydrogen (Profundo & XHIGH) e provedores Ultra configurados.' },
  { key: 'agents', label: 'Agentes Inteligentes', description: 'KASH Agents personalizados e colaboração multi-agente.' },
  { key: 'automations', label: 'Automações Avançadas', description: 'Tarefas agendadas recorrentes e KASH Connect.' },
  { key: 'studio_ai', label: 'KASH Studio com IA', description: 'Edição assistida de projetos e prévia em tempo real.' },
  { key: 'priority_queue', label: 'Prioridade de Utilização', description: 'Roteamento prioritário quando suportado pelo provedor.' },
];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  audience: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  stripePriceIdMonthly: string;
  stripePriceIdAnnual: string;
  stripeMonthlyConfigured: boolean;
  stripeAnnualConfigured: boolean;
  dailyMessages: number;
  dailyImages: number;
  dailyVideos: number;
  monthlyTokens: number;
  maxAgents: number;
  maxAutomations: number;
  storageLimitMb: number;
  allowedFeatures: FeatureKey[];
  features: string[];
  privilegeLabel?: string;
  annualVariant?: {
    dailyMessages: number;
    dailyImages: number;
    dailyVideos: number;
    monthlyTokens: number;
    maxAgents: number;
    maxAutomations: number;
    storageLimitMb: number;
    privilegeLabel: string;
    allowedFeatures: FeatureKey[];
    features: string[];
  };
}

export const FREE_BASIC_MEMORY_LIMIT = 500;
export const FREE_CLAUDE_MODEL_ID = 'anthropic/claude-haiku-4-5';
export const FREE_CLAUDE_DAILY_LIMIT = 15000;

export const DEFAULT_PLAN_DEFINITIONS: Record<PlanId, Omit<PlanDefinition, 'stripeMonthlyConfigured' | 'stripeAnnualConfigured'>> = {
  free: {
    id: 'free',
    name: 'FREE',
    audience: 'Acesso completo e contínuo (30+ usos/dia sem travas) a todas as IAs e geração de mídia 4K',
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: 'brl',
    stripePriceIdMonthly: '',
    stripePriceIdAnnual: '',
    dailyMessages: 3000,
    dailyImages: 500,
    dailyVideos: 1000,
    monthlyTokens: 50_000_000,
    maxAgents: 50,
    maxAutomations: 50,
    storageLimitMb: 2048,
    allowedFeatures: [
      'basic_chat',
      'web_search',
      'image_generation',
      'video_generation',
      'app_builder',
      'document_generation',
      'advanced_memory',
      'advanced_models',
      'ultra_models',
      'agents',
      'automations',
      'studio_ai',
      'priority_queue',
    ],
    features: [
      'Todos os modelos reais ativos liberados sem limite de 1 uso: Gemini 4 Hydrogen (Ágil, Equilibrado, Profundo e Máximo XHIGH), Gemini 3.8 / 3.7 / 3.6 / 3.5 Flash, Flash Lite e Google Gemma 4 31B & 26B MoE',
      'Aprimoramento real de fotos em 4K UHD, remoção de fundo transparente e geração de imagens multi-motor (500/dia)',
      'KASH Edits & Vídeo IA liberados (1.000/dia): criação contínua de vídeos no chat, editor NLE com takes, trilha sonora, cortes IA e legendas automáticas',
      'PDFs executivos com tabelas, DOCX, XLSX, PPTX, KASH Studio IA e criação contínua de apps/sites/Android/ZIP',
      'Memória avançada, KASH Agents (50), Automações (50), Pesquisa Web e 2 GB no KASH Cloud',
    ],
  },
  pro: {
    id: 'pro',
    name: 'PRO',
    audience: 'Privilégio intermediário ampliado para criadores e produtividade contínua',
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: 'brl',
    stripePriceIdMonthly: '',
    stripePriceIdAnnual: '',
    dailyMessages: 6000,
    dailyImages: 1000,
    dailyVideos: 2500,
    monthlyTokens: 100_000_000,
    maxAgents: 100,
    maxAutomations: 100,
    storageLimitMb: 4096,
    allowedFeatures: [
      'basic_chat',
      'web_search',
      'image_generation',
      'video_generation',
      'app_builder',
      'document_generation',
      'advanced_memory',
      'advanced_models',
      'ultra_models',
      'agents',
      'automations',
      'studio_ai',
      'priority_queue',
    ],
    features: [
      'Todos os modelos reais Pro & Ultra liberados: Gemini 4 Hydrogen (XHIGH/HIGH), Gemini 3.8–3.5 Flash, Google Gemma 4 31B & 26B e provedores externos configurados',
      '6.000 mensagens/dia, 1.000 imagens/dia (multi-motor 4K + estilos), 2.500 liberações/dia no KASH Edits e 100M tokens/mês',
      'PDFs executivos com tabelas, cabeçalhos e paginação, DOCX, XLSX, PPTX, KASH Agents (100) e Automação (100)',
      'Criação contínua de aplicativos, sites, ZIP/Android e KASH Studio IA',
      'Memória avançada ilimitada por projeto e 4 GB no KASH Cloud',
    ],
  },
  ultra: {
    id: 'ultra',
    name: 'ULTRA',
    audience: 'Plano máximo: capacidade massiva contínua e prioridade absoluta sobre os usos',
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: 'brl',
    stripePriceIdMonthly: '',
    stripePriceIdAnnual: '',
    dailyMessages: 15000,
    dailyImages: 3000,
    dailyVideos: 10000,
    monthlyTokens: 300_000_000,
    maxAgents: 250,
    maxAutomations: 250,
    storageLimitMb: 10240,
    allowedFeatures: [
      'basic_chat',
      'web_search',
      'image_generation',
      'video_generation',
      'app_builder',
      'document_generation',
      'advanced_memory',
      'advanced_models',
      'ultra_models',
      'agents',
      'automations',
      'studio_ai',
      'priority_queue',
    ],
    features: [
      'Privilégio máximo sobre todas as IAs ativas: Gemini 4 Hydrogen XHIGH, Gemini 3.8–3.5 Flash, Google Gemma 4 31B & 26B e qualquer provedor externo conectado',
      '15.000 mensagens/dia, 3.000 imagens/dia (4K + multi-motor), 10.000 liberações/dia no KASH Edits e 300M tokens/mês',
      'Fila VIP prioritária em chat, PDFs executivos, KASH Edits, geração contínua de imagens/vídeos, apps e KASH Studio',
      'Agentes Inteligentes multi-etapa até 250 agentes, 250 rotinas e 10 GB no Cloud',
      'Prioridade máxima de utilização e auditoria avançada de consumo',
    ],
  },
};

// Backwards-compatible map for legacy imports
export const KASH_PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    ...DEFAULT_PLAN_DEFINITIONS.free,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false,
  },
  pro: {
    ...DEFAULT_PLAN_DEFINITIONS.pro,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false,
  },
  ultra: {
    ...DEFAULT_PLAN_DEFINITIONS.ultra,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false,
  },
};

export type UsageActionType = 'chat' | 'image' | 'video' | 'tool' | 'agent' | 'automation' | 'voice';

export function normalizePlanId(raw?: string | null): PlanId {
  const val = String(raw || '').toLowerCase().trim();
  if (val === 'pro') return 'pro';
  if (val === 'ultra' || val === 'enterprise') return 'ultra';
  return 'free';
}

function getEnvPriceId(plan: PlanId, interval: 'monthly' | 'annual'): string {
  if (plan === 'pro' && interval === 'monthly') return (process.env.STRIPE_PRICE_PRO_MONTHLY || '').trim();
  if (plan === 'pro' && interval === 'annual') return (process.env.STRIPE_PRICE_PRO_ANNUAL || '').trim();
  if (plan === 'ultra' && interval === 'monthly') return (process.env.STRIPE_PRICE_ULTRA_MONTHLY || '').trim();
  if (plan === 'ultra' && interval === 'annual') return (process.env.STRIPE_PRICE_ULTRA_ANNUAL || '').trim();
  return '';
}

let seededPlanConfigs = false;

export async function ensurePlanConfigsSeeded(): Promise<void> {
  if (seededPlanConfigs) return;
  const order: PlanId[] = ['free', 'pro', 'ultra'];
  for (const id of order) {
    const def = DEFAULT_PLAN_DEFINITIONS[id];
    await db
      .insert(planConfigs)
      .values({
        id: def.id,
        name: def.name,
        audience: def.audience,
        monthlyPriceCents: def.monthlyPriceCents,
        annualPriceCents: def.annualPriceCents,
        currency: def.currency,
        stripePriceIdMonthly: getEnvPriceId(id, 'monthly'),
        stripePriceIdAnnual: getEnvPriceId(id, 'annual'),
        dailyMessages: def.dailyMessages,
        dailyImages: def.dailyImages,
        dailyVideos: def.dailyVideos,
        monthlyTokens: def.monthlyTokens,
        maxAgents: def.maxAgents,
        maxAutomations: def.maxAutomations,
        storageLimitMb: def.storageLimitMb,
        allowedFeatures: def.allowedFeatures,
        features: def.features,
      })
      .onConflictDoNothing();
  }

  // Sync existing plan_configs feature descriptions & FREE image/video/Claude permissions
  const allRows = await db.select().from(planConfigs);
  for (const row of allRows) {
    const id = normalizePlanId(row.id);
    const curFeatures = Array.isArray(row.features) ? row.features : [];
    const hasMistral = curFeatures.some((f) => /mistral/i.test(f));
    const hasOldClaude = curFeatures.some((f) => /claude\s*(3\.5|4\.5)/i.test(f));
    const hasVideoCopy = curFeatures.some((f) => /v[íi]deo/i.test(f));

    if (id === 'free') {
      const curAllowed = Array.isArray(row.allowedFeatures)
        ? (row.allowedFeatures as string[])
        : [];
      const requiredFreeFeatures: FeatureKey[] = [...DEFAULT_PLAN_DEFINITIONS.free.allowedFeatures];
      const missingFreeFeatures = requiredFreeFeatures.filter((f) => !curAllowed.includes(f));
      const needsLimitsSync =
        (row.dailyMessages ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.dailyMessages ||
        (row.dailyImages ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.dailyImages ||
        (row.dailyVideos ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.dailyVideos ||
        (row.monthlyTokens ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.monthlyTokens ||
        (row.maxAgents ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.maxAgents ||
        (row.maxAutomations ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.maxAutomations ||
        (row.storageLimitMb ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.storageLimitMb;
      const hasAllModelsCopy = curFeatures.some((f) => /deepseek r2/i.test(f));

      if (missingFreeFeatures.length > 0 || needsLimitsSync || !hasAllModelsCopy || hasOldClaude) {
        const nextAllowed = Array.from(new Set([...curAllowed, ...requiredFreeFeatures]));
        await db
          .update(planConfigs)
          .set({
            audience: DEFAULT_PLAN_DEFINITIONS.free.audience,
            dailyMessages: Math.max(row.dailyMessages ?? 0, DEFAULT_PLAN_DEFINITIONS.free.dailyMessages),
            dailyImages: Math.max(row.dailyImages ?? 0, DEFAULT_PLAN_DEFINITIONS.free.dailyImages),
            dailyVideos: Math.max(row.dailyVideos ?? 0, DEFAULT_PLAN_DEFINITIONS.free.dailyVideos),
            monthlyTokens: Math.max(row.monthlyTokens ?? 0, DEFAULT_PLAN_DEFINITIONS.free.monthlyTokens),
            maxAgents: Math.max(row.maxAgents ?? 0, DEFAULT_PLAN_DEFINITIONS.free.maxAgents),
            maxAutomations: Math.max(row.maxAutomations ?? 0, DEFAULT_PLAN_DEFINITIONS.free.maxAutomations),
            storageLimitMb: Math.max(row.storageLimitMb ?? 0, DEFAULT_PLAN_DEFINITIONS.free.storageLimitMb),
            allowedFeatures: nextAllowed,
            features: DEFAULT_PLAN_DEFINITIONS.free.features,
            updatedAt: new Date(),
          })
          .where(eq(planConfigs.id, 'free'));
      }
    } else if (id === 'pro') {
      const curAllowed = Array.isArray(row.allowedFeatures)
        ? (row.allowedFeatures as string[])
        : [];
      const requiredProFeatures: FeatureKey[] = [...DEFAULT_PLAN_DEFINITIONS.pro.allowedFeatures];
      const missingPro = requiredProFeatures.filter((f) => !curAllowed.includes(f));
      const needsProLimits =
        (row.dailyMessages ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.dailyMessages ||
        (row.monthlyTokens ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.monthlyTokens ||
        (row.maxAgents ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.maxAgents ||
        (row.maxAutomations ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.maxAutomations ||
        (row.dailyImages ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.dailyImages ||
        (row.dailyVideos ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.dailyVideos ||
        (row.storageLimitMb ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.storageLimitMb;
      const hasExpandedProModels = curFeatures.some((f) => /deepseek r2/i.test(f));
      if (missingPro.length > 0 || needsProLimits || !hasExpandedProModels || hasOldClaude) {
        await db
          .update(planConfigs)
          .set({
            audience: DEFAULT_PLAN_DEFINITIONS.pro.audience,
            dailyMessages: Math.max(row.dailyMessages ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.dailyMessages),
            dailyImages: Math.max(row.dailyImages ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.dailyImages),
            dailyVideos: Math.max(row.dailyVideos ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.dailyVideos),
            monthlyTokens: Math.max(row.monthlyTokens ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.monthlyTokens),
            maxAgents: Math.max(row.maxAgents ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.maxAgents),
            maxAutomations: Math.max(row.maxAutomations ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.maxAutomations),
            storageLimitMb: Math.max(row.storageLimitMb ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.storageLimitMb),
            allowedFeatures: Array.from(new Set([...curAllowed, ...requiredProFeatures])),
            features: DEFAULT_PLAN_DEFINITIONS.pro.features,
            updatedAt: new Date(),
          })
          .where(eq(planConfigs.id, 'pro'));
      }
    } else if (id === 'ultra') {
      const curAllowed = Array.isArray(row.allowedFeatures)
        ? (row.allowedFeatures as string[])
        : [];
      const requiredUltraFeatures: FeatureKey[] = [...DEFAULT_PLAN_DEFINITIONS.ultra.allowedFeatures];
      const missingUltra = requiredUltraFeatures.filter((f) => !curAllowed.includes(f));
      const needsUltraLimits =
        (row.dailyMessages ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.dailyMessages ||
        (row.monthlyTokens ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.monthlyTokens ||
        (row.dailyImages ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.dailyImages ||
        (row.dailyVideos ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.dailyVideos ||
        (row.storageLimitMb ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.storageLimitMb;
      const hasExpandedUltraModels = curFeatures.some((f) => /deepseek r2/i.test(f));
      if (missingUltra.length > 0 || needsUltraLimits || !hasExpandedUltraModels || !hasVideoCopy || hasOldClaude) {
        await db
          .update(planConfigs)
          .set({
            audience: DEFAULT_PLAN_DEFINITIONS.ultra.audience,
            dailyMessages: Math.max(row.dailyMessages ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.dailyMessages),
            dailyImages: Math.max(row.dailyImages ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.dailyImages),
            dailyVideos: Math.max(row.dailyVideos ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.dailyVideos),
            monthlyTokens: Math.max(row.monthlyTokens ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.monthlyTokens),
            maxAgents: Math.max(row.maxAgents ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.maxAgents),
            maxAutomations: Math.max(row.maxAutomations ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.maxAutomations),
            storageLimitMb: Math.max(row.storageLimitMb ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.storageLimitMb),
            allowedFeatures: Array.from(new Set([...curAllowed, ...requiredUltraFeatures])),
            features: DEFAULT_PLAN_DEFINITIONS.ultra.features,
            updatedAt: new Date(),
          })
          .where(eq(planConfigs.id, 'ultra'));
      }
    }
  }

  seededPlanConfigs = true;
}

export function resetPlanConfigSeedCache(): void {
  seededPlanConfigs = false;
}

function buildAnnualVariantForPlan(base: PlanDefinition): PlanDefinition['annualVariant'] {
  if (base.id === 'pro') {
    const dailyMessages = Math.max(Math.round(base.dailyMessages * 1.5), 750);
    const dailyImages = Math.max(Math.round(base.dailyImages * 1.5), 150);
    const dailyVideos = Math.max(Math.round((base.dailyVideos || 1000) * 1.5), 1500);
    const monthlyTokens = Math.max(Math.round(base.monthlyTokens * 1.5), 6_000_000);
    const maxAgents = Math.max(base.maxAgents + 10, 35);
    const maxAutomations = Math.max(base.maxAutomations + 10, 35);
    const storageLimitMb = Math.max(Math.round(base.storageLimitMb * 1.5), 750);
    const allowedFeatures = Array.from(
      new Set<FeatureKey>([...base.allowedFeatures, 'priority_queue'])
    );
    return {
      dailyMessages,
      dailyImages,
      dailyVideos,
      monthlyTokens,
      maxAgents,
      maxAutomations,
      storageLimitMb,
      privilegeLabel: 'Privilégio elevado + Fila prioritária (Ciclo Anual)',
      allowedFeatures,
      features: [
        'Privilégio elevado (Anual): +50% de uso diário/mensal e prioridade na fila',
        `${dailyMessages.toLocaleString('pt-BR')} mensagens/dia, ${dailyImages} imagens/dia, ${dailyVideos.toLocaleString('pt-BR')} liberações/dia no KASH Edits e ${(monthlyTokens / 1_000_000).toFixed(0)}M tokens/mês`,
        'Gemini 4 Argon, Qwen4-Max, Grok 4.7, Command A, Nemotron Ultra/VL e GPT-4.1 Mini liberados',
        `PDFs executivos, geração de imagens multi-motor 2K, ${maxAgents} agentes e ${maxAutomations} rotinas`,
        `Memória avançada ilimitada por projeto e ${storageLimitMb} MB no KASH Cloud`,
      ],
    };
  }

  if (base.id === 'ultra') {
    const dailyMessages = Math.max(Math.round((base.dailyMessages * 5) / 3), 5000);
    const dailyImages = Math.max(Math.round(base.dailyImages * 1.5), 600);
    const dailyVideos = Math.max(Math.round((base.dailyVideos || 2500) * 2), 5000);
    const monthlyTokens = Math.max(Math.round(base.monthlyTokens * 1.6), 40_000_000);
    const maxAgents = Math.max(base.maxAgents + 50, 150);
    const maxAutomations = Math.max(base.maxAutomations + 50, 150);
    const storageLimitMb = Math.max(base.storageLimitMb * 2, 4096);
    const allowedFeatures = Array.from(
      new Set<FeatureKey>([...base.allowedFeatures, 'priority_queue', 'ultra_models'])
    );
    return {
      dailyMessages,
      dailyImages,
      dailyVideos,
      monthlyTokens,
      maxAgents,
      maxAutomations,
      storageLimitMb,
      privilegeLabel: 'Privilégio supremo absoluto + Fila VIP máxima (Ciclo Anual)',
      allowedFeatures,
      features: [
        'Privilégio supremo (Anual): prioridade absoluta e máxima capacidade em toda a plataforma',
        `${dailyMessages.toLocaleString('pt-BR')} mensagens/dia, ${dailyImages} imagens/dia, ${dailyVideos.toLocaleString('pt-BR')} liberações/dia no KASH Edits e ${(monthlyTokens / 1_000_000).toFixed(0)}M tokens/mês`,
        'Acesso total e prioritário a todos os modelos reais topo (Gemini 4 Hydrogen XHIGH, Gemini 3.8 Flash, Google Gemma 4 31B e provedores conectados)',
        `Capacidade máxima: ${maxAgents} agentes, ${maxAutomations} automações e ${Math.round(storageLimitMb / 1024)} GB no Cloud`,
        'Roteamento VIP dedicado em chat, PDFs executivos, KASH Edits, apps, imagens 2K e KASH Studio',
      ],
    };
  }

  return undefined;
}

export function applyBillingIntervalPrivileges(
  plan: PlanDefinition,
  billingInterval?: BillingInterval | string | null
): PlanDefinition {
  const baseLabel =
    plan.id === 'ultra'
      ? 'Privilégio máximo + Fila VIP (Ciclo Mensal)'
      : plan.id === 'pro'
      ? 'Privilégio intermediário (Ciclo Mensal)'
      : 'Privilégio padrão (Plano Gratuito)';

  const annualVariant = plan.annualVariant ?? buildAnnualVariantForPlan(plan);
  if (billingInterval === 'annual' && annualVariant && plan.id !== 'free') {
    return {
      ...plan,
      dailyMessages: annualVariant.dailyMessages,
      dailyImages: annualVariant.dailyImages,
      dailyVideos: annualVariant.dailyVideos,
      monthlyTokens: annualVariant.monthlyTokens,
      maxAgents: annualVariant.maxAgents,
      maxAutomations: annualVariant.maxAutomations,
      storageLimitMb: annualVariant.storageLimitMb,
      allowedFeatures: annualVariant.allowedFeatures,
      features: annualVariant.features,
      privilegeLabel: annualVariant.privilegeLabel,
      annualVariant,
    };
  }

  return {
    ...plan,
    privilegeLabel: plan.privilegeLabel || baseLabel,
    ...(annualVariant ? { annualVariant } : {}),
  };
}

function mapRowToPlanDefinition(row: typeof planConfigs.$inferSelect): PlanDefinition {
  const id = normalizePlanId(row.id);
  const envMonthly = getEnvPriceId(id, 'monthly');
  const envAnnual = getEnvPriceId(id, 'annual');
  // Server env takes precedence if set; otherwise admin-configured Stripe Price ID in DB
  const monthlyId = envMonthly || (row.stripePriceIdMonthly || '').trim();
  const annualId = envAnnual || (row.stripePriceIdAnnual || '').trim();

  const validFeatureSet = new Set(ALL_FEATURE_KEYS.map((f) => f.key));
  const allowedFeatures = Array.isArray(row.allowedFeatures)
    ? (row.allowedFeatures.filter((f): f is FeatureKey => validFeatureSet.has(f as FeatureKey)))
    : DEFAULT_PLAN_DEFINITIONS[id].allowedFeatures;

  const base: PlanDefinition = {
    id,
    name: row.name,
    audience: row.audience,
    monthlyPriceCents: row.monthlyPriceCents ?? 0,
    annualPriceCents: row.annualPriceCents ?? 0,
    currency: (row.currency || 'brl').toLowerCase(),
    stripePriceIdMonthly: monthlyId,
    stripePriceIdAnnual: annualId,
    stripeMonthlyConfigured: Boolean(monthlyId),
    stripeAnnualConfigured: Boolean(annualId),
    dailyMessages: row.dailyMessages,
    dailyImages: row.dailyImages,
    dailyVideos: row.dailyVideos ?? DEFAULT_PLAN_DEFINITIONS[id].dailyVideos,
    monthlyTokens: row.monthlyTokens,
    maxAgents: row.maxAgents,
    maxAutomations: row.maxAutomations,
    storageLimitMb: row.storageLimitMb,
    allowedFeatures,
    features: Array.isArray(row.features) && row.features.length > 0 ? row.features : DEFAULT_PLAN_DEFINITIONS[id].features,
  };

  return applyBillingIntervalPrivileges(base, 'monthly');
}

export async function getAllPlanConfigs(options?: {
  includeRawPriceIds?: boolean;
}): Promise<PlanDefinition[]> {
  await ensurePlanConfigsSeeded();
  const rows = await db.select().from(planConfigs);
  const byId = new Map<PlanId, PlanDefinition>();
  for (const row of rows) {
    const def = mapRowToPlanDefinition(row);
    byId.set(def.id, def);
  }
  const ordered: PlanId[] = ['free', 'pro', 'ultra'];
  return ordered.map((id) => {
    const def =
      byId.get(id) ??
      applyBillingIntervalPrivileges(
        {
          ...DEFAULT_PLAN_DEFINITIONS[id],
          stripeMonthlyConfigured: Boolean(getEnvPriceId(id, 'monthly')),
          stripeAnnualConfigured: Boolean(getEnvPriceId(id, 'annual')),
        },
        'monthly'
      );
    if (options?.includeRawPriceIds) return def;
    // Public API never needs to expose Stripe price IDs to the client; only booleans
    return {
      ...def,
      stripePriceIdMonthly: '',
      stripePriceIdAnnual: '',
    };
  });
}

export async function getPlanConfigById(
  planId: PlanId,
  options?: { includeRawPriceIds?: boolean }
): Promise<PlanDefinition> {
  const all = await getAllPlanConfigs(options);
  return all.find((p) => p.id === planId) ?? all[0];
}

export async function resolveServerPriceId(
  planId: 'pro' | 'ultra',
  billingInterval: 'monthly' | 'annual'
): Promise<string> {
  const plan = await getPlanConfigById(planId, { includeRawPriceIds: true });
  return billingInterval === 'annual' ? plan.stripePriceIdAnnual : plan.stripePriceIdMonthly;
}

export async function resolvePlanFromPriceId(
  priceId: string
): Promise<{ plan: PlanId; billingInterval: BillingInterval } | null> {
  const clean = (priceId || '').trim();
  if (!clean) return null;
  const all = await getAllPlanConfigs({ includeRawPriceIds: true });
  for (const p of all) {
    if (p.id === 'free') continue;
    if (p.stripePriceIdMonthly && p.stripePriceIdMonthly === clean) {
      return { plan: p.id, billingInterval: 'monthly' };
    }
    if (p.stripePriceIdAnnual && p.stripePriceIdAnnual === clean) {
      return { plan: p.id, billingInterval: 'annual' };
    }
  }
  return null;
}

// Approximate per-1M token cost in USD (converted to micro-dollars: 1 USD = 1_000_000 micros)
function estimateModelRatesMicrosPer1M(modelId: string): { input: number; output: number } {
  if (modelId.includes('gpt-4o-mini') || modelId.includes('gpt-4.1-mini') || modelId.includes('haiku') || modelId.includes('lite')) {
    return { input: 150_000, output: 600_000 };
  }
  if (modelId.includes('gpt-4o') || modelId.includes('gpt-4.1') || modelId.includes('sonnet') || modelId.includes('opus')) {
    return { input: 2_500_000, output: 10_000_000 };
  }
  if (
    modelId.includes('groq') ||
    modelId.includes('openrouter') ||
    modelId.includes('cohere') ||
    modelId.includes('gemma') ||
    modelId.includes('nemotron') ||
    modelId.includes('llama') ||
    modelId.includes('qwen')
  ) {
    return { input: 50_000, output: 150_000 };
  }
  if (modelId.includes('image')) {
    return { input: 500_000, output: 15_000_000 };
  }
  return { input: 150_000, output: 600_000 };
}

export function estimateTokens(text: string): number {
  const clean = String(text || '');
  return Math.max(1, Math.ceil(clean.length / 4));
}

export type SubscriptionRow = typeof subscriptions.$inferSelect;

export async function getOrCreateUserSubscriptionRow(userId: number): Promise<SubscriptionRow> {
  const [existing] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);

  if (existing) {
    return existing;
  }

  // One-time migration check from legacy user_subscriptions if present
  const [legacy] = await db
    .select()
    .from(userSubscriptions)
    .where(eq(userSubscriptions.userId, userId))
    .limit(1);

  const initialPlan: PlanId = legacy ? 'free' : 'free'; // Paid plans only come from verified Stripe subscriptions
  const [inserted] = await db
    .insert(subscriptions)
    .values({
      userId,
      plan: initialPlan,
      billingInterval: 'none',
      status: 'active',
      cancelAtPeriodEnd: false,
    })
    .onConflictDoNothing({ target: subscriptions.userId })
    .returning();

  if (inserted) return inserted;

  const [refetched] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);

  return refetched!;
}

export function computeEffectivePlanFromSubscription(sub: SubscriptionRow): {
  effectivePlan: PlanId;
  isExpired: boolean;
  isEntitlementActive: boolean;
} {
  const plan = normalizePlanId(sub.plan);
  if (plan === 'free') {
    return { effectivePlan: 'free', isExpired: false, isEntitlementActive: true };
  }

  const nowMs = Date.now();
  const periodEndMs = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : null;
  const isExpired = Boolean(periodEndMs && periodEndMs <= nowMs);
  const statusOk = sub.status === 'active' || sub.status === 'trialing';

  if (statusOk && !isExpired) {
    return { effectivePlan: plan, isExpired: false, isEntitlementActive: true };
  }

  return { effectivePlan: 'free', isExpired, isEntitlementActive: false };
}

export async function getOrCreateUserPlan(userId: number): Promise<PlanDefinition> {
  const sub = await getOrCreateUserSubscriptionRow(userId);
  const { effectivePlan, isEntitlementActive } = computeEffectivePlanFromSubscription(sub);
  const basePlan = await getPlanConfigById(effectivePlan);
  const effectiveInterval =
    effectivePlan === 'free' || !isEntitlementActive ? 'none' : sub.billingInterval;
  return applyBillingIntervalPrivileges(basePlan, effectiveInterval);
}

export async function recordUsageLog(params: {
  userId: number;
  actionType: UsageActionType;
  modelId: string;
  inputTokens?: number;
  outputTokens?: number;
  detail?: string;
}) {
  const inTok = Math.max(0, Math.round(params.inputTokens || 0));
  const outTok = Math.max(0, Math.round(params.outputTokens || 0));
  const rates = estimateModelRatesMicrosPer1M(params.modelId || 'gemini-4-hydrogen');
  const baseImageMicros =
    params.actionType === 'image' ? 20_000 : params.actionType === 'video' ? 40_000 : 0;
  const costMicros =
    baseImageMicros +
    Math.round((inTok / 1_000_000) * rates.input + (outTok / 1_000_000) * rates.output);

  await db.insert(usageLogs).values({
    userId: params.userId,
    actionType: params.actionType,
    modelId: params.modelId || 'gemini-4-hydrogen',
    inputTokens: inTok,
    outputTokens: outTok,
    estimatedCostUsd: costMicros,
    detail: (params.detail || '').slice(0, 180),
  });
}

export async function getUserUsageStats(userId: number) {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [todayRows, claudeTodayRows, monthRows, storageRows, agentCountRows, autoCountRows, memoryCountRows, recentLogs] =
    await Promise.all([
      db
        .select({
          actionType: usageLogs.actionType,
          cnt: sql<number>`count(*)::int`,
        })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, userId), gte(usageLogs.createdAt, startOfDay)))
        .groupBy(usageLogs.actionType),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(usageLogs)
        .where(
          and(
            eq(usageLogs.userId, userId),
            gte(usageLogs.createdAt, startOfDay),
            sql`${usageLogs.modelId} ILIKE 'anthropic/%haiku%'`
          )
        ),
      db
        .select({
          totalTokens: sql<number>`coalesce(sum(${usageLogs.inputTokens} + ${usageLogs.outputTokens}), 0)::int`,
          totalCostMicros: sql<number>`coalesce(sum(${usageLogs.estimatedCostUsd}), 0)::int`,
          totalActions: sql<number>`count(*)::int`,
        })
        .from(usageLogs)
        .where(and(eq(usageLogs.userId, userId), gte(usageLogs.createdAt, startOfMonth))),
      Promise.all([
        db
          .select({
            totalBytes: sql<number>`coalesce(sum(${workspaceFiles.sizeBytes}), 0)::int`,
            fileCount: sql<number>`count(*)::int`,
          })
          .from(workspaceFiles)
          .where(
            and(
              eq(workspaceFiles.userId, userId),
              sql`${workspaceFiles.mediaAssetId} IS NULL`
            )
          ),
        db
          .select({
            totalBytes: sql<number>`coalesce(sum(${mediaAssets.sizeBytes}), 0)::int`,
            mediaCount: sql<number>`count(*)::int`,
          })
          .from(mediaAssets)
          .where(eq(mediaAssets.userId, userId)),
      ]).then(([wfRows, maRows]) => [
        {
          totalBytes: (wfRows[0]?.totalBytes || 0) + (maRows[0]?.totalBytes || 0),
          fileCount: (wfRows[0]?.fileCount || 0) + (maRows[0]?.mediaCount || 0),
        },
      ]),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(agents)
        .where(eq(agents.userId, userId)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(automations)
        .where(eq(automations.userId, userId)),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(memories)
        .where(eq(memories.userId, userId)),
      db
        .select()
        .from(usageLogs)
        .where(eq(usageLogs.userId, userId))
        .orderBy(desc(usageLogs.createdAt))
        .limit(20),
    ]);

  let dailyMessages = 0;
  let dailyImages = 0;
  let dailyVideos = 0;
  for (const row of todayRows) {
    if (row.actionType === 'image') dailyImages += row.cnt;
    if (row.actionType === 'video') dailyVideos += row.cnt;
    if (
      row.actionType === 'chat' ||
      row.actionType === 'agent' ||
      row.actionType === 'automation' ||
      row.actionType === 'voice'
    ) {
      dailyMessages += row.cnt;
    }
  }

  const dailyClaudeUses = claudeTodayRows[0]?.cnt || 0;
  const monthly = monthRows[0] || { totalTokens: 0, totalCostMicros: 0, totalActions: 0 };
  const storage = storageRows[0] || { totalBytes: 0, fileCount: 0 };

  return {
    dailyMessages,
    dailyImages,
    dailyVideos,
    dailyClaudeUses,
    freeClaudeDailyLimit: FREE_CLAUDE_DAILY_LIMIT,
    monthlyTokens: monthly.totalTokens,
    monthlyCostUsd: Number((monthly.totalCostMicros / 1_000_000).toFixed(4)),
    monthlyActions: monthly.totalActions,
    storageBytes: storage.totalBytes,
    fileCount: storage.fileCount,
    agentsCount: agentCountRows[0]?.cnt || 0,
    automationsCount: autoCountRows[0]?.cnt || 0,
    memoriesCount: memoryCountRows[0]?.cnt || 0,
    recentLogs,
  };
}

export function requiredPlanForFeature(_feature: FeatureKey): PlanId {
  return 'free';
}

export async function checkUserFeatureAccess(
  userId: number,
  feature: FeatureKey
): Promise<{
  allowed: boolean;
  reason?: string;
  requiredPlan?: PlanId;
  plan: PlanDefinition;
}> {
  const plan = await getOrCreateUserPlan(userId);
  if (plan.allowedFeatures.includes(feature)) {
    return { allowed: true, plan };
  }
  const reqPlan = requiredPlanForFeature(feature);
  const featureMeta = ALL_FEATURE_KEYS.find((f) => f.key === feature);
  const label = featureMeta?.label || feature;
  return {
    allowed: false,
    plan,
    requiredPlan: reqPlan,
    reason: `O recurso "${label}" requer o plano KASH ${reqPlan.toUpperCase()} (seu plano atual: ${plan.name}). Faça upgrade em KASH Premium.`,
  };
}

const ULTRA_MODEL_IDS = new Set([
  'gemini-4-hydrogen-xhigh',
  'gemini-4-hydrogen-thinking',
]);

const PRO_MODEL_IDS = new Set([
  'gemini-3-flash-preview',
  'gemini-3.6-flash',
  'gemma-4-31b-it',
]);

export function getModelRequiredFeature(modelId: string): FeatureKey | null {
  if (ULTRA_MODEL_IDS.has(modelId)) return 'ultra_models';
  if (PRO_MODEL_IDS.has(modelId)) return 'advanced_models';
  return null;
}

export async function checkModelAccess(
  userId: number,
  modelId: string
): Promise<{
  allowed: boolean;
  reason?: string;
  requiredPlan?: PlanId;
  plan: PlanDefinition;
}> {
  const reqFeature = getModelRequiredFeature(modelId);
  if (!reqFeature) {
    const plan = await getOrCreateUserPlan(userId);
    return { allowed: true, plan };
  }
  return checkUserFeatureAccess(userId, reqFeature);
}

export function getToolRequiredFeature(toolId: string): FeatureKey | null {
  switch (toolId) {
    case 'image_generation':
      return 'image_generation';
    case 'video_generation':
      return 'video_generation';
    case 'web_search':
      return 'web_search';
    case 'app_builder':
    case 'coding':
    case 'sandbox':
      return 'app_builder';
    case 'file_creation':
    case 'presentation':
    case 'spreadsheet':
    case 'file_converter':
      return 'document_generation';
    default:
      return null;
  }
}

export async function checkUserQuota(
  userId: number,
  action: UsageActionType | 'storage' | 'agent_create' | 'automation_create' | 'memory_create',
  extraBytes = 0,
  modelId?: string
): Promise<{ allowed: boolean; reason?: string; plan: PlanDefinition }> {
  const [plan, stats] = await Promise.all([
    getOrCreateUserPlan(userId),
    getUserUsageStats(userId),
  ]);

  if (action === 'image') {
    if (!plan.allowedFeatures.includes('image_generation')) {
      return {
        allowed: false,
        plan,
        reason: `Geração de imagens não está habilitada para o plano ${plan.name}.`,
      };
    }
    if (stats.dailyImages >= plan.dailyImages) {
      return {
        allowed: false,
        plan,
        reason: `Limite diário de ${plan.dailyImages} criações de imagem do plano ${plan.name} atingido. Atualize seu plano em KASH Premium para gerar mais imagens.`,
      };
    }
  }

  if (action === 'video') {
    if (!plan.allowedFeatures.includes('video_generation')) {
      return {
        allowed: false,
        plan,
        reason: `Geração de vídeos não está habilitada para o plano ${plan.name}.`,
      };
    }
    const videoLimit = plan.dailyVideos ?? 30;
    if ((stats.dailyVideos ?? 0) >= videoLimit) {
      return {
        allowed: false,
        plan,
        reason: `Limite diário de ${videoLimit} criações/edições de vídeo do plano ${plan.name} atingido. Atualize seu plano em KASH Premium para continuar.`,
      };
    }
  }

  if (action === 'agent' && !plan.allowedFeatures.includes('agents')) {
    return {
      allowed: false,
      plan,
      reason: `Agentes inteligentes estão disponíveis no plano KASH ULTRA (plano atual: ${plan.name}).`,
    };
  }

  if (action === 'automation' && !plan.allowedFeatures.includes('automations')) {
    return {
      allowed: false,
      plan,
      reason: `Automações programadas requerem o plano KASH ULTRA (plano atual: ${plan.name}).`,
    };
  }

  if (
    (action === 'chat' || action === 'agent' || action === 'automation' || action === 'voice') &&
    stats.dailyMessages >= plan.dailyMessages
  ) {
    return {
      allowed: false,
      plan,
      reason: `Limite diário de interações (${plan.dailyMessages}) do plano ${plan.name} atingido. Atualize seu plano em KASH Premium.`,
    };
  }

  if (
    action === 'chat' &&
    plan.id === 'free' &&
    (modelId === FREE_CLAUDE_MODEL_ID ||
      modelId === 'anthropic/claude-3-5-haiku-latest' ||
      (modelId && modelId.toLowerCase().includes('anthropic/claude-haiku'))) &&
    stats.dailyClaudeUses >= FREE_CLAUDE_DAILY_LIMIT
  ) {
    return {
      allowed: false,
      plan,
      reason: `Limite diário de ${FREE_CLAUDE_DAILY_LIMIT} usos do Claude Haiku no plano FREE atingido. Assine o KASH PRO ou ULTRA para uso ampliado ou selecione outro modelo gratuito.`,
    };
  }

  if (action !== 'storage' && action !== 'memory_create' && stats.monthlyTokens >= plan.monthlyTokens) {
    return {
      allowed: false,
      plan,
      reason: `Cota mensal de tokens (${plan.monthlyTokens.toLocaleString('pt-BR')}) do plano ${plan.name} atingida.`,
    };
  }

  if (action === 'storage') {
    const limitBytes = plan.storageLimitMb * 1024 * 1024;
    if (stats.storageBytes + extraBytes > limitBytes) {
      return {
        allowed: false,
        plan,
        reason: `Espaço do KASH Cloud (${plan.storageLimitMb} MB no plano ${plan.name}) atingido.`,
      };
    }
  }

  if (action === 'agent_create') {
    if (!plan.allowedFeatures.includes('agents')) {
      return {
        allowed: false,
        plan,
        reason: `Criação de agentes inteligentes está disponível no plano KASH ULTRA.`,
      };
    }
    if (stats.agentsCount >= plan.maxAgents) {
      return {
        allowed: false,
        plan,
        reason: `Limite de agentes (${plan.maxAgents}) do plano ${plan.name} atingido.`,
      };
    }
  }

  if (action === 'automation_create') {
    if (!plan.allowedFeatures.includes('automations') && stats.automationsCount >= plan.maxAutomations) {
      return {
        allowed: false,
        plan,
        reason: `Automações avançadas estão disponíveis no plano KASH ULTRA.`,
      };
    }
    if (stats.automationsCount >= plan.maxAutomations) {
      return {
        allowed: false,
        plan,
        reason: `Limite de automações (${plan.maxAutomations}) do plano ${plan.name} atingido.`,
      };
    }
  }

  if (action === 'memory_create') {
    if (!plan.allowedFeatures.includes('advanced_memory') && stats.memoriesCount >= FREE_BASIC_MEMORY_LIMIT) {
      return {
        allowed: false,
        plan,
        reason: `O plano ${plan.name} permite até ${FREE_BASIC_MEMORY_LIMIT} memórias básicas. Assine o KASH PRO ou ULTRA para Memória Avançada ilimitada.`,
      };
    }
  }

  return { allowed: true, plan };
}
