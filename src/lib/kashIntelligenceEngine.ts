import type { MessageAttachment, UserPreferences } from '../db/schema.ts';
import type { IntelligenceMode, ToolId } from '../types/kash.ts';
import {
  getModelsWithAvailability,
  resolveUniversalModelForFeatures,
  type ProviderModelDefinition,
} from './aiProviders.ts';
import {
  buildSystemInstruction,
  formatGeminiError,
  resolveEffectiveThinkingLevel,
} from './gemini.ts';
import { getKashModelStatusSnapshot } from './kashModelClient.ts';
import type { FeatureKey } from './platformPlans.ts';

export type KashIntentType =
  | 'coding'
  | 'app_builder'
  | 'research'
  | 'document_analysis'
  | 'document_creation'
  | 'media_image'
  | 'media_video'
  | 'media_audio'
  | 'reasoning'
  | 'general_chat';

export interface KashIntentAnalysis {
  primaryIntent: KashIntentType;
  confidence: number;
  complexity: 'simple' | 'moderate' | 'complex';
  requiresMultiStep: boolean;
  requiresWebSearch: boolean;
  requiresMultimodal: boolean;
  recommendedTools: string[];
  keywords: string[];
}

export interface KashExecutionStep {
  order: number;
  phase: 'interpret' | 'context' | 'tools' | 'model' | 'verify';
  title: string;
  detail: string;
}

export interface KashModelCoordinationDecision {
  requestedModelId: string;
  selectedModel: ProviderModelDefinition;
  providerKind: 'kash_model' | 'external_provider';
  kashModelConfigured: boolean;
  reason: string;
  fallbackChainHint: string[];
}

export interface KashMemoryEntry {
  content: string;
  category: string;
  projectName?: string | null;
}

export interface KashScoredMemory extends KashMemoryEntry {
  relevanceScore: number;
}

export interface KashIntelligencePlan {
  intent: KashIntentAnalysis;
  steps: KashExecutionStep[];
  relevantMemories: KashScoredMemory[];
  modelDecision: KashModelCoordinationDecision;
  enableWebSearch: boolean;
  orchestratorDirective: string;
}

export interface KashExecutionVerification {
  passed: boolean;
  warnings: string[];
  hasText: boolean;
  hasArtifacts: boolean;
  hasSources: boolean;
  hasIncompleteCodeFence: boolean;
}

export interface KashEngineErrorDiagnosis {
  category: 'quota_or_rate_limit' | 'auth' | 'network' | 'validation' | 'empty_output' | 'unknown';
  status: number;
  userMessage: string;
  recoverable: boolean;
  suggestedAction: string;
}

const STOPWORDS_PT_EN_FR = new Set([
  'como', 'para', 'com', 'uma', 'uns', 'umas', 'que', 'por', 'das', 'dos', 'nos', 'nas',
  'sobre', 'mais', 'muito', 'pode', 'fazer', 'crie', 'gere', 'quero', 'preciso', 'esta',
  'este', 'essa', 'esse', 'isso', 'aqui', 'the', 'and', 'for', 'with', 'that', 'this',
  'from', 'what', 'how', 'pour', 'avec', 'dans', 'une', 'des', 'les', 'est',
]);

