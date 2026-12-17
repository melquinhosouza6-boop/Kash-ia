import crypto from 'node:crypto';
import { Router } from 'express';
import { ThinkingLevel } from '@google/genai';
import { and, desc, eq, sql } from 'drizzle-orm';
import JSZip from 'jszip';
import { db } from '../db/index.ts';
import {
  agentRuns,
  agents,
  automationRuns,
  automations,
  conversations,
  integrations,
  marketplaceInstalls,
  marketplaceItems,
  mediaAssets,
  memories,
  notifications,
  projects,
  workspaceFiles,
  type MessageAttachment,
  type ProjectTask,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { encryptSecretJson } from '../lib/session.ts';
import {
  isProviderConfigured,
  resolveUniversalModel,
  runGeminiStudioStructuredApp,
  runUniversalChatWithTools,
} from '../lib/aiProviders.ts';
import { extractGeneratedFiles, formatGeminiError } from '../lib/gemini.ts';
import { generateUniversalVideo, type KashToolContext } from '../lib/kashToolsEngine.ts';
import {
  enhanceEditsPhotoAsset,
  listUserEditsMediaPool,
  probeMediaDurationSec,
  renderKashEditsTimeline,
  runKashEditsAiDirector,
  type AudioTrackInput,
  type CaptionSegmentInput,
  type EditAspectRatio,
  type EditCaptionPosition,
  type EditCaptionStyle,
  type KashEditsAiMode,
  type TimelineTakeInput,
} from '../lib/kashEditsEngine.ts';
import {
  ensureOfficialMarketplaceItems,
  ensureUserDefaultAgents,
  executeIntegrationRequest,
  executeSingleAutomation,
  runAgentCollaborationPipeline,
} from '../lib/platformModules.ts';
import {
  checkModelAccess,
  checkUserFeatureAccess,
  checkUserQuota,
  estimateTokens,
  getOrCreateUserPlan,
  getUserUsageStats,
  recordUsageLog,
} from '../lib/platformPlans.ts';
import {
  changeStripeSubscriptionPlan,
  createStripeCheckoutSession,
  createStripePortalSession,
  getCheckoutStatusForUser,
  getPlansWithLiveStripePricing,
  getStripeConfigStatus,
  getUserBillingSummary,
  setStripeSubscriptionCancelAtPeriodEnd,
} from '../lib/stripeBilling.ts';
import { assertSafePublicUrl, sanitizeFilename, sanitizeProjectName } from '../lib/toolSecurity.ts';
import {
  insertStoredWorkspaceFile,
  readWorkspaceFileBuffer,
  storeMediaBuffer,
} from '../lib/mediaStorage.ts';

export const platformRouter = Router();
platformRouter.use(requireAuth);

function resolveTrustedOrigin(req: AuthRequest): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return u.origin;
      }
    } catch {
      // ignore invalid APP_URL
    }
  }
  const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const safeProto = rawProto === 'http' ? 'http' : 'https';
  if (rawHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    return `${safeProto}://${rawHost}`;
  }
  return 'https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app';
}

function computeNextRunAt(scheduleType: string, intervalMinutes: number): Date | null {
  if (scheduleType === 'manual') return null;
  if (scheduleType === 'daily') return new Date(Date.now() + 24 * 60 * 60 * 1000);
  if (scheduleType === 'once') return new Date(Date.now() + Math.max(1, intervalMinutes) * 60 * 1000);
  return new Date(Date.now() + Math.max(5, intervalMinutes || 60) * 60 * 1000);
}

function sanitizeFolderPath(raw?: string): string {
  const cleaned = String(raw || '/')
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/');
  return cleaned ? `/${cleaned}` : '/';
}

// ==========================================
// 1. KASH PREMIUM (Stripe Plans & Billing)
// ==========================================
platformRouter.get('/plans', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [plans, currentPlan, billing, stats] = await Promise.all([
      getPlansWithLiveStripePricing(),
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id),
    ]);
    res.json({
      plans,
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats,
      stripeStatus: getStripeConfigStatus(),
    });
  } catch (err) {
    console.error('Erro ao carregar planos KASH Premium:', err);
    res.status(500).json({ error: 'Não foi possível carregar planos e métricas de consumo.' });
  }
});

// Legacy direct plan switching disabled for security; all upgrades must go through Stripe Checkout
platformRouter.post('/subscription', (_req: AuthRequest, res) => {
  return res.status(403).json({
    error: 'Ativação direta removida. Utilize o checkout oficial da Stripe em KASH Premium.',
    upgradeRequired: true,
  });
});

platformRouter.post('/billing/checkout', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { plan, billingInterval } = req.body as {
      plan?: string;
      billingInterval?: string;
    };

    if (plan !== 'pro' && plan !== 'ultra') {
      return res.status(400).json({ error: 'Selecione um plano pago válido (pro ou ultra).' });
    }
    if (billingInterval !== 'monthly' && billingInterval !== 'annual') {
      return res.status(400).json({ error: 'Selecione um período válido (monthly ou annual).' });
    }

    const origin = resolveTrustedOrigin(req);
    const session = await createStripeCheckoutSession({
      dbUser,
      plan,
      billingInterval,
      origin,
    });

    res.json(session);
  } catch (err) {
    console.error('Erro ao criar sessão Stripe Checkout:', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível iniciar o checkout Stripe.',
    });
  }
});

platformRouter.get('/billing/checkout-status', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const sessionId =
      typeof req.query.session_id === 'string' && req.query.session_id.trim()
        ? req.query.session_id.trim().slice(0, 200)
        : undefined;

    const status = await getCheckoutStatusForUser({ dbUser, sessionId });
    const [currentPlan, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserUsageStats(dbUser.id),
    ]);

    res.json({
      ...status,
      currentPlan,
      stats,
    });
  } catch (err) {
    console.error('Erro ao consultar status do checkout:', err);
    res.status(500).json({ error: 'Não foi possível verificar o status da assinatura.' });
  }
});

platformRouter.post('/billing/portal', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const origin = resolveTrustedOrigin(req);
    const portal = await createStripePortalSession({
      dbUser,
      returnUrl: `${origin}/?view=premium`,
    });
    res.json(portal);
  } catch (err) {
    console.error('Erro ao abrir Stripe Customer Portal:', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível abrir o Portal do Cliente Stripe.',
    });
  }
});

platformRouter.post('/billing/change-plan', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { plan, billingInterval } = req.body as {
      plan?: string;
      billingInterval?: string;
    };

    if (plan !== 'pro' && plan !== 'ultra') {
      return res.status(400).json({ error: 'Selecione um plano pago válido (pro ou ultra).' });
    }
    if (billingInterval !== 'monthly' && billingInterval !== 'annual') {
      return res.status(400).json({ error: 'Selecione um período válido (monthly ou annual).' });
    }

    const result = await changeStripeSubscriptionPlan({
      dbUser,
      targetPlan: plan,
      billingInterval,
    });

    if (result.requiresCheckout) {
      const origin = resolveTrustedOrigin(req);
      const session = await createStripeCheckoutSession({
        dbUser,
        plan,
        billingInterval,
        origin,
      });
      return res.json({ requiresCheckout: true, ...session });
    }

    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id),
    ]);

    res.json({
      requiresCheckout: false,
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats,
    });
  } catch (err) {
    console.error('Erro ao alterar plano na Stripe:', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível alterar o plano na Stripe.',
    });
  }
});

platformRouter.post('/billing/cancel', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await setStripeSubscriptionCancelAtPeriodEnd({ dbUser, cancelAtPeriodEnd: true });
    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id),
    ]);
    res.json({
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível agendar o cancelamento.',
    });
  }
});

platformRouter.post('/billing/reactivate', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await setStripeSubscriptionCancelAtPeriodEnd({ dbUser, cancelAtPeriodEnd: false });
    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id),
    ]);
    res.json({
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível reativar a assinatura.',
    });
  }
});

// ==========================================
// 2. KASH WORKSPACE (Long-Running Projects)
// ==========================================
platformRouter.get('/projects', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [projRows, convRows, fileRows, memRows] = await Promise.all([
      db
        .select()
        .from(projects)
        .where(eq(projects.userId, dbUser.id))
        .orderBy(desc(projects.pinned), desc(projects.updatedAt)),
      db
        .select({ id: conversations.id, projectName: conversations.projectName })
        .from(conversations)
        .where(eq(conversations.userId, dbUser.id)),
      db
        .select({ id: workspaceFiles.id, projectName: workspaceFiles.projectName, sizeBytes: workspaceFiles.sizeBytes })
        .from(workspaceFiles)
        .where(eq(workspaceFiles.userId, dbUser.id)),
      db
        .select({ id: memories.id, projectName: memories.projectName })
        .from(memories)
        .where(eq(memories.userId, dbUser.id)),
    ]);

    const enriched = projRows.map((p) => {
      const filesForProj = fileRows.filter((f) => f.projectName === p.name);
      return {
        ...p,
        stats: {
          conversationsCount: convRows.filter((c) => c.projectName === p.name).length,
          filesCount: filesForProj.length,
          memoriesCount: memRows.filter((m) => m.projectName === p.name).length,
          totalBytes: filesForProj.reduce((acc, f) => acc + (f.sizeBytes || 0), 0),
        },
      };
    });

    res.json({ projects: enriched });
  } catch (err) {
    console.error('Erro ao listar projetos:', err);
    res.status(500).json({ error: 'Falha ao carregar projetos do Workspace.' });
  }
});

platformRouter.post('/projects', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { name, description, status, targetStack, instructions, tasks, pinned } = req.body as {
      name?: string;
      description?: string;
      status?: string;
      targetStack?: string;
      instructions?: string;
      tasks?: ProjectTask[];
      pinned?: boolean;
    };

    const safeName = sanitizeProjectName(name);
    if (!name?.trim()) {
      return res.status(400).json({ error: 'Informe o nome do projeto.' });
    }

    const safeTasks: ProjectTask[] = Array.isArray(tasks)
      ? tasks
          .filter((t) => t && typeof t.title === 'string' && t.title.trim())
          .slice(0, 60)
          .map((t) => ({
            id: typeof t.id === 'string' && t.id ? t.id : crypto.randomUUID(),
            title: t.title.trim().slice(0, 220),
            done: Boolean(t.done),
            priority: ['baixa', 'media', 'alta'].includes(t.priority) ? t.priority : 'media',
          }))
      : [];

    const [created] = await db
      .insert(projects)
      .values({
        userId: dbUser.id,
        name: safeName,
        description: typeof description === 'string' ? description.trim().slice(0, 800) : '',
        status: ['ativo', 'pausado', 'concluido'].includes(status || '') ? status! : 'ativo',
        targetStack:
          typeof targetStack === 'string' && targetStack.trim()
            ? targetStack.trim().slice(0, 120)
            : 'Web / Full-Stack',
        instructions: typeof instructions === 'string' ? instructions.trim().slice(0, 4000) : '',
        tasks: safeTasks,
        pinned: Boolean(pinned),
      })
      .returning();

    res.status(201).json({ project: created });
  } catch (err) {
    console.error('Erro ao criar projeto:', err);
    res.status(500).json({ error: 'Não foi possível criar o projeto.' });
  }
});

platformRouter.patch('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, dbUser.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Projeto não encontrado.' });

    const { name, description, status, targetStack, instructions, tasks, pinned } = req.body as {
      name?: string;
      description?: string;
      status?: string;
      targetStack?: string;
      instructions?: string;
      tasks?: ProjectTask[];
      pinned?: boolean;
    };

    const nextTasks: ProjectTask[] = Array.isArray(tasks)
      ? tasks
          .filter((t) => t && typeof t.title === 'string' && t.title.trim())
          .slice(0, 60)
          .map((t) => ({
            id: typeof t.id === 'string' && t.id ? t.id : crypto.randomUUID(),
            title: t.title.trim().slice(0, 220),
            done: Boolean(t.done),
            priority: ['baixa', 'media', 'alta'].includes(t.priority) ? t.priority : 'media',
          }))
      : existing.tasks;

    const [updated] = await db
      .update(projects)
      .set({
        name: typeof name === 'string' && name.trim() ? sanitizeProjectName(name) : existing.name,
        description:
          typeof description === 'string'
            ? description.trim().slice(0, 800)
            : existing.description,
        status: ['ativo', 'pausado', 'concluido'].includes(status || '')
          ? status!
          : existing.status,
        targetStack:
          typeof targetStack === 'string' && targetStack.trim()
            ? targetStack.trim().slice(0, 120)
            : existing.targetStack,
        instructions:
          typeof instructions === 'string'
            ? instructions.trim().slice(0, 4000)
            : existing.instructions,
        tasks: nextTasks,
        pinned: typeof pinned === 'boolean' ? pinned : existing.pinned,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, id), eq(projects.userId, dbUser.id)))
      .returning();

    res.json({ project: updated });
  } catch (err) {
    console.error('Erro ao atualizar projeto:', err);
    res.status(500).json({ error: 'Falha ao atualizar o projeto.' });
  }
});

platformRouter.delete('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Projeto não encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao excluir projeto:', err);
    res.status(500).json({ error: 'Falha ao excluir projeto.' });
  }
});

// ==========================================
// 3. KASH STUDIO (AI-Assisted Live Code/Doc Edit + Codex App Generator)
// ==========================================
function guessStudioMime(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'text/html;charset=utf-8',
    htm: 'text/html;charset=utf-8',
    css: 'text/css;charset=utf-8',
    js: 'application/javascript;charset=utf-8',
    jsx: 'text/javascript;charset=utf-8',
    ts: 'application/typescript;charset=utf-8',
    tsx: 'text/typescript;charset=utf-8',
    json: 'application/json;charset=utf-8',
    md: 'text/markdown;charset=utf-8',
    svg: 'image/svg+xml',
    py: 'text/x-python;charset=utf-8',
    txt: 'text/plain;charset=utf-8',
  };
  return map[ext] || 'text/plain;charset=utf-8';
}

function guessStudioLang(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    css: 'css',
    js: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    json: 'json',
    md: 'markdown',
    svg: 'svg',
    py: 'python',
  };
  return map[ext] || 'text';
}

