import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import type { Part } from '@google/genai';
import { and, desc, eq, asc, gte, lt, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  conversations,
  DEFAULT_USER_PREFERENCES,
  mediaAssets,
  memories,
  messages,
  projects,
  users,
  workspaceFiles,
  type GroundingSource,
  type MessageAttachment,
  type UserPreferences,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  getUserByUid,
  invalidateUserCache,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './src/lib/session.ts';
import {
  ai,
  buildSystemInstruction,
  extractGeneratedFiles,
  extractMarkdownProjectFallback,
  extractMemoriesFromTurn,
  formatGeminiError,
  resolveEffectiveThinkingLevel,
  resolveSafeModel,
  v1BetaAi,
  withRetry,
  type ToolId,
} from './src/lib/gemini.ts';
import type { IntelligenceMode, SystemCapabilitiesStatus } from './src/types/kash.ts';
import {
  getModelsWithAvailability,
  isProviderConfigured,
  resolveUniversalModel,
  resolveUniversalModelForFeatures,
  runUniversalChatWithTools,
  triggerProviderAvailabilityProbe,
} from './src/lib/aiProviders.ts';
import {
  RECENT_HISTORY_WINDOW,
  compactHistoryForContext,
  ensureConversationContextSummary,
} from './src/lib/conversationContext.ts';
import {
  enrichAttachmentsForAnyModel,
  executeKashTool,
  generateUniversalAudio,
  generateUniversalImage,
  generateUniversalVideo,
  isBgRemovalRequest,
  isEnhance4kRequest,
  resolveChromeHeadlessPath,
  transcribeAudioBufferWithGemini,
  type KashToolContext,
  type WorkspaceFileRow,
} from './src/lib/kashToolsEngine.ts';
import { kashPlatformRouter } from './src/routes/kashPlatformApi.ts';
import {
  buildExecutionPlan,
  buildOrchestratedSystemInstruction,
  diagnoseEngineError,
  resolveEffectiveThinkingWithEngine,
  verifyExecutionOutcome,
} from './src/lib/kashIntelligenceEngine.ts';
import {
  buildAndroidCapacitorScaffold,
  generateRealDocument,
  type SupportedDocumentFormat,
} from './src/lib/documentEngine.ts';
import { buildPwaPackageZip } from './src/lib/pwaPackageBuilder.ts';
import {
  checkToolRateLimit,
  logToolAudit,
  runIsolatedCodeSandboxAsync,
  runSmartCalculator,
  sanitizeFilename,
} from './src/lib/toolSecurity.ts';
import {
  checkModelAccess,
  checkUserFeatureAccess,
  checkUserQuota,
  estimateTokens,
  getOrCreateUserPlan,
  getToolRequiredFeature,
  recordUsageLog,
} from './src/lib/platformPlans.ts';
import { handleStripeWebhookEvent } from './src/lib/stripeBilling.ts';
import { startAutomationScheduler } from './src/lib/platformModules.ts';
import { attachLiveVoiceWebSocket } from './src/lib/liveVoiceWs.ts';
import { platformRouter } from './src/routes/platformRoutes.ts';
import {
  cleanupOrphanMediaAsset,
  compactUserLegacyStorage,
  deleteMediaAssetForUser,
  getMediaAssetByToken,
  getUserStorageSummary,
  hydrateAttachmentsForModel,
  insertStoredWorkspaceFile,
  offloadAttachments,
  offloadGeneratedImages,
  readWorkspaceFileBuffer,
} from './src/lib/mediaStorage.ts';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// CRITICAL: Stripe webhook must receive raw Buffer body before express.json() parses payloads
app.post(
  '/api/webhooks/stripe',
  express.raw({ type: 'application/json', limit: '2mb' }),
  async (req, res) => {
    const sigHeader = req.headers['stripe-signature'];
    const signature = typeof sigHeader === 'string' ? sigHeader : Array.isArray(sigHeader) ? sigHeader[0] : '';

    if (!signature || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: 'Cabeçalho stripe-signature ou payload bruto ausente.' });
    }

    try {
      const result = await handleStripeWebhookEvent({
        rawBody: req.body,
        signature,
      });
      return res.status(200).json(result);
    } catch (err) {
      const errObj = err as { type?: string; message?: string };
      const msg = errObj?.message || 'Erro ao processar webhook Stripe.';
      const isSigErr =
        errObj?.type === 'StripeSignatureVerificationError' ||
        msg.toLowerCase().includes('signature') ||
        msg.includes('No signatures');
      console.error('[Stripe Webhook Error]', msg);
      return res.status(isSigErr ? 400 : 500).json({ error: msg });
    }
  }
);

app.use(express.json({ limit: '60mb' }));

// CORS support for native mobile Capacitor shells (https://localhost, capacitor://localhost, etc.)
app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    const publicAppOrigin = sanitizeOriginUrl(process.env.PUBLIC_APP_URL);
    const reqHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const isAllowedNativeOrigin =
      origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost' ||
      origin === 'ionic://localhost' ||
      origin === 'app://localhost' ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
      (publicAppOrigin !== null && origin === publicAppOrigin) ||
      (() => {
        try {
          return reqHost !== '' && new URL(origin).host === reqHost;
        } catch {
          return false;
        }
      })();

    if (isAllowedNativeOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Request-Id, X-Requested-With'
      );
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
  }
  next();
});

function guessMimeType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    txt: 'text/plain',
    md: 'text/markdown',
    html: 'text/html',
    css: 'text/css',
    js: 'application/javascript',
    jsx: 'text/javascript',
    ts: 'application/typescript',
    tsx: 'text/typescript',
    py: 'text/x-python',
    json: 'application/json',
    csv: 'text/csv',
    xml: 'application/xml',
    svg: 'image/svg+xml',
    sql: 'application/sql',
    sh: 'application/x-sh',
  };
  return map[ext] || 'text/plain';
}

function guessLanguage(filename: string, fallback = 'text'): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'html',
    css: 'css',
    js: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    json: 'json',
    md: 'markdown',
    sql: 'sql',
    sh: 'bash',
    txt: 'text',
  };
  return map[ext] || fallback;
}

// Health check (CORS enabled so standalone HTML launchers can probe live URLs)
app.options('/api/health', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/health', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, service: 'kash-ia' });
});

function sanitizeOriginUrl(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveShareOrigins(req: express.Request) {
  const host = (req.get('host') || '').trim();
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim();

  const safeQueryOrigin = sanitizeOriginUrl(req.query.origin);
  const customServerUrl = sanitizeOriginUrl(req.query.serverUrl);
  const envPublicAppUrl = sanitizeOriginUrl(process.env.PUBLIC_APP_URL);

  const isDevHost = host.startsWith('ais-dev-');
  const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const devUrl = 'https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app';
  const sharedUrl = 'https://ais-pre-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app';

  const currentOrigin = host ? `${proto}://${host}` : devUrl;
  let publicOrigin = envPublicAppUrl || currentOrigin;
  if (!envPublicAppUrl) {
    if (isDevHost) {
      publicOrigin = `${proto}://${host.replace(/^ais-dev-/, 'ais-pre-')}`;
    } else if (isLocalHost) {
      publicOrigin = sharedUrl;
    }
  }

  let isPublicLive = Boolean(envPublicAppUrl) || (!isDevHost && !isLocalHost);
  if (!envPublicAppUrl && (isDevHost || isLocalHost)) {
    try {
      const probe = await fetch(`${publicOrigin}/api/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(2200),
      });
      const ct = (probe.headers.get('content-type') || '').toLowerCase();
      if (probe.ok && ct.includes('application/json')) {
        const json = (await probe.json().catch(() => null)) as
          | { ok?: boolean; service?: string }
          | null;
        isPublicLive = Boolean(json?.ok === true && json?.service === 'kash-ia');
      } else {
        // AI Studio's auth/startup proxy returns 200 text/html — not a live public JSON endpoint
        isPublicLive = false;
      }
    } catch {
      isPublicLive = false;
    }
  }

  const preferredOrigin = customServerUrl || envPublicAppUrl;
  const activeOrigin = preferredOrigin
    ? preferredOrigin
    : isPublicLive
    ? publicOrigin
    : safeQueryOrigin && !safeQueryOrigin.includes('localhost') && !safeQueryOrigin.includes('127.0.0.1')
    ? safeQueryOrigin
    : currentOrigin;

  const hostOrigin =
    host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')
      ? `${proto}://${host}`
      : null;

  const candidates = Array.from(
    new Set(
      [
        customServerUrl,
        envPublicAppUrl,
        hostOrigin && !hostOrigin.includes('ais-dev-') ? hostOrigin : null,
        isPublicLive ? publicOrigin : null,
        safeQueryOrigin &&
        !safeQueryOrigin.includes('localhost') &&
        !safeQueryOrigin.includes('127.0.0.1') &&
        !safeQueryOrigin.includes('ais-dev-')
          ? safeQueryOrigin
          : null,
        publicOrigin,
        hostOrigin,
        devUrl,
        sharedUrl,
      ].filter((v): v is string => Boolean(v))
    )
  );

  return {
    currentOrigin,
    publicOrigin: preferredOrigin || publicOrigin,
    activeOrigin,
    isPublicLive: Boolean(preferredOrigin) || isPublicLive,
    hasCustomPublicUrl: Boolean(preferredOrigin),
    isDevHost,
    candidates,
  };
}

function getInlineKashIconDataUri(): string | null {
  try {
    const iconPath = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
    if (fs.existsSync(iconPath)) {
      const b64 = fs.readFileSync(iconPath).toString('base64');
      return `data:image/png;base64,${b64}`;
    }
  } catch {
    // ignore fallback
  }
  return null;
}

function formatBytesPtBr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function addDirectoryToZip(
  zip: JSZip,
  dirPath: string,
  zipPrefix: string,
  shouldSkip?: (entryName: string, relPath: string) => boolean
) {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const absPath = path.join(dirPath, entry.name);
    const relPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
    if (shouldSkip?.(entry.name, relPath)) continue;
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, absPath, relPath, shouldSkip);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(absPath));
    }
  }
}

function sumDirectoryBytes(
  dirPath: string,
  relPrefix = '',
  shouldSkip?: (entryName: string, relPath: string) => boolean
): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const absPath = path.join(dirPath, entry.name);
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (shouldSkip?.(entry.name, relPath)) continue;
    if (entry.isDirectory()) {
      total += sumDirectoryBytes(absPath, relPath, shouldSkip);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(absPath).size;
      } catch {
        // ignore stat errors
      }
    }
  }
  return total;
}

function measureDistAppBytes(): number {
  const rootDir = process.cwd();
  const distDir = path.join(rootDir, 'dist');
  const distBytes = sumDirectoryBytes(distDir, '', (name) => {
    return (
      name === '.DS_Store' ||
      name.startsWith('Screenshot_') ||
      name === 'sw.js' ||
      name.startsWith('workbox-')
    );
  });
  if (distBytes > 0) return distBytes;

  const srcBytes = sumDirectoryBytes(path.join(rootDir, 'src'), 'src', (name) => name === '.DS_Store');
  const publicBytes = sumDirectoryBytes(
    path.join(rootDir, 'public'),
    'public',
    (name) => name === '.DS_Store' || name.startsWith('Screenshot_')
  );
  const indexHtmlPath = path.join(rootDir, 'index.html');
  const indexBytes = fs.existsSync(indexHtmlPath) ? fs.statSync(indexHtmlPath).size : 0;
  return srcBytes + publicBytes + indexBytes;
}

const KASH_APP_VERSION = '2.4.6';

interface OtaManifestFile {
  path: string;
  size: number;
  sha256: string;
}

interface OtaManifest {
  version: string;
  buildId: string;
  updatedAt: string;
  totalBytes: number;
  files: OtaManifestFile[];
}

function shouldSkipOtaFile(entryName: string, relPath: string): boolean {
  const lower = entryName.toLowerCase();
  const relLower = relPath.toLowerCase();
  return (
    entryName === '.DS_Store' ||
    entryName.startsWith('Screenshot_') ||
    entryName === 'sw.js' ||
    entryName === 'registerSW.js' ||
    entryName === 'ota-sw.js' ||
    entryName.startsWith('workbox-') ||
    lower.endsWith('.map') ||
    relLower === 'index.html'
  );
}

function guessOtaAssetMimeType(relPath: string): string {
  const ext = relPath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'text/html; charset=utf-8',
    js: 'application/javascript; charset=utf-8',
    mjs: 'application/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8',
    webmanifest: 'application/manifest+json; charset=utf-8',
    svg: 'image/svg+xml',
    png: 'image/png',
    webp: 'image/webp',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    ico: 'image/x-icon',
    woff2: 'font/woff2',
    woff: 'font/woff',
    ttf: 'font/ttf',
    wasm: 'application/wasm',
    txt: 'text/plain; charset=utf-8',
  };
  return map[ext] || 'application/octet-stream';
}

function walkDistOtaFiles(
  dirPath: string,
  relPrefix = '',
  out: OtaManifestFile[] = []
): OtaManifestFile[] {
  if (!fs.existsSync(dirPath)) return out;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const absPath = path.join(dirPath, entry.name);
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (shouldSkipOtaFile(entry.name, relPath)) continue;
    if (entry.isDirectory()) {
      walkDistOtaFiles(absPath, relPath, out);
    } else if (entry.isFile()) {
      try {
        const buf = fs.readFileSync(absPath);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        out.push({ path: relPath, size: buf.length, sha256 });
      } catch {
        // ignore transient read errors
      }
    }
  }
  return out;
}

let otaManifestCache: {
  distMtimeMs: number;
  expiresAt: number;
  manifest: OtaManifest;
} | null = null;

