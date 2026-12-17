import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  conversations,
  memories,
  messages,
  workspaceFiles,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  getModelsWithAvailability,
  resolveUniversalModelForFeatures,
} from '../lib/aiProviders.ts';
import { resolveSafeModel } from '../lib/gemini.ts';
import {
  KASH_API_VERSION,
  KASH_PLATFORM_VERSION,
  buildKashPlatformOverview,
  getModularToolCatalog,
  getPlatformProvidersSnapshot,
} from '../lib/kashPlatformArchitecture.ts';
import { buildExecutionPlan } from '../lib/kashIntelligenceEngine.ts';
import {
  getKashModelStatusSnapshot,
  probeKashModelHealth,
} from '../lib/kashModelClient.ts';
import {
  executeKashTool,
  type KashToolContext,
} from '../lib/kashToolsEngine.ts';
import { cleanupOrphanMediaAsset } from '../lib/mediaStorage.ts';
import {
  checkModelAccess,
  checkUserFeatureAccess,
  checkUserQuota,
  getOrCreateUserPlan,
} from '../lib/platformPlans.ts';
import {
  checkToolRateLimit,
  logToolAudit,
  runIsolatedCodeSandboxAsync,
  runSmartCalculator,
  sanitizeFilename,
} from '../lib/toolSecurity.ts';

export const kashPlatformRouter = Router();

function guessMimeTypeSimple(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'text/html;charset=utf-8',
    css: 'text/css;charset=utf-8',
    js: 'application/javascript;charset=utf-8',
    ts: 'text/typescript;charset=utf-8',
    tsx: 'text/typescript;charset=utf-8',
    py: 'text/x-python;charset=utf-8',
    json: 'application/json;charset=utf-8',
    md: 'text/markdown;charset=utf-8',
    txt: 'text/plain;charset=utf-8',
  };
  return map[ext] || 'text/plain;charset=utf-8';
}

function guessLangSimple(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'html',
    css: 'css',
    js: 'javascript',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    json: 'json',
    md: 'markdown',
    txt: 'text',
  };
  return map[ext] || 'text';
}

// Public health endpoint for KASH Platform API v1
kashPlatformRouter.get('/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    apiVersion: KASH_API_VERSION,
    platformVersion: KASH_PLATFORM_VERSION,
    service: 'kash-platform-api',
  });
});

// All remaining /api/v1 endpoints require authenticated KASH session
kashPlatformRouter.use(requireAuth);

kashPlatformRouter.get('/platform/overview', async (req: AuthRequest, res) => {
  try {
    const plan = await getOrCreateUserPlan(req.dbUser!.id);
    const overview = await buildKashPlatformOverview(plan.allowedFeatures);
    res.json(overview);
  } catch (error) {
    console.error('Erro em /api/v1/platform/overview:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao carregar manifesto da plataforma.' });
  }
});

kashPlatformRouter.get('/providers/health', async (_req: AuthRequest, res) => {
  try {
    const providers = getPlatformProvidersSnapshot();
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      providers,
    });
  } catch (error) {
    console.error('Erro em /api/v1/providers/health:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao consultar saúde dos provedores.' });
  }
});

kashPlatformRouter.get('/kash-model', async (_req: AuthRequest, res) => {
  try {
    const snapshot = getKashModelStatusSnapshot();
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      kashModel: snapshot,
    });
  } catch (error) {
    console.error('Erro em /api/v1/kash-model:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao consultar status do KASH Model.' });
  }
});

kashPlatformRouter.post('/kash-model/probe', async (_req: AuthRequest, res) => {
  try {
    await probeKashModelHealth(true);
    const snapshot = getKashModelStatusSnapshot();
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      kashModel: snapshot,
    });
  } catch (error) {
    console.error('Erro em /api/v1/kash-model/probe:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao testar conexão com o KASH Model.' });
  }
});