function tokenizeKeywords(text: string): string[] {
  return Array.from(
    new Set(
      (text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9_+#.-]+/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOPWORDS_PT_EN_FR.has(w))
    )
  ).slice(0, 24);
}

export function interpretIntent(params: {
  message: string;
  tool?: ToolId | string;
  intelligenceMode?: IntelligenceMode;
  attachments?: MessageAttachment[];
  explicitWebSearch?: boolean;
}): KashIntentAnalysis {
  const msg = (params.message || '').trim();
  const lower = msg.toLowerCase();
  const atts = Array.isArray(params.attachments) ? params.attachments : [];
  const tool = params.tool || 'chat';
  const mode = params.intelligenceMode || 'auto';
  const keywords = tokenizeKeywords(msg);

  const hasImageAtt = atts.some((a) => a.mimeType?.startsWith('image/'));
  const hasDocAtt = atts.some(
    (a) =>
      !a.mimeType?.startsWith('image/') &&
      !a.mimeType?.startsWith('audio/') &&
      !a.mimeType?.startsWith('video/')
  );
  const hasAudioAtt = atts.some((a) => a.mimeType?.startsWith('audio/'));

  const asksApp =
    tool === 'app_builder' ||
    /\b(aplicativo|app\b|site|landing\s*page|dashboard|sistema\s+web|saas|pwa|android|ios|loja\s+virtual|marketplace|ecommerce)\b/i.test(
      lower
    );
  const asksCode =
    tool === 'coding' ||
    tool === 'sandbox' ||
    mode === 'coder' ||
    /\b(c[oó]digo|programa[çc][aã]o|typescript|javascript|python|react|next\.?js|sql|api|backend|endpoint|fun[çc][aã]o|classe|algoritmo|debug|corrigir\s+erro|refator|html|css|bash|script)\b/i.test(
      lower
    );
  const asksResearch =
    tool === 'web_search' ||
    mode === 'research' ||
    Boolean(params.explicitWebSearch) ||
    /\b(pesquis|busque|procure\s+na\s+(web|internet)|not[ií]cia|hoje|atualizad|lan[çc]amento\s+recente|cota[çc][aã]o|pre[çc]o\s+atual|compar[ea]\s+fontes|documenta[çc][aã]o\s+oficial|https?:\/\/)\b/i.test(
      lower
    );
  const asksDocCreation =
    tool === 'file_creation' ||
    tool === 'spreadsheet' ||
    tool === 'presentation' ||
    /\b(ger(e|ar)|cri(e|ar)|fa[çc]a|mont(e|ar)|export(e|ar))\s+(um\s+|uma\s+)?(pdf|docx|word|planilha|xlsx|excel|csv|apresenta[çc][aã]o|pptx|slides|contrato|relat[oó]rio\s+em\s+pdf)\b/i.test(
      lower
    );
  const asksImage =
    tool === 'image_generation' ||
    /\b(ger(e|ar)|cri(e|ar)|desenh|fa[çc]a)\s+(uma\s+)?(imagem|foto|logo|logotipo|ilustra[çc][aã]o|wallpaper|banner|arte|avatar)\b/i.test(
      lower
    ) ||
    /\b(remov(a|er)\s+(o\s+)?fundo|aprimor(e|ar)\s+.*4k)\b/i.test(lower);
  const asksVideo =
    tool === 'video_generation' ||
    /\b(ger(e|ar)|cri(e|ar)|fa[çc]a)\s+(um\s+)?(v[ií]deo|clipe|anima[çc][aã]o|reels|mp4|trailer)\b/i.test(
      lower
    );
  const asksAudio =
    tool === 'audio_generation' ||
    hasAudioAtt ||
    /\b(transcrev|texto\s+para\s+voz|tts|ger(e|ar)\s+(um\s+)?[aá]udio|narra[çc][aã]o)\b/i.test(lower);
  const asksReasoning =
    mode === 'reasoning' ||
    tool === 'planning' ||
    tool === 'calculator' ||
    /\b(analis(e|ar)\s+em\s+etapas|racioc[ií]nio|arquitetura|estrat[eé]gia|plano\s+completo|demonstr(e|ar)|equa[çc][aã]o|probabilidade|c[aá]lculo|trade-?offs?)\b/i.test(
      lower
    );

  let primaryIntent: KashIntentType = 'general_chat';
  let confidence = 0.72;
  const recommendedTools = new Set<string>();

  const explicitSearchAction =
    tool === 'web_search' ||
    mode === 'research' ||
    Boolean(params.explicitWebSearch) ||
    /\b(pesquis|busque|procure\s+na\s+(web|internet)|not[ií]cia|novidades|cota[çc][aã]o|pre[çc]o\s+atual|compar[ea]\s+fontes|https?:\/\/)\b/i.test(
      lower
    );
  const explicitCodeAction =
    tool === 'coding' ||
    tool === 'sandbox' ||
    mode === 'coder' ||
    /\b(cri(e|ar)|escrev(a|er)|implement(e|ar)|ger(e|ar)|desenvolv(a|er)|corri(ja|gir)|debug|refator)\b[\s\S]{0,40}\b(c[oó]digo|fun[çc][aã]o|classe|script|algoritmo|api|endpoint|sql|python|typescript|javascript|react|html|css)\b/i.test(
      lower
    );

  if (asksVideo) {
    primaryIntent = 'media_video';
    confidence = 0.94;
    recommendedTools.add('generate_video');
  } else if (asksImage) {
    primaryIntent = 'media_image';
    confidence = 0.92;
    recommendedTools.add('generate_image');
  } else if (asksAudio) {
    primaryIntent = 'media_audio';
    confidence = 0.9;
    recommendedTools.add('generate_audio');
  } else if (asksDocCreation) {
    primaryIntent = 'document_creation';
    confidence = 0.92;
    recommendedTools.add('generate_document');
  } else if (hasDocAtt || (tool === 'document_analysis' && atts.length > 0)) {
    primaryIntent = 'document_analysis';
    confidence = 0.9;
    if (hasImageAtt) recommendedTools.add('analyze_uploaded_image');
  } else if (asksApp) {
    primaryIntent = 'app_builder';
    confidence = 0.93;
    recommendedTools.add('create_project');
    recommendedTools.add('execute_code_sandbox');
  } else if (explicitSearchAction && !explicitCodeAction) {
    primaryIntent = 'research';
    confidence = 0.93;
    recommendedTools.add('web_search');
    if (/https?:\/\//i.test(msg)) recommendedTools.add('read_webpage');
  } else if (asksCode) {
    primaryIntent = 'coding';
    confidence = 0.9;
    recommendedTools.add('execute_code_sandbox');
    if (asksResearch) recommendedTools.add('web_search');
  } else if (asksResearch) {
    primaryIntent = 'research';
    confidence = 0.91;
    recommendedTools.add('web_search');
    if (/https?:\/\//i.test(msg)) recommendedTools.add('read_webpage');
  } else if (asksReasoning) {
    primaryIntent = 'reasoning';
    confidence = 0.86;
    if (/\d+\s*[+\-*/^%]\s*\d+/.test(msg)) recommendedTools.add('smart_calculator');
    if (tool === 'planning') recommendedTools.add('create_project_plan');
  }

  if (hasImageAtt && !asksImage && !asksVideo) {
    recommendedTools.add('analyze_uploaded_image');
  }
  if (tool === 'diagram') recommendedTools.add('generate_diagram');
  if (tool === 'calculator') recommendedTools.add('smart_calculator');

  const isLongPrompt = msg.length > 480 || msg.split('\n').length >= 6;
  const multiSignals =
    Number(asksApp) +
    Number(asksCode) +
    Number(asksResearch) +
    Number(asksDocCreation) +
    Number(atts.length > 0);

  const complexity: KashIntentAnalysis['complexity'] =
    mode === 'fast' && !isLongPrompt && multiSignals <= 1
      ? 'simple'
      : isLongPrompt || multiSignals >= 2 || asksApp || mode === 'agent' || mode === 'reasoning'
      ? 'complex'
      : recommendedTools.size > 0 || msg.length > 140
      ? 'moderate'
      : 'simple';

  return {
    primaryIntent,
    confidence,
    complexity,
    requiresMultiStep: complexity === 'complex' || mode === 'agent' || recommendedTools.size > 1,
    requiresWebSearch:
      asksResearch || tool === 'web_search' || Boolean(params.explicitWebSearch),
    requiresMultimodal: hasImageAtt || hasAudioAtt || atts.length > 0,
    recommendedTools: Array.from(recommendedTools),
    keywords,
  };
}

export function retrieveRelevantMemories(params: {
  memories: KashMemoryEntry[];
  query: string;
  projectName?: string;
  limit?: number;
}): KashScoredMemory[] {
  const { memories, query, projectName, limit = 14 } = params;
  if (!Array.isArray(memories) || memories.length === 0) return [];

  const queryTerms = new Set(tokenizeKeywords(query));
  const activeProj = (projectName || '').trim().toLowerCase();

  const scored: KashScoredMemory[] = memories
    .filter((m) => {
      if (!m?.content?.trim()) return false;
      const memProj = (m.projectName || '').trim().toLowerCase();
      return !memProj || (activeProj && memProj === activeProj);
    })
    .map((m) => {
      let score = 0;
      const memProj = (m.projectName || '').trim().toLowerCase();
      if (activeProj && memProj === activeProj) score += 5;
      if (m.category === 'perfil' || m.category === 'preferencia') score += 3;
      if (m.category === 'projeto') score += 2;

      const memTerms = tokenizeKeywords(m.content);
      for (const term of memTerms) {
        if (queryTerms.has(term)) score += 4;
      }

      return { ...m, relevanceScore: score };
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore);

  return scored.slice(0, limit);
}

export function coordinateModelSelection(params: {
  requestedModel?: string;
  allowedFeatures: FeatureKey[];
  intent: KashIntentAnalysis;
  intelligenceMode?: IntelligenceMode;
}): KashModelCoordinationDecision {
  const catalog = getModelsWithAvailability(params.allowedFeatures);
  const requested = (params.requestedModel || '').trim();
  const kashSnap = getKashModelStatusSnapshot();
  const kashModelConfigured = kashSnap.configured;

  let selectedModel = resolveUniversalModelForFeatures(
    requested || undefined,
    params.allowedFeatures
  );
  let reason = requested
    ? `Modelo selecionado pelo usuário (${selectedModel.label}).`
    : `Modelo padrão da plataforma (${selectedModel.label}).`;

  if (requested === 'kash-model-v0.1') {
    const kashEntry = catalog.find((m) => m.id === 'kash-model-v0.1');
    if (kashEntry && kashSnap.available) {
      selectedModel = kashEntry;
      reason = `KASH Model ativo selecionado (${kashSnap.activeVersion} · base ${kashSnap.baseModel}).`;
    } else {
      const replacement =
        catalog.find((m) => m.id !== 'kash-model-v0.1' && m.available !== false) ||
        selectedModel;
      selectedModel = replacement;
      reason = `KASH Model (${kashSnap.activeVersion}) está ${kashSnap.status}; coordenado com segurança para ${replacement.label}.`;
    }
  }

  // Auto-adapt when no specific model was forced or requested model is unavailable
  const catalogMatch = catalog.find((m) => m.id === selectedModel.id);
  if (!catalogMatch || catalogMatch.available === false) {
    const preferredCategory =
      params.intent.requiresMultimodal
        ? 'multimodal'
        : params.intent.primaryIntent === 'coding' || params.intent.primaryIntent === 'app_builder'
        ? 'programacao'
        : params.intent.primaryIntent === 'reasoning'
        ? 'raciocinio'
        : 'geral';

    const healthyReplacement =
      catalog.find((m) => m.available !== false && m.category === preferredCategory) ||
      catalog.find((m) => m.available !== false);

    if (healthyReplacement) {
      reason = `Modelo ${selectedModel.id} em limite temporário/indisponível; coordenado automaticamente para ${healthyReplacement.label} (${preferredCategory}).`;
      selectedModel = healthyReplacement;
    }
  } else if (!requested) {
    if (params.intelligenceMode === 'fast') {
      const fastModel = catalog.find((m) => m.available !== false && m.tier === 'rapido');
      if (fastModel) {
        selectedModel = fastModel;
        reason = `Modo Rápido: roteado para ${fastModel.label}.`;
      }
    } else if (params.intent.requiresMultimodal) {
      const mmModel = catalog.find(
        (m) => m.available !== false && m.category === 'multimodal'
      );
      if (mmModel) {
        selectedModel = mmModel;
        reason = `Entrada multimodal detectada: roteado para ${mmModel.label}.`;
      }
    }
  }

  const fallbackChainHint = catalog
    .filter((m) => m.id !== selectedModel.id && m.available !== false)
    .slice(0, 3)
    .map((m) => m.id);

  return {
    requestedModelId: requested || selectedModel.id,
    selectedModel,
    providerKind: selectedModel.provider === 'kash_model' ? 'kash_model' : 'external_provider',
    kashModelConfigured,
    reason,
    fallbackChainHint,
  };
}

export function buildExecutionPlan(params: {
  message: string;
  tool?: ToolId | string;
  intelligenceMode?: IntelligenceMode;
  attachments?: MessageAttachment[];
  explicitWebSearch?: boolean;
  requestedModel?: string;
  allowedFeatures: FeatureKey[];
  memories?: KashMemoryEntry[];
  projectName?: string;
}): KashIntelligencePlan {
  const intent = interpretIntent({
    message: params.message,
    tool: params.tool,
    intelligenceMode: params.intelligenceMode,
    attachments: params.attachments,
    explicitWebSearch: params.explicitWebSearch,
  });

  const relevantMemories = retrieveRelevantMemories({
    memories: params.memories || [],
    query: params.message,
    projectName: params.projectName,
  });

  const modelDecision = coordinateModelSelection({
    requestedModel: params.requestedModel,
    allowedFeatures: params.allowedFeatures,
    intent,
    intelligenceMode: params.intelligenceMode,
  });

  const steps: KashExecutionStep[] = [
    {
      order: 1,
      phase: 'interpret',
      title: 'Interpretação de Intenção',
      detail: `Intenção: ${intent.primaryIntent} | Complexidade: ${intent.complexity}`,
    },
    {
      order: 2,
      phase: 'context',
      title: 'Recuperação de Contexto',
      detail: `${relevantMemories.length} memória(s) relevante(s) selecionada(s)${
        params.projectName ? ` · Projeto: ${params.projectName}` : ''
      }`,
    },
    {
      order: 3,
      phase: 'tools',
      title: 'Seleção de Ferramentas',
      detail: intent.recommendedTools.length
        ? `Ferramentas sugeridas: ${intent.recommendedTools.join(', ')}`
        : 'Resposta direta sem ferramenta externa obrigatória',
    },
    {
      order: 4,
      phase: 'model',
      title: 'Coordenação de Modelo',
      detail: `${modelDecision.selectedModel.label} (${modelDecision.selectedModel.version})`,
    },
    {
      order: 5,
      phase: 'verify',
      title: 'Verificação e Tratamento de Erros',
      detail: 'Validação de saída, integridade de arquivos/código e fallback seguro.',
    },
  ];

  const directiveLines = [
    `[KASH INTELLIGENCE ENGINE · PLANO DE EXECUÇÃO INTERNO]`,
    `- Intenção identificada: ${intent.primaryIntent} (complexidade: ${intent.complexity}).`,
    intent.recommendedTools.length
      ? `- Ferramentas prioritárias disponíveis: ${intent.recommendedTools.join(', ')}. Use-as quando agregarem resultado real e nunca simule saída de ferramenta não executada.`
      : `- Resolva com clareza, precisão técnica e organização.`,
    intent.requiresMultiStep
      ? `- Tarefa multi-etapa: planeje internamente antes de responder, valide coerência técnica e verifique se nada pedido ficou incompleto.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    intent,
    steps,
    relevantMemories,
    modelDecision,
    enableWebSearch: intent.requiresWebSearch,
    orchestratorDirective: directiveLines,
  };
}

export function buildOrchestratedSystemInstruction(params: {
  baseParams: {
    tool: ToolId;
    intelligenceMode?: IntelligenceMode;
    preferences: UserPreferences;
    userName: string;
    projectName?: string;
    projectInstructions?: string;
    conversationSummary?: string;
  };
  plan: KashIntelligencePlan;
}): string {
  const base = buildSystemInstruction({
    ...params.baseParams,
    userName: params.baseParams.userName || 'Usuário',
    memories: params.plan.relevantMemories.map((m) => ({
      content: m.content,
      category: m.category,
      projectName: m.projectName || undefined,
    })),
  });

  return `${base}\n\n${params.plan.orchestratorDirective}`;
}

export function verifyExecutionOutcome(params: {
  intent: KashIntentAnalysis;
  fullText: string;
  sourcesCount: number;
  imagesCount: number;
  savedFilesCount: number;
}): KashExecutionVerification {
  const text = (params.fullText || '').trim();
  const hasText = text.length > 0;
  const hasArtifacts = params.imagesCount > 0 || params.savedFilesCount > 0;
  const hasSources = params.sourcesCount > 0;

  const fenceMatches = text.match(/```/g) || [];
  const hasIncompleteCodeFence = fenceMatches.length % 2 !== 0;

  const warnings: string[] = [];
  if (!hasText && !hasArtifacts) {
    warnings.push('A execução terminou sem texto nem artefatos gerados.');
  }
  if (hasIncompleteCodeFence) {
    warnings.push('Bloco de código possivelmente incompleto detectado (``` não fechado).');
  }
  if (params.intent.primaryIntent === 'document_creation' && params.savedFilesCount === 0) {
    warnings.push('Intenção de geração de arquivo não produziu arquivo salvo.');
  }

  return {
    passed: (hasText || hasArtifacts) && !hasIncompleteCodeFence,
    warnings,
    hasText,
    hasArtifacts,
    hasSources,
    hasIncompleteCodeFence,
  };
}

export function diagnoseEngineError(err: unknown): KashEngineErrorDiagnosis {
  const raw = err instanceof Error ? err.message : String(err || 'Erro desconhecido');
  const lower = raw.toLowerCase();
  const formatted = formatGeminiError(err);

  if (formatted.status === 429 || lower.includes('quota') || lower.includes('rate limit')) {
    return {
      category: 'quota_or_rate_limit',
      status: 429,
      userMessage: formatted.message,
      recoverable: true,
      suggestedAction: 'Alternar automaticamente para modelo reserva disponível ou aguardar alguns segundos.',
    };
  }
  if (formatted.status === 401 || formatted.status === 403 || lower.includes('api key')) {
    return {
      category: 'auth',
      status: formatted.status,
      userMessage: formatted.message,
      recoverable: false,
      suggestedAction: 'Verificar credenciais configuradas do provedor no ambiente.',
    };
  }
  if (
    lower.includes('fetch') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    formatted.status === 503
  ) {
    return {
      category: 'network',
      status: 503,
      userMessage: formatted.message,
      recoverable: true,
      suggestedAction: 'Tentar novamente com o pool de redundância de modelos.',
    };
  }
  if (formatted.status === 400) {
    return {
      category: 'validation',
      status: 400,
      userMessage: formatted.message,
      recoverable: false,
      suggestedAction: 'Ajustar os parâmetros ou anexos enviados na solicitação.',
    };
  }

  return {
    category: 'unknown',
    status: formatted.status || 500,
    userMessage: formatted.message,
    recoverable: true,
    suggestedAction: 'Repetir a solicitação ou alternar de modelo.',
  };
}

export function resolveEffectiveThinkingWithEngine(
  modelCfg: ProviderModelDefinition,
  plan: KashIntelligencePlan,
  ctx: {
    message: string;
    tool: ToolId;
    attachmentsCount: number;
    intelligenceMode?: IntelligenceMode;
  }
) {
  return resolveEffectiveThinkingLevel(modelCfg, {
    ...ctx,
    intelligenceMode:
      ctx.intelligenceMode && ctx.intelligenceMode !== 'auto'
        ? ctx.intelligenceMode
        : plan.intent.primaryIntent === 'coding' || plan.intent.primaryIntent === 'app_builder'
        ? 'coder'
        : plan.intent.primaryIntent === 'reasoning'
        ? 'reasoning'
        : plan.intent.primaryIntent === 'research'
        ? 'research'
        : 'auto',
  });
}