function computeOtaManifest(): OtaManifest {
  const rootDir = process.cwd();
  const distDir = path.join(rootDir, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const distExists = fs.existsSync(distIndexPath);
  const distMtimeMs = distExists ? fs.statSync(distIndexPath).mtimeMs : 0;
  const now = Date.now();

  if (
    otaManifestCache &&
    otaManifestCache.distMtimeMs === distMtimeMs &&
    otaManifestCache.expiresAt > now
  ) {
    return otaManifestCache.manifest;
  }

  if (!distExists) {
    const fallback: OtaManifest = {
      version: KASH_APP_VERSION,
      buildId: 'dev',
      updatedAt: new Date().toISOString(),
      totalBytes: 0,
      files: [],
    };
    otaManifestCache = { distMtimeMs, expiresAt: now + 5_000, manifest: fallback };
    return fallback;
  }

  const files = walkDistOtaFiles(distDir).sort((a, b) => a.path.localeCompare(b.path));
  const indexBuf = fs.readFileSync(distIndexPath);
  const indexHash = crypto.createHash('sha256').update(indexBuf).digest('hex');

  const rootHash = crypto.createHash('sha256');
  rootHash.update(`v=${KASH_APP_VERSION};index=${indexHash};`);
  let totalBytes = indexBuf.length;
  for (const f of files) {
    rootHash.update(`${f.path}:${f.sha256};`);
    totalBytes += f.size;
  }

  const manifest: OtaManifest = {
    version: KASH_APP_VERSION,
    buildId: rootHash.digest('hex').slice(0, 16),
    updatedAt: new Date(distMtimeMs || now).toISOString(),
    totalBytes,
    files,
  };

  otaManifestCache = {
    distMtimeMs,
    expiresAt: now + 15_000,
    manifest,
  };

  return manifest;
}

function buildNativeOtaServiceWorkerScript(): string {
  return `const KASH_OTA_CACHE = 'kash-native-ota-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/ota-sw.js' || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      caches.open(KASH_OTA_CACHE).then(async (cache) => {
        const cachedIndex =
          (await cache.match('/index.html')) ||
          (await cache.match(new Request(self.location.origin + '/index.html')));
        if (cachedIndex) return cachedIndex;
        return fetch(req);
      })
    );
    return;
  }

  event.respondWith(
    caches.open(KASH_OTA_CACHE).then(async (cache) => {
      const cached =
        (await cache.match(url.pathname)) ||
        (await cache.match(req, { ignoreSearch: true }));
      if (cached) return cached;
      return fetch(req);
    })
  );
});
`;
}

function buildLauncherHtmlString(candidates: string[], targetSuffix: string): string {
  const inlineIconUri = getInlineKashIconDataUri();
  const serializedSuffix = JSON.stringify(targetSuffix).replace(/</g, '\\u003c');
  const serializedCandidates = JSON.stringify(candidates).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <title>KASH IA</title>
    <meta name="theme-color" content="#06070a" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="KASH IA" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        height: 100%;
        background: #06070a;
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .shell {
        min-height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 24px 24px 72px;
        text-align: center;
        background: radial-gradient(ellipse at top, rgba(59,130,246,0.12), transparent 55%), #06070a;
      }
      .badge {
        width: 68px;
        height: 68px;
        border-radius: 20px;
        background: linear-gradient(135deg, #2563eb, #7c3aed);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 24px;
        letter-spacing: -0.04em;
        color: #fff;
        box-shadow: 0 20px 45px -12px rgba(37, 99, 235, 0.5);
        margin-bottom: 18px;
      }
      h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
      p { font-size: 13px; color: #94a3b8; margin-top: 8px; max-width: 340px; line-height: 1.5; }
      .spinner {
        width: 22px;
        height: 22px;
        border: 2.5px solid rgba(255,255,255,0.14);
        border-top-color: #ffffff;
        border-radius: 50%;
        animation: spin 0.75s linear infinite;
        margin-top: 22px;
      }
      .actions {
        display: none;
        flex-direction: column;
        gap: 10px;
        width: 100%;
        max-width: 300px;
        margin-top: 18px;
      }
      .btn {
        width: 100%;
        padding: 12px 18px;
        border-radius: 14px;
        border: 0;
        background: #ffffff;
        color: #06070a;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .btn-secondary {
        background: rgba(255,255,255,0.08);
        color: #e2e8f0;
        border: 1px solid rgba(255,255,255,0.12);
      }
      .credit {
        position: fixed;
        bottom: max(18px, env(safe-area-inset-bottom));
        font-size: 11px;
        color: #64748b;
        line-height: 1.5;
      }
      .credit strong { color: #cbd5e1; font-weight: 600; display: block; }
      @keyframes spin { to { transform: rotate(360deg); } }
    </style>
  </head>
  <body>
    <main class="shell">
      ${
        inlineIconUri
          ? `<img src="${inlineIconUri}" alt="KASH IA" class="badge" style="object-fit:cover;background:#000;border:1px solid rgba(255,255,255,0.14);padding:0;" />`
          : `<div class="badge">K</div>`
      }
      <h1>KASH IA</h1>
      <p id="statusText">Abrindo KASH IA...</p>
      <div id="spinner" class="spinner"></div>
      <div id="actions" class="actions">
        <a id="externalBtn" class="btn" href="#" target="_blank" rel="noopener noreferrer">Abrir KASH IA</a>
        <button id="retryBtn" class="btn btn-secondary" type="button">Tentar novamente</button>
      </div>
      <div class="credit">
        <strong>Melquis Souza</strong>
        <span>IG: @melquiskk</span>
      </div>
    </main>
    <script>
      var CANDIDATES = ${serializedCandidates};
      var TARGET_SUFFIX = ${serializedSuffix};
      var statusEl = document.getElementById('statusText');
      var spinnerEl = document.getElementById('spinner');
      var actionsEl = document.getElementById('actions');
      var retryBtn = document.getElementById('retryBtn');
      var externalBtn = document.getElementById('externalBtn');
      var activeTarget = CANDIDATES[0];
      externalBtn.href = activeTarget + TARGET_SUFFIX;

      function showFallback(msg) {
        statusEl.textContent = msg;
        spinnerEl.style.display = 'none';
        actionsEl.style.display = 'flex';
        externalBtn.href = activeTarget + TARGET_SUFFIX;
      }

      async function probeUrl(url) {
        try {
          var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          var timer = controller ? setTimeout(function () { controller.abort(); }, 6000) : null;
          var res = await fetch(url + '/api/health', {
            method: 'GET',
            mode: 'cors',
            cache: 'no-store',
            signal: controller ? controller.signal : undefined
          });
          if (timer) clearTimeout(timer);
          if (!res.ok) return { ok: false, blockedByProxy: false };
          var ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.indexOf('application/json') === -1) {
            return { ok: false, blockedByProxy: true };
          }
          var json = await res.json().catch(function () { return null; });
          return { ok: Boolean(json && json.ok === true && json.service === 'kash-ia'), blockedByProxy: false };
        } catch (_err) {
          return { ok: false, blockedByProxy: false };
        }
      }

      async function findOnlineCandidate() {
        var sawProxy = false;
        for (var i = 0; i < CANDIDATES.length; i++) {
          var check = await probeUrl(CANDIDATES[i]);
          if (check.ok) return { url: CANDIDATES[i], blockedByProxy: false };
          if (check.blockedByProxy) sawProxy = true;
        }
        return { url: null, blockedByProxy: sawProxy };
      }

      async function launchOnline() {
        if (!navigator.onLine) {
          showFallback('Sem conexão com a internet. Conecte-se para abrir o KASH IA.');
          return;
        }
        statusEl.textContent = 'Conectando ao KASH IA...';
        spinnerEl.style.display = 'block';
        actionsEl.style.display = 'none';

        var found = await findOnlineCandidate();
        if (!found.url && !found.blockedByProxy) {
          statusEl.textContent = 'Acordando servidor do KASH IA...';
          await new Promise(function (r) { setTimeout(r, 1400); });
          found = await findOnlineCandidate();
        }

        if (!found.url) {
          activeTarget = CANDIDATES[0];
          if (found.blockedByProxy) {
            showFallback('Este endereço ainda está atrás da verificação do AI Studio. Toque abaixo para abrir no Chrome ou use um servidor próprio em /baixar.');
          } else {
            showFallback('O servidor demorou para responder. Toque abaixo para abrir o KASH IA no navegador.');
          }
          return;
        }

        activeTarget = found.url;
        externalBtn.href = found.url + TARGET_SUFFIX;
        statusEl.textContent = 'Abrindo KASH IA...';
        window.location.replace(found.url + TARGET_SUFFIX);

        setTimeout(function () {
          showFallback('Toque abaixo para abrir o KASH IA.');
        }, 6500);
      }

      retryBtn.addEventListener('click', function () { launchOnline(); });
      window.addEventListener('online', function () { launchOnline(); });
      setTimeout(function () { launchOnline(); }, 100);
    </script>
  </body>
</html>`;
}

async function buildAndroidZipBuffer(activeOrigin: string): Promise<Buffer> {
  const rootDir = process.cwd();
  const zip = new JSZip();
  const otaManifest = computeOtaManifest();

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'kash-ia-android-native',
        version: KASH_APP_VERSION,
        private: true,
        description:
          'Independent native Android Capacitor 9 app for KASH IA (local UI boot + cloud AI + OTA auto-updates)',
        scripts: {
          'cap:add': 'npx cap add android',
          'cap:sync': 'npx cap sync android',
          'cap:open': 'npx cap open android',
        },
        dependencies: {
          '@capacitor/core': '^9.0.0',
          '@capacitor/cli': '^9.0.0',
          '@capacitor/android': '^9.0.0',
        },
      },
      null,
      2
    )
  );

  const activeHost = (() => {
    try {
      return new URL(activeOrigin).hostname;
    } catch {
      return '';
    }
  })();

  zip.file(
    'capacitor.config.json',
    JSON.stringify(
      {
        appId: 'app.kashia.mobile',
        appName: 'KASH IA',
        webDir: 'www',
        server: {
          androidScheme: 'https',
          cleartext: activeOrigin.startsWith('http://'),
          allowNavigation: Array.from(
            new Set(
              [
                activeHost,
                '*.ai.studio',
                '*.run.app',
                '*.onrender.com',
                '*.railway.app',
                '*.up.railway.app',
                '*.fly.dev',
              ].filter(Boolean)
            )
          ),
        },
        android: {
          allowMixedContent: false,
          backgroundColor: '#06070a',
        },
      },
      null,
      2
    )
  );

  // Bundle the real compiled frontend natively inside www/ so the Android APK boots 100% locally without Google AI Studio delays
  const distDir = path.join(rootDir, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  if (fs.existsSync(distDir)) {
    addDirectoryToZip(zip, distDir, 'www', (name, relPath) => {
      return (
        name === '.DS_Store' ||
        name.startsWith('Screenshot_') ||
        name === 'sw.js' ||
        name === 'registerSW.js' ||
        name === 'ota-sw.js' ||
        name.startsWith('workbox-') ||
        name.toLowerCase().endsWith('.map') ||
        relPath === 'www/index.html'
      );
    });
  } else {
    addDirectoryToZip(
      zip,
      path.join(rootDir, 'public'),
      'www',
      (name) => name === '.DS_Store' || name.startsWith('Screenshot_')
    );
  }

  zip.file('www/ota-sw.js', buildNativeOtaServiceWorkerScript());

  const injectedNativeBootstrap = `<script>window.__KASH_NATIVE_APP__=true;window.__KASH_API_ORIGIN__=${JSON.stringify(
    activeOrigin
  ).replace(/</g, '\\u003c')};window.__KASH_OTA_BUILD_ID__=${JSON.stringify(
    otaManifest.buildId
  ).replace(/</g, '\\u003c')};window.__KASH_APP_VERSION__=${JSON.stringify(
    otaManifest.version
  ).replace(/</g, '\\u003c')};if('serviceWorker' in navigator){navigator.serviceWorker.register('/ota-sw.js').catch(function(){});}</script>`;

  if (fs.existsSync(distIndexPath)) {
    let compiledHtml = fs.readFileSync(distIndexPath, 'utf8');
    compiledHtml = compiledHtml.replace(/<link[^>]*rel=["']manifest["'][^>]*>/gi, '');
    if (compiledHtml.includes('<head>')) {
      compiledHtml = compiledHtml.replace('<head>', `<head>\n    ${injectedNativeBootstrap}`);
    } else {
      compiledHtml = `${injectedNativeBootstrap}\n${compiledHtml}`;
    }
    zip.file('www/index.html', compiledHtml);
  } else {
    zip.file(
      'www/index.html',
      `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>KASH IA</title>
    ${injectedNativeBootstrap}
    <style>
      html, body { margin: 0; height: 100%; background: #06070a; color: #e2e8f0; font-family: sans-serif; display: flex; align-items: center; justify-content: center; text-align: center; }
      .box { max-width: 300px; padding: 24px; }
      a { display: inline-block; margin-top: 14px; padding: 10px 18px; border-radius: 12px; background: #fff; color: #06070a; text-decoration: none; font-weight: 600; font-size: 13px; }
    </style>
  </head>
  <body>
    <div class="box">
      <h2>KASH IA</h2>
      <p style="font-size:13px;color:#94a3b8;">Conectando ao servidor na nuvem...</p>
      <a href="${activeOrigin}">Abrir KASH IA</a>
    </div>
    <script>window.location.replace(${JSON.stringify(activeOrigin)});</script>
  </body>
</html>
`
    );
  }

  const workflowYaml = `name: Build KASH IA Android APK (Capacitor 9)

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
      - run: npm install
      - run: npx cap add android || true
      - run: npx cap sync android
      - name: Build Debug APK
        run: cd android && chmod +x gradlew && ./gradlew assembleDebug
      - uses: actions/upload-artifact@v4
        with:
          name: kash-ia-android-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`;
  zip.file('.github/workflows/build-apk.yml', workflowYaml);

  const readmeTxt = `KASH IA v2.4.6 — APP ANDROID NATIVO COM ATUALIZAÇÃO AUTOMÁTICA (OTA)
====================================================================

NOVIDADES DESTA VERSÃO MAIS RECENTE (v2.4.6):
- Todas as IAs e recursos avançados liberados na sua conta, além de correção completa do
  aprimoramento de fotos 4K (inclusive comandos curtos como "melhora", "clareia", "nitidez");
- KASH Edits completo: Edição Mágica IA em 1 clique, 11 filtros + ajuste fino de cor,
  movimentos de foto (Ken Burns), aprimoramento 4K direto na timeline, Trilha Sonora (Faixa 3),
  posição de legendas e visual Preto Carbono fosco estilo ChatGPT iOS;
- Atualização Automática (OTA): assim que você publica qualquer melhoria no site/servidor,
  este app Android baixa automaticamente apenas os arquivos novos de interface em segundo plano
  e atualiza dentro do próprio celular — sem precisar recompilar o APK toda vez;
- Capacitor 9.0.0 (Android SDK 37 · Java 21) com interface completa em www/, abrindo direto
  sem depender da tela de carregamento/login do Google AI Studio;
- Login por E-mail e Senha nativo e persistente no aparelho (inclusive para contas Google
  que definirem senha nos Ajustes);
- Comunicação direta com a API em nuvem (${activeOrigin}), podendo trocar o endereço do
  servidor dentro do app se hospedar em nuvem própria.

OPÇÃO 1 — GERAR .APK AUTOMATICAMENTE VIA GITHUB ACTIONS (MAIS FÁCIL):
1. Envie todos os arquivos desta pasta para um repositório seu no GitHub.
2. Abra a aba "Actions" -> "Build KASH IA Android APK (Capacitor 9)" -> "Run workflow".
3. Ao concluir, baixe o arquivo app-debug.apk pronto em "Artifacts" e instale no celular.

OPÇÃO 2 — GERAR .APK LOCALMENTE NO PC (REQUER NODE 22 + JAVA 21 + ANDROID SDK):
1. npm install
2. npx cap add android
3. npx cap sync android
4. cd android && ./gradlew assembleDebug
O APK estará em: android/app/build/outputs/apk/debug/app-debug.apk
`;
  zip.file('LEIA-ME-ANDROID-APK.txt', readmeTxt);

  for (const [pubName, targetName] of [
    ['pwa-512x512.png', 'resources/icon-512.png'],
    ['pwa-192x192.png', 'resources/icon-192.png'],
    ['apple-touch-icon.png', 'resources/apple-touch-icon.png'],
  ]) {
    const fullPath = path.resolve(rootDir, 'public', pubName);
    if (fs.existsSync(fullPath)) {
      zip.file(targetName, fs.readFileSync(fullPath));
    }
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  });
}

async function buildDesktopZipBuffer(activeOrigin: string): Promise<Buffer> {
  const zip = new JSZip();
  const inlineIconUri = getInlineKashIconDataUri();

  zip.file('KASH-IA-Windows.url', `[InternetShortcut]\r\nURL=${activeOrigin}/?install=1\r\n`);

  zip.file(
    'KASH-IA.desktop',
    `[Desktop Entry]\nVersion=1.0\nType=Application\nName=KASH IA\nComment=Assistente de Inteligência Artificial na nuvem\nExec=xdg-open "${activeOrigin}/?install=1"\nTerminal=false\nCategories=Utility;Network;\n`
  );

  zip.file(
    'Abrir-KASH-IA.html',
    `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>KASH IA — Desktop</title>
    <style>
      body { margin: 0; min-height: 100vh; background: #06070a; color: #f8fafc; font-family: system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 24px; }
      img { width: 72px; height: 72px; border-radius: 18px; margin-bottom: 16px; border: 1px solid rgba(255,255,255,0.16); }
      a { margin-top: 16px; padding: 12px 22px; border-radius: 12px; background: #ffffff; color: #06070a; font-weight: 700; text-decoration: none; font-size: 14px; }
    </style>
  </head>
  <body>
    ${inlineIconUri ? `<img src="${inlineIconUri}" alt="KASH IA" />` : ''}
    <h1 style="margin:0;font-size:22px;">KASH IA</h1>
    <p style="margin:8px 0 0;font-size:13px;color:#94a3b8;">Conectando ao aplicativo na nuvem...</p>
    <a href="${activeOrigin}/?install=1">Abrir KASH IA</a>
    <script>window.location.replace(${JSON.stringify(`${activeOrigin}/?install=1`)});</script>
  </body>
</html>
`
  );

  zip.file(
    'LEIA-ME.txt',
    `KASH IA — PACOTE DESKTOP (WINDOWS, MAC E LINUX)
=================================================

Servidor conectado: ${activeOrigin}

Como abrir como aplicativo nativo no computador (conectado 100% à nuvem):
- Windows: dê dois cliques em "KASH-IA-Windows.url" ou "Abrir-KASH-IA.html".
- No Chrome ou Microsoft Edge, clique no ícone de "Instalar KASH IA" na barra de endereços (ou Menu -> Aplicativos -> Instalar este site como aplicativo) para fixar na barra de tarefas e abrir em janela própria.
- Link direto da loja/instalação: ${activeOrigin}/baixar
`
  );

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  });
}

async function buildServerDeployZipBuffer(): Promise<Buffer> {
  const rootDir = process.cwd();
  const zip = new JSZip();

  const rootFiles = [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'server.ts',
    'Dockerfile',
    'render.yaml',
    '.env.example',
    'firebase-applet-config.json',
  ];

  for (const file of rootFiles) {
    const fullPath = path.join(rootDir, file);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      zip.file(file, fs.readFileSync(fullPath));
    }
  }

  addDirectoryToZip(zip, path.join(rootDir, 'src'), 'src', (name) => name === '.DS_Store');
  addDirectoryToZip(
    zip,
    path.join(rootDir, 'public'),
    'public',
    (name) => name === '.DS_Store' || name.startsWith('Screenshot_')
  );

  const guideTxt = `KASH IA — HOSPEDAGEM INDEPENDENTE (SEM DEPENDER DO GOOGLE AI STUDIO)
=======================================================================

Por que hospedar fora do AI Studio?
Os links "ais-dev-" e "ais-pre-" passam pelo proxy do Google AI Studio, que pode
adormecer o servidor ou exigir cookies do Google depois de algum tempo inativo.
Ao subir este servidor em uma nuvem própria (Render, Railway, Fly.io ou VPS Docker):
- O app abre a qualquer hora direto pelo link, sem tela de espera do Google;
- O login por E-mail e Senha funciona 100% independente de conta Google;
- Todos os recursos de IA, memória, voz, Studio e banco PostgreSQL continuam intactos.

PASSO A PASSO RÁPIDO NO RENDER (OU RAILWAY):
1. Crie um repositório privado no GitHub e envie todos os arquivos desta pasta.
2. No Render (https://render.com) -> "New" -> "Blueprint" (usa o render.yaml incluído)
   OU crie um "Web Service" Node + um banco "PostgreSQL" gratuito/barato.
3. Configure as variáveis de ambiente no painel:
   - GEMINI_API_KEY = sua chave do Google Gemini (aistudio.google.com/apikey)
   - DATABASE_URL = URL do seu PostgreSQL (preenchida automaticamente pelo Blueprint)
   - SESSION_SECRET = qualquer texto aleatório longo (mínimo 32 caracteres)
   - PUBLIC_APP_URL = a URL pública que o Render/Railway gerar (ex.: https://kash-ia.onrender.com)
   - (Opcional) OPENROUTER_API_KEY / GROQ_API_KEY / OPENAI_API_KEY / STRIPE_SECRET_KEY
4. Comando de Build: npm install && npm run build
   Comando de Start: npx drizzle-kit push --force && npm run start
5. Assim que ficar online, abra /baixar no seu novo link para instalar no celular
   ou cole a URL própria em /baixar -> "Conectar servidor próprio" para baixar o
   App Android (.zip), Desktop (.zip) e Kash-IA.html apontados 100% para ele!

DICA PARA NUNCA ADORMECER NO RENDER PLANO GRATUITO:
No plano gratuito do Render (Starter é pago e não dorme), você pode configurar um
monitor gratuito como UptimeRobot / cron-job.org fazendo GET a cada 5 minutos em:
https://SUA-URL/api/health
`;
  zip.file('LEIA-ME-SERVIDOR-INDEPENDENTE.txt', guideTxt);

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  });
}

interface AppBundleSizes {
  installedAppBytes: number;
  installedAppLabel: string;
  androidZipBytes: number;
  androidZipLabel: string;
  desktopZipBytes: number;
  desktopZipLabel: string;
  launcherHtmlBytes: number;
  launcherHtmlLabel: string;
  serverZipBytes: number;
  serverZipLabel: string;
}

const shareSizesCache = new Map<
  string,
  { expiresAt: number; distMtimeMs: number; sizes: AppBundleSizes }
>();

async function computeShareBundleSizes(
  activeOrigin: string,
  candidates: string[]
): Promise<AppBundleSizes> {
  const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
  const distMtimeMs = fs.existsSync(distIndexPath) ? fs.statSync(distIndexPath).mtimeMs : 0;
  const now = Date.now();
  const cached = shareSizesCache.get(activeOrigin);
  if (cached && cached.expiresAt > now && cached.distMtimeMs === distMtimeMs) {
    return cached.sizes;
  }

  const installedAppBytes = measureDistAppBytes();
  const launcherHtmlBytes = Buffer.byteLength(
    buildLauncherHtmlString(candidates, '/?install=1'),
    'utf8'
  );

  const [androidBuf, desktopBuf, serverBuf] = await Promise.all([
    buildAndroidZipBuffer(activeOrigin),
    buildDesktopZipBuffer(activeOrigin),
    buildServerDeployZipBuffer(),
  ]);

  const sizes: AppBundleSizes = {
    installedAppBytes,
    installedAppLabel: formatBytesPtBr(installedAppBytes),
    androidZipBytes: androidBuf.length,
    androidZipLabel: formatBytesPtBr(androidBuf.length),
    desktopZipBytes: desktopBuf.length,
    desktopZipLabel: formatBytesPtBr(desktopBuf.length),
    launcherHtmlBytes,
    launcherHtmlLabel: formatBytesPtBr(launcherHtmlBytes),
    serverZipBytes: serverBuf.length,
    serverZipLabel: formatBytesPtBr(serverBuf.length),
  };

  shareSizesCache.set(activeOrigin, {
    expiresAt: now + 60_000,
    distMtimeMs,
    sizes,
  });

  return sizes;
}

app.get('/api/share-link', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { publicOrigin, activeOrigin, isPublicLive, hasCustomPublicUrl, isDevHost, candidates } =
    await resolveShareOrigins(req);

  const sizes = await computeShareBundleSizes(activeOrigin, candidates).catch(() => null);

  res.json({
    appUrl: activeOrigin,
    installUrl: `${activeOrigin}/?install=1`,
    publicInstallUrl: `${publicOrigin}/?install=1`,
    downloadPageUrl: `${activeOrigin}/baixar`,
    publicDownloadPageUrl: `${publicOrigin}/baixar`,
    isPublicLive,
    hasCustomPublicUrl,
    isDevHost,
    ...(sizes ? { sizes } : {}),
  });
});

// Over-the-Air (OTA) update manifest and asset endpoints for Native Capacitor APK & live status checks
app.options('/api/app/ota/*', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

app.get('/api/app/ota/manifest', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  const manifest = computeOtaManifest();
  res.json({
    ...manifest,
    checkedAt: new Date().toISOString(),
  });
});

app.get('/api/app/ota/index', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    return res.status(404).json({ error: 'Build de produção ainda não disponível.' });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(fs.readFileSync(distIndexPath, 'utf8'));
});

app.get('/api/app/ota/asset', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('..')) {
    return res.status(400).json({ error: 'Caminho de arquivo inválido.' });
  }

  const normalizedRel = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    !normalizedRel ||
    normalizedRel.startsWith('.') ||
    shouldSkipOtaFile(path.basename(normalizedRel), normalizedRel)
  ) {
    return res.status(403).json({ error: 'Arquivo não permitido para OTA.' });
  }

  const distDir = path.resolve(process.cwd(), 'dist');
  const targetPath = path.resolve(distDir, normalizedRel);
  if (!targetPath.startsWith(distDir + path.sep)) {
    return res.status(403).json({ error: 'Acesso negado.' });
  }

  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    return res.status(404).json({ error: 'Arquivo não encontrado.' });
  }

  const isHashedAsset = normalizedRel.startsWith('assets/');
  res.setHeader('Content-Type', guessOtaAssetMimeType(normalizedRel));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Cache-Control',
    isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
  );
  return res.send(fs.readFileSync(targetPath));
});

// Downloadable standalone HTML app launcher file for sharing
app.get('/api/launcher.html', async (req, res) => {
  const { candidates } = await resolveShareOrigins(req);
  const rawChatId = typeof req.query.chat === 'string' ? Number(req.query.chat) : NaN;
  const safeChatId = Number.isInteger(rawChatId) && rawChatId > 0 ? rawChatId : null;
  const targetSuffix = safeChatId ? `/?chat=${safeChatId}` : '/?install=1';
  const html = buildLauncherHtmlString(candidates, targetSuffix);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Length', String(Buffer.byteLength(html, 'utf8')));
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${safeChatId ? `Kash-IA-Chat-${safeChatId}.html` : 'Kash-IA.html'}"`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.send(html);
});

// Downloadable Android Capacitor Project (.zip) with bundled real frontend assets & cloud server link
app.get('/api/download/android-app.zip', async (req, res) => {
  try {
    const { activeOrigin } = await resolveShareOrigins(req);
    const buf = await buildAndroidZipBuffer(activeOrigin);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Content-Disposition', 'attachment; filename="KASH-IA-Android-Cloud.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    console.error('Erro ao gerar pacote Android ZIP:', err);
    res.status(500).json({ error: 'Falha ao gerar o pacote Android.' });
  }
});

// Downloadable Desktop Thin-Client Bundle (.zip)
app.get('/api/download/desktop-app.zip', async (req, res) => {
  try {
    const { activeOrigin } = await resolveShareOrigins(req);
    const buf = await buildDesktopZipBuffer(activeOrigin);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Content-Disposition', 'attachment; filename="KASH-IA-Desktop-Cloud.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    console.error('Erro ao gerar pacote Desktop ZIP:', err);
    res.status(500).json({ error: 'Falha ao gerar o pacote Desktop.' });
  }
});

// Downloadable Self-Host Cloud Server Bundle (.zip) — excludes secrets (.env) and build artifacts
app.get('/api/download/server-deploy.zip', async (_req, res) => {
  try {
    const buf = await buildServerDeployZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Content-Disposition', 'attachment; filename="KASH-IA-Servidor-Independente.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    console.error('Erro ao gerar pacote do servidor:', err);
    res.status(500).json({ error: 'Falha ao gerar o pacote do servidor.' });
  }
});

// APK & WebView-compatible Email + Password Authentication
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

function formatPublicUser(dbUser: typeof users.$inferSelect) {
  return {
    id: dbUser.id,
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    avatarUrl: dbUser.avatarUrl,
    hasPassword: Boolean(dbUser.passwordHash),
    preferences: { ...DEFAULT_USER_PREFERENCES, ...dbUser.preferences },
    createdAt: dbUser.createdAt,
  };
}

const SESSION_COOKIE_NAME = 'kash_session';

function isSecureRequest(req: express.Request): boolean {
  return req.secure || (req.get('x-forwarded-proto') || '').includes('https');
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const maxAge = 30 * 24 * 60 * 60;
  const attrs = isSecureRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; ${attrs}`
  );
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const attrs = isSecureRequest(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${attrs}`
  );
}

function readSessionCookie(req: express.Request): string | null {
  const rawCookie = req.headers.cookie;
  if (!rawCookie) return null;
  const parts = rawCookie.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

app.post('/api/auth/register', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkAuthRateLimit(clientIp)) {
    return res.status(429).json({
      error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
    });
  }

  try {
    const { email, password, displayName } = req.body as {
      email?: string;
      password?: string;
      displayName?: string;
    };

    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';
    const rawName = typeof displayName === 'string' ? displayName.trim() : '';

    if (!normalizedEmail || normalizedEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'A senha deve ter entre 6 e 128 caracteres.' });
    }

    const existing = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, normalizedEmail));

    if (existing.some((u) => Boolean(u.passwordHash))) {
      return res.status(409).json({
        error: 'Este e-mail já está cadastrado. Clique na aba "Entrar" acima para acessar.',
      });
    }
    if (existing.length > 0) {
      return res.status(409).json({
        error: 'Este e-mail já usa login com Google. Clique em "Continuar com Google" abaixo para entrar.',
      });
    }

    const finalName = (rawName || normalizedEmail.split('@')[0] || 'Usuário').slice(0, 80);
    const uid = `local_${crypto.randomUUID()}`;
    const passwordHash = hashPassword(rawPassword);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        passwordHash,
        displayName: finalName,
        avatarUrl: '',
        preferences: DEFAULT_USER_PREFERENCES,
      })
      .returning();

    const token = signSessionToken({
      uid: created.uid,
      email: created.email,
      displayName: created.displayName,
    });

    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: formatPublicUser(created),
    });
  } catch (error) {
    console.error('Erro ao cadastrar conta:', error);
    res.status(500).json({ error: 'Não foi possível criar a conta agora.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const clientIp = req.ip || 'unknown';
  if (!checkAuthRateLimit(clientIp)) {
    return res.status(429).json({
      error: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.',
    });
  }

  try {
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };

    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: 'Informe e-mail e senha.' });
    }

    const matchedUsers = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail));

    const userWithPassword = matchedUsers.find((u) => Boolean(u.passwordHash));
    if (!userWithPassword) {
      if (matchedUsers.length > 0) {
        return res.status(401).json({
          error:
            'Esta conta foi criada com Google e ainda não possui senha própria. Clique em "Continuar com Google" abaixo (ou defina uma senha nos Ajustes).',
        });
      }
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }

    if (!verifyPassword(rawPassword, userWithPassword.passwordHash)) {
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }

    const token = signSessionToken({
      uid: userWithPassword.uid,
      email: userWithPassword.email,
      displayName: userWithPassword.displayName,
    });

    setSessionCookie(req, res, token);
    res.json({
      token,
      user: formatPublicUser(userWithPassword),
    });
  } catch (error) {
    console.error('Erro ao fazer login:', error);
    res.status(500).json({ error: 'Não foi possível autenticar agora.' });
  }
});

