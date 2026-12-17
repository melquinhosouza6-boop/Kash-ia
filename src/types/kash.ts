export type ToolId =
  | 'chat'
  | 'web_search'
  | 'image_analysis'
  | 'image_generation'
  | 'video_generation'
  | 'document_analysis'
  | 'file_creation'
  | 'coding'
  | 'app_builder'
  | 'presentation'
  | 'spreadsheet'
  | 'prompt_engineering'
  | 'calculator'
  | 'file_converter'
  | 'diagram'
  | 'sandbox'
  | 'planning'
  | 'study'
  | 'summarize'
  | 'translate'
  | 'creative'
  | 'audio_generation';

export type IntelligenceMode =
  | 'auto'
  | 'fast'
  | 'advanced'
  | 'reasoning'
  | 'coder'
  | 'creative'
  | 'research'
  | 'agent';

export interface IntelligenceModeMeta {
  id: IntelligenceMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const INTELLIGENCE_MODES: IntelligenceModeMeta[] = [
  {
    id: 'auto',
    label: 'Automático',
    shortLabel: 'Auto',
    description: 'Interpreta intenção, seleciona profundidade e aciona ferramentas automaticamente.',
  },
  {
    id: 'fast',
    label: 'Rápido',
    shortLabel: 'Rápido',
    description: 'Respostas imediatas e objetivas com baixa latência.',
  },
  {
    id: 'advanced',
    label: 'Avançado',
    shortLabel: 'Avançado',
    description: 'Análise aprofundada, alto rigor estrutural e visão multimodal completa.',
  },
  {
    id: 'reasoning',
    label: 'Raciocínio',
    shortLabel: 'Raciocínio',
    description: 'Pensamento em múltiplas etapas com verificação lógica e autocorreção.',
  },
  {
    id: 'coder',
    label: 'Programador',
    shortLabel: 'Código',
    description: 'Arquitetura full-stack, JS/TS/Python e testes automáticos em sandbox.',
  },
  {
    id: 'creative',
    label: 'Criativo',
    shortLabel: 'Criativo',
    description: 'Roteiros, design visual, narrativas, branding e campanhas originais.',
  },
  {
    id: 'research',
    label: 'Pesquisa',
    shortLabel: 'Pesquisa',
    description: 'Busca web ativa multi-fonte com separação explícita de fatos e referências.',
  },
  {
    id: 'agent',
    label: 'Agente',
    shortLabel: 'Agente',
    description: 'Planejamento em etapas, orquestração de ferramentas e confirmação segura.',
  },
];

export interface SystemCapabilitiesStatus {
  providers: {
    gemini: boolean;
    openai: boolean;
    anthropic: boolean;
    groq: boolean;
    openrouter: boolean;
    cohere: boolean;
  };
  engines: {
    tts: boolean;
    stt: boolean;
    music: boolean;
    image: boolean;
    videoAi: boolean;
    uiMotionVideo: boolean;
    ffmpeg: boolean;
    pythonSandbox: boolean;
    jsSandbox: boolean;
    documents: boolean;
    pwaExport: boolean;
    stripe: boolean;
  };
}

export interface KashToolDescriptor {
  id: string;
  name: string;
  category: string;
  description: string;
  available: boolean;
  requiresFeature?: string;
  reasonIfUnavailable?: string;
  directExecutable: boolean;
}

export interface KashPlatformOverview {
  ok: boolean;
  apiVersion: string;
  platform: {
    name: string;
    version: string;
    budgetMode: string;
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
    officialName: string;
    baseModel: string;
    activeVersion: string;
    configured: boolean;
    endpointConfigured: boolean;
    status: 'not_configured' | 'online' | 'hibernating' | 'offline' | 'auth_error';
    latencyMs: number | null;
    originDisclosure: string;
    note: string;
  };
  providers: Array<{
    id: string;
    label: string;
    kind: string;
    configured: boolean;
    status: string;
    cooldownSecondsRemaining: number;
    note: string;
  }>;
  modelsSummary: {
    total: number;
    available: number;
    byCategory: Record<string, number>;
  };
  tools: KashToolDescriptor[];
}

export type ToolCategory = 'criar' | 'desenvolver' | 'analisar' | 'inteligencia';

export interface ToolEvent {
  toolName: string;
  label: string;
  status: 'running' | 'completed' | 'error';
  detail?: string;
}

export type AppView =
  | 'chat'
  | 'studio'
  | 'edits'
  | 'workspace'
  | 'projects'
  | 'agents'
  | 'memories'
  | 'automation'
  | 'marketplace'
  | 'premium'
  | 'settings';

export type KashAccentColor = 'emerald' | 'electric' | 'violet' | 'white' | 'carbon';
export type KashSurfaceTheme = 'carbon-black' | 'carbon-gray';
export type KashChatWallpaper =
  | 'none'
  | 'aurora'
  | 'midnight'
  | 'violet-mist'
  | 'emerald-mist'
  | 'ocean'
  | 'custom';

export type KashResponseLanguage = 'pt-BR' | 'en-US' | 'es-ES' | 'fr-FR';

export const RESPONSE_LANGUAGES: Array<{
  value: KashResponseLanguage;
  label: string;
  shortLabel: string;
  description: string;
  voiceSample: string;
}> = [
  {
    value: 'pt-BR',
    label: 'Português (Brasil)',
    shortLabel: 'Português',
    description: 'Padrão brasileiro natural',
    voiceSample: 'Olá, eu sou o KASH IA. Como posso ajudar hoje?',
  },
  {
    value: 'en-US',
    label: 'English',
    shortLabel: 'English',
    description: 'Respostas padrão em inglês',
    voiceSample: 'Hello, I am KASH IA. How can I help you today?',
  },
  {
    value: 'es-ES',
    label: 'Español',
    shortLabel: 'Español',
    description: 'Respostas padrão em espanhol',
    voiceSample: 'Hola, soy KASH IA. ¿Cómo puedo ayudarte hoy?',
  },
  {
    value: 'fr-FR',
    label: 'Français',
    shortLabel: 'Français',
    description: 'Respostas padrão em francês',
    voiceSample: 'Bonjour, je suis KASH IA. Comment puis-je vous aider aujourd’hui ?',
  },
];

export function normalizeResponseLanguage(raw?: string | null): KashResponseLanguage {
  const code = String(raw || '').trim().toLowerCase();
  if (code.startsWith('fr')) return 'fr-FR';
  if (code.startsWith('en')) return 'en-US';
  if (code.startsWith('es')) return 'es-ES';
  return 'pt-BR';
}

export interface UserPreferences {
  responseTone: 'equilibrado' | 'conciso' | 'detalhado' | 'tecnico';
  responseLanguage: string;
  defaultModel: string;
  accentColor: KashAccentColor;
  surfaceTheme?: KashSurfaceTheme;
  chatWallpaper?: KashChatWallpaper;
  chatWallpaperImage?: string;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  autoReadResponses: boolean;
  speechRate: number;
  memoryEnabled: boolean;
  customInstructions: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  hasPassword?: boolean;
  preferences: UserPreferences;
  createdAt?: string;
}

export interface MessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataBase64?: string;
  textPreview?: string;
  mediaAssetId?: number;
  mediaUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  toolUsed: ToolId | string;
  modelUsed?: string;
  attachments: MessageAttachment[];
  sources: GroundingSource[];
  generatedImages: string[];
  isPartial?: boolean;
  createdAt: string;
}

