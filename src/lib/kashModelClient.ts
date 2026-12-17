import fs from 'node:fs';
import path from 'node:path';

export type KashModelRuntimeStatus =
  | 'not_configured'
  | 'online'
  | 'hibernating'
  | 'offline'
  | 'auth_error';

export interface KashModelRegistryRun {
  run_id: string;
  version: string;
  base_model: string;
  method?: string;
  created_at?: string;
  status?: string;
  metrics?: {
    train_loss?: number;
    eval_loss?: number;
    global_step?: number;
  };
  evaluation?: {
    evaluated_at?: string;
    passed_cases?: number;
    total_cases?: number;
    overall_score?: number;
    avg_latency_ms?: number;
    dimension_scores?: Record<string, number>;
  };
}

export interface KashModelStatusSnapshot {
  officialName: 'KASH Model';
  baseModel: string;
  activeVersion: string;
  configured: boolean;
  endpointConfigured: boolean;
  endpointOrigin: string;
  status: KashModelRuntimeStatus;
  available: boolean;
  latencyMs: number | null;
  lastCheckedAt: number | null;
  lastError: string;
  originDisclosure: string;
  note: string;
  baselineEvaluation: Record<string, unknown> | null;
  registeredRuns: KashModelRegistryRun[];
}

const KASH_MODEL_DIR = path.resolve(process.cwd(), 'kash-model');
const SPEC_FILE = path.join(KASH_MODEL_DIR, 'configs', 'model_spec.json');
const ACTIVE_RELEASE_FILE = path.join(KASH_MODEL_DIR, 'configs', 'active_release.json');
const REGISTRY_FILE = path.join(KASH_MODEL_DIR, 'experiments', 'registry.json');

function safeReadJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getKashModelEndpointRaw(): string {
  const raw = (process.env.KASH_MODEL_ENDPOINT || '').trim();
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

export function getKashModelApiKey(): string {
  return (process.env.KASH_MODEL_API_KEY || '')
    .trim()
    .replace(/^['"`]+|['"`]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function getKashModelMetadataFromDisk() {
  const spec = safeReadJson<{
    model_name?: string;
    version?: string;
    origin_disclosure?: string;
    base_model?: { repo_id?: string };
  }>(SPEC_FILE, {});

  const release = safeReadJson<{
    active_version?: string | null;
    status?: string;
    origin_disclosure?: string;
  }>(ACTIVE_RELEASE_FILE, {});

  const registry = safeReadJson<{
    base_model?: string;
    active_version?: string | null;
    baseline_reference?: Record<string, unknown>;
    runs?: KashModelRegistryRun[];
  }>(REGISTRY_FILE, {});

  const envVersion = (process.env.KASH_MODEL_VERSION || '').trim();
  const activeVersion =
    envVersion ||
    release.active_version ||
    registry.active_version ||
    spec.version ||
    'kash-model-v0.1.0';

  const baseModel = spec.base_model?.repo_id || registry.base_model || 'Qwen/Qwen3-4B';
  const originDisclosure =
    spec.origin_disclosure ||
    release.origin_disclosure ||
    `Adaptado via QLoRA (4-bit NF4) sobre os pesos abertos de ${baseModel}. Não é treinado do zero.`;

  return {
    officialName: 'KASH Model' as const,
    baseModel,
    activeVersion,
    originDisclosure,
    baselineEvaluation: registry.baseline_reference || null,
    registeredRuns: Array.isArray(registry.runs) ? registry.runs : [],
  };
}

function sanitizeEndpointOrigin(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin;
  } catch {
    return '';
  }
}

interface ProbeCacheState {
  endpoint: string;
  checkedAt: number;
  status: KashModelRuntimeStatus;
  latencyMs: number | null;
  lastError: string;
}

const PROBE_TTL_MS = 45_000;
let probeCache: ProbeCacheState = {
  endpoint: '',
  checkedAt: 0,
  status: 'not_configured',
  latencyMs: null,
  lastError: '',
};
let probeInFlight: Promise<ProbeCacheState> | null = null;

export async function probeKashModelHealth(force = false): Promise<ProbeCacheState> {
  const endpoint = getKashModelEndpointRaw();
  if (!endpoint) {
    probeCache = {
      endpoint: '',
      checkedAt: Date.now(),
      status: 'not_configured',
      latencyMs: null,
      lastError: '',
    };
    return probeCache;
  }

  const now = Date.now();
  if (
    !force &&
    probeCache.endpoint === endpoint &&
    now - probeCache.checkedAt < PROBE_TTL_MS
  ) {
    return probeCache;
  }

  if (probeInFlight && !force) {
    return probeInFlight;
  }

  const runProbe = async (): Promise<ProbeCacheState> => {
    const apiKey = getKashModelApiKey();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const started = Date.now();
    const tryUrls = [`${endpoint}/health`, `${endpoint}/v1/models`];
    let finalStatus: KashModelRuntimeStatus = 'offline';
    let lastErr = '';

    for (const url of tryUrls) {
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) {
          finalStatus = 'online';
          lastErr = '';
          break;
        }
        if (res.status === 401 || res.status === 403) {
          finalStatus = 'auth_error';
          lastErr = `HTTP ${res.status} ao autenticar no servidor KASH Model.`;
          break;
        }
        if (res.status === 502 || res.status === 503 || res.status === 504) {
          finalStatus = 'hibernating';
          lastErr = `Servidor KASH Model hibernando ou inicializando (HTTP ${res.status}).`;
          break;
        }
        if (res.status === 404 && url.endsWith('/health')) {
          continue;
        }
        finalStatus = 'offline';
        lastErr = `HTTP ${res.status} em ${url}`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTimeout = /timeout|abort/i.test(msg);
        finalStatus = isTimeout ? 'hibernating' : 'offline';
        lastErr = msg.slice(0, 180);
      }
    }

    probeCache = {
      endpoint,
      checkedAt: Date.now(),
      status: finalStatus,
      latencyMs: Date.now() - started,
      lastError: lastErr,
    };
    return probeCache;
  };

  probeInFlight = runProbe().finally(() => {
    probeInFlight = null;
  });
  return probeInFlight;
}

