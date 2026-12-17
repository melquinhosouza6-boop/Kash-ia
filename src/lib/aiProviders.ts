import { ThinkingLevel, Type, type Content, type FunctionCall, type Part } from '@google/genai';
import type { GroundingSource, MessageAttachment } from '../db/schema.ts';
import type {
  IntelligenceMode,
  ModelAvailabilityStatus,
  ModelCategory,
} from '../types/kash.ts';
import {
  AVAILABLE_MODELS,
  LEGACY_MODEL_ALIASES,
  buildGeminiHistory,
  extractGroundingSources,
  isQuotaGeminiError,
  isTransientGeminiError,
  v1BetaAi,
  withRetry,
} from './gemini.ts';
import {
  executeKashTool,
  getAnthropicTools,
  getGeminiFunctionDeclarations,
  getOpenAITools,
  type KashToolContext,
  type ToolEventPayload,
  type WorkspaceFileRow,
} from './kashToolsEngine.ts';
import {
  getModelRequiredFeature,
  requiredPlanForFeature,
  type FeatureKey,
  type PlanId,
} from './platformPlans.ts';
import {
  getKashModelEndpointRaw,
  getKashModelStatusSnapshot,
  probeKashModelHealth,
  streamKashModelCompletion,
} from './kashModelClient.ts';

export type AiProviderId =
  | 'gemini'
  | 'kash_model'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'cohere';

export interface ProviderModelDefinition {
  id: string;
  apiModel: string;
  provider: AiProviderId;
  providerLabel: string;
  version: string;
  category: ModelCategory;
  thinkingLevel?: ThinkingLevel;
  label: string;
  description: string;
  supportsSearch: boolean;
  supportsMultimodal: boolean;
  tier: 'padrao' | 'raciocinio' | 'rapido';
  available?: boolean;
  availabilityStatus?: ModelAvailabilityStatus;
  requiredPlan?: PlanId;
}

export const UNIVERSAL_MODELS: ProviderModelDefinition[] = AVAILABLE_MODELS.map((m) => ({
  ...m,
  provider: (m.provider || 'gemini') as AiProviderId,
}));

function sanitizeApiKey(raw?: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

async function safeReadJsonResponse<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('<')) return null;
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export type ProviderHealthStatus = 'healthy' | 'rate_limited' | 'error' | 'auth_invalid';

interface ProviderHealthRecord {
  status: ProviderHealthStatus;
  cooldownUntil: number;
  consecutiveFailures: number;
  lastCheckedAt: number;
  lastSuccessAt: number;
  keyFingerprint: string;
  lastError: string;
}

const providerHealthMap = new Map<AiProviderId, ProviderHealthRecord>();
const modelHealthMap = new Map<string, ProviderHealthRecord>();
let fallbackRotationCursor = 0;

function getProviderRawKey(provider: AiProviderId): string {
  if (provider === 'gemini') return sanitizeApiKey(process.env.GEMINI_API_KEY);
  if (provider === 'kash_model') return getKashModelEndpointRaw();
  if (provider === 'openai') return sanitizeApiKey(process.env.OPENAI_API_KEY);
  if (provider === 'anthropic') return sanitizeApiKey(process.env.ANTHROPIC_API_KEY);
  if (provider === 'groq') return sanitizeApiKey(process.env.GROQ_API_KEY);
  if (provider === 'openrouter') return sanitizeApiKey(process.env.OPENROUTER_API_KEY);
  if (provider === 'cohere') return sanitizeApiKey(process.env.COHERE_API_KEY);
  return '';
}

function getKeyFingerprint(key: string): string {
  if (!key) return '';
  return `${key.slice(0, 6)}:${key.length}:${key.slice(-4)}`;
}

export function isProviderConfigured(provider: AiProviderId): boolean {
  return Boolean(getProviderRawKey(provider));
}

function extractModelFromErrorMessage(raw: string): string | null {
  const backtickMatch = raw.match(/for model [`'""]([a-zA-Z0-9._:/-]+)[`'""]/i);
  if (backtickMatch?.[1]) return backtickMatch[1];
  return null;
}

function parseGroqRetryWaitMs(raw: string): number {
  const msMatch = raw.match(/try again in\s+(\d+(?:\.\d+)?)\s*ms/i);
  if (msMatch?.[1]) {
    return Math.ceil(Number(msMatch[1]));
  }
  const secMatch = raw.match(/(?:try again in|retry\s*(?:in|after)?)\s*(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch?.[1]) {
    return Math.ceil(Number(secMatch[1]) * 1000);
  }
  return 0;
}

function classifyProviderFailure(err: unknown): {
  status: Exclude<ProviderHealthStatus, 'healthy'>;
  cooldownMs: number;
  summary: string;
  isProviderWide: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  const isModelBillingOrTierError =
    lower.includes('billing') ||
    lower.includes('free tier') ||
    lower.includes('paid') ||
    lower.includes('not enabled for your account');

  if (
    (/\b401\b/.test(lower) ||
      lower.includes('invalid api key') ||
      lower.includes('api_key_invalid') ||
      lower.includes('invalid x-api-key') ||
      (lower.includes('authentication_error') && !isModelBillingOrTierError))
  ) {
    return {
      status: 'auth_invalid',
      cooldownMs: 10 * 60 * 1000,
      summary: raw.slice(0, 180),
      isProviderWide: true,
    };
  }

  if (/\b403\b/.test(lower) || lower.includes('permission_denied') || lower.includes('unauthorized')) {
    return {
      status: 'rate_limited',
      cooldownMs: 45_000,
      summary: raw.slice(0, 180),
      isProviderWide: false,
    };
  }

  if (isModelBillingOrTierError) {
    return {
      status: 'rate_limited',
      cooldownMs: 120_000,
      summary: raw.slice(0, 180),
      isProviderWide: false,
    };
  }

  if (
    /\b429\b/.test(lower) ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('capacity exceeded') ||
    lower.includes('quota')
  ) {
    const parsedMs = parseGroqRetryWaitMs(raw);
    const isDailyCap =
      lower.includes('tokens per day') || lower.includes('tpd') || lower.includes('daily');
    const defaultMs = isDailyCap ? 120_000 : 30_000;
    const cooldownMs = Math.min(180_000, Math.max(15_000, parsedMs || defaultMs));
    return {
      status: 'rate_limited',
      cooldownMs,
      summary: raw.slice(0, 180),
      isProviderWide:
        lower.includes('organization') && lower.includes('quota') && !extractModelFromErrorMessage(raw),
    };
  }

  return {
    status: 'error',
    cooldownMs: 25_000,
    summary: raw.slice(0, 180),
    isProviderWide: false,
  };
}

export function getProviderHealth(provider: AiProviderId): ProviderHealthRecord {
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const now = Date.now();
  const existing = providerHealthMap.get(provider);

  if (!existing || existing.keyFingerprint !== fp) {
    const fresh: ProviderHealthRecord = {
      status: 'healthy',
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastCheckedAt: now,
      lastSuccessAt: 0,
      keyFingerprint: fp,
      lastError: '',
    };
    providerHealthMap.set(provider, fresh);
    return fresh;
  }

  if (existing.status !== 'healthy' && existing.cooldownUntil > 0 && now >= existing.cooldownUntil) {
    const recovered: ProviderHealthRecord = {
      ...existing,
      status: 'healthy',
      cooldownUntil: 0,
      lastCheckedAt: now,
    };
    providerHealthMap.set(provider, recovered);
    return recovered;
  }

  return existing;
}

export function getModelHealth(provider: AiProviderId, apiModel: string): ProviderHealthRecord {
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const key = `${provider}:${apiModel}`;
  const now = Date.now();
  const existing = modelHealthMap.get(key);

  if (!existing || existing.keyFingerprint !== fp) {
    const fresh: ProviderHealthRecord = {
      status: 'healthy',
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastCheckedAt: now,
      lastSuccessAt: 0,
      keyFingerprint: fp,
      lastError: '',
    };
    modelHealthMap.set(key, fresh);
    return fresh;
  }

  if (existing.status !== 'healthy' && existing.cooldownUntil > 0 && now >= existing.cooldownUntil) {
    const recovered: ProviderHealthRecord = {
      ...existing,
      status: 'healthy',
      cooldownUntil: 0,
      lastCheckedAt: now,
    };
    modelHealthMap.set(key, recovered);
    return recovered;
  }

  return existing;
}

export function getEffectiveCandidateHealth(
  provider: AiProviderId,
  apiModel?: string
): ProviderHealthRecord {
  const prov = getProviderHealth(provider);
  if (prov.status === 'auth_invalid' || !apiModel || apiModel === 'auto') {
    return prov;
  }
  const mod = getModelHealth(provider, apiModel);
  if (mod.status !== 'healthy') return mod;
  return prov;
}

export function recordProviderSuccess(provider: AiProviderId, apiModel?: string): void {
  const now = Date.now();
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const healthyRec: ProviderHealthRecord = {
    status: 'healthy',
    cooldownUntil: 0,
    consecutiveFailures: 0,
    lastCheckedAt: now,
    lastSuccessAt: now,
    keyFingerprint: fp,
    lastError: '',
  };
  providerHealthMap.set(provider, healthyRec);
  if (apiModel && apiModel !== 'auto') {
    modelHealthMap.set(`${provider}:${apiModel}`, healthyRec);
  }
}

export function recordProviderFailure(
  provider: AiProviderId,
  err: unknown,
  apiModel?: string
): void {
  const now = Date.now();
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const classified = classifyProviderFailure(err);
  const rawErr = err instanceof Error ? err.message : String(err);
  const detectedModel = extractModelFromErrorMessage(rawErr);
  const targetModel = detectedModel || (apiModel && apiModel !== 'auto' ? apiModel : '');

  if (classified.status === 'auth_invalid' || classified.isProviderWide || !targetModel) {
    const prev = getProviderHealth(provider);
    const failures = prev.consecutiveFailures + 1;
    const multiplier = classified.status === 'auth_invalid' ? 1 : Math.min(3, failures);
    const cooldownMs = Math.min(
      classified.status === 'auth_invalid' ? 10 * 60 * 1000 : 180_000,
      classified.cooldownMs * multiplier
    );

    providerHealthMap.set(provider, {
      status: classified.status,
      cooldownUntil: now + cooldownMs,
      consecutiveFailures: failures,
      lastCheckedAt: now,
      lastSuccessAt: prev.lastSuccessAt,
      keyFingerprint: fp,
      lastError: classified.summary,
    });

    if (classified.status === 'auth_invalid') {
      console.warn(
        `[AI Availability] ${provider} -> ${classified.status} (cooldown ${Math.round(
          cooldownMs / 1000
        )}s, falhas=${failures}): ${classified.summary}`
      );
    } else {
      console.info(
        `[AI Availability] ${provider} -> ${classified.status} (cooldown ${Math.round(
          cooldownMs / 1000
        )}s, falhas=${failures}): ${classified.summary}`
      );
    }
    return;
  }

  const modKey = `${provider}:${targetModel}`;
  const prevMod = getModelHealth(provider, targetModel);
  const failures = prevMod.consecutiveFailures + 1;
  const multiplier = Math.min(3, failures);
  const cooldownMs = Math.min(180_000, classified.cooldownMs * multiplier);

  modelHealthMap.set(modKey, {
    status: classified.status,
    cooldownUntil: now + cooldownMs,
    consecutiveFailures: failures,
    lastCheckedAt: now,
    lastSuccessAt: prevMod.lastSuccessAt,
    keyFingerprint: fp,
    lastError: classified.summary,
  });

  console.info(
    `[AI Availability] ${provider}/${targetModel} -> ${classified.status} (cooldown ${Math.round(
      cooldownMs / 1000
    )}s, falhas=${failures}): ${classified.summary}`
  );
}

export function getProviderHealthSnapshot(): Record<
  AiProviderId,
  { configured: boolean; status: ProviderHealthStatus; cooldownSecondsRemaining: number }
> {
  const all: AiProviderId[] = ['gemini', 'kash_model', 'anthropic', 'openai', 'groq', 'openrouter', 'cohere'];
  const out = {} as Record<
    AiProviderId,
    { configured: boolean; status: ProviderHealthStatus; cooldownSecondsRemaining: number }
  >;
  const now = Date.now();
  for (const p of all) {
    if (p === 'kash_model') {
      const kashSnap = getKashModelStatusSnapshot();
      out[p] = {
        configured: kashSnap.configured,
        status:
          kashSnap.status === 'online'
            ? 'healthy'
            : kashSnap.status === 'auth_error'
            ? 'auth_invalid'
            : kashSnap.status === 'hibernating' || kashSnap.status === 'offline'
            ? 'error'
            : 'healthy',
        cooldownSecondsRemaining: 0,
      };
      continue;
    }
    const configured = isProviderConfigured(p);
    const rec = getProviderHealth(p);
    out[p] = {
      configured,
      status: rec.status,
      cooldownSecondsRemaining:
        rec.cooldownUntil > now ? Math.ceil((rec.cooldownUntil - now) / 1000) : 0,
    };
  }
  return out;
}

let lastBackgroundProbeAt = 0;
let probeInFlight: Promise<void> | null = null;
const PROBE_TTL_MS = 5 * 60 * 1000;

async function probeSingleProvider(provider: AiProviderId): Promise<void> {
  const key = getProviderRawKey(provider);
  if (!key) return;
  try {
    let res: Response;
    if (provider === 'gemini') {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
        headers: { 'x-goog-api-key': key },
        signal: AbortSignal.timeout(4500),
      });
    } else if (provider === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/models', {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(4500),
      });
    } else if (provider === 'groq') {
      res = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500),
      });
    } else if (provider === 'cohere') {
      res = await fetch('https://api.cohere.com/compatibility/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500),
      });
    } else if (provider === 'openrouter') {
      res = await fetch('https://openrouter.ai/api/v1/auth/key', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500),
      });
    } else {
      res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500),
      });
    }

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      recordProviderFailure(provider, new Error(`${provider.toUpperCase()} HTTP ${res.status}`));
      return;
    }
    if (res.ok) {
      const existing = providerHealthMap.get(provider);
      // Only recover if not currently in active rate-limit cooldown
      if (!existing || existing.status === 'auth_invalid' || existing.status === 'healthy') {
        recordProviderSuccess(provider);
      }
    }
  } catch {
    // Ignore transient probe network errors; live request attempts handle runtime failover
  }
}