kashPlatformRouter.post('/intelligence/plan', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { message, tool, intelligenceMode, model, projectName, useWebSearch } = req.body as {
      message?: string;
      tool?: string;
      intelligenceMode?: 'auto' | 'fast' | 'advanced' | 'reasoning' | 'coder' | 'creative' | 'research' | 'agent';
      model?: string;
      projectName?: string;
      useWebSearch?: boolean;
    };
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Informe uma mensagem para planejamento.' });
    }

    const [planCfg, userMemories] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      db
        .select({
          content: memories.content,
          category: memories.category,
          projectName: memories.projectName,
        })
        .from(memories)
        .where(and(eq(memories.userId, dbUser.id), eq(memories.active, true)))
        .limit(50),
    ]);

    const executionPlan = buildExecutionPlan({
      message: message.trim().slice(0, 6000),
      tool: tool || 'chat',
      intelligenceMode: intelligenceMode || 'auto',
      explicitWebSearch: Boolean(useWebSearch),
      requestedModel: model || dbUser.preferences?.defaultModel,
      allowedFeatures: planCfg.allowedFeatures,
      memories: userMemories,
      projectName: typeof projectName === 'string' ? projectName.trim() : undefined,
    });

    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      plan: executionPlan,
    });
  } catch (error) {
    console.error('Erro em /api/v1/intelligence/plan:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao planejar solicitação.' });
  }
});

kashPlatformRouter.get('/models', async (req: AuthRequest, res) => {
  try {
    const plan = await getOrCreateUserPlan(req.dbUser!.id);
    const models = getModelsWithAvailability(plan.allowedFeatures);
    const categories = {
      geral: models.filter((m) => m.category === 'geral'),
      raciocinio: models.filter((m) => m.category === 'raciocinio'),
      programacao: models.filter((m) => m.category === 'programacao'),
      multimodal: models.filter((m) => m.category === 'multimodal'),
    };
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      planId: plan.id,
      models,
      categories,
      providers: getPlatformProvidersSnapshot(),
    });
  } catch (error) {
    console.error('Erro em /api/v1/models:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao listar modelos.' });
  }
});

kashPlatformRouter.get('/conversations', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, dbUser.id))
      .orderBy(desc(conversations.pinned), desc(conversations.updatedAt));
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      conversations: rows,
    });
  } catch (error) {
    console.error('Erro em /api/v1/conversations:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao listar conversas.' });
  }
});

kashPlatformRouter.post('/conversations', async (req: AuthRequest, res) => {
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
          ok: false,
          apiVersion: KASH_API_VERSION,
          error: modelAccess.reason || 'Modelo indisponível neste plano.',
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
        activeTool: typeof activeTool === 'string' ? activeTool.slice(0, 48) : 'chat',
        model: safeConvModel,
        projectName: typeof projectName === 'string' ? projectName.trim().slice(0, 80) : '',
      })
      .returning();

    res.status(201).json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      conversation: created,
    });
  } catch (error) {
    console.error('Erro ao criar conversa em /api/v1/conversations:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao criar conversa.' });
  }
});

kashPlatformRouter.get('/conversations/:id/messages', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'ID de conversa inválido.' });
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, dbUser.id)))
      .limit(1);
    if (!conv) {
      return res.status(404).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Conversa não encontrada.' });
    }
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, convId), eq(messages.userId, dbUser.id)))
      .orderBy(asc(messages.id))
      .limit(120);

    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      conversation: conv,
      messages: rows,
    });
  } catch (error) {
    console.error('Erro ao buscar mensagens v1:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao carregar mensagens.' });
  }
});

kashPlatformRouter.get('/memories', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const rows = await db
      .select()
      .from(memories)
      .where(eq(memories.userId, dbUser.id))
      .orderBy(desc(memories.updatedAt));
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      memories: rows,
    });
  } catch (error) {
    console.error('Erro em /api/v1/memories:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao listar memórias.' });
  }
});