export function triggerKashModelHealthProbe(): void {
  const endpoint = getKashModelEndpointRaw();
  if (!endpoint) return;
  if (
    !probeInFlight &&
    (probeCache.endpoint !== endpoint || Date.now() - probeCache.checkedAt >= PROBE_TTL_MS)
  ) {
    void probeKashModelHealth(false).catch(() => undefined);
  }
}

export function getKashModelStatusSnapshot(): KashModelStatusSnapshot {
  const meta = getKashModelMetadataFromDisk();
  const endpoint = getKashModelEndpointRaw();

  if (!endpoint) {
    return {
      ...meta,
      configured: false,
      endpointConfigured: false,
      endpointOrigin: '',
      status: 'not_configured',
      available: false,
      latencyMs: null,
      lastCheckedAt: null,
      lastError: '',
      note: 'Configure KASH_MODEL_ENDPOINT após executar o treinamento QLoRA na nuvem gratuita (Fase 6) para ativar inferência ao vivo.',
    };
  }

  triggerKashModelHealthProbe();

  const effectiveStatus: KashModelRuntimeStatus =
    probeCache.endpoint === endpoint && probeCache.checkedAt > 0
      ? probeCache.status
      : 'hibernating';

  const note =
    effectiveStatus === 'online'
      ? `Servidor KASH Model ativo (${meta.activeVersion}).`
      : effectiveStatus === 'hibernating'
      ? 'Endpoint configurado, mas o host gratuito está hibernando, desligado ou inicializando.'
      : effectiveStatus === 'auth_error'
      ? 'Falha de autenticação com KASH_MODEL_API_KEY.'
      : 'Endpoint configurado, porém inacessível no momento.';

  return {
    ...meta,
    configured: true,
    endpointConfigured: true,
    endpointOrigin: sanitizeEndpointOrigin(endpoint),
    status: effectiveStatus,
    available: effectiveStatus === 'online',
    latencyMs: probeCache.endpoint === endpoint ? probeCache.latencyMs : null,
    lastCheckedAt: probeCache.endpoint === endpoint && probeCache.checkedAt > 0 ? probeCache.checkedAt : null,
    lastError: probeCache.endpoint === endpoint ? probeCache.lastError : '',
    note,
  };
}