export function triggerProviderAvailabilityProbe(force = false): void {
  const now = Date.now();
  if (!force && (probeInFlight || now - lastBackgroundProbeAt < PROBE_TTL_MS)) {
    return;
  }
  lastBackgroundProbeAt = now;
  const all: AiProviderId[] = ['gemini', 'anthropic', 'openai', 'groq', 'openrouter', 'cohere'];
  const jobs: Array<Promise<unknown>> = all
    .filter((p) => isProviderConfigured(p))
    .map((p) => probeSingleProvider(p));
  if (getKashModelEndpointRaw()) {
    jobs.push(probeKashModelHealth(force));
  }
  probeInFlight = Promise.allSettled(jobs)
    .then(() => undefined)
    .finally(() => {
      probeInFlight = null;
    });
}

export function getModelsWithAvailability(
  allowedFeatures?: FeatureKey[]
): ProviderModelDefinition[] {
  triggerProviderAvailabilityProbe(false);
  const kashSnapshot = getKashModelStatusSnapshot();
  const allProviders: AiProviderId[] = ['gemini', 'groq', 'openrouter', 'openai', 'anthropic', 'cohere'];
  const configuredModels = UNIVERSAL_MODELS.filter((m) => {
    if (allowedFeatures) {
      const reqFeature = getModelRequiredFeature(m.id);
      if (reqFeature && !allowedFeatures.includes(reqFeature)) return false;
    }
    // Always expose KASH Model in selector so users see real version & live status (online / hibernating / unavailable)
    if (m.provider === 'kash_model') return true;
    const configured = isProviderConfigured(m.provider);
    const health = configured ? getProviderHealth(m.provider) : null;
    return configured && health?.status !== 'auth_invalid';
  });

  // Only list genuinely configured & working models unless zero providers are configured at all
  const pool = configuredModels.length > 0
    ? configuredModels
    : UNIVERSAL_MODELS.filter((m) => {
        if (!allowedFeatures) return true;
        const reqFeature = getModelRequiredFeature(m.id);
        return !reqFeature || allowedFeatures.includes(reqFeature);
      });

  const anyHealthy = allProviders.some(
    (p) => isProviderConfigured(p) && getProviderHealth(p).status !== 'auth_invalid'
  );

  return pool.map((m) => {
    const reqFeature = getModelRequiredFeature(m.id);

    if (m.provider === 'kash_model') {
      const availabilityStatus: ModelAvailabilityStatus =
        kashSnapshot.status === 'online'
          ? 'disponivel'
          : kashSnapshot.status === 'hibernating'
          ? 'limite_temporario'
          : 'indisponivel';
      return {
        ...m,
        apiModel: kashSnapshot.activeVersion,
        version: `${kashSnapshot.activeVersion} · ${kashSnapshot.baseModel}`,
        available: kashSnapshot.available,
        availabilityStatus,
        requiredPlan: reqFeature ? requiredPlanForFeature(reqFeature) : ('free' as PlanId),
      };
    }

    const configured = isProviderConfigured(m.provider);
    const providerHealth = configured ? getProviderHealth(m.provider) : null;
    const candidateHealth = configured
      ? getEffectiveCandidateHealth(m.provider, m.apiModel)
      : null;

    let availabilityStatus: ModelAvailabilityStatus = 'indisponivel';
    if (configured && providerHealth?.status !== 'auth_invalid' && anyHealthy) {
      availabilityStatus =
        candidateHealth?.status === 'healthy' ? 'disponivel' : 'limite_temporario';
    }

    return {
      ...m,
      available: availabilityStatus === 'disponivel',
      availabilityStatus,
      requiredPlan: reqFeature ? requiredPlanForFeature(reqFeature) : ('free' as PlanId),
    };
  });
}

export function resolveUniversalModel(requested?: string): ProviderModelDefinition {
  const mappedId = requested ? LEGACY_MODEL_ALIASES[requested] || requested : undefined;
  const candidate = UNIVERSAL_MODELS.find((m) => m.id === mappedId) ?? UNIVERSAL_MODELS[0];
  if (candidate.provider === 'kash_model') {
    const kashSnap = getKashModelStatusSnapshot();
    if (kashSnap.available) {
      return candidate;
    }
    const fallbackOnline = UNIVERSAL_MODELS.find(
      (m) => m.provider !== 'kash_model' && isProviderConfigured(m.provider)
    );
    if (fallbackOnline) {
      return fallbackOnline;
    }
  }
  if (isProviderConfigured(candidate.provider)) {
    return candidate;
  }
  return (
    UNIVERSAL_MODELS.find(
      (m) => m.provider !== 'kash_model' && isProviderConfigured(m.provider)
    ) ??
    UNIVERSAL_MODELS.find((m) => isProviderConfigured(m.provider)) ??
    UNIVERSAL_MODELS[0]
  );
}

export function resolveUniversalModelForFeatures(
  requested: string | undefined,
  allowedFeatures: FeatureKey[]
): ProviderModelDefinition {
  const candidate = resolveUniversalModel(requested);
  const reqFeature = getModelRequiredFeature(candidate.id);
  if (!reqFeature || allowedFeatures.includes(reqFeature)) {
    return candidate;
  }
  return UNIVERSAL_MODELS[0];
}