app.post('/api/auth/password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };

    const cleanNew = typeof newPassword === 'string' ? newPassword : '';
    if (cleanNew.length < 6 || cleanNew.length > 128) {
      return res.status(400).json({ error: 'A nova senha deve ter entre 6 e 128 caracteres.' });
    }

    if (dbUser.passwordHash) {
      if (!currentPassword || !verifyPassword(currentPassword, dbUser.passwordHash)) {
        return res.status(401).json({ error: 'A senha atual está incorreta.' });
      }
    }

    const [updated] = await db
      .update(users)
      .set({
        passwordHash: hashPassword(cleanNew),
        updatedAt: new Date(),
      })
      .where(eq(users.id, dbUser.id))
      .returning();

    invalidateUserCache(dbUser.uid);
    const token = signSessionToken({
      uid: updated.uid,
      email: updated.email,
      displayName: updated.displayName,
    });
    setSessionCookie(req, res, token);

    return res.json({
      ok: true,
      token,
      user: formatPublicUser(updated),
    });
  } catch (error) {
    console.error('Erro ao atualizar senha:', error);
    return res.status(500).json({ error: 'Não foi possível salvar a nova senha.' });
  }
});

app.get('/api/auth/session', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer kash_v1.')
      ? authHeader.slice(7).trim()
      : null;
  const sessionToken = readSessionCookie(req) || bearerToken;
  if (!sessionToken) {
    return res.json({ authenticated: false });
  }

  const payload = verifySessionToken(sessionToken);
  if (!payload) {
    clearSessionCookie(req, res);
    return res.json({ authenticated: false });
  }

  try {
    const dbUser = await getUserByUid(payload.uid);
    if (!dbUser) {
      clearSessionCookie(req, res);
      return res.json({ authenticated: false });
    }

    const refreshedToken = signSessionToken({
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
    });
    setSessionCookie(req, res, refreshedToken);
    return res.json({
      authenticated: true,
      token: refreshedToken,
      user: formatPublicUser(dbUser),
    });
  } catch (error) {
    console.error('Erro ao restaurar sessão:', error);
    return res.json({ authenticated: false });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const origin = req.get('origin');
  const expectedHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const hasCustomHeader = req.get('x-requested-with') === 'KashApp';
  let originMatches = false;
  if (origin && expectedHost) {
    try {
      originMatches = new URL(origin).host === expectedHost;
    } catch {
      originMatches = false;
    }
  }
  if (!hasCustomHeader && !originMatches) {
    return res.status(403).json({ error: 'Origem não autorizada.' });
  }
  clearSessionCookie(req, res);
  return res.json({ ok: true });
});

app.post('/api/auth/verify-lock', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { password, firebaseFreshToken } = req.body as {
      password?: string;
      firebaseFreshToken?: string;
    };

    if (dbUser.passwordHash) {
      if (!password || !verifyPassword(password, dbUser.passwordHash)) {
        return res.status(401).json({ error: 'Senha incorreta. Tente novamente.' });
      }
      return res.json({ verified: true });
    }

    if (firebaseFreshToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(firebaseFreshToken, true);
        if (decoded.uid === dbUser.uid) {
          return res.json({ verified: true });
        }
      } catch {
        return res.status(401).json({ error: 'Não foi possível confirmar sua conta Google.' });
      }
    }

    return res.status(400).json({
      error: 'Informe sua senha ou conclua a verificação da conta para desbloquear.',
    });
  } catch (error) {
    console.error('Erro ao verificar desbloqueio:', error);
    return res.status(500).json({ error: 'Falha ao validar autenticação.' });
  }
});

// Models catalog (only models unlocked by the user's active paid plan)
app.get('/api/models', requireAuth, async (req: AuthRequest, res) => {
  try {
    const plan = await getOrCreateUserPlan(req.dbUser!.id);
    res.json({
      models: getModelsWithAvailability(plan.allowedFeatures),
      planId: plan.id,
    });
  } catch (error) {
    console.error('Erro ao listar modelos:', error);
    res.status(500).json({ error: 'Falha ao carregar modelos disponíveis.' });
  }
});

// User profile & preferences
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const plan = await getOrCreateUserPlan(dbUser.id);
    const publicUser = formatPublicUser(dbUser);
    publicUser.preferences = {
      ...publicUser.preferences,
      defaultModel: resolveUniversalModelForFeatures(
        publicUser.preferences.defaultModel,
        plan.allowedFeatures
      ).id,
    };
    res.json({
      user: publicUser,
    });
  } catch (error) {
    console.error('Erro ao buscar perfil:', error);
    res.status(500).json({ error: 'Erro ao carregar perfil do usuário.' });
  }
});

app.patch('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { displayName, avatarUrl, preferences } = req.body as {
      displayName?: string;
      avatarUrl?: string;
      preferences?: Partial<UserPreferences>;
    };

    const plan = await getOrCreateUserPlan(dbUser.id);
    if (preferences && typeof preferences === 'object' && typeof preferences.defaultModel === 'string' && preferences.defaultModel.trim()) {
      const requestedModelId = resolveSafeModel(preferences.defaultModel);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || 'pro',
        });
      }
    }

    const nextDisplayName =
      typeof displayName === 'string' && displayName.trim()
        ? displayName.trim().slice(0, 80)
        : dbUser.displayName;

    let nextAvatarUrl = dbUser.avatarUrl;
    if (typeof avatarUrl === 'string') {
      const trimmed = avatarUrl.trim();
      if (
        trimmed === '' ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('http://') ||
        trimmed.startsWith('data:image/')
      ) {
        nextAvatarUrl = trimmed.slice(0, 1500000);
      }
    }

    const mergedPrefs: UserPreferences = {
      ...DEFAULT_USER_PREFERENCES,
      ...dbUser.preferences,
      ...(preferences && typeof preferences === 'object'
        ? {
            responseTone: ['equilibrado', 'conciso', 'detalhado', 'tecnico'].includes(
              String(preferences.responseTone)
            )
              ? (preferences.responseTone as UserPreferences['responseTone'])
              : dbUser.preferences.responseTone,
            responseLanguage:
              typeof preferences.responseLanguage === 'string'
                ? preferences.responseLanguage.slice(0, 20)
                : dbUser.preferences.responseLanguage,
            defaultModel: resolveUniversalModelForFeatures(
              preferences.defaultModel || dbUser.preferences.defaultModel,
              plan.allowedFeatures
            ).id,
            accentColor: ['emerald', 'electric', 'violet', 'white', 'carbon'].includes(
              String(preferences.accentColor)
            )
              ? (preferences.accentColor as UserPreferences['accentColor'])
              : dbUser.preferences.accentColor || 'emerald',
            surfaceTheme: ['carbon-black', 'carbon-gray'].includes(
              String(preferences.surfaceTheme)
            )
              ? (preferences.surfaceTheme as UserPreferences['surfaceTheme'])
              : dbUser.preferences.surfaceTheme || 'carbon-black',
            chatWallpaper: [
              'none',
              'aurora',
              'midnight',
              'violet-mist',
              'emerald-mist',
              'ocean',
              'custom',
            ].includes(String(preferences.chatWallpaper))
              ? (preferences.chatWallpaper as UserPreferences['chatWallpaper'])
              : dbUser.preferences.chatWallpaper || 'none',
            chatWallpaperImage:
              typeof preferences.chatWallpaperImage === 'string'
                ? (() => {
                    const imgStr = preferences.chatWallpaperImage.trim();
                    if (imgStr === '') return '';
                    if (imgStr.startsWith('data:image/')) return imgStr.slice(0, 1800000);
                    return dbUser.preferences.chatWallpaperImage || '';
                  })()
                : dbUser.preferences.chatWallpaperImage || '',
            voiceName: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(
              String(preferences.voiceName)
            )
              ? (preferences.voiceName as UserPreferences['voiceName'])
              : dbUser.preferences.voiceName,
            autoReadResponses:
              typeof preferences.autoReadResponses === 'boolean'
                ? preferences.autoReadResponses
                : dbUser.preferences.autoReadResponses,
            speechRate:
              typeof preferences.speechRate === 'number' &&
              preferences.speechRate >= 0.6 &&
              preferences.speechRate <= 1.8
                ? preferences.speechRate
                : dbUser.preferences.speechRate,
            memoryEnabled:
              typeof preferences.memoryEnabled === 'boolean'
                ? preferences.memoryEnabled
                : dbUser.preferences.memoryEnabled,
            customInstructions:
              typeof preferences.customInstructions === 'string'
                ? preferences.customInstructions.slice(0, 1500)
                : dbUser.preferences.customInstructions,
          }
        : {}),
    };

    const [updated] = await db
      .update(users)
      .set({
        displayName: nextDisplayName,
        avatarUrl: nextAvatarUrl,
        preferences: mergedPrefs,
        updatedAt: new Date(),
      })
      .where(eq(users.id, dbUser.id))
      .returning();

    invalidateUserCache(dbUser.uid);
    res.json({ user: formatPublicUser(updated) });
  } catch (error) {
    console.error('Erro ao atualizar perfil:', error);
    res.status(500).json({ error: 'Não foi possível salvar suas configurações.' });
  }
});

// Conversations CRUD
app.get('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const list = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, dbUser.id))
      .orderBy(desc(conversations.pinned), desc(conversations.updatedAt));
    res.json({ conversations: list });
  } catch (error) {
    console.error('Erro ao listar conversas:', error);
    res.status(500).json({ error: 'Falha ao carregar histórico de conversas.' });
  }
});

app.post('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { title, activeTool, model, projectName } = req.body as {
      title?: string;
      activeTool?: string;
      model?: string;
      projectName?: string;
    };
    const plan = await getOrCreateUserPlan(dbUser.id);
    if (typeof model === 'string' && model.trim()) {
      const requestedModel = resolveSafeModel(model);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModel);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || 'pro',
        });
      }
    }
    const safeConvModel = resolveUniversalModelForFeatures(
      model || dbUser.preferences?.defaultModel,
      plan.allowedFeatures
    ).id;
    const [created] = await db
      .insert(conversations)
      .values({
        userId: dbUser.id,
        title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : 'Nova conversa',
        activeTool: typeof activeTool === 'string' ? activeTool : 'chat',
        model: safeConvModel,
        projectName: typeof projectName === 'string' ? projectName.trim().slice(0, 80) : '',
      })
      .returning();
    res.status(201).json({ conversation: created });
  } catch (error) {
    console.error('Erro ao criar conversa:', error);
    res.status(500).json({ error: 'Falha ao criar nova conversa.' });
  }
});