function normalizeGeneratedStudioFiles(
  files: Array<{ path: string; content: string }>,
  stack: 'web' | 'react' | 'pwa' | 'node'
): Array<{ path: string; content: string }> {
  if (stack === 'node') return files;

  const nextFiles = files.map((f) => ({ ...f }));
  const hasStylesCss = nextFiles.some((f) => /^styles\.css$/i.test(f.path));
  const hasAppJs = nextFiles.some((f) => /^app\.js$/i.test(f.path));
  const jsxEntryFile =
    nextFiles.find((f) => /^(?:app|index|main)\.(jsx|tsx)$/i.test(f.path)) ||
    nextFiles.find((f) => /\.(jsx|tsx)$/i.test(f.path));
  const hasAppJsx = Boolean(jsxEntryFile);
  const usesTailwind = nextFiles.some((f) =>
    /\bclass(?:Name)?=["'][^"']*\b(?:flex|grid|items-center|justify-between|bg-(?:slate|zinc|neutral|gray|blue|emerald|violet|indigo|red|amber|white|black)|px-\d|py-\d|p-\d|rounded-|space-[xy]-)/i.test(
      f.content
    )
  );

  for (const file of nextFiles) {
    if (/\.css$/i.test(file.path)) {
      if (!/box-sizing\s*:\s*border-box/i.test(file.content)) {
        file.content = [
          '*, *::before, *::after { box-sizing: border-box; }',
          'html, body { margin: 0; max-width: 100%; overflow-x: hidden; }',
          'img, video { max-width: 100%; height: auto; }',
          'svg:not([width]):not([class]) { width: 20px; height: 20px; }',
          '',
          file.content,
        ].join('\n');
      }
    }

    if (/\.(jsx|tsx)$/i.test(file.path)) {
      file.content = file.content
        .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
        .replace(/^\s*export\s+default\s+/gm, 'const __DefaultApp = ')
        .replace(/^\s*export\s+(?=function|const|class)/gm, '')
        .trim();
      if (
        !/const\s*\{[^}]*\}\s*=\s*React\b/.test(file.content) &&
        /\b(useState|useEffect|useMemo|useRef|useCallback|createContext|useContext)\s*\(/.test(
          file.content
        )
      ) {
        file.content = `const { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext } = React;\n${file.content}`;
      }
      if (!/ReactDOM\.(?:createRoot|render)/.test(file.content)) {
        file.content +=
          '\n\nconst __KashRootEl = document.getElementById("root");\nif (__KashRootEl) {\n  const __Comp = typeof __DefaultApp !== "undefined" ? __DefaultApp : (typeof App !== "undefined" ? App : null);\n  if (__Comp) ReactDOM.createRoot(__KashRootEl).render(React.createElement(__Comp));\n}\n';
      }
    }

    if (/\.html?$/i.test(file.path)) {
      let html = file.content;
      if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
        const viewportTag = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
        html = /<head[^>]*>/i.test(html)
          ? html.replace(/<head([^>]*)>/i, `<head$1>\n  ${viewportTag}`)
          : `${viewportTag}\n${html}`;
      }
      if ((usesTailwind || hasAppJsx) && !/cdn\.tailwindcss\.com/i.test(html)) {
        const twTag = '<script src="https://cdn.tailwindcss.com"></script>';
        html = /<\/head>/i.test(html)
          ? html.replace(/<\/head>/i, `  ${twTag}\n</head>`)
          : `${twTag}\n${html}`;
      }
      if (hasAppJsx) {
        const reactScripts: string[] = [];
        if (!/react\.(?:production\.min|development)\.js/i.test(html)) {
          reactScripts.push(
            '<script src="https://unpkg.com/react@18/umd/react.production.min.js" crossorigin></script>'
          );
        }
        if (!/react-dom\.(?:production\.min|development)\.js/i.test(html)) {
          reactScripts.push(
            '<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js" crossorigin></script>'
          );
        }
        if (!/@babel\/standalone/i.test(html)) {
          reactScripts.push('<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>');
        }
        if (reactScripts.length > 0) {
          const joined = reactScripts.join('\n  ');
          html = /<\/head>/i.test(html)
            ? html.replace(/<\/head>/i, `  ${joined}\n</head>`)
            : `${joined}\n${html}`;
        }
      }
      if (hasStylesCss && !/styles\.css/i.test(html)) {
        const linkTag = '<link rel="stylesheet" href="styles.css" />';
        html = /<\/head>/i.test(html)
          ? html.replace(/<\/head>/i, `  ${linkTag}\n</head>`)
          : `${linkTag}\n${html}`;
      }
      if (hasAppJs && !/app\.js/i.test(html)) {
        const scriptTag = '<script src="app.js" defer></script>';
        html = /<\/body>/i.test(html)
          ? html.replace(/<\/body>/i, `  ${scriptTag}\n</body>`)
          : `${html}\n${scriptTag}`;
      }
      if (jsxEntryFile) {
        const entryEscaped = jsxEntryFile.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const entryRegex = new RegExp(entryEscaped, 'i');
        if (!entryRegex.test(html)) {
          const jsxTag = `<script type="text/babel" data-presets="react,typescript" src="${jsxEntryFile.path}"></script>`;
          html = /<\/body>/i.test(html)
            ? html.replace(/<\/body>/i, `  ${jsxTag}\n</body>`)
            : `${html}\n${jsxTag}`;
        } else {
          html = html.replace(
            /<script([^>]*type=["']text\/babel["'][^>]*)>/gi,
            (full, attrs) =>
              /data-presets=/i.test(attrs) ? full : `<script${attrs} data-presets="react,typescript">`
          );
        }
      }
      file.content = html;
    }
  }

  return nextFiles;
}

function parseGeneratedAppPayload(
  rawText: string,
  fallbackProjectName: string
): {
  projectName: string;
  summary: string;
  entryFile: string;
  files: Array<{ path: string; content: string }>;
} | null {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  if (!cleaned) return null;
  const candidates: string[] = [cleaned];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  let fm: RegExpExecArray | null;
  while ((fm = fenceRegex.exec(cleaned)) !== null) {
    if (fm[1]?.trim()) candidates.unshift(fm[1].trim());
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as {
        projectName?: string;
        summary?: string;
        entryFile?: string;
        files?: Array<{ path?: string; filename?: string; name?: string; content?: unknown }>;
      };
      if (Array.isArray(parsed?.files) && parsed.files.length > 0) {
        const cleanFiles = parsed.files
          .filter(
            (f) =>
              f &&
              typeof (f.path || f.filename || f.name) === 'string' &&
              f.content !== undefined &&
              f.content !== null
          )
          .slice(0, 24)
          .map((f) => ({
            path: sanitizeFilename(String(f.path || f.filename || f.name || 'index.html')),
            content: typeof f.content === 'string' ? f.content : String(f.content ?? ''),
          }));
        if (cleanFiles.length > 0) {
          const entry =
            cleanFiles.find((f) => f.path === parsed.entryFile)?.path ||
            cleanFiles.find((f) => /index\.html?$/i.test(f.path))?.path ||
            cleanFiles[0].path;
          return {
            projectName: sanitizeProjectName(parsed.projectName || fallbackProjectName),
            summary: String(parsed.summary || 'Aplicativo gerado no KASH Studio.'),
            entryFile: entry,
            files: cleanFiles,
          };
        }
      }
    } catch {
      // try next candidate
    }
  }

  // Fallback for models that returned <<<FILE:...>>> blocks instead of JSON
  const inlineBlocks = extractGeneratedFiles(cleaned);
  if (inlineBlocks.length > 0) {
    const cleanFiles = inlineBlocks.slice(0, 24).map((b) => ({
      path: sanitizeFilename(b.filename),
      content: String(b.content ?? ''),
    }));
    const entry =
      cleanFiles.find((f) => /index\.html?$/i.test(f.path))?.path || cleanFiles[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: 'Aplicativo gerado no KASH Studio.',
      entryFile: entry,
      files: cleanFiles,
    };
  }

  // Fallback for models that returned standard fenced code blocks (e.g. ```html, ```css, ```js/jsx/ts)
  const fencedBlocks: Array<{ path: string; content: string }> = [];
  const usedPaths = new Set<string>();
  const codeBlockRegex = /(?:^|\n)(?:([^\n]*?)\r?\n)?```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = codeBlockRegex.exec(`\n${cleaned}`)) !== null) {
    const heading = (blockMatch[1] || '').trim();
    const lang = (blockMatch[2] || '').toLowerCase();
    const body = (blockMatch[3] || '').trim();
    if (!body || lang === 'json') continue;

    const headingFileMatch = heading.match(
      /([a-zA-Z0-9_.-]+\.(?:html|htm|css|js|jsx|ts|tsx|json|md|svg|py))/i
    );
    let guessedName = headingFileMatch?.[1] || '';
    if (!guessedName) {
      if (lang === 'html' || lang === 'htm') guessedName = 'index.html';
      else if (lang === 'css') guessedName = 'styles.css';
      else if (lang === 'jsx') guessedName = 'App.jsx';
      else if (lang === 'tsx') guessedName = 'App.tsx';
      else if (lang === 'ts' || lang === 'typescript') guessedName = 'index.ts';
      else if (lang === 'js' || lang === 'javascript') guessedName = 'app.js';
    }
    if (!guessedName) continue;

    let safePath = sanitizeFilename(guessedName);
    if (usedPaths.has(safePath)) {
      const parts = safePath.split('.');
      const ext = parts.length > 1 ? `.${parts.pop()}` : '';
      safePath = `${parts.join('.')}_${usedPaths.size + 1}${ext}`;
    }
    usedPaths.add(safePath);
    fencedBlocks.push({ path: safePath, content: body });
  }

  if (fencedBlocks.length > 0) {
    const entry =
      fencedBlocks.find((f) => /index\.html?$/i.test(f.path))?.path || fencedBlocks[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: 'Aplicativo gerado no KASH Studio.',
      entryFile: entry,
      files: fencedBlocks.slice(0, 24),
    };
  }

  // Fallback if model returned raw HTML directly
  if (/^<!doctype\s+html|^<html[\s>]/i.test(cleaned)) {
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: 'Aplicativo gerado no KASH Studio.',
      entryFile: 'index.html',
      files: [{ path: 'index.html', content: cleaned }],
    };
  }

  // Fallback for truncated or slightly malformed JSON containing "files": [{"path":..., "content":...}]
  const partialFiles = extractPartialJsonFiles(cleaned);
  if (partialFiles.length > 0) {
    const entry =
      partialFiles.find((f) => /index\.html?$/i.test(f.path))?.path || partialFiles[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: 'Aplicativo gerado no KASH Studio.',
      entryFile: entry,
      files: partialFiles,
    };
  }

  return null;
}

function readJsonStringLiteralAt(
  str: string,
  startQuoteIdx: number
): { value: string; endIdx: number } | null {
  if (str[startQuoteIdx] !== '"') return null;
  let i = startQuoteIdx + 1;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const rawLiteral = str.slice(startQuoteIdx, i + 1);
      try {
        return { value: String(JSON.parse(rawLiteral)), endIdx: i + 1 };
      } catch {
        const sanitized = rawLiteral
          .replace(/\r/g, '\\r')
          .replace(/\n/g, '\\n')
          .replace(/\t/g, '\\t');
        try {
          return { value: String(JSON.parse(sanitized)), endIdx: i + 1 };
        } catch {
          return {
            value: rawLiteral
              .slice(1, -1)
              .replace(/\\n/g, '\n')
              .replace(/\\t/g, '\t')
              .replace(/\\"/g, '"')
              .replace(/\\\\/g, '\\'),
            endIdx: i + 1,
          };
        }
      }
    }
    i++;
  }
  return null;
}

function extractPartialJsonFiles(text: string): Array<{ path: string; content: string }> {
  const filesIdx = text.search(/"files"\s*:\s*\[/i);
  const startIdx = filesIdx >= 0 ? filesIdx : 0;
  const results: Array<{ path: string; content: string }> = [];
  const seen = new Set<string>();

  let currentPath: string | null = null;
  let currentContent: string | null = null;
  let i = startIdx;

  while (i < text.length && results.length < 24) {
    if (text[i] !== '"') {
      i++;
      continue;
    }
    const keyToken = readJsonStringLiteralAt(text, i);
    if (!keyToken) break;
    i = keyToken.endIdx;

    // Skip whitespace and check for ':'
    let j = i;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] !== ':') continue;
    j++;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] !== '"') {
      i = j;
      continue;
    }

    const valToken = readJsonStringLiteralAt(text, j);
    if (!valToken) break;
    i = valToken.endIdx;

    const k = keyToken.value.toLowerCase();
    if (k === 'path' || k === 'filename' || k === 'name') {
      currentPath = valToken.value;
    } else if (k === 'content') {
      currentContent = valToken.value;
    }

    if (currentPath && currentContent !== null) {
      const safePath = sanitizeFilename(currentPath);
      if (!seen.has(safePath)) {
        seen.add(safePath);
        results.push({ path: safePath, content: currentContent });
      }
      currentPath = null;
      currentContent = null;
    }
  }

  return results;
}

function detectStreamedPathsFromPartialJson(text: string): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  const pathRegex = /"(?:path|filename|name)"\s*:\s*"([^"\n]{1,120})"/gi;
  let m: RegExpExecArray | null;
  while ((m = pathRegex.exec(text)) !== null) {
    const clean = sanitizeFilename(m[1]);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      paths.push(clean);
    }
  }
  return paths;
}

function buildThemeStyleGuidance(themeStyle?: string): string {
  switch (themeStyle) {
    case 'dark':
      return 'Paleta visual: Tema Escuro Profissional (#090b10 fundo base, #111622 superfícies elevadas com borda sutil 1px rgba(255,255,255,0.08), texto #f8fafc, texto secundário #94a3b8, cor de destaque única e nítida sem gradientes genéricos).';
    case 'light':
      return 'Paleta visual: Tema Claro Minimalista (#f8fafc fundo base, #ffffff cartões com borda sutil #e2e8f0, texto #0f172a, texto secundário #475569, acento sóbrio e elegante com contraste WCAG AA >= 4.5:1).';
    case 'corporate':
      return 'Paleta visual: SaaS Corporativo Sobriedade & Clareza (superfícies neutras limpas, tabelas e métricas com `font-variant-numeric: tabular-nums`, hierarquia executiva objetiva, zero ruído visual).';
    case 'editorial':
      return 'Paleta visual: Editorial Contemporâneo (tipografia expressiva combinando fonte de exibição refinada com corpo altamente legível, bastante respiro/espaçamento, divisores finos 1px).';
    default:
      return 'Paleta visual: Escolha a paleta e contraste mais adequados ao domínio do aplicativo (evite gradientes roxos genéricos ou visual clichê; priorize sofisticação, contraste nítido e 60% fundo neutro / 30% superfície estrutural / 10% cor de ação).';
  }
}

platformRouter.post('/studio/ai-edit', async (req: AuthRequest, res) => {
  req.setTimeout?.(240_000);
  res.setTimeout?.(240_000);
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const dbUser = req.dbUser!;
    const {
      filename,
      content,
      instruction,
      modelId,
      projectName,
      projectFiles,
      scope,
      runtimeError,
    } = req.body as {
      filename?: string;
      content?: string;
      instruction?: string;
      modelId?: string;
      projectName?: string;
      projectFiles?: Array<{ filename?: string; content?: string }>;
      scope?: 'file' | 'project';
      runtimeError?: string;
    };

    const effectiveInstruction = (instruction || '').trim() || (runtimeError ? `Corrija o erro de execução: ${runtimeError}` : '');
    if (!effectiveInstruction) {
      return res.status(400).json({ error: 'Descreva a alteração desejada para o KASH Studio.' });
    }

    const studioAccess = await checkUserFeatureAccess(dbUser.id, 'studio_ai');
    if (!studioAccess.allowed) {
      return res.status(403).json({
        error: studioAccess.reason || 'KASH Studio com IA indisponível neste plano.',
        upgradeRequired: true,
        requiredPlan: studioAccess.requiredPlan || 'pro',
      });
    }

    const requestedCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
    const modelAccess = await checkModelAccess(dbUser.id, requestedCfg.id);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || 'Modelo indisponível neste plano.',
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || 'pro',
      });
    }

    const quota = await checkUserQuota(dbUser.id, 'chat', 0, requestedCfg.id);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || 'Cota atingida.' });
    }

    const normalizedProjectName = sanitizeProjectName(projectName || 'App KASH Studio');
    const validProjectFiles = Array.isArray(projectFiles)
      ? projectFiles
          .filter((f) => f && typeof f.filename === 'string' && typeof f.content === 'string')
          .slice(0, 10)
      : [];

    // Multi-file coordinated edit / runtime auto-fix mode
    if (scope === 'project' && validProjectFiles.length > 0) {
      const filesContext = validProjectFiles
        .map((f) => `--- ${f.filename} ---\n${String(f.content).slice(0, 16000)}`)
        .join('\n\n');

      const multiSystemInstruction = [
        'Você é o arquiteto full-stack e UI/UX designer sênior do KASH STUDIO.',
        'Sua tarefa é evoluir, sofisticar ou corrigir múltiplos arquivos do projeto de forma coordenada e completa.',
        'REGRAS OBRIGATÓRIAS:',
        '1. Preserve todas as funcionalidades que já funcionam e eleve o acabamento visual, usabilidade e fluidez das interações sem remover recursos do usuário.',
        '2. Código 100% completo e executável em cada arquivo retornado (zero TODO, zero reticências, zero placeholders "Lorem ipsum").',
        '3. Mantenha classes HTML, seletores CSS, IDs e eventos JS perfeitamente sincronizados entre todos os arquivos.',
        '4. Em JS/JSX: não deixe erros de sintaxe, variáveis indefinidas, imports quebrados ou JSON.parse sem try/catch; dê feedback imediato ao usuário em formulários/botões.',
        '5. Garanta responsividade impecável (390px a 1440px), zero overflow horizontal e métricas com `tabular-nums`.',
        '6. Retorne JSON válido no formato exato: {"projectName":"Nome","summary":"Resumo claro em português do que foi corrigido/alterado","entryFile":"index.html","files":[{"path":"...","content":"..."}]}',
      ].join('\n');

      const multiUserPrompt = [
        `Projeto: ${normalizedProjectName}`,
        filename ? `Arquivo em foco no editor: ${filename}` : '',
        runtimeError ? `ERRO DETECTADO NO CONSOLE DA PRÉVIA (prioridade máxima corrigir):\n${runtimeError}` : '',
        `Instrução:\n${effectiveInstruction}`,
        `Arquivos atuais do projeto:\n${filesContext}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      let rawOut = '';
      let usedModel = requestedCfg.id;

      const runMultiWithUniversal = async (cfg: ReturnType<typeof resolveUniversalModel>) => {
        const toolCtx: KashToolContext = {
          userId: dbUser.id,
          conversationId: 0,
          projectTitle: normalizedProjectName,
          modelId: cfg.id,
          attachments: [],
          collectedSources: new Map(),
          collectedImages: [],
          collectedSavedFiles: [],
        };
        return runUniversalChatWithTools({
          modelCfg: cfg,
          effectiveThinkingLevel: cfg.thinkingLevel,
          systemInstruction: multiSystemInstruction,
          history: [{ role: 'user', content: multiUserPrompt, attachments: [] }],
          enableGoogleSearch: false,
          disableTools: true,
          toolCtx,
          onChunk: () => undefined,
          signal: controller.signal,
        });
      };

      let multiErr: unknown = null;
      if (requestedCfg.provider === 'gemini') {
        try {
          const gemOut = await runGeminiStudioStructuredApp({
            apiModel: requestedCfg.apiModel,
            thinkingLevel: requestedCfg.thinkingLevel,
            systemInstruction: multiSystemInstruction,
            userPrompt: multiUserPrompt,
            signal: controller.signal,
          });
          rawOut = gemOut.fullText;
          usedModel = gemOut.modelUsed;
        } catch (err) {
          multiErr = err;
        }
        if ((!rawOut || !parseGeneratedAppPayload(rawOut, normalizedProjectName)?.files?.length) && !controller.signal.aborted) {
          const fallbackModelId = isProviderConfigured('anthropic')
            ? 'anthropic/claude-sonnet-4-6'
            : isProviderConfigured('gemini')
            ? 'gemini-3-flash-preview'
            : isProviderConfigured('openai')
            ? 'openai/gpt-4.1-mini'
            : isProviderConfigured('groq')
            ? 'groq/auto'
            : '';
          if (fallbackModelId) {
            const univOut = await runMultiWithUniversal(resolveUniversalModel(fallbackModelId));
            rawOut = univOut.fullText;
            usedModel = univOut.providerUsed || fallbackModelId;
          } else if (multiErr) {
            throw multiErr;
          }
        }
      } else {
        try {
          const univOut = await runMultiWithUniversal(requestedCfg);
          rawOut = univOut.fullText;
          usedModel = univOut.providerUsed || requestedCfg.id;
        } catch (err) {
          multiErr = err;
          if (isProviderConfigured('gemini') && !controller.signal.aborted) {
            const gemOut = await runGeminiStudioStructuredApp({
              apiModel: 'gemini-4-hydrogen',
              thinkingLevel: ThinkingLevel.MEDIUM,
              systemInstruction: multiSystemInstruction,
              userPrompt: multiUserPrompt,
              signal: controller.signal,
            });
            rawOut = gemOut.fullText;
            usedModel = gemOut.modelUsed;
          } else {
            throw multiErr;
          }
        }
      }

      const parsedMulti = parseGeneratedAppPayload(rawOut, normalizedProjectName);
      if (!parsedMulti || !parsedMulti.files.length) {
        return res.status(502).json({
          error: 'Não foi possível aplicar a edição coordenada no projeto. Tente novamente ou selecione Gemini 4 Flash.',
        });
      }

      const hasJsx = parsedMulti.files.some((f) => /\.(jsx|tsx)$/i.test(f.path));
      const inferredStack: 'web' | 'react' | 'pwa' | 'node' = hasJsx
        ? 'react'
        : parsedMulti.files.some((f) => /\.html?$/i.test(f.path))
        ? 'web'
        : 'node';
      const normalizedOutFiles = normalizeGeneratedStudioFiles(parsedMulti.files, inferredStack);

      const existingRows = await db
        .select()
        .from(workspaceFiles)
        .where(
          and(
            eq(workspaceFiles.userId, dbUser.id),
            eq(workspaceFiles.projectName, normalizedProjectName)
          )
        );

      const persistedFiles = [];
      for (const entry of normalizedOutFiles) {
        const mimeType = guessStudioMime(entry.path);
        const language = guessStudioLang(entry.path);
        const sizeBytes = Buffer.byteLength(entry.content, 'utf8');
        const match = existingRows.find((r) => r.filename === entry.path && !r.isBinary);
        if (match) {
          const [updated] = await db
            .update(workspaceFiles)
            .set({
              content: entry.content,
              mimeType,
              language,
              sizeBytes,
              updatedAt: new Date(),
            })
            .where(and(eq(workspaceFiles.id, match.id), eq(workspaceFiles.userId, dbUser.id)))
            .returning();
          if (updated) persistedFiles.push(updated);
        } else {
          const [inserted] = await db
            .insert(workspaceFiles)
            .values({
              userId: dbUser.id,
              conversationId: null,
              projectName: normalizedProjectName,
              folderPath: '/studio',
              filename: entry.path,
              mimeType,
              language,
              content: entry.content,
              isBinary: false,
              sizeBytes,
            })
            .returning();
          if (inserted) persistedFiles.push(inserted);
        }
      }

      const targetUpdated =
        persistedFiles.find((f) => f.filename === (filename || 'index.html')) || persistedFiles[0];

      await recordUsageLog({
        userId: dbUser.id,
        actionType: 'tool',
        modelId: usedModel,
        inputTokens: estimateTokens(multiSystemInstruction + multiUserPrompt),
        outputTokens: estimateTokens(rawOut),
        detail: `KASH Studio Projeto: ${normalizedProjectName}`,
      });

      return res.json({
        updatedContent: targetUpdated?.content || '',
        updatedFiles: persistedFiles,
        summary: parsedMulti.summary,
        modelUsed: usedModel,
      });
    }

    // Single-file focused AI edit mode
    const siblingSummary = validProjectFiles
      .filter((f) => f.filename !== filename)
      .slice(0, 6)
      .map((f) => `--- ${f.filename} ---\n${String(f.content).slice(0, 10000)}`)
      .join('\n\n');

    const systemInstruction = [
      'Você é o engenheiro de software e UI designer sênior do KASH STUDIO.',
      'Sua tarefa é transformar, corrigir ou evoluir o arquivo enviado aplicando exatamente o pedido do usuário com código completo, limpo, responsivo (mobile 390px e desktop 1440px) e sem TODOs ou placeholders.',
      'Mantenha consistência total com as classes CSS, variáveis `:root`, IDs de DOM e estrutura dos demais arquivos do projeto.',
      'Se o arquivo for HTML/JSX: garanta `<meta name="viewport" content="width=device-width, initial-scale=1.0">`, zero URLs de imagem externas quebradas, SVGs com width/height explícitos (18-24px), `tabular-nums` em métricas/tabelas e zero overflow horizontal.',
      'Se o arquivo for JS/JSX: trate `JSON.parse` com `try/catch`, evite `import`/`export` quando rodar em navegador puro/UMD e garanta que seletores DOM não lancem erro.',
      'IMPORTANTE: Retorne EXCLUSIVAMENTE o conteúdo completo atualizado do arquivo alvo, sem cercas markdown (```), sem explicações antes ou depois, pronto para salvar e renderizar diretamente.',
    ].join('\n');

    const userPrompt = [
      `Arquivo alvo: ${filename || 'index.html'}`,
      projectName ? `Projeto: ${projectName}` : '',
      runtimeError ? `Erro em execução no console da prévia:\n${runtimeError}` : '',
      `Instrução de edição:\n${effectiveInstruction}`,
      siblingSummary ? `Outros arquivos do projeto (referência):\n${siblingSummary}` : '',
      `Código / conteúdo atual de ${filename || 'index.html'}:\n${String(content || '').slice(0, 42000)}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const toolCtx: KashToolContext = {
      userId: dbUser.id,
      conversationId: 0,
      projectTitle: normalizedProjectName,
      modelId: requestedCfg.id,
      attachments: [],
      collectedSources: new Map(),
      collectedImages: [],
      collectedSavedFiles: [],
    };

    const runEditWithModel = async (cfg: ReturnType<typeof resolveUniversalModel>) =>
      runUniversalChatWithTools({
        modelCfg: cfg,
        effectiveThinkingLevel: cfg.thinkingLevel,
        systemInstruction,
        history: [{ role: 'user', content: userPrompt, attachments: [] }],
        enableGoogleSearch: false,
        disableTools: true,
        toolCtx,
        onChunk: () => undefined,
        signal: controller.signal,
      });

    let result: Awaited<ReturnType<typeof runEditWithModel>>;
    try {
      result = await runEditWithModel(requestedCfg);
    } catch (primaryErr) {
      if (requestedCfg.provider !== 'gemini' && isProviderConfigured('gemini') && !controller.signal.aborted) {
        console.info(
          `[Studio ai-edit] Fallback automático de ${requestedCfg.id} para Gemini:`,
          primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
        );
        try {
          result = await runEditWithModel(resolveUniversalModel('gemini-4-hydrogen'));
        } catch {
          result = await runEditWithModel(resolveUniversalModel('gemini-3.5-flash-lite'));
        }
      } else {
        throw primaryErr;
      }
    }

    let updatedContent = String(result.fullText || '').trim();
    const fenceMatch = updatedContent.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (fenceMatch) {
      updatedContent = fenceMatch[1];
    }
    if (!updatedContent) {
      return res.status(502).json({
        error: 'A IA não retornou conteúdo atualizado para o arquivo. Tente novamente.',
      });
    }

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'tool',
      modelId: result.providerUsed || requestedCfg.id,
      inputTokens: estimateTokens(systemInstruction + userPrompt),
      outputTokens: estimateTokens(updatedContent),
      detail: `KASH Studio: ${filename || 'arquivo'}`,
    });

    res.json({
      updatedContent,
      modelUsed: result.providerUsed || requestedCfg.id,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: 'Edição cancelada.' });
      return;
    }
    const formatted = formatGeminiError(err);
    console.error('Erro em /api/studio/ai-edit:', err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

async function generateStudioProjectWithAI(params: {
  dbUser: NonNullable<AuthRequest['dbUser']>;
  prompt: string;
  projectName?: string;
  stack?: 'web' | 'react' | 'pwa' | 'node';
  themeStyle?: string;
  evolutionMode?: 'evolve' | 'scratch';
  modelId?: string;
  existingFiles?: Array<{ filename?: string; content?: string }>;
  onStatus?: (message: string, chars?: number, filesDetected?: string[]) => void;
  signal?: AbortSignal;
}) {
  const {
    dbUser,
    prompt,
    projectName,
    stack,
    themeStyle,
    evolutionMode,
    modelId,
    existingFiles,
    onStatus,
    signal,
  } = params;
  const requestedCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
  const safeStack = stack && ['web', 'react', 'pwa', 'node'].includes(stack) ? stack : 'web';

  const stackInstructions: Record<'web' | 'react' | 'pwa' | 'node', string> = {
    web: [
      'Gere um Web App completo multi-arquivo com `index.html`, `styles.css` e `app.js`.',
      'Em `index.html`: inclua `<!doctype html>`, `<meta charset="UTF-8" />`, `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, Google Fonts (`Plus Jakarta Sans` e `JetBrains Mono`), `<link rel="stylesheet" href="styles.css" />` no `<head>` e `<script src="app.js" defer></script>` antes de `</body>`.',
      'Em `styles.css`: comece com `*, *::before, *::after { box-sizing: border-box; }` e `html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; }`, defina variáveis `:root` (`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--muted`, `--accent`, `--accent-contrast`), estilize TODAS as classes usadas no HTML e no JS, aplique `font-variant-numeric: tabular-nums` em números/preços/métricas, use grids responsivos fluidos e `@media (max-width: 768px)` impecável.',
      'Em `app.js`: JavaScript puro do navegador envolvido em `document.addEventListener("DOMContentLoaded", () => { ... })`, SEM `import`/`export`, `JSON.parse` sempre protegido por `try/catch`, persistência real em `localStorage` com dados iniciais realistas em português brasileiro e botão funcional para restaurar dados iniciais quando fizer sentido.',
    ].join(' '),
    react: [
      'Gere um aplicativo React 18 completo pronto para rodar direto no navegador com `index.html`, `styles.css` e `App.jsx`.',
      'Em `index.html`: inclua `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, `<script src="https://cdn.tailwindcss.com"></script>`, Google Fonts (`Plus Jakarta Sans` e `JetBrains Mono`), React 18 UMD (`https://unpkg.com/react@18/umd/react.production.min.js`), ReactDOM 18 UMD (`https://unpkg.com/react-dom@18/umd/react-dom.production.min.js`), Babel Standalone (`https://unpkg.com/@babel/standalone/babel.min.js`), `<link rel="stylesheet" href="styles.css" />`, `<div id="root"></div>` e `<script type="text/babel" data-presets="react,typescript" src="App.jsx"></script>`.',
      'Em `App.jsx`: NÃO use `import ... from` nem `export default`. Comece com `const { useState, useEffect, useMemo, useRef, useCallback } = React;`, crie subcomponentes bem organizados + `function App() { ... }` com interatividade completa, dados iniciais ricos em português, gráficos SVG/Canvas quando útil, persistência segura (`try/catch`) em `localStorage`, e finalize com `ReactDOM.createRoot(document.getElementById("root")).render(<App />);`.',
      'Use classes Tailwind consistentes (`max-w-7xl mx-auto px-4 sm:px-6`, `grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4`) e SVGs inline com `width`/`height` explícitos (`className="w-5 h-5 shrink-0"`).',
    ].join(' '),
    pwa: [
      'Gere um App Mobile Web / PWA completo com `index.html`, `styles.css`, `app.js` e `manifest.json`.',
      'Layout mobile-first refinado centralizado em telas grandes (`max-width: 480px` com moldura limpa ou navegação por abas inferiores fixa com `padding-bottom: 84px`), botões e itens clicáveis >= `44px`, tipografia nítida, variáveis CSS completas em `styles.css`, JS puro sem `import`/`export` em `app.js` com `localStorage` seguro e `manifest.json` válido (incluindo ícone inline `data:image/svg+xml`).',
    ].join(' '),
    node: 'Gere um projeto limpo e bem estruturado em TypeScript ou JavaScript (`index.ts` ou `index.js`, `utils.ts` e `README.md`) com lógica real, tipagem forte, zero dependências externas não instaladas e exemplos executáveis direto no Sandbox com `console.log`.',
  };

  const validExisting =
    evolutionMode !== 'scratch' && Array.isArray(existingFiles)
      ? existingFiles.filter((f) => f?.filename && typeof f.content === 'string')
      : [];

  const isEvolution = validExisting.length > 0;
  const existingContext = isEvolution
    ? `\nEVOLUÇÃO INCREMENTAL DO PROJETO EXISTENTE (preserve funcionalidades que já existem e evolua/aprimore conforme o pedido; retorne todos os arquivos completos):\n${validExisting
        .slice(0, 10)
        .map((f) => `--- ${f.filename} ---\n${String(f.content).slice(0, 14000)}`)
        .join('\n\n')}`
    : '';

  const systemInstruction = [
    'Você é o arquiteto full-stack e UI/UX designer sênior do KASH STUDIO.',
    'Seu objetivo é transformar até mesmo pedidos curtos ou informais do usuário em sites e aplicativos com nível de produto real — intuitivos, visualmente marcantes, completos e sem nenhum bug.',
    'COMPREENSÃO INTELIGENTE DO DOMÍNIO:',
    '- Se o pedido for breve (ex: "site de barbearia", "controle financeiro", "app de treinos", "landing de SaaS"), infira automaticamente o fluxo completo ideal: navegação clara, busca/filtros reais, formulários ou modais funcionais com feedback visual instantâneo (toast/badge), cards/KPIs relevantes, dados iniciais ricos e verossímeis em português do Brasil (zero "Lorem ipsum" ou "Item 1") e gráficos/visuais em SVG ou Canvas quando agregarem valor.',
    stackInstructions[safeStack],
    buildThemeStyleGuidance(themeStyle),
    'REGRAS OBRIGATÓRIAS DE QUALIDADE E ENGENHARIA:',
    '1. Código 100% COMPLETO e executável: zero `TODO`, zero `...código aqui`, zero stubs vazios, zero classes HTML sem estilo CSS correspondente.',
    '2. Acabamento visual humano e sofisticado: contraste WCAG AA (>= 4.5:1), espaçamento consistente (padding >= 16px, gaps 12px-24px), hierarquia tipográfica clara (`tabular-nums` em números/moeda/KPIs), zero texto cortado/sobreposto e zero poluição visual.',
    '3. Responsividade total sem overflow horizontal: use `max-width`, `flex-wrap`, `min-width: 0` e grids fluidos para funcionar perfeitamente de 390px (celular) a 1440px (desktop).',
    '4. Mídia segura: NUNCA use URLs externas quebradas (`unsplash.com`, `picsum.photos`, `via.placeholder.com`). Para gráficos, ilustrações ou ícones, use SVG inline com `width`/`height` explícitos (`18px-24px` para ícones) ou `<canvas>` real.',
    '5. Apps frontend rodam 100% no navegador com estado reativo e `localStorage` protegido por `try/catch` — nunca chame rotas `/api/...` fictícias.',
    '6. NÃO chame ferramentas externas (`create_project`, `generate_document`, etc.): retorne exclusivamente o JSON estruturado do projeto.',
    '7. Formato JSON exato: {"projectName":"Nome Curto","summary":"Resumo claro em português do que foi construído","entryFile":"index.html","files":[{"path":"index.html","content":"..."},{"path":"styles.css","content":"..."},{"path":"app.js","content":"..."}]}',
  ].join('\n');

  const userPrompt = [
    `Stack escolhida: ${safeStack.toUpperCase()}`,
    projectName?.trim() ? `Nome do projeto: ${projectName.trim()}` : '',
    isEvolution ? 'Modo: Evoluir e aprimorar o projeto atual mantendo compatibilidade.' : 'Modo: Criar novo aplicativo completo do zero.',
    `Especificação do aplicativo:\n${prompt.trim()}`,
    existingContext,
  ]
    .filter(Boolean)
    .join('\n\n');

  const fallbackName = projectName?.trim() || prompt.trim().slice(0, 42) || 'App KASH Studio';

  type ParsedStudioApp = NonNullable<ReturnType<typeof parseGeneratedAppPayload>>;
  type AttemptResult = {
    fullText: string;
    modelUsed: string;
    parsed: ParsedStudioApp | null;
  };

  let lastEmittedFileCount = 0;

  const studioThinkingLevel =
    requestedCfg.thinkingLevel === ThinkingLevel.MEDIUM
      ? ThinkingLevel.HIGH
      : requestedCfg.thinkingLevel;

  const tryGeminiStructured = async (geminiModelId: string): Promise<AttemptResult> => {
    onStatus?.(`Arquitetando aplicativo com ${geminiModelId}...`, 0, []);
    const out = await runGeminiStudioStructuredApp({
      apiModel: geminiModelId,
      thinkingLevel: studioThinkingLevel,
      systemInstruction,
      userPrompt,
      onProgress: (chars, accumulated) => {
        const detected = accumulated ? detectStreamedPathsFromPartialJson(accumulated) : [];
        const activeFile = detected[detected.length - 1];
        if (detected.length > lastEmittedFileCount) {
          lastEmittedFileCount = detected.length;
        }
        const label = activeFile
          ? `Gerando ${activeFile} (${detected.length} arquivo${detected.length > 1 ? 's' : ''} · ${(chars / 1024).toFixed(1)} KB)...`
          : `Gerando código e estrutura (${(chars / 1024).toFixed(1)} KB)...`;
        onStatus?.(label, chars, detected);
      },
      signal,
    });
    return {
      fullText: out.fullText,
      modelUsed: out.modelUsed,
      parsed: parseGeneratedAppPayload(out.fullText, fallbackName),
    };
  };

  const tryUniversalModel = async (
    cfg: ReturnType<typeof resolveUniversalModel>
  ): Promise<AttemptResult> => {
    onStatus?.(`Construindo aplicativo com ${cfg.label}...`, 0, []);
    const toolCtx: KashToolContext = {
      userId: dbUser.id,
      conversationId: 0,
      projectTitle: sanitizeProjectName(projectName || 'App KASH Studio'),
      modelId: cfg.id,
      attachments: [],
      collectedSources: new Map(),
      collectedImages: [],
      collectedSavedFiles: [],
    };
    let accumulated = '';
    let lastNotify = 0;
    const result = await runUniversalChatWithTools({
      modelCfg: cfg,
      effectiveThinkingLevel: cfg.thinkingLevel,
      systemInstruction,
      history: [{ role: 'user', content: userPrompt, attachments: [] }],
      enableGoogleSearch: false,
      disableTools: true,
      toolCtx,
      onChunk: (piece) => {
        accumulated += piece;
        const now = Date.now();
        if (now - lastNotify > 550) {
          lastNotify = now;
          const detected = detectStreamedPathsFromPartialJson(accumulated);
          const activeFile = detected[detected.length - 1];
          const label = activeFile
            ? `Gerando ${activeFile} (${(accumulated.length / 1024).toFixed(1)} KB)...`
            : `Gerando arquivos (${(accumulated.length / 1024).toFixed(1)} KB)...`;
          onStatus?.(label, accumulated.length, detected);
        }
      },
      signal,
    });
    const text = result.fullText || '';
    return {
      fullText: text,
      modelUsed: result.providerUsed || cfg.id,
      parsed: parseGeneratedAppPayload(text, fallbackName),
    };
  };

  let attemptOut: AttemptResult = {
    fullText: '',
    modelUsed: requestedCfg.id,
    parsed: null,
  };
  let primaryError: unknown = null;

  if (requestedCfg.provider === 'gemini') {
    try {
      attemptOut = await tryGeminiStructured(requestedCfg.apiModel);
    } catch (err) {
      primaryError = err;
    }
    if (
      (!attemptOut.parsed || !attemptOut.parsed.files?.length) &&
      !signal?.aborted
    ) {
      const fallbackModelId = isProviderConfigured('anthropic')
        ? 'anthropic/claude-sonnet-4-6'
        : isProviderConfigured('gemini')
        ? 'gemini-3-flash-preview'
        : isProviderConfigured('openai')
        ? 'openai/gpt-4.1-mini'
        : isProviderConfigured('groq')
        ? 'groq/auto'
        : '';
      if (fallbackModelId) {
        try {
          console.info(
            `[Studio generate-app] Alternando para ${fallbackModelId}:`,
            primaryError instanceof Error ? primaryError.message : String(primaryError)
          );
          attemptOut = await tryUniversalModel(resolveUniversalModel(fallbackModelId));
        } catch (fallbackErr) {
          if (!primaryError) primaryError = fallbackErr;
        }
      }
    }
  } else {
    try {
      attemptOut = await tryUniversalModel(requestedCfg);
    } catch (err) {
      primaryError = err;
    }
    if (
      (!attemptOut.parsed || !attemptOut.parsed.files?.length) &&
      isProviderConfigured('gemini') &&
      !signal?.aborted
    ) {
      try {
        console.info(
          `[Studio generate-app] Alternando de ${requestedCfg.id} para Gemini:`,
          primaryError instanceof Error ? primaryError.message : 'saída incompleta'
        );
        attemptOut = await tryGeminiStructured('gemini-4-hydrogen');
      } catch (gemErr) {
        if (!primaryError) primaryError = gemErr;
      }
    }
  }

  const { fullText, modelUsed, parsed } = attemptOut;

  if (!parsed || !parsed.files?.length) {
    if (primaryError) throw primaryError;
    console.warn(
      `[Studio generate-app] Failed to parse output for ${modelUsed} (len=${fullText.length}):`,
      fullText.slice(0, 320)
    );
    throw new Error(
      'A IA não retornou a estrutura completa dos arquivos. Tente detalhar um pouco mais ou usar o modelo Gemini.'
    );
  }

  onStatus?.(
    'Validando estrutura e salvando arquivos no KASH Studio...',
    fullText.length,
    parsed.files.map((f) => f.path)
  );

  const normalizedFiles = normalizeGeneratedStudioFiles(parsed.files, safeStack);

  const targetProjectName = projectName?.trim()
    ? sanitizeProjectName(projectName)
    : parsed.projectName;

  const existingRows = await db
    .select()
    .from(workspaceFiles)
    .where(
      and(
        eq(workspaceFiles.userId, dbUser.id),
        eq(workspaceFiles.projectName, targetProjectName)
      )
    );

  const savedFiles = [];
  for (const entry of normalizedFiles) {
    const mimeType = guessStudioMime(entry.path);
    const language = guessStudioLang(entry.path);
    const sizeBytes = Buffer.byteLength(entry.content, 'utf8');
    const match = existingRows.find((r) => r.filename === entry.path && !r.isBinary);
    if (match) {
      const [updated] = await db
        .update(workspaceFiles)
        .set({
          content: entry.content,
          mimeType,
          language,
          sizeBytes,
          updatedAt: new Date(),
        })
        .where(and(eq(workspaceFiles.id, match.id), eq(workspaceFiles.userId, dbUser.id)))
        .returning();
      savedFiles.push(updated);
    } else {
      const [inserted] = await db
        .insert(workspaceFiles)
        .values({
          userId: dbUser.id,
          conversationId: null,
          projectName: targetProjectName,
          folderPath: '/studio',
          filename: entry.path,
          mimeType,
          language,
          content: entry.content,
          isBinary: false,
          sizeBytes,
        })
        .returning();
      savedFiles.push(inserted);
    }
  }

  await recordUsageLog({
    userId: dbUser.id,
    actionType: 'tool',
    modelId: modelUsed,
    inputTokens: estimateTokens(systemInstruction + userPrompt),
    outputTokens: estimateTokens(fullText),
    detail: `KASH Studio App (${safeStack}): ${targetProjectName}`,
  });

  return {
    projectName: targetProjectName,
    entryFile: parsed.entryFile,
    summary: parsed.summary,
    files: savedFiles.filter(Boolean),
    modelUsed,
  };
}