export interface UniversalHistoryMessage {
  role: string;
  content: string;
  attachments: MessageAttachment[];
}

function extractOpenAITextDelta(deltaContent: unknown): string {
  if (typeof deltaContent === 'string') return deltaContent;
  if (!Array.isArray(deltaContent)) return '';
  let text = '';
  for (const part of deltaContent) {
    if (!part || typeof part !== 'object') continue;
    const item = part as { type?: unknown; text?: unknown };
    if (item.type === 'thinking') continue;
    if (typeof item.text === 'string' && item.text) {
      text += item.text;
    }
  }
  return text;
}

function makeFallbackToolCallId(round: number, idx: number): string {
  return `ksh${round}x${idx}00000`.replace(/[^a-zA-Z0-9]/g, '0').slice(0, 9);
}

function mergeOpenAIContent(
  prev: unknown,
  next: unknown
): string | Array<Record<string, unknown>> {
  const toParts = (c: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(c)) return c as Array<Record<string, unknown>>;
    const txt = typeof c === 'string' ? c.trim() : '';
    return txt ? [{ type: 'text', text: txt }] : [];
  };

  if (typeof prev === 'string' && typeof next === 'string') {
    const a = prev.trim();
    const b = next.trim();
    if (a && b) return `${a}\n\n${b}`;
    return a || b || ' ';
  }

  const combined = [...toParts(prev), ...toParts(next)];
  return combined.length ? combined : ' ';
}