app.patch('/api/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const { title, pinned, archived, locked, projectName, activeTool, model } = req.body as {
      title?: string;
      pinned?: boolean;
      archived?: boolean;
      locked?: boolean;
      projectName?: string;
      activeTool?: string;
      model?: string;
    };

    if (typeof model === 'string' && model.trim()) {
      const requestedModel = resolveSafeModel(model);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModel);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || 'pro',
        });
      }
    }

    const [existing] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: 'Conversa não encontrada.' });

    const [updated] = await db
      .update(conversations)
      .set({
        title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : existing.title,
        pinned: typeof pinned === 'boolean' ? pinned : existing.pinned,
        archived: typeof archived === 'boolean' ? archived : existing.archived,
        locked: typeof locked === 'boolean' ? locked : existing.locked,
        projectName:
          typeof projectName === 'string'
            ? projectName.trim().slice(0, 80)
            : existing.projectName,
        activeTool: typeof activeTool === 'string' ? activeTool : existing.activeTool,
        model: model ? resolveSafeModel(model) : existing.model,
        updatedAt: new Date(),
      })
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)))
      .returning();

    res.json({ conversation: updated });
  } catch (error) {
    console.error('Erro ao atualizar conversa:', error);
    res.status(500).json({ error: 'Não foi possível atualizar a conversa.' });
  }
});

app.post('/api/conversations/:id/share', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: 'Conversa não encontrada.' });
    if (existing.locked) {
      return res.status(400).json({
        error: 'Desbloqueie a conversa antes de gerar um link compartilhável.',
      });
    }

    const token = existing.shareToken || crypto.randomBytes(12).toString('base64url');
    const [updated] = existing.shareToken
      ? [existing]
      : await db
          .update(conversations)
          .set({ shareToken: token })
          .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)))
          .returning();

    res.json({
      conversation: updated,
      shareToken: token,
      sharePath: `/?share=${encodeURIComponent(token)}`,
    });
  } catch (error) {
    console.error('Erro ao gerar link compartilhável:', error);
    res.status(500).json({ error: 'Não foi possível compartilhar esta conversa.' });
  }
});

app.get('/api/shared/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token || token.length < 8 || token.length > 64) {
      return res.status(404).json({ error: 'Conversa compartilhada não encontrada.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.shareToken, token))
      .limit(1);

    if (!conv || conv.locked) {
      return res.status(404).json({ error: 'Conversa não encontrada ou protegida.' });
    }

    const list = await db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        sources: messages.sources,
        generatedImages: messages.generatedImages,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conv.id))
      .orderBy(asc(messages.createdAt), asc(messages.id));

    res.json({
      conversation: {
        title: conv.title,
        model: conv.model,
        createdAt: conv.createdAt,
      },
      messages: list,
    });
  } catch (error) {
    console.error('Erro ao carregar conversa compartilhada:', error);
    res.status(500).json({ error: 'Erro ao carregar conversa compartilhada.' });
  }
});

function sendBufferWithRange(
  req: express.Request,
  res: express.Response,
  buffer: Buffer,
  mimeType: string,
  filename: string,
  options?: { forceAttachment?: boolean; cacheImmutable?: boolean }
) {
  const safeName = path.basename(filename || 'arquivo').replace(/[\r\n"]/g, '');
  const lowerMime = (mimeType || 'application/octet-stream').toLowerCase();
  const unsafeInline =
    options?.forceAttachment ||
    lowerMime.includes('svg') ||
    lowerMime.includes('html') ||
    lowerMime.includes('javascript');
  const disp = unsafeInline ? 'attachment' : 'inline';

  res.setHeader('Content-Type', mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${disp}; filename="${safeName}"`);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (options?.cacheImmutable) {
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  } else {
    res.setHeader('Cache-Control', 'private, max-age=3600');
  }

  const total = buffer.byteLength;
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=') && total > 0) {
    const [startRaw, endRaw] = rangeHeader.replace(/^bytes=/, '').split('-');
    let start = startRaw ? Number.parseInt(startRaw, 10) : 0;
    let end = endRaw ? Number.parseInt(endRaw, 10) : total - 1;
    if (Number.isNaN(start) && !Number.isNaN(end)) {
      start = Math.max(0, total - end);
      end = total - 1;
    }
    if (Number.isNaN(end) || end >= total) {
      end = total - 1;
    }
    if (Number.isNaN(start) || start < 0 || start > end) {
      res.setHeader('Content-Range', `bytes */${total}`);
      return res.status(416).end();
    }
    const chunk = buffer.subarray(start, end + 1);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunk.byteLength));
    return res.status(206).send(chunk);
  }

  res.setHeader('Content-Length', String(total));
  return res.status(200).send(buffer);
}

app.get('/api/media/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    const asset = await getMediaAssetByToken(token);
    if (!asset) {
      return res.status(404).json({ error: 'Mídia não encontrada.' });
    }
    const buffer = Buffer.from(asset.dataBase64, 'base64');
    const forceAttachment = req.query.download === '1' || req.query.download === 'true';
    return sendBufferWithRange(req, res, buffer, asset.mimeType, asset.filename, {
      forceAttachment,
      cacheImmutable: true,
    });
  } catch (error) {
    console.error('Erro ao servir mídia:', error);
    res.status(500).json({ error: 'Falha ao carregar mídia.' });
  }
});

app.get('/api/storage/summary', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const plan = await getOrCreateUserPlan(dbUser.id);
    const summary = await getUserStorageSummary(dbUser.id, plan.storageLimitMb);
    res.json(summary);
  } catch (error) {
    console.error('Erro ao calcular resumo de armazenamento:', error);
    res.status(500).json({ error: 'Falha ao calcular armazenamento.' });
  }
});

app.post('/api/storage/compact', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const result = await compactUserLegacyStorage(dbUser.id);
    const plan = await getOrCreateUserPlan(dbUser.id);
    const summary = await getUserStorageSummary(dbUser.id, plan.storageLimitMb);
    res.json({ ok: true, ...result, summary });
  } catch (error) {
    console.error('Erro ao otimizar armazenamento:', error);
    res.status(500).json({ error: 'Falha ao otimizar armazenamento.' });
  }
});

app.delete('/api/storage/assets/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId)) {
      return res.status(400).json({ error: 'ID inválido.' });
    }
    const deleted = await deleteMediaAssetForUser(dbUser.id, assetId);
    if (!deleted) {
      return res.status(404).json({ error: 'Mídia não encontrada.' });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao excluir mídia:', error);
    res.status(500).json({ error: 'Falha ao excluir mídia.' });
  }
});

app.get('/api/conversations/:id/attachments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)));
    if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

    const [convMessages, convFiles] = await Promise.all([
      db
        .select({
          id: messages.id,
          role: messages.role,
          attachments: messages.attachments,
          generatedImages: messages.generatedImages,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(and(eq(messages.conversationId, id), eq(messages.userId, dbUser.id)))
        .orderBy(desc(messages.createdAt), desc(messages.id)),
      db
        .select({
          id: workspaceFiles.id,
          userId: workspaceFiles.userId,
          conversationId: workspaceFiles.conversationId,
          projectName: workspaceFiles.projectName,
          folderPath: workspaceFiles.folderPath,
          filename: workspaceFiles.filename,
          mimeType: workspaceFiles.mimeType,
          language: workspaceFiles.language,
          content: sql<string>`CASE WHEN ${workspaceFiles.isBinary} OR ${workspaceFiles.mediaAssetId} IS NOT NULL OR ${workspaceFiles.sizeBytes} > 65536 THEN '' ELSE ${workspaceFiles.content} END`,
          isBinary: workspaceFiles.isBinary,
          sizeBytes: workspaceFiles.sizeBytes,
          mediaAssetId: workspaceFiles.mediaAssetId,
          mediaUrl: workspaceFiles.mediaUrl,
          createdAt: workspaceFiles.createdAt,
          updatedAt: workspaceFiles.updatedAt,
        })
        .from(workspaceFiles)
        .where(and(eq(workspaceFiles.conversationId, id), eq(workspaceFiles.userId, dbUser.id)))
        .orderBy(desc(workspaceFiles.updatedAt)),
    ]);

    const messageAttachments = convMessages.flatMap((m) =>
      (m.attachments || []).map((att) => ({
        ...att,
        messageId: m.id,
        createdAt: m.createdAt,
      }))
    );

    const generatedImages = convMessages.flatMap((m) =>
      (m.generatedImages || []).map((dataUrl, idx) => ({
        id: `gen_${m.id}_${idx}`,
        messageId: m.id,
        dataUrl,
        createdAt: m.createdAt,
      }))
    );

    res.json({ messageAttachments, generatedImages, workspaceFiles: convFiles });
  } catch (error) {
    console.error('Erro ao listar arquivos da conversa:', error);
    res.status(500).json({ error: 'Falha ao carregar arquivos desta conversa.' });
  }
});

app.get('/api/images/gallery', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const rows = await db
      .select({
        messageId: messages.id,
        conversationId: messages.conversationId,
        conversationTitle: conversations.title,
        generatedImages: messages.generatedImages,
        attachments: messages.attachments,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .where(eq(messages.userId, dbUser.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(120);

    const items: Array<{
      id: string;
      conversationId: number;
      conversationTitle: string;
      dataUrl: string;
      name: string;
      kind: 'generated' | 'uploaded';
      createdAt: Date;
    }> = [];

    for (const row of rows) {
      for (let i = 0; i < (row.generatedImages || []).length; i++) {
        items.push({
          id: `g_${row.messageId}_${i}`,
          conversationId: row.conversationId,
          conversationTitle: row.conversationTitle,
          dataUrl: row.generatedImages[i],
          name: `Imagem gerada · ${row.conversationTitle}`,
          kind: 'generated',
          createdAt: row.createdAt,
        });
      }
      for (const att of row.attachments || []) {
        if (att.mimeType?.startsWith('image/') && (att.mediaUrl || att.dataBase64)) {
          items.push({
            id: `u_${row.messageId}_${att.id}`,
            conversationId: row.conversationId,
            conversationTitle: row.conversationTitle,
            dataUrl: att.mediaUrl || `data:${att.mimeType};base64,${att.dataBase64}`,
            name: att.name,
            kind: 'uploaded',
            createdAt: row.createdAt,
          });
        }
      }
    }

    res.json({ images: items });
  } catch (error) {
    console.error('Erro ao carregar galeria de imagens:', error);
    res.status(500).json({ error: 'Falha ao carregar imagens.' });
  }
});

app.delete('/api/conversations/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)))
      .returning();

    if (!deleted.length) return res.status(404).json({ error: 'Conversa não encontrada.' });

    // Remove chat-only media assets belonging to this conversation when not referenced by workspace_files
    await db
      .delete(mediaAssets)
      .where(
        and(
          eq(mediaAssets.userId, dbUser.id),
          eq(mediaAssets.conversationId, id),
          sql`NOT EXISTS (SELECT 1 FROM workspace_files wf WHERE wf.media_asset_id = ${mediaAssets.id})`
        )
      )
      .catch(() => undefined);

    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao excluir conversa:', error);
    res.status(500).json({ error: 'Erro ao excluir conversa.' });
  }
});

// Export entire conversation as real PDF or Word (.docx)
app.post('/api/conversations/:id/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Conversa inválida.' });

    const { format } = (req.body || {}) as { format?: string };
    const safeFormat = format === 'docx' ? 'docx' : 'pdf';

    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)))
      .limit(1);
    if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

    const convMessages = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, id), eq(messages.userId, dbUser.id)))
      .orderBy(asc(messages.id));

    if (!convMessages.length) {
      return res.status(400).json({ error: 'Esta conversa ainda não possui mensagens para exportar.' });
    }

    const sections = convMessages.map((msg) => {
      const roleLabel = msg.role === 'user' ? dbUser.displayName || 'Você' : 'KASH IA';
      const dateStr = new Date(msg.createdAt).toLocaleString('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const cleanBody = (msg.content || '')
        .replace(/<<<SAVED_FILE:[^>]+>>>/g, '')
        .replace(/<<<FILE:[\s\S]*?<<<END_FILE>>>/g, '[Arquivo gerado no Workspace]')
        .trim();
      const sourceLines = (msg.sources || []).length
        ? `\n\nFontes: ${(msg.sources || []).map((s) => `${s.title} (${s.uri})`).join(' · ')}`
        : '';

      return {
        heading: `${roleLabel} — ${dateStr}`,
        body: (cleanBody || '[Anexo/imagem]') + sourceLines,
      };
    });

    const doc = await generateRealDocument({
      format: safeFormat,
      filename: conv.title || 'conversa_kash_ia',
      title: conv.title || 'Conversa KASH IA',
      subtitle: `Exportado em ${new Date().toLocaleString('pt-BR')} · ${convMessages.length} mensagens`,
      sections,
    });

    const buffer = doc.isBinary
      ? Buffer.from(doc.storedContent, 'base64')
      : Buffer.from(doc.storedContent, 'utf8');

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(doc.filename)}"`
    );
    res.send(buffer);
  } catch (error) {
    console.error('Erro ao exportar conversa:', error);
    res.status(500).json({ error: 'Não foi possível exportar a conversa.' });
  }
});

// Export Canvas document or single response directly to PDF or Word (.docx)
app.post('/api/export-document', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { title, content, format } = (req.body || {}) as {
      title?: string;
      content?: string;
      format?: string;
    };
    const cleanContent = (content || '').trim();
    if (!cleanContent) {
      return res.status(400).json({ error: 'Conteúdo vazio para exportar.' });
    }
    const safeFormat = format === 'docx' ? 'docx' : format === 'md' ? 'md' : 'pdf';
    const doc = await generateRealDocument({
      format: safeFormat,
      filename: title?.trim() || 'documento_kash_canvas',
      title: title?.trim() || 'Documento KASH IA',
      subtitle: `Criado com KASH IA · ${new Date().toLocaleDateString('pt-BR')}`,
      content: cleanContent,
    });
    const buffer = doc.isBinary
      ? Buffer.from(doc.storedContent, 'base64')
      : Buffer.from(doc.storedContent, 'utf8');

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(doc.filename)}"`
    );
    res.send(buffer);
  } catch (error) {
    console.error('Erro ao exportar documento:', error);
    res.status(500).json({ error: 'Falha ao gerar o documento.' });
  }
});

// AI Precision Edit for Canvas Mode (edits selected section or full document cleanly)
app.post('/api/canvas/edit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { fullContent, selectedText, instruction, modelId } = (req.body || {}) as {
      fullContent?: string;
      selectedText?: string;
      instruction?: string;
      modelId?: string;
    };

    const cleanFull = (fullContent || '').trim();
    const cleanInstruction = (instruction || '').trim();
    const cleanSelected = (selectedText || '').trim();

    if (!cleanFull) {
      return res.status(400).json({ error: 'O documento no Canvas está vazio.' });
    }
    if (!cleanInstruction) {
      return res.status(400).json({ error: 'Informe o que deseja ajustar.' });
    }

    const safeModelId = resolveSafeModel(
      modelId || dbUser.preferences?.defaultModel || 'gemini-4-hydrogen'
    );
    const modelAccess = await checkModelAccess(dbUser.id, safeModelId);
    const effectiveModelId = modelAccess.allowed ? safeModelId : 'gemini-4-hydrogen';
    const modelCfg = resolveUniversalModel(effectiveModelId);

    const quota = await checkUserQuota(dbUser.id, 'chat', 0, modelCfg.id);
    if (!quota.allowed) {
      return res.status(429).json({
        error: quota.reason || 'Limite de uso atingido no seu plano atual.',
        upgradeRequired: true,
      });
    }

    const systemInstruction = cleanSelected
      ? [
          'Você é o editor de precisão do KASH Canvas.',
          'Sua tarefa é reescrever ou ajustar APENAS o TRECHO SELECIONADO fornecido pelo usuário, mantendo coerência com o restante do documento.',
          'REGRAS OBRIGATÓRIAS:',
          '1. Retorne SOMENTE o texto revisado que substituirá o trecho selecionado.',
          '2. NÃO inclua explicações, introduções ("Aqui está:"), aspas extras ou cercas ``` desnecessárias.',
          '3. Preserve o idioma, formatação Markdown e tom do documento.',
        ].join('\n')
      : [
          'Você é o editor de precisão do KASH Canvas.',
          'Sua tarefa é atualizar o documento completo conforme a instrução do usuário.',
          'REGRAS OBRIGATÓRIAS:',
          '1. Retorne SOMENTE o documento completo atualizado.',
          '2. NÃO inclua comentários fora do documento ou explicações.',
          '3. Preserve a formatação Markdown e qualidade técnica.',
        ].join('\n');

    const userPrompt = cleanSelected
      ? `DOCUMENTO COMPLETO (apenas contexto):\n"""\n${cleanFull.slice(0, 14000)}\n"""\n\nTRECHO SELECIONADO PARA EDITAR:\n"""\n${cleanSelected}\n"""\n\nINSTRUÇÃO DE AJUSTE:\n${cleanInstruction}\n\nRetorne APENAS o novo texto para substituir o trecho selecionado:`
      : `DOCUMENTO ATUAL:\n"""\n${cleanFull.slice(0, 18000)}\n"""\n\nINSTRUÇÃO DE AJUSTE:\n${cleanInstruction}\n\nRetorne APENAS o documento atualizado:`;

    const toolCtx: KashToolContext = {
      userId: dbUser.id,
      conversationId: 0,
      projectTitle: 'KASH Canvas',
      modelId: effectiveModelId,
      attachments: [],
      collectedSources: new Map(),
      collectedImages: [],
      collectedSavedFiles: [],
    };

    const result = await runUniversalChatWithTools({
      modelCfg,
      effectiveThinkingLevel: resolveEffectiveThinkingLevel(modelCfg, {
        message: userPrompt,
        tool: 'chat',
        attachmentsCount: 0,
      }),
      systemInstruction,
      history: [{ role: 'user', content: userPrompt, attachments: [] }],
      enableGoogleSearch: false,
      disableTools: true,
      toolCtx,
      onChunk: () => undefined,
    });

    const revisedText = (result.fullText || '').trim();
    if (!revisedText) {
      return res.status(502).json({ error: 'A IA não retornou alterações.' });
    }

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'chat',
      modelId: result.providerUsed || effectiveModelId,
      inputTokens: estimateTokens(userPrompt),
      outputTokens: estimateTokens(revisedText),
      detail: 'Edição no Modo Canvas',
    }).catch(() => undefined);

    res.json({
      revisedText,
      isPartialEdit: Boolean(cleanSelected),
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.delete('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await db.delete(conversations).where(eq(conversations.userId, dbUser.id));
    await db
      .delete(mediaAssets)
      .where(
        and(
          eq(mediaAssets.userId, dbUser.id),
          sql`NOT EXISTS (SELECT 1 FROM workspace_files wf WHERE wf.media_asset_id = ${mediaAssets.id})`
        )
      )
      .catch(() => undefined);
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao limpar conversas:', error);
    res.status(500).json({ error: 'Erro ao limpar todas as conversas.' });
  }
});