platformRouter.post('/studio/generate-app', async (req: AuthRequest, res) => {
  req.setTimeout?.(240_000);
  res.setTimeout?.(240_000);
  try {
    const dbUser = req.dbUser!;
    const { prompt, projectName, stack, themeStyle, evolutionMode, modelId, existingFiles } =
      req.body as {
        prompt?: string;
        projectName?: string;
        stack?: 'web' | 'react' | 'pwa' | 'node';
        themeStyle?: string;
        evolutionMode?: 'evolve' | 'scratch';
        modelId?: string;
        existingFiles?: Array<{ filename?: string; content?: string }>;
      };

    if (!prompt?.trim()) {
      return res.status(400).json({ error: 'Descreva o aplicativo ou sistema que deseja criar.' });
    }

    const [studioAccess, appAccess] = await Promise.all([
      checkUserFeatureAccess(dbUser.id, 'studio_ai'),
      checkUserFeatureAccess(dbUser.id, 'app_builder'),
    ]);
    if (!studioAccess.allowed || !appAccess.allowed) {
      const denied = !studioAccess.allowed ? studioAccess : appAccess;
      return res.status(403).json({
        error: denied.reason || 'Criação de aplicativos no KASH Studio indisponível neste plano.',
        upgradeRequired: true,
        requiredPlan: denied.requiredPlan || 'pro',
      });
    }

    const modelCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
    const modelAccess = await checkModelAccess(dbUser.id, modelCfg.id);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || 'Modelo indisponível neste plano.',
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || 'pro',
      });
    }

    const quota = await checkUserQuota(dbUser.id, 'chat', 0, modelCfg.id);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || 'Cota atingida.' });
    }

    const payload = await generateStudioProjectWithAI({
      dbUser,
      prompt,
      projectName,
      stack,
      themeStyle,
      evolutionMode,
      modelId,
      existingFiles,
    });

    res.status(201).json(payload);
  } catch (err) {
    const formatted = formatGeminiError(err);
    console.error('Erro em /api/studio/generate-app:', err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

platformRouter.post('/studio/generate-app/stream', async (req: AuthRequest, res) => {
  req.setTimeout?.(240_000);
  res.setTimeout?.(240_000);
  const dbUser = req.dbUser!;
  const { prompt, projectName, stack, themeStyle, evolutionMode, modelId, existingFiles } =
    req.body as {
      prompt?: string;
      projectName?: string;
      stack?: 'web' | 'react' | 'pwa' | 'node';
      themeStyle?: string;
      evolutionMode?: 'evolve' | 'scratch';
      modelId?: string;
      existingFiles?: Array<{ filename?: string; content?: string }>;
    };

  if (!prompt?.trim()) {
    return res.status(400).json({ error: 'Descreva o aplicativo ou sistema que deseja criar.' });
  }

  const [studioAccess, appAccess] = await Promise.all([
    checkUserFeatureAccess(dbUser.id, 'studio_ai'),
    checkUserFeatureAccess(dbUser.id, 'app_builder'),
  ]);
  if (!studioAccess.allowed || !appAccess.allowed) {
    const denied = !studioAccess.allowed ? studioAccess : appAccess;
    return res.status(403).json({
      error: denied.reason || 'Criação de aplicativos no KASH Studio indisponível neste plano.',
      upgradeRequired: true,
      requiredPlan: denied.requiredPlan || 'pro',
    });
  }

  const modelCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
  const modelAccess = await checkModelAccess(dbUser.id, modelCfg.id);
  if (!modelAccess.allowed) {
    return res.status(403).json({
      error: modelAccess.reason || 'Modelo indisponível neste plano.',
      upgradeRequired: true,
      requiredPlan: modelAccess.requiredPlan || 'pro',
    });
  }

  const quota = await checkUserQuota(dbUser.id, 'chat', 0, modelCfg.id);
  if (!quota.allowed) {
    return res.status(429).json({ error: quota.reason || 'Cota atingida.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendSse = (event: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  let lastStatusSent = 0;
  let latestStatusMessage = 'Iniciando KASH Studio...';
  let latestChars = 0;
  let latestFilesDetected: string[] = [];
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      sendSse({
        type: 'status',
        message: latestStatusMessage,
        chars: latestChars,
        filesDetected: latestFilesDetected,
      });
    }
  }, 3000);

  try {
    sendSse({ type: 'status', message: 'Conectando ao motor de criação KASH Studio...', chars: 0, filesDetected: [] });
    const payload = await generateStudioProjectWithAI({
      dbUser,
      prompt,
      projectName,
      stack,
      themeStyle,
      evolutionMode,
      modelId,
      existingFiles,
      signal: controller.signal,
      onStatus: (message, chars, filesDetected) => {
        latestStatusMessage = message;
        if (typeof chars === 'number') latestChars = chars;
        if (Array.isArray(filesDetected)) latestFilesDetected = filesDetected;
        const now = Date.now();
        if (now - lastStatusSent >= 400) {
          lastStatusSent = now;
          sendSse({
            type: 'status',
            message,
            chars: latestChars,
            filesDetected: latestFilesDetected,
          });
        }
      },
    });
    clearInterval(heartbeat);
    if (!controller.signal.aborted && !res.writableEnded) {
      sendSse({ type: 'done', ...payload });
    }
    res.end();
  } catch (err) {
    clearInterval(heartbeat);
    if (controller.signal.aborted || res.writableEnded) {
      if (!res.writableEnded) res.end();
      return;
    }
    const formatted = formatGeminiError(err);
    console.error('Erro em /api/studio/generate-app/stream:', err);
    sendSse({ type: 'error', error: formatted.message });
    res.end();
  }
});

// ==========================================
// 4. KASH CLOUD (Upload, Backup ZIP & Restore)
// ==========================================
platformRouter.post('/cloud/upload', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { filename, projectName, folderPath, mimeType, dataBase64, textContent } = req.body as {
      filename?: string;
      projectName?: string;
      folderPath?: string;
      mimeType?: string;
      dataBase64?: string;
      textContent?: string;
    };

    if (!filename?.trim()) {
      return res.status(400).json({ error: 'Nome do arquivo é obrigatório.' });
    }

    const safeName = sanitizeFilename(filename);
    const safeProj = sanitizeProjectName(projectName || 'KASH Cloud');
    const safeFolder = sanitizeFolderPath(folderPath);

    let storedContent = '';
    let isBinary = false;
    let sizeBytes = 0;

    if (typeof textContent === 'string' && !dataBase64) {
      storedContent = textContent;
      isBinary = false;
      sizeBytes = Buffer.byteLength(textContent, 'utf8');
    } else if (typeof dataBase64 === 'string' && dataBase64.trim()) {
      const cleanB64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      sizeBytes = buf.byteLength;
      const isTextMime =
        (mimeType || '').startsWith('text/') ||
        /\.(txt|md|json|csv|html|css|js|jsx|ts|tsx|py|sql|xml|svg|sh)$/i.test(safeName);
      if (isTextMime) {
        storedContent = buf.toString('utf8');
        isBinary = false;
      } else {
        storedContent = cleanB64;
        isBinary = true;
      }
    } else {
      return res.status(400).json({ error: 'Envie o conteúdo do arquivo.' });
    }

    if (sizeBytes > 12 * 1024 * 1024) {
      return res.status(400).json({ error: 'Tamanho máximo por upload individual é 12 MB.' });
    }

    const quota = await checkUserQuota(dbUser.id, 'storage', sizeBytes);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || 'Espaço do KASH Cloud excedido.' });
    }

    const ext = safeName.split('.').pop()?.toLowerCase() || 'text';
    const created = await insertStoredWorkspaceFile({
      userId: dbUser.id,
      conversationId: null,
      projectName: safeProj,
      folderPath: safeFolder,
      filename: safeName,
      mimeType: mimeType || 'application/octet-stream',
      language: ext,
      content: storedContent,
      isBinary,
      sizeBytes,
    });

    res.status(201).json({ file: created });
  } catch (err) {
    console.error('Erro em /api/cloud/upload:', err);
    res.status(500).json({ error: 'Falha ao enviar arquivo para o KASH Cloud.' });
  }
});