export function formatOpenAICompatibleMessages(params: {
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  allowImages: boolean;
  mergeConsecutiveRoles?: boolean;
}) {
  const recentHistory = params.history.slice(-18);
  const total = recentHistory.length;
  const msgs: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemInstruction || 'Você é a KASH IA.' },
  ];

  const pushMessage = (role: 'user' | 'assistant', content: unknown) => {
    const normalizedContent =
      typeof content === 'string' ? (content.trim() ? content : ' ') : content;

    if (params.mergeConsecutiveRoles && msgs.length > 1) {
      const last = msgs[msgs.length - 1];
      if (last.role === role) {
        last.content = mergeOpenAIContent(last.content, normalizedContent);
        return;
      }
    }
    msgs.push({ role, content: normalizedContent });
  };

  recentHistory.forEach((msg, index) => {
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const isRecentTurn = index >= total - 2;

    if (role === 'assistant' || !msg.attachments?.length) {
      pushMessage(role, msg.content || ' ');
      return;
    }

    if (!isRecentTurn) {
      const names = msg.attachments.map((a) => a.name).join(', ');
      pushMessage('user', `[Anexos anteriores: ${names}]\n${msg.content || ''}`.trim());
      return;
    }

    const parts: Array<Record<string, unknown>> = [];
    for (const att of msg.attachments) {
      if (att.textPreview) {
        const prefixLabel = att.mimeType?.startsWith('audio/')
          ? `[Transcrição do áudio ${att.name}]`
          : `[Conteúdo extraído do anexo ${att.name}]`;
        parts.push({
          type: 'text',
          text: `${prefixLabel}:\n${att.textPreview.slice(0, 26000)}`,
        });
      }
      if (params.allowImages && att.dataBase64 && att.mimeType?.startsWith('image/')) {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` },
        });
      } else if (!att.textPreview) {
        parts.push({
          type: 'text',
          text: `[Anexo enviado: ${att.name} (${att.mimeType || 'arquivo'})]`,
        });
      }
    }

    if (msg.content) {
      parts.push({ type: 'text', text: msg.content });
    }

    pushMessage(
      'user',
      parts.length === 0
        ? ' '
        : parts.length === 1 && parts[0].type === 'text'
        ? parts[0].text
        : parts
    );
  });

  if (params.mergeConsecutiveRoles && msgs.length > 2 && msgs[msgs.length - 1].role === 'assistant') {
    msgs.pop();
  }

  return msgs;
}

const groqModelsListCache: {
  keyPrefix: string;
  fetchedAt: number;
  ids: string[];
} = {
  keyPrefix: '',
  fetchedAt: 0,
  ids: [],
};

async function getGroqAvailableModelIds(apiKey: string): Promise<string[]> {
  const prefix = apiKey.slice(0, 12);
  if (
    groqModelsListCache.keyPrefix === prefix &&
    Date.now() - groqModelsListCache.fetchedAt < 5 * 60 * 1000 &&
    groqModelsListCache.ids.length > 0
  ) {
    return groqModelsListCache.ids;
  }

  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`GROQ HTTP ${res.status}`);
    }
    if (res.ok) {
      const json = await safeReadJsonResponse<{ data?: Array<{ id?: string; active?: boolean }> }>(res);
      const ids = (json?.data || [])
        .filter((m) => m.id && m.active !== false)
        .map((m) => m.id!)
        .filter((id) => {
          const l = id.toLowerCase();
          return (
            !l.includes('whisper') &&
            !l.includes('tts') &&
            !l.includes('guard') &&
            !l.includes('safeguard') &&
            !l.includes('orpheus')
          );
        });
      if (ids.length > 0) {
        groqModelsListCache.keyPrefix = prefix;
        groqModelsListCache.fetchedAt = Date.now();
        groqModelsListCache.ids = ids;
        return ids;
      }
    }
  } catch (err) {
    if (err instanceof Error && /^GROQ HTTP (401|403)/.test(err.message)) {
      throw err;
    }
  }
  return [];
}

async function resolveGroqModelName(
  apiKey: string,
  excludeModels?: Set<string>
): Promise<string> {
  const ids = await getGroqAvailableModelIds(apiKey);
  const preferred = [
    'llama-3.3-70b-versatile',
    'openai/gpt-oss-120b',
    'qwen/qwen3-32b',
    'openai/gpt-oss-20b',
    'llama-3.1-8b-instant',
  ];

  const pool = ids.length > 0 ? ids : preferred;
  const ordered = [
    ...preferred.filter((p) => pool.includes(p)),
    ...pool.filter((id) => !preferred.includes(id)),
  ].filter((id) => !excludeModels?.has(id));

  const healthyCandidate = ordered.find(
    (id) => getModelHealth('groq', id).status === 'healthy'
  );
  if (healthyCandidate) return healthyCandidate;
  if (ordered.length > 0) return ordered[0];
  return 'llama-3.3-70b-versatile';
}

const anthropicModelsCache: {
  keyPrefix: string;
  fetchedAt: number;
  ids: string[];
} = {
  keyPrefix: '',
  fetchedAt: 0,
  ids: [],
};

export async function resolveAnthropicModelName(
  apiKey: string,
  preferred: string
): Promise<string> {
  const prefix = apiKey.slice(0, 12);
  let ids: string[] = [];

  if (
    anthropicModelsCache.keyPrefix === prefix &&
    Date.now() - anthropicModelsCache.fetchedAt < 5 * 60 * 1000 &&
    anthropicModelsCache.ids.length > 0
  ) {
    ids = anthropicModelsCache.ids;
  } else {
    try {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        throw new Error(`ANTHROPIC HTTP ${res.status}`);
      }
      if (res.ok) {
        const json = await safeReadJsonResponse<{ data?: Array<{ id?: string }> }>(res);
        ids = (json?.data || [])
          .map((m) => m.id || '')
          .filter((id) => id.toLowerCase().includes('claude'));
        if (ids.length > 0) {
          anthropicModelsCache.keyPrefix = prefix;
          anthropicModelsCache.fetchedAt = Date.now();
          anthropicModelsCache.ids = ids;
        }
      }
    } catch (err) {
      if (err instanceof Error && /^ANTHROPIC HTTP (401|403|429)/.test(err.message)) {
        throw err;
      }
      // fallback below
    }
  }

  if (ids.length === 0 || ids.includes(preferred)) {
    return preferred;
  }

  const isHaiku = preferred.toLowerCase().includes('haiku');
  const candidates = isHaiku
    ? [
        'claude-haiku-5-5',
        'claude-haiku-4-5-20251001',
        'claude-haiku-4-5',
        'claude-3-5-haiku-20241022',
        ...ids.filter((id) => id.toLowerCase().includes('haiku')),
        ...ids,
      ]
    : [
        'claude-sonnet-5-5',
        'claude-sonnet-4-6',
        'claude-sonnet-4-5-20250929',
        'claude-sonnet-4-5',
        'claude-opus-5-5',
        ...ids.filter((id) => id.toLowerCase().includes('sonnet')),
        ...ids,
      ];

  for (const candidate of candidates) {
    if (ids.includes(candidate)) return candidate;
  }

  return ids[0] || preferred;
}

const cohereModelCache: {
  keyPrefix: string;
  fetchedAt: number;
  model: string;
} = {
  keyPrefix: '',
  fetchedAt: 0,
  model: '',
};

export async function resolveCohereModelName(apiKey: string): Promise<string> {
  const prefix = apiKey.slice(0, 12);
  if (
    cohereModelCache.keyPrefix === prefix &&
    Date.now() - cohereModelCache.fetchedAt < 5 * 60 * 1000 &&
    cohereModelCache.model
  ) {
    return cohereModelCache.model;
  }

  try {
    const res = await fetch('https://api.cohere.com/compatibility/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new Error(`COHERE HTTP ${res.status}`);
    }
    if (res.ok) {
      const json = await safeReadJsonResponse<{ data?: Array<{ id?: string }> }>(res);
      const ids = (json?.data || [])
        .map((m) => m.id || '')
        .filter((id) => {
          const l = id.toLowerCase();
          return (
            Boolean(l) &&
            l.includes('command') &&
            !l.includes('embed') &&
            !l.includes('rerank') &&
            !l.includes('classify')
          );
        });
      const preferred = [
        'command-a-plus-05-2026',
        'command-a-03-2025',
        'command-a-reasoning-08-2025',
        'command-r-plus-08-2024',
        'command-r-08-2024',
        'command-r7b-12-2024',
      ];
      let picked = '';
      for (const p of preferred) {
        if (ids.includes(p)) {
          picked = p;
          break;
        }
      }
      if (!picked && ids.length > 0) {
        picked = ids[0];
      }
      if (picked) {
        cohereModelCache.keyPrefix = prefix;
        cohereModelCache.fetchedAt = Date.now();
        cohereModelCache.model = picked;
        return picked;
      }
    }
  } catch (err) {
    if (err instanceof Error && /^COHERE HTTP (401|403|429)/.test(err.message)) {
      throw err;
    }
    // fallback below
  }
  return 'command-a-03-2025';
}

function createStreamWatchdog(
  ctrl: AbortController,
  providerLabel: string,
  connectMs = 25000,
  idleMs = 35000
) {
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    ctrl.abort(new Error(`${providerLabel} timeout de conexão após ${Math.round(connectMs / 1000)}s`));
  }, connectMs);

  return {
    touch() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        ctrl.abort(new Error(`${providerLabel} sem novos tokens há ${Math.round(idleMs / 1000)}s`));
      }, idleMs);
    },
    clear() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

async function runGeminiWithTools(params: {
  apiModel: string;
  thinkingLevel?: ThinkingLevel;
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  enableGoogleSearch: boolean;
  disableTools?: boolean;
  toolCtx: KashToolContext;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const contents: Content[] = buildGeminiHistory(params.history.slice(-18));
  const isGeminiModel = params.apiModel.startsWith('gemini-');
  const effectiveDisableTools = Boolean(params.disableTools || !isGeminiModel);
  const declarations = effectiveDisableTools ? [] : getGeminiFunctionDeclarations();
  let allowSearchThisRun = Boolean(params.enableGoogleSearch && isGeminiModel);

  const lastUserMsg = [...params.history].reverse().find((m) => m.role === 'user')?.content || '';
  const asksForAppOrSite =
    /\b(app|aplicativo|site|p[aá]gina|projeto|painel|dashboard|jogo|calculadora|contador|landing|sistema|html|pwa)\b/i.test(
      lastUserMsg
    );
  const effectiveSystemInstruction =
    !isGeminiModel && asksForAppOrSite && !params.disableTools
      ? `${params.systemInstruction}\n\n[FORMATO PARA APPS E SITES]: Sempre entregue o código completo usando blocos <<<FILE:index.html:html>>>\n...\n<<<END_FILE>>> (e opcionalmente styles.css / app.js) para que o usuário possa abrir a Prévia ao Vivo e baixar o App PWA diretamente no chat.`
      : params.systemInstruction;

  let fullText = '';
  const MAX_ROUNDS = 6;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;

    const roundCtrl = new AbortController();
    const onParentAbort = () => roundCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) roundCtrl.abort(params.signal.reason);
      else params.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(roundCtrl, `GEMINI (${params.apiModel})`, 30000, 45000);

    const roundParts: Part[] = [];
    const functionCalls: FunctionCall[] = [];
    let lastModelContent: Content | undefined;

    const openRoundStream = (includeSearch: boolean) => {
      const toolsList: Array<Record<string, unknown>> = [];
      if (!effectiveDisableTools && declarations.length > 0) {
        toolsList.push({ functionDeclarations: declarations });
      }
      if (includeSearch) {
        toolsList.push({ googleSearch: {} });
      }
      return withRetry(
        () =>
          v1BetaAi.models.generateContentStream({
            model: params.apiModel,
            contents,
            config: {
              abortSignal: roundCtrl.signal,
              systemInstruction: effectiveSystemInstruction,
              ...(isGeminiModel && params.thinkingLevel
                ? { thinkingConfig: { thinkingLevel: params.thinkingLevel } }
                : {}),
              ...(toolsList.length > 0
                ? {
                    tools: toolsList as unknown as Array<{ functionDeclarations: typeof declarations }>,
                  }
                : {}),
              ...(includeSearch
                ? { toolConfig: { includeServerSideToolInvocations: true } as Record<string, unknown> }
                : {}),
            },
          }),
        2,
        roundCtrl.signal
      );
    };

    try {
      let stream;
      try {
        stream = await openRoundStream(allowSearchThisRun);
      } catch (openErr) {
        if (allowSearchThisRun && !roundCtrl.signal.aborted) {
          allowSearchThisRun = false;
          stream = await openRoundStream(false);
        } else {
          throw openErr;
        }
      }

      for await (const chunk of stream) {
        watchdog.touch();
        if (params.signal?.aborted || roundCtrl.signal.aborted) break;
        const cand = chunk.candidates?.[0];
        if (cand?.content) {
          lastModelContent = cand.content;
          if (Array.isArray(cand.content.parts)) {
            for (const part of cand.content.parts) {
              roundParts.push(part);
            }
          }
        }
        if (chunk.text) {
          fullText += chunk.text;
          params.onChunk(chunk.text);
        }
        if (chunk.functionCalls?.length) {
          for (const fc of chunk.functionCalls) {
            functionCalls.push(fc);
          }
        }
        const chunkSources = extractGroundingSources(
          cand?.groundingMetadata?.groundingChunks
        );
        for (const s of chunkSources) {
          if (!params.toolCtx.collectedSources.has(s.uri)) {
            params.toolCtx.collectedSources.set(s.uri, s);
          }
        }
      }
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener('abort', onParentAbort);
    }

    if (params.signal?.aborted || functionCalls.length === 0) {
      break;
    }

    // Preserve Turn 1 model content (thoughtSignature + functionCall.id)
    const modelTurnContent: Content =
      roundParts.length > 0
        ? { role: 'model', parts: roundParts }
        : lastModelContent || {
            role: 'model',
            parts: functionCalls.map((fc) => ({ functionCall: fc })),
          };

    contents.push(modelTurnContent);

    const responseParts: Part[] = [];
    for (const fc of functionCalls) {
      if (!fc.name) continue;
      const args = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<
        string,
        unknown
      >;
      const result = await executeKashTool(fc.name, args, params.toolCtx);
      responseParts.push({
        functionResponse: {
          name: fc.name,
          ...(fc.id ? { id: fc.id } : {}),
          response: result.data,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return fullText;
}

function estimateOpenAIMessageChars(msg: Record<string, unknown>): number {
  const content = msg.content;
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) {
    let total = 0;
    for (const part of content) {
      if (part && typeof part === 'object') {
        const p = part as { type?: string; text?: string };
        if (typeof p.text === 'string') total += p.text.length;
        else if (p.type === 'image_url') total += 1500;
      }
    }
    return total;
  }
  return 100;
}

function compactOpenAIMessagesForBudget(
  inputMessages: Array<Record<string, unknown>>,
  maxTotalChars: number
): Array<Record<string, unknown>> {
  if (inputMessages.length <= 2) {
    return inputMessages.map((m) => {
      if (m.role === 'system' && typeof m.content === 'string' && m.content.length > Math.floor(maxTotalChars * 0.45)) {
        return { ...m, content: m.content.slice(0, Math.floor(maxTotalChars * 0.45)) };
      }
      return m;
    });
  }

  const cloned = inputMessages.map((m) => ({ ...m }));
  const sys = cloned[0]?.role === 'system' ? cloned[0] : null;
  const tail = cloned[cloned.length - 1];
  const middle = cloned.slice(sys ? 1 : 0, cloned.length - 1);

  if (sys && typeof sys.content === 'string' && sys.content.length > Math.floor(maxTotalChars * 0.35)) {
    sys.content = sys.content.slice(0, Math.floor(maxTotalChars * 0.35));
  }

  const measure = (arr: Array<Record<string, unknown>>) =>
    arr.reduce((acc, m) => acc + estimateOpenAIMessageChars(m), 0);

  let current = [...(sys ? [sys] : []), ...middle, tail];
  while (middle.length > 0 && measure(current) > maxTotalChars) {
    middle.shift();
    current = [...(sys ? [sys] : []), ...middle, tail];
  }

  // Ensure tail content itself isn't oversized for tight TPM caps
  if (measure(current) > maxTotalChars && typeof tail.content === 'string') {
    const budgetForTail = Math.max(1200, maxTotalChars - (sys ? estimateOpenAIMessageChars(sys) : 0));
    if (tail.content.length > budgetForTail) {
      tail.content = tail.content.slice(-budgetForTail);
    }
  }

  return current;
}

function parseToolArgsSafely(rawText: string): Record<string, unknown> {
  const raw = String(rawText || '{}').trim();
  if (!raw) return {};
  try {
    const direct = JSON.parse(raw);
    return direct && typeof direct === 'object' && !Array.isArray(direct)
      ? (direct as Record<string, unknown>)
      : {};
  } catch {
    // Strip markdown fences, trailing commas, and unwrap outermost object
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const sliced = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    const normalized = sliced
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/\r?\n/g, (m, offset, str) => {
        // Escape bare newlines inside quoted strings
        const prefix = str.slice(0, offset);
        const quotes = (prefix.match(/(?<!\\)"/g) || []).length;
        return quotes % 2 === 1 ? '\\n' : m;
      });
    try {
      const repaired = JSON.parse(normalized || '{}');
      return repaired && typeof repaired === 'object' && !Array.isArray(repaired)
        ? (repaired as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runOpenAICompatibleWithTools(params: {
  provider: 'openai' | 'groq' | 'openrouter' | 'cohere';
  url: string;
  apiKey: string;
  model: string;
  allowImages: boolean;
  disableTools?: boolean;
  extraHeaders?: Record<string, string>;
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  toolCtx: KashToolContext;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const mergeRoles = params.provider === 'cohere';
  let useImages = params.allowImages;
  let messages = formatOpenAICompatibleMessages({
    systemInstruction: params.systemInstruction,
    history: params.history,
    allowImages: useImages,
    mergeConsecutiveRoles: mergeRoles,
  });

  const isGroq = params.provider === 'groq';
  if (isGroq) {
    // Keep Groq on-demand TPM footprint comfortably below caps while retaining system + recent turns
    messages = compactOpenAIMessagesForBudget(messages, 20_000);
  }

  const tools = params.disableTools ? [] : getOpenAITools();
  let useTools = !params.disableTools && tools.length > 0;
  let useTemperature = !/gpt-5\b|\bo1\b|\bo3\b|\bo4\b/i.test(
    params.model
  );
  let maxTokens = isGroq
    ? params.disableTools
      ? 4096
      : 3072
    : params.disableTools
    ? 12288
    : 8192;
  let fullText = '';
  const MAX_ROUNDS = 6;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;

    let res: Response | null = null;
    let lastErrStatus = 0;
    let lastErrText = '';
    const streamCtrl = new AbortController();
    const onParentStreamAbort = () => streamCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) streamCtrl.abort(params.signal.reason);
      else params.signal.addEventListener('abort', onParentStreamAbort, { once: true });
    }
    const streamWatchdog = createStreamWatchdog(
      streamCtrl,
      params.provider.toUpperCase(),
      30000,
      45000
    );

    try {
      for (let retry = 0; retry < 3; retry++) {
        const payload: Record<string, unknown> = {
          model: params.model,
          messages,
          stream: true,
          ...(useTemperature ? { temperature: params.disableTools ? 0.4 : 0.65 } : {}),
          max_tokens: maxTokens,
          ...(useTools ? { tools, tool_choice: 'auto' } : {}),
        };

        res = await fetch(params.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKeySafe(params.apiKey)}`,
            'Content-Type': 'application/json',
            ...params.extraHeaders,
          },
          body: JSON.stringify(payload),
          signal: streamCtrl.signal,
        });

        if (res.ok && res.body) {
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (!contentType.includes('text/html')) {
            break;
          }
        }

        lastErrStatus = res.status;
        lastErrText = await res.text().catch(() => '');
        const trimmedErr = lastErrText.trim();
        const cleanErrSnippet = trimmedErr.startsWith('<')
          ? `Resposta HTML inesperada (HTTP ${lastErrStatus})`
          : trimmedErr.slice(0, 320);
        const isSchemaOrFormatErr = res.status === 400 || res.status === 422;

        if (isSchemaOrFormatErr && useTemperature && /temperature/i.test(lastErrText)) {
          useTemperature = false;
          continue;
        }

        if (isSchemaOrFormatErr && maxTokens > 2048 && /max_tokens/i.test(lastErrText)) {
          maxTokens = 2048;
          continue;
        }

        if (
          isSchemaOrFormatErr &&
          useTools &&
          (round === 0 || /tool_use_failed|tools|tool_choice/i.test(lastErrText))
        ) {
          useTools = false;
          continue;
        }

        // Smart Groq / OpenAI-compatible 429 TPM adaptation before giving up
        if (res.status === 429 && retry < 2 && !streamCtrl.signal.aborted) {
          const lowerErr = lastErrText.toLowerCase();
          const isDailyCap =
            lowerErr.includes('tokens per day') || lowerErr.includes('tpd');
          if (!isDailyCap) {
            const limitMatch = lastErrText.match(/Limit\s+(\d+)/i);
            const reqMatch = lastErrText.match(/Requested\s+(\d+)/i);
            const tpmLimit = limitMatch ? Number(limitMatch[1]) : 0;
            const tpmRequested = reqMatch ? Number(reqMatch[1]) : 0;
            const waitMs = parseGroqRetryWaitMs(lastErrText);

            if (
              (tpmLimit > 0 && tpmRequested > tpmLimit) ||
              lowerErr.includes('request too large')
            ) {
              messages = compactOpenAIMessagesForBudget(messages, 6_000);
              maxTokens = Math.max(768, Math.min(1280, Math.floor(maxTokens / 2)));
              if (useTools && round === 0) {
                useTools = false;
              }
              continue;
            }

            if (waitMs > 0 && waitMs <= 2500 && retry === 0) {
              await sleepWithAbort(waitMs + 150, streamCtrl.signal);
              if (!streamCtrl.signal.aborted) continue;
            }
          }
        }

        throw new Error(
          `${params.provider.toUpperCase()} HTTP ${lastErrStatus}: ${cleanErrSnippet}`
        );
      }

      if (!res || !res.ok || !res.body) {
        throw new Error(
          `${params.provider.toUpperCase()} HTTP ${lastErrStatus}: ${lastErrText.slice(0, 320)}`
        );
      }

      const reader = res.body.getReader();
      const cancelReaderOnAbort = () => {
        void reader.cancel().catch(() => undefined);
      };
      streamCtrl.signal.addEventListener('abort', cancelReaderOnAbort, { once: true });

      const decoder = new TextDecoder();
      let buffer = '';
      let roundText = '';
      const toolCallAcc = new Map<
        number,
        { id: string; name: string; argumentsText: string }
      >();

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
        const bodyStr = line.slice(5).trim();
        if (!bodyStr || bodyStr === '[DONE]') return;
        try {
          const parsed = JSON.parse(bodyStr) as {
            choices?: Array<{
              delta?: {
                content?: unknown;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
            error?: { message?: string };
            message?: string;
          };
          const errMsg = parsed.error?.message || parsed.message;
          if (errMsg) {
            throw new Error(`${params.provider.toUpperCase()} ERROR: ${errMsg}`);
          }
          const delta = parsed.choices?.[0]?.delta;
          const deltaText = extractOpenAITextDelta(delta?.content);
          if (deltaText) {
            roundText += deltaText;
            fullText += deltaText;
            params.onChunk(deltaText);
          }
          if (Array.isArray(delta?.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const prev = toolCallAcc.get(idx) || {
                id: tc.id || makeFallbackToolCallId(round, idx),
                name: '',
                argumentsText: '',
              };
              if (tc.id) prev.id = tc.id;
              if (tc.function?.name) prev.name += tc.function.name;
              if (tc.function?.arguments) prev.argumentsText += tc.function.arguments;
              toolCallAcc.set(idx, prev);
            }
          }
        } catch (err) {
          if (err instanceof SyntaxError) return;
          throw err;
        }
      };

      try {
        while (true) {
          if (streamCtrl.signal.aborted) break;
          const { done, value } = await reader.read();
          if (done) break;
          streamWatchdog.touch();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const l of lines) processLine(l);
        }
        if (buffer.trim() && !streamCtrl.signal.aborted) processLine(buffer);
      } finally {
        streamCtrl.signal.removeEventListener('abort', cancelReaderOnAbort);
        void reader.cancel().catch(() => undefined);
      }

      if (params.signal?.aborted || toolCallAcc.size === 0) break;

      const calls = Array.from(toolCallAcc.values());
      messages.push({
        role: 'assistant',
        content: roundText ? roundText : null,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.argumentsText || '{}' },
        })),
      });

    for (const c of calls) {
      const parsedArgs = parseToolArgsSafely(c.argumentsText || '{}');
      const toolResult = await executeKashTool(c.name, parsedArgs, params.toolCtx);
      const serializedData =
        params.provider === 'cohere'
          ? JSON.stringify(toolResult.data, (k, v) =>
              k === 'id' && typeof v === 'number' ? String(v) : v
            )
          : JSON.stringify(toolResult.data);
      messages.push({
        role: 'tool',
        tool_call_id: c.id,
        name: c.name,
        content: serializedData,
      });
    }
    } finally {
      streamWatchdog.clear();
      params.signal?.removeEventListener('abort', onParentStreamAbort);
    }
  }

  return fullText;
}