// Messages for a conversation (supports keyset pagination: ?limit=40&beforeId=123)
app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, dbUser.id)));
    if (!conv) return res.status(404).json({ error: 'Conversa não encontrada.' });

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(100, rawLimit) : 40;
    const rawBefore = Number(req.query.beforeId);
    const beforeId = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null;

    const whereCond = beforeId
      ? and(
          eq(messages.conversationId, id),
          eq(messages.userId, dbUser.id),
          lt(messages.id, beforeId)
        )
      : and(eq(messages.conversationId, id), eq(messages.userId, dbUser.id));

    const [descRows, countRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(whereCond)
        .orderBy(desc(messages.id))
        .limit(limit + 1),
      db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(messages)
        .where(and(eq(messages.conversationId, id), eq(messages.userId, dbUser.id))),
    ]);

    const hasMore = descRows.length > limit;
    const pageRows = hasMore ? descRows.slice(0, limit) : descRows;
    const ordered = pageRows.reverse();
    const nextBeforeId = hasMore && ordered.length > 0 ? ordered[0].id : null;

    res.json({
      conversation: conv,
      messages: ordered,
      hasMore,
      nextBeforeId,
      totalCount: countRows[0]?.cnt || ordered.length,
    });
  } catch (error) {
    console.error('Erro ao buscar mensagens:', error);
    res.status(500).json({ error: 'Falha ao carregar mensagens.' });
  }
});

interface ActiveChatRequestEntry {
  requestId: string;
  userId: number;
  conversationId?: number;
  controller: AbortController;
  interruptedByUser: boolean;
  startedAt: number;
}

const activeChatRequests = new Map<string, ActiveChatRequestEntry>();
const activeConvRequestKey = new Map<string, string>();

function mergeContinuationText(existing: string, continuation: string): string {
  const prev = existing || '';
  const next = continuation || '';
  if (!prev) return next;
  if (!next) return prev;
  // Avoid duplicating an overlapping sentence fragment if the model repeated up to 80 chars from the end
  const maxOverlap = Math.min(80, prev.length, next.length);
  for (let len = maxOverlap; len >= 12; len--) {
    const tail = prev.slice(-len);
    if (next.startsWith(tail)) {
      return prev + next.slice(len);
    }
  }
  const needsSpace =
    /[A-Za-zÀ-ÿ0-9,;:\)]$/.test(prev) && /^[A-Za-zÀ-ÿ0-9\(]/.test(next);
  return needsSpace ? `${prev} ${next}` : `${prev}${next}`;
}

app.post('/api/chat/cancel', requireAuth, (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const body = (req.body || {}) as { requestId?: string; conversationId?: number };
  const targetReqId =
    (typeof body.requestId === 'string' && body.requestId.trim()) ||
    (typeof body.conversationId === 'number'
      ? activeConvRequestKey.get(`${dbUser.id}:${body.conversationId}`)
      : undefined);

  if (!targetReqId) {
    return res.json({ ok: true, cancelled: false });
  }

  const entry = activeChatRequests.get(targetReqId);
  if (!entry || entry.userId !== dbUser.id) {
    return res.json({ ok: true, cancelled: false });
  }

  entry.interruptedByUser = true;
  if (!entry.controller.signal.aborted) {
    const abortErr = new Error('Geração interrompida pelo usuário.');
    abortErr.name = 'AbortError';
    entry.controller.abort(abortErr);
  }
  return res.json({ ok: true, cancelled: true, requestId: entry.requestId });
});