kashPlatformRouter.post('/memories', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const { content, category, projectName } = req.body as {
      content?: string;
      category?: string;
      projectName?: string;
    };
    if (!content?.trim()) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Conteúdo da memória é obrigatório.' });
    }
    const memQuota = await checkUserQuota(dbUser.id, 'memory_create');
    if (!memQuota.allowed) {
      return res.status(403).json({
        ok: false,
        apiVersion: KASH_API_VERSION,
        error: memQuota.reason || 'Limite de memórias atingido.',
      });
    }
    const safeCategory = ['perfil', 'preferencia', 'projeto', 'estudo', 'geral'].includes(category || '')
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

    res.status(201).json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      memory: created,
    });
  } catch (error) {
    console.error('Erro ao criar memória v1:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao salvar memória.' });
  }
});

kashPlatformRouter.delete('/memories/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'ID inválido.' });
    }
    const deleted = await db
      .delete(memories)
      .where(and(eq(memories.id, id), eq(memories.userId, dbUser.id)))
      .returning({ id: memories.id });
    if (!deleted.length) {
      return res.status(404).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Memória não encontrada.' });
    }
    res.json({ ok: true, apiVersion: KASH_API_VERSION, deletedId: id });
  } catch (error) {
    console.error('Erro ao excluir memória v1:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao excluir memória.' });
  }
});

kashPlatformRouter.get('/files', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const rows = await db
      .select({
        id: workspaceFiles.id,
        userId: workspaceFiles.userId,
        conversationId: workspaceFiles.conversationId,
        projectName: workspaceFiles.projectName,
        folderPath: workspaceFiles.folderPath,
        filename: workspaceFiles.filename,
        mimeType: workspaceFiles.mimeType,
        language: workspaceFiles.language,
        isBinary: workspaceFiles.isBinary,
        sizeBytes: workspaceFiles.sizeBytes,
        mediaAssetId: workspaceFiles.mediaAssetId,
        mediaUrl: workspaceFiles.mediaUrl,
        createdAt: workspaceFiles.createdAt,
        updatedAt: workspaceFiles.updatedAt,
      })
      .from(workspaceFiles)
      .where(eq(workspaceFiles.userId, dbUser.id))
      .orderBy(desc(workspaceFiles.updatedAt))
      .limit(120);

    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      files: rows,
    });
  } catch (error) {
    console.error('Erro em /api/v1/files:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao listar arquivos.' });
  }
});

kashPlatformRouter.post('/files', async (req: AuthRequest, res) => {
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
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Nome do arquivo é obrigatório.' });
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
        mimeType: mimeType || guessMimeTypeSimple(safeName),
        language: language || guessLangSimple(safeName),
        content: bodyText,
        isBinary: false,
        sizeBytes: Buffer.byteLength(bodyText, 'utf8'),
      })
      .returning();

    res.status(201).json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      file: created,
    });
  } catch (error) {
    console.error('Erro ao criar arquivo v1:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao criar arquivo.' });
  }
});

kashPlatformRouter.delete('/files/:id', async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'ID inválido.' });
    }
    const deleted = await db
      .delete(workspaceFiles)
      .where(and(eq(workspaceFiles.id, id), eq(workspaceFiles.userId, dbUser.id)))
      .returning();
    if (!deleted.length) {
      return res.status(404).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Arquivo não encontrado.' });
    }
    await cleanupOrphanMediaAsset(dbUser.id, deleted[0].mediaAssetId ?? null).catch(() => undefined);
    res.json({ ok: true, apiVersion: KASH_API_VERSION, deletedId: id });
  } catch (error) {
    console.error('Erro ao excluir arquivo v1:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao excluir arquivo.' });
  }
});

kashPlatformRouter.get('/tools', async (req: AuthRequest, res) => {
  try {
    const plan = await getOrCreateUserPlan(req.dbUser!.id);
    const tools = await getModularToolCatalog(plan.allowedFeatures);
    res.json({
      ok: true,
      apiVersion: KASH_API_VERSION,
      tools,
    });
  } catch (error) {
    console.error('Erro em /api/v1/tools:', error);
    res.status(500).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Falha ao listar ferramentas.' });
  }
});