platformRouter.get('/cloud/backup', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [projRows, fileRows, memRows, agentRows, autoRows] = await Promise.all([
      db.select().from(projects).where(eq(projects.userId, dbUser.id)),
      db.select().from(workspaceFiles).where(eq(workspaceFiles.userId, dbUser.id)),
      db.select().from(memories).where(eq(memories.userId, dbUser.id)),
      db.select().from(agents).where(eq(agents.userId, dbUser.id)),
      db.select().from(automations).where(eq(automations.userId, dbUser.id)),
    ]);

    const zip = new JSZip();
    const manifest = {
      version: 1,
      exportedAt: new Date().toISOString(),
      ownerEmail: dbUser.email,
      projects: projRows,
      memories: memRows,
      agents: agentRows,
      automations: autoRows,
      filesMeta: fileRows.map((f) => ({
        projectName: f.projectName,
        folderPath: f.folderPath,
        filename: f.filename,
        mimeType: f.mimeType,
        language: f.language,
        isBinary: f.isBinary,
        sizeBytes: f.sizeBytes,
      })),
    };
    zip.file('kash-backup-manifest.json', JSON.stringify(manifest, null, 2));

    const usedPaths = new Set<string>();
    for (const f of fileRows) {
      const projSlug = sanitizeProjectName(f.projectName).replace(/\//g, '_');
      const folderPart = sanitizeFolderPath(f.folderPath).replace(/^\/+/, '');
      let relPath = ['files', projSlug, folderPart, sanitizeFilename(f.filename)]
        .filter(Boolean)
        .join('/');
      if (usedPaths.has(relPath)) {
        relPath = ['files', projSlug, folderPart, `${f.id}_${sanitizeFilename(f.filename)}`]
          .filter(Boolean)
          .join('/');
      }
      usedPaths.add(relPath);
      if (f.isBinary) {
        const buf = await readWorkspaceFileBuffer(f);
        zip.file(relPath, buf);
      } else {
        zip.file(relPath, f.content);
      }
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="kash-cloud-backup-${stamp}.zip"`);
    res.setHeader('Content-Length', String(buffer.byteLength));
    res.send(buffer);
  } catch (err) {
    console.error('Erro ao gerar backup KASH Cloud:', err);
    res.status(500).json({ error: 'Falha ao gerar arquivo ZIP de backup.' });
  }
});

platformRouter.post('/cloud/restore', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { zipBase64 } = req.body as { zipBase64?: string };
    if (!zipBase64?.trim()) {
      return res.status(400).json({ error: 'Selecione um arquivo ZIP de backup KASH Cloud.' });
    }
    const cleanB64 = zipBase64.includes(',') ? zipBase64.split(',')[1] : zipBase64;
    const zip = await JSZip.loadAsync(Buffer.from(cleanB64, 'base64'));

    const manifestFile = zip.file('kash-backup-manifest.json');
    let restoredProjects = 0;
    let restoredMemories = 0;
    let restoredFiles = 0;

    if (manifestFile) {
      const manifestRaw = await manifestFile.async('string');
      const manifest = JSON.parse(manifestRaw) as {
        projects?: Array<{
          name: string;
          description?: string;
          status?: string;
          targetStack?: string;
          instructions?: string;
          tasks?: ProjectTask[];
        }>;
        memories?: Array<{ content: string; category?: string; projectName?: string }>;
        filesMeta?: Array<{
          projectName: string;
          folderPath?: string;
          filename: string;
          mimeType?: string;
          language?: string;
          isBinary?: boolean;
        }>;
      };

      for (const p of manifest.projects || []) {
        if (!p?.name) continue;
        await db.insert(projects).values({
          userId: dbUser.id,
          name: sanitizeProjectName(p.name),
          description: p.description || '',
          status: p.status || 'ativo',
          targetStack: p.targetStack || 'Web / Full-Stack',
          instructions: p.instructions || '',
          tasks: Array.isArray(p.tasks) ? p.tasks : [],
        });
        restoredProjects += 1;
      }

      for (const m of manifest.memories || []) {
        if (!m?.content) continue;
        await db.insert(memories).values({
          userId: dbUser.id,
          content: m.content.slice(0, 600),
          category: m.category || 'geral',
          projectName: m.projectName || '',
          active: true,
        });
        restoredMemories += 1;
      }
    }

    const entries = Object.values(zip.files).filter(
      (entry) => !entry.dir && entry.name !== 'kash-backup-manifest.json'
    );

    for (const entry of entries.slice(0, 80)) {
      const parts = entry.name.split('/');
      const filename = sanitizeFilename(parts[parts.length - 1] || entry.name);
      const projName = parts[0] === 'files' && parts[1] ? sanitizeProjectName(parts[1]) : 'Restaurado';
      const folderPath =
        parts[0] === 'files' && parts.length > 3
          ? sanitizeFolderPath(parts.slice(2, -1).join('/'))
          : '/';
      const isText = /\.(txt|md|json|csv|html|css|js|jsx|ts|tsx|py|sql|xml|svg|sh|gradle|kt|java)$/i.test(
        filename
      );
      const buf = await entry.async('nodebuffer');
      const quota = await checkUserQuota(dbUser.id, 'storage', buf.byteLength);
      if (!quota.allowed) break;

      await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: null,
        projectName: projName,
        folderPath,
        filename,
        mimeType: isText ? 'text/plain;charset=utf-8' : 'application/octet-stream',
        language: filename.split('.').pop() || 'text',
        content: isText ? buf.toString('utf8') : buf.toString('base64'),
        isBinary: !isText,
        sizeBytes: buf.byteLength,
      });
      restoredFiles += 1;
    }

    res.json({
      ok: true,
      restored: { projects: restoredProjects, memories: restoredMemories, files: restoredFiles },
    });
  } catch (err) {
    console.error('Erro ao restaurar backup:', err);
    res.status(500).json({ error: 'Arquivo ZIP inválido ou corrompido para restauração.' });
  }
});

// ==========================================
// 5. KASH AGENTS (Custom & Multi-Agent Pipeline)
// ==========================================
platformRouter.get('/agents', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [agentList, runList] = await Promise.all([
      ensureUserDefaultAgents(dbUser.id),
      db
        .select()
        .from(agentRuns)
        .where(eq(agentRuns.userId, dbUser.id))
        .orderBy(desc(agentRuns.createdAt))
        .limit(15),
    ]);
    res.json({ agents: agentList, runs: runList });
  } catch (err) {
    console.error('Erro ao listar agentes:', err);
    res.status(500).json({ error: 'Falha ao carregar agentes.' });
  }
});

platformRouter.post('/agents', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const agentFeature = await checkUserFeatureAccess(dbUser.id, 'agents');
    if (!agentFeature.allowed) {
      return res.status(403).json({
        error: agentFeature.reason || 'Agentes inteligentes estão disponíveis no plano KASH ULTRA.',
        upgradeRequired: true,
        requiredPlan: agentFeature.requiredPlan || 'ultra',
      });
    }
    const quota = await checkUserQuota(dbUser.id, 'agent_create');
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || 'Limite de agentes atingido.' });
    }

    const { name, role, description, systemPrompt, modelId, allowedTools, accentColor } =
      req.body as {
        name?: string;
        role?: string;
        description?: string;
        systemPrompt?: string;
        modelId?: string;
        allowedTools?: string[];
        accentColor?: string;
      };

    if (!name?.trim() || !systemPrompt?.trim()) {
      return res.status(400).json({ error: 'Informe nome e instruções do agente.' });
    }

    const safeAgentModelId = resolveUniversalModel(modelId).id;
    const modelAccess = await checkModelAccess(dbUser.id, safeAgentModelId);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || 'pro',
      });
    }

    const [created] = await db
      .insert(agents)
      .values({
        userId: dbUser.id,
        name: name.trim().slice(0, 80),
        role: (role || 'Especialista').trim().slice(0, 60),
        description: (description || '').trim().slice(0, 400),
        systemPrompt: systemPrompt.trim().slice(0, 4000),
        modelId: safeAgentModelId,
        allowedTools: Array.isArray(allowedTools)
          ? allowedTools.filter((t) => typeof t === 'string').slice(0, 12)
          : [],
        accentColor: ['blue', 'emerald', 'amber', 'violet'].includes(accentColor || '')
          ? accentColor!
          : 'blue',
      })
      .returning();

    res.status(201).json({ agent: created });
  } catch (err) {
    console.error('Erro ao criar agente:', err);
    res.status(500).json({ error: 'Não foi possível criar o agente.' });
  }
});

platformRouter.patch('/agents/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(agents)
      .where(and(eq(agents.id, id), eq(agents.userId, dbUser.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Agente não encontrado.' });

    const { name, role, description, systemPrompt, modelId, allowedTools, accentColor } =
      req.body as {
        name?: string;
        role?: string;
        description?: string;
        systemPrompt?: string;
        modelId?: string;
        allowedTools?: string[];
        accentColor?: string;
      };

    if (modelId) {
      const requestedModelId = resolveUniversalModel(modelId).id;
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || 'pro',
        });
      }
    }

    const [updated] = await db
      .update(agents)
      .set({
        name: name?.trim() ? name.trim().slice(0, 80) : existing.name,
        role: role?.trim() ? role.trim().slice(0, 60) : existing.role,
        description:
          typeof description === 'string' ? description.trim().slice(0, 400) : existing.description,
        systemPrompt: systemPrompt?.trim()
          ? systemPrompt.trim().slice(0, 4000)
          : existing.systemPrompt,
        modelId: modelId ? resolveUniversalModel(modelId).id : existing.modelId,
        allowedTools: Array.isArray(allowedTools)
          ? allowedTools.filter((t) => typeof t === 'string').slice(0, 12)
          : existing.allowedTools,
        accentColor: ['blue', 'emerald', 'amber', 'violet'].includes(accentColor || '')
          ? accentColor!
          : existing.accentColor,
        updatedAt: new Date(),
      })
      .where(and(eq(agents.id, id), eq(agents.userId, dbUser.id)))
      .returning();

    res.json({ agent: updated });
  } catch (err) {
    console.error('Erro ao atualizar agente:', err);
    res.status(500).json({ error: 'Falha ao atualizar agente.' });
  }
});

platformRouter.delete('/agents/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(agents)
      .where(and(eq(agents.id, id), eq(agents.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Agente não encontrado.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao excluir agente:', err);
    res.status(500).json({ error: 'Falha ao excluir agente.' });
  }
});

platformRouter.post('/agents/collaborate', async (req: AuthRequest, res) => {
  const dbUser = req.dbUser!;
  const { goal, agentIds, projectName } = req.body as {
    goal?: string;
    agentIds?: number[];
    projectName?: string;
  };

  if (!goal?.trim() || !Array.isArray(agentIds) || agentIds.length === 0) {
    return res.status(400).json({ error: 'Informe o objetivo e selecione ao menos 1 agente.' });
  }

  const agentAccess = await checkUserFeatureAccess(dbUser.id, 'agents');
  if (!agentAccess.allowed) {
    return res.status(403).json({
      error: agentAccess.reason || 'Colaboração multi-agente requer o plano KASH ULTRA.',
      upgradeRequired: true,
      requiredPlan: agentAccess.requiredPlan || 'ultra',
    });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEv = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const result = await runAgentCollaborationPipeline({
      userId: dbUser.id,
      goal: goal.trim().slice(0, 4000),
      agentIds: agentIds.map(Number).filter((n) => Number.isInteger(n)),
      projectName: typeof projectName === 'string' ? projectName.trim().slice(0, 80) : undefined,
      onStepStart: (step) => sendEv({ type: 'step_start', step }),
      onStepComplete: (step) => sendEv({ type: 'step_complete', step }),
      onToolEvent: (event) => sendEv({ type: 'tool_event', event }),
      onFileCreated: (file) => sendEv({ type: 'file_created', file }),
    });
    sendEv({ type: 'done', ...result });
    res.end();
  } catch (err) {
    sendEv({
      type: 'error',
      error: err instanceof Error ? err.message : 'Falha na colaboração entre agentes.',
    });
    res.end();
  }
});

// ==========================================
// 6. KASH CONNECT (Encrypted Integrations & Tests)
// ==========================================
platformRouter.get('/integrations', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const rows = await db
      .select({
        id: integrations.id,
        userId: integrations.userId,
        name: integrations.name,
        providerType: integrations.providerType,
        endpointUrl: integrations.endpointUrl,
        httpMethod: integrations.httpMethod,
        headerKeys: integrations.headerKeys,
        description: integrations.description,
        active: integrations.active,
        lastStatus: integrations.lastStatus,
        lastTestedAt: integrations.lastTestedAt,
        createdAt: integrations.createdAt,
        updatedAt: integrations.updatedAt,
      })
      .from(integrations)
      .where(eq(integrations.userId, dbUser.id))
      .orderBy(desc(integrations.updatedAt));
    res.json({ integrations: rows });
  } catch (err) {
    console.error('Erro ao listar integrações:', err);
    res.status(500).json({ error: 'Falha ao carregar integrações KASH Connect.' });
  }
});

platformRouter.post('/integrations', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { name, providerType, endpointUrl, httpMethod, headers, description, active } =
      req.body as {
        name?: string;
        providerType?: string;
        endpointUrl?: string;
        httpMethod?: string;
        headers?: Record<string, string>;
        description?: string;
        active?: boolean;
      };

    if (!name?.trim() || !endpointUrl?.trim()) {
      return res.status(400).json({ error: 'Informe nome e URL pública da integração.' });
    }

    const safeUrl = await assertSafePublicUrl(endpointUrl.trim());
    const cleanHeaders: Record<string, string> = {};
    if (headers && typeof headers === 'object') {
      for (const [k, v] of Object.entries(headers)) {
        if (k.trim() && typeof v === 'string' && v.trim()) {
          cleanHeaders[k.trim().slice(0, 80)] = v.trim().slice(0, 1200);
        }
      }
    }

    const encrypted = Object.keys(cleanHeaders).length > 0 ? encryptSecretJson(cleanHeaders) : '';
    const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(
      (httpMethod || 'POST').toUpperCase()
    )
      ? (httpMethod || 'POST').toUpperCase()
      : 'POST';

    const [created] = await db
      .insert(integrations)
      .values({
        userId: dbUser.id,
        name: name.trim().slice(0, 80),
        providerType: ['rest_api', 'webhook', 'rss'].includes(providerType || '')
          ? providerType!
          : 'rest_api',
        endpointUrl: safeUrl.toString(),
        httpMethod: method,
        headersEncrypted: encrypted,
        headerKeys: Object.keys(cleanHeaders),
        description: (description || '').trim().slice(0, 400),
        active: active !== false,
      })
      .returning({
        id: integrations.id,
        userId: integrations.userId,
        name: integrations.name,
        providerType: integrations.providerType,
        endpointUrl: integrations.endpointUrl,
        httpMethod: integrations.httpMethod,
        headerKeys: integrations.headerKeys,
        description: integrations.description,
        active: integrations.active,
        lastStatus: integrations.lastStatus,
        lastTestedAt: integrations.lastTestedAt,
        createdAt: integrations.createdAt,
        updatedAt: integrations.updatedAt,
      });

    res.status(201).json({ integration: created });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Não foi possível criar a integração.',
    });
  }
});

platformRouter.patch('/integrations/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(integrations)
      .where(and(eq(integrations.id, id), eq(integrations.userId, dbUser.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Integração não encontrada.' });

    const { name, providerType, endpointUrl, httpMethod, headers, description, active } =
      req.body as {
        name?: string;
        providerType?: string;
        endpointUrl?: string;
        httpMethod?: string;
        headers?: Record<string, string>;
        description?: string;
        active?: boolean;
      };

    const nextUrl = endpointUrl?.trim()
      ? (await assertSafePublicUrl(endpointUrl.trim())).toString()
      : existing.endpointUrl;

    let nextEncrypted = existing.headersEncrypted;
    let nextHeaderKeys = existing.headerKeys;
    if (headers && typeof headers === 'object') {
      const cleanHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(headers)) {
        if (k.trim() && typeof v === 'string' && v.trim()) {
          cleanHeaders[k.trim().slice(0, 80)] = v.trim().slice(0, 1200);
        }
      }
      nextEncrypted =
        Object.keys(cleanHeaders).length > 0 ? encryptSecretJson(cleanHeaders) : '';
      nextHeaderKeys = Object.keys(cleanHeaders);
    }

    const [updated] = await db
      .update(integrations)
      .set({
        name: name?.trim() ? name.trim().slice(0, 80) : existing.name,
        providerType: ['rest_api', 'webhook', 'rss'].includes(providerType || '')
          ? providerType!
          : existing.providerType,
        endpointUrl: nextUrl,
        httpMethod:
          httpMethod &&
          ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(httpMethod.toUpperCase())
            ? httpMethod.toUpperCase()
            : existing.httpMethod,
        headersEncrypted: nextEncrypted,
        headerKeys: nextHeaderKeys,
        description:
          typeof description === 'string' ? description.trim().slice(0, 400) : existing.description,
        active: typeof active === 'boolean' ? active : existing.active,
        updatedAt: new Date(),
      })
      .where(and(eq(integrations.id, id), eq(integrations.userId, dbUser.id)))
      .returning({
        id: integrations.id,
        userId: integrations.userId,
        name: integrations.name,
        providerType: integrations.providerType,
        endpointUrl: integrations.endpointUrl,
        httpMethod: integrations.httpMethod,
        headerKeys: integrations.headerKeys,
        description: integrations.description,
        active: integrations.active,
        lastStatus: integrations.lastStatus,
        lastTestedAt: integrations.lastTestedAt,
        createdAt: integrations.createdAt,
        updatedAt: integrations.updatedAt,
      });

    res.json({ integration: updated });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Falha ao atualizar integração.',
    });
  }
});

platformRouter.delete('/integrations/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(integrations)
      .where(and(eq(integrations.id, id), eq(integrations.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Integração não encontrada.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao remover integração:', err);
    res.status(500).json({ error: 'Falha ao excluir integração.' });
  }
});

platformRouter.post('/integrations/:id/test', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const { payload, queryParams } = (req.body || {}) as {
      payload?: unknown;
      queryParams?: Record<string, string>;
    };

    const result = await executeIntegrationRequest({
      integrationId: id,
      userId: dbUser.id,
      payload,
      queryParams,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Falha ao testar integração.',
    });
  }
});

// ==========================================
// 7. KASH AUTOMATION & NOTIFICATIONS
// ==========================================
platformRouter.get('/automations', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [autoList, runList, notifList] = await Promise.all([
      db
        .select()
        .from(automations)
        .where(eq(automations.userId, dbUser.id))
        .orderBy(desc(automations.updatedAt)),
      db
        .select()
        .from(automationRuns)
        .where(eq(automationRuns.userId, dbUser.id))
        .orderBy(desc(automationRuns.createdAt))
        .limit(30),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, dbUser.id))
        .orderBy(desc(notifications.createdAt))
        .limit(40),
    ]);

    res.json({ automations: autoList, runs: runList, notifications: notifList });
  } catch (err) {
    console.error('Erro ao listar automações:', err);
    res.status(500).json({ error: 'Falha ao carregar automações e lembretes.' });
  }
});

platformRouter.post('/automations', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const quota = await checkUserQuota(dbUser.id, 'automation_create');
    if (!quota.allowed) {
      const autoAccess = await checkUserFeatureAccess(dbUser.id, 'automations');
      return res.status(autoAccess.allowed ? 429 : 403).json({
        error: quota.reason || 'Limite de automações atingido.',
        upgradeRequired: true,
        requiredPlan: autoAccess.allowed ? undefined : 'ultra',
      });
    }

    const {
      name,
      description,
      prompt,
      modelId,
      agentId,
      projectName,
      integrationId,
      scheduleType,
      intervalMinutes,
      status,
    } = req.body as {
      name?: string;
      description?: string;
      prompt?: string;
      modelId?: string;
      agentId?: number | null;
      projectName?: string;
      integrationId?: number | null;
      scheduleType?: string;
      intervalMinutes?: number;
      status?: string;
    };

    if (!name?.trim() || !prompt?.trim()) {
      return res.status(400).json({ error: 'Informe nome e prompt da automação.' });
    }

    const safeAutoModelId = resolveUniversalModel(modelId).id;
    const modelAccess = await checkModelAccess(dbUser.id, safeAutoModelId);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || 'pro',
      });
    }

    const safeSchedule = ['interval', 'daily', 'once', 'manual'].includes(scheduleType || '')
      ? scheduleType!
      : 'interval';
    const safeInterval = Math.max(5, Math.min(10080, Number(intervalMinutes || 60)));
    const safeStatus = status === 'paused' ? 'paused' : 'active';

    const [created] = await db
      .insert(automations)
      .values({
        userId: dbUser.id,
        name: name.trim().slice(0, 90),
        description: (description || '').trim().slice(0, 400),
        prompt: prompt.trim().slice(0, 3000),
        modelId: safeAutoModelId,
        agentId: typeof agentId === 'number' && agentId > 0 ? agentId : null,
        projectName: typeof projectName === 'string' ? projectName.trim().slice(0, 80) : '',
        integrationId: typeof integrationId === 'number' && integrationId > 0 ? integrationId : null,
        scheduleType: safeSchedule,
        intervalMinutes: safeInterval,
        nextRunAt: safeStatus === 'active' ? computeNextRunAt(safeSchedule, safeInterval) : null,
        status: safeStatus,
      })
      .returning();

    res.status(201).json({ automation: created });
  } catch (err) {
    console.error('Erro ao criar automação:', err);
    res.status(500).json({ error: 'Não foi possível criar a automação.' });
  }
});

platformRouter.patch('/automations/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db
      .select()
      .from(automations)
      .where(and(eq(automations.id, id), eq(automations.userId, dbUser.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Automação não encontrada.' });

    const {
      status,
      scheduleType,
      intervalMinutes,
      prompt,
      name,
      description,
      modelId,
      agentId,
      projectName,
      integrationId,
    } = req.body as {
      status?: string;
      scheduleType?: string;
      intervalMinutes?: number;
      prompt?: string;
      name?: string;
      description?: string;
      modelId?: string;
      agentId?: number | null;
      projectName?: string;
      integrationId?: number | null;
    };

    let nextModelId = existing.modelId;
    if (modelId) {
      const requestedModelId = resolveUniversalModel(modelId).id;
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || 'Este modelo requer um plano superior em KASH Premium.',
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || 'pro',
        });
      }
      nextModelId = requestedModelId;
    }

    const nextSchedule = ['interval', 'daily', 'once', 'manual'].includes(scheduleType || '')
      ? scheduleType!
      : existing.scheduleType;
    const nextInterval =
      typeof intervalMinutes === 'number'
        ? Math.max(5, Math.min(10080, intervalMinutes))
        : existing.intervalMinutes;
    const nextStatus = ['active', 'paused', 'completed'].includes(status || '')
      ? status!
      : existing.status;

    const [updated] = await db
      .update(automations)
      .set({
        name: name?.trim() ? name.trim().slice(0, 90) : existing.name,
        description:
          typeof description === 'string' ? description.trim().slice(0, 400) : existing.description,
        prompt: prompt?.trim() ? prompt.trim().slice(0, 3000) : existing.prompt,
        modelId: nextModelId,
        agentId:
          agentId === null
            ? null
            : typeof agentId === 'number' && agentId > 0
            ? agentId
            : existing.agentId,
        projectName:
          typeof projectName === 'string' ? projectName.trim().slice(0, 80) : existing.projectName,
        integrationId:
          integrationId === null
            ? null
            : typeof integrationId === 'number' && integrationId > 0
            ? integrationId
            : existing.integrationId,
        scheduleType: nextSchedule,
        intervalMinutes: nextInterval,
        status: nextStatus,
        nextRunAt:
          nextStatus === 'active' ? computeNextRunAt(nextSchedule, nextInterval) : null,
        updatedAt: new Date(),
      })
      .where(and(eq(automations.id, id), eq(automations.userId, dbUser.id)))
      .returning();

    res.json({ automation: updated });
  } catch (err) {
    console.error('Erro ao atualizar automação:', err);
    res.status(500).json({ error: 'Falha ao atualizar automação.' });
  }
});

platformRouter.delete('/automations/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const deleted = await db
      .delete(automations)
      .where(and(eq(automations.id, id), eq(automations.userId, dbUser.id)))
      .returning();
    if (!deleted.length) return res.status(404).json({ error: 'Automação não encontrada.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao excluir automação:', err);
    res.status(500).json({ error: 'Falha ao excluir automação.' });
  }
});

platformRouter.post('/automations/:id/run', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const out = await executeSingleAutomation(id, dbUser.id);
    res.json(out);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Falha ao executar automação.',
    });
  }
});

platformRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const list = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, dbUser.id))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    res.json({ notifications: list });
  } catch (err) {
    console.error('Erro ao carregar notificações:', err);
    res.status(500).json({ error: 'Falha ao carregar lembretes.' });
  }
});

platformRouter.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, dbUser.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao marcar notificações:', err);
    res.status(500).json({ error: 'Falha ao atualizar lembretes.' });
  }
});

platformRouter.patch('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, dbUser.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao marcar notificação:', err);
    res.status(500).json({ error: 'Falha ao marcar lembrete.' });
  }
});

platformRouter.post('/notifications', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { title, body } = req.body as { title?: string; body?: string };
    if (!title?.trim()) {
      return res.status(400).json({ error: 'Informe um título para o lembrete.' });
    }
    const [created] = await db
      .insert(notifications)
      .values({
        userId: dbUser.id,
        title: title.trim().slice(0, 120),
        body: (body || '').trim().slice(0, 1000) || title.trim(),
        kind: 'reminder',
        isRead: false,
        linkView: 'automation',
      })
      .returning();
    res.status(201).json({ notification: created });
  } catch (err) {
    console.error('Erro ao criar lembrete:', err);
    res.status(500).json({ error: 'Falha ao salvar lembrete.' });
  }
});

platformRouter.delete('/notifications/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    await db
      .delete(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, dbUser.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao excluir lembrete:', err);
    res.status(500).json({ error: 'Falha ao excluir lembrete.' });
  }
});

platformRouter.delete('/notifications', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    await db
      .delete(notifications)
      .where(and(eq(notifications.userId, dbUser.id), eq(notifications.isRead, true)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao limpar lembretes lidos:', err);
    res.status(500).json({ error: 'Falha ao limpar lembretes lidos.' });
  }
});

// ==========================================
// 8. KASH MARKETPLACE (Agents, Automations & Prompt Packs)
// ==========================================
platformRouter.get('/marketplace', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [items, installs] = await Promise.all([
      ensureOfficialMarketplaceItems(),
      db
        .select({ itemId: marketplaceInstalls.itemId })
        .from(marketplaceInstalls)
        .where(eq(marketplaceInstalls.userId, dbUser.id)),
    ]);
    res.json({
      items,
      installedIds: installs.map((i) => i.itemId),
    });
  } catch (err) {
    console.error('Erro ao carregar Marketplace:', err);
    res.status(500).json({ error: 'Falha ao carregar catálogo do Marketplace.' });
  }
});

platformRouter.post('/marketplace/:id/install', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [item] = await db
      .select()
      .from(marketplaceItems)
      .where(eq(marketplaceItems.id, id))
      .limit(1);
    if (!item) return res.status(404).json({ error: 'Item do Marketplace não encontrado.' });

    const cfg = item.configJson || {};
    let localEntityType = 'agent';
    let localEntityId: number | null = null;

    if (item.kind === 'agent') {
      const agentAccess = await checkUserFeatureAccess(dbUser.id, 'agents');
      if (!agentAccess.allowed) {
        return res.status(403).json({
          error: agentAccess.reason,
          upgradeRequired: true,
          requiredPlan: 'ultra',
        });
      }
      const quota = await checkUserQuota(dbUser.id, 'agent_create');
      if (!quota.allowed) return res.status(429).json({ error: quota.reason });
      const [created] = await db
        .insert(agents)
        .values({
          userId: dbUser.id,
          name: String(cfg.name || item.title).slice(0, 80),
          role: String(cfg.role || item.category).slice(0, 60),
          description: item.description.slice(0, 400),
          systemPrompt: String(cfg.systemPrompt || item.description).slice(0, 4000),
          modelId: resolveUniversalModel(String(cfg.modelId || 'gemini-4-hydrogen')).id,
          allowedTools: Array.isArray(cfg.allowedTools) ? (cfg.allowedTools as string[]) : [],
          accentColor: String(cfg.accentColor || 'violet'),
        })
        .returning();
      localEntityType = 'agent';
      localEntityId = created.id;
    } else if (item.kind === 'automation') {
      const quota = await checkUserQuota(dbUser.id, 'automation_create');
      if (!quota.allowed) {
        const autoAccess = await checkUserFeatureAccess(dbUser.id, 'automations');
        return res.status(autoAccess.allowed ? 429 : 403).json({
          error: quota.reason,
          upgradeRequired: true,
        });
      }
      const sched = String(cfg.scheduleType || 'daily');
      const interval = Number(cfg.intervalMinutes || 1440);
      const [created] = await db
        .insert(automations)
        .values({
          userId: dbUser.id,
          name: String(cfg.name || item.title).slice(0, 90),
          description: String(cfg.description || item.description).slice(0, 400),
          prompt: String(cfg.prompt || item.description).slice(0, 3000),
          modelId: resolveUniversalModel(String(cfg.modelId || 'gemini-4-hydrogen')).id,
          scheduleType: sched,
          intervalMinutes: interval,
          nextRunAt: computeNextRunAt(sched, interval),
          status: 'active',
        })
        .returning();
      localEntityType = 'automation';
      localEntityId = created.id;
    } else if (item.kind === 'integration') {
      const endpointUrl = String(cfg.endpointUrl || '').trim();
      const safeUrl = await assertSafePublicUrl(endpointUrl);
      const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(
        String(cfg.httpMethod || 'GET').toUpperCase()
      )
        ? String(cfg.httpMethod || 'GET').toUpperCase()
        : 'GET';
      const providerType = ['rest_api', 'webhook', 'rss'].includes(String(cfg.providerType || ''))
        ? String(cfg.providerType)
        : 'rest_api';
      const [created] = await db
        .insert(integrations)
        .values({
          userId: dbUser.id,
          name: String(cfg.name || item.title).slice(0, 80),
          providerType,
          endpointUrl: safeUrl.toString(),
          httpMethod: method,
          headersEncrypted: '',
          headerKeys: [],
          description: String(cfg.description || item.description).slice(0, 400),
          active: true,
        })
        .returning();
      localEntityType = 'integration';
      localEntityId = created.id;
    } else {
      const memQuota = await checkUserQuota(dbUser.id, 'memory_create');
      if (!memQuota.allowed) {
        return res.status(403).json({
          error: memQuota.reason,
          upgradeRequired: true,
          requiredPlan: 'pro',
        });
      }
      const [created] = await db
        .insert(memories)
        .values({
          userId: dbUser.id,
          content: String(cfg.memoryContent || item.description).slice(0, 600),
          category: String(cfg.category || 'preferencia'),
          projectName: String(cfg.projectName || 'Marketplace'),
          active: true,
        })
        .returning();
      localEntityType = 'memory';
      localEntityId = created.id;
    }

    await db.insert(marketplaceInstalls).values({
      userId: dbUser.id,
      itemId: item.id,
      localEntityType,
      localEntityId,
    });

    await db
      .update(marketplaceItems)
      .set({ installCount: sql`${marketplaceItems.installCount} + 1` })
      .where(eq(marketplaceItems.id, item.id));

    res.status(201).json({
      ok: true,
      installedType: localEntityType,
      localEntityId,
    });
  } catch (err) {
    console.error('Erro ao instalar item do Marketplace:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao instalar item do Marketplace.',
    });
  }
});

platformRouter.post('/marketplace/publish', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const {
      kind,
      agentId,
      automationId,
      integrationId,
      title,
      description,
      memoryContent,
      category,
    } = req.body as {
      kind?: 'agent' | 'automation' | 'integration' | 'prompt_pack';
      agentId?: number;
      automationId?: number;
      integrationId?: number;
      title?: string;
      description?: string;
      memoryContent?: string;
      category?: string;
    };

    const resolvedKind = kind || 'agent';
    const safeCategory = (category || 'Comunidade').trim().slice(0, 40);
    const authorName = dbUser.displayName || 'Criador KASH';

    if (resolvedKind === 'agent') {
      if (!Number.isInteger(agentId)) {
        return res.status(400).json({ error: 'Selecione um agente válido para publicar.' });
      }
      const [ag] = await db
        .select()
        .from(agents)
        .where(and(eq(agents.id, agentId!), eq(agents.userId, dbUser.id)))
        .limit(1);
      if (!ag) return res.status(404).json({ error: 'Agente não encontrado.' });

      const slug = `community-agent-${dbUser.id}-${ag.id}-${Date.now()}`;
      const [published] = await db
        .insert(marketplaceItems)
        .values({
          slug,
          authorUserId: dbUser.id,
          authorName,
          title: (title?.trim() || ag.name).slice(0, 90),
          description: (description?.trim() || ag.description || `Agente especializado em ${ag.role}`).slice(0, 400),
          kind: 'agent',
          category: safeCategory,
          configJson: {
            name: ag.name,
            role: ag.role,
            systemPrompt: ag.systemPrompt,
            modelId: ag.modelId,
            allowedTools: ag.allowedTools,
            accentColor: ag.accentColor,
          },
          isOfficial: false,
          published: true,
        })
        .returning();
      return res.status(201).json({ item: published });
    }

    if (resolvedKind === 'automation') {
      if (!Number.isInteger(automationId)) {
        return res.status(400).json({ error: 'Selecione uma automação válida para publicar.' });
      }
      const [auto] = await db
        .select()
        .from(automations)
        .where(and(eq(automations.id, automationId!), eq(automations.userId, dbUser.id)))
        .limit(1);
      if (!auto) return res.status(404).json({ error: 'Automação não encontrada.' });

      const slug = `community-auto-${dbUser.id}-${auto.id}-${Date.now()}`;
      const [published] = await db
        .insert(marketplaceItems)
        .values({
          slug,
          authorUserId: dbUser.id,
          authorName,
          title: (title?.trim() || auto.name).slice(0, 90),
          description: (description?.trim() || auto.description || auto.prompt.slice(0, 180)).slice(0, 400),
          kind: 'automation',
          category: safeCategory,
          configJson: {
            name: auto.name,
            description: auto.description,
            prompt: auto.prompt,
            scheduleType: auto.scheduleType,
            intervalMinutes: auto.intervalMinutes,
            modelId: auto.modelId,
          },
          isOfficial: false,
          published: true,
        })
        .returning();
      return res.status(201).json({ item: published });
    }

    if (resolvedKind === 'integration') {
      if (!Number.isInteger(integrationId)) {
        return res.status(400).json({ error: 'Selecione uma integração Connect válida para publicar.' });
      }
      const [integ] = await db
        .select()
        .from(integrations)
        .where(and(eq(integrations.id, integrationId!), eq(integrations.userId, dbUser.id)))
        .limit(1);
      if (!integ) return res.status(404).json({ error: 'Integração não encontrada.' });

      const slug = `community-connect-${dbUser.id}-${integ.id}-${Date.now()}`;
      const [published] = await db
        .insert(marketplaceItems)
        .values({
          slug,
          authorUserId: dbUser.id,
          authorName,
          title: (title?.trim() || integ.name).slice(0, 90),
          description: (description?.trim() || integ.description || `Conector ${integ.httpMethod} (${integ.providerType})`).slice(0, 400),
          kind: 'integration',
          category: safeCategory,
          configJson: {
            name: integ.name,
            providerType: integ.providerType,
            endpointUrl: integ.endpointUrl,
            httpMethod: integ.httpMethod,
            description: integ.description,
          },
          isOfficial: false,
          published: true,
        })
        .returning();
      return res.status(201).json({ item: published });
    }

    if (!title?.trim() || !memoryContent?.trim()) {
      return res.status(400).json({ error: 'Informe título e instruções do Pacote de Prompt.' });
    }
    const slug = `community-pack-${dbUser.id}-${Date.now()}`;
    const [published] = await db
      .insert(marketplaceItems)
      .values({
        slug,
        authorUserId: dbUser.id,
        authorName,
        title: title.trim().slice(0, 90),
        description: (description?.trim() || memoryContent.trim()).slice(0, 400),
        kind: 'prompt_pack',
        category: safeCategory,
        configJson: {
          memoryContent: memoryContent.trim().slice(0, 600),
          category: 'preferencia',
          projectName: safeCategory,
        },
        isOfficial: false,
        published: true,
      })
      .returning();

    res.status(201).json({ item: published });
  } catch (err) {
    console.error('Erro ao publicar no Marketplace:', err);
    res.status(500).json({ error: 'Não foi possível publicar no Marketplace.' });
  }
});

platformRouter.delete('/marketplace/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido.' });

    const [deleted] = await db
      .delete(marketplaceItems)
      .where(
        and(
          eq(marketplaceItems.id, id),
          eq(marketplaceItems.authorUserId, dbUser.id),
          eq(marketplaceItems.isOfficial, false)
        )
      )
      .returning();

    if (!deleted) {
      return res.status(404).json({ error: 'Item não encontrado ou sem permissão para remover.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Erro ao remover item do Marketplace:', err);
    res.status(500).json({ error: 'Falha ao remover publicação do Marketplace.' });
  }
});

// ============================================================================
// KASH EDITS (AI Video Creation + Multi-Take Timeline Editor)
// ============================================================================

async function buildEditsQuotaPayload(userId: number) {
  const [plan, stats] = await Promise.all([
    getOrCreateUserPlan(userId),
    getUserUsageStats(userId),
  ]);
  const limit = plan.dailyVideos ?? 30;
  const used = stats.dailyVideos ?? 0;
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    planId: plan.id,
    planName: plan.name,
  };
}

platformRouter.get('/edits/library', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [media, quota] = await Promise.all([
      listUserEditsMediaPool(dbUser.id),
      buildEditsQuotaPayload(dbUser.id),
    ]);
    res.json({ media, quota });
  } catch (err) {
    console.error('Erro ao carregar KASH Edits:', err);
    res.status(500).json({ error: 'Não foi possível carregar sua biblioteca do KASH Edits.' });
  }
});

platformRouter.post('/edits/upload-media', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { filename, mimeType, dataBase64 } = req.body as {
      filename?: string;
      mimeType?: string;
      dataBase64?: string;
    };

    if (!dataBase64 || typeof dataBase64 !== 'string') {
      return res.status(400).json({ error: 'Envie um arquivo de vídeo ou imagem válido.' });
    }

    const cleanB64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const buffer = Buffer.from(cleanB64, 'base64');
    if (!buffer.byteLength || buffer.byteLength > 24 * 1024 * 1024) {
      return res.status(400).json({
        error: 'Arquivo vazio ou acima do limite de 24 MB por mídia.',
      });
    }

    const safeMime = (mimeType || 'video/mp4').toLowerCase().trim();
    if (
      !safeMime.startsWith('video/') &&
      !safeMime.startsWith('image/') &&
      !safeMime.startsWith('audio/')
    ) {
      return res.status(400).json({ error: 'Apenas vídeos (MP4/WebM/MOV), fotos e áudios (MP3/WAV/M4A) são aceitos.' });
    }

    const storageQuota = await checkUserQuota(dbUser.id, 'storage', buffer.byteLength);
    if (!storageQuota.allowed) {
      return res.status(403).json({
        error: storageQuota.reason || 'Limite de armazenamento do KASH Cloud atingido.',
      });
    }

    const safeName = sanitizeFilename(
      filename ||
        (safeMime.startsWith('video/')
          ? 'take_upload.mp4'
          : safeMime.startsWith('audio/')
          ? 'trilha_audio.mp3'
          : 'foto_take.png')
    );

    const [stored, durationSec] = await Promise.all([
      storeMediaBuffer({
        userId: dbUser.id,
        kind: 'workspace_binary',
        filename: safeName,
        mimeType: safeMime,
        buffer,
      }),
      probeMediaDurationSec(buffer, safeMime),
    ]);

    res.status(201).json({
      item: {
        id: stored.id,
        filename: stored.filename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        mediaType: safeMime.startsWith('video/')
          ? 'video'
          : safeMime.startsWith('audio/')
          ? 'audio'
          : 'image',
        url: stored.url,
        durationSec,
        createdAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('Erro ao enviar mídia no KASH Edits:', err);
    res.status(500).json({ error: 'Falha ao importar mídia para o KASH Edits.' });
  }
});

platformRouter.post('/edits/enhance-media', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { mediaAssetId, mode, prompt } = req.body as {
      mediaAssetId?: number;
      mode?: 'enhance_4k' | 'remove_bg';
      prompt?: string;
    };
    const numericId = Number(mediaAssetId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return res.status(400).json({ error: 'Selecione uma foto válida para editar.' });
    }

    const resolvedMode = mode === 'remove_bg' ? 'remove_bg' : 'enhance_4k';
    const enhanced = await enhanceEditsPhotoAsset({
      userId: dbUser.id,
      mediaAssetId: numericId,
      mode: resolvedMode,
      prompt,
    });

    const storageQuota = await checkUserQuota(dbUser.id, 'storage', enhanced.buffer.byteLength);
    if (!storageQuota.allowed) {
      return res.status(403).json({
        error: storageQuota.reason || 'Limite de armazenamento atingido.',
      });
    }

    const stored = await storeMediaBuffer({
      userId: dbUser.id,
      kind: 'workspace_binary',
      filename: enhanced.filename,
      mimeType: enhanced.mimeType,
      buffer: enhanced.buffer,
    });

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'image',
      modelId: enhanced.modelUsed,
      inputTokens: 40,
      outputTokens: 120,
      detail: `kash_edits_${resolvedMode}:${enhanced.filename}`,
    });

    res.status(201).json({
      item: {
        id: stored.id,
        filename: stored.filename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        mediaType: 'image',
        url: stored.url,
        durationSec: 4,
        createdAt: new Date().toISOString(),
      },
      caption: enhanced.caption,
      modelUsed: enhanced.modelUsed,
    });
  } catch (err) {
    console.error('Erro ao editar foto no KASH Edits:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao processar a foto no KASH Edits.',
    });
  }
});

platformRouter.post('/edits/ai-assist', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const feat = await checkUserFeatureAccess(dbUser.id, 'video_generation');
    if (!feat.allowed) {
      return res.status(403).json({ error: feat.reason || 'KASH Edits indisponível no plano atual.' });
    }

    const { modelId, mode, prompt, aspectRatio, takesSummary } = req.body as {
      modelId?: string;
      mode?: KashEditsAiMode;
      prompt?: string;
      aspectRatio?: EditAspectRatio;
      takesSummary?: Array<{ id: string; title: string; mediaType: 'video' | 'image'; durationSec: number }>;
    };

    const safeMode: KashEditsAiMode =
      mode === 'auto_caption' || mode === 'smart_cut' || mode === 'auto_edit'
        ? mode
        : 'plan_takes';

    const result = await runKashEditsAiDirector({
      userId: dbUser.id,
      modelId: modelId || 'gemini-4-hydrogen-thinking',
      mode: safeMode,
      prompt: prompt || '',
      aspectRatio: aspectRatio || '9:16',
      takesSummary: Array.isArray(takesSummary) ? takesSummary : [],
    });

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'tool',
      modelId: result.modelUsed || modelId || 'gemini-4-hydrogen-thinking',
      inputTokens: estimateTokens(prompt || ''),
      outputTokens: estimateTokens(result.directorNotes || '') + 180,
      detail: `kash_edits_${safeMode}`,
    });

    res.json(result);
  } catch (err) {
    console.error('Erro no diretor IA do KASH Edits:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao executar assistente de edição IA.',
    });
  }
});

platformRouter.post('/edits/generate-clip', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const quota = await checkUserQuota(dbUser.id, 'video');
    if (!quota.allowed) {
      return res.status(429).json({
        error: quota.reason || 'Limite diário do KASH Edits atingido.',
        code: 'QUOTA_EXCEEDED',
      });
    }

    const {
      prompt,
      aspectRatio,
      durationSeconds,
      filter,
      speed,
      captionText,
      referenceMediaAssetId,
      directorModelId,
    } = req.body as {
      prompt?: string;
      aspectRatio?: EditAspectRatio;
      durationSeconds?: number;
      filter?: string;
      speed?: number;
      captionText?: string;
      referenceMediaAssetId?: number;
      directorModelId?: string;
    };

    if (!prompt?.trim() && !referenceMediaAssetId) {
      return res.status(400).json({ error: 'Descreva a cena ou selecione uma mídia base para criar o take.' });
    }

    const attachments: MessageAttachment[] = [];
    if (Number.isInteger(referenceMediaAssetId)) {
      const [asset] = await db
        .select({
          filename: mediaAssets.filename,
          mimeType: mediaAssets.mimeType,
          sizeBytes: mediaAssets.sizeBytes,
          dataBase64: mediaAssets.dataBase64,
        })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.id, referenceMediaAssetId!), eq(mediaAssets.userId, dbUser.id)))
        .limit(1);
      if (asset?.dataBase64) {
        attachments.push({
          id: `edits_ref_${referenceMediaAssetId}`,
          name: asset.filename,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          dataBase64: asset.dataBase64,
        });
      }
    }

    const safeRatio: EditAspectRatio =
      aspectRatio === '16:9' || aspectRatio === '1:1' ? aspectRatio : '9:16';

    const generated = await generateUniversalVideo({
      prompt: (prompt || 'Smooth cinematic shot').trim(),
      aspectRatio: safeRatio,
      durationSeconds: Math.min(5, Math.max(2, Number(durationSeconds) || 3)),
      filter: filter || 'original',
      speed: Number(speed) || 1,
      captionText: (captionText || '').trim(),
      useUploadedImage: attachments.length > 0,
      attachments,
    });

    const stored = await storeMediaBuffer({
      userId: dbUser.id,
      kind: 'workspace_binary',
      filename: generated.filename,
      mimeType: generated.mimeType,
      buffer: generated.videoBuffer,
    });

    await insertStoredWorkspaceFile({
      userId: dbUser.id,
      projectName: 'KASH Edits',
      folderPath: '/',
      filename: generated.filename,
      mimeType: generated.mimeType,
      language: 'mp4',
      content: generated.videoBuffer.toString('base64'),
      isBinary: true,
      sizeBytes: generated.videoBuffer.byteLength,
    });

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'video',
      modelId: directorModelId || generated.modelUsed || 'kash-edits',
      inputTokens: estimateTokens(prompt || ''),
      outputTokens: 320,
      detail: `kash_edits_generate_clip:${generated.filename}`,
    });

    const updatedQuota = await buildEditsQuotaPayload(dbUser.id);

    res.status(201).json({
      take: {
        id: stored.id,
        filename: stored.filename,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        mediaType: 'video',
        url: stored.url,
        durationSec: generated.durationSeconds,
        modelUsed: generated.modelUsed,
        createdAt: new Date().toISOString(),
      },
      quota: updatedQuota,
    });
  } catch (err) {
    console.error('Erro ao gerar take no KASH Edits:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao gerar vídeo IA no KASH Edits.',
    });
  }
});

platformRouter.post('/edits/render', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const quota = await checkUserQuota(dbUser.id, 'video');
    if (!quota.allowed) {
      return res.status(429).json({
        error: quota.reason || 'Limite diário do KASH Edits atingido.',
        code: 'QUOTA_EXCEEDED',
      });
    }

    const {
      projectTitle,
      aspectRatio,
      takes,
      captions,
      captionStyle,
      captionPosition,
      burnCaptions,
      audioTrack,
      directorModelId,
    } = req.body as {
      projectTitle?: string;
      aspectRatio?: EditAspectRatio;
      takes?: TimelineTakeInput[];
      captions?: CaptionSegmentInput[];
      captionStyle?: EditCaptionStyle;
      captionPosition?: EditCaptionPosition;
      burnCaptions?: boolean;
      audioTrack?: AudioTrackInput;
      directorModelId?: string;
    };

    if (!Array.isArray(takes) || takes.length === 0) {
      return res.status(400).json({ error: 'Adicione pelo menos 1 take na timeline antes de exportar.' });
    }

    const safeRatio: EditAspectRatio =
      aspectRatio === '16:9' || aspectRatio === '1:1' ? aspectRatio : '9:16';
    const safeStyle: EditCaptionStyle =
      captionStyle === 'bold_outline' || captionStyle === 'minimal_bar'
        ? captionStyle
        : 'modern_box';
    const safePos: EditCaptionPosition =
      captionPosition === 'top' || captionPosition === 'center' ? captionPosition : 'bottom';

    const rendered = await renderKashEditsTimeline({
      userId: dbUser.id,
      projectTitle: projectTitle || 'KASH Edits Projeto',
      aspectRatio: safeRatio,
      takes,
      captions: Array.isArray(captions) ? captions : [],
      captionStyle: safeStyle,
      captionPosition: safePos,
      burnCaptions: burnCaptions !== false,
      audioTrack,
    });

    const stored = await storeMediaBuffer({
      userId: dbUser.id,
      kind: 'workspace_binary',
      filename: rendered.filename,
      mimeType: rendered.mimeType,
      buffer: rendered.videoBuffer,
    });

    const savedFile = await insertStoredWorkspaceFile({
      userId: dbUser.id,
      projectName: 'KASH Edits',
      folderPath: '/',
      filename: rendered.filename,
      mimeType: rendered.mimeType,
      language: 'mp4',
      content: rendered.videoBuffer.toString('base64'),
      isBinary: true,
      sizeBytes: rendered.videoBuffer.byteLength,
    });

    await recordUsageLog({
      userId: dbUser.id,
      actionType: 'video',
      modelId: directorModelId || 'kash-edits/ffmpeg-timeline',
      inputTokens: 120,
      outputTokens: 360,
      detail: `kash_edits_render:${rendered.filename}`,
    });

    const updatedQuota = await buildEditsQuotaPayload(dbUser.id);

    res.status(201).json({
      output: {
        id: stored.id,
        fileId: savedFile.id,
        filename: rendered.filename,
        mimeType: rendered.mimeType,
        sizeBytes: rendered.videoBuffer.byteLength,
        url: stored.url,
        durationSeconds: rendered.durationSeconds,
        srtContent: rendered.srtContent,
        srtFilename: rendered.srtFilename,
      },
      quota: updatedQuota,
    });
  } catch (err) {
    console.error('Erro ao renderizar projeto no KASH Edits:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Falha ao exportar vídeo editado no KASH Edits.',
    });
  }
});