// Streaming Chat + Universal KASH Tools Engine + Multi-Provider Support
app.post('/api/chat/stream', requireAuth, async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const body = req.body as {
    requestId?: string;
    conversationId?: number;
    message?: string;
    tool?: ToolId;
    intelligenceMode?: IntelligenceMode;
    model?: string;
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
  };

  const VALID_MODES: IntelligenceMode[] = [
    'auto',
    'fast',
    'advanced',
    'reasoning',
    'coder',
    'creative',
    'research',
    'agent',
  ];
  const intelligenceMode: IntelligenceMode = VALID_MODES.includes(
    body.intelligenceMode as IntelligenceMode
  )
    ? (body.intelligenceMode as IntelligenceMode)
    : 'auto';

  const requestId =
    (typeof body.requestId === 'string' && body.requestId.trim().slice(0, 64)) ||
    (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].trim().slice(0, 64)) ||
    `req_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 6) : [];
  const tool: ToolId = (body.tool as ToolId) || 'chat';
  const userPlanForChat = await getOrCreateUserPlan(dbUser.id);
  let modelCfg =
    typeof body.model === 'string' && body.model.trim()
      ? resolveUniversalModel(body.model)
      : resolveUniversalModelForFeatures(
          dbUser.preferences?.defaultModel,
          userPlanForChat.allowedFeatures
        );
  let model = modelCfg.id;

  if (
    !rawMessage &&
    attachments.length === 0 &&
    !body.regenerateFromMessageId &&
    !body.continueFromMessageId
  ) {
    return res.status(400).json({ error: 'Envie uma mensagem ou anexo.' });
  }

  // Setup low-latency SSE headers
  req.setTimeout?.(0);
  res.setTimeout?.(0);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('X-Request-Id', requestId);
  res.socket?.setNoDelay?.(true);
  res.flushHeaders?.();

  let clientClosed = false;
  const activeAttemptController = new AbortController();
  const reqEntry: ActiveChatRequestEntry = {
    requestId,
    userId: dbUser.id,
    conversationId: body.conversationId,
    controller: activeAttemptController,
    interruptedByUser: false,
    startedAt: Date.now(),
  };

  // Abort any superseded concurrent stream for the same user+conversation
  const convKey = body.conversationId ? `${dbUser.id}:${body.conversationId}` : null;
  if (convKey) {
    const prevReqId = activeConvRequestKey.get(convKey);
    if (prevReqId && prevReqId !== requestId) {
      const prevEntry = activeChatRequests.get(prevReqId);
      if (prevEntry && !prevEntry.controller.signal.aborted) {
        prevEntry.interruptedByUser = true;
        const supersededErr = new Error('Nova solicitação iniciada nesta conversa.');
        supersededErr.name = 'AbortError';
        prevEntry.controller.abort(supersededErr);
      }
    }
    activeConvRequestKey.set(convKey, requestId);
  }
  activeChatRequests.set(requestId, reqEntry);

  const onConnectionClosed = () => {
    if (!res.writableEnded) {
      clientClosed = true;
      if (!activeAttemptController.signal.aborted) {
        const closeErr = new Error('Conexão encerrada pelo cliente.');
        closeErr.name = 'AbortError';
        activeAttemptController.abort(closeErr);
      }
    }
  };
  res.on('close', onConnectionClosed);
  req.on('aborted', onConnectionClosed);

  const sseHeartbeat = setInterval(() => {
    if (!res.writableEnded && !clientClosed) {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // ignore write errors on closing socket
      }
    }
  }, 8000);

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded && !clientClosed) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  sendEvent({ type: 'request', requestId });

  try {
    const modelAccess = await checkModelAccess(dbUser.id, model);
    if (!modelAccess.allowed) {
      sendEvent({
        type: 'error',
        error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || 'pro',
      });
      return res.end();
    }

    const reqToolFeature = getToolRequiredFeature(tool);
    if (reqToolFeature) {
      const toolAccess = await checkUserFeatureAccess(dbUser.id, reqToolFeature);
      if (!toolAccess.allowed) {
        sendEvent({
          type: 'error',
          error: toolAccess.reason || 'Esta ferramenta requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: toolAccess.requiredPlan || 'pro',
        });
        return res.end();
      }
    }

    const quota = await checkUserQuota(
      dbUser.id,
      tool === 'image_generation'
        ? 'image'
        : tool === 'video_generation'
        ? 'video'
        : 'chat',
      0,
      model
    );
    if (!quota.allowed) {
      sendEvent({
        type: 'error',
        error: quota.reason || 'Cota de utilização atingida.',
        upgradeRequired: true,
      });
      return res.end();
    }

    const userPrefs = { ...DEFAULT_USER_PREFERENCES, ...dbUser.preferences };
    const isEditingOrRegenerating = Boolean(
      body.editMessageId || body.regenerateFromMessageId || body.continueFromMessageId
    );

    // 1. Load conversation + history + memories
    let conversationId = body.conversationId;
    let convRecord: typeof conversations.$inferSelect | undefined;
    let priorHistory: Array<typeof messages.$inferSelect> = [];
    let activeMemories: Array<typeof memories.$inferSelect> = [];
    let continueTarget: typeof messages.$inferSelect | undefined;

    const memoriesQuery = userPrefs.memoryEnabled
      ? db
          .select()
          .from(memories)
          .where(and(eq(memories.userId, dbUser.id), eq(memories.active, true)))
          .orderBy(desc(memories.updatedAt))
          .limit(20)
      : Promise.resolve([] as Array<typeof memories.$inferSelect>);

    if (conversationId && !isEditingOrRegenerating) {
      const [foundConv, fetchedHistory, fetchedMemories] = await Promise.all([
        db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, conversationId), eq(conversations.userId, dbUser.id)))
          .then(([row]) => row),
        db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, conversationId),
              eq(messages.userId, dbUser.id)
            )
          )
          .orderBy(desc(messages.id))
          .limit(RECENT_HISTORY_WINDOW),
        memoriesQuery,
      ]);
      convRecord = foundConv;
      priorHistory = foundConv ? fetchedHistory.reverse() : [];
      activeMemories = fetchedMemories;
    } else if (conversationId) {
      const [foundConv, fetchedMemories] = await Promise.all([
        db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, conversationId), eq(conversations.userId, dbUser.id)))
          .then(([row]) => row),
        memoriesQuery,
      ]);
      convRecord = foundConv;
      activeMemories = fetchedMemories;
    } else {
      const autoTitle = rawMessage
        ? rawMessage.slice(0, 54) + (rawMessage.length > 54 ? '...' : '')
        : attachments[0]?.name || 'Nova conversa';
      const [[created], fetchedMemories] = await Promise.all([
        db
          .insert(conversations)
          .values({
            userId: dbUser.id,
            title: autoTitle,
            activeTool: tool,
            model,
          })
          .returning(),
        memoriesQuery,
      ]);
      convRecord = created;
      conversationId = created.id;
      activeMemories = fetchedMemories;
      sendEvent({ type: 'conversation', conversation: created });
    }

    if (!convRecord) {
      const autoTitle = rawMessage
        ? rawMessage.slice(0, 54) + (rawMessage.length > 54 ? '...' : '')
        : attachments[0]?.name || 'Nova conversa';
      const [created] = await db
        .insert(conversations)
        .values({
          userId: dbUser.id,
          title: autoTitle,
          activeTool: tool,
          model,
        })
        .returning();
      convRecord = created;
      conversationId = created.id;
      priorHistory = [];
      sendEvent({ type: 'conversation', conversation: created });
    }

    // 2. Handle Edit or Regenerate
    let activeUserMsg: typeof messages.$inferSelect | undefined;

    if (body.editMessageId) {
      const [targetMsg] = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.id, body.editMessageId),
            eq(messages.conversationId, convRecord.id),
            eq(messages.userId, dbUser.id),
            eq(messages.role, 'user')
          )
        );
      if (!targetMsg) {
        sendEvent({ type: 'error', error: 'Mensagem para edição não encontrada.' });
        return res.end();
      }
      await db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, convRecord.id),
            eq(messages.userId, dbUser.id),
            gte(messages.id, targetMsg.id)
          )
        );
      priorHistory = (
        await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, convRecord.id),
              eq(messages.userId, dbUser.id)
            )
          )
          .orderBy(desc(messages.id))
          .limit(24)
      ).reverse();
    } else if (body.regenerateFromMessageId) {
      const [assistantTarget] = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.id, body.regenerateFromMessageId),
            eq(messages.conversationId, convRecord.id),
            eq(messages.userId, dbUser.id),
            eq(messages.role, 'assistant')
          )
        );
      if (!assistantTarget) {
        sendEvent({ type: 'error', error: 'Resposta para regenerar não encontrada.' });
        return res.end();
      }
      await db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, convRecord.id),
            eq(messages.userId, dbUser.id),
            gte(messages.id, assistantTarget.id)
          )
        );
      priorHistory = (
        await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, convRecord.id),
              eq(messages.userId, dbUser.id)
            )
          )
          .orderBy(desc(messages.id))
          .limit(RECENT_HISTORY_WINDOW)
      ).reverse();
      activeUserMsg = priorHistory[priorHistory.length - 1];
    } else if (body.continueFromMessageId) {
      const [assistantTarget] = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.id, body.continueFromMessageId),
            eq(messages.conversationId, convRecord.id),
            eq(messages.userId, dbUser.id),
            eq(messages.role, 'assistant')
          )
        );
      if (!assistantTarget) {
        sendEvent({ type: 'error', error: 'Mensagem para continuar não encontrada.' });
        return res.end();
      }
      continueTarget = assistantTarget;
      priorHistory = (
        await db
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, convRecord.id),
              eq(messages.userId, dbUser.id),
              lt(messages.id, assistantTarget.id)
            )
          )
          .orderBy(desc(messages.id))
          .limit(RECENT_HISTORY_WINDOW)
      ).reverse();
      activeUserMsg = [...priorHistory].reverse().find((m) => m.role === 'user');
    }

    // 3. Persist user message (offloading binary attachment blobs to media_assets)
    let userInsertPromise: Promise<typeof messages.$inferSelect | undefined> = Promise.resolve(
      activeUserMsg
    );

    if (!body.regenerateFromMessageId && !continueTarget) {
      userInsertPromise = (async () => {
        const persistedAttachments = attachments.length
          ? await offloadAttachments({
              userId: dbUser.id,
              conversationId: convRecord!.id,
              attachments,
            })
          : [];
        const [insertedUser] = await db
          .insert(messages)
          .values({
            conversationId: convRecord!.id,
            userId: dbUser.id,
            role: 'user',
            content: rawMessage,
            toolUsed: tool,
            attachments: persistedAttachments,
            sources: [],
            generatedImages: [],
          })
          .returning();
        activeUserMsg = insertedUser;
        if (!res.writableEnded) {
          sendEvent({ type: 'user_message', message: insertedUser });
        }
        return insertedUser;
      })();

      if (convRecord.title === 'Nova conversa' && priorHistory.length === 0 && rawMessage) {
        const nextTitle = rawMessage.slice(0, 56) + (rawMessage.length > 56 ? '...' : '');
        void db
          .update(conversations)
          .set({ title: nextTitle, updatedAt: new Date() })
          .where(eq(conversations.id, convRecord.id))
          .returning()
          .then(([renamed]) => {
            if (renamed && !res.writableEnded) {
              sendEvent({ type: 'conversation', conversation: renamed });
            }
          })
          .catch(() => {});
      }
    }

    let activeProjectInstructions = '';
    if (convRecord.projectName) {
      const [matchedProject] = await db
        .select({ instructions: projects.instructions })
        .from(projects)
        .where(and(eq(projects.userId, dbUser.id), eq(projects.name, convRecord.projectName)))
        .limit(1);
      if (matchedProject?.instructions) {
        activeProjectInstructions = matchedProject.instructions;
      }
    }

    const scopedMemories = activeMemories.filter(
      (m) =>
        !m.projectName ||
        (convRecord?.projectName &&
          m.projectName.toLowerCase() === convRecord.projectName.toLowerCase())
    );

    // Rolling automatic summary for long conversations (strictly scoped to this conversation)
    let conversationSummary = convRecord.contextSummary || '';
    if (priorHistory.length >= RECENT_HISTORY_WINDOW && priorHistory[0]?.id) {
      conversationSummary = await ensureConversationContextSummary({
        conversationId: convRecord.id,
        userId: dbUser.id,
        currentSummary: conversationSummary,
        summarizedUpToMessageId: convRecord.summarizedUpToMessageId || 0,
        oldestRecentMessageId: priorHistory[0].id,
        signal: activeAttemptController.signal,
      }).catch(() => conversationSummary);
    }

    const intelligencePlan = buildExecutionPlan({
      message: rawMessage || activeUserMsg?.content || '',
      tool,
      intelligenceMode,
      attachments,
      explicitWebSearch: Boolean(body.useWebSearch),
      requestedModel: body.model || dbUser.preferences?.defaultModel,
      allowedFeatures: userPlanForChat.allowedFeatures,
      memories: scopedMemories.map((m) => ({
        content: m.content,
        category: m.category,
        projectName: m.projectName,
      })),
      projectName: convRecord.projectName || undefined,
    });

    if (intelligencePlan.modelDecision.selectedModel) {
      modelCfg = intelligencePlan.modelDecision.selectedModel;
      model = modelCfg.id;
    }

    const systemInstruction = buildOrchestratedSystemInstruction({
      baseParams: {
        tool,
        intelligenceMode,
        preferences: userPrefs,
        userName: dbUser.displayName,
        projectName: convRecord.projectName || undefined,
        projectInstructions: activeProjectInstructions || undefined,
        conversationSummary: conversationSummary || undefined,
      },
      plan: intelligencePlan,
    });

    // 4. Dedicated Image Generation mode (works regardless of selected LLM!)
    if (tool === 'image_generation') {
      const promptText =
        (body.regenerateFromMessageId ? activeUserMsg?.content : rawMessage) ||
        rawMessage ||
        'Crie uma imagem artística futurista.';
      const rawAtts = body.regenerateFromMessageId
        ? activeUserMsg?.attachments || attachments
        : attachments;

      try {
        checkToolRateLimit(dbUser.id, 'image');
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_image',
            label: 'Geração / Edição de Imagem',
            status: 'running',
          },
        });
        await userInsertPromise;
        let activeAtts = await hydrateAttachmentsForModel(rawAtts);
        if (!activeAtts.some((a) => a.dataBase64 && a.mimeType?.startsWith('image/'))) {
          for (let i = priorHistory.length - 1; i >= 0; i--) {
            const msgItem = priorHistory[i];
            if (msgItem.attachments?.some((a) => a.mimeType?.startsWith('image/') || Boolean(a.mediaUrl))) {
              const hydratedPrev = await hydrateAttachmentsForModel(msgItem.attachments);
              const prevImgs = hydratedPrev.filter(
                (a) => Boolean(a.dataBase64) && Boolean(a.mimeType?.startsWith('image/'))
              );
              if (prevImgs.length > 0) {
                activeAtts = [...activeAtts, prevImgs[prevImgs.length - 1]];
                break;
              }
            }
            const genUrls = Array.isArray(msgItem.generatedImages) ? msgItem.generatedImages : [];
            const lastUrl = genUrls[genUrls.length - 1];
            const mediaMatch =
              typeof lastUrl === 'string'
                ? lastUrl.match(/\/api\/media\/([a-zA-Z0-9_-]+)/)
                : null;
            if (mediaMatch?.[1]) {
              const asset = await getMediaAssetByToken(mediaMatch[1]);
              if (asset && asset.dataBase64 && asset.mimeType.startsWith('image/')) {
                activeAtts = [
                  ...activeAtts,
                  {
                    id: `carried-${mediaMatch[1]}`,
                    name: asset.filename || 'imagem_anterior.png',
                    mimeType: asset.mimeType,
                    sizeBytes: asset.sizeBytes,
                    dataBase64: asset.dataBase64,
                  },
                ];
                break;
              }
            }
          }
        }
        const imgRes = await generateUniversalImage({
          prompt: promptText,
          originalUserMessage: promptText,
          style: body.imageOptions?.style || 'padrao',
          aspectRatio: body.imageOptions?.aspectRatio || '1:1',
          quality: body.imageOptions?.quality || 'padrao',
          model: body.imageOptions?.model || 'auto',
          useUploadedImage: activeAtts.some((a) => a.mimeType.startsWith('image/')),
          attachments: activeAtts,
          signal: activeAttemptController.signal,
        });

        const storedImageUrls = await offloadGeneratedImages({
          userId: dbUser.id,
          conversationId: convRecord.id,
          images: imgRes.images,
        });

        const assistantText =
          imgRes.caption ||
          `Imagem gerada com sucesso para: "${promptText}" (${body.imageOptions?.aspectRatio || '1:1'} · ${imgRes.modelUsed}).`;

        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_image',
            label: 'Geração / Edição de Imagem',
            status: 'completed',
            detail: `${storedImageUrls.length} imagem(ns)`,
          },
        });
        sendEvent({ type: 'chunk', text: assistantText });
        if (storedImageUrls.length) {
          sendEvent({ type: 'images', images: storedImageUrls });
        }

        const [savedAssistant] = await db
          .insert(messages)
          .values({
            conversationId: convRecord.id,
            userId: dbUser.id,
            role: 'assistant',
            content: assistantText,
            toolUsed: tool,
            attachments: [],
            sources: [],
            generatedImages: storedImageUrls,
          })
          .returning();

        await db
          .update(conversations)
          .set({ updatedAt: new Date(), activeTool: tool, model })
          .where(eq(conversations.id, convRecord.id));

        await recordUsageLog({
          userId: dbUser.id,
          actionType: 'image',
          modelId: imgRes.modelUsed || 'gemini-3.1-flash-lite-image',
          inputTokens: estimateTokens(promptText),
          outputTokens: 320,
          detail: `Imagem no chat (${body.imageOptions?.aspectRatio || '1:1'})`,
        }).catch(() => undefined);

        sendEvent({
          type: 'done',
          assistantMessage: savedAssistant,
          savedFiles: [],
          newMemories: [],
        });
        return res.end();
      } catch (imgErr) {
        await userInsertPromise.catch(() => undefined);
        const formatted = formatGeminiError(imgErr);
        const safeMsg =
          formatted.status === 429 || formatted.status === 503 || formatted.status === 403
            ? 'A geração de imagens está temporariamente indisponível no momento. Tente novamente em instantes.'
            : formatted.message;
        sendEvent({ type: 'error', error: safeMsg });
        return res.end();
      }
    }

    // 4b. Dedicated Free Video Generation mode (works regardless of selected LLM!)
    if (tool === 'video_generation') {
      const promptText =
        (body.regenerateFromMessageId ? activeUserMsg?.content : rawMessage) ||
        rawMessage ||
        'Cena cinematográfica futurista em movimento suave';
      const rawAtts = body.regenerateFromMessageId
        ? activeUserMsg?.attachments || attachments
        : attachments;

      try {
        checkToolRateLimit(dbUser.id, 'image');
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_video',
            label:
              body.videoOptions?.model === 'capcut-studio'
                ? 'CapCut Studio · Vídeo IA + Edição'
                : 'Vídeos IA & CapCut Studio',
            status: 'running',
            detail: `${body.videoOptions?.aspectRatio || '16:9'} · ${body.videoOptions?.durationSeconds || 3}s`,
          },
        });
        await userInsertPromise;
        const activeAtts = await hydrateAttachmentsForModel(rawAtts);
        const vidRes = await generateUniversalVideo({
          prompt: promptText,
          aspectRatio: body.videoOptions?.aspectRatio || '16:9',
          durationSeconds: body.videoOptions?.durationSeconds || 3,
          model: body.videoOptions?.model || 'auto',
          filter: body.videoOptions?.filter || 'original',
          speed: body.videoOptions?.speed || 1,
          captionText: body.videoOptions?.captionText || '',
          useUploadedImage: activeAtts.some((a) => a.mimeType.startsWith('image/')),
          attachments: activeAtts,
          signal: activeAttemptController.signal,
        });

        const projectLabel =
          convRecord.projectName || convRecord.title.slice(0, 60) || 'Vídeos KASH IA';

        const savedVideo = await insertStoredWorkspaceFile({
          userId: dbUser.id,
          conversationId: convRecord.id,
          projectName: projectLabel,
          filename: vidRes.filename,
          mimeType: vidRes.mimeType,
          language: vidRes.mimeType === 'video/webm' ? 'webm' : 'mp4',
          content: vidRes.videoBuffer.toString('base64'),
          isBinary: true,
          sizeBytes: vidRes.videoBuffer.byteLength,
        });

        sendEvent({ type: 'file_created', file: savedVideo });
        const savedFilesList = [savedVideo];

        let srtMarker = '';
        if (vidRes.srtContent) {
          const [savedSrt] = await db
            .insert(workspaceFiles)
            .values({
              userId: dbUser.id,
              conversationId: convRecord.id,
              projectName: projectLabel,
              filename: vidRes.filename.replace(/\.(mp4|webm)$/i, '.srt'),
              mimeType: 'text/plain;charset=utf-8',
              language: 'text',
              content: vidRes.srtContent,
              isBinary: false,
              sizeBytes: Buffer.byteLength(vidRes.srtContent, 'utf8'),
            })
            .returning();
          if (savedSrt) {
            sendEvent({ type: 'file_created', file: savedSrt });
            savedFilesList.push(savedSrt);
            srtMarker = `\n<<<SAVED_FILE:${savedSrt.id}:${savedSrt.filename}:${savedSrt.mimeType}:${savedSrt.sizeBytes}>>>`;
          }
        }

        const fileCard = `<<<SAVED_FILE:${savedVideo.id}:${savedVideo.filename}:${savedVideo.mimeType}:${savedVideo.sizeBytes}>>>`;
        const isCapCut = vidRes.modelUsed.includes('capcut');
        const assistantText = `${
          isCapCut
            ? 'Vídeo processado no CapCut Studio com sucesso'
            : 'Vídeo gerado com sucesso'
        } para: "${promptText}" (${vidRes.aspectRatio} · ${vidRes.durationSeconds}s · ${vidRes.modelUsed}).\n\n${fileCard}${srtMarker}`;

        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_video',
            label: isCapCut ? 'CapCut Studio · Vídeo IA + Edição' : 'Vídeos IA & CapCut Studio',
            status: 'completed',
            detail: `${vidRes.durationSeconds}s · ${vidRes.aspectRatio} · ${vidRes.modelUsed}`,
          },
        });
        sendEvent({ type: 'chunk', text: assistantText });

        const [savedAssistant] = await db
          .insert(messages)
          .values({
            conversationId: convRecord.id,
            userId: dbUser.id,
            role: 'assistant',
            content: assistantText,
            toolUsed: tool,
            attachments: [],
            sources: [],
            generatedImages: [],
          })
          .returning();

        await db
          .update(conversations)
          .set({ updatedAt: new Date(), activeTool: tool, model })
          .where(eq(conversations.id, convRecord.id));

        await recordUsageLog({
          userId: dbUser.id,
          actionType: 'video',
          modelId: vidRes.modelUsed,
          inputTokens: estimateTokens(promptText),
          outputTokens: 600,
          detail: `Vídeo no chat (${vidRes.aspectRatio}, ${vidRes.durationSeconds}s, ${vidRes.modelUsed})`,
        }).catch(() => undefined);

        sendEvent({
          type: 'done',
          assistantMessage: savedAssistant,
          savedFiles: savedFilesList,
          newMemories: [],
        });
        return res.end();
      } catch (vidErr) {
        await userInsertPromise.catch(() => undefined);
        const isAborted = clientClosed || activeAttemptController.signal.aborted;
        if (isAborted) {
          sendEvent({ type: 'stopped', partialContent: '' });
          return res.end();
        }
        const msg =
          vidErr instanceof Error
            ? vidErr.message
            : 'Os motores gratuitos de vídeo estão temporariamente ocupados no momento. Tente novamente em instantes.';
        sendEvent({ type: 'error', error: msg });
        return res.end();
      }
    }

    // 5. Enrich attachments universally (hydrating any media_assets-backed attachments lazily)
    const currentUserContent =
      body.regenerateFromMessageId || continueTarget
        ? activeUserMsg?.content || rawMessage
        : rawMessage;
    const rawUserAttachments = await hydrateAttachmentsForModel(
      body.regenerateFromMessageId || continueTarget
        ? activeUserMsg?.attachments || []
        : attachments
    );

    const currentUserAttachments = await enrichAttachmentsForAnyModel(
      rawUserAttachments,
      modelCfg.supportsMultimodal
    );

    // Hydrate only recent prior turns that have visual/binary attachments if needed,
    // and strip internal SAVED_FILE/SRT_FILE markers so LLMs never mimic markers instead of invoking tools.
    const recentPriorHydrated = await Promise.all(
      priorHistory.map(async (m, idx) => {
        const atts = m.attachments || [];
        const needsHydration =
          idx >= priorHistory.length - 8 &&
          atts.some((a) => !a.dataBase64 && (typeof a.mediaAssetId === 'number' || Boolean(a.mediaUrl)));
        const cleanedContent =
          m.role === 'assistant'
            ? String(m.content || '')
                .replace(/<<<SAVED_FILE:\d+:([^:>]+):[^>]+>>>/g, '[Arquivo entregue anteriormente via ferramenta: $1]')
                .replace(/<<<SRT_FILE:[^>]+>>>/g, '')
            : m.content;
        return {
          role: m.role,
          content: cleanedContent,
          attachments: needsHydration ? await hydrateAttachmentsForModel(atts) : atts,
        };
      })
    );

    const rawTurnHistory = continueTarget
      ? [
          ...recentPriorHydrated,
          {
            role: 'assistant',
            content: continueTarget.content || '',
            attachments: [],
          },
          {
            role: 'user',
            content:
              'Continue exatamente de onde a resposta anterior foi interrompida, preservando o mesmo estilo, raciocínio e formatação Markdown/código/matemática, sem repetir o conteúdo já escrito.',
            attachments: [],
          },
        ]
      : body.regenerateFromMessageId
      ? recentPriorHydrated.map((m, idx) => ({
          role: m.role,
          content: m.content,
          attachments:
            idx === recentPriorHydrated.length - 1 ? currentUserAttachments : m.attachments,
        }))
      : [
          ...recentPriorHydrated,
          {
            role: 'user',
            content: currentUserContent,
            attachments: currentUserAttachments,
          },
        ];

    const fullTurnHistory = compactHistoryForContext(rawTurnHistory, 48000);

    const enableGoogleSearch =
      tool === 'web_search' ||
      intelligenceMode === 'research' ||
      Boolean(body.useWebSearch) ||
      intelligencePlan.enableWebSearch;
    const effectiveThinkingLevel = resolveEffectiveThinkingWithEngine(modelCfg, intelligencePlan, {
      message: currentUserContent,
      tool,
      attachmentsCount: currentUserAttachments.length,
      intelligenceMode,
    });

    const lowerForMemory = currentUserContent.toLowerCase();
    const hasMemoryCue =
      /\b(lembr|memoriz|meu nome|me chamo|prefiro|gosto de|odeio|trabalho como|sou |moro em|meu projeto|estudo|objetivo|sempre responda|nunca use)\b/i.test(
        lowerForMemory
      );
    let shouldExtractMemory =
      userPrefs.memoryEnabled &&
      !body.regenerateFromMessageId &&
      !continueTarget &&
      currentUserContent.trim().length >= 24 &&
      hasMemoryCue;

    if (shouldExtractMemory) {
      const memQuota = await checkUserQuota(dbUser.id, 'memory_create');
      if (!memQuota.allowed) {
        shouldExtractMemory = false;
      }
    }

    const memoryExtractionPromise = shouldExtractMemory
      ? extractMemoriesFromTurn({
          userMessage: currentUserContent,
          existingMemories: activeMemories.map((m) => m.content),
        })
          .then(async (extracted) => {
            if (!extracted.length) return [] as Array<typeof memories.$inferSelect>;
            const inserted = await Promise.all(
              extracted.map((mem) =>
                db
                  .insert(memories)
                  .values({
                    userId: dbUser.id,
                    content: mem.content,
                    category: mem.category,
                    sourceConversationId: convRecord!.id,
                    active: true,
                  })
                  .returning()
                  .then(([row]) => row)
              )
            );
            return inserted.filter(Boolean);
          })
          .catch(() => [] as Array<typeof memories.$inferSelect>)
      : Promise.resolve([] as Array<typeof memories.$inferSelect>);

    await userInsertPromise;
    if (clientClosed || activeAttemptController.signal.aborted) {
      return res.end();
    }

    let effectiveToolAttachments = [...currentUserAttachments];
    if (!effectiveToolAttachments.some((a) => Boolean(a.dataBase64) && Boolean(a.mimeType?.startsWith('image/')))) {
      for (let i = priorHistory.length - 1; i >= 0; i--) {
        const hydratedItem = recentPriorHydrated[i];
        const rawHistItem = priorHistory[i];
        const candidateAtts = hydratedItem?.attachments || rawHistItem?.attachments || [];
        if (candidateAtts.some((a) => a.mimeType?.startsWith('image/') || Boolean(a.mediaUrl))) {
          const hydratedPrev = candidateAtts.some(
            (a) => !a.dataBase64 && (typeof a.mediaAssetId === 'number' || Boolean(a.mediaUrl))
          )
            ? await hydrateAttachmentsForModel(candidateAtts)
            : candidateAtts;
          const prevImg = [...hydratedPrev]
            .reverse()
            .find((a) => Boolean(a.dataBase64) && Boolean(a.mimeType?.startsWith('image/')));
          if (prevImg) {
            effectiveToolAttachments.push(prevImg);
            break;
          }
        }
        const genUrls = Array.isArray(rawHistItem?.generatedImages) ? rawHistItem.generatedImages : [];
        const lastUrl = genUrls[genUrls.length - 1];
        const mediaMatch =
          typeof lastUrl === 'string'
            ? lastUrl.match(/\/api\/media\/([a-zA-Z0-9_-]+)/)
            : null;
        if (mediaMatch?.[1]) {
          const asset = await getMediaAssetByToken(mediaMatch[1]);
          if (asset && asset.dataBase64 && asset.mimeType.startsWith('image/')) {
            effectiveToolAttachments.push({
              id: `carried-${mediaMatch[1]}`,
              name: asset.filename || 'imagem_anterior.png',
              mimeType: asset.mimeType,
              sizeBytes: asset.sizeBytes,
              dataBase64: asset.dataBase64,
            });
            break;
          }
        }
      }
    }

    const toolCtx: KashToolContext = {
      userId: dbUser.id,
      conversationId: convRecord.id,
      projectTitle: convRecord.projectName || convRecord.title.slice(0, 60) || 'Projeto KASH',
      modelId: model,
      responseLanguage: userPrefs.responseLanguage,
      userMessage: currentUserContent,
      attachments: effectiveToolAttachments,
      imageOptions: body.imageOptions,
      videoOptions: body.videoOptions,
      collectedSources: new Map<string, GroundingSource>(),
      collectedImages: [],
      collectedSavedFiles: [],
      signal: activeAttemptController.signal,
      onToolEvent: (ev) => sendEvent({ type: 'tool_event', event: ev }),
      onFileCreated: (file) => sendEvent({ type: 'file_created', file }),
    };

    let streamedTextBuffer = '';

    const lowerPromptForDirectEdit = (currentUserContent || '').trim().toLowerCase();
    const hasImageForDirectEdit = effectiveToolAttachments.some(
      (a) => Boolean(a.dataBase64) && Boolean(a.mimeType?.startsWith('image/'))
    );
    const looksLikeQuestionOrOtherTask =
      /\b(como\s+(fa[cç]o|fazer|remover|aprimorar)|qual\s+(o\s+melhor|aplicativo|programa)|explique|o\s+que\s+[eé]|gere\s+(um\s+)?(pdf|docx|xlsx|pptx|v[ií]deo|clipe|c[oó]digo|site|app|planilha|slide)|crie\s+(um\s+)?(pdf|docx|xlsx|pptx|v[ií]deo|clipe|reels|site|app|aplicativo|planilha|slide)|fa[cç]a\s+(um\s+)?(v[ií]deo|clipe|reels|app|site|pdf|planilha)|em\s+v[ií]deo|no\s+v[ií]deo)\b/i.test(
        lowerPromptForDirectEdit
      );
    const isDirectBgCommand = isBgRemovalRequest(
      lowerPromptForDirectEdit,
      body.imageOptions?.style
    );
    const isDirectEnhanceCommand = isEnhance4kRequest(
      lowerPromptForDirectEdit,
      body.imageOptions?.style,
      hasImageForDirectEdit
    );
    const nonPhotoInterceptTools = new Set<ToolId>([
      'video_generation',
      'coding',
      'app_builder',
      'file_creation',
      'spreadsheet',
      'presentation',
      'diagram',
      'calculator',
      'sandbox',
    ]);

    let runResult: Awaited<ReturnType<typeof runUniversalChatWithTools>>;
    if (
      !nonPhotoInterceptTools.has(tool) &&
      !continueTarget &&
      hasImageForDirectEdit &&
      !looksLikeQuestionOrOtherTask &&
      (isDirectBgCommand || isDirectEnhanceCommand)
    ) {
      const label =
        isDirectBgCommand && isDirectEnhanceCommand
          ? 'Remoção de Fundo + Aprimoramento 4K'
          : isDirectBgCommand
          ? 'Remoção de Fundo (Recorte Neural)'
          : 'Aprimoramento 4K da Foto';
      checkToolRateLimit(dbUser.id, 'image');
      sendEvent({
        type: 'tool_event',
        event: {
          toolName: 'generate_image',
          label,
          status: 'running',
        },
      });
      try {
        const directImgRes = await generateUniversalImage({
          prompt: currentUserContent || (isDirectBgCommand ? 'remover fundo' : 'aprimorar foto para 4K'),
          originalUserMessage: currentUserContent,
          style: isDirectBgCommand
            ? 'remover_fundo'
            : isDirectEnhanceCommand
            ? 'aprimorar_4k'
            : body.imageOptions?.style || 'padrao',
          quality: isDirectEnhanceCommand ? 'alta' : body.imageOptions?.quality || 'alta',
          aspectRatio: body.imageOptions?.aspectRatio || '1:1',
          model: body.imageOptions?.model || 'auto',
          useUploadedImage: true,
          attachments: effectiveToolAttachments,
          signal: activeAttemptController.signal,
        });
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_image',
            label,
            status: 'completed',
            detail: directImgRes.modelUsed,
          },
        });
        await recordUsageLog({
          userId: dbUser.id,
          actionType: 'image',
          modelId: directImgRes.modelUsed || 'kash-4k-remaster',
          inputTokens: Math.max(1, Math.ceil((currentUserContent || '').length / 4)),
          outputTokens: 320,
          detail: label,
        }).catch(() => undefined);
        const captionMsg =
          directImgRes.caption ||
          (isDirectBgCommand
            ? 'Fundo removido mantendo o assunto principal da sua foto.'
            : 'Foto aprimorada para 4K preservando fielmente a imagem original.');
        streamedTextBuffer = captionMsg;
        sendEvent({ type: 'chunk', text: captionMsg });
        runResult = {
          fullText: captionMsg,
          sources: [],
          images: directImgRes.images,
          savedFiles: [],
          providerUsed: directImgRes.modelUsed,
        };
      } catch (directErr) {
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'generate_image',
            label,
            status: 'error',
            detail: directErr instanceof Error ? directErr.message : 'Alternando para IA...',
          },
        });
        runResult = await runUniversalChatWithTools({
          modelCfg,
          effectiveThinkingLevel,
          intelligenceMode,
          systemInstruction,
          history: fullTurnHistory,
          enableGoogleSearch,
          toolCtx,
          onChunk: (piece) => {
            if (piece) {
              streamedTextBuffer += piece;
              if (!clientClosed && !activeAttemptController.signal.aborted) {
                sendEvent({ type: 'chunk', text: piece });
              }
            }
          },
          signal: activeAttemptController.signal,
        });
      }
    } else {
      if (intelligenceMode === 'agent') {
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'agent_planner',
            label: 'Agente Autônomo · Planejamento',
            status: 'running',
            detail: 'Selecionando ferramentas e verificações',
          },
        });
      }
      runResult = await runUniversalChatWithTools({
        modelCfg,
        effectiveThinkingLevel,
        intelligenceMode,
        systemInstruction,
        history: fullTurnHistory,
        enableGoogleSearch,
        toolCtx,
        onChunk: (piece) => {
          if (piece) {
            streamedTextBuffer += piece;
            if (!clientClosed && !activeAttemptController.signal.aborted) {
              sendEvent({ type: 'chunk', text: piece });
            }
          }
        },
        signal: activeAttemptController.signal,
      });
      if (intelligenceMode === 'agent' && !clientClosed && !activeAttemptController.signal.aborted) {
        sendEvent({
          type: 'tool_event',
          event: {
            toolName: 'agent_planner',
            label: 'Agente Autônomo · Planejamento',
            status: 'completed',
            detail: 'Etapas concluídas',
          },
        });
      }
    }

    if (runResult.aborted || activeAttemptController.signal.aborted || reqEntry.interruptedByUser || clientClosed) {
      const partialCandidate = (streamedTextBuffer || runResult.fullText || '').trimEnd();
      let savedPartial: typeof messages.$inferSelect | null = null;
      if (partialCandidate.trim().length > 0) {
        try {
          if (continueTarget) {
            const mergedPartial = mergeContinuationText(continueTarget.content || '', partialCandidate);
            const [updatedPartial] = await db
              .update(messages)
              .set({
                content: mergedPartial,
                isPartial: true,
              })
              .where(and(eq(messages.id, continueTarget.id), eq(messages.userId, dbUser.id)))
              .returning();
            savedPartial = updatedPartial || null;
          } else {
            const [insertedPartial] = await db
              .insert(messages)
              .values({
                conversationId: convRecord.id,
                userId: dbUser.id,
                role: 'assistant',
                content: partialCandidate,
                toolUsed: tool,
                attachments: [],
                sources: runResult.sources,
                generatedImages: [],
                isPartial: true,
              })
              .returning();
            savedPartial = insertedPartial || null;
          }
          await db
            .update(conversations)
            .set({ updatedAt: new Date(), activeTool: tool, model })
            .where(eq(conversations.id, convRecord.id));
        } catch {
          savedPartial = null;
        }
      }
      sendEvent({
        type: 'aborted',
        requestId,
        assistantMessage: savedPartial,
        continuedMessageId: continueTarget?.id,
      });
      return res.end();
    }

    let fullText = runResult.fullText;
    const sources = runResult.sources;
    const generatedImages = await offloadGeneratedImages({
      userId: dbUser.id,
      conversationId: convRecord.id,
      images: runResult.images,
    });

    if (sources.length > 0) {
      sendEvent({ type: 'sources', sources });
    }
    if (generatedImages.length > 0) {
      sendEvent({ type: 'images', images: generatedImages });
    }

    if (!fullText.trim()) {
      fullText =
        generatedImages.length > 0
          ? 'Imagem gerada com sucesso.'
          : runResult.savedFiles.length > 0
          ? 'Arquivos gerados e disponibilizados para download na Biblioteca.'
          : continueTarget
          ? ''
          : 'Não obtive conteúdo textual para esta resposta. Tente reformular sua pergunta.';
      if (fullText) {
        sendEvent({ type: 'chunk', text: fullText });
      }
    }

    const engineCheck = verifyExecutionOutcome({
      intent: intelligencePlan.intent,
      fullText,
      sourcesCount: sources.length,
      imagesCount: generatedImages.length,
      savedFilesCount: runResult.savedFiles.length,
    });
    if (engineCheck.hasIncompleteCodeFence) {
      fullText = `${fullText.trimEnd()}\n\`\`\``;
    }

    // 6. Save any inline <<<FILE:...>>> blocks + auto-bundle ZIP if multi-file inline project
    let extractedFiles = extractGeneratedFiles(fullText);
    const hasAppHtmlInText = /<!doctype\s+html|<html[\s>]/i.test(fullText);
    if (
      extractedFiles.length === 0 &&
      runResult.savedFiles.length === 0 &&
      (hasAppHtmlInText ||
        (/\b(create_project|cri(e|ar)|ger(e|ar)|mont(e|ar)|desenvolv(a|er)|fa[cç]a|construa|build|make)\b/i.test(currentUserContent) &&
          /\b(app|aplicativo|site|p[aá]gina|projeto|painel|dashboard|jogo|calculadora|contador|cron[oô]metro|landing|sistema|html|pwa|web)\b/i.test(currentUserContent)))
    ) {
      extractedFiles = extractMarkdownProjectFallback(fullText);
    }
    const inlineSavedFiles: WorkspaceFileRow[] = extractedFiles.length
      ? await Promise.all(
          extractedFiles.map((f) => {
            const safeName = sanitizeFilename(f.filename);
            const mimeType = guessMimeType(safeName);
            const lang = guessLanguage(safeName, f.language);
            return db
              .insert(workspaceFiles)
              .values({
                userId: dbUser.id,
                conversationId: convRecord!.id,
                projectName: convRecord!.projectName || convRecord!.title.slice(0, 60) || 'Projeto KASH',
                filename: safeName,
                mimeType,
                language: lang,
                content: f.content,
                isBinary: false,
                sizeBytes: Buffer.byteLength(f.content, 'utf8'),
              })
              .returning()
              .then(([row]) => {
                sendEvent({ type: 'file_created', file: row });
                return row;
              });
          })
        )
      : [];

    if (
      extractedFiles.length >= 2 &&
      !runResult.savedFiles.some((f) => f.filename.toLowerCase().endsWith('.zip'))
    ) {
      const projTitle = convRecord.projectName || convRecord.title.slice(0, 50) || 'projeto_kash';
      const zipBase = projTitle.toLowerCase().replace(/[^a-z0-9-_]+/g, '_') || 'projeto_kash';
      const zipDoc = await generateRealDocument({
        format: 'zip',
        filename: `${zipBase}.zip`,
        title: projTitle,
        files: extractedFiles.map((ef) => ({ path: ef.filename, content: ef.content })),
      });
      const zipRow = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: convRecord.id,
        projectName: projTitle,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: 'zip',
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes,
      });
      inlineSavedFiles.push(zipRow);
      sendEvent({ type: 'file_created', file: zipRow });
    }

    const allSavedFiles = [...runResult.savedFiles, ...inlineSavedFiles];
    const validSavedIds = new Set(allSavedFiles.map((f) => String(f.id)));
    const sanitizedFullText = fullText
      .replace(/<<<SAVED_FILE:(\d+):([^:>]+):[^>]+>>>/g, (whole, fid) =>
        validSavedIds.has(fid) ? whole : ''
      )
      .trimEnd();

    // Append persistent download badges for tool-created files AND fallback-extracted project files
    const inlineCardsNeeded = inlineSavedFiles.filter(
      (f) => f.isBinary || !sanitizedFullText.includes('<<<FILE:')
    );
    const toolFileCards = [...runResult.savedFiles, ...inlineCardsNeeded]
      .filter((f) => !sanitizedFullText.includes(`<<<SAVED_FILE:${f.id}:`))
      .map(
        (f) => `<<<SAVED_FILE:${f.id}:${f.filename}:${f.mimeType}:${f.sizeBytes}>>>`
      );
    const finalChunkContent = toolFileCards.length
      ? `${sanitizedFullText}\n\n${toolFileCards.join('\n')}`
      : sanitizedFullText;

    let savedAssistant: typeof messages.$inferSelect;
    if (continueTarget) {
      const mergedFinal = mergeContinuationText(continueTarget.content || '', finalChunkContent);
      const mergedSources = Array.from(
        new Map(
          [...(continueTarget.sources || []), ...sources].map((s) => [s.uri, s])
        ).values()
      );
      const mergedImages = Array.from(
        new Set([...(continueTarget.generatedImages || []), ...generatedImages])
      );
      const [[updatedRow]] = await Promise.all([
        db
          .update(messages)
          .set({
            content: mergedFinal,
            sources: mergedSources,
            generatedImages: mergedImages,
            isPartial: false,
          })
          .where(and(eq(messages.id, continueTarget.id), eq(messages.userId, dbUser.id)))
          .returning(),
        db
          .update(conversations)
          .set({ updatedAt: new Date(), activeTool: tool, model })
          .where(eq(conversations.id, convRecord.id)),
      ]);
      savedAssistant = updatedRow;
    } else {
      const [[insertedRow]] = await Promise.all([
        db
          .insert(messages)
          .values({
            conversationId: convRecord.id,
            userId: dbUser.id,
            role: 'assistant',
            content: finalChunkContent,
            toolUsed: tool,
            attachments: [],
            sources,
            generatedImages,
            isPartial: false,
          })
          .returning(),
        db
          .update(conversations)
          .set({ updatedAt: new Date(), activeTool: tool, model })
          .where(eq(conversations.id, convRecord.id)),
      ]);
      savedAssistant = insertedRow;
    }

    const newMemories = shouldExtractMemory
      ? await Promise.race([
          memoryExtractionPromise,
          new Promise<Array<typeof memories.$inferSelect>>((resolve) =>
            setTimeout(() => resolve([]), 30)
          ),
        ])
      : [];

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'chat',
      modelId: runResult.providerUsed || model,
      inputTokens: estimateTokens(systemInstruction + currentUserContent),
      outputTokens: estimateTokens(finalChunkContent),
      detail: `Chat · ${tool}`,
    }).catch(() => undefined);

    const resolvedModelUsed = runResult.providerUsed || model;

    sendEvent({
      type: 'done',
      requestId,
      modelUsed: resolvedModelUsed,
      assistantMessage: {
        ...savedAssistant,
        modelUsed: resolvedModelUsed,
      },
      continuedMessageId: continueTarget?.id,
      savedFiles: allSavedFiles,
      newMemories,
    });
    res.end();
  } catch (error) {
    if (reqEntry.interruptedByUser || activeAttemptController.signal.aborted || clientClosed) {
      sendEvent({ type: 'aborted', requestId, assistantMessage: null });
      return res.end();
    }
    const diagnosis = diagnoseEngineError(error);
    if ([403, 404, 429, 503].includes(diagnosis.status)) {
      console.warn(`[KASH Engine ${diagnosis.status} · ${diagnosis.category}] (${requestId}) ${diagnosis.userMessage}`);
    } else {
      console.error(`Erro no KASH Intelligence Engine (${requestId}):`, error);
    }
    sendEvent({ type: 'error', requestId, error: diagnosis.userMessage });
    res.end();
  } finally {
    clearInterval(sseHeartbeat);
    res.off('close', onConnectionClosed);
    req.off('aborted', onConnectionClosed);
    activeChatRequests.delete(requestId);
    if (convKey && activeConvRequestKey.get(convKey) === requestId) {
      activeConvRequestKey.delete(convKey);
    }
  }
});