export async function streamKashModelCompletion(params: {
  modelVersion?: string;
  messages: Array<Record<string, unknown>>;
  temperature?: number;
  maxTokens?: number;
  onChunk: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<{ fullText: string; modelUsed: string }> {
  const endpoint = getKashModelEndpointRaw();
  if (!endpoint) {
    throw new Error('KASH_MODEL não está configurado (KASH_MODEL_ENDPOINT vazio).');
  }

  const meta = getKashModelMetadataFromDisk();
  const targetModel = params.modelVersion || meta.activeVersion || 'kash-model-v0.1.0';
  const apiKey = getKashModelApiKey();
  const url = endpoint.endsWith('/v1/chat/completions')
    ? endpoint
    : `${endpoint}/v1/chat/completions`;

  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) ctrl.abort(params.signal.reason);
    else params.signal.addEventListener('abort', onParentAbort, { once: true });
  }

  let watchdog: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    ctrl.abort(new Error('KASH_MODEL timeout de conexão (servidor gratuito possivelmente hibernando).'));
  }, 20_000);

  const touchWatchdog = () => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      ctrl.abort(new Error('KASH_MODEL sem resposta de tokens há 35s.'));
    }, 35_000);
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: targetModel,
        messages: params.messages,
        stream: true,
        temperature: params.temperature ?? 0.5,
        max_tokens: params.maxTokens ?? 1536,
      }),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const statusMsg =
        res.status === 502 || res.status === 503 || res.status === 504
          ? `KASH_MODEL HTTP ${res.status}: Servidor gratuito hibernando ou indisponível no momento.`
          : `KASH_MODEL HTTP ${res.status}: ${errBody.slice(0, 240)}`;
      probeCache = {
        endpoint,
        checkedAt: Date.now(),
        status: res.status === 401 || res.status === 403 ? 'auth_error' : res.status >= 500 ? 'hibernating' : 'offline',
        latencyMs: null,
        lastError: statusMsg,
      };
      throw new Error(statusMsg);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    // Handle both SSE streaming and standard JSON completion endpoints gracefully
    if (!contentType.includes('text/event-stream')) {
      const json = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content || '';
      if (text) params.onChunk(text);
      probeCache = { endpoint, checkedAt: Date.now(), status: 'online', latencyMs: 0, lastError: '' };
      return {
        fullText: text,
        modelUsed: `kash_model/${json.model || targetModel}`,
      };
    }

    if (!res.body) {
      throw new Error('KASH_MODEL retornou stream vazio.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let resolvedVersion = targetModel;

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) return;
      const bodyStr = line.slice(5).trim();
      if (!bodyStr || bodyStr === '[DONE]') return;
      try {
        const parsed = JSON.parse(bodyStr) as {
          model?: string;
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
          error?: { message?: string };
        };
        if (parsed.error?.message) {
          throw new Error(`KASH_MODEL ERROR: ${parsed.error.message}`);
        }
        if (parsed.model) resolvedVersion = parsed.model;
        const delta =
          parsed.choices?.[0]?.delta?.content ??
          parsed.choices?.[0]?.message?.content ??
          '';
        if (delta) {
          fullText += delta;
          params.onChunk(delta);
        }
      } catch (err) {
        if (err instanceof SyntaxError) return;
        throw err;
      }
    };

    try {
      while (true) {
        if (ctrl.signal.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;
        touchWatchdog();
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const l of lines) processLine(l);
      }
      if (buffer.trim() && !ctrl.signal.aborted) processLine(buffer);
    } finally {
      void reader.cancel().catch(() => undefined);
    }

    probeCache = { endpoint, checkedAt: Date.now(), status: 'online', latencyMs: 0, lastError: '' };
    return {
      fullText,
      modelUsed: `kash_model/${resolvedVersion}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!params.signal?.aborted) {
      probeCache = {
        endpoint,
        checkedAt: Date.now(),
        status: /timeout|503|502|504|econnrefused|fetch/i.test(msg) ? 'hibernating' : 'offline',
        latencyMs: null,
        lastError: msg.slice(0, 180),
      };
    }
    throw err;
  } finally {
    if (watchdog) clearTimeout(watchdog);
    params.signal?.removeEventListener('abort', onParentAbort);
  }
}