async function runAnthropicWithTools(params: {
  apiKey: string;
  model: string;
  disableTools?: boolean;
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  toolCtx: KashToolContext;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const recent = params.history.slice(-18);
  const anthropicMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];

  const pushAnthropicMsg = (role: 'user' | 'assistant', content: unknown) => {
    const toBlocks = (c: unknown): Array<Record<string, unknown>> => {
      if (Array.isArray(c)) return c as Array<Record<string, unknown>>;
      const txt = typeof c === 'string' ? c.trim() : '';
      return txt ? [{ type: 'text', text: txt }] : [{ type: 'text', text: ' ' }];
    };
    const norm = typeof content === 'string' ? (content.trim() ? content : ' ') : content;
    if (anthropicMessages.length === 0 && role === 'assistant') {
      return;
    }
    if (anthropicMessages.length > 0 && anthropicMessages[anthropicMessages.length - 1].role === role) {
      const prev = anthropicMessages[anthropicMessages.length - 1];
      if (typeof prev.content === 'string' && typeof norm === 'string') {
        prev.content = `${prev.content}\n\n${norm}`;
      } else {
        prev.content = [...toBlocks(prev.content), ...toBlocks(norm)];
      }
      return;
    }
    anthropicMessages.push({ role, content: norm });
  };

  recent.forEach((msg, idx) => {
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const isRecent = idx >= recent.length - 2;
    if (role === 'assistant' || !msg.attachments?.length) {
      pushAnthropicMsg(role, msg.content || ' ');
      return;
    }
    if (!isRecent) {
      pushAnthropicMsg(
        'user',
        `[Anexos anteriores: ${msg.attachments.map((a) => a.name).join(', ')}]\n${msg.content || ''}`.trim()
      );
      return;
    }

    const blocks: Array<Record<string, unknown>> = [];
    for (const att of msg.attachments) {
      if (att.dataBase64 && att.mimeType?.startsWith('image/')) {
        blocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: att.mimeType,
            data: att.dataBase64,
          },
        });
      } else if (att.textPreview) {
        blocks.push({
          type: 'text',
          text: `[Conteúdo extraído de ${att.name}]:\n${att.textPreview.slice(0, 26000)}`,
        });
      }
    }
    if (msg.content) {
      blocks.push({ type: 'text', text: msg.content });
    }
    pushAnthropicMsg('user', blocks.length ? blocks : msg.content || ' ');
  });

  if (anthropicMessages.length === 0) {
    anthropicMessages.push({ role: 'user', content: 'Olá' });
  }

  const tools = params.disableTools ? [] : getAnthropicTools();
  let fullText = '';
  const MAX_ROUNDS = 6;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;

    const reqCtrl = new AbortController();
    const onParentAbort = () => reqCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) reqCtrl.abort(params.signal.reason);
      else params.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(reqCtrl, 'ANTHROPIC', 30000, 45000);

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': params.apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: params.model,
          max_tokens: 8192,
          system: params.systemInstruction,
          messages: anthropicMessages,
          ...(tools.length > 0 ? { tools } : {}),
          stream: true,
        }),
        signal: reqCtrl.signal,
      });

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !res.body || contentType.includes('text/html')) {
        const errText = await res.text().catch(() => '');
        const snippet = errText.trim().startsWith('<')
          ? `Resposta HTML inesperada (HTTP ${res.status})`
          : errText.slice(0, 320);
        throw new Error(`ANTHROPIC HTTP ${res.status}: ${snippet}`);
      }

      const reader = res.body.getReader();
      const cancelReaderOnAbort = () => {
        void reader.cancel().catch(() => undefined);
      };
      reqCtrl.signal.addEventListener('abort', cancelReaderOnAbort, { once: true });

      const decoder = new TextDecoder();
      let buffer = '';
      const contentBlocks: Array<Record<string, unknown>> = [];
      const blockPartialJson = new Map<number, string>();
      const toolUses: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const bodyStr = line.slice(5).trim();
        if (!bodyStr || bodyStr === '[DONE]') return;
        try {
          const ev = JSON.parse(bodyStr) as {
            type?: string;
            index?: number;
            content_block?: { type?: string; id?: string; name?: string; text?: string };
            delta?: { type?: string; text?: string; partial_json?: string };
            error?: { message?: string };
          };
          if (ev.type === 'error' && ev.error?.message) {
            throw new Error(`ANTHROPIC ERROR: ${ev.error.message}`);
          }
          if (ev.type === 'content_block_start' && ev.content_block && typeof ev.index === 'number') {
            contentBlocks[ev.index] = { ...ev.content_block };
            if (ev.content_block.type === 'tool_use') {
              blockPartialJson.set(ev.index, '');
            }
          } else if (ev.type === 'content_block_delta' && ev.delta && typeof ev.index === 'number') {
            if (ev.delta.type === 'text_delta' && ev.delta.text) {
              fullText += ev.delta.text;
              params.onChunk(ev.delta.text);
              const cur = contentBlocks[ev.index] || { type: 'text', text: '' };
              cur.text = `${String(cur.text || '')}${ev.delta.text}`;
              contentBlocks[ev.index] = cur;
            } else if (ev.delta.type === 'input_json_delta' && ev.delta.partial_json) {
              blockPartialJson.set(
                ev.index,
                (blockPartialJson.get(ev.index) || '') + ev.delta.partial_json
              );
            }
          }
        } catch (err) {
          if (err instanceof SyntaxError) return;
          throw err;
        }
      };

      try {
        while (true) {
          if (reqCtrl.signal.aborted) break;
          const { done, value } = await reader.read();
          if (done) break;
          watchdog.touch();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const l of lines) processLine(l);
        }
        if (buffer.trim() && !reqCtrl.signal.aborted) processLine(buffer);
      } finally {
        reqCtrl.signal.removeEventListener('abort', cancelReaderOnAbort);
        void reader.cancel().catch(() => undefined);
      }

      contentBlocks.forEach((b, idx) => {
        if (b?.type === 'tool_use') {
          const rawJson = blockPartialJson.get(idx) || '{}';
          const parsedInput = parseToolArgsSafely(rawJson);
          b.input = parsedInput;
          toolUses.push({
            id: String(b.id || `tool_${round}_${idx}`),
            name: String(b.name || ''),
            input: parsedInput,
          });
        }
      });

      if (params.signal?.aborted || toolUses.length === 0) break;

      anthropicMessages.push({
        role: 'assistant',
        content: contentBlocks.filter(Boolean),
      });

      const resultBlocks: Array<Record<string, unknown>> = [];
      for (const tu of toolUses) {
        const resTool = await executeKashTool(tu.name, tu.input, params.toolCtx);
        resultBlocks.push({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: JSON.stringify(resTool.data),
        });
      }
      anthropicMessages.push({ role: 'user', content: resultBlocks });
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  return fullText;
}