// Direct Image Generation endpoint
app.post('/api/images/generate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const imgFeature = await checkUserFeatureAccess(dbUser.id, 'image_generation');
    if (!imgFeature.allowed) {
      return res.status(403).json({
        error: imgFeature.reason || 'Geração de imagens indisponível neste plano.',
        upgradeRequired: true,
        requiredPlan: imgFeature.requiredPlan || 'pro',
      });
    }
    const quota = await checkUserQuota(dbUser.id, 'image');
    if (!quota.allowed) {
      return res.status(429).json({
        error: quota.reason || 'Cota de geração de imagens atingida.',
        upgradeRequired: true,
      });
    }

    const { prompt, aspectRatio, style, quality, model, referenceImageBase64, referenceMimeType } = req.body as {
      prompt?: string;
      aspectRatio?: string;
      style?: string;
      quality?: 'padrao' | 'alta';
      model?: string;
      referenceImageBase64?: string;
      referenceMimeType?: string;
    };

    if (!prompt?.trim()) {
      return res.status(400).json({ error: 'Descreva a imagem que deseja gerar.' });
    }

    const allowedRatios = ['1:1', '3:4', '4:3', '9:16', '16:9'];
    const safeRatio = allowedRatios.includes(aspectRatio || '') ? aspectRatio : '1:1';
    const refAtts: MessageAttachment[] =
      referenceImageBase64 && referenceMimeType
        ? [
            {
              id: 'ref-img',
              name: 'reference',
              mimeType: referenceMimeType,
              sizeBytes: referenceImageBase64.length,
              dataBase64: referenceImageBase64,
            },
          ]
        : [];

    const imgRes = await generateUniversalImage({
      prompt: prompt.trim(),
      style: style || 'padrao',
      aspectRatio: safeRatio,
      quality: quality === 'alta' ? 'alta' : 'padrao',
      model: model || 'auto',
      useUploadedImage: refAtts.length > 0,
      attachments: refAtts,
    });

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'image',
      modelId: imgRes.modelUsed || 'gemini-3.1-flash-lite-image',
      inputTokens: estimateTokens(prompt),
      outputTokens: 320,
      detail: `Geração direta (${safeRatio})`,
    }).catch(() => undefined);

    res.json({ images: imgRes.images, caption: imgRes.caption, modelUsed: imgRes.modelUsed });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Audio Transcription via Gemini 3.5 Transcribe (Interactions API v1beta)
app.post('/api/audio/transcribe', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { audioBase64, mimeType, language } = req.body as {
      audioBase64?: string;
      mimeType?: string;
      language?: string;
    };

    if (!audioBase64) {
      return res.status(400).json({ error: 'Áudio não enviado.' });
    }

    const preferredLang = language || dbUser.preferences?.responseLanguage || 'pt-BR';
    const text = await transcribeAudioBufferWithGemini(
      audioBase64,
      mimeType || 'audio/webm',
      undefined,
      preferredLang
    );
    res.json({ text });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Text-to-Speech via Gemini 3.8 Flash Lite TTS (Interactions API v1beta)
app.post('/api/audio/tts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { text, voiceName, language } = req.body as {
      text?: string;
      voiceName?: string;
      language?: string;
    };

    if (!text?.trim()) {
      return res.status(400).json({ error: 'Texto vazio para leitura.' });
    }

    const cleanText = text
      .replace(/<<<FILE:[\s\S]*?<<<END_FILE>>>/g, 'Arquivo gerado na área de trabalho.')
      .replace(/<<<SAVED_FILE:[^>]+>>>/g, '')
      .replace(/```[\s\S]*?```/g, 'Bloco de código.')
      .replace(/[#*_`>]/g, '')
      .trim()
      .slice(0, 2500);

    const safeVoice = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(
      voiceName || ''
    )
      ? voiceName!
      : dbUser.preferences?.voiceName || 'Kore';

    const targetLanguage = language || dbUser.preferences?.responseLanguage || 'pt-BR';

    const audioRes = await generateUniversalAudio({
      mode: 'tts',
      text: cleanText,
      voice: safeVoice,
      language: targetLanguage,
    });

    res.json({
      audioDataUrl: `data:${audioRes.mimeType};base64,${audioRes.audioBuffer.toString('base64')}`,
      voiceName: safeVoice,
      modelUsed: audioRes.modelUsed,
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Persistent Memories CRUD
app.get('/api/memories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const list = await db
      .select()
      .from(memories)
      .where(eq(memories.userId, dbUser.id))
      .orderBy(desc(memories.updatedAt));
    res.json({ memories: list });
  } catch (error) {
    console.error('Erro ao listar memórias:', error);
    res.status(500).json({ error: 'Falha ao carregar memórias.' });
  }
});

app.post('/api/memories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { content, category, projectName } = req.body as {
      content?: string;
      category?: string;
      projectName?: string;
    };
    if (!content?.trim()) {
      return res.status(400).json({ error: 'Informe o conteúdo da memória.' });
    }

    const memQuota = await checkUserQuota(dbUser.id, 'memory_create');
    if (!memQuota.allowed) {
      return res.status(403).json({
        error: memQuota.reason || 'Limite de memórias do plano gratuito atingido.',
        upgradeRequired: true,
        requiredPlan: 'pro',
      });
    }

    if (typeof projectName === 'string' && projectName.trim()) {
      const advMem = await checkUserFeatureAccess(dbUser.id, 'advanced_memory');
      if (!advMem.allowed) {
        return res.status(403).json({
          error: advMem.reason || 'Memória segmentada por projeto requer o plano KASH PRO ou ULTRA.',
          upgradeRequired: true,
          requiredPlan: 'pro',
        });
      }
    }

    const safeCategory = ['perfil', 'preferencia', 'projeto', 'estudo', 'geral'].includes(
      category || ''
    )
      ? category!
      : 'geral';
    const [created] = await db
      .insert(memories)
      .values({
        userId: dbUser.id,
        content: content.trim().slice(0, 600),
        category: safeCategory,
        projectName: typeof projectName === 'string' ? projectName.trim().slice(0, 80) : '',
        active: true,
      })
      .returning();
    res.status(201).json({ memory: created });
  } catch (error) {
    console.error('Erro ao criar memória:', error);
    res.status(500).json({ error: 'Não foi possível salvar a memória.' });
  }
});