export interface Conversation {
  id: number;
  userId: number;
  title: string;
  activeTool: ToolId | string;
  model: string;
  pinned: boolean;
  archived: boolean;
  locked: boolean;
  projectName: string;
  shareToken: string;
  contextSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryItem {
  id: number;
  userId: number;
  content: string;
  category: 'perfil' | 'preferencia' | 'projeto' | 'estudo' | 'geral' | string;
  projectName?: string;
  sourceConversationId?: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceFile {
  id: number;
  userId: number;
  conversationId?: number | null;
  projectName: string;
  folderPath?: string;
  filename: string;
  mimeType: string;
  language: string;
  content: string;
  isBinary: boolean;
  sizeBytes: number;
  mediaAssetId?: number | null;
  mediaUrl?: string;
  hasContent?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StorageAssetItem {
  id: number;
  source: 'media' | 'file';
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  projectName?: string;
  conversationId?: number | null;
  createdAt: string;
}

export interface StorageSummary {
  totalBytes: number;
  limitBytes: number;
  limitMb: number;
  usedPercent: number;
  legacyInlineCount: number;
  breakdown: {
    imagesBytes: number;
    videosBytes: number;
    documentsBytes: number;
    codeBytes: number;
    attachmentsBytes: number;
  };
  counts: {
    images: number;
    videos: number;
    documents: number;
    code: number;
    attachments: number;
  };
  assets: StorageAssetItem[];
}

export interface ProjectTask {
  id: string;
  title: string;
  done: boolean;
  priority: 'baixa' | 'media' | 'alta';
}

export interface ProjectItem {
  id: number;
  userId: number;
  name: string;
  description: string;
  status: 'ativo' | 'pausado' | 'concluido' | string;
  targetStack: string;
  instructions: string;
  tasks: ProjectTask[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  stats?: {
    conversationsCount: number;
    filesCount: number;
    memoriesCount: number;
    totalBytes: number;
  };
}

export interface AgentItem {
  id: number;
  userId: number;
  name: string;
  role: string;
  description: string;
  systemPrompt: string;
  modelId: string;
  allowedTools: string[];
  accentColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepResult {
  agentId: number;
  agentName: string;
  role: string;
  modelId: string;
  output: string;
  durationMs: number;
  status: 'completed' | 'error';
}

export interface AgentRunItem {
  id: number;
  userId: number;
  goal: string;
  projectName: string;
  agentIds: number[];
  steps: AgentStepResult[];
  finalSummary: string;
  status: string;
  durationMs: number;
  createdAt: string;
}

export interface AutomationItem {
  id: number;
  userId: number;
  name: string;
  description: string;
  prompt: string;
  modelId: string;
  agentId: number | null;
  projectName: string;
  integrationId: number | null;
  scheduleType: 'interval' | 'daily' | 'once' | 'manual' | string;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  status: 'active' | 'paused' | 'completed' | string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunItem {
  id: number;
  automationId: number;
  userId: number;
  status: string;
  outputText: string;
  errorMessage: string;
  durationMs: number;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  title: string;
  body: string;
  kind: string;
  isRead: boolean;
  linkView: string;
  createdAt: string;
}

export interface IntegrationItem {
  id: number;
  userId: number;
  name: string;
  providerType: 'rest_api' | 'webhook' | 'rss' | string;
  endpointUrl: string;
  httpMethod: string;
  headerKeys: string[];
  description: string;
  active: boolean;
  lastStatus: string;
  lastTestedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceItem {
  id: number;
  slug: string;
  authorUserId: number | null;
  authorName: string;
  title: string;
  description: string;
  kind: 'agent' | 'automation' | 'integration' | 'prompt_pack' | string;
  category: string;
  configJson: Record<string, unknown>;
  installCount: number;
  isOfficial: boolean;
  published: boolean;
  createdAt: string;
}

export type PlanId = 'free' | 'pro' | 'ultra';
export type BillingInterval = 'monthly' | 'annual' | 'none';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  audience: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  stripeMonthlyConfigured: boolean;
  stripeAnnualConfigured: boolean;
  dailyMessages: number;
  dailyImages: number;
  dailyVideos: number;
  monthlyTokens: number;
  maxAgents: number;
  maxAutomations: number;
  storageLimitMb: number;
  allowedFeatures: string[];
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
    allowedFeatures: string[];
    features: string[];
  };
}

export interface SubscriptionInfo {
  id: number;
  plan: PlanId;
  effectivePlan: PlanId;
  billingInterval: BillingInterval | string;
  status: string;
  stripeCustomerLinked: boolean;
  hasStripeSubscription: boolean;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}

export interface PaymentHistoryItem {
  id: number;
  userId: number;
  userEmail?: string | null;
  userName?: string | null;
  stripeInvoiceId: string;
  amount: number;
  currency: string;
  status: string;
  invoiceUrl: string;
  failureReason: string;
  paidAt: string | null;
  createdAt: string;
}

export interface StripeConfigStatus {
  stripeSecretConfigured: boolean;
  stripeMode: 'live' | 'test' | 'unconfigured';
  webhookSecretConfigured: boolean;
}

export interface UsageLogItem {
  id: number;
  actionType: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  detail: string;
  createdAt: string;
}

export interface UsageStats {
  dailyMessages: number;
  dailyImages: number;
  dailyVideos?: number;
  dailyClaudeUses?: number;
  freeClaudeDailyLimit?: number;
  monthlyTokens: number;
  monthlyCostUsd: number;
  monthlyActions: number;
  storageBytes: number;
  fileCount: number;
  agentsCount: number;
  automationsCount: number;
  memoriesCount?: number;
  recentLogs: UsageLogItem[];
}

export type ModelCategory = 'geral' | 'raciocinio' | 'programacao' | 'multimodal';
export type ModelAvailabilityStatus = 'disponivel' | 'limite_temporario' | 'indisponivel';

export interface ModelDefinition {
  id: string;
  provider?: 'gemini' | 'kash_model' | 'openai' | 'anthropic' | 'groq' | 'openrouter' | 'cohere';
  providerLabel?: string;
  version?: string;
  category?: ModelCategory;
  label: string;
  description: string;
  supportsSearch: boolean;
  supportsMultimodal: boolean;
  tier: 'padrao' | 'raciocinio' | 'rapido';
  available?: boolean;
  availabilityStatus?: ModelAvailabilityStatus;
  requiredPlan?: PlanId;
}

export interface ToolMeta {
  id: ToolId;
  category: ToolCategory;
  label: string;
  shortLabel: string;
  description: string;
  placeholder: string;
}

export const KASH_TOOL_CATEGORIES: Array<{
  id: ToolCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'criar',
    label: 'Criar',
    description: 'Aplicativos, sites, imagens, vídeos, documentos, planilhas e apresentações',
  },
  {
    id: 'desenvolver',
    label: 'Desenvolver',
    description: 'Programação, projetos ZIP/Android, sandbox de código e conversão',
  },
  {
    id: 'analisar',
    label: 'Analisar',
    description: 'PDFs, imagens com OCR, DOCX, planilhas XLSX, códigos e resumos',
  },
  {
    id: 'inteligencia',
    label: 'Inteligência',
    description: 'Pesquisa web, engenharia de prompts, tradução, cálculos e planos',
  },
];

export const KASH_TOOLS: ToolMeta[] = [
  // Criar
  {
    id: 'app_builder',
    category: 'criar',
    label: 'Aplicativos e Sites',
    shortLabel: 'Apps & Sites',
    description: 'Cria projetos completos web/React, sistemas, ZIP e estrutura Android APK.',
    placeholder: 'Ex: Crie um app de gestão financeira em HTML/JS responsivo ou projeto Android...',
  },
  {
    id: 'image_generation',
    category: 'criar',
    label: 'Fotos e Imagens (IA)',
    shortLabel: 'Fotos & Imagens',
    description: 'Gera fotos realistas, logos, artes e edições com FLUX.1, Gemini Imagen e SD 3.5 (10 grátis/dia).',
    placeholder: 'Descreva a foto, imagem, logotipo ou envie uma foto para editar/remover fundo...',
  },
  {
    id: 'video_generation',
    category: 'criar',
    label: 'Vídeos IA, Animação UI & Edição',
    shortLabel: 'Vídeos & UI',
    description: 'Cria vídeos MP4 reais por IA, animações de apps/interfaces (Android, iOS, One UI) e edita no KASH Edits.',
    placeholder: 'Descreva o vídeo, animação de interface Android/iOS/app ou anexe mídia para editar...',
  },
  {
    id: 'audio_generation',
    category: 'criar',
    label: 'Áudio, Voz Natural & Transcrição',
    shortLabel: 'Áudio & Voz',
    description: 'Gera narração TTS natural, diálogos multi-voz, música/SFX (quando habilitado) e transcreve áudios.',
    placeholder: 'Peça uma narração em voz natural, diálogo, trilha sonora ou anexe um áudio para transcrever...',
  },
  {
    id: 'file_creation',
    category: 'criar',
    label: 'Documentos e Arquivos',
    shortLabel: 'Documentos',
    description: 'Gera arquivos reais em PDF, DOCX, XLSX, PPTX, CSV, TXT, Markdown, HTML e ZIP para baixar.',
    placeholder: 'Ex: Crie um contrato de prestação de serviços em PDF e DOCX...',
  },
  {
    id: 'presentation',
    category: 'criar',
    label: 'Apresentações (PPTX)',
    shortLabel: 'Apresentações',
    description: 'Monta slides estruturados e gera apresentação real em PowerPoint (.pptx).',
    placeholder: 'Ex: Crie uma apresentação de 8 slides sobre Inteligência Artificial nos Negócios...',
  },
  {
    id: 'spreadsheet',
    category: 'criar',
    label: 'Planilhas (XLSX / CSV)',
    shortLabel: 'Planilhas',
    description: 'Gera planilhas reais em Excel (.xlsx) e CSV com abas, colunas e dados.',
    placeholder: 'Ex: Gere uma planilha XLSX de controle financeiro mensal com metas...',
  },
  {
    id: 'diagram',
    category: 'criar',
    label: 'Diagramas e Fluxogramas',
    shortLabel: 'Diagramas',
    description: 'Desenha fluxogramas, arquiteturas e mapas em Mermaid com exportação HTML.',
    placeholder: 'Ex: Crie um fluxograma de autenticação e pagamento de um e-commerce...',
  },

  // Desenvolver
  {
    id: 'coding',
    category: 'desenvolver',
    label: 'Programação e Projetos',
    shortLabel: 'Programação',
    description: 'Desenvolve sistemas, corrige bugs, organiza pastas e empacota em ZIP.',
    placeholder: 'Descreva o código, API, correção de bug ou sistema completo...',
  },
  {
    id: 'sandbox',
    category: 'desenvolver',
    label: 'Execução Isolada de Código',
    shortLabel: 'Sandbox JS/Py',
    description: 'Executa JavaScript, TypeScript, Python 3 e testes unitários em ambiente isolado com saída real.',
    placeholder: 'Cole o código JavaScript, TypeScript, Python ou JSON que deseja testar no servidor...',
  },
  {
    id: 'file_converter',
    category: 'desenvolver',
    label: 'Conversor de Formatos',
    shortLabel: 'Converter',
    description: 'Converte documentos e códigos da Biblioteca entre PDF, DOCX, XLSX, HTML e ZIP.',
    placeholder: 'Informe qual arquivo deseja converter e o formato de destino...',
  },

  // Analisar
  {
    id: 'document_analysis',
    category: 'analisar',
    label: 'Análise de PDFs e Planilhas',
    shortLabel: 'Analisar Docs',
    description: 'Lê PDFs, DOCX, planilhas XLSX/CSV, ZIPs e códigos anexados.',
    placeholder: 'Anexe um PDF, DOCX, XLSX ou ZIP para extrair dados e respostas...',
  },
  {
    id: 'image_analysis',
    category: 'analisar',
    label: 'Leitura de Imagens e OCR',
    shortLabel: 'OCR / Visão',
    description: 'Analisa fotos, capturas de tela e extrai textos em qualquer modelo de IA.',
    placeholder: 'Anexe uma foto, print ou documento escaneado para analisar...',
  },
  {
    id: 'summarize',
    category: 'analisar',
    label: 'Resumo Automático',
    shortLabel: 'Resumo',
    description: 'Condensa documentos, reuniões e artigos em tópicos objetivos.',
    placeholder: 'Cole o texto ou anexe o documento que deseja resumir...',
  },

  // Inteligência
  {
    id: 'web_search',
    category: 'inteligencia',
    label: 'Pesquisa na Internet',
    shortLabel: 'Pesquisa Web',
    description: 'Busca em tempo real, lê páginas completas e cita fontes verificadas.',
    placeholder: 'Pesquise notícias, documentação técnica, links ou fatos recentes...',
  },
  {
    id: 'prompt_engineering',
    category: 'inteligencia',
    label: 'Engenharia de Prompts',
    shortLabel: 'Prompts',
    description: 'Cria, melhora e adapta prompts profissionais com exportação imediata.',
    placeholder: 'Descreva para qual tarefa ou IA você deseja criar ou aprimorar um prompt...',
  },
  {
    id: 'translate',
    category: 'inteligencia',
    label: 'Tradução Inteligente',
    shortLabel: 'Traduzir',
    description: 'Traduz textos e documentos em português, inglês, espanhol, francês e mais.',
    placeholder: 'Cole o texto ou anexe o arquivo e informe o idioma desejado (ex: francês)...',
  },
  {
    id: 'calculator',
    category: 'inteligencia',
    label: 'Calculadora Inteligente',
    shortLabel: 'Calculadora',
    description: 'Cálculos exatos, juros compostos, porcentagens e fórmulas matemáticas.',
    placeholder: 'Digite sua expressão matemática ou problema financeiro...',
  },
  {
    id: 'planning',
    category: 'inteligencia',
    label: 'Planejamento e Tarefas',
    shortLabel: 'Planejamento',
    description: 'Organiza cronogramas, sprints e planos exportáveis em XLSX ou PDF.',
    placeholder: 'Descreva o projeto ou meta para montar o cronograma de tarefas...',
  },
  {
    id: 'study',
    category: 'inteligencia',
    label: 'Assistente de Estudos',
    shortLabel: 'Estudos',
    description: 'Explicações passo a passo, analogias e exercícios de fixação.',
    placeholder: 'Qual matéria ou assunto você quer aprender hoje?',
  },
  {
    id: 'creative',
    category: 'inteligencia',
    label: 'Modo Criativo',
    shortLabel: 'Criativo',
    description: 'Roteiros, histórias, campanhas e nomes de marca originais.',
    placeholder: 'Compartilhe sua ideia criativa para desenvolvermos juntos...',
  },
];