async function executeProviderAttempt(params: {
  provider: AiProviderId;
  apiModel: string;
  thinkingLevel?: ThinkingLevel;
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  enableGoogleSearch: boolean;
  disableTools?: boolean;
  toolCtx: KashToolContext;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<{ fullText: string; providerUsed: string }> {
  const { provider } = params;

  if (provider === 'openai') {
    const key = getProviderRawKey('openai');
    if (!key) {
      throw new Error('O modelo OpenAI selecionado não está habilitado no servidor no momento.');
    }
    const text = await runOpenAICompatibleWithTools({
      provider: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
      apiKey: key,
      model: params.apiModel,
      allowImages: true,
      disableTools: params.disableTools,
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal,
    });
    return { fullText: text, providerUsed: `openai/${params.apiModel}` };
  }

  if (provider === 'anthropic') {
    const key = getProviderRawKey('anthropic');
    if (!key) {
      throw new Error('O modelo Claude selecionado não está habilitado no servidor no momento.');
    }
    const anthropicModel = await resolveAnthropicModelName(key, params.apiModel);
    const text = await runAnthropicWithTools({
      apiKey: key,
      model: anthropicModel,
      disableTools: params.disableTools,
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal,
    });
    return { fullText: text, providerUsed: `anthropic/${anthropicModel}` };
  }

  if (provider === 'groq') {
    const key = getProviderRawKey('groq');
    if (!key) {
      throw new Error('O provedor Groq não está habilitado no servidor no momento.');
    }
    const explicitModel =
      params.apiModel && params.apiModel !== 'auto' ? params.apiModel : '';
    const triedModels = new Set<string>();
    let groqModel = explicitModel || (await resolveGroqModelName(key));
    let lastGroqErr: unknown = null;

    for (let groqHop = 0; groqHop < 2; groqHop++) {
      triedModels.add(groqModel);
      let emittedForHop = false;
      try {
        const text = await runOpenAICompatibleWithTools({
          provider: 'groq',
          url: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: key,
          model: groqModel,
          allowImages: groqModel.toLowerCase().includes('llama-4'),
          disableTools: params.disableTools,
          systemInstruction: params.systemInstruction,
          history: params.history,
          toolCtx: params.toolCtx,
          onChunk: (piece) => {
            if (piece) emittedForHop = true;
            params.onChunk(piece);
          },
          signal: params.signal,
        });
        recordProviderSuccess('groq', groqModel);
        return { fullText: text, providerUsed: `groq/${groqModel}` };
      } catch (groqErr) {
        lastGroqErr = groqErr;
        if (params.signal?.aborted || emittedForHop) {
          throw groqErr;
        }
        recordProviderFailure('groq', groqErr, groqModel);
        const msg = groqErr instanceof Error ? groqErr.message : String(groqErr);
        const canTrySiblingGroq =
          /GROQ HTTP (400|404|429)/i.test(msg) && groqHop === 0;
        if (canTrySiblingGroq) {
          const nextModel = await resolveGroqModelName(key, triedModels);
          if (
            nextModel &&
            !triedModels.has(nextModel) &&
            getEffectiveCandidateHealth('groq', nextModel).status === 'healthy'
          ) {
            groqModel = nextModel;
            continue;
          }
        }
        throw Object.assign(
          groqErr instanceof Error ? groqErr : new Error(msg),
          { failedModel: groqModel }
        );
      }
    }
    throw lastGroqErr || new Error('Groq indisponível no momento.');
  }

  if (provider === 'openrouter') {
    const key = getProviderRawKey('openrouter');
    if (!key) {
      throw new Error('O provedor OpenRouter não está habilitado no servidor no momento.');
    }
    const targetOrModel = params.apiModel || 'openrouter/free';
    const orModelCfg = UNIVERSAL_MODELS.find(
      (m) => m.provider === 'openrouter' && m.apiModel === targetOrModel
    );
    const appOrigin = process.env.APP_URL?.trim() || 'https://kash-ia.local';
    const text = await runOpenAICompatibleWithTools({
      provider: 'openrouter',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: key,
      model: targetOrModel,
      allowImages: orModelCfg ? orModelCfg.supportsMultimodal : true,
      disableTools: params.disableTools,
      extraHeaders: { 'HTTP-Referer': appOrigin, 'X-Title': 'Kash IA' },
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal,
    });
    return { fullText: text, providerUsed: `openrouter/${targetOrModel}` };
  }

  if (provider === 'cohere') {
    const key = getProviderRawKey('cohere');
    if (!key) {
      throw new Error('O modelo Cohere selecionado não está habilitado no servidor no momento.');
    }
    const explicitModel =
      params.apiModel && params.apiModel !== 'auto' ? params.apiModel : '';
    const cohereModel = explicitModel || (await resolveCohereModelName(key));
    try {
      const text = await runOpenAICompatibleWithTools({
        provider: 'cohere',
        url: 'https://api.cohere.com/compatibility/v1/chat/completions',
        apiKey: key,
        model: cohereModel,
        allowImages: cohereModel.toLowerCase().includes('vision'),
        disableTools: params.disableTools,
        systemInstruction: params.systemInstruction,
        history: params.history,
        toolCtx: params.toolCtx,
        onChunk: params.onChunk,
        signal: params.signal,
      });
      return { fullText: text, providerUsed: `cohere/${cohereModel}` };
    } catch (cohereErr) {
      const msg = cohereErr instanceof Error ? cohereErr.message : String(cohereErr);
      if (explicitModel && /COHERE HTTP (400|404)/i.test(msg)) {
        const autoModel = await resolveCohereModelName(key);
        if (autoModel !== explicitModel) {
          const text = await runOpenAICompatibleWithTools({
            provider: 'cohere',
            url: 'https://api.cohere.com/compatibility/v1/chat/completions',
            apiKey: key,
            model: autoModel,
            allowImages: autoModel.toLowerCase().includes('vision'),
            disableTools: params.disableTools,
            systemInstruction: params.systemInstruction,
            history: params.history,
            toolCtx: params.toolCtx,
            onChunk: params.onChunk,
            signal: params.signal,
          });
          return { fullText: text, providerUsed: `cohere/${autoModel}` };
        }
      }
      throw cohereErr;
    }
  }

  if (provider === 'kash_model') {
    const messages = formatOpenAICompatibleMessages({
      systemInstruction: params.systemInstruction,
      history: params.history,
      allowImages: false,
      mergeConsecutiveRoles: false,
    });
    const out = await streamKashModelCompletion({
      modelVersion: params.apiModel,
      messages,
      onChunk: params.onChunk,
      signal: params.signal,
    });
    return { fullText: out.fullText, providerUsed: out.modelUsed };
  }

  // Gemini provider
  const key = getProviderRawKey('gemini');
  if (!key) {
    throw new Error('O provedor Gemini não está habilitado no servidor no momento.');
  }
  const text = await runGeminiWithTools({
    apiModel: params.apiModel,
    thinkingLevel: params.thinkingLevel,
    systemInstruction: params.systemInstruction,
    history: params.history,
    enableGoogleSearch: params.enableGoogleSearch,
    disableTools: params.disableTools,
    toolCtx: params.toolCtx,
    onChunk: params.onChunk,
    signal: params.signal,
  });
  return { fullText: text, providerUsed: `gemini/${params.apiModel}` };
}

interface FailoverCandidate {
  provider: AiProviderId;
  apiModel: string;
  thinkingLevel?: ThinkingLevel;
  isPrimary?: boolean;
  supportsMultimodal?: boolean;
}

function getModelPersonaDirective(modelCfg: ProviderModelDefinition): string {
  if (modelCfg.tier === 'raciocinio') {
    return `[MODO DE RACIOCÍNIO (${modelCfg.label})]: Planeje com rigor técnico, valide casos extremos e entregue soluções completas, claras e verificadas.`;
  }
  if (modelCfg.tier === 'rapido') {
    return `[MODO ÁGIL (${modelCfg.label})]: Responda de forma direta, precisa e concisa, acionando ferramentas imediatamente quando útil.`;
  }
  return `[MOTOR ATIVO (${modelCfg.label})]: Entregue respostas equilibradas, estruturadas e completas com uso direto das ferramentas quando necessário.`;
}

function buildFailoverPlan(
  modelCfg: ProviderModelDefinition,
  effectiveThinkingLevel?: ThinkingLevel,
  preferMultimodal = false,
  intelligenceMode: IntelligenceMode = 'auto'
): FailoverCandidate[] {
  const candidates: FailoverCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (c: FailoverCandidate) => {
    const key = `${c.provider}:${c.apiModel}:${c.thinkingLevel ?? 'default'}`;
    if (!seenKeys.has(key) && isProviderConfigured(c.provider)) {
      seenKeys.add(key);
      candidates.push(c);
    }
  };

  let primaryThinking = effectiveThinkingLevel;
  if (modelCfg.apiModel === 'gemini-4-hydrogen') {
    if (intelligenceMode === 'fast') {
      primaryThinking = ThinkingLevel.LOW;
    } else if (intelligenceMode === 'reasoning' || intelligenceMode === 'coder' || intelligenceMode === 'agent') {
      primaryThinking =
        modelCfg.thinkingLevel === ThinkingLevel.XHIGH ? ThinkingLevel.XHIGH : ThinkingLevel.HIGH;
    }
  }

  // 1. User-selected primary model (+ sibling Gemini models when primary is Gemini)
  const kashSnap = modelCfg.provider === 'kash_model' ? getKashModelStatusSnapshot() : null;
  const allowKashPrimary =
    modelCfg.provider !== 'kash_model' ||
    Boolean(kashSnap?.available) ||
    (Boolean(kashSnap?.configured) && kashSnap?.lastCheckedAt === null);

  if (allowKashPrimary) {
    pushUnique({
      provider: modelCfg.provider,
      apiModel: modelCfg.apiModel,
      thinkingLevel: primaryThinking,
      isPrimary: true,
      supportsMultimodal: modelCfg.supportsMultimodal,
    });
  }

  if (modelCfg.provider === 'gemini') {
    if (modelCfg.apiModel !== 'gemini-4-hydrogen') {
      pushUnique({
        provider: 'gemini',
        apiModel: 'gemini-4-hydrogen',
        thinkingLevel: ThinkingLevel.LOW,
        supportsMultimodal: true,
      });
    }
    if (modelCfg.apiModel !== 'gemini-3-flash-preview') {
      pushUnique({
        provider: 'gemini',
        apiModel: 'gemini-3-flash-preview',
        supportsMultimodal: true,
      });
    }
    if (modelCfg.apiModel !== 'gemini-3.5-flash-lite') {
      pushUnique({
        provider: 'gemini',
        apiModel: 'gemini-3.5-flash-lite',
        thinkingLevel: ThinkingLevel.MINIMAL,
        supportsMultimodal: true,
      });
    }
  }

  // 2. Interleaved resilient pool across all configured healthy providers
  const providerPool: AiProviderId[] = [
    'gemini',
    'groq',
    'openrouter',
    'cohere',
    'openai',
    'anthropic',
  ];
  const configuredPool = providerPool.filter((p) => isProviderConfigured(p));
  const rotatedPool: AiProviderId[] = [];
  if (configuredPool.length > 0) {
    const startIdx = preferMultimodal ? 0 : fallbackRotationCursor % configuredPool.length;
    for (let offset = 0; offset < configuredPool.length; offset++) {
      rotatedPool.push(configuredPool[(startIdx + offset) % configuredPool.length]);
    }
  }

  const defaultsForProvider = (p: AiProviderId): FailoverCandidate[] => {
    switch (p) {
      case 'gemini':
        return [
          {
            provider: 'gemini',
            apiModel: 'gemini-4-hydrogen',
            thinkingLevel:
              modelCfg.tier === 'raciocinio' ? ThinkingLevel.HIGH : ThinkingLevel.MEDIUM,
            supportsMultimodal: true,
          },
          {
            provider: 'gemini',
            apiModel: 'gemini-3-flash-preview',
            supportsMultimodal: true,
          },
          {
            provider: 'gemini',
            apiModel: 'gemini-3.5-flash-lite',
            thinkingLevel: ThinkingLevel.MINIMAL,
            supportsMultimodal: true,
          },
          {
            provider: 'gemini',
            apiModel: 'gemini-3.1-flash-lite',
            thinkingLevel: ThinkingLevel.MINIMAL,
            supportsMultimodal: true,
          },
        ];
      case 'anthropic':
        return [
          {
            provider: 'anthropic',
            apiModel:
              modelCfg.tier === 'raciocinio' ? 'claude-sonnet-4-6' : 'claude-haiku-4-5',
            supportsMultimodal: true,
          },
        ];
      case 'groq':
        return [{ provider: 'groq', apiModel: 'auto', supportsMultimodal: preferMultimodal }];
      case 'cohere':
        return [{ provider: 'cohere', apiModel: 'auto', supportsMultimodal: false }];
      case 'openrouter':
        return [
          { provider: 'openrouter', apiModel: 'openrouter/free', supportsMultimodal: true },
          { provider: 'openrouter', apiModel: 'google/gemma-4-31b-it:free', supportsMultimodal: true },
          { provider: 'openrouter', apiModel: 'nvidia/nemotron-3.5-lightning:free', supportsMultimodal: false },
        ];
      case 'openai':
        return [{ provider: 'openai', apiModel: 'gpt-4o-mini', supportsMultimodal: true }];
      case 'kash_model':
        return [];
    }
  };

  for (const p of rotatedPool) {
    for (const c of defaultsForProvider(p)) {
      pushUnique(c);
    }
  }

  // 3. Sort by live availability: healthy first (preserving primary first, preferring multimodal when needed)
  const score = (c: FailoverCandidate, idx: number): number => {
    const health = getEffectiveCandidateHealth(c.provider, c.apiModel);
    const multimodalPenalty = preferMultimodal && !c.supportsMultimodal ? 50 : 0;
    if (health.status === 'healthy') {
      return (c.isPrimary ? 0 : 100) + multimodalPenalty + idx;
    }
    if (health.status === 'rate_limited' || health.status === 'error') {
      return 1000 + multimodalPenalty + idx;
    }
    return 2000 + multimodalPenalty + idx;
  };

  return candidates
    .map((c, idx) => ({ c, s: score(c, idx) }))
    .sort((a, b) => a.s - b.s)
    .map((item) => item.c);
}

export async function runUniversalChatWithTools(params: {
  modelCfg: ProviderModelDefinition;
  effectiveThinkingLevel?: ThinkingLevel;
  intelligenceMode?: IntelligenceMode;
  systemInstruction: string;
  history: UniversalHistoryMessage[];
  enableGoogleSearch: boolean;
  disableTools?: boolean;
  toolCtx: KashToolContext;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
}): Promise<{
  fullText: string;
  sources: GroundingSource[];
  images: string[];
  savedFiles: WorkspaceFileRow[];
  providerUsed: string;
  aborted?: boolean;
}> {
  const { modelCfg } = params;
  const personaDirective = getModelPersonaDirective(modelCfg);
  const enrichedSystemInstruction = `${params.systemInstruction}\n\n${personaDirective}`;
  const hasRecentImage =
    params.toolCtx.attachments.some((a) => Boolean(a?.mimeType?.startsWith('image/'))) ||
    params.history
      .slice(-3)
      .some((m) => m.attachments?.some((a) => Boolean(a?.mimeType?.startsWith('image/'))));
  const plan = buildFailoverPlan(
    modelCfg,
    params.effectiveThinkingLevel,
    hasRecentImage,
    params.intelligenceMode || 'auto'
  );

  if (plan.length === 0) {
    throw new Error('Nenhum provedor de IA está disponível no servidor neste momento.');
  }

  let lastError: unknown = null;
  let firstQuotaError: unknown = null;
  let failedOver = false;

  for (let i = 0; i < plan.length; i++) {
    if (params.signal?.aborted) {
      return {
        fullText: '',
        sources: Array.from(params.toolCtx.collectedSources.values()),
        images: params.toolCtx.collectedImages,
        savedFiles: params.toolCtx.collectedSavedFiles,
        providerUsed: `${modelCfg.provider}/${modelCfg.apiModel}`,
        aborted: true,
      };
    }
    const attempt = plan[i];
    if (attempt.provider === 'kash_model') {
      const snapBeforeCall =
        getKashModelStatusSnapshot().lastCheckedAt === null
          ? await probeKashModelHealth(false).then(() => getKashModelStatusSnapshot())
          : getKashModelStatusSnapshot();
      if (!snapBeforeCall.available && i < plan.length - 1) {
        continue;
      }
    }
    let emittedInAttempt = false;
    let attemptText = '';

    if (i > 0 && !failedOver) {
      failedOver = true;
      fallbackRotationCursor = (fallbackRotationCursor + 1) % 6;
    }

    try {
      const out = await executeProviderAttempt({
        provider: attempt.provider,
        apiModel: attempt.apiModel,
        thinkingLevel: attempt.thinkingLevel,
        systemInstruction: enrichedSystemInstruction,
        history: params.history,
        enableGoogleSearch: params.enableGoogleSearch,
        disableTools: params.disableTools,
        toolCtx: params.toolCtx,
        onChunk: (piece) => {
          if (piece) {
            emittedInAttempt = true;
            attemptText += piece;
            params.onChunk(piece);
          }
        },
        signal: params.signal,
      });

      if (params.signal?.aborted) {
        return {
          fullText: out.fullText || attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: out.providerUsed,
          aborted: true,
        };
      }

      const hasOutput =
        Boolean((out.fullText || attemptText).trim()) ||
        params.toolCtx.collectedImages.length > 0 ||
        params.toolCtx.collectedSavedFiles.length > 0;

      if (hasOutput) {
        const resolvedActualModel = out.providerUsed.includes('/')
          ? out.providerUsed.slice(out.providerUsed.indexOf('/') + 1)
          : attempt.apiModel;
        recordProviderSuccess(attempt.provider, resolvedActualModel);
        return {
          fullText: out.fullText || attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: out.providerUsed,
          aborted: false,
        };
      }

      const emptyErr = new Error(
        `${attempt.provider.toUpperCase()} retornou resposta vazia (${attempt.apiModel}).`
      );
      lastError = emptyErr;
      recordProviderFailure(attempt.provider, emptyErr, attempt.apiModel);
    } catch (err) {
      if (params.signal?.aborted) {
        return {
          fullText: attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: `${attempt.provider}/${attempt.apiModel}`,
          aborted: true,
        };
      }
      const errWithMeta = err as Error & { failedModel?: string };
      const failedModelLabel = errWithMeta?.failedModel || attempt.apiModel;
      if (attempt.provider !== 'groq') {
        recordProviderFailure(attempt.provider, err, failedModelLabel);
      }
      if (!firstQuotaError && isQuotaGeminiError(err)) {
        firstQuotaError = err;
      }
      lastError = err;
      if (
        params.toolCtx.collectedSavedFiles.length > 0 ||
        params.toolCtx.collectedImages.length > 0
      ) {
        return {
          fullText: attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: `${attempt.provider}/${attempt.apiModel}`,
          aborted: false,
        };
      }
      if (emittedInAttempt) {
        throw err;
      }
      console.info(
        `[AI Failover] ${attempt.provider}/${failedModelLabel} indisponível (${
          err instanceof Error ? err.message.slice(0, 140) : String(err)
        }); alternando para próximo modelo disponível...`
      );
    }
  }

  const effectiveErr =
    firstQuotaError && isTransientGeminiError(lastError) ? firstQuotaError : lastError;
  if (effectiveErr) {
    throw effectiveErr;
  }

  return {
    fullText: '',
    sources: Array.from(params.toolCtx.collectedSources.values()),
    images: params.toolCtx.collectedImages,
    savedFiles: params.toolCtx.collectedSavedFiles,
    providerUsed: `${modelCfg.provider}/${modelCfg.apiModel}`,
  };
}

function apiKeySafe(key: string): string {
  return key.trim();
}

export async function runGeminiStudioStructuredApp(params: {
  apiModel: string;
  thinkingLevel?: ThinkingLevel;
  systemInstruction: string;
  userPrompt: string;
  onProgress?: (charsGenerated: number, accumulatedText?: string) => void;
  signal?: AbortSignal;
}): Promise<{ fullText: string; modelUsed: string }> {
  const pickThinkingForGemini = (
    modelName: string,
    requested?: ThinkingLevel
  ): ThinkingLevel | undefined => {
    if (modelName.startsWith('gemma-')) return undefined;
    if (!modelName.startsWith('gemini-4') && modelName !== 'gemini-3.5-flash-lite' && modelName !== 'gemini-3.1-flash-lite') {
      return undefined;
    }
    if (modelName === 'gemini-3.5-flash-lite' || modelName === 'gemini-3.1-flash-lite') return ThinkingLevel.LOW;
    if (requested === ThinkingLevel.HIGH || requested === ThinkingLevel.XHIGH) {
      return ThinkingLevel.HIGH;
    }
    if (requested === ThinkingLevel.MEDIUM) return ThinkingLevel.MEDIUM;
    return ThinkingLevel.LOW;
  };

  const primaryModel =
    params.apiModel.startsWith('gemini-') || params.apiModel.startsWith('gemma-')
      ? params.apiModel
      : 'gemini-4-hydrogen';

  const attempts: Array<{ apiModel: string; thinkingLevel?: ThinkingLevel }> = [
    {
      apiModel: primaryModel,
      thinkingLevel: pickThinkingForGemini(primaryModel, params.thinkingLevel),
    },
    ...(primaryModel !== 'gemini-4-hydrogen'
      ? [{ apiModel: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.MEDIUM }]
      : []),
    ...(primaryModel !== 'gemini-3-flash-preview'
      ? [{ apiModel: 'gemini-3-flash-preview' }]
      : []),
    ...(primaryModel !== 'gemini-3.5-flash-lite'
      ? [{ apiModel: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL }]
      : []),
  ];

  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (params.signal?.aborted) break;
    let accumulated = '';
    const attemptCtrl = new AbortController();
    const onParentAbort = () => attemptCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) attemptCtrl.abort(params.signal.reason);
      else params.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(
      attemptCtrl,
      `GEMINI STUDIO (${attempt.apiModel})`,
      45000,
      60000
    );

    try {
      const stream = await withRetry(
        () =>
          v1BetaAi.models.generateContentStream({
            model: attempt.apiModel,
            contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
            config: {
              abortSignal: attemptCtrl.signal,
              systemInstruction: params.systemInstruction,
              ...(attempt.thinkingLevel
                ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  projectName: {
                    type: Type.STRING,
                    description: 'Nome curto do aplicativo em português ou inglês.',
                  },
                  summary: {
                    type: Type.STRING,
                    description: 'Resumo objetivo em português do que foi criado ou atualizado.',
                  },
                  entryFile: {
                    type: Type.STRING,
                    description: 'Arquivo principal de entrada, ex: index.html ou index.ts.',
                  },
                  files: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        path: {
                          type: Type.STRING,
                          description: 'Nome do arquivo, ex: index.html, styles.css, app.js, App.jsx.',
                        },
                        content: {
                          type: Type.STRING,
                          description: 'Conteúdo completo, limpo e funcional do arquivo.',
                        },
                      },
                      required: ['path', 'content'],
                    },
                  },
                },
                required: ['projectName', 'summary', 'entryFile', 'files'],
              },
            },
          }),
        2,
        attemptCtrl.signal
      );

      for await (const chunk of stream) {
        watchdog.touch();
        if (params.signal?.aborted || attemptCtrl.signal.aborted) break;
        if (chunk.text) {
          accumulated += chunk.text;
          params.onProgress?.(accumulated.length, accumulated);
        }
      }

      if (accumulated.trim()) {
        recordProviderSuccess('gemini', attempt.apiModel);
        return {
          fullText: accumulated,
          modelUsed: `gemini/${attempt.apiModel}`,
        };
      }
    } catch (err) {
      if (params.signal?.aborted) throw err;
      recordProviderFailure('gemini', err, attempt.apiModel);
      lastError = err;
      if (accumulated.trim().length > 300) {
        // Return partial structured JSON so extractPartialJsonFiles can recover files if stream ended abruptly
        return {
          fullText: accumulated,
          modelUsed: `gemini/${attempt.apiModel}`,
        };
      }
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError || new Error('Não foi possível gerar o aplicativo via Gemini.');
}

export type { ToolEventPayload };