kashPlatformRouter.post('/tools/execute', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const dbUser = req.dbUser!;
  try {
    const { tool, payload } = req.body as {
      tool?: string;
      payload?: Record<string, unknown>;
    };
    const data = payload && typeof payload === 'object' ? payload : {};
    const action = typeof tool === 'string' ? tool.trim() : '';
    if (!action) {
      return res.status(400).json({ ok: false, apiVersion: KASH_API_VERSION, error: 'Informe a ferramenta (tool).' });
    }

    checkToolRateLimit(dbUser.id, 'tool');

    if (action === 'smart_calculator' || action === 'calculator') {
      const calc = runSmartCalculator(String(data.expression || ''));
      logToolAudit({
        userId: dbUser.id,
        modelId: 'kash-platform-v1',
        toolName: 'smart_calculator',
        status: calc.ok ? 'success' : 'error',
        durationMs: Date.now() - startedAt,
        detail: calc.expression,
      });
      return res.json({ ok: calc.ok, apiVersion: KASH_API_VERSION, result: calc });
    }

    if (action === 'execute_code_sandbox' || action === 'sandbox') {
      const appAccess = await checkUserFeatureAccess(dbUser.id, 'app_builder');
      if (!appAccess.allowed) {
        return res.status(403).json({ ok: false, apiVersion: KASH_API_VERSION, error: appAccess.reason || 'Acesso negado.' });
      }
      checkToolRateLimit(dbUser.id, 'sandbox');
      const result = await runIsolatedCodeSandboxAsync({
        code: String(data.code || ''),
        language: typeof data.language === 'string' ? data.language : 'javascript',
        testCode: typeof data.testCode === 'string' ? data.testCode : undefined,
      });
      logToolAudit({
        userId: dbUser.id,
        modelId: 'kash-platform-v1',
        toolName: 'execute_code_sandbox',
        status: result.ok ? 'success' : 'error',
        durationMs: result.durationMs,
      });
      return res.json({ ok: result.ok, apiVersion: KASH_API_VERSION, result });
    }

    if (action === 'generate_document' || action === 'web_search' || action === 'read_webpage') {
      const reqFeature =
        action === 'generate_document' ? 'document_generation' : 'web_search';
      const featAccess = await checkUserFeatureAccess(dbUser.id, reqFeature);
      if (!featAccess.allowed) {
        return res.status(403).json({ ok: false, apiVersion: KASH_API_VERSION, error: featAccess.reason || 'Acesso negado.' });
      }

      const ctx: KashToolContext = {
        userId: dbUser.id,
        conversationId: typeof data.conversationId === 'number' ? data.conversationId : 0,
        projectTitle: typeof data.projectName === 'string' ? data.projectName : 'KASH Platform v1',
        modelId: 'kash-platform-v1',
        attachments: [],
        collectedSources: new Map(),
        collectedImages: [],
        collectedSavedFiles: [],
      };
      const result = await executeKashTool(action, data, ctx);
      if (!result.ok) {
        return res.status(400).json({
          ok: false,
          apiVersion: KASH_API_VERSION,
          error: String(result.data.error || 'Falha ao executar ferramenta.'),
        });
      }
      return res.json({
        ok: true,
        apiVersion: KASH_API_VERSION,
        result: result.data,
        savedFiles: ctx.collectedSavedFiles,
        sources: Array.from(ctx.collectedSources.values()),
      });
    }

    return res.status(400).json({
      ok: false,
      apiVersion: KASH_API_VERSION,
      error: `Ferramenta "${action}" não suportada para execução direta em /api/v1/tools/execute.`,
    });
  } catch (error) {
    console.error('Erro em /api/v1/tools/execute:', error);
    res.status(500).json({
      ok: false,
      apiVersion: KASH_API_VERSION,
      error: error instanceof Error ? error.message : 'Erro ao executar ferramenta.',
    });
  }
});
