import { auth } from './firebase.ts';
import type {
  ChatMessage,
  Conversation,
  IntelligenceMode,
  KashPlatformOverview,
  KashToolDescriptor,
  MemoryItem,
  MessageAttachment,
  StorageSummary,
  SystemCapabilitiesStatus,
  ToolEvent,
  ToolId,
  WorkspaceFile,
} from '../types/kash.ts';

declare global {
  interface Window {
    __KASH_API_ORIGIN__?: string;
    __KASH_NATIVE_APP__?: boolean;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

const NATIVE_API_ORIGIN_KEY = 'kash_native_api_origin';
const NATIVE_SESSION_TOKEN_KEY = 'kash_native_session_token';
const WEB_SESSION_TOKEN_KEY = 'kash_web_session_token';

function sanitizeOrigin(raw?: string | null): string {
  if (!raw || !raw.trim()) return '';
  try {
    const trimmed = raw.trim();
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

export function isNativeMobileShell(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.__KASH_NATIVE_APP__ === true) return true;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  const proto = window.location.protocol;
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') return true;
  return Boolean(window.__KASH_API_ORIGIN__);
}

export function isInAppWebViewBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line|TikTok|BytedanceWebview|; wv\)/i.test(ua);
}

export function getApiOrigin(): string {
  if (typeof window === 'undefined') return '';
  if (isNativeMobileShell()) {
    try {
      const saved = sanitizeOrigin(window.localStorage.getItem(NATIVE_API_ORIGIN_KEY));
      if (saved) return saved;
    } catch {
      // ignore storage read errors
    }
  }
  return sanitizeOrigin(window.__KASH_API_ORIGIN__);
}

export function setNativeApiOrigin(rawUrl: string | null): string {
  if (typeof window === 'undefined') return '';
  const clean = sanitizeOrigin(rawUrl);
  try {
    if (clean) {
      window.localStorage.setItem(NATIVE_API_ORIGIN_KEY, clean);
    } else {
      window.localStorage.removeItem(NATIVE_API_ORIGIN_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const base = getApiOrigin();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

let memorySessionToken: string | null = null;

function getSessionStorageKey(): string {
  return isNativeMobileShell() ? NATIVE_SESSION_TOKEN_KEY : WEB_SESSION_TOKEN_KEY;
}

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
  if (typeof window !== 'undefined') {
    try {
      const key = getSessionStorageKey();
      if (token) {
        window.localStorage.setItem(key, token);
      } else {
        window.localStorage.removeItem(NATIVE_SESSION_TOKEN_KEY);
        window.localStorage.removeItem(WEB_SESSION_TOKEN_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
}

export function getSessionToken(): string | null {
  if (memorySessionToken) return memorySessionToken;
  if (typeof window !== 'undefined') {
    try {
      const saved =
        window.localStorage.getItem(getSessionStorageKey()) ||
        window.localStorage.getItem(WEB_SESSION_TOKEN_KEY);
      if (saved) {
        memorySessionToken = saved;
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

export type ApiErrorCode =
  | 'MODEL_QUOTA_EXCEEDED'
  | 'PLAN_LIMIT_REACHED'
  | 'FEATURE_LOCKED'
  | 'RATE_LIMITED'
  | 'AUTH_ERROR'
  | 'SERVER_HTML'
  | 'API_ERROR';

export interface ApiErrorDetails {
  status: number;
  code: ApiErrorCode;
  isQuotaOrLimit: boolean;
  upgradeRequired: boolean;
  requiredPlan?: string;
  retryAfterSeconds?: number;
  userTitle: string;
  userMessage: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly isQuotaOrLimit: boolean;
  readonly upgradeRequired: boolean;
  readonly requiredPlan?: string;
  readonly retryAfterSeconds?: number;
  readonly userTitle: string;
  readonly userMessage: string;

  constructor(details: ApiErrorDetails) {
    super(details.userMessage);
    this.name = 'ApiRequestError';
    this.status = details.status;
    this.code = details.code;
    this.isQuotaOrLimit = details.isQuotaOrLimit;
    this.upgradeRequired = details.upgradeRequired;
    this.requiredPlan = details.requiredPlan;
    this.retryAfterSeconds = details.retryAfterSeconds;
    this.userTitle = details.userTitle;
    this.userMessage = details.userMessage;
  }
}

export const API_FEEDBACK_EVENT = 'kash:api-feedback';

function sanitizeErrorText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/\b(AIza[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,}|gsk_[0-9A-Za-z_-]{16,})\b/g, '[chave oculta]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function extractRetrySeconds(rawMessage: string, retryAfterHeader?: string | null): number | undefined {
  if (retryAfterHeader) {
    const num = Number(retryAfterHeader);
    if (Number.isFinite(num) && num > 0 && num <= 86400) {
      return Math.ceil(num);
    }
  }
  const match = rawMessage.match(/(?:retry\s*(?:in|after)?|aguarde|em)\s*~?(\d{1,4})\s*(?:s|seg|segundos?)/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0 && secs <= 86400) {
      return secs;
    }
  }
  return undefined;
}

export function classifyApiError(params: {
  status: number;
  rawMessage?: string;
  upgradeRequired?: boolean;
  requiredPlan?: string;
  retryAfterHeader?: string | null;
  retryAfterSeconds?: number;
  isHtml?: boolean;
}): ApiRequestError {
  const { status, isHtml } = params;
  const cleanMsg = sanitizeErrorText(params.rawMessage);
  const lower = cleanMsg.toLowerCase();
  const retryAfterSeconds =
    params.retryAfterSeconds ?? extractRetrySeconds(cleanMsg, params.retryAfterHeader);

  const isPlanQuotaMessage =
    /cota|limite di[aá]ri|limite mensal|plano\b|upgrade|kash (pro|ultra|premium)|atingid[ao]|esgotad[ao]/i.test(
      cleanMsg
    );

  const isModelQuotaOrRate =
    status === 429 ||
    /resource_exhausted|quota|rate[-_\s]?limit|too many requests|capacity exceeded|overloaded|\b429\b|muitas requisi[çc][õo]es|limite de requisi/i.test(
      lower
    );

  if (params.upgradeRequired || (status === 403 && isPlanQuotaMessage)) {
    const isQuotaExceeded = status === 429 || /cota|limite|atingid|esgotad/i.test(lower);
    const code: ApiErrorCode = isQuotaExceeded ? 'PLAN_LIMIT_REACHED' : 'FEATURE_LOCKED';
    return new ApiRequestError({
      status,
      code,
      isQuotaOrLimit: true,
      upgradeRequired: true,
      requiredPlan: params.requiredPlan,
      retryAfterSeconds,
      userTitle: isQuotaExceeded ? 'Limite do plano atingido' : 'Recurso disponível em plano superior',
      userMessage:
        cleanMsg ||
        'Você atingiu o limite disponível no seu plano atual. Faça upgrade para liberar mais usos.',
    });
  }

  if (isModelQuotaOrRate) {
    if (isPlanQuotaMessage && !/resource_exhausted|google|gemini|openai|anthropic|groq|cohere/i.test(lower)) {
      return new ApiRequestError({
        status: status || 429,
        code: 'PLAN_LIMIT_REACHED',
        isQuotaOrLimit: true,
        upgradeRequired: true,
        requiredPlan: params.requiredPlan,
        retryAfterSeconds,
        userTitle: 'Limite de uso do plano atingido',
        userMessage:
          cleanMsg ||
          'Sua cota diária ou mensal foi atingida. Aguarde a renovação ou conheça os planos superiores.',
      });
    }

    const waitHint = retryAfterSeconds ? ` (tente novamente em ~${retryAfterSeconds}s)` : '';
    const isImageQuota = /imagen|image|imagem|imagens/i.test(lower);
    return new ApiRequestError({
      status: status || 429,
      code: 'MODEL_QUOTA_EXCEEDED',
      isQuotaOrLimit: true,
      upgradeRequired: Boolean(params.upgradeRequired),
      requiredPlan: params.requiredPlan,
      retryAfterSeconds,
      userTitle: isImageQuota
        ? 'Limite de geração de imagens atingido'
        : 'Limite de requisições do modelo atingido',
      userMessage:
        cleanMsg ||
        `O modelo atingiu o limite temporário de requisições${waitHint}. Tente novamente em instantes ou selecione outro modelo.`,
    });
  }

  if (status === 401) {
    return new ApiRequestError({
      status,
      code: 'AUTH_ERROR',
      isQuotaOrLimit: false,
      upgradeRequired: false,
      userTitle: 'Sessão expirada',
      userMessage: cleanMsg || 'Sua sessão expirou. Entre novamente para continuar.',
    });
  }

  if (isHtml) {
    return new ApiRequestError({
      status,
      code: 'SERVER_HTML',
      isQuotaOrLimit: false,
      upgradeRequired: false,
      userTitle: 'Resposta inesperada do servidor',
      userMessage:
        cleanMsg ||
        `O servidor demorou para responder ou retornou erro inesperado (${status || 502}). Tente novamente.`,
    });
  }

  return new ApiRequestError({
    status,
    code: 'API_ERROR',
    isQuotaOrLimit: false,
    upgradeRequired: Boolean(params.upgradeRequired),
    requiredPlan: params.requiredPlan,
    userTitle: 'Não foi possível concluir a ação',
    userMessage: cleanMsg || `Erro na requisição (${status || 500}).`,
  });
}

export function emitApiFeedback(err: ApiRequestError): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ApiErrorDetails>(API_FEEDBACK_EVENT, {
      detail: {
        status: err.status,
        code: err.code,
        isQuotaOrLimit: err.isQuotaOrLimit,
        upgradeRequired: err.upgradeRequired,
        requiredPlan: err.requiredPlan,
        retryAfterSeconds: err.retryAfterSeconds,
        userTitle: err.userTitle,
        userMessage: err.userMessage,
      },
    })
  );
}

export interface ApiFetchOptions extends RequestInit {
  silentQuotaToast?: boolean;
  notifyOnAnyError?: boolean;
  timeoutMs?: number;
  deduplicate?: boolean;
}

interface ParsedErrorEnvelope {
  error?: string;
  upgradeRequired?: boolean;
  requiredPlan?: string;
  retryAfterSeconds?: number;
}

async function safeParseResponse<T>(response: Response): Promise<{
  data: Partial<T> & ParsedErrorEnvelope;
  isHtml: boolean;
}> {
  const raw = await response.text().catch(() => '');
  const trimmed = raw.trim();
  if (!trimmed) {
    return { data: {}, isHtml: false };
  }
  if (trimmed.startsWith('<')) {
    return { data: {}, isHtml: true };
  }
  try {
    return {
      data: JSON.parse(trimmed) as Partial<T> & ParsedErrorEnvelope,
      isHtml: false,
    };
  } catch {
    return { data: {}, isHtml: false };
  }
}

export async function authPost<T>(url: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(resolveApiUrl(url), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      'Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.'
    );
  }

  const { data, isHtml } = await safeParseResponse<T>(response);
  if (!response.ok) {
    throw new Error(
      data.error ||
        (isHtml
          ? `O servidor retornou uma resposta inesperada (${response.status}). Tente novamente.`
          : `Erro na autenticação (${response.status})`)
    );
  }
  if (isHtml) {
    throw new Error('Resposta inválida do servidor durante autenticação. Tente novamente.');
  }
  return data as T;
}

export async function checkBackendHealth(timeoutMs = 3500): Promise<{
  ok: boolean;
  blockedByProxy: boolean;
}> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const response = await fetch(resolveApiUrl('/api/health'), {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const { data, isHtml } = await safeParseResponse<{ ok?: boolean; service?: string }>(response);
    if (isHtml) {
      return { ok: false, blockedByProxy: true };
    }
    return {
      ok: Boolean(response.ok && data?.ok === true && data?.service === 'kash-ia'),
      blockedByProxy: false,
    };
  } catch {
    return { ok: false, blockedByProxy: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function restoreSession<U>(): Promise<{ token: string; user: U } | null> {
  const existingToken = getSessionToken();
  const delays = [0, 450, 1100];
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    try {
      const headers: Record<string, string> = {};
      if (existingToken) {
        headers.Authorization = `Bearer ${existingToken}`;
      }
      const response = await fetch(resolveApiUrl('/api/auth/session'), {
        method: 'GET',
        credentials: 'include',
        headers,
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        continue;
      }
      if (!response.ok) return null;
      const { data, isHtml } = await safeParseResponse<{
        authenticated?: boolean;
        token?: string;
        user?: U;
      }>(response);
      if (isHtml) {
        // Might be transient cold-start proxy HTML; retry once
        continue;
      }
      if (data?.authenticated && data.token && data.user) {
        return { token: data.token, user: data.user };
      }
      if (existingToken && data?.authenticated === false) {
        setSessionToken(null);
      }
      return null;
    } catch {
      // retry transient network/timeout errors during container wake-up
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function logoutSession(): Promise<void> {
  setSessionToken(null);
  try {
    await fetch(resolveApiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'KashApp',
      },
    });
  } catch {
    // Ignore network errors during logout
  }
}

async function getBearerToken(): Promise<string> {
  const sessionToken = getSessionToken();
  if (sessionToken) {
    return sessionToken;
  }
  const user = auth.currentUser;
  if (!user) {
    throw new ApiRequestError({
      status: 401,
      code: 'AUTH_ERROR',
      isQuotaOrLimit: false,
      upgradeRequired: false,
      userTitle: 'Sessão não autenticada',
      userMessage: 'Entre novamente para continuar.',
    });
  }
  return user.getIdToken();
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshBearerToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const existingToken = getSessionToken();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const headers: Record<string, string> = {};
        if (existingToken) headers.Authorization = `Bearer ${existingToken}`;
        const res = await fetch(resolveApiUrl('/api/auth/session'), {
          method: 'GET',
          credentials: 'include',
          headers,
          cache: 'no-store',
          signal: ctrl.signal,
        });
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            authenticated?: boolean;
            token?: string;
          };
          if (data.authenticated && data.token) {
            setSessionToken(data.token);
            return data.token;
          }
        }
      } finally {
        clearTimeout(timer);
      }

      const user = auth.currentUser;
      if (user) {
        try {
          const freshIdToken = await user.getIdToken(true);
          if (freshIdToken) return freshIdToken;
        } catch {
          // ignore firebase token refresh error
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function resolveDefaultTimeoutMs(url: string, explicitTimeoutMs?: number): number {
  if (typeof explicitTimeoutMs === 'number' && explicitTimeoutMs > 0) {
    return explicitTimeoutMs;
  }
  if (/\/api\/(edits|studio|images|canvas|agents)\//i.test(url)) {
    return 210_000;
  }
  return 45_000;
}

export function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `req_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function waitAbortableMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    const err = new Error('Requisição cancelada.');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Requisição cancelada.');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function createComposedTimeoutSignal(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort(new Error(`Timeout de ${Math.round(timeoutMs / 1000)}s atingido`));
  }, timeoutMs);
  const onParentAbort = () => ctrl.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) ctrl.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

const inFlightGetRequests = new Map<string, Promise<unknown>>();

export async function apiFetch<T>(
  url: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const {
    silentQuotaToast,
    notifyOnAnyError,
    timeoutMs: explicitTimeoutMs,
    deduplicate = true,
    ...fetchOptions
  } = options;
  const timeoutMs = resolveDefaultTimeoutMs(url, explicitTimeoutMs);
  const method = (fetchOptions.method || 'GET').toUpperCase();

  // Deduplicate concurrent identical GETs when caller does not supply a custom AbortSignal
  if (method === 'GET' && deduplicate && !fetchOptions.signal) {
    const existing = inFlightGetRequests.get(url);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execPromise = (async (): Promise<T> => {
    const token = await getBearerToken();
    const requestId = generateRequestId();
    const headers = new Headers(fetchOptions.headers);
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('X-Request-Id', requestId);
    if (fetchOptions.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const callerSignal = fetchOptions.signal ?? undefined;
    const canRetry = (method === 'GET' || method === 'HEAD') && !callerSignal?.aborted;
    const maxAttempts = canRetry ? 3 : 1;

    let response: Response | null = null;
    let lastNetworkErr: unknown = null;
    let lastTimedOut = false;
    let refreshed401Once = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (callerSignal?.aborted) {
        lastNetworkErr = Object.assign(new Error('Requisição cancelada.'), { name: 'AbortError' });
        break;
      }

      const composed = createComposedTimeoutSignal(callerSignal, timeoutMs);
      try {
        const res = await fetch(resolveApiUrl(url), {
          ...fetchOptions,
          credentials: fetchOptions.credentials ?? 'include',
          headers,
          signal: composed.signal,
        });
        if (res.status === 401 && !refreshed401Once && !callerSignal?.aborted) {
          refreshed401Once = true;
          const freshToken = await refreshBearerToken();
          if (freshToken) {
            headers.set('Authorization', `Bearer ${freshToken}`);
            const retryRes = await fetch(resolveApiUrl(url), {
              ...fetchOptions,
              credentials: fetchOptions.credentials ?? 'include',
              headers,
              signal: composed.signal,
            });
            response = retryRes;
            break;
          }
        }
        if (
          canRetry &&
          (res.status === 502 || res.status === 503 || res.status === 504) &&
          attempt < maxAttempts - 1
        ) {
          const expDelay = Math.min(4000, 400 * 2 ** attempt) + Math.floor(Math.random() * 180);
          await waitAbortableMs(expDelay, callerSignal);
          continue;
        }
        response = res;
        break;
      } catch (networkErr) {
        lastNetworkErr = networkErr;
        lastTimedOut = composed.didTimeout();
        const isCallerAborted = Boolean(callerSignal?.aborted);
        if (isCallerAborted || attempt >= maxAttempts - 1) {
          break;
        }
        const expDelay = Math.min(4000, 400 * 2 ** attempt) + Math.floor(Math.random() * 180);
        await waitAbortableMs(expDelay, callerSignal).catch(() => undefined);
      } finally {
        composed.cleanup();
      }
    }

    if (!response) {
      const isAborted =
        Boolean(fetchOptions.signal?.aborted) ||
        (!lastTimedOut && lastNetworkErr instanceof Error && lastNetworkErr.name === 'AbortError');
      const err = new ApiRequestError({
        status: lastTimedOut ? 504 : 0,
        code: 'API_ERROR',
        isQuotaOrLimit: false,
        upgradeRequired: false,
        userTitle: isAborted ? 'Cancelada' : lastTimedOut ? 'Tempo limite excedido' : 'Falha de conexão',
        userMessage: isAborted
          ? 'Requisição cancelada.'
          : lastTimedOut
          ? 'O servidor demorou para responder. Tente novamente em instantes.'
          : 'Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.',
      });
      if (isAborted) {
        err.name = 'AbortError';
      }
      if (notifyOnAnyError && !isAborted) {
        emitApiFeedback(err);
      }
      throw err;
    }

    const { data, isHtml } = await safeParseResponse<T>(response);
    if (!response.ok) {
      const apiError = classifyApiError({
        status: response.status,
        rawMessage: data.error,
        upgradeRequired: Boolean(data.upgradeRequired),
        requiredPlan: data.requiredPlan,
        retryAfterHeader: response.headers.get('Retry-After'),
        retryAfterSeconds: data.retryAfterSeconds,
        isHtml,
      });

      if ((!silentQuotaToast && apiError.isQuotaOrLimit) || notifyOnAnyError) {
        emitApiFeedback(apiError);
      }
      throw apiError;
    }
    if (isHtml) {
      const htmlErr = classifyApiError({
        status: response.status || 502,
        rawMessage:
          'O servidor retornou HTML em vez de JSON. Atualize a página ou tente novamente.',
        isHtml: true,
      });
      if (notifyOnAnyError) {
        emitApiFeedback(htmlErr);
      }
      throw htmlErr;
    }
    return data as T;
  })();

  if (method === 'GET' && deduplicate && !fetchOptions.signal) {
    inFlightGetRequests.set(url, execPromise);
    execPromise.finally(() => {
      if (inFlightGetRequests.get(url) === execPromise) {
        inFlightGetRequests.delete(url);
      }
    }).catch(() => undefined);
  }

  return execPromise;
}

export async function cancelChatRequest(params: {
  requestId?: string | null;
  conversationId?: number | null;
}): Promise<void> {
  if (!params.requestId && !params.conversationId) return;
  try {
    const token = await getBearerToken();
    await fetch(resolveApiUrl('/api/chat/cancel'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestId: params.requestId || undefined,
        conversationId: params.conversationId || undefined,
      }),
      keepalive: true,
    });
  } catch {
    // Best-effort server cancellation
  }
}

export interface StreamChatCallbacks {
  onRequestId?: (requestId: string) => void;
  onConversation?: (conv: Conversation) => void;
  onUserMessage?: (msg: ChatMessage) => void;
  onChunk?: (text: string) => void;
  onSources?: (sources: Array<{ title: string; uri: string }>) => void;
  onImages?: (images: string[]) => void;
  onToolEvent?: (event: ToolEvent) => void;
  onFileCreated?: (file: WorkspaceFile) => void;
  onDone?: (payload: {
    assistantMessage: ChatMessage;
    modelUsed?: string;
    continuedMessageId?: number;
    savedFiles: WorkspaceFile[];
    newMemories: MemoryItem[];
  }) => void;
  onAborted?: (payload: {
    assistantMessage: ChatMessage | null;
    continuedMessageId?: number;
  }) => void;
  onError?: (message: string) => void;
}

export async function downloadWorkspaceFileFromServer(
  fileId: number,
  filename: string
): Promise<void> {
  let token = await getBearerToken();
  let response = await fetch(resolveApiUrl(`/api/files/${fileId}/download`), {
    method: 'GET',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (response.status === 401) {
    const fresh = await refreshBearerToken();
    if (fresh) {
      token = fresh;
      response = await fetch(resolveApiUrl(`/api/files/${fileId}/download`), {
        method: 'GET',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    }
  }
  if (!response.ok) {
    const { data: err } = await safeParseResponse(response);
    throw new Error(err.error || 'Falha ao baixar arquivo.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export async function fetchWorkspaceFileDetail(fileId: number): Promise<WorkspaceFile> {
  const res = await apiFetch<{ file: WorkspaceFile }>(`/api/files/${fileId}`);
  return res.file;
}

export async function fetchStorageSummary(): Promise<StorageSummary> {
  return apiFetch<StorageSummary>('/api/storage/summary');
}

export async function fetchSystemCapabilities(): Promise<SystemCapabilitiesStatus> {
  return apiFetch<SystemCapabilitiesStatus>('/api/system/capabilities');
}

export async function fetchPlatformOverviewV1(): Promise<KashPlatformOverview> {
  return apiFetch<KashPlatformOverview>('/api/v1/platform/overview');
}

export async function fetchToolsCatalogV1(): Promise<{
  ok: boolean;
  apiVersion: string;
  tools: KashToolDescriptor[];
}> {
  return apiFetch('/api/v1/tools');
}

export async function fetchKashModelStatusV1(): Promise<{
  ok: boolean;
  apiVersion: string;
  kashModel: KashPlatformOverview['kashModel'] & {
    available: boolean;
    endpointOrigin: string;
    lastCheckedAt: number | null;
    lastError: string;
    baselineEvaluation: Record<string, unknown> | null;
    registeredRuns: Array<Record<string, unknown>>;
  };
}> {
  return apiFetch('/api/v1/kash-model');
}

export async function probeKashModelV1(): Promise<{
  ok: boolean;
  apiVersion: string;
  kashModel: KashPlatformOverview['kashModel'] & {
    available: boolean;
    endpointOrigin: string;
    lastCheckedAt: number | null;
    lastError: string;
  };
}> {
  return apiFetch('/api/v1/kash-model/probe', { method: 'POST' });
}

export async function compactUserStorage(): Promise<{
  ok: boolean;
  migratedFiles: number;
  migratedMessages: number;
  summary: StorageSummary;
}> {
  return apiFetch('/api/storage/compact', { method: 'POST' });
}

export async function deleteStoredMediaAsset(assetId: number): Promise<void> {
  await apiFetch(`/api/storage/assets/${assetId}`, { method: 'DELETE' });
}

export async function fetchWorkspaceFileBlobUrl(fileId: number): Promise<string> {
  let token = await getBearerToken();
  let response = await fetch(resolveApiUrl(`/api/files/${fileId}/download?inline=1`), {
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (response.status === 401) {
    const fresh = await refreshBearerToken();
    if (fresh) {
      token = fresh;
      response = await fetch(resolveApiUrl(`/api/files/${fileId}/download?inline=1`), {
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    }
  }
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error || 'Falha ao carregar mídia do servidor.');
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function executeDirectTool<T>(
  action: string,
  payload: Record<string, unknown>
): Promise<T> {
  return apiFetch<T>('/api/tools/execute', {
    method: 'POST',
    body: JSON.stringify({ action, payload }),
  });
}

export async function streamChatRequest(
  params: {
    requestId?: string;
    conversationId?: number;
    message: string;
    tool: ToolId;
    model: string;
    intelligenceMode?: IntelligenceMode;
    attachments?: MessageAttachment[];
    editMessageId?: number;
    regenerateFromMessageId?: number;
    continueFromMessageId?: number;
    useWebSearch?: boolean;
    imageOptions?: {
      aspectRatio?: string;
      quality?: 'padrao' | 'alta';
      style?: string;
      model?: string;
    };
    videoOptions?: {
      aspectRatio?: string;
      durationSeconds?: number;
      model?: string;
      filter?: string;
      speed?: number;
      captionText?: string;
    };
    signal?: AbortSignal;
  },
  callbacks: StreamChatCallbacks
): Promise<void> {
  let token = await getBearerToken();
  const requestId = params.requestId || generateRequestId();
  callbacks.onRequestId?.(requestId);

  const payloadBody = JSON.stringify({
    requestId,
    conversationId: params.conversationId,
    message: params.message,
    tool: params.tool,
    model: params.model,
    intelligenceMode: params.intelligenceMode,
    attachments: params.attachments || [],
    editMessageId: params.editMessageId,
    regenerateFromMessageId: params.regenerateFromMessageId,
    continueFromMessageId: params.continueFromMessageId,
    useWebSearch: params.useWebSearch,
    imageOptions: params.imageOptions,
    videoOptions: params.videoOptions,
  });

  let response = await fetch(resolveApiUrl('/api/chat/stream'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Request-Id': requestId,
    },
    body: payloadBody,
    signal: params.signal,
  });

  if (response.status === 401 && !params.signal?.aborted) {
    const freshToken = await refreshBearerToken();
    if (freshToken) {
      token = freshToken;
      response = await fetch(resolveApiUrl('/api/chat/stream'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Request-Id': requestId,
        },
        body: payloadBody,
        signal: params.signal,
      });
    }
  }

  if (!response.ok || !response.body) {
    const { data: errBody, isHtml } = await safeParseResponse(response);
    const apiErr = classifyApiError({
      status: response.status,
      rawMessage: errBody.error || 'Falha ao iniciar resposta em streaming.',
      upgradeRequired: Boolean(errBody.upgradeRequired),
      requiredPlan: errBody.requiredPlan,
      retryAfterHeader: response.headers.get('Retry-After'),
      isHtml,
    });
    if (apiErr.isQuotaOrLimit) {
      emitApiFeedback(apiErr);
    }
    throw apiErr;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedTerminalEvent = false;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let stalledByTimeout = false;

  const normalizeChatMsg = (msg: ChatMessage, fallbackModelUsed?: string): ChatMessage => ({
    ...msg,
    content: typeof msg.content === 'string' ? msg.content : '',
    modelUsed:
      typeof msg.modelUsed === 'string' && msg.modelUsed.trim()
        ? msg.modelUsed
        : fallbackModelUsed,
    attachments: Array.isArray(msg.attachments) ? msg.attachments : [],
    sources: Array.isArray(msg.sources) ? msg.sources : [],
    generatedImages: Array.isArray(msg.generatedImages) ? msg.generatedImages : [],
    isPartial: Boolean(msg.isPartial),
  });

  const resetIdleWatchdog = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      stalledByTimeout = true;
      void reader.cancel().catch(() => undefined);
    }, 120_000);
  };

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  params.signal?.addEventListener('abort', onAbort, { once: true });

  const processBlock = (block: string) => {
    const dataLines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart());
    if (dataLines.length === 0) return;
    const rawPayload = dataLines.join('\n').trim();
    if (!rawPayload) return;

    try {
      const event = JSON.parse(rawPayload);
      if (event.type === 'request' && typeof event.requestId === 'string') {
        callbacks.onRequestId?.(event.requestId);
      } else if (event.type === 'conversation' && event.conversation) {
        callbacks.onConversation?.(event.conversation);
      } else if (event.type === 'user_message' && event.message) {
        callbacks.onUserMessage?.(normalizeChatMsg(event.message));
      } else if (event.type === 'chunk') {
        callbacks.onChunk?.(typeof event.text === 'string' ? event.text : '');
      } else if (event.type === 'sources') {
        callbacks.onSources?.(Array.isArray(event.sources) ? event.sources : []);
      } else if (event.type === 'images') {
        callbacks.onImages?.(Array.isArray(event.images) ? event.images : []);
      } else if (event.type === 'tool_event' && event.event) {
        callbacks.onToolEvent?.(event.event as ToolEvent);
      } else if (event.type === 'file_created' && event.file) {
        callbacks.onFileCreated?.(event.file as WorkspaceFile);
      } else if (event.type === 'aborted') {
        receivedTerminalEvent = true;
        callbacks.onAborted?.({
          assistantMessage: event.assistantMessage
            ? normalizeChatMsg(event.assistantMessage)
            : null,
          continuedMessageId:
            typeof event.continuedMessageId === 'number'
              ? event.continuedMessageId
              : undefined,
        });
      } else if (event.type === 'done') {
        receivedTerminalEvent = true;
        const msg = event.assistantMessage;
        const resolvedModelUsed =
          typeof event.modelUsed === 'string' && event.modelUsed.trim()
            ? event.modelUsed.trim()
            : typeof msg?.modelUsed === 'string' && msg.modelUsed.trim()
            ? msg.modelUsed.trim()
            : undefined;
        callbacks.onDone?.({
          assistantMessage: msg ? normalizeChatMsg(msg, resolvedModelUsed) : msg,
          modelUsed: resolvedModelUsed,
          continuedMessageId:
            typeof event.continuedMessageId === 'number'
              ? event.continuedMessageId
              : undefined,
          savedFiles: Array.isArray(event.savedFiles) ? event.savedFiles.filter(Boolean) : [],
          newMemories: Array.isArray(event.newMemories) ? event.newMemories.filter(Boolean) : [],
        });
      } else if (event.type === 'error') {
        receivedTerminalEvent = true;
        const streamErr = classifyApiError({
          status: 0,
          rawMessage: event.error || 'Erro ao gerar resposta.',
        });
        if (streamErr.isQuotaOrLimit) {
          emitApiFeedback(streamErr);
        }
        callbacks.onError?.(streamErr.userMessage);
      }
    } catch {
      // ignore partial chunk parse errors
    }
  };

  resetIdleWatchdog();
  try {
    while (true) {
      if (params.signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      resetIdleWatchdog();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n\r?\n/);
      buffer = lines.pop() || '';

      for (const block of lines) {
        processBlock(block);
      }
    }

    if (buffer.trim() && !params.signal?.aborted) {
      processBlock(buffer);
    }
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    params.signal?.removeEventListener('abort', onAbort);
    void reader.cancel().catch(() => undefined);
  }

  if (stalledByTimeout) {
    callbacks.onError?.('A conexão com o modelo expirou por inatividade. Tente novamente.');
  } else if (!receivedTerminalEvent && !params.signal?.aborted) {
    callbacks.onError?.(
      'A resposta foi interrompida antes de finalizar. Clique em Continuar ou Tentar novamente.'
    );
  }
}

export async function downloadCloudBackupFromServer(): Promise<void> {
  const token = await getBearerToken();
  const response = await fetch(resolveApiUrl('/api/cloud/backup'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const { data: err } = await safeParseResponse(response);
    throw new Error(err.error || 'Falha ao gerar backup completo.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kash-cloud-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export async function buildLiveVoiceWsUrl(
  voiceName: string,
  responseLanguage?: string
): Promise<string> {
  const token = await getBearerToken();
  const langQuery = responseLanguage ? `&lang=${encodeURIComponent(responseLanguage)}` : '';
  const apiOrigin = getApiOrigin();
  if (apiOrigin) {
    const parsed = new URL(apiOrigin);
    const proto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${parsed.host}/ws/live-voice?token=${encodeURIComponent(
      token
    )}&voice=${encodeURIComponent(voiceName)}${langQuery}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/live-voice?token=${encodeURIComponent(
    token
  )}&voice=${encodeURIComponent(voiceName)}${langQuery}`;
}

export async function streamAgentCollaboration(
  params: {
    goal: string;
    agentIds: number[];
    projectName?: string;
    signal?: AbortSignal;
  },
  callbacks: {
    onStepStart?: (step: {
      agentId: number;
      agentName: string;
      role: string;
      index: number;
      total: number;
    }) => void;
    onStepComplete?: (step: import('../types/kash.ts').AgentStepResult) => void;
    onToolEvent?: (event: ToolEvent) => void;
    onFileCreated?: (file: WorkspaceFile) => void;
    onDone?: (payload: {
      run: import('../types/kash.ts').AgentRunItem;
      steps: import('../types/kash.ts').AgentStepResult[];
      savedFiles: WorkspaceFile[];
    }) => void;
    onError?: (msg: string) => void;
  }
): Promise<void> {
  const token = await getBearerToken();
  const response = await fetch(resolveApiUrl('/api/agents/collaborate'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      goal: params.goal,
      agentIds: params.agentIds,
      projectName: params.projectName,
    }),
    signal: params.signal,
  });

  if (!response.ok || !response.body) {
    const { data: errBody, isHtml } = await safeParseResponse(response);
    const apiErr = classifyApiError({
      status: response.status,
      rawMessage: errBody.error || 'Falha ao iniciar equipe de agentes.',
      upgradeRequired: Boolean(errBody.upgradeRequired),
      requiredPlan: errBody.requiredPlan,
      retryAfterHeader: response.headers.get('Retry-After'),
      isHtml,
    });
    if (apiErr.isQuotaOrLimit) {
      emitApiFeedback(apiErr);
    }
    throw apiErr;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (block: string) => {
    const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
    if (!dataLine) return;
    try {
      const ev = JSON.parse(dataLine.slice(6));
      if (ev.type === 'step_start') callbacks.onStepStart?.(ev.step);
      else if (ev.type === 'step_complete') callbacks.onStepComplete?.(ev.step);
      else if (ev.type === 'tool_event') callbacks.onToolEvent?.(ev.event);
      else if (ev.type === 'file_created') callbacks.onFileCreated?.(ev.file);
      else if (ev.type === 'done') callbacks.onDone?.(ev);
      else if (ev.type === 'error') {
        const streamErr = classifyApiError({
          status: 0,
          rawMessage: ev.error || 'Erro no pipeline.',
        });
        if (streamErr.isQuotaOrLimit) {
          emitApiFeedback(streamErr);
        }
        callbacks.onError?.(streamErr.userMessage);
      }
    } catch {
      // ignore partial SSE chunks
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const p of parts) processBlock(p);
  }
  if (buffer.trim()) processBlock(buffer);
}

export interface StudioGenerateResult {
  projectName?: string;
  entryFile?: string;
  summary?: string;
  files?: WorkspaceFile[];
  modelUsed?: string;
}

export async function streamStudioGenerateApp(
  params: {
    prompt: string;
    projectName?: string;
    stack: 'web' | 'react' | 'pwa' | 'node';
    themeStyle?: 'auto' | 'dark' | 'light' | 'corporate' | 'editorial';
    evolutionMode?: 'evolve' | 'scratch';
    modelId: string;
    existingFiles?: Array<{ filename: string; content: string }>;
    signal?: AbortSignal;
  },
  callbacks: {
    onStatus?: (message: string, chars?: number, filesDetected?: string[]) => void;
  } = {}
): Promise<StudioGenerateResult> {
  let token = await getBearerToken();
  const studioPayloadBody = JSON.stringify({
    prompt: params.prompt,
    projectName: params.projectName,
    stack: params.stack,
    themeStyle: params.themeStyle,
    evolutionMode: params.evolutionMode,
    modelId: params.modelId,
    existingFiles: params.existingFiles || [],
  });
  let response = await fetch(resolveApiUrl('/api/studio/generate-app/stream'), {
    method: 'POST',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: studioPayloadBody,
    signal: params.signal,
  });
  if (response.status === 401 && !params.signal?.aborted) {
    const freshToken = await refreshBearerToken();
    if (freshToken) {
      token = freshToken;
      response = await fetch(resolveApiUrl('/api/studio/generate-app/stream'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: studioPayloadBody,
        signal: params.signal,
      });
    }
  }

  if (!response.ok || !response.body) {
    const { data: errBody, isHtml } = await safeParseResponse(response);
    const apiErr = classifyApiError({
      status: response.status,
      rawMessage: errBody.error,
      upgradeRequired: Boolean(errBody.upgradeRequired),
      requiredPlan: errBody.requiredPlan,
      retryAfterHeader: response.headers.get('Retry-After'),
      isHtml,
    });
    if (apiErr.isQuotaOrLimit) {
      emitApiFeedback(apiErr);
    }
    throw apiErr;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    const { data, isHtml } = await safeParseResponse<StudioGenerateResult>(response);
    if (isHtml) {
      throw new Error('O servidor retornou uma resposta HTML inesperada. Tente novamente.');
    }
    return data as StudioGenerateResult;
  }

  if (contentType.includes('text/html')) {
    throw new Error('O servidor demorou para responder (HTML). Tente novamente com o modelo Gemini.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: StudioGenerateResult | null = null;
  let streamError: string | null = null;

  const processBlock = (block: string) => {
    const trimmedBlock = block.trim();
    if (!trimmedBlock) return;
    if (trimmedBlock.startsWith('<')) {
      streamError = 'O servidor retornou HTML inesperado durante a geração.';
      return;
    }
    const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
    if (!dataLine) return;
    try {
      const ev = JSON.parse(dataLine.slice(6)) as {
        type?: string;
        message?: string;
        chars?: number;
        filesDetected?: string[];
        error?: string;
      } & StudioGenerateResult;
      if (ev.type === 'status' && ev.message) {
        callbacks.onStatus?.(
          ev.message,
          ev.chars,
          Array.isArray(ev.filesDetected) ? ev.filesDetected : undefined
        );
      } else if (ev.type === 'done') {
        finalResult = {
          projectName: ev.projectName,
          entryFile: ev.entryFile,
          summary: ev.summary,
          files: Array.isArray(ev.files) ? ev.files.filter(Boolean) : [],
          modelUsed: ev.modelUsed,
        };
      } else if (ev.type === 'error') {
        const streamErr = classifyApiError({
          status: 0,
          rawMessage: ev.error || 'Não foi possível gerar o aplicativo.',
        });
        if (streamErr.isQuotaOrLimit) {
          emitApiFeedback(streamErr);
        }
        streamError = streamErr.userMessage;
      }
    } catch {
      // ignore partial SSE JSON
    }
  };

  while (true) {
    if (params.signal?.aborted) {
      void reader.cancel().catch(() => undefined);
      const abortErr = new Error('Geração cancelada pelo usuário.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) processBlock(part);
  }
  if (buffer.trim()) processBlock(buffer);

  if (streamError) {
    throw classifyApiError({ status: 0, rawMessage: streamError });
  }
  if (!finalResult) {
    throw new Error(
      'A geração foi interrompida antes de finalizar. Tente novamente ou use o modelo Gemini 4 Flash.'
    );
  }
  return finalResult;
}

async function triggerAuthenticatedDownload(
  urlPath: string,
  body: Record<string, unknown>,
  fallbackFilename: string
): Promise<void> {
  const token = await getBearerToken();
  const response = await fetch(resolveApiUrl(urlPath), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Requested-With': 'KashApp',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const { data } = await safeParseResponse<{ error?: string }>(response);
    throw new Error(data?.error || 'Falha ao exportar arquivo.');
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export async function exportConversationFile(
  conversationId: number,
  format: 'pdf' | 'docx',
  titleHint?: string
): Promise<void> {
  const safeBase = (titleHint || 'conversa_kash_ia')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  await triggerAuthenticatedDownload(
    `/api/conversations/${conversationId}/export`,
    { format },
    `${safeBase || 'conversa_kash_ia'}.${format}`
  );
}

export async function exportCustomDocument(payload: {
  title: string;
  content: string;
  format: 'pdf' | 'docx' | 'md';
}): Promise<void> {
  const safeBase = (payload.title || 'documento_kash')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  await triggerAuthenticatedDownload(
    '/api/export-document',
    payload,
    `${safeBase || 'documento_kash'}.${payload.format}`
  );
}

export async function editCanvasWithAi(payload: {
  fullContent: string;
  selectedText?: string;
  instruction: string;
  modelId?: string;
}): Promise<{ revisedText: string; isPartialEdit: boolean }> {
  return apiFetch<{ revisedText: string; isPartialEdit: boolean }>('/api/canvas/edit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadPwaBundleFromServer(payload: {
  projectName?: string;
  files?: Array<{ filename: string; content: string }>;
  fileIds?: number[];
}): Promise<void> {
  const safeBase = (payload.projectName || 'app_pwa_kash')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  await triggerAuthenticatedDownload(
    '/api/projects/pwa-bundle',
    payload as Record<string, unknown>,
    `${safeBase || 'app_pwa_kash'}-pwa.zip`
  );
}