app.patch('/api/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(memories)
      .where(and(eq(memories.id, id), eq(memories.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: 'Memória não encontrada.' });

    const { content, category, active, projectName } = req.body as {
      content?: string;
      category?: string;
      active?: boolean;
      projectName?: string;
    };

    const [updated] = await db
      .update(memories)
      .set({
        content: typeof content === 'string' && content.trim() ? content.trim().slice(0, 600) : existing.content,
        category: ['perfil', 'preferencia', 'projeto', 'estudo', 'geral'].includes(category || '')
          ? category!
          : existing.category,
        projectName:
          typeof projectName === 'string' ? projectName.trim().slice(0, 80) : existing.projectName,
        active: typeof active === 'boolean' ? active : existing.active,
        updatedAt: new Date(),
      })
      .where(and(eq(memories.id, id), eq(memories.userId, dbUser.id)))
      .returning();

    res.json({ memory: updated });
  } catch (error) {
    console.error('Erro ao atualizar memória:', error);
    res.status(500).json({ error: 'Erro ao atualizar memória.' });
  }
});

app.delete('/api/memories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(memories)
      .where(and(eq(memories.id, id), eq(memories.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Memória não encontrada.' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao excluir memória:', error);
    res.status(500).json({ error: 'Erro ao excluir memória.' });
  }
});

app.delete('/api/memories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await db.delete(memories).where(eq(memories.userId, dbUser.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao limpar memórias:', error);
    res.status(500).json({ error: 'Erro ao limpar memórias.' });
  }
});

// Workspace Files & Projects CRUD (lightweight list + on-demand detail + Range streaming download)
app.get('/api/files', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const list = await db
      .select({
        id: workspaceFiles.id,
        userId: workspaceFiles.userId,
        conversationId: workspaceFiles.conversationId,
        projectName: workspaceFiles.projectName,
        folderPath: workspaceFiles.folderPath,
        filename: workspaceFiles.filename,
        mimeType: workspaceFiles.mimeType,
        language: workspaceFiles.language,
        content: sql<string>`CASE WHEN ${workspaceFiles.isBinary} OR ${workspaceFiles.mediaAssetId} IS NOT NULL OR ${workspaceFiles.sizeBytes} > 65536 THEN '' ELSE ${workspaceFiles.content} END`,
        isBinary: workspaceFiles.isBinary,
        sizeBytes: workspaceFiles.sizeBytes,
        mediaAssetId: workspaceFiles.mediaAssetId,
        mediaUrl: workspaceFiles.mediaUrl,
        hasContent: sql<boolean>`${workspaceFiles.sizeBytes} > 0`,
        createdAt: workspaceFiles.createdAt,
        updatedAt: workspaceFiles.updatedAt,
      })
      .from(workspaceFiles)
      .where(eq(workspaceFiles.userId, dbUser.id))
      .orderBy(desc(workspaceFiles.updatedAt));
    res.json({ files: list });
  } catch (error) {
    console.error('Erro ao listar arquivos:', error);
    res.status(500).json({ error: 'Falha ao carregar arquivos da área de trabalho.' });
  }
});

app.get('/api/files/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [file] = await db
      .select()
      .from(workspaceFiles)
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)))
      .limit(1);
    if (!file) return res.status(404).json({ error: 'Arquivo não encontrado.' });

    res.json({
      file: {
        ...file,
        content: file.isBinary ? '' : file.content,
        hasContent: file.sizeBytes > 0,
      },
    });
  } catch (error) {
    console.error('Erro ao carregar arquivo:', error);
    res.status(500).json({ error: 'Falha ao carregar arquivo.' });
  }
});

app.post('/api/files', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { filename, projectName, folderPath, content, language, mimeType, conversationId } =
      req.body as {
        filename?: string;
        projectName?: string;
        folderPath?: string;
        content?: string;
        language?: string;
        mimeType?: string;
        conversationId?: number;
      };

    if (!filename?.trim()) {
      return res.status(400).json({ error: 'Nome do arquivo é obrigatório.' });
    }

    const safeName = sanitizeFilename(filename);
    const bodyText = typeof content === 'string' ? content : '';

    const [created] = await db
      .insert(workspaceFiles)
      .values({
        userId: dbUser.id,
        conversationId: typeof conversationId === 'number' ? conversationId : null,
        projectName:
          typeof projectName === 'string' && projectName.trim()
            ? projectName.trim().slice(0, 80)
            : 'Projeto Principal',
        folderPath:
          typeof folderPath === 'string' && folderPath.trim()
            ? `/${folderPath.trim().replace(/^\/+|\/+$/g, '')}`
            : '/',
        filename: safeName,
        mimeType: mimeType || guessMimeType(safeName),
        language: language || guessLanguage(safeName),
        content: bodyText,
        isBinary: false,
        sizeBytes: Buffer.byteLength(bodyText, 'utf8'),
      })
      .returning();

    res.status(201).json({ file: created });
  } catch (error) {
    console.error('Erro ao salvar arquivo:', error);
    res.status(500).json({ error: 'Não foi possível criar o arquivo.' });
  }
});

app.get('/api/files/:id/download', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [file] = await db
      .select()
      .from(workspaceFiles)
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)))
      .limit(1);

    if (!file) {
      return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }

    const buffer = await readWorkspaceFileBuffer(file);
    const forceAttachment = req.query.inline !== '1';
    return sendBufferWithRange(req, res, buffer, file.mimeType, file.filename, {
      forceAttachment,
      cacheImmutable: false,
    });
  } catch (error) {
    console.error('Erro ao baixar arquivo:', error);
    res.status(500).json({ error: 'Falha ao baixar arquivo.' });
  }
});

// Compile and download an installable PWA ZIP package from chat or Studio project files
app.post('/api/projects/pwa-bundle', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const body = (req.body || {}) as {
      projectName?: string;
      files?: Array<{ filename?: string; path?: string; content?: string }>;
      fileIds?: number[];
    };

    const fileMap = new Map<string, { filename: string; content: string }>();
    let inferredProjectName = typeof body.projectName === 'string' ? body.projectName.trim() : '';

    if (Array.isArray(body.fileIds) && body.fileIds.length > 0) {
      const cleanIds = Array.from(
        new Set(
          body.fileIds
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0)
        )
      ).slice(0, 40);

      for (const fileId of cleanIds) {
        const [row] = await db
          .select()
          .from(workspaceFiles)
          .where(and(eq(workspaceFiles.id, fileId), eq(workspaceFiles.userId, dbUser.id)))
          .limit(1);
        if (!row) continue;
        if (row.isBinary || /\.(zip|mp4|webm|png|jpg|jpeg|pdf|docx|xlsx|pptx)$/i.test(row.filename)) {
          continue;
        }
        if (!inferredProjectName && row.projectName) {
          inferredProjectName = row.projectName;
        }
        const buf = await readWorkspaceFileBuffer(row);
        const content = buf.toString('utf8');
        if (content.trim()) {
          fileMap.set(row.filename.toLowerCase(), {
            filename: sanitizeFilename(row.filename),
            content,
          });
        }
      }
    }

    if (Array.isArray(body.files)) {
      for (const item of body.files.slice(0, 40)) {
        const rawName = String(item?.filename || item?.path || '').trim();
        const content = typeof item?.content === 'string' ? item.content : '';
        if (!rawName || !content.trim()) continue;
        if (/\.(zip|mp4|webm|pdf|docx|xlsx|pptx)$/i.test(rawName)) continue;
        const safeName = sanitizeFilename(rawName);
        fileMap.set(safeName.toLowerCase(), {
          filename: safeName,
          content,
        });
      }
    }

    const sourceFiles = Array.from(fileMap.values());
    if (sourceFiles.length === 0) {
      return res.status(400).json({
        error: 'Nenhum arquivo HTML/CSS/JS ou React válido encontrado para gerar o PWA.',
      });
    }

    const { buffer: zipBuffer, filename: zipFilename } = await buildPwaPackageZip({
      projectName: inferredProjectName || 'App KASH IA',
      files: sourceFiles,
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(zipFilename)}"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (error) {
    console.error('Erro ao gerar pacote PWA:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Falha ao gerar pacote PWA.',
    });
  }
});

// Direct Universal Utilities endpoint (Calculator, Sandbox, File Converter, Real Document Export, Android APK ZIP)
app.post('/api/tools/execute', requireAuth, async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const dbUser = req.dbUser!;
  try {
    const { action, payload } = req.body as {
      action?: string;
      payload?: Record<string, unknown>;
    };
    const data = payload && typeof payload === 'object' ? payload : {};

    checkToolRateLimit(dbUser.id, 'tool');

    if (action === 'calculator') {
      const calc = runSmartCalculator(String(data.expression || ''));
      logToolAudit({
        userId: dbUser.id,
        modelId: 'direct-tool',
        toolName: 'smart_calculator',
        status: calc.ok ? 'success' : 'error',
        durationMs: Date.now() - startedAt,
        detail: calc.expression,
      });
      return res.json(calc);
    }

    if (action === 'sandbox') {
      const appAccess = await checkUserFeatureAccess(dbUser.id, 'app_builder');
      if (!appAccess.allowed) {
        return res.status(403).json({
          error: appAccess.reason || 'Sandbox de código requer o plano KASH PRO ou ULTRA.',
          upgradeRequired: true,
          requiredPlan: appAccess.requiredPlan || 'pro',
        });
      }
      checkToolRateLimit(dbUser.id, 'sandbox');
      const result = await runIsolatedCodeSandboxAsync({
        code: String(data.code || ''),
        language: typeof data.language === 'string' ? data.language : 'javascript',
        testCode: typeof data.testCode === 'string' ? data.testCode : undefined,
      });
      logToolAudit({
        userId: dbUser.id,
        modelId: 'direct-tool',
        toolName: 'execute_code_sandbox',
        status: result.ok ? 'success' : 'error',
        durationMs: result.durationMs,
      });
      return res.json(result);
    }

    if (action === 'convert_file') {
      const docAccess = await checkUserFeatureAccess(dbUser.id, 'document_generation');
      if (!docAccess.allowed) {
        return res.status(403).json({
          error: docAccess.reason || 'Conversão de documentos requer o plano KASH PRO ou ULTRA.',
          upgradeRequired: true,
          requiredPlan: docAccess.requiredPlan || 'pro',
        });
      }
      const fileId = Number(data.fileId);
      const targetFormat = String(data.targetFormat || 'pdf').toLowerCase() as SupportedDocumentFormat;
      if (!Number.isInteger(fileId)) {
        return res.status(400).json({ error: 'Arquivo inválido.' });
      }
      const [source] = await db
        .select()
        .from(workspaceFiles)
        .where(and(eq(workspaceFiles.id, fileId), eq(workspaceFiles.userId, dbUser.id)))
        .limit(1);
      if (!source) return res.status(404).json({ error: 'Arquivo não encontrado.' });
      if (source.isBinary) {
        return res.status(400).json({ error: 'Selecione um arquivo textual/código para converter.' });
      }

      const generated = await generateRealDocument({
        format: targetFormat,
        filename: source.filename,
        title: source.filename,
        content: source.content,
      });

      const saved = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: source.conversationId,
        projectName: source.projectName,
        filename: generated.filename,
        mimeType: generated.mimeType,
        language: generated.language,
        content: generated.storedContent,
        isBinary: generated.isBinary,
        sizeBytes: generated.sizeBytes,
      });

      return res.status(201).json({ file: saved });
    }

    if (action === 'generate_document') {
      const docAccess = await checkUserFeatureAccess(dbUser.id, 'document_generation');
      if (!docAccess.allowed) {
        return res.status(403).json({
          error: docAccess.reason || 'Geração de documentos requer o plano KASH PRO ou ULTRA.',
          upgradeRequired: true,
          requiredPlan: docAccess.requiredPlan || 'pro',
        });
      }
      const ctx: KashToolContext = {
        userId: dbUser.id,
        conversationId: typeof data.conversationId === 'number' ? data.conversationId : 0,
        projectTitle: typeof data.projectName === 'string' ? data.projectName : 'Documentos KASH',
        modelId: 'direct-tool',
        attachments: [],
        collectedSources: new Map(),
        collectedImages: [],
        collectedSavedFiles: [],
      };
      const result = await executeKashTool('generate_document', data, ctx);
      if (!result.ok) {
        return res.status(400).json({ error: String(result.data.error || 'Falha ao gerar arquivo.') });
      }
      return res.status(201).json({
        result: result.data,
        file: ctx.collectedSavedFiles[0] || null,
      });
    }

    if (action === 'export_android_zip') {
      const appAccess = await checkUserFeatureAccess(dbUser.id, 'app_builder');
      if (!appAccess.allowed) {
        return res.status(403).json({
          error: appAccess.reason || 'Exportação Android APK requer o plano KASH PRO ou ULTRA.',
          upgradeRequired: true,
          requiredPlan: appAccess.requiredPlan || 'pro',
        });
      }
      const projectName =
        typeof data.projectName === 'string' && data.projectName.trim()
          ? data.projectName.trim()
          : 'MeuAppKash';
      const userFiles = await db
        .select()
        .from(workspaceFiles)
        .where(eq(workspaceFiles.userId, dbUser.id));
      const projectFiles = userFiles.filter(
        (f) => !f.isBinary && (projectName === 'Todos' || f.projectName === projectName)
      );
      if (!projectFiles.length) {
        return res.status(400).json({ error: 'Nenhum arquivo de código encontrado neste projeto.' });
      }
      const scaffolded = buildAndroidCapacitorScaffold({
        appName: projectName,
        packageId:
          typeof data.packageId === 'string' ? data.packageId : 'com.kashia.app',
        files: projectFiles.map((f) => ({ path: f.filename, content: f.content })),
      });
      const slug = projectName.toLowerCase().replace(/[^a-z0-9-_]+/g, '_') || 'android_kash';
      const zipDoc = await generateRealDocument({
        format: 'zip',
        filename: `${slug}_android_apk.zip`,
        title: projectName,
        files: scaffolded,
      });
      const saved = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: null,
        projectName,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: 'zip',
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes,
      });
      return res.status(201).json({ file: saved });
    }

    return res.status(400).json({ error: 'Ação de ferramenta inválida.' });
  } catch (error) {
    console.error('Erro em /api/tools/execute:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Falha ao executar ferramenta.',
    });
  }
});

app.patch('/api/files/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(workspaceFiles)
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: 'Arquivo não encontrado.' });

    const { filename, projectName, folderPath, content } = req.body as {
      filename?: string;
      projectName?: string;
      folderPath?: string;
      content?: string;
    };

    const nextFilename = filename?.trim() ? sanitizeFilename(filename) : existing.filename;
    const nextContent = !existing.isBinary && typeof content === 'string' ? content : existing.content;

    const [updated] = await db
      .update(workspaceFiles)
      .set({
        filename: nextFilename,
        projectName: projectName?.trim() ? projectName.trim().slice(0, 80) : existing.projectName,
        folderPath:
          typeof folderPath === 'string'
            ? folderPath.trim()
              ? `/${folderPath.trim().replace(/^\/+|\/+$/g, '')}`
              : '/'
            : existing.folderPath,
        content: nextContent,
        language: existing.isBinary ? existing.language : guessLanguage(nextFilename, existing.language),
        mimeType: existing.isBinary ? existing.mimeType : guessMimeType(nextFilename),
        sizeBytes: existing.isBinary
          ? existing.sizeBytes
          : Buffer.byteLength(nextContent, 'utf8'),
        updatedAt: new Date(),
      })
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)))
      .returning();

    res.json({ file: updated });
  } catch (error) {
    console.error('Erro ao atualizar arquivo:', error);
    res.status(500).json({ error: 'Não foi possível atualizar o arquivo.' });
  }
});

app.delete('/api/files/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(workspaceFiles)
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Arquivo não encontrado.' });

    await cleanupOrphanMediaAsset(dbUser.id, deleted[0].mediaAssetId ?? null).catch(
      () => undefined
    );
    res.json({ ok: true });
  } catch (error) {
    console.error('Erro ao excluir arquivo:', error);
    res.status(500).json({ error: 'Erro ao excluir arquivo.' });
  }
});

app.get('/api/system/capabilities', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const chromePath = await resolveChromeHeadlessPath();
    const pythonAvailable = fs.existsSync('/usr/bin/python3');
    const ffmpegAvailable = fs.existsSync('/usr/bin/ffmpeg');
    const geminiReady = isProviderConfigured('gemini');
    const status: SystemCapabilitiesStatus = {
      providers: {
        gemini: geminiReady,
        openai: isProviderConfigured('openai'),
        anthropic: isProviderConfigured('anthropic'),
        groq: isProviderConfigured('groq'),
        openrouter: isProviderConfigured('openrouter'),
        cohere: isProviderConfigured('cohere'),
      },
      engines: {
        tts: geminiReady,
        stt: geminiReady,
        music: geminiReady,
        image: geminiReady || Boolean(process.env.HF_TOKEN?.trim()),
        videoAi: geminiReady || Boolean(process.env.HF_TOKEN?.trim()),
        uiMotionVideo: Boolean(chromePath && ffmpegAvailable),
        ffmpeg: ffmpegAvailable,
        pythonSandbox: pythonAvailable,
        jsSandbox: true,
        documents: true,
        pwaExport: true,
        stripe: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      },
    };
    res.json(status);
  } catch (err) {
    console.error('Erro ao ler capacidades do sistema:', err);
    res.status(500).json({ error: 'Não foi possível verificar os motores da plataforma.' });
  }
});

app.use('/api/v1', kashPlatformRouter);
app.use('/api', platformRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Rota de API não encontrada.' });
});

app.use(
  '/api',
  (
    err: { status?: number; message?: string },
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const status = typeof err?.status === 'number' && err.status >= 400 ? err.status : 500;
    res.status(status).json({
      error: err?.message || 'Erro interno ao processar requisição da API.',
    });
  }
);

// Start Vite dev middleware or serve built static files
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    let viteMw: express.RequestHandler | null = null;
    const viteReadyPromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true, hmr: false, watch: null },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMw = vite.middlewares;
        return vite.middlewares;
      });

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(`const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url) {
  return url;
}
const BaseEl = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
export class ErrorOverlay extends BaseEl {}
`);
    });

    app.use((req, res, next) => {
      if (req.method === 'GET' && req.headers.accept?.includes('text/html')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      if (viteMw) return viteMw(req, res, next);
      viteReadyPromise.then((mw) => mw(req, res, next)).catch(next);
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'manifest.webmanifest' || base === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`KASH IA server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 300_000;
  httpServer.headersTimeout = 65_000;
  httpServer.keepAliveTimeout = 65_000;
  attachLiveVoiceWebSocket(httpServer);
  startAutomationScheduler();
  triggerProviderAvailabilityProbe(false);
}

startServer().catch((err) => {
  console.error('Failed to start KASH IA server:', err);
  process.exit(1);
});
