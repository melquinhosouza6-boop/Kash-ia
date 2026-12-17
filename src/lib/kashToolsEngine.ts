import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ThinkingLevel, Type, type FunctionDeclaration, type Part } from '@google/genai';
import * as cheerio from 'cheerio';
import WebSocket from 'ws';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  integrations,
  workspaceFiles,
  type GroundingSource,
  type MessageAttachment,
} from '../db/schema.ts';
import { insertStoredWorkspaceFile } from './mediaStorage.ts';

const execFileAsync = promisify(execFile);
import { executeIntegrationRequest } from './integrationExecutor.ts';
import {
  ai,
  extractGroundingSources,
  formatGeminiError,
  v1BetaAi,
  withRetry,
} from './gemini.ts';
import {
  buildAndroidCapacitorScaffold,
  extractServerAttachmentText,
  generateRealDocument,
  type DocumentSectionInput,
  type PresentationSlideInput,
  type SpreadsheetSheetInput,
  type SupportedDocumentFormat,
} from './documentEngine.ts';
import {
  assertSafePublicUrl,
  checkToolRateLimit,
  logToolAudit,
  runIsolatedCodeSandboxAsync,
  runSmartCalculator,
  sanitizeFilename,
  sanitizeProjectName,
} from './toolSecurity.ts';
import {
  checkUserFeatureAccess,
  checkUserQuota,
  recordUsageLog,
} from './platformPlans.ts';

export type WorkspaceFileRow = typeof workspaceFiles.$inferSelect;

export interface ToolEventPayload {
  toolName: string;
  label: string;
  status: 'running' | 'completed' | 'error';
  detail?: string;
}

export interface KashToolContext {
  userId: number;
  conversationId: number;
  projectTitle: string;
  modelId: string;
  responseLanguage?: string;
  userMessage?: string;
  attachments: MessageAttachment[];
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
  collectedSources: Map<string, GroundingSource>;
  collectedImages: string[];
  collectedSavedFiles: WorkspaceFileRow[];
  signal?: AbortSignal;
  onToolEvent?: (event: ToolEventPayload) => void;
  onFileCreated?: (file: WorkspaceFileRow) => void;
}

export interface KashToolResult {
  ok: boolean;
  data: Record<string, unknown>;
}

const TOOL_LABELS: Record<string, string> = {
  web_search: 'Pesquisa na Web',
  read_webpage: 'Leitura de Página Web',
  generate_image: 'Geração / Edição de Foto e Imagem',
  generate_video: 'Vídeos IA, Animações UI & CapCut Studio',
  generate_audio: 'Áudio, Voz Natural & Transcrição',
  analyze_uploaded_image: 'Leitura Visual / OCR de Imagem',
  generate_document: 'Geração Real de Documento',
  create_project: 'Criação de Aplicativo / Projeto',
  workspace_file_manager: 'Gerenciador e Conversor de Arquivos',
  execute_code_sandbox: 'Execução Isolada de Código',
  smart_calculator: 'Calculadora Inteligente',
  generate_diagram: 'Gerador de Fluxograma e Diagrama',
  create_prompt_pack: 'Engenharia de Prompts',
  create_project_plan: 'Planejamento de Projeto e Tarefas',
  call_integration: 'Integração KASH Connect',
};

function guessMimeFromExt(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    txt: 'text/plain;charset=utf-8',
    md: 'text/markdown;charset=utf-8',
    html: 'text/html;charset=utf-8',
    css: 'text/css;charset=utf-8',
    js: 'application/javascript;charset=utf-8',
    jsx: 'text/javascript;charset=utf-8',
    ts: 'application/typescript;charset=utf-8',
    tsx: 'text/typescript;charset=utf-8',
    py: 'text/x-python;charset=utf-8',
    json: 'application/json;charset=utf-8',
    csv: 'text/csv;charset=utf-8',
    xml: 'application/xml;charset=utf-8',
    svg: 'image/svg+xml',
    sql: 'application/sql;charset=utf-8',
    sh: 'application/x-sh;charset=utf-8',
    gradle: 'text/plain;charset=utf-8',
    java: 'text/x-java-source;charset=utf-8',
    kt: 'text/x-kotlin;charset=utf-8',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip',
    png: 'image/png',
    mp4: 'video/mp4',
    webm: 'video/webm',
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
  };
  return map[ext] || 'text/plain;charset=utf-8';
}

function guessLangFromExt(filename: string, fallback = 'text'): string {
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
    csv: 'csv',
    xml: 'xml',
    wav: 'audio',
    mp3: 'audio',
    ogg: 'audio',
    m4a: 'audio',
    gradle: 'groovy',
    kt: 'kotlin',
    java: 'java',
  };
  return map[ext] || fallback;
}

async function persistWorkspaceRecord(params: {
  userId: number;
  conversationId: number | null;
  projectName: string;
  filename: string;
  mimeType: string;
  language: string;
  content: string;
  isBinary: boolean;
  sizeBytes: number;
}): Promise<WorkspaceFileRow> {
  const safeName = sanitizeFilename(params.filename);
  const safeProj = sanitizeProjectName(params.projectName);
  return insertStoredWorkspaceFile({
    userId: params.userId,
    conversationId: params.conversationId,
    projectName: safeProj,
    filename: safeName,
    mimeType: params.mimeType,
    language: params.language,
    content: params.content,
    isBinary: params.isBinary,
    sizeBytes: params.sizeBytes,
  });
}

function composeToolSignal(parentSignal: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error(`Timeout após ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
  const onAbort = () => ctrl.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) ctrl.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
    },
  };
}

async function runRealWebSearch(
  query: string,
  parentSignal?: AbortSignal
): Promise<{
  summary: string;
  sources: GroundingSource[];
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error('Consulta de pesquisa vazia.');
  }
  if (parentSignal?.aborted) {
    const err = new Error('Pesquisa cancelada.');
    err.name = 'AbortError';
    throw err;
  }

  // 1. Live Google Search Grounding via Gemini when available
  if (process.env.GEMINI_API_KEY?.trim()) {
    const gSig = composeToolSignal(parentSignal, 18000);
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Pesquise informações atualizadas e verificáveis sobre: "${cleanQuery}". Retorne um resumo factual objetivo em português brasileiro com dados concretos e datas quando aplicável.`,
        config: {
          abortSignal: gSig.signal,
          tools: [{ googleSearch: {} }],
        },
      });
      const sources = extractGroundingSources(
        response.candidates?.[0]?.groundingMetadata?.groundingChunks
      );
      const text = (response.text || '').trim();
      if (text || sources.length > 0) {
        return {
          summary: text || 'Resultados encontrados nas fontes pesquisadas.',
          sources,
        };
      }
    } catch (err) {
      if (parentSignal?.aborted) throw err;
      console.warn(
        'Busca Google via Gemini indisponível no momento, tentando busca HTTP pública:',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      gSig.cleanup();
    }
  }

  // 2. Fallback live HTTP search (DuckDuckGo HTML + Wikipedia PT/EN API)
  const sources: GroundingSource[] = [];
  const snippets: string[] = [];

  const ddgSig = composeToolSignal(parentSignal, 7000);
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(ddgUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; KashIA/1.0)',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
      signal: ddgSig.signal,
    });
    if (res.ok) {
      const html = await res.text();
      const $ = cheerio.load(html);
      $('.result').each((_, el) => {
        if (sources.length >= 6) return;
        const link = $(el).find('a.result__a');
        const title = link.text().trim();
        let href = link.attr('href') || '';
        if (href.includes('uddg=')) {
          try {
            const parsed = new URL(href, 'https://duckduckgo.com');
            href = parsed.searchParams.get('uddg') || href;
          } catch {
            // keep href
          }
        }
        const snippet = $(el).find('.result__snippet').text().trim();
        if (title && /^https?:\/\//i.test(href)) {
          sources.push({ title, uri: href });
          if (snippet) snippets.push(`- **${title}**: ${snippet}`);
        }
      });
    }
  } catch (err) {
    if (parentSignal?.aborted) throw err;
    // try Wikipedia next
  } finally {
    ddgSig.cleanup();
  }

  if (sources.length === 0) {
    const wikiSig = composeToolSignal(parentSignal, 6000);
    try {
      const wikiUrl = `https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        cleanQuery
      )}&format=json&srlimit=5`;
      const res = await fetch(wikiUrl, { signal: wikiSig.signal });
      if (res.ok) {
        const json = (await res.json()) as {
          query?: { search?: Array<{ title: string; snippet: string }> };
        };
        for (const item of json.query?.search || []) {
          const cleanSnippet = item.snippet.replace(/<[^>]+>/g, '');
          const uri = `https://pt.wikipedia.org/wiki/${encodeURIComponent(
            item.title.replace(/\s+/g, '_')
          )}`;
          sources.push({ title: `${item.title} — Wikipédia`, uri });
          snippets.push(`- **${item.title}**: ${cleanSnippet}`);
        }
      }
    } catch (err) {
      if (parentSignal?.aborted) throw err;
      // handled below
    } finally {
      wikiSig.cleanup();
    }
  }

  if (sources.length === 0) {
    throw new Error(
      'Não foi possível consultar fontes externas da web neste momento. Tente novamente em instantes.'
    );
  }

  return {
    summary: snippets.join('\n') || 'Fontes encontradas na web.',
    sources,
  };
}

async function runReadWebpage(
  rawUrl: string,
  parentSignal?: AbortSignal
): Promise<{
  url: string;
  title: string;
  textContent: string;
  links: Array<{ text: string; url: string }>;
}> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const pageSig = composeToolSignal(parentSignal, 9000);
  let res: Response;
  try {
    res = await fetch(safeUrl.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; KashIA-WebReader/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: pageSig.signal,
    });
  } finally {
    pageSig.cleanup();
  }

  if (!res.ok) {
    throw new Error(`A página retornou HTTP ${res.status}.`);
  }

  const finalUrl = res.url || safeUrl.toString();
  await assertSafePublicUrl(finalUrl);

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawBody = await res.text();

  if (!contentType.includes('html')) {
    return {
      url: finalUrl,
      title: finalUrl,
      textContent: rawBody.slice(0, 14000),
      links: [],
    };
  }

  const $ = cheerio.load(rawBody);
  $('script, style, noscript, svg, iframe').remove();
  const title = $('title').first().text().trim() || finalUrl;
  const mainEl = $('main, article, [role="main"]').first();
  const rawText = (mainEl.length ? mainEl.text() : $('body').text())
    .replace(/\s+/g, ' ')
    .trim();

  const links: Array<{ text: string; url: string }> = [];
  const seen = new Set<string>();
  $('a[href]').each((_, el) => {
    if (links.length >= 12) return;
    const href = $(el).attr('href');
    const label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!href || !label) return;
    try {
      const abs = new URL(href, finalUrl).toString();
      if (/^https?:\/\//i.test(abs) && !seen.has(abs)) {
        seen.add(abs);
        links.push({ text: label.slice(0, 80), url: abs });
      }
    } catch {
      // ignore invalid relative links
    }
  });

  return {
    url: finalUrl,
    title,
    textContent: rawText.slice(0, 14000),
    links,
  };
}

const freeImageSpaceCooldown = new Map<string, number>();

function resolveImageDimensions(aspectRatio: string, highRes: boolean): { width: number; height: number } {
  if (highRes) {
    switch (aspectRatio) {
      case '16:9':
        return { width: 1344, height: 768 };
      case '9:16':
        return { width: 768, height: 1344 };
      case '4:3':
        return { width: 1152, height: 896 };
      case '3:4':
        return { width: 896, height: 1152 };
      default:
        return { width: 1024, height: 1024 };
    }
  }
  switch (aspectRatio) {
    case '16:9':
      return { width: 1024, height: 576 };
    case '9:16':
      return { width: 576, height: 1024 };
    case '4:3':
      return { width: 896, height: 704 };
    case '3:4':
      return { width: 704, height: 896 };
    default:
      return { width: 768, height: 768 };
  }
}

const freeVideoSpaceCooldown = new Map<string, number>();
let omniVideoCooldownUntil = 0;
let geminiImageCooldownUntil = 0;
let pollinationsCooldownUntil = 0;
let cachedChromeHeadlessPath: string | null | undefined;

export async function resolveChromeHeadlessPath(): Promise<string | null> {
  if (cachedChromeHeadlessPath !== undefined) return cachedChromeHeadlessPath;
  const directCandidates = [
    process.env.CHROME_PATH?.trim() || '',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const candidate of directCandidates) {
    try {
      await fsp.access(candidate, fs.constants.X_OK);
      cachedChromeHeadlessPath = candidate;
      return candidate;
    } catch {
      // continue searching
    }
  }

  for (const baseDir of ['/ms-playwright', '/root/.cache/ms-playwright']) {
    try {
      const entries = await fsp.readdir(baseDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const subCandidates = [
          path.join(baseDir, entry.name, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
          path.join(baseDir, entry.name, 'chrome-linux64', 'chrome'),
        ];
        for (const sc of subCandidates) {
          try {
            await fsp.access(sc, fs.constants.X_OK);
            cachedChromeHeadlessPath = sc;
            return sc;
          } catch {
            // continue
          }
        }
      }
    } catch {
      // ignore missing baseDir
    }
  }

  cachedChromeHeadlessPath = null;
  return null;
}

function extractCapCutPromptParts(rawPrompt: string): {
  scenePrompt: string;
  inlineCaption: string;
} {
  let text = rawPrompt.trim();
  let inlineCaption = '';

  const quotedCaptionMatch = text.match(
    /(?:\bcom\s+legenda|\blegenda|\btexto\s+na\s+tela)\s*[:=]?\s*["'“”]([^"'“”]{1,72})["'“”]/i
  );
  if (quotedCaptionMatch?.[1]) {
    inlineCaption = quotedCaptionMatch[1].trim();
    text = text.replace(quotedCaptionMatch[0], ' ');
  }

  const cleaned = text
    .replace(/\b(no|pelo|pela|com|estilo|usando)\s+capcut(\s+studio)?\b/gi, ' ')
    .replace(/\bcapcut(\s+studio)?\b/gi, ' ')
    .replace(/\b(filtro|efeito)\s+(neon|vibrante|cinematogr[aá]fico|p&b|preto\s+e\s+branco|original)\b/gi, ' ')
    .replace(/\b(velocidade|speed)\s*(de\s*)?(0\.75x?|1x?|1\.25x?|1\.5x?)\b/gi, ' ')
    .replace(/\b(em\s+)?(9:16|16:9|1:1|reels|tiktok|shorts)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    scenePrompt: cleaned || rawPrompt.trim(),
    inlineCaption,
  };
}

function fallbackTranslatePtVisual(cleanPt: string, mode: 'image' | 'video'): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bmotos?\s+esportivas?\b/gi, 'sports motorcycle'],
    [/\bmotocicletas?\b|\bmotos?\b/gi, 'motorcycle'],
    [/\bligando\b|\bdando\s+partida\b|\bpartida\b/gi, 'engine starting up, headlight turning on brightly, dashboard lights illuminating, exhaust vapor puffing'],
    [/\bacelerando\b/gi, 'revving throttle, exhaust emitting smoke, dynamic motion'],
    [/\bempinando\b/gi, 'doing a wheelie'],
    [/\bcarros?\s+esportivos?\b/gi, 'sports car'],
    [/\bcarros?\b/gi, 'car'],
    [/\bdrifting\b|\bderrapando\b/gi, 'drifting with tire smoke'],
    [/\bcachorros?\b|\bc[aã]o\b/gi, 'dog'],
    [/\bgatos?\b/gi, 'cat'],
    [/\bhomem\b/gi, 'man'],
    [/\bmulher\b/gi, 'woman'],
    [/\bpessoa\b/gi, 'person'],
    [/\bpraia\b/gi, 'ocean beach waves'],
    [/\bcidade\b/gi, 'modern city street'],
    [/\bchuva\b|\bchovendo\b/gi, 'falling rain, wet reflective asphalt'],
    [/\bnoite\b|\bnoturn[ao]\b/gi, 'at night with dramatic neon and street lights'],
    [/\bp[oô]r\s+do\s+sol\b/gi, 'golden hour sunset'],
    [/\bcorrendo\b/gi, 'running fast with dynamic motion'],
    [/\bandando\b|\bcaminhando\b/gi, 'walking naturally'],
    [/\bvoando\b/gi, 'flying smoothly through the air'],
    [/\bfogo\b|\bchamas\b/gi, 'glowing fire flames and sparks'],
    [/\b[aá]gua\b|\bmar\b|\boceano\b/gi, 'flowing water and ocean waves'],
    [/\bvermelh[ao]\b/gi, 'red'],
    [/\bazul\b/gi, 'blue'],
    [/\bpret[ao]\b/gi, 'black'],
    [/\bbranc[ao]\b/gi, 'white'],
    [/\bcinematogr[aá]fic[ao]\b/gi, 'cinematic 35mm film'],
    [/\brealista\b/gi, 'photorealistic'],
  ];

  let out = cleanPt
    .replace(/^(crie|gere|fa[çc]a|monta|edite|produza)\s+(um|uma)?\s*(v[ií]deo|clipe|reels|anima[çc][aã]o|imagem|foto)?\s*(de|da|do|com|sobre)?\s*/i, '')
    .trim();
  for (const [pattern, target] of replacements) {
    out = out.replace(pattern, target);
  }
  out = out
    .replace(/\b(um|uma|uns|umas|com|para|sobre|na|no|nas|nos|de|do|da|dos|das|e|em)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (mode === 'video') {
    return `${out || 'dynamic realistic scene'}, realistic physical motion, dynamic lighting, smooth cinematic camera movement, high detail`;
  }
  return `${out || 'modern editorial visual scene'}, high detail, crisp lighting`;
}

async function translateVisualPromptToEnglish(
  prompt: string,
  mode: 'image' | 'video' = 'image',
  styleHint = 'padrao'
): Promise<string> {
  const clean = prompt.trim();
  if (!clean) {
    return mode === 'video'
      ? 'cinematic smooth tracking shot, natural volumetric lighting, realistic physics and continuous fluid motion, crisp 35mm film detail'
      : 'refined editorial photography composition, natural directional studio lighting, authentic material textures, crisp shallow depth of field';
  }
  const looksNonEnglishRomance =
    /[áàâãäçéèêëíîïóôõöúùûüÿñœæ]/i.test(clean) ||
    /\b(um|uma|uns|umas|com|para|sobre|na|no|nas|nos|de|do|da|dos|das|vídeo|video|imagem|foto|crie|gere|faça|cena|pessoa|mulher|homem|carro|moto|ligando|acelerando|cidade|praia|cachorro|gato|voando|correndo|andando|pôr do sol|logotipo|logo|desenho|estilo|vermelho|azul|preto|branco|tenis|tênis|cafeteria|loja|capa|banner|futurista|une|des|avec|pour|dans|sur|sous|voiture|femme|homme|chat|chien|ville|plage|nuit|pluie|soleil|rouge|bleu|noir|blanc|créer|générer|una|con|mujer|hombre|coche|perro|playa|ciudad|noche|lluvia|rojo|negro|blanco)\b/i.test(
      clean
    );
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const shouldArtDirect = looksNonEnglishRomance || wordCount < 14;

  if (!shouldArtDirect) {
    return mode === 'video' && !/\bmotion|moving|action|camera|cinematic|dolly|pan\b/i.test(clean)
      ? `${clean}, realistic continuous physical motion, smooth steady camera movement, cinematic volumetric lighting`
      : clean;
  }

  const styleTargetMap: Record<string, string> = {
    logo: 'minimalist iconic vector brand mark, clean geometry, balanced negative space, crisp flat emblem on solid neutral background (no messy small text)',
    ilustracao: 'premium editorial digital illustration, expressive cohesive color palette, clean linework, rich layered depth',
    realista: 'authentic editorial photograph shot on 50mm f/1.4 prime lens, natural skin/material micro-textures, soft directional lighting',
    banner: 'sleek high-impact commercial hero visual, clean uncluttered focal hierarchy, studio rim lighting, generous negative space for headline',
    '3d': 'high-end bespoke 3D studio product render, physically accurate glass/metal/matte materials, softbox reflections, subtle depth of field',
    cinematografico: 'anamorphic 35mm cinema still, atmospheric volumetric light shafts, rich filmic color grading, dramatic depth',
    padrao: 'bespoke studio-quality visual art direction matching the subject naturally, balanced lighting, crisp focus and authentic textures',
  };

  const styleGuide = styleTargetMap[styleHint] || styleTargetMap.padrao;
  const taskDesc =
    mode === 'video'
      ? `You are a world-class film & AI video Art Director. Translate (if non-English, such as Portuguese, French, or Spanish) and enrich the user idea into ONE concise, vivid English prompt for AI video generation. Include: exact subject, concrete continuous physical action & micro-movements (e.g., turning wheels, steam rising, cloth rippling, lights turning on), lighting atmosphere, and smooth camera choreography (e.g., slow dolly push-in, smooth tracking shot, stable framing to avoid morphing). Output ONLY the English prompt (no quotes, no preamble, max 65 words): "${clean}"`
      : `You are a world-class visual Art Director. Translate (if non-English, such as Portuguese, French, or Spanish) and enrich the user idea into ONE vivid, cohesive English image prompt tailored to style "${styleGuide}". Specify subject details, authentic materials/textures, lighting direction, camera/framing, and clean composition without generic filler buzzwords. Preserve any requested short text verbatim in quotes. Output ONLY the English prompt (no quotes wrapping the whole line, no explanations, max 70 words): "${clean}"`;

  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: taskDesc,
      });
      const out = (resp.text || '').trim().replace(/^["']|["']$/g, '');
      if (out && out.length >= 6) return out.slice(0, 480);
    } catch {
      // try Groq / OpenRouter / OpenAI
    }
  }

  const openAiCompatibleTranslators: Array<{
    url: string;
    key: string | undefined;
    model: string;
  }> = [
    {
      url: 'https://api.groq.com/openai/v1/chat/completions',
      key: process.env.GROQ_API_KEY,
      model: 'llama-3.1-8b-instant',
    },
    {
      url: 'https://openrouter.ai/api/v1/chat/completions',
      key: process.env.OPENROUTER_API_KEY,
      model: 'meta-llama/llama-3.3-70b-instruct:free',
    },
    {
      url: 'https://api.openai.com/v1/chat/completions',
      key: process.env.OPENAI_API_KEY,
      model: 'gpt-4o-mini',
    },
  ];

  for (const t of openAiCompatibleTranslators) {
    if (!t.key?.trim()) continue;
    try {
      const res = await fetch(t.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${t.key.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: t.model,
          messages: [{ role: 'user', content: taskDesc }],
          temperature: 0.35,
          max_tokens: 150,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const out = (json.choices?.[0]?.message?.content || '')
          .trim()
          .replace(/^["']|["']$/g, '');
        if (out && out.length >= 6) return out.slice(0, 480);
      }
    } catch {
      // try next translator
    }
  }

  return fallbackTranslatePtVisual(clean, mode).slice(0, 480);
}

function getHfGradioHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) headers['Content-Type'] = 'application/json';
  if (process.env.HF_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.HF_TOKEN.trim()}`;
  }
  return headers;
}

async function callGradioImageSpace(params: {
  baseUrl: string;
  endpoint: string;
  data: unknown[];
  modelLabel: string;
  signal?: AbortSignal;
}): Promise<{ dataUrl: string; modelUsed: string }> {
  const now = Date.now();
  const blockedUntil = freeImageSpaceCooldown.get(params.baseUrl) || 0;
  if (blockedUntil > now) {
    throw new Error(`${params.modelLabel} em pausa temporária`);
  }

  const submitSig = composeToolSignal(params.signal, 9000);
  let submitRes: Response;
  try {
    submitRes = await fetch(`${params.baseUrl}/gradio_api/call${params.endpoint}`, {
      method: 'POST',
      headers: getHfGradioHeaders(true),
      body: JSON.stringify({ data: params.data }),
      signal: submitSig.signal,
    });
  } finally {
    submitSig.cleanup();
  }
  if (!submitRes.ok) {
    if (submitRes.status === 429 || submitRes.status === 503 || submitRes.status === 402) {
      freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    }
    throw new Error(`${params.modelLabel} indisponível (${submitRes.status})`);
  }

  const submitJson = (await submitRes.json()) as { event_id?: string };
  if (!submitJson.event_id) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 120_000);
    throw new Error(`${params.modelLabel} sem event_id`);
  }

  const sseSig = composeToolSignal(params.signal, 22000);
  let sseText = '';
  try {
    const sseRes = await fetch(
      `${params.baseUrl}/gradio_api/call${params.endpoint}/${encodeURIComponent(submitJson.event_id)}`,
      { headers: getHfGradioHeaders(false), signal: sseSig.signal }
    );
    if (!sseRes.ok) {
      throw new Error(`${params.modelLabel} erro SSE (${sseRes.status})`);
    }
    sseText = await sseRes.text();
  } finally {
    sseSig.cleanup();
  }

  const blocks = sseText.split(/\r?\n\r?\n/);
  let completedPayloadStr = '';
  let sseErrorMsg = '';
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let ev = '';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (ev === 'error') sseErrorMsg = dataLines.join('\n');
    else if (ev === 'complete' && dataLines.length > 0) completedPayloadStr = dataLines.join('\n');
  }

  if (!completedPayloadStr) {
    if (/quota|zerogpu|too many/i.test(sseText) || Boolean(sseErrorMsg)) {
      freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    }
    throw new Error(`${params.modelLabel} indisponível no momento`);
  }

  const parsed = JSON.parse(completedPayloadStr) as unknown[];
  const first = parsed[0] as
    | { url?: string; path?: string }
    | Array<{ image?: { url?: string }; url?: string }>
    | undefined;
  let imageUrl = '';
  if (Array.isArray(first)) {
    imageUrl = first[0]?.image?.url || first[0]?.url || '';
  } else if (first && typeof first === 'object') {
    imageUrl =
      first.url ||
      (first.path ? `${params.baseUrl}/gradio_api/file=${first.path}` : '');
  }
  if (!imageUrl) {
    throw new Error(`${params.modelLabel} sem URL de imagem`);
  }

  const dlSig = composeToolSignal(params.signal, 15000);
  let imgRes: Response;
  try {
    imgRes = await fetch(imageUrl, { signal: dlSig.signal });
  } finally {
    dlSig.cleanup();
  }
  if (!imgRes.ok) throw new Error(`${params.modelLabel} falha ao baixar imagem`);

  const ct = (imgRes.headers.get('content-type') || 'image/webp').split(';')[0].trim();
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (buf.byteLength < 1024) {
    throw new Error(`${params.modelLabel} imagem vazia`);
  }

  const finalMime = ct.startsWith('image/') ? ct : 'image/webp';
  return {
    dataUrl: `data:${finalMime};base64,${buf.toString('base64')}`,
    modelUsed: params.modelLabel,
  };
}

function extractAllGradioImageUrlsFromSsePayload(payload: unknown, host: string): string[] {
  const candidates: string[] = [];
  const pushUrl = (u: string) => {
    const clean = (u || '').trim();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  const visit = (node: unknown) => {
    if (!node) return;
    if (typeof node === 'string') {
      if (node.startsWith('http://') || node.startsWith('https://')) pushUrl(node);
      else if (node.startsWith('/gradio_api/')) pushUrl(`${host}${node}`);
      else if (/\.(png|webp|jpg|jpeg)(\?|$)/i.test(node)) {
        pushUrl(node.startsWith('/') ? `${host}${node}` : `${host}/gradio_api/file=${node}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      if (rec.image && typeof rec.image === 'object') visit(rec.image);
      if (typeof rec.url === 'string' && rec.url) {
        pushUrl(rec.url.startsWith('/') ? `${host}${rec.url}` : rec.url);
      } else if (typeof rec.path === 'string' && rec.path) {
        pushUrl(`${host}/gradio_api/file=${rec.path}`);
      }
    }
  };

  if (Array.isArray(payload)) {
    // Prefer dedicated FileData output (payload[1]: no_bg_image.png) first
    if (payload.length >= 2 && payload[1]) visit(payload[1]);
    // Then inspect ImageSlider items (some spaces put cutout at [0][0], others at [0][1])
    if (payload[0]) visit(payload[0]);
    for (let i = 2; i < payload.length; i++) visit(payload[i]);
  } else {
    visit(payload);
  }
  return candidates;
}

async function inspectImageAlphaMetrics(filePath: string): Promise<{
  hasAlpha: boolean;
  minAlpha: number;
  maxAlpha: number;
  meanAlpha: number;
  centerMeanAlpha: number;
  borderMeanAlpha: number;
}> {
  const { stdout: chanOut } = await execFileAsync('identify', ['-format', '%[channels]', filePath], {
    timeout: 8000,
  });
  const hasAlpha = /a/i.test(chanOut.trim());
  if (!hasAlpha) {
    return {
      hasAlpha: false,
      minAlpha: 1,
      maxAlpha: 1,
      meanAlpha: 1,
      centerMeanAlpha: 1,
      borderMeanAlpha: 1,
    };
  }

  const { stdout: statsOut } = await execFileAsync(
    'convert',
    [
      filePath,
      '-channel',
      'A',
      '-separate',
      '-format',
      '%[fx:minima] %[fx:maxima] %[fx:mean]',
      'info:',
    ],
    { timeout: 10000 }
  );
  const parts = statsOut.trim().split(/\s+/).map((v) => Number.parseFloat(v));
  const minAlpha = Number.isFinite(parts[0]) ? parts[0] : 1;
  const maxAlpha = Number.isFinite(parts[1]) ? parts[1] : 1;
  const meanAlpha = Number.isFinite(parts[2]) ? parts[2] : 1;

  // Measure center vs border alpha to reject inverted or eroded cutouts
  let centerMeanAlpha = meanAlpha;
  let borderMeanAlpha = minAlpha;
  try {
    const { stdout: cbOut } = await execFileAsync(
      'convert',
      [
        filePath,
        '-channel',
        'A',
        '-separate',
        '(',
        '+clone',
        '-gravity',
        'Center',
        '-crop',
        '50%x50%+0+0',
        '+repage',
        '-format',
        '%[fx:mean]',
        'info:',
        ')',
        '-delete',
        '1',
        '-crop',
        '100%x8%+0+0',
        '+repage',
        '-format',
        ' %[fx:mean]',
        'info:',
      ],
      { timeout: 10000 }
    );
    const cbParts = cbOut.trim().split(/\s+/).map((v) => Number.parseFloat(v));
    if (Number.isFinite(cbParts[0])) centerMeanAlpha = cbParts[0];
    if (Number.isFinite(cbParts[1])) borderMeanAlpha = cbParts[1];
  } catch {
    // ignore crop metric fallback
  }

  return { hasAlpha, minAlpha, maxAlpha, meanAlpha, centerMeanAlpha, borderMeanAlpha };
}

function isValidCutoutAlphaMetrics(m: {
  hasAlpha: boolean;
  minAlpha: number;
  maxAlpha: number;
  meanAlpha: number;
  centerMeanAlpha: number;
  borderMeanAlpha: number;
}): boolean {
  if (!m.hasAlpha) return false;
  if (m.minAlpha > 0.15) return false;
  if (m.maxAlpha < 0.85) return false;
  if (m.meanAlpha < 0.015 || m.meanAlpha > 0.982) return false;
  // Guard against inverted mask where subject center was erased while top border remained solid
  if (m.borderMeanAlpha > 0.88 && m.centerMeanAlpha < 0.15) return false;
  return true;
}

async function callGradioBackgroundRemovalSpace(params: {
  baseUrl: string;
  endpoint: string;
  imageBuffer: Buffer;
  mimeType: string;
  modelLabel: string;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string }> {
  const now = Date.now();
  const blockedUntil = freeImageSpaceCooldown.get(params.baseUrl) || 0;
  if (blockedUntil > now) {
    throw new Error(`${params.modelLabel} em pausa temporária`);
  }

  const ext = params.mimeType.includes('png')
    ? 'png'
    : params.mimeType.includes('webp')
    ? 'webp'
    : 'jpg';
  let uploaded: unknown;
  try {
    uploaded = await uploadImageToGradioSpace(
      params.baseUrl,
      params.imageBuffer,
      `input_${Date.now()}.${ext}`,
      params.mimeType || 'image/png',
      params.signal
    );
  } catch (err) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw err;
  }

  const submitSig = composeToolSignal(params.signal, 7000);
  let submitRes: Response;
  try {
    submitRes = await fetch(`${params.baseUrl}/gradio_api/call${params.endpoint}`, {
      method: 'POST',
      headers: getHfGradioHeaders(true),
      body: JSON.stringify({ data: [uploaded] }),
      signal: submitSig.signal,
    });
  } catch (err) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw err;
  } finally {
    submitSig.cleanup();
  }
  if (!submitRes.ok) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw new Error(`${params.modelLabel} indisponível (${submitRes.status})`);
  }

  const submitJson = (await submitRes.json()) as { event_id?: string };
  if (!submitJson.event_id) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw new Error(`${params.modelLabel} sem event_id`);
  }

  const sseSig = composeToolSignal(params.signal, 10000);
  let sseText = '';
  try {
    const sseRes = await fetch(
      `${params.baseUrl}/gradio_api/call${params.endpoint}/${encodeURIComponent(submitJson.event_id)}`,
      { headers: getHfGradioHeaders(false), signal: sseSig.signal }
    );
    if (!sseRes.ok) {
      freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
      throw new Error(`${params.modelLabel} erro SSE (${sseRes.status})`);
    }
    sseText = await sseRes.text();
  } catch (err) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw err;
  } finally {
    sseSig.cleanup();
  }

  const blocks = sseText.split(/\r?\n\r?\n/);
  let completedPayloadStr = '';
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let ev = '';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (ev === 'complete' && dataLines.length > 0) completedPayloadStr = dataLines.join('\n');
  }

  if (!completedPayloadStr) {
    freeImageSpaceCooldown.set(params.baseUrl, now + 180_000);
    throw new Error(`${params.modelLabel} não retornou recorte`);
  }

  const parsed = JSON.parse(completedPayloadStr) as unknown;
  const candidateUrls = extractAllGradioImageUrlsFromSsePayload(parsed, params.baseUrl);
  if (candidateUrls.length === 0) {
    throw new Error(`${params.modelLabel} sem URL de recorte`);
  }

  const probeDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-rmbg-dl-'));
  try {
    for (let i = 0; i < candidateUrls.length; i++) {
      const candidateUrl = candidateUrls[i];
      const dlSig = composeToolSignal(params.signal, 15000);
      let imgRes: Response;
      try {
        imgRes = await fetch(candidateUrl, { signal: dlSig.signal });
      } finally {
        dlSig.cleanup();
      }
      if (!imgRes.ok) continue;

      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.byteLength < 512) continue;

      const ct = (imgRes.headers.get('content-type') || 'image/png').split(';')[0].trim();
      const candExt = ct.includes('webp') ? 'webp' : ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : 'png';
      const candPath = path.join(probeDir, `cand_${i}.${candExt}`);
      await fsp.writeFile(candPath, buf);

      try {
        const metrics = await inspectImageAlphaMetrics(candPath);
        if (isValidCutoutAlphaMetrics(metrics)) {
          return {
            buffer: buf,
            mimeType: ct.startsWith('image/') ? ct : 'image/png',
            modelUsed: params.modelLabel,
          };
        }
      } catch {
        // inspect next candidate
      }
    }
  } finally {
    await fsp.rm(probeDir, { recursive: true, force: true }).catch(() => undefined);
  }

  throw new Error(`${params.modelLabel} retornou imagem sem canal alfa transparente`);
}

export function stripBase64DataPrefix(raw: string): string {
  const s = String(raw || '').trim();
  const commaIdx = s.indexOf(',');
  if (s.startsWith('data:') && commaIdx > 0) {
    return s.slice(commaIdx + 1).trim();
  }
  return s;
}

export function isBgRemovalRequest(text: string, style?: string): boolean {
  if ((style || '').trim().toLowerCase() === 'remover_fundo') return true;
  const low = (text || '').trim().toLowerCase();
  if (!low) return false;
  return /\b(remov(er|a|e|endo)\s+(o\s+|esse\s+|este\s+|a\s+)?fundo|sem\s+fundo|fundo\s+transparente|deix(a|e|ar)\s+(o\s+fundo\s+)?transparente|tir(ar|a|e|ando)\s+(o\s+|esse\s+|este\s+)?fundo|recort(ar|a|e)\s+(s[oó]\s+|apenas\s+)?(o\s+|esse\s+|este\s+|a\s+)?(fundo|objeto|pessoa|mulher|homem|menina|menino|garot[oa]|cachorro|gato|carro|produto|sujeito)|recorte\s+(do\s+)?fundo|apag(ar|a|ue)\s+(o\s+|esse\s+|este\s+)?fundo|isol(a|ar|e)\s+(s[oó]\s+|apenas\s+)?(o\s+|a\s+)?(objeto|pessoa|mulher|homem|menina|menino|garot[oa]|cachorro|gato|carro|produto|sujeito)|(?:apag|remov|tir)(?:a|ar|e|ue|endo)\s+(?:todo\s+mundo|as\s+(?:outras\s+)?pessoas|os\s+figurantes|a\s+multid[aã]o).*(?:fundo|transparente)|remove\s+background|remove\s+bg|transparent\s+background)\b/i.test(
    low
  );
}

export function hasSelectiveSubjectInstruction(prompt?: string): boolean {
  const low = (prompt || '').trim().toLowerCase();
  if (!low) return false;
  return /\b(s[oó]\s+(?:o|a|os|as|essa|esse|esta|este|quem|um|uma|eu)|apenas\s+(?:o|a|os|as|essa|esse|um|uma|eu)|deix(?:a|e|ando|ar)\s+(?:s[oó]|apenas|somente)|mant[eê]m?\s+(?:s[oó]|apenas)|menos\s+(?:o|a|os|as|eu)|tirando\s+(?:o|a|os|as)|exclu(?:a|ir|indo)|sem\s+(?:as\s+outras|os\s+outros|a\s+multid[aã]o|as\s+pessoas|ningu[eé]m)|multid[aã]o|muita\s+gente|mt\s+gente|em\s+volta|ao\s+redor|da\s+esquerda|na\s+esquerda|[àa]\s+esquerda|da\s+direita|na\s+direita|[àa]\s+direita|do\s+meio|no\s+meio|do\s+centro|no\s+centro|camisa|camiseta|jaqueta|blusa|vestido|bon[eé]|chap[eé]u|[oó]culos|cabelo|crian[cç]a|cachorro|gato|carro|moto|garrafa|celular|mulher|homem|rapaz|mo[cç]a|senhor|senhora|beb[eê]|primeiro\s+plano|sujeito\s+principal|pessoa\s+principal)\b/i.test(
    low
  );
}

export function isEnhance4kRequest(
  text: string,
  style?: string,
  hasImageContext = false
): boolean {
  const cleanStyle = (style || '').trim().toLowerCase();
  if (cleanStyle === 'aprimorar_4k') return true;
  const low = (text || '').trim().toLowerCase();
  if (!low) return false;

  if (
    /\b(aprimor(a|e|ar|ando|amento)?|melhor(a|e|ar|ando)|nitid|n[ií]tid[ao]|desemb?a[cç](a|e|ar)?|desfoca|tira(r)?\s+(o\s+)?(borr|granul|ru[ií]do|emba[cç])|limp(a|e|ar)\s+(a\s+)?(foto|imagem)|clare(a|e|ar|ia|ie)|ilumin(a|e|ar)|restaur(a|e|ar)|upscale|super\s*resolu[cç][aã]o?|ultra\s*hd|full\s*hd|qualidade\s+m[aá]xima|remaster(iz)?)\b/i.test(
      low
    )
  ) {
    return true;
  }

  if (
    /\b(coloc|bot|faz|fa[cç]|deix|mand|transform|pass|convert|ger|quer|salv|envi|render|aument|sub|sobe|elev|ajust|refaz)[a-z]*\s+(?:ela\s+|ele\s+|essa\s+|esta\s+|a\s+foto\s+|a\s+imagem\s+)?(?:em|pra|para|no|pro)?\s*(?:4k|8k|2k|qhd|uhd|hd)\b/i.test(
      low
    )
  ) {
    return true;
  }

  if (/\b(?:em|pra|para)\s+(?:4k|8k|2k|uhd)\b/i.test(low)) {
    return true;
  }

  if (
    /\b(4k|8k|2k|qhd|uhd|\bhd\b)\b/i.test(low) &&
    (hasImageContext || /\b(foto|imagem|ela|essa|esse|aqui|qualidade|resolu|pixel|borr)\b/i.test(low))
  ) {
    return true;
  }

  return false;
}

async function probeImageDimensions(filePath: string): Promise<{
  width: number;
  height: number;
  pixFmt: string;
}> {
  let width = 1024;
  let height = 1024;
  let pixFmt = '';
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,pix_fmt',
        '-of',
        'json',
        filePath,
      ],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number; pix_fmt?: string }>;
    };
    const st = parsed.streams?.[0];
    if (st?.width && st?.height) {
      width = st.width;
      height = st.height;
    }
    if (st?.pix_fmt) pixFmt = st.pix_fmt;
  } catch {
    try {
      const { stdout } = await execFileAsync('identify', ['-format', '%w %h', filePath], {
        timeout: 8000,
      });
      const [wStr, hStr] = stdout.trim().split(/\s+/);
      const pw = Number.parseInt(wStr || '', 10);
      const ph = Number.parseInt(hStr || '', 10);
      if (pw > 0 && ph > 0) {
        width = pw;
        height = ph;
      }
    } catch {
      // keep defaults
    }
  }
  return { width, height, pixFmt };
}

async function tryNeuralSuperResolution(params: {
  imageBuffer: Buffer;
  srcWidth: number;
  srcHeight: number;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; modelLabel: string } | null> {
  if (!process.env.HF_TOKEN?.trim()) return null;
  if (Math.max(params.srcWidth, params.srcHeight) > 1600) return null;

  const spaces = [
    {
      baseUrl: 'https://gokaygokay-aurasr-v2.hf.space',
      endpoint: '/process_image',
      modelLabel: 'aurasr-v2',
      buildData: (uploaded: Record<string, unknown>) => [uploaded],
    },
    {
      baseUrl: 'https://finegrain-finegrain-image-enhancer.hf.space',
      endpoint: '/process',
      modelLabel: 'finegrain-sr',
      buildData: (uploaded: Record<string, unknown>) => [
        uploaded,
        'ultra crisp 4k photography, natural fine textures, sharp clean edges',
        'blurry, compression artifacts, oversaturated, plastic skin, noise',
        42,
        2,
        0.65,
        1,
        6,
        112,
        144,
        0.28,
        18,
        'DDIM',
      ],
    },
  ];

  for (const space of spaces) {
    if (params.signal?.aborted) break;
    const blockedUntil = freeImageSpaceCooldown.get(space.baseUrl) || 0;
    if (blockedUntil > Date.now()) continue;

    try {
      const uploaded = await uploadImageToGradioSpace(
        space.baseUrl,
        params.imageBuffer,
        `sr_in_${Date.now()}.png`,
        'image/png',
        params.signal
      );

      const submitSig = composeToolSignal(params.signal, 10000);
      let submitRes: Response;
      try {
        submitRes = await fetch(`${space.baseUrl}/gradio_api/call${space.endpoint}`, {
          method: 'POST',
          headers: getHfGradioHeaders(true),
          body: JSON.stringify({ data: space.buildData(uploaded) }),
          signal: submitSig.signal,
        });
      } finally {
        submitSig.cleanup();
      }
      if (!submitRes.ok) {
        if (submitRes.status === 429 || submitRes.status === 503 || submitRes.status === 402) {
          freeImageSpaceCooldown.set(space.baseUrl, Date.now() + 180_000);
        }
        continue;
      }

      const { event_id } = (await submitRes.json()) as { event_id?: string };
      if (!event_id) continue;

      const sseSig = composeToolSignal(params.signal, 25000);
      let sseText = '';
      try {
        const sseRes = await fetch(
          `${space.baseUrl}/gradio_api/call${space.endpoint}/${encodeURIComponent(event_id)}`,
          { headers: getHfGradioHeaders(false), signal: sseSig.signal }
        );
        if (!sseRes.ok) continue;
        sseText = await sseRes.text();
      } finally {
        sseSig.cleanup();
      }

      const blocks = sseText.split(/\r?\n\r?\n/);
      let completedPayloadStr = '';
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        let ev = '';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (ev === 'complete' && dataLines.length > 0) completedPayloadStr = dataLines.join('\n');
      }
      if (!completedPayloadStr) {
        freeImageSpaceCooldown.set(space.baseUrl, Date.now() + 180_000);
        continue;
      }

      const parsed = JSON.parse(completedPayloadStr) as unknown;
      const candidateUrls = extractAllGradioImageUrlsFromSsePayload(parsed, space.baseUrl);
      const bestUrl = candidateUrls[candidateUrls.length - 1];
      if (!bestUrl) continue;

      const dlSig = composeToolSignal(params.signal, 15000);
      let imgRes: Response;
      try {
        imgRes = await fetch(bestUrl, { signal: dlSig.signal });
      } finally {
        dlSig.cleanup();
      }
      if (!imgRes.ok) continue;

      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.byteLength < 2048) continue;

      const checkDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-sr-check-'));
      try {
        const checkPath = path.join(checkDir, 'sr.png');
        await fsp.writeFile(checkPath, buf);
        const dims = await probeImageDimensions(checkPath);
        const srcRatio = params.srcWidth / Math.max(1, params.srcHeight);
        const outRatio = dims.width / Math.max(1, dims.height);
        if (dims.width > params.srcWidth && Math.abs(srcRatio - outRatio) <= 0.08) {
          return { buffer: buf, modelLabel: space.modelLabel };
        }
      } finally {
        await fsp.rm(checkDir, { recursive: true, force: true }).catch(() => undefined);
      }
    } catch {
      freeImageSpaceCooldown.set(space.baseUrl, Date.now() + 120_000);
    }
  }
  return null;
}

export async function enhanceImageTo4kWithFfmpeg(
  imageBuffer: Buffer,
  mimeType: string,
  prompt: string,
  signal?: AbortSignal
): Promise<{ images: string[]; caption: string; modelUsed: string }> {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-4k-'));
  const lowerMime = (mimeType || '').toLowerCase();
  const ext = lowerMime.includes('png')
    ? 'png'
    : lowerMime.includes('webp')
    ? 'webp'
    : lowerMime.includes('heic') || lowerMime.includes('heif')
    ? 'heic'
    : lowerMime.includes('avif')
    ? 'avif'
    : lowerMime.includes('bmp')
    ? 'bmp'
    : 'jpg';
  const rawInPath = path.join(tmpDir, `input.${ext}`);
  const normPath = path.join(tmpDir, 'normalized.png');

  try {
    await fsp.writeFile(rawInPath, imageBuffer);

    // Normalize EXIF orientation, color profiles (CMYK/DisplayP3 -> sRGB), and HEIC/AVIF/WebP formats
    let workingPath = rawInPath;
    try {
      await execFileAsync(
        'convert',
        [rawInPath, '-auto-orient', '-colorspace', 'sRGB', `PNG32:${normPath}`],
        { timeout: 20000, maxBuffer: 48 * 1024 * 1024 }
      );
      workingPath = normPath;
    } catch {
      workingPath = rawInPath;
    }

    const initialProbe = await probeImageDimensions(workingPath);
    const srcWidth = initialProbe.width;
    const srcHeight = initialProbe.height;

    // Inspect true transparency so opaque RGBA PNGs/screenshots still receive full 4K CAS/tonal studio processing
    let hasAlpha = false;
    try {
      const alphaMetrics = await inspectImageAlphaMetrics(workingPath);
      hasAlpha =
        alphaMetrics.hasAlpha && alphaMetrics.minAlpha < 0.985 && alphaMetrics.meanAlpha < 0.992;
    } catch {
      hasAlpha = /yuva|pal8|argb|abgr/i.test(initialProbe.pixFmt);
    }

    // Optional neural super-resolution pre-pass for low-res opaque photos when HF_TOKEN is configured
    let neuralTag = '';
    if (!hasAlpha && Math.max(srcWidth, srcHeight) <= 1600) {
      const normBuf = await fsp.readFile(workingPath).catch(() => imageBuffer);
      const srResult = await tryNeuralSuperResolution({
        imageBuffer: normBuf,
        srcWidth,
        srcHeight,
        signal,
      }).catch(() => null);
      if (srResult) {
        const srPath = path.join(tmpDir, 'neural_sr.png');
        await fsp.writeFile(srPath, srResult.buffer);
        workingPath = srPath;
        neuralTag = `${srResult.modelLabel}+`;
      }
    }

    const workingProbe = await probeImageDimensions(workingPath);
    const workWidth = workingProbe.width;
    const workHeight = workingProbe.height;

    const want8k = /\b8k\b/i.test(prompt);
    const want2k = /\b(2k|qhd)\b/i.test(prompt) && !/\b4k\b/i.test(prompt);
    const targetLongEdge = want8k ? 5120 : want2k ? 2560 : 3840;
    const currentLongEdge = Math.max(srcWidth, srcHeight);
    const scaleFactorFromSrc =
      currentLongEdge >= targetLongEdge ? 1 : targetLongEdge / Math.max(1, currentLongEdge);

    let targetW = Math.max(64, Math.round(srcWidth * scaleFactorFromSrc));
    let targetH = Math.max(64, Math.round(srcHeight * scaleFactorFromSrc));
    if (targetW % 2 !== 0) targetW += 1;
    if (targetH % 2 !== 0) targetH += 1;

    const workLongEdge = Math.max(workWidth, workHeight);
    const remainingScaleFactor = Math.max(targetW / Math.max(1, workWidth), targetH / Math.max(1, workHeight));

    const outExt = hasAlpha ? 'png' : 'jpg';
    const outPath = path.join(tmpDir, `enhanced_4k.${outExt}`);
    const lowLightBoost = /\b(clare|luz|escur|ilumin|noite|noturn)/i.test(prompt);
    const isCinemaGrade = /\b(cinemat|filme|dramatic|noir)/i.test(prompt);
    const isVibrantGrade = /\b(vibrant|cor|colorid|saturad|viva)/i.test(prompt);

    const toneFilter = lowLightBoost
      ? 'eq=contrast=1.07:brightness=0.05:gamma=1.15,vibrance=intensity=0.14'
      : isCinemaGrade
      ? 'eq=contrast=1.10:saturation=0.94:gamma=0.97,colorbalance=rs=-0.02:gs=0.0:bs=0.04'
      : isVibrantGrade
      ? 'vibrance=intensity=0.28,eq=contrast=1.08:gamma=0.98'
      : "curves=all='0/0 0.12/0.10 0.50/0.51 0.88/0.91 1/1',vibrance=intensity=0.14,eq=contrast=1.04:gamma=0.99";

    let midW = Math.round(workWidth * Math.min(2, remainingScaleFactor));
    let midH = Math.round(workHeight * Math.min(2, remainingScaleFactor));
    if (midW % 2 !== 0) midW += 1;
    if (midH % 2 !== 0) midH += 1;

    const scaleAndDetailChain =
      !hasAlpha && remainingScaleFactor > 2.1
        ? [
            `scale=${midW}:${midH}:flags=lanczos+accurate_rnd+full_chroma_inp`,
            'cas=strength=0.34',
            `scale=${targetW}:${targetH}:flags=lanczos+accurate_rnd+full_chroma_inp`,
            'cas=strength=0.48',
            'unsharp=5:5:0.45:3:3:0.0',
          ]
        : [
            `scale=${targetW}:${targetH}:flags=lanczos+accurate_rnd+full_chroma_inp`,
            ...(hasAlpha
              ? ['unsharp=5:5:0.75:3:3:0.0']
              : ['cas=strength=0.46', 'unsharp=5:5:0.42:3:3:0.0']),
          ];

    const denoiseFilters =
      !hasAlpha && workLongEdge < 1600
        ? ['deblock=filter=weak:block=4', 'hqdn3d=1.4:1.1:2.4:1.9']
        : ['hqdn3d=0.9:0.9:1.6:1.6'];

    const vfChain = [
      ...denoiseFilters,
      ...scaleAndDetailChain,
      toneFilter,
      ...(hasAlpha ? ['format=rgba'] : ['format=yuvj420p']),
    ].join(',');

    let enhancedWith = `${neuralTag}ffmpeg-4k-studio`;
    if (hasAlpha) {
      enhancedWith = `${neuralTag}imagemagick-4k-rgba`;
      await execFileAsync(
        'convert',
        [
          workingPath,
          '-filter',
          'LanczosSharp',
          '-resize',
          `${targetW}x${targetH}!`,
          '-channel',
          'RGB',
          '-unsharp',
          '0x1.2+0.65+0.02',
          '-modulate',
          lowLightBoost ? '108,108,100' : '101,106,100',
          '+channel',
          '-background',
          'none',
          '-alpha',
          'background',
          `PNG32:${outPath}`,
        ],
        { timeout: 55000, maxBuffer: 64 * 1024 * 1024 }
      );
    } else {
      try {
        const args = ['-y', '-i', workingPath, '-vf', vfChain, '-frames:v', '1', '-q:v', '2', outPath];
        await execFileAsync('ffmpeg', args, {
          timeout: 55000,
          maxBuffer: 48 * 1024 * 1024,
        });
      } catch {
        enhancedWith = `${neuralTag}imagemagick-4k`;
        await execFileAsync(
          'convert',
          [
            workingPath,
            '-filter',
            'LanczosSharp',
            '-resize',
            `${targetW}x${targetH}!`,
            '-enhance',
            '-unsharp',
            '0x1.4+0.7+0.02',
            '-modulate',
            lowLightBoost ? '108,108,100' : '102,106,100',
            '-quality',
            '95',
            outPath,
          ],
          { timeout: 55000, maxBuffer: 48 * 1024 * 1024 }
        );
      }
    }

    const outBuf = await fsp.readFile(outPath);
    if (outBuf.byteLength < 1024) {
      throw new Error('Falha ao gerar versão aprimorada em 4K.');
    }
    const outMime = outExt === 'png' ? 'image/png' : 'image/jpeg';
    return {
      images: [`data:${outMime};base64,${outBuf.toString('base64')}`],
      caption: `Foto aprimorada para ${targetW}×${targetH} (${want8k ? '8K' : want2k ? '2K' : '4K UHD'}) com remoção de artefatos, nitidez adaptativa (CAS), contraste cinematográfico e fidelidade original.`,
      modelUsed: `kash-4k-remaster/${enhancedWith}`,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function stylizeUploadedPhotoWithFfmpeg(
  imageBuffer: Buffer,
  mimeType: string,
  styleKey: string,
  prompt: string
): Promise<{ images: string[]; caption: string; modelUsed: string }> {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-stylize-'));
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  const inPath = path.join(tmpDir, `in.${ext}`);
  const outPath = path.join(tmpDir, 'styled.jpg');

  try {
    await fsp.writeFile(inPath, imageBuffer);
    const low = `${styleKey} ${prompt}`.toLowerCase();
    let styleVf = 'eq=contrast=1.12:saturation=1.18,cas=strength=0.38';
    let styleLabel = 'estúdio refinado';

    if (/neon|cyberpunk/.test(low)) {
      styleVf = 'eq=contrast=1.22:saturation=1.48,colorbalance=rs=0.06:gs=-0.04:bs=0.10,cas=strength=0.4';
      styleLabel = 'neon futurista';
    } else if (/cinemat|filme|noir/.test(low)) {
      styleVf = 'eq=contrast=1.16:saturation=0.88:brightness=-0.02,colorbalance=rs=-0.03:gs=0.0:bs=0.06,vignette=PI/5,cas=strength=0.35';
      styleLabel = 'cinematográfico 35mm';
    } else if (/ilustr|desenho|anime|cartoon|pintura/.test(low)) {
      styleVf = 'hqdn3d=4:4:6:6,eq=contrast=1.18:saturation=1.35,unsharp=7:7:1.2:5:5:0.0';
      styleLabel = 'ilustração artística';
    } else if (/vintage|retro|antig/.test(low)) {
      styleVf = 'eq=contrast=0.95:saturation=0.76:brightness=0.03,colorbalance=rs=0.09:gs=0.03:bs=-0.07,vignette=PI/4';
      styleLabel = 'vintage analógico';
    } else if (/3d|banner|vibrant/.test(low)) {
      styleVf = 'eq=contrast=1.18:saturation=1.32,cas=strength=0.45,unsharp=5:5:0.75:3:3:0.0';
      styleLabel = 'contraste 3D de estúdio';
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-vf',
        `scale='min(2560,iw*2)':'min(2560,ih*2)':flags=lanczos,${styleVf},format=yuvj420p`,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        outPath,
      ],
      { timeout: 35000, maxBuffer: 24 * 1024 * 1024 }
    );
    const outBuf = await fsp.readFile(outPath);
    return {
      images: [`data:image/jpeg;base64,${outBuf.toString('base64')}`],
      caption: `Foto estilizada (${styleLabel}) preservando o assunto e a composição da sua imagem original.`,
      modelUsed: 'kash-visual-stylizer/ffmpeg',
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function buildDeterministicSceneHtml(params: {
  prompt: string;
  englishPrompt: string;
  styleKey: string;
  width: number;
  height: number;
  stage?: 'opening' | 'climax';
}): string {
  const low = `${params.prompt} ${params.englishPrompt} ${params.styleKey}`.toLowerCase();
  const isWarm = /sun|fire|gold|desert|sunset|cafe|coffee|warm|sol|fogo|ouro|por do sol/.test(low);
  const isNeon = /neon|cyber|futur|tech|ai|space|galaxy|night|robo|carro|moto|gaming/.test(low);
  const isNature = /forest|ocean|sea|beach|tree|mountain|mar|praia|floresta|montanha|agua/.test(low);
  const isLogo = params.styleKey === 'logo' || /\blogo|logotipo|marca|emblema|icon/i.test(low);

  const bgA = isNeon ? '#070b18' : isWarm ? '#1b0f0a' : isNature ? '#06191e' : '#0b0f1a';
  const bgB = isNeon ? '#1e1042' : isWarm ? '#6b2718' : isNature ? '#0e4152' : '#1b2640';
  const accentA = isNeon ? '#38bdf8' : isWarm ? '#f59e0b' : isNature ? '#34d399' : '#60a5fa';
  const accentB = isNeon ? '#c084fc' : isWarm ? '#ef4444' : isNature ? '#22d3ee' : '#a78bfa';

  const words = params.prompt
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3);
  const monogram = (words[0]?.[0] || 'K').toUpperCase() + (words[1]?.[0]?.toUpperCase() || '');
  const scaleMod = params.stage === 'climax' ? 1.09 : 1;
  const cx = Math.round(params.width / 2);
  const cy = Math.round(params.height / 2);
  const rMain = Math.round(Math.min(params.width, params.height) * 0.24 * scaleMod);

  const emblemSvg = isLogo
    ? `<circle cx="${cx}" cy="${cy}" r="${rMain}" fill="url(#glowOrb)" stroke="${accentA}" stroke-width="6"/>
       <polygon points="${cx},${cy - Math.round(rMain * 0.7)} ${cx + Math.round(rMain * 0.62)},${cy + Math.round(rMain * 0.45)} ${cx - Math.round(rMain * 0.62)},${cy + Math.round(rMain * 0.45)}" fill="none" stroke="#ffffff" stroke-width="5" opacity="0.9"/>
       <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#ffffff" font-family="Liberation Sans, Arial, sans-serif" font-weight="800" font-size="${Math.round(rMain * 0.48)}">${monogram}</text>`
    : `<ellipse cx="${cx}" cy="${Math.round(params.height * 0.78)}" rx="${Math.round(params.width * 0.46)}" ry="${Math.round(params.height * 0.14)}" fill="url(#horizonFloor)" opacity="0.72"/>
       <circle cx="${cx}" cy="${Math.round(cy * 0.88)}" r="${rMain}" fill="url(#glowOrb)"/>
       <circle cx="${cx}" cy="${Math.round(cy * 0.88)}" r="${Math.round(rMain * 1.28)}" fill="none" stroke="${accentA}" stroke-width="2" opacity="0.45" stroke-dasharray="14 8"/>
       <path d="M0,${Math.round(params.height * 0.72)} Q${Math.round(params.width * 0.28)},${Math.round(params.height * 0.56)} ${cx},${Math.round(params.height * 0.69)} T${params.width},${Math.round(params.height * 0.66)} L${params.width},${params.height} L0,${params.height} Z" fill="url(#ridgeBack)" opacity="0.92"/>
       <path d="M0,${Math.round(params.height * 0.81)} Q${Math.round(params.width * 0.35)},${Math.round(params.height * 0.68)} ${Math.round(params.width * 0.68)},${Math.round(params.height * 0.80)} T${params.width},${Math.round(params.height * 0.76)} L${params.width},${params.height} L0,${params.height} Z" fill="#06080f" opacity="0.96"/>`;

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:${params.width}px;height:${params.height}px;overflow:hidden;background:${bgA};}</style></head>
<body>
<svg xmlns="http://www.w3.org/2000/svg" width="${params.width}" height="${params.height}" viewBox="0 0 ${params.width} ${params.height}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0%" stop-color="${bgA}"/>
      <stop offset="62%" stop-color="${bgB}"/>
      <stop offset="100%" stop-color="#05070c"/>
    </linearGradient>
    <radialGradient id="glowOrb" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
      <stop offset="32%" stop-color="${accentA}" stop-opacity="0.9"/>
      <stop offset="75%" stop-color="${accentB}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${accentB}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ridgeBack" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bgB}"/>
      <stop offset="100%" stop-color="#090d18"/>
    </linearGradient>
    <radialGradient id="horizonFloor" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accentA}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${accentA}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#sky)"/>
  <g opacity="0.55">
    <circle cx="${Math.round(params.width * 0.16)}" cy="${Math.round(params.height * 0.20)}" r="3" fill="#fff"/>
    <circle cx="${Math.round(params.width * 0.82)}" cy="${Math.round(params.height * 0.18)}" r="2.5" fill="#fff"/>
    <circle cx="${Math.round(params.width * 0.68)}" cy="${Math.round(params.height * 0.30)}" r="2" fill="${accentA}"/>
    <circle cx="${Math.round(params.width * 0.27)}" cy="${Math.round(params.height * 0.36)}" r="2.5" fill="${accentB}"/>
  </g>
  ${emblemSvg}
</svg>
</body>
</html>`;
}

function sanitizeComposedSceneHtml(rawHtml: string, width: number, height: number): string {
  const cleaned = rawHtml
    .replace(/^```(?:html)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<script\b[^>]*src=["']https?:\/\/[^"']*["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*href=["']https?:\/\/[^"']*["'][^>]*>/gi, '')
    .trim();
  if (!/<(svg|canvas|div|body|html)/i.test(cleaned)) {
    throw new Error('HTML visual inválido.');
  }
  if (/<!doctype|<html/i.test(cleaned)) {
    return cleaned;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:#07090f;}</style></head><body>${cleaned}</body></html>`;
}

async function renderAiDirectedVisualToPng(params: {
  prompt: string;
  englishPrompt: string;
  styleKey: string;
  width: number;
  height: number;
  stage?: 'opening' | 'climax';
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string }> {
  const chromePath = await resolveChromeHeadlessPath();
  let sceneHtml = '';
  let composedByGemini = false;

  if (process.env.GEMINI_API_KEY?.trim() && chromePath) {
    try {
      const stageNote =
        params.stage === 'climax'
          ? 'This is the CLIMAX / SECOND SHOT: shift camera perspective closer, intensify volumetric highlights, and advance motion energy.'
          : params.stage === 'opening'
          ? 'This is the OPENING SHOT: establish dramatic environment, balanced wide-to-medium focal framing, and moody depth.'
          : '';
      const composerPrompt = `You are a Principal SVG & CSS Generative Visual Artist.
Create a complete, self-contained HTML5 document (exact viewport ${params.width}x${params.height}px, zero scrollbars, ZERO external URLs/CDN/images/fonts) containing a richly detailed, layered SVG illustration (with radial/linear gradients, volumetric light beams, shadows, depth silhouettes, reflections, atmospheric particles, and clean artistic shapes) depicting:
Subject: "${params.englishPrompt}"
Style: "${params.styleKey}"
${stageNote}
Rules:
1. Output ONLY raw HTML starting with <!DOCTYPE html> and ending with </html> (no markdown fences, no commentary).
2. Body must have margin:0;overflow:hidden;width:${params.width}px;height:${params.height}px; and an SVG filling 100% of the canvas (<svg viewBox="0 0 ${params.width} ${params.height}" width="${params.width}" height="${params.height}">).
3. Use at least 18 layered SVG elements (gradients, glow filters, foreground/midground/background silhouettes, lighting rays, crisp highlights). No generic placeholder text or watermarks.`;

      const sig = composeToolSignal(params.signal, 15000);
      try {
        const resp = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: composerPrompt,
          config: { abortSignal: sig.signal },
        });
        const candidate = (resp.text || '').trim();
        if (candidate.length > 200) {
          sceneHtml = sanitizeComposedSceneHtml(candidate, params.width, params.height);
          composedByGemini = true;
        }
      } finally {
        sig.cleanup();
      }
    } catch {
      sceneHtml = '';
    }
  }

  if (!sceneHtml) {
    sceneHtml = buildDeterministicSceneHtml(params);
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-vis-'));
  const htmlPath = path.join(tmpDir, 'scene.html');
  const outPng = path.join(tmpDir, 'render.png');

  try {
    await fsp.writeFile(htmlPath, sceneHtml, 'utf8');
    if (chromePath) {
      try {
        await execFileAsync(
          chromePath,
          [
            '--no-sandbox',
            '--disable-gpu',
            '--headless',
            '--hide-scrollbars',
            `--window-size=${params.width},${params.height}`,
            `--screenshot=${outPng}`,
            `file://${htmlPath}`,
          ],
          { timeout: 15000, maxBuffer: 16 * 1024 * 1024 }
        );
        const pngBuf = await fsp.readFile(outPng);
        if (pngBuf.byteLength > 2048) {
          return {
            buffer: pngBuf,
            mimeType: 'image/png',
            modelUsed: composedByGemini
              ? 'kash-visual-director/gemini-svg-hd'
              : 'kash-visual-director/svg-hd',
          };
        }
      } catch {
        // fallback to ImageMagick raster below
      }
    }

    // Ultimate zero-dependency fallback via ImageMagick
    const isWarm = /sun|fire|gold|sunset|warm|sol|fogo/i.test(params.englishPrompt);
    const gradSpec = isWarm ? 'radial-gradient:#f59e0b-#1b0f0a' : 'radial-gradient:#1e3a8a-#050814';
    await execFileAsync(
      'convert',
      [
        '-size',
        `${params.width}x${params.height}`,
        gradSpec,
        '-quality',
        '95',
        outPng,
      ],
      { timeout: 12000 }
    );
    const fallbackBuf = await fsp.readFile(outPng);
    return {
      buffer: fallbackBuf,
      mimeType: 'image/png',
      modelUsed: 'kash-visual-director/studio-raster',
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function normalizeImageForMatting(
  tmpDir: string,
  imageBuffer: Buffer,
  mimeType: string
): Promise<{
  orientedPngPath: string;
  inferPngPath: string;
  inferBuffer: Buffer;
  width: number;
  height: number;
}> {
  const ext = mimeType.includes('png')
    ? 'png'
    : mimeType.includes('webp')
    ? 'webp'
    : mimeType.includes('gif')
    ? 'gif'
    : 'jpg';
  const rawInPath = path.join(tmpDir, `raw_in.${ext}`);
  const orientedPngPath = path.join(tmpDir, 'oriented_full.png');
  const inferPngPath = path.join(tmpDir, 'infer_input.png');

  await fsp.writeFile(rawInPath, imageBuffer);

  // Auto-orient smartphone EXIF & normalize to crisp sRGB PNG without lossy compression
  await execFileAsync(
    'convert',
    [rawInPath, '-auto-orient', '-colorspace', 'sRGB', '-alpha', 'off', '-strip', `PNG24:${orientedPngPath}`],
    { timeout: 20000, maxBuffer: 32 * 1024 * 1024 }
  );

  const { stdout } = await execFileAsync('identify', ['-format', '%w %h', orientedPngPath], {
    timeout: 8000,
  });
  const [wStr, hStr] = stdout.trim().split(/\s+/);
  const width = Math.max(8, Number.parseInt(wStr || '512', 10) || 512);
  const height = Math.max(8, Number.parseInt(hStr || '512', 10) || 512);

  // Cap inference input at 1600px on longest side for fast neural inference; final matte is mapped back to native full res
  if (Math.max(width, height) > 1600) {
    await execFileAsync(
      'convert',
      [orientedPngPath, '-filter', 'Lanczos', '-resize', '1600x1600>', `PNG24:${inferPngPath}`],
      { timeout: 15000, maxBuffer: 24 * 1024 * 1024 }
    );
  } else {
    await fsp.copyFile(orientedPngPath, inferPngPath);
  }
  const inferBuffer = await fsp.readFile(inferPngPath);
  return { orientedPngPath, inferPngPath, inferBuffer, width, height };
}

async function refineAndCompositeFullResCutout(params: {
  tmpDir: string;
  orientedPngPath: string;
  width: number;
  height: number;
  candidateBuffer: Buffer;
  candidateMimeType?: string;
  modelUsed: string;
}): Promise<{ buffer: Buffer; dataUrl: string; modelUsed: string }> {
  const cMime = (params.candidateMimeType || 'image/png').toLowerCase();
  const cExt = cMime.includes('webp') ? 'webp' : cMime.includes('jpeg') || cMime.includes('jpg') ? 'jpg' : 'png';
  const candPath = path.join(params.tmpDir, `cand_${Date.now()}.${cExt}`);
  const alphaRawPath = path.join(params.tmpDir, 'alpha_raw.png');
  const alphaRefinedPath = path.join(params.tmpDir, 'alpha_refined.png');
  const outPngPath = path.join(params.tmpDir, 'cutout_full_rgba.png');

  await fsp.writeFile(candPath, params.candidateBuffer);
  const metrics = await inspectImageAlphaMetrics(candPath);
  if (!isValidCutoutAlphaMetrics(metrics)) {
    throw new Error(`${params.modelUsed} produziu máscara alfa inválida.`);
  }

  // Extract alpha matte from neural output, scale cleanly back to native full resolution,
  // clean faint background haze (-level 2.5%,97.5%) and anti-alias edges (-blur 0x0.45)
  await execFileAsync(
    'convert',
    [
      candPath,
      '-channel',
      'A',
      '-separate',
      '+repage',
      '-filter',
      'Lanczos',
      '-resize',
      `${params.width}x${params.height}!`,
      `PNG8:${alphaRawPath}`,
    ],
    { timeout: 18000, maxBuffer: 32 * 1024 * 1024 }
  );

  await execFileAsync(
    'convert',
    [
      alphaRawPath,
      '-level',
      '2.5%,97.5%',
      '-blur',
      '0x0.45',
      '-clamp',
      alphaRefinedPath,
    ],
    { timeout: 15000, maxBuffer: 24 * 1024 * 1024 }
  );

  // Composite refined full-res matte onto native oriented RGB photo and zero RGB on transparent pixels (anti-halo!)
  await execFileAsync(
    'convert',
    [
      params.orientedPngPath,
      alphaRefinedPath,
      '-compose',
      'CopyOpacity',
      '-composite',
      '-background',
      'none',
      '-alpha',
      'background',
      `PNG32:${outPngPath}`,
    ],
    { timeout: 22000, maxBuffer: 48 * 1024 * 1024 }
  );

  const finalBuf = await fsp.readFile(outPngPath);
  if (finalBuf.byteLength < 512) {
    throw new Error('Falha ao compor PNG transparente final.');
  }
  return {
    buffer: finalBuf,
    dataUrl: `data:image/png;base64,${finalBuf.toString('base64')}`,
    modelUsed: params.modelUsed,
  };
}

async function extractSolidBackdropToAlpha(
  tmpDir: string,
  solidImageBuffer: Buffer,
  mimeType: string
): Promise<Buffer> {
  const ext = mimeType.includes('webp') ? 'webp' : mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
  const inPath = path.join(tmpDir, `gem_solid.${ext}`);
  const outPath = path.join(tmpDir, 'gem_cutout.png');
  await fsp.writeFile(inPath, solidImageBuffer);

  // If Gemini already somehow yielded valid alpha, keep it directly
  const preMetrics = await inspectImageAlphaMetrics(inPath).catch(() => null);
  if (preMetrics && isValidCutoutAlphaMetrics(preMetrics)) {
    return solidImageBuffer;
  }

  const { stdout } = await execFileAsync('identify', ['-format', '%w %h', inPath], {
    timeout: 8000,
  });
  const [wStr, hStr] = stdout.trim().split(/\s+/);
  const w = Math.max(8, Number.parseInt(wStr || '512', 10) || 512);
  const h = Math.max(8, Number.parseInt(hStr || '512', 10) || 512);
  const xMax = Math.max(1, w - 1);
  const yMax = Math.max(1, h - 1);

  const seeds: Array<[number, number]> = [
    [0, 0],
    [xMax, 0],
    [0, yMax],
    [xMax, yMax],
    [Math.floor(w * 0.25), 0],
    [Math.floor(w * 0.5), 0],
    [Math.floor(w * 0.75), 0],
    [Math.floor(w * 0.25), yMax],
    [Math.floor(w * 0.5), yMax],
    [Math.floor(w * 0.75), yMax],
    [0, Math.floor(h * 0.25)],
    [0, Math.floor(h * 0.5)],
    [0, Math.floor(h * 0.75)],
    [xMax, Math.floor(h * 0.25)],
    [xMax, Math.floor(h * 0.5)],
    [xMax, Math.floor(h * 0.75)],
  ];

  const drawArgs: string[] = [];
  for (const [sx, sy] of seeds) {
    drawArgs.push('-draw', `color ${sx},${sy} floodfill`);
  }

  await execFileAsync(
    'convert',
    [
      inPath,
      '-alpha',
      'set',
      '-fuzz',
      '12%',
      '-fill',
      'none',
      ...drawArgs,
      '-channel',
      'A',
      '-level',
      '3%,97%',
      '-blur',
      '0x0.5',
      '+channel',
      '-background',
      'none',
      '-alpha',
      'background',
      `PNG32:${outPath}`,
    ],
    { timeout: 22000, maxBuffer: 32 * 1024 * 1024 }
  );

  return fsp.readFile(outPath);
}

async function removeBackgroundWithAdaptiveImageMagick(
  tmpDir: string,
  orientedPngPath: string,
  width: number,
  height: number
): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string }> {
  const outPath = path.join(tmpDir, 'im_adaptive_cutout.png');
  const xMax = Math.max(1, width - 1);
  const yMax = Math.max(1, height - 1);

  // Measure perimeter brightness variance so gradient/textured backdrops get calibrated tolerance
  let adaptiveFuzz = 16;
  try {
    const { stdout: edgeStd } = await execFileAsync(
      'convert',
      [
        orientedPngPath,
        '(',
        '+clone',
        '-crop',
        `${width}x${Math.max(4, Math.round(height * 0.04))}+0+0`,
        '+repage',
        ')',
        '-delete',
        '0',
        '-format',
        '%[fx:standard_deviation]',
        'info:',
      ],
      { timeout: 8000 }
    );
    const stdDev = Number.parseFloat(edgeStd.trim());
    if (Number.isFinite(stdDev)) {
      adaptiveFuzz = Math.min(24, Math.max(11, Math.round(12 + stdDev * 42)));
    }
  } catch {
    adaptiveFuzz = 16;
  }

  const seeds: Array<[number, number]> = [
    [0, 0],
    [xMax, 0],
    [0, yMax],
    [xMax, yMax],
    [Math.floor(width * 0.2), 0],
    [Math.floor(width * 0.4), 0],
    [Math.floor(width * 0.6), 0],
    [Math.floor(width * 0.8), 0],
    [Math.floor(width * 0.2), yMax],
    [Math.floor(width * 0.4), yMax],
    [Math.floor(width * 0.6), yMax],
    [Math.floor(width * 0.8), yMax],
    [0, Math.floor(height * 0.25)],
    [0, Math.floor(height * 0.5)],
    [0, Math.floor(height * 0.75)],
    [xMax, Math.floor(height * 0.25)],
    [xMax, Math.floor(height * 0.5)],
    [xMax, Math.floor(height * 0.75)],
  ];

  const drawArgs: string[] = [];
  for (const [sx, sy] of seeds) {
    drawArgs.push('-draw', `color ${sx},${sy} floodfill`);
  }

  await execFileAsync(
    'convert',
    [
      orientedPngPath,
      '-alpha',
      'set',
      '-fuzz',
      `${adaptiveFuzz}%`,
      '-fill',
      'none',
      ...drawArgs,
      '-channel',
      'A',
      '-level',
      '2%,98%',
      '-blur',
      '0x0.5',
      '+channel',
      '-background',
      'none',
      '-alpha',
      'background',
      `PNG32:${outPath}`,
    ],
    { timeout: 25000, maxBuffer: 32 * 1024 * 1024 }
  );

  const outBuf = await fsp.readFile(outPath);
  if (outBuf.byteLength < 512) {
    throw new Error('Recorte adaptativo gerou arquivo inválido.');
  }
  return {
    buffer: outBuf,
    mimeType: 'image/png',
    modelUsed: 'kash-alpha-adaptive',
  };
}

type NormalizedCutoutBox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000

interface PixelRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface SelectiveSubjectPlan {
  sceneType: 'single_subject' | 'hero_with_crowd' | 'cohesive_group' | 'explicit_selection';
  shouldIsolateSubset: boolean;
  keepLabel: string;
  keepBoxes: NormalizedCutoutBox[];
  excludeBoxes: NormalizedCutoutBox[];
}

function sanitizeNormalizedCutoutBoxes(raw: unknown): NormalizedCutoutBox[] {
  if (!Array.isArray(raw)) return [];
  const valid: NormalizedCutoutBox[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 4) continue;
    const nums = item.slice(0, 4).map((v) => Number(v));
    if (nums.some((n) => !Number.isFinite(n))) continue;
    const ymin = Math.max(0, Math.min(990, Math.round(Math.min(nums[0], nums[2]))));
    const ymax = Math.max(ymin + 15, Math.min(1000, Math.round(Math.max(nums[0], nums[2]))));
    const xmin = Math.max(0, Math.min(990, Math.round(Math.min(nums[1], nums[3]))));
    const xmax = Math.max(xmin + 15, Math.min(1000, Math.round(Math.max(nums[1], nums[3]))));
    if (ymax - ymin >= 20 && xmax - xmin >= 20) {
      valid.push([ymin, xmin, ymax, xmax]);
    }
  }
  return valid.slice(0, 12);
}

function buildDeterministicDirectionalPlan(prompt?: string): SelectiveSubjectPlan | null {
  const low = (prompt || '').trim().toLowerCase();
  if (!low) return null;

  // Avoid firing on negative-exclusion phrasing ("menos o da esquerda") where AI understanding is needed
  if (/\b(menos|exceto|tirando|excluindo|sem\s+(?:o|a)\s+(?:pessoa|cara|homem|mulher)\s+d[ao])\b/i.test(low)) {
    return null;
  }

  if (/\b(da\s+esquerda|na\s+esquerda|[àa]\s+esquerda)\b/i.test(low)) {
    return {
      sceneType: 'explicit_selection',
      shouldIsolateSubset: true,
      keepLabel: 'sujeito da esquerda',
      keepBoxes: [[0, 0, 1000, 520]],
      excludeBoxes: [[0, 520, 1000, 1000]],
    };
  }
  if (/\b(da\s+direita|na\s+direita|[àa]\s+direita)\b/i.test(low)) {
    return {
      sceneType: 'explicit_selection',
      shouldIsolateSubset: true,
      keepLabel: 'sujeito da direita',
      keepBoxes: [[0, 480, 1000, 1000]],
      excludeBoxes: [[0, 0, 1000, 480]],
    };
  }
  if (/\b(do\s+meio|no\s+meio|do\s+centro|no\s+centro|central)\b/i.test(low)) {
    return {
      sceneType: 'explicit_selection',
      shouldIsolateSubset: true,
      keepLabel: 'sujeito do centro',
      keepBoxes: [[0, 240, 1000, 760]],
      excludeBoxes: [
        [0, 0, 1000, 240],
        [0, 760, 1000, 1000],
      ],
    };
  }
  return null;
}

async function locateSelectiveCutoutSubjects(params: {
  tmpDir: string;
  orientedPngPath: string;
  prompt?: string;
  signal?: AbortSignal;
}): Promise<SelectiveSubjectPlan | null> {
  const userPrompt = (params.prompt || '').trim();
  const explicitSelective = hasSelectiveSubjectInstruction(userPrompt);

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return buildDeterministicDirectionalPlan(userPrompt);
  }

  // Create compact JPEG probe for low-latency ~1s multimodal bounding-box grounding
  const visionProbePath = path.join(params.tmpDir, 'vision_probe.jpg');
  let probeB64 = '';
  try {
    await execFileAsync(
      'convert',
      [params.orientedPngPath, '-resize', '1024x1024>', '-quality', '88', visionProbePath],
      { timeout: 10000, maxBuffer: 16 * 1024 * 1024 }
    );
    probeB64 = (await fsp.readFile(visionProbePath)).toString('base64');
  } catch {
    return buildDeterministicDirectionalPlan(userPrompt);
  }
  if (!probeB64) {
    return buildDeterministicDirectionalPlan(userPrompt);
  }

  const visionInstruction = [
    'You are an expert computer-vision segmentation planner for studio background removal.',
    `User request: "${userPrompt || 'remover fundo com recorte transparente'}"`,
    `Has explicit selective target clue in user request: ${explicitSelective ? 'YES' : 'NO'}`,
    '',
    'Analyze ALL distinct people / foreground subjects visible in the image and decide which subject(s) must be KEPT vs EXCLUDED from the cutout:',
    '1. If the user explicitly names, describes, points out, or asks to keep ONLY a specific person/object (e.g. "deixa só o cara de camisa azul", "só a pessoa da direita", "apenas a mulher no centro", "deixa só eu") OR asks to remove surrounding crowd / another specific person ("tira o fundo e remove a pessoa da esquerda", "tira a multidão em volta"):',
    '   - Set sceneType = "explicit_selection" and shouldIsolateSubset = true.',
    '   - CRITICAL FULL-BODY RULE: When keeping a person described by clothing or trait (e.g. "pessoa de azul", "homem de boné"), keepBoxes MUST cover their ENTIRE visible body from top of hair/hat all the way down to their pants, legs, and shoes — NEVER stop at the waist or shirt!',
    '   - Put the bounding box(es) of ALL unwanted people/bystanders in excludeBoxes.',
    '   - Pay careful attention to negative phrasing: "tira o fundo e remove X" means X goes into excludeBoxes and the remaining main subject(s) go into keepBoxes!',
    '2. If the user gave a generic background-removal command (NO specific person named) AND the image clearly shows ONE dominant foreground hero person/subject surrounded by incidental distant passersby / crowd / strangers:',
    '   - Set sceneType = "hero_with_crowd" and shouldIsolateSubset = true.',
    '   - Put ONLY the main hero subject in keepBoxes and put the incidental crowd/passersby in excludeBoxes.',
    '3. If the user gave a generic command AND 2+ people are posing equally together as a cohesive couple/family/friends portrait (no unwanted crowd):',
    '   - Set sceneType = "cohesive_group", shouldIsolateSubset = false, keepBoxes = [], excludeBoxes = [].',
    '4. If there is only 1 main subject:',
    '   - Set sceneType = "single_subject", shouldIsolateSubset = false, keepBoxes = [], excludeBoxes = [].',
    '',
    'Coordinates MUST be normalized [ymin, xmin, ymax, xmax] integers from 0 to 1000.',
    'keepLabel MUST be a concise Portuguese phrase naming what was kept (e.g. "pessoa de camisa azul à direita"), or empty string if single_subject/cohesive_group.',
  ].join('\n');

  const modelCandidates: Array<{ model: string; thinking?: ThinkingLevel; timeoutMs: number }> = [
    { model: 'gemini-3.5-flash-lite', timeoutMs: 8000 },
    { model: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW, timeoutMs: 7000 },
  ];

  for (const candidate of modelCandidates) {
    if (params.signal?.aborted) break;
    const sig = composeToolSignal(params.signal, candidate.timeoutMs);
    try {
      const response = await ai.models.generateContent({
        model: candidate.model,
        contents: [
          { inlineData: { mimeType: 'image/jpeg', data: probeB64 } },
          { text: visionInstruction },
        ],
        config: {
          ...(candidate.thinking ? { thinkingConfig: { thinkingLevel: candidate.thinking } } : {}),
          temperature: 0.1,
          abortSignal: sig.signal,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sceneType: {
                type: Type.STRING,
                enum: ['single_subject', 'hero_with_crowd', 'cohesive_group', 'explicit_selection'],
              },
              shouldIsolateSubset: { type: Type.BOOLEAN },
              keepLabel: { type: Type.STRING },
              keepBoxes: {
                type: Type.ARRAY,
                items: { type: Type.ARRAY, items: { type: Type.NUMBER } },
              },
              excludeBoxes: {
                type: Type.ARRAY,
                items: { type: Type.ARRAY, items: { type: Type.NUMBER } },
              },
            },
            required: ['sceneType', 'shouldIsolateSubset', 'keepLabel', 'keepBoxes', 'excludeBoxes'],
          },
        },
      });
      const rawText = (response.text || '').trim();
      if (!rawText) continue;
      const parsed = JSON.parse(rawText) as {
        sceneType?: SelectiveSubjectPlan['sceneType'];
        shouldIsolateSubset?: boolean;
        keepLabel?: string;
        keepBoxes?: unknown;
        excludeBoxes?: unknown;
      };
      const keepBoxes = sanitizeNormalizedCutoutBoxes(parsed.keepBoxes);
      const excludeBoxes = sanitizeNormalizedCutoutBoxes(parsed.excludeBoxes);
      const sceneType: SelectiveSubjectPlan['sceneType'] =
        parsed.sceneType === 'explicit_selection' ||
        parsed.sceneType === 'hero_with_crowd' ||
        parsed.sceneType === 'cohesive_group'
          ? parsed.sceneType
          : 'single_subject';

      const shouldIsolate =
        keepBoxes.length > 0 &&
        (Boolean(parsed.shouldIsolateSubset) ||
          (explicitSelective && excludeBoxes.length > 0) ||
          sceneType === 'explicit_selection' ||
          (sceneType === 'hero_with_crowd' && excludeBoxes.length > 0));

      return {
        sceneType,
        shouldIsolateSubset: shouldIsolate,
        keepLabel: String(parsed.keepLabel || '').trim().slice(0, 80),
        keepBoxes,
        excludeBoxes,
      };
    } catch {
      // try next vision candidate
    } finally {
      sig.cleanup();
    }
  }

  return buildDeterministicDirectionalPlan(userPrompt);
}

function normBoxToPixelRect(box: NormalizedCutoutBox, width: number, height: number): PixelRect {
  const y1 = Math.max(0, Math.min(height - 2, Math.floor((box[0] / 1000) * height)));
  const x1 = Math.max(0, Math.min(width - 2, Math.floor((box[1] / 1000) * width)));
  const y2 = Math.max(y1 + 2, Math.min(height, Math.ceil((box[2] / 1000) * height)));
  const x2 = Math.max(x1 + 2, Math.min(width, Math.ceil((box[3] / 1000) * width)));
  return { x1, y1, x2, y2 };
}

function distSqToRect(x: number, y: number, r: PixelRect): number {
  const dx = x < r.x1 ? r.x1 - x : x >= r.x2 ? x - (r.x2 - 1) : 0;
  const dy = y < r.y1 ? r.y1 - y : y >= r.y2 ? y - (r.y2 - 1) : 0;
  return dx * dx + dy * dy;
}

function computeSelectiveRoi(
  width: number,
  height: number,
  keepBoxes: NormalizedCutoutBox[],
  excludeBoxes: NormalizedCutoutBox[]
): {
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  keepRectsFull: PixelRect[];
  excludeRectsFull: PixelRect[];
} {
  const keepRectsFull = keepBoxes.map((b) => normBoxToPixelRect(b, width, height));
  const excludeRectsFull = excludeBoxes.map((b) => normBoxToPixelRect(b, width, height));

  let ux1 = width;
  let uy1 = height;
  let ux2 = 0;
  let uy2 = 0;
  for (const r of keepRectsFull) {
    ux1 = Math.min(ux1, r.x1);
    uy1 = Math.min(uy1, r.y1);
    ux2 = Math.max(ux2, r.x2);
    uy2 = Math.max(uy2, r.y2);
  }
  const uw = Math.max(8, ux2 - ux1);
  const uh = Math.max(8, uy2 - uy1);

  let padL = Math.max(24, Math.round(uw * 0.14));
  let padR = Math.max(24, Math.round(uw * 0.14));
  let padT = Math.max(24, Math.round(uh * 0.12));
  let padB = Math.max(24, Math.round(uh * 0.24));

  for (const ex of excludeRectsFull) {
    const vOverlap = ex.y2 > uy1 - uh * 0.1 && ex.y1 < uy2 + uh * 0.1;
    const hOverlap = ex.x2 > ux1 - uw * 0.1 && ex.x1 < ux2 + uw * 0.1;

    if (vOverlap && ex.x2 <= ux1 + uw * 0.25) {
      const gap = Math.max(0, ux1 - ex.x2);
      padL = Math.min(padL, Math.max(Math.round(uw * 0.03), Math.round(gap * 0.55)));
    }
    if (vOverlap && ex.x1 >= ux2 - uw * 0.25) {
      const gap = Math.max(0, ex.x1 - ux2);
      padR = Math.min(padR, Math.max(Math.round(uw * 0.03), Math.round(gap * 0.55)));
    }
    if (hOverlap && ex.y2 <= uy1 + uh * 0.25) {
      const gap = Math.max(0, uy1 - ex.y2);
      padT = Math.min(padT, Math.max(Math.round(uh * 0.03), Math.round(gap * 0.55)));
    }
    if (hOverlap && ex.y1 >= uy2 - uh * 0.25) {
      const gap = Math.max(0, ex.y1 - uy2);
      padB = Math.min(padB, Math.max(Math.round(uh * 0.03), Math.round(gap * 0.55)));
    }
  }

  const rx = Math.max(0, ux1 - padL);
  const ry = Math.max(0, uy1 - padT);
  const rx2 = Math.min(width, ux2 + padR);
  const ry2 = Math.min(height, uy2 + padB);
  const rw = Math.max(16, rx2 - rx);
  const rh = Math.max(16, ry2 - ry);

  return { rx, ry, rw, rh, keepRectsFull, excludeRectsFull };
}

async function applySelectiveExclusionToRoiAlpha(params: {
  tmpDir: string;
  alphaRoiPath: string;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  keepRectsFull: PixelRect[];
  excludeRectsFull: PixelRect[];
}): Promise<string> {
  const { rw, rh, rx, ry } = params;
  const maxGridSide = 720;
  const scale = Math.min(1, maxGridSide / Math.max(rw, rh));
  const gw = Math.max(16, Math.round(rw * scale));
  const gh = Math.max(16, Math.round(rh * scale));

  // Read downsampled ROI alpha to single-channel raw 8-bit grayscale for fast 2D connected-components BFS
  const { stdout: rawGrayBuf } = await execFileAsync(
    'convert',
    [params.alphaRoiPath, '-resize', `${gw}x${gh}!`, '-depth', '8', 'GRAY:-'],
    { encoding: 'buffer', timeout: 15000, maxBuffer: 8 * 1024 * 1024 }
  );
  const alphaGrid = new Uint8Array(rawGrayBuf.buffer, rawGrayBuf.byteOffset, Math.min(gw * gh, rawGrayBuf.byteLength));
  if (alphaGrid.length < gw * gh) {
    return params.alphaRoiPath;
  }

  const toGridRect = (r: PixelRect, padPx = 0): PixelRect | null => {
    const gx1 = Math.max(0, Math.min(gw, Math.floor((r.x1 - rx) * scale - padPx)));
    const gy1 = Math.max(0, Math.min(gh, Math.floor((r.y1 - ry) * scale - padPx)));
    const gx2 = Math.max(0, Math.min(gw, Math.ceil((r.x2 - rx) * scale + padPx)));
    const gy2 = Math.max(0, Math.min(gh, Math.ceil((r.y2 - ry) * scale + padPx)));
    if (gx2 <= gx1 || gy2 <= gy1) return null;
    return { x1: gx1, y1: gy1, x2: gx2, y2: gy2 };
  };

  const keepGridRects = params.keepRectsFull
    .map((r) => toGridRect(r, Math.max(2, Math.round(Math.min(gw, gh) * 0.015))))
    .filter((r): r is PixelRect => r !== null);
  const exclGridRects = params.excludeRectsFull
    .map((r) => toGridRect(r, 0))
    .filter((r): r is PixelRect => r !== null);

  if (keepGridRects.length === 0) {
    return params.alphaRoiPath;
  }

  // Build spatial maps
  const totalPx = gw * gh;
  const isKeep = new Uint8Array(totalPx);
  const isExcl = new Uint8Array(totalPx);

  for (const kr of keepGridRects) {
    for (let y = kr.y1; y < kr.y2; y++) {
      const row = y * gw;
      for (let x = kr.x1; x < kr.x2; x++) {
        isKeep[row + x] = 1;
      }
    }
  }
  for (const er of exclGridRects) {
    for (let y = er.y1; y < er.y2; y++) {
      const row = y * gw;
      for (let x = er.x1; x < er.x2; x++) {
        if (!isKeep[row + x]) {
          isExcl[row + x] = 1;
        }
      }
    }
  }

  // 8-connected components BFS across foreground alpha islands (alpha >= 52)
  const visited = new Uint8Array(totalPx);
  const keepMask = new Uint8Array(totalPx);
  const queue = new Int32Array(totalPx);
  let keptTotalPixels = 0;

  const minKeepIslandPx = Math.max(12, Math.round(totalPx * 0.00015));
  const tinyWispMaxArea = Math.max(60, Math.round(totalPx * 0.008));

  for (let i = 0; i < totalPx; i++) {
    if (visited[i] || alphaGrid[i] < 52) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let keepHits = 0;
    let exclHits = 0;
    let minD2 = Number.POSITIVE_INFINITY;

    while (head < tail) {
      const idx = queue[head++];
      if (isKeep[idx]) keepHits++;
      if (isExcl[idx]) exclHits++;

      const px = idx % gw;
      const py = (idx - px) / gw;
      if (keepHits === 0) {
        for (const kr of keepGridRects) {
          const d2 = distSqToRect(px, py, kr);
          if (d2 < minD2) minD2 = d2;
        }
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = py + dy;
        if (ny < 0 || ny >= gh) continue;
        const nRow = ny * gw;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = px + dx;
          if (nx < 0 || nx >= gw) continue;
          const nIdx = nRow + nx;
          if (!visited[nIdx] && alphaGrid[nIdx] >= 52) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    const area = tail;
    const isKeepIsland =
      (keepHits >= minKeepIslandPx && (keepHits >= exclHits * 0.45 || keepHits >= area * 0.25)) ||
      (keepHits > 0 && area < minKeepIslandPx && exclHits === 0) ||
      (exclHits === 0 && area <= tinyWispMaxArea && minD2 <= 196);

    if (isKeepIsland) {
      keptTotalPixels += area;
      for (let k = 0; k < tail; k++) {
        keepMask[queue[k]] = 255;
      }
    }
  }

  // Gate matrix (0..255): combine connected-component keep mask + smooth feathered exclusion for overlapping adjacent subjects
  const gateGrid = new Uint8Array(totalPx);
  const rampPx = Math.max(6, Math.round(Math.min(gw, gh) * 0.032));
  const rampSq = rampPx * rampPx;
  const fallbackKeepOnly = keptTotalPixels < Math.max(24, totalPx * 0.002);

  for (let y = 0; y < gh; y++) {
    const row = y * gw;
    for (let x = 0; x < gw; x++) {
      const idx = row + x;
      let ccVal = 255;
      if (!fallbackKeepOnly && keepMask[idx] === 0) {
        // Allow small 2px halo around kept foreground so soft hair/clothing edges remain silky
        let nearKeep = false;
        for (let dy = -2; dy <= 2 && !nearKeep; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= gh) continue;
          const nRow = ny * gw;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx >= 0 && nx < gw && keepMask[nRow + nx] === 255) {
              nearKeep = true;
              break;
            }
          }
        }
        ccVal = nearKeep ? 255 : 0;
      }

      if (ccVal === 0) {
        gateGrid[idx] = 0;
        continue;
      }

      // If pixel lies inside an excludeRect (strictly outside keepRects), softly attenuate overlapping neighbor arm/torso
      if (isExcl[idx]) {
        let minD2ToKeep = Number.POSITIVE_INFINITY;
        for (const kr of keepGridRects) {
          const d2 = distSqToRect(x, y, kr);
          if (d2 < minD2ToKeep) minD2ToKeep = d2;
        }
        if (minD2ToKeep >= rampSq) {
          gateGrid[idx] = 0;
        } else {
          const t = 1 - Math.sqrt(minD2ToKeep) / rampPx;
          // Smoothstep attenuation inside exclude border
          const smooth = t * t * (3 - 2 * t);
          gateGrid[idx] = Math.max(0, Math.min(255, Math.round(smooth * 255)));
        }
      } else {
        gateGrid[idx] = 255;
      }
    }
  }

  const gatePgmPath = path.join(params.tmpDir, 'roi_gate.pgm');
  const gatedAlphaOutPath = path.join(params.tmpDir, 'alpha_roi_gated.png');
  const pgmHeader = Buffer.from(`P5\n${gw} ${gh}\n255\n`, 'ascii');
  await fsp.writeFile(gatePgmPath, Buffer.concat([pgmHeader, Buffer.from(gateGrid)]));

  await execFileAsync(
    'convert',
    [
      params.alphaRoiPath,
      '(',
      gatePgmPath,
      '-filter',
      'Lanczos',
      '-resize',
      `${rw}x${rh}!`,
      '-blur',
      '0x0.6',
      ')',
      '-compose',
      'Multiply',
      '-composite',
      `PNG8:${gatedAlphaOutPath}`,
    ],
    { timeout: 18000, maxBuffer: 32 * 1024 * 1024 }
  );

  return gatedAlphaOutPath;
}

export async function removeBackgroundFromBuffer(params: {
  imageBuffer: Buffer;
  mimeType: string;
  enhance4k?: boolean;
  prompt?: string;
  tryGeminiCutout?: () => Promise<{ images: string[]; caption: string; modelUsed: string } | null>;
  signal?: AbortSignal;
}): Promise<{ images: string[]; caption: string; modelUsed: string }> {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-rmbg-'));
  try {
    const prep = await normalizeImageForMatting(tmpDir, params.imageBuffer, params.mimeType);

    // Step 0: AI Vision Crowd & Selective Subject Localization (ChatGPT + Gemini level multi-person isolation)
    const subjectPlan = await locateSelectiveCutoutSubjects({
      tmpDir,
      orientedPngPath: prep.orientedPngPath,
      prompt: params.prompt,
      signal: params.signal,
    }).catch(() => null);

    let refinedCutout: { buffer: Buffer; dataUrl: string; modelUsed: string } | null = null;
    let isolatedLabel = '';

    const runNeuralCascade = async (targetBuffer: Buffer, targetPngPath: string) => {
      const tryRemoteSpace = async (space: {
        baseUrl: string;
        endpoint: string;
        modelLabel: string;
      }) => {
        return callGradioBackgroundRemovalSpace({
          baseUrl: space.baseUrl,
          endpoint: space.endpoint,
          imageBuffer: targetBuffer,
          mimeType: 'image/png',
          modelLabel: space.modelLabel,
          signal: params.signal,
        });
      };

      // Tier 1: BRIA RMBG-2.0, Tier 2: BiRefNet, Tier 3: BRIA RMBG-1.4
      const neuralSpaces = [
        {
          baseUrl: 'https://briaai-bria-rmbg-2-0.hf.space',
          endpoint: '/image',
          modelLabel: 'bria-rmbg-2.0',
        },
        {
          baseUrl: 'https://not-lain-background-removal.hf.space',
          endpoint: '/image',
          modelLabel: 'birefnet-cutout',
        },
        {
          baseUrl: 'https://briaai-bria-rmbg-1-4.hf.space',
          endpoint: '/run',
          modelLabel: 'bria-rmbg-1.4',
        },
      ];
      for (const space of neuralSpaces) {
        try {
          return await tryRemoteSpace(space);
        } catch {
          // continue
        }
      }

      // Tier 4: Gemini Studio Isolation + alpha extraction (only on full frame if no ROI crop)
      if (params.tryGeminiCutout && targetPngPath === prep.orientedPngPath) {
        try {
          const gem = await params.tryGeminiCutout();
          if (gem && gem.images[0]) {
            const b64 = stripBase64DataPrefix(gem.images[0]);
            const mimeMatch = gem.images[0].match(/^data:([^;,]+);base64,/i);
            const gemBuf = Buffer.from(b64, 'base64');
            const extractedAlphaBuf = await extractSolidBackdropToAlpha(
              tmpDir,
              gemBuf,
              mimeMatch?.[1] || 'image/png'
            );
            return {
              buffer: extractedAlphaBuf,
              mimeType: 'image/png',
              modelUsed: `${gem.modelUsed}+alpha-matte`,
            };
          }
        } catch {
          // continue
        }
      }

      // Tier 5: Upgraded 18-point adaptive perimeter ImageMagick matte fallback
      const { stdout: dimOut } = await execFileAsync('identify', ['-format', '%w %h', targetPngPath], {
        timeout: 8000,
      });
      const [dw, dh] = dimOut.trim().split(/\s+/).map((n) => Number.parseInt(n, 10) || 512);
      return removeBackgroundWithAdaptiveImageMagick(tmpDir, targetPngPath, dw, dh);
    };

    // Selective ROI Pipeline when crowded / multi-person target isolation is active
    if (subjectPlan && subjectPlan.shouldIsolateSubset && subjectPlan.keepBoxes.length > 0) {
      const roi = computeSelectiveRoi(
        prep.width,
        prep.height,
        subjectPlan.keepBoxes,
        subjectPlan.excludeBoxes
      );
      const narrowsFrame =
        roi.rw < prep.width * 0.94 ||
        roi.rh < prep.height * 0.94 ||
        roi.excludeRectsFull.length > 0;

      if (narrowsFrame) {
        try {
          const roiFullPath = path.join(tmpDir, 'roi_full.png');
          const roiInferPath = path.join(tmpDir, 'roi_infer.png');
          await execFileAsync(
            'convert',
            [
              prep.orientedPngPath,
              '-crop',
              `${roi.rw}x${roi.rh}+${roi.rx}+${roi.ry}`,
              '+repage',
              `PNG24:${roiFullPath}`,
            ],
            { timeout: 15000, maxBuffer: 32 * 1024 * 1024 }
          );
          if (Math.max(roi.rw, roi.rh) > 1600) {
            await execFileAsync(
              'convert',
              [roiFullPath, '-filter', 'Lanczos', '-resize', '1600x1600>', `PNG24:${roiInferPath}`],
              { timeout: 15000, maxBuffer: 24 * 1024 * 1024 }
            );
          } else {
            await fsp.copyFile(roiFullPath, roiInferPath);
          }

          const roiInferBuf = await fsp.readFile(roiInferPath);
          const roiRawCutout = await runNeuralCascade(roiInferBuf, roiFullPath);

          const roiCandPath = path.join(tmpDir, 'roi_cand.png');
          const roiAlphaRawPath = path.join(tmpDir, 'alpha_roi_raw.png');
          await fsp.writeFile(roiCandPath, roiRawCutout.buffer);

          const roiMetrics = await inspectImageAlphaMetrics(roiCandPath);
          if (!isValidCutoutAlphaMetrics(roiMetrics)) {
            throw new Error('Recorte neural ROI sem máscara alfa válida.');
          }

          await execFileAsync(
            'convert',
            [
              roiCandPath,
              '-channel',
              'A',
              '-separate',
              '+repage',
              '-filter',
              'Lanczos',
              '-resize',
              `${roi.rw}x${roi.rh}!`,
              `PNG8:${roiAlphaRawPath}`,
            ],
            { timeout: 18000, maxBuffer: 32 * 1024 * 1024 }
          );

          // Apply 2D connected-components + feathered spatial exclusion against unwanted crowd/bystanders
          const gatedRoiAlphaPath = await applySelectiveExclusionToRoiAlpha({
            tmpDir,
            alphaRoiPath: roiAlphaRawPath,
            rx: roi.rx,
            ry: roi.ry,
            rw: roi.rw,
            rh: roi.rh,
            keepRectsFull: roi.keepRectsFull,
            excludeRectsFull: roi.excludeRectsFull,
          });

          // Map refined ROI alpha back onto full-resolution transparent canvas and anti-halo composite
          const fullAlphaPath = path.join(tmpDir, 'alpha_full_selective.png');
          const outSelectivePath = path.join(tmpDir, 'cutout_selective_rgba.png');
          await execFileAsync(
            'convert',
            [
              '-size',
              `${prep.width}x${prep.height}`,
              'xc:black',
              gatedRoiAlphaPath,
              '-geometry',
              `+${roi.rx}+${roi.ry}`,
              '-compose',
              'Over',
              '-composite',
              '-level',
              '2.5%,97.5%',
              '-blur',
              '0x0.4',
              '-clamp',
              `PNG8:${fullAlphaPath}`,
            ],
            { timeout: 18000, maxBuffer: 32 * 1024 * 1024 }
          );

          await execFileAsync(
            'convert',
            [
              prep.orientedPngPath,
              fullAlphaPath,
              '-compose',
              'CopyOpacity',
              '-composite',
              '-background',
              'none',
              '-alpha',
              'background',
              `PNG32:${outSelectivePath}`,
            ],
            { timeout: 22000, maxBuffer: 48 * 1024 * 1024 }
          );

          const finalMetrics = await inspectImageAlphaMetrics(outSelectivePath);
          if (
            finalMetrics.hasAlpha &&
            finalMetrics.minAlpha <= 0.15 &&
            finalMetrics.maxAlpha >= 0.85 &&
            finalMetrics.meanAlpha >= 0.003
          ) {
            const finalBuf = await fsp.readFile(outSelectivePath);
            refinedCutout = {
              buffer: finalBuf,
              dataUrl: `data:image/png;base64,${finalBuf.toString('base64')}`,
              modelUsed: `${roiRawCutout.modelUsed}+selective-focus`,
            };
            isolatedLabel = subjectPlan.keepLabel || 'sujeito selecionado';
          }
        } catch {
          refinedCutout = null;
        }
      }
    }

    // Standard full-frame high-precision neural matting fallback or single-subject/group pipeline
    if (!refinedCutout) {
      const rawCutout = await runNeuralCascade(prep.inferBuffer, prep.orientedPngPath);
      if (rawCutout.modelUsed === 'kash-alpha-adaptive') {
        refinedCutout = {
          buffer: rawCutout.buffer,
          dataUrl: `data:image/png;base64,${rawCutout.buffer.toString('base64')}`,
          modelUsed: rawCutout.modelUsed,
        };
      } else {
        refinedCutout = await refineAndCompositeFullResCutout({
          tmpDir,
          orientedPngPath: prep.orientedPngPath,
          width: prep.width,
          height: prep.height,
          candidateBuffer: rawCutout.buffer,
          candidateMimeType: rawCutout.mimeType,
          modelUsed: rawCutout.modelUsed,
        });
      }
    }

    // If user also requested 4K enhancement (e.g. "aprimora e tira o fundo"), upscale the transparent RGBA cutout cleanly
    if (params.enhance4k) {
      try {
        const enhancedCutout = await enhanceImageTo4kWithFfmpeg(
          refinedCutout.buffer,
          'image/png',
          params.prompt || 'aprimorar recorte transparente em 4K'
        );
        if (enhancedCutout.images[0]) {
          return {
            images: enhancedCutout.images,
            caption: isolatedLabel
              ? `Fundo removido isolando apenas **${isolatedLabel}** e imagem aprimorada em 4K com transparência real (PNG RGBA).`
              : `Fundo removido com recorte neural de alta precisão e imagem aprimorada em 4K com transparência real (PNG RGBA).`,
            modelUsed: `${refinedCutout.modelUsed}+4k`,
          };
        }
      } catch {
        // Return crisp native full-resolution PNG cutout if 4K post-pass fails
      }
    }

    return {
      images: [refinedCutout.dataUrl],
      caption: isolatedLabel
        ? `Fundo e pessoas ao redor removidos isolando apenas **${isolatedLabel}**, com recorte neural de alta precisão, bordas suaves anti-halo e transparência real (PNG RGBA).`
        : 'Fundo removido com recorte neural de alta precisão, bordas suaves anti-halo e transparência real (PNG RGBA) preservando a resolução original da foto.',
      modelUsed: refinedCutout.modelUsed,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function generateUniversalImage(params: {
  prompt: string;
  originalUserMessage?: string;
  style?: string;
  aspectRatio?: string;
  quality?: 'padrao' | 'alta';
  model?: string;
  useUploadedImage?: boolean;
  attachments?: MessageAttachment[];
  signal?: AbortSignal;
}): Promise<{ images: string[]; caption: string; modelUsed: string }> {
  const styleInstructionsPt: Record<string, string> = {
    logo: 'Crie um logotipo vetorial limpo, profissional, minimalista, com formas geométricas equilibradas e alto contraste sobre fundo limpo.',
    ilustracao: 'Crie uma ilustração digital artística rica em detalhes, composição harmoniosa, traços refinados e acabamento editorial.',
    realista: 'Crie uma fotografia fotorrealista de alta definição, iluminação natural cinematográfica, texturas nítidas e profundidade de campo realista.',
    banner: 'Crie um banner/arte visual promocional moderno com enquadramento amplo, hierarquia visual clara e acabamento profissional.',
    '3d': 'Crie uma renderização 3D estilizada de altíssima qualidade, iluminação global de estúdio, materiais PBR realistas e acabamento octane render.',
    cinematografico: 'Crie uma cena cinematográfica anamórfica com iluminação dramática, color grading de cinema, atmosfera imersiva e ultra nitidez.',
    remover_fundo: 'Edite a imagem enviada isolando perfeitamente o objeto ou pessoa principal sobre um fundo branco puro sólido #FFFFFF completamente liso e uniforme, sem sombras no fundo.',
    aprimorar_4k: 'Aprimore a foto enviada para resolução 4K UHD preservando 100% da identidade, composição, cores naturais e detalhes nítidos sem distorção.',
    variacao: 'Crie uma variação criativa da imagem enviada preservando a identidade visual, composição central e assunto principal, mas explorando nova iluminação ou estilo refinado.',
  };

  const styleEnhancersEn: Record<string, string> = {
    logo: 'minimalist modern vector logo design, clean geometric emblem, sharp edges, centered on pure solid background, studio brand identity',
    ilustracao: 'detailed digital illustration, editorial art direction, vibrant balanced color palette, clean composition, crisp linework',
    realista: 'ultra-realistic editorial photography, shot on 35mm f/1.8 lens, natural volumetric lighting, authentic textures, sharp focus',
    banner: 'modern sleek promotional hero graphic composition, clean negative space, high-contrast studio lighting, crisp visual hierarchy',
    '3d': 'high-end 3D studio render, physically based rendering materials, soft rim lighting, clean depth of field, octane quality',
    cinematografico: 'cinematic anamorphic still frame, dramatic moody lighting, rich film color grading, atmospheric depth, ultra sharp',
    remover_fundo: 'isolated subject on pure clean transparent background, studio cutout, zero background clutter',
    aprimorar_4k: '4K UHD remastered photo, ultra crisp natural detail, clean noise-free textures, preserved original composition',
    variacao: 'refined creative visual variation, cohesive composition, enhanced studio lighting and polished details',
  };

  const allowedRatios = ['1:1', '3:4', '4:3', '9:16', '16:9'];
  const safeRatio = allowedRatios.includes(params.aspectRatio || '')
    ? params.aspectRatio!
    : '1:1';

  const parts: Part[] = [];
  const styleKey = (params.style || 'padrao').toLowerCase();
  const promptLower = params.prompt.trim().toLowerCase();
  const intentCorpus = `${params.originalUserMessage || ''} ${params.prompt}`.trim().toLowerCase();
  const imageAttachments = (params.attachments || []).filter(
    (a) => Boolean(a?.dataBase64) && Boolean(a?.mimeType?.startsWith('image/'))
  );
  const hasImageAttachments = imageAttachments.length > 0;

  const isBgRemovalIntent = isBgRemovalRequest(intentCorpus, styleKey);
  const isEnhance4kIntent = isEnhance4kRequest(intentCorpus, styleKey, hasImageAttachments);
  const isExplicitCreativeTransform =
    /\b(adicione|coloque\s+(?:um|uma|na|no|o\s+fundo)|mude\s+o\s+fundo|troque\s+o\s+fundo|substitua|transforme\s+em\s+(anime|cartoon|desenho|3d|pintura)|estilo\s+(anime|ghibli|cyberpunk|3d)|crie\s+uma\s+nova\s+(imagem|foto)\s+do\s+zero)\b/i.test(
      intentCorpus
    ) ||
    (!isEnhance4kIntent && ['logo', 'ilustracao', 'banner', '3d', 'variacao'].includes(styleKey));
  const isPureEnhance4k =
    styleKey === 'aprimorar_4k' || (isEnhance4kIntent && !isBgRemovalIntent && !isExplicitCreativeTransform);

  const shouldIncludeRef =
    hasImageAttachments &&
    (params.useUploadedImage === true ||
      isBgRemovalIntent ||
      isEnhance4kIntent ||
      styleKey === 'remover_fundo' ||
      styleKey === 'aprimorar_4k' ||
      styleKey === 'variacao');

  if (shouldIncludeRef) {
    for (const att of imageAttachments) {
      if (att.dataBase64 && att.mimeType.startsWith('image/')) {
        const cleanB64 = stripBase64DataPrefix(att.dataBase64);
        parts.push({
          inlineData: { data: cleanB64, mimeType: att.mimeType },
        });
      }
    }
  }

  const baseArtDirection = !shouldIncludeRef
    ? 'Direção de arte premium: iluminação cinematográfica coerente, texturas autênticas, composição limpa e equilíbrio profissional sem textos aleatórios ou artefatos.'
    : '';
  const finalPrompt = [styleInstructionsPt[styleKey] || '', params.prompt.trim(), baseArtDirection]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: finalPrompt || 'Crie uma arte visual moderna e expressiva com acabamento de estúdio.' });

  const requestedModel = (params.model || 'auto').toLowerCase();
  let lastError: unknown;

  const tryGeminiEngine = async () => {
    if (!process.env.GEMINI_API_KEY?.trim()) return null;
    if (geminiImageCooldownUntil > Date.now()) return null;
    const candidateGeminiModels =
      /\b4k\b|upscale/i.test(promptLower) || requestedModel === 'gemini-imagen'
        ? ['gemini-nano-banana-3', 'gemini-3-pro-image', 'gemini-3.1-flash-lite-image']
        : ['gemini-3.1-flash-lite-image', 'gemini-3-pro-image', 'gemini-nano-banana-3'];

    for (const modelName of candidateGeminiModels) {
      if (params.signal?.aborted) break;
      try {
        if (modelName === 'gemini-nano-banana-3') {
          const interactionInput = shouldIncludeRef
            ? [
                ...imageAttachments.map((att) => ({
                  type: 'image' as const,
                  mime_type: att.mimeType || 'image/png',
                  data: stripBase64DataPrefix(att.dataBase64 || ''),
                })),
                {
                  type: 'text' as const,
                  text: finalPrompt,
                },
              ]
            : finalPrompt;
          const interaction = await ai.interactions.create(
            {
              model: 'gemini-nano-banana-3',
              input: interactionInput,
              store: false,
              response_format: {
                type: 'image',
                aspect_ratio: safeRatio,
                image_size:
                  params.quality === 'alta' || isEnhance4kIntent
                    ? /\b4k\b|upscale|aprimor/i.test(promptLower)
                      ? '4K'
                      : '2K'
                    : '1K',
              },
            },
            { timeout: 60000, signal: params.signal }
          );
          const images: string[] = [];
          for (const step of interaction.steps ?? []) {
            if (step.type === 'model_output') {
              for (const block of step.content ?? []) {
                if (block.type === 'image' && block.data) {
                  const mime = block.mime_type || 'image/png';
                  images.push(`data:${mime};base64,${block.data}`);
                }
              }
            }
          }
          if (images.length > 0) {
            return { images, caption: '', modelUsed: 'gemini-nano-banana-3' };
          }
          continue;
        }

        const response = await withRetry(
          () =>
            ai.models.generateContent({
              model: modelName,
              contents: { parts },
              config: {
                imageConfig: {
                  aspectRatio: safeRatio,
                  ...(modelName === 'gemini-3-pro-image'
                    ? {
                        imageSize:
                          params.quality === 'alta' || isEnhance4kIntent
                            ? /\b4k\b|upscale|aprimor/i.test(promptLower)
                              ? '4K'
                              : '2K'
                            : '1K',
                      }
                    : {}),
                },
              },
            }),
          2,
          params.signal
        );
        const images: string[] = [];
        let caption = '';
        for (const part of response.candidates?.[0]?.content?.parts ?? []) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType ?? 'image/png';
            images.push(`data:${mime};base64,${part.inlineData.data}`);
          } else if (part.text) {
            caption += part.text;
          }
        }
        if (images.length > 0) {
          return { images, caption: caption.trim(), modelUsed: modelName };
        }
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (/403|429|limit:\s*0|quota|resource_exhausted|billing|paid/i.test(msg)) {
          geminiImageCooldownUntil = Date.now() + 5 * 60_000;
          break;
        }
      }
    }
    return null;
  };

  // Strict reference-preserving pipelines when working on the user's photo!
  if (shouldIncludeRef && imageAttachments[0]?.dataBase64) {
    const cleanB64 = stripBase64DataPrefix(imageAttachments[0].dataBase64);
    const primaryBuf = Buffer.from(cleanB64, 'base64');
    const primaryMime = imageAttachments[0].mimeType || 'image/png';

    // 1) Real selective or full-frame background removal
    if (isBgRemovalIntent) {
      const combinedBgPrompt =
        [params.originalUserMessage, params.prompt].filter(Boolean).join(' — ').trim() || params.prompt;
      return removeBackgroundFromBuffer({
        imageBuffer: primaryBuf,
        mimeType: primaryMime,
        enhance4k: isEnhance4kIntent,
        prompt: combinedBgPrompt,
        tryGeminiCutout: tryGeminiEngine,
        signal: params.signal,
      });
    }

    // 2) Pure 4K/HD photo enhancement / upscaling preserving 100% of the user's real photo
    if (isPureEnhance4k) {
      return enhanceImageTo4kWithFfmpeg(primaryBuf, primaryMime, params.prompt, params.signal);
    }

    // 3) Creative edit/variation of the user's photo: multimodal Gemini first, clean stylized/4K remaster preserving user photo
    const gemEdit = await tryGeminiEngine();
    if (gemEdit) return gemEdit;

    if (!isExplicitCreativeTransform) {
      return enhanceImageTo4kWithFfmpeg(primaryBuf, primaryMime, params.prompt || 'aprimorar foto para 4K', params.signal);
    }

    return stylizeUploadedPhotoWithFfmpeg(
      primaryBuf,
      primaryMime,
      styleKey,
      params.prompt || ''
    );
  }

  // If Gemini Imagen explicitly selected or auto mode for text-to-image, try Gemini first
  if (requestedModel === 'gemini-imagen' || requestedModel === 'auto') {
    const gem = await tryGeminiEngine();
    if (gem) return gem;
  }

  // Build art-directed English visual prompt for multi-engine photo generators (FLUX.1, SD 3.5, OpenAI)
  const translatedBase = await translateVisualPromptToEnglish(params.prompt.trim(), 'image', styleKey);
  const styleSuffix =
    styleEnhancersEn[styleKey] || 'refined directional lighting, authentic textures, clean framing, sharp focus';
  const qualitySuffix =
    params.quality === 'alta' ? ', ultra crisp editorial detail, clean tonal depth' : '';
  const englishPrompt = `${translatedBase}, ${styleSuffix}${qualitySuffix}`.slice(0, 620);
  const dims = resolveImageDimensions(safeRatio, params.quality === 'alta');
  const randomSeed = Math.floor(Math.random() * 999_999) + 1;

  const tryOpenAIAndHF = async () => {
    if (process.env.OPENAI_API_KEY?.trim() && parts.length === 1) {
      try {
        const openaiSize =
          safeRatio === '16:9' || safeRatio === '4:3'
            ? '1536x1024'
            : safeRatio === '9:16' || safeRatio === '3:4'
            ? '1024x1536'
            : '1024x1024';
        const oaRes = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'gpt-image-1',
            prompt: englishPrompt,
            size: openaiSize,
            n: 1,
          }),
          signal: AbortSignal.timeout(35000),
        });
        if (oaRes.ok) {
          const oaJson = (await oaRes.json()) as {
            data?: Array<{ b64_json?: string; url?: string }>;
          };
          const first = oaJson.data?.[0];
          if (first?.b64_json) {
            return {
              images: [`data:image/png;base64,${first.b64_json}`],
              caption: '',
              modelUsed: 'gpt-image-1',
            };
          }
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (process.env.HF_TOKEN?.trim()) {
      try {
        const hfRes = await fetch(
          'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.HF_TOKEN.trim()}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ inputs: englishPrompt }),
            signal: AbortSignal.timeout(30000),
          }
        );
        if (hfRes.ok) {
          const ct = (hfRes.headers.get('content-type') || 'image/jpeg').split(';')[0];
          if (ct.startsWith('image/')) {
            const buf = Buffer.from(await hfRes.arrayBuffer());
            if (buf.byteLength > 1024) {
              return {
                images: [`data:${ct};base64,${buf.toString('base64')}`],
                caption: '',
                modelUsed: 'flux.1-schnell-hf',
              };
            }
          }
        }
      } catch (err) {
        lastError = err;
      }
    }
    return null;
  };

  if (requestedModel !== 'sd-3.5') {
    const directRes = await tryOpenAIAndHF();
    if (directRes) return directRes;
  }

  // Verified Free Keyless Gradio Photo Spaces (randomize_seed MUST be false with explicit integer seed)
  const fluxCandidates = [
    {
      baseUrl: 'https://black-forest-labs-flux-1-schnell.hf.space',
      endpoint: '/infer',
      data: [englishPrompt, randomSeed, false, dims.width, dims.height, 4],
      modelLabel: 'bfl-flux.1-schnell-free',
    },
    {
      baseUrl: 'https://evalstate-flux1-schnell.hf.space',
      endpoint: '/infer',
      data: [englishPrompt, randomSeed, false, dims.width, dims.height, 4],
      modelLabel: 'flux.1-schnell-free',
    },
  ];

  const sd35Candidate = {
    baseUrl: 'https://stabilityai-stable-diffusion-3-5-large.hf.space',
    endpoint: '/infer',
    data: [
      englishPrompt,
      'blurry, low quality, distorted anatomy, watermark, ugly text artifacts',
      randomSeed,
      false,
      dims.width,
      dims.height,
      4.5,
      24,
    ],
    modelLabel: 'sd-3.5-large-free',
  };

  const orderedSpaces =
    requestedModel === 'sd-3.5'
      ? [sd35Candidate, ...fluxCandidates]
      : [...fluxCandidates, sd35Candidate];

  for (const space of orderedSpaces) {
    try {
      const result = await callGradioImageSpace(space);
      return {
        images: [result.dataUrl],
        caption: '',
        modelUsed: result.modelUsed,
      };
    } catch (err) {
      lastError = err;
    }
  }

  // Final fallback to Gemini if user picked flux-schnell / sd-3.5 and Gradio spaces were busy
  if (requestedModel !== 'gemini-imagen' && requestedModel !== 'auto') {
    const gem = await tryGeminiEngine();
    if (gem) return gem;
  }

  // Final keyless backup (Pollinations Sana) when HF ZeroGPU image spaces are throttled
  if (pollinationsCooldownUntil <= Date.now()) {
    try {
      const polUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(englishPrompt)}?width=${dims.width}&height=${dims.height}&seed=${randomSeed}&nologo=true&model=sana`;
      const polRes = await fetch(polUrl, { signal: AbortSignal.timeout(10000) });
      if (polRes.ok) {
        const ct = (polRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
        if (ct.startsWith('image/')) {
          const buf = Buffer.from(await polRes.arrayBuffer());
          if (buf.byteLength > 2048) {
            return {
              images: [`data:${ct};base64,${buf.toString('base64')}`],
              caption: '',
              modelUsed: 'pollinations-sana-free',
            };
          }
        }
      } else if ([401, 402, 403, 429, 503].includes(polRes.status)) {
        pollinationsCooldownUntil = Date.now() + 180_000;
      }
    } catch (err) {
      lastError = err;
      pollinationsCooldownUntil = Date.now() + 60_000;
    }
  }

  // Reliable AI-Directed SVG/HTML5 Studio Visual Composer + Headless Chromium Rasterizer
  const directedVisual = await renderAiDirectedVisualToPng({
    prompt: params.prompt.trim(),
    englishPrompt,
    styleKey,
    width: dims.width,
    height: dims.height,
    signal: params.signal,
  });
  return {
    images: [`data:${directedVisual.mimeType};base64,${directedVisual.buffer.toString('base64')}`],
    caption: '',
    modelUsed: directedVisual.modelUsed,
  };
}

async function translateVideoPromptToEnglish(prompt: string): Promise<string> {
  return translateVisualPromptToEnglish(prompt, 'video');
}

function resolveVideoDimensions(aspectRatio: string): {
  ltxWidth: number;
  ltxHeight: number;
  wanWidth: number;
  wanHeight: number;
} {
  if (aspectRatio === '9:16') {
    return { ltxWidth: 384, ltxHeight: 672, wanWidth: 512, wanHeight: 896 };
  }
  if (aspectRatio === '1:1') {
    return { ltxWidth: 512, ltxHeight: 512, wanWidth: 512, wanHeight: 512 };
  }
  return { ltxWidth: 704, ltxHeight: 384, wanWidth: 896, wanHeight: 512 };
}

function extractGradioVideoUrl(payload: unknown, host: string): string | null {
  const visit = (node: unknown): string | null => {
    if (!node) return null;
    if (typeof node === 'string') {
      if (/\.(mp4|webm|mov)(\?|$)/i.test(node) || node.includes('/gradio_api/file=')) {
        return node.startsWith('/') ? `${host}${node}` : node;
      }
      return null;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = visit(item);
        if (found) return found;
      }
      return null;
    }
    if (typeof node === 'object') {
      const rec = node as Record<string, unknown>;
      if (rec.video && typeof rec.video === 'object') {
        const vRec = rec.video as Record<string, unknown>;
        if (typeof vRec.url === 'string' && vRec.url) {
          return vRec.url.startsWith('/') ? `${host}${vRec.url}` : vRec.url;
        }
        if (typeof vRec.path === 'string' && vRec.path) {
          return `${host}/gradio_api/file=${vRec.path}`;
        }
      }
      if (typeof rec.url === 'string' && rec.url) {
        if (
          /\.(mp4|webm|mov)(\?|$)/i.test(rec.url) ||
          rec.url.includes('/gradio_api/file=') ||
          String(rec.mime_type || '').startsWith('video/')
        ) {
          return rec.url.startsWith('/') ? `${host}${rec.url}` : rec.url;
        }
      }
      if (typeof rec.path === 'string' && /\.(mp4|webm|mov)$/i.test(rec.path)) {
        return `${host}/gradio_api/file=${rec.path}`;
      }
      for (const val of Object.values(rec)) {
        const found = visit(val);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(payload);
}

async function uploadImageToGradioSpace(
  host: string,
  imageBuffer: Buffer,
  filename: string,
  mimeType: string,
  parentSignal?: AbortSignal
): Promise<{ path: string; meta: { _type: string } }> {
  const form = new FormData();
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'frame.png';
  const blob = new Blob([new Uint8Array(imageBuffer)], {
    type: mimeType || 'image/png',
  });
  form.append('files', blob, safeName);

  const upSig = composeToolSignal(parentSignal, 20000);
  let uploadRes: Response;
  try {
    uploadRes = await fetch(`${host}/gradio_api/upload`, {
      method: 'POST',
      body: form,
      signal: upSig.signal,
    });
  } finally {
    upSig.cleanup();
  }
  if (!uploadRes.ok) {
    throw new Error(`Upload para ${host} retornou HTTP ${uploadRes.status}`);
  }
  const uploaded = (await uploadRes.json()) as unknown;
  const firstPath = Array.isArray(uploaded) && typeof uploaded[0] === 'string' ? uploaded[0] : '';
  if (!firstPath) {
    throw new Error(`Resposta inesperada no upload para ${host}`);
  }
  return {
    path: firstPath,
    meta: { _type: 'gradio.FileData' },
  };
}

async function callGradioVideoSpace(params: {
  host: string;
  endpointPath: string;
  data: unknown[];
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  const { host, endpointPath, data, timeoutMs = 70000, signal } = params;
  const now = Date.now();
  const blockedUntil = freeVideoSpaceCooldown.get(host) || 0;
  if (blockedUntil > now) {
    throw new Error(`Motor ${host} em pausa temporária`);
  }

  const submitSig = composeToolSignal(signal, 8000);
  let submitRes: Response;
  try {
    submitRes = await fetch(`${host}/gradio_api/call/${endpointPath}`, {
      method: 'POST',
      headers: getHfGradioHeaders(true),
      body: JSON.stringify({ data }),
      signal: submitSig.signal,
    });
  } catch (err) {
    if (!signal?.aborted) {
      freeVideoSpaceCooldown.set(host, now + 180_000);
    }
    throw err;
  } finally {
    submitSig.cleanup();
  }
  if (!submitRes.ok) {
    if (submitRes.status === 429 || submitRes.status === 503 || submitRes.status === 402 || submitRes.status >= 500) {
      freeVideoSpaceCooldown.set(host, now + 180_000);
    }
    throw new Error(`Gradio ${endpointPath} HTTP ${submitRes.status}`);
  }
  const submitJson = (await submitRes.json()) as { event_id?: string };
  if (!submitJson.event_id) {
    freeVideoSpaceCooldown.set(host, now + 180_000);
    throw new Error(`Gradio ${endpointPath} não retornou event_id.`);
  }

  const sseSig = composeToolSignal(signal, Math.min(timeoutMs, 16000));
  let rawText = '';
  try {
    const sseRes = await fetch(
      `${host}/gradio_api/call/${endpointPath}/${encodeURIComponent(submitJson.event_id)}`,
      {
        method: 'GET',
        headers: getHfGradioHeaders(false),
        signal: sseSig.signal,
      }
    );
    if (!sseRes.ok) {
      freeVideoSpaceCooldown.set(host, now + 180_000);
      throw new Error(`Gradio SSE HTTP ${sseRes.status}`);
    }
    rawText = await sseRes.text();
  } catch (err) {
    if (!signal?.aborted) {
      freeVideoSpaceCooldown.set(host, now + 180_000);
    }
    throw err;
  } finally {
    sseSig.cleanup();
  }

  const blocks = rawText.split(/\r?\n\r?\n/);
  let completedData: unknown = null;
  let streamErrMsg: string | null = null;

  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let eventName = '';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    const payloadStr = dataLines.join('\n');
    if (eventName === 'error') {
      streamErrMsg = payloadStr === 'null' || !payloadStr ? 'ZeroGPU quota / erro interno do gerador de vídeo.' : payloadStr;
    } else if (eventName === 'complete' && payloadStr) {
      try {
        completedData = JSON.parse(payloadStr);
      } catch {
        completedData = payloadStr;
      }
    }
  }

  if (streamErrMsg && !completedData) {
    freeVideoSpaceCooldown.set(host, now + 180_000);
    throw new Error(streamErrMsg);
  }

  const videoUrl = extractGradioVideoUrl(completedData, host);
  if (!videoUrl) {
    freeVideoSpaceCooldown.set(host, now + 120_000);
    throw new Error(`Nenhum arquivo MP4 retornado por ${host}.`);
  }

  const vidSig = composeToolSignal(signal, 25000);
  let vidRes: Response;
  try {
    vidRes = await fetch(videoUrl, {
      method: 'GET',
      signal: vidSig.signal,
    });
  } finally {
    vidSig.cleanup();
  }
  if (!vidRes.ok) {
    throw new Error(`Falha ao baixar vídeo MP4 (${vidRes.status}).`);
  }
  const arrayBuf = await vidRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.byteLength < 4096) {
    throw new Error('Arquivo de vídeo retornado está vazio ou inválido.');
  }
  const ct = (vidRes.headers.get('content-type') || '').toLowerCase();
  return {
    buffer,
    mimeType: ct.includes('webm') ? 'video/webm' : 'video/mp4',
  };
}

async function generateFreeKeyframeImage(params: {
  englishPrompt: string;
  width: number;
  height: number;
  attachments?: MessageAttachment[];
  useUploadedImage?: boolean;
}): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const attachedImg =
    params.useUploadedImage !== false
      ? params.attachments?.find((a) => a.dataBase64 && a.mimeType?.startsWith('image/'))
      : undefined;
  if (attachedImg?.dataBase64) {
    return {
      buffer: Buffer.from(stripBase64DataPrefix(attachedImg.dataBase64), 'base64'),
      mimeType: attachedImg.mimeType || 'image/png',
      filename: attachedImg.name || 'reference.png',
    };
  }

  const ratio =
    params.width > params.height
      ? '16:9'
      : params.height > params.width
      ? '9:16'
      : '1:1';
  const imgRes = await generateUniversalImage({
    prompt: params.englishPrompt,
    aspectRatio: ratio,
    quality: 'padrao',
  });
  const first = imgRes.images[0];
  if (first && first.includes(',')) {
    const [header, b64] = first.split(',');
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch?.[1] || 'image/png';
    const ext = mime.includes('webp') ? 'webp' : mime.includes('jpeg') ? 'jpg' : 'png';
    return {
      buffer: Buffer.from(b64, 'base64'),
      mimeType: mime,
      filename: `keyframe.${ext}`,
    };
  }

  throw new Error('Não foi possível criar o quadro inicial para animação do vídeo.');
}

const CAPCUT_FONT_PATH = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';

function resolveCapCutColorFilter(filter?: string): string {
  switch ((filter || 'original').toLowerCase()) {
    case 'cinematografico':
      return 'eq=contrast=1.10:brightness=-0.02:saturation=1.12,colorbalance=rs=-0.03:bs=0.05';
    case 'vibrante':
      return 'eq=contrast=1.10:saturation=1.35:brightness=0.02';
    case 'pb':
      return 'hue=s=0,eq=contrast=1.18';
    case 'neon':
      return 'eq=contrast=1.18:saturation=1.42,colorbalance=bs=0.08:rs=0.05';
    case 'vintage':
      return 'eq=contrast=0.95:saturation=0.78:brightness=0.03,colorbalance=rs=0.08:gs=0.03:bs=-0.08';
    case 'hdr':
      return 'eq=contrast=1.15:saturation=1.24:gamma=0.96,unsharp=5:5:0.75:3:3:0.0';
    default:
      return '';
  }
}

function escapeFfmpegDrawtext(raw: string): string {
  const cleaned = raw
    .replace(/[^\u0020-\u00FF\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  if (!cleaned) return '';
  let wrapped = cleaned;
  if (cleaned.length > 34 && !cleaned.includes('\n')) {
    const mid = cleaned.lastIndexOf(' ', 34);
    const splitAt = mid > 12 ? mid : 34;
    wrapped = `${cleaned.slice(0, splitAt).trim()}\n${cleaned.slice(splitAt).trim()}`;
  }
  return wrapped
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '\u2019')
    .replace(/%/g, '\\%')
    .replace(/\n/g, '\\n');
}

function buildCapCutDrawtextFilter(captionText?: string): string {
  if (!captionText?.trim() || !fs.existsSync(CAPCUT_FONT_PATH)) return '';
  const escaped = escapeFfmpegDrawtext(captionText);
  if (!escaped) return '';
  return `drawtext=fontfile='${CAPCUT_FONT_PATH}':text='${escaped}':fontcolor=white:fontsize=34:borderw=3:bordercolor=black@0.85:box=1:boxcolor=black@0.55:boxborderw=14:line_spacing=6:x=(w-text_w)/2:y=h*0.77`;
}

function buildSrtCaption(captionText: string, durationSec: number): string {
  const clean = captionText.trim();
  if (!clean) return '';
  const endSec = Math.max(1, durationSec);
  const mins = String(Math.floor(endSec / 60)).padStart(2, '0');
  const secs = String(Math.floor(endSec % 60)).padStart(2, '0');
  return `1\n00:00:00,000 --> 00:${mins}:${secs},000\n${clean}\n`;
}

async function probeMediaFile(filePath: string): Promise<{ duration: number; hasAudio: boolean }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', filePath],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string }>;
    };
    const duration = Number(parsed.format?.duration || 0) || 4;
    const hasAudio = Boolean(parsed.streams?.some((s) => s.codec_type === 'audio'));
    return { duration, hasAudio };
  } catch {
    return { duration: 4, hasAudio: false };
  }
}

async function processVideoWithFfmpegCapCut(params: {
  prompt: string;
  aspectRatio: string;
  durationSeconds: number;
  filter?: string;
  speed?: number;
  captionText?: string;
  inputVideoBuffer?: Buffer;
  inputVideoMimeType?: string;
  attachments?: MessageAttachment[];
  useUploadedImage?: boolean;
  signal?: AbortSignal;
}): Promise<{
  videoBuffer: Buffer;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  aspectRatio: string;
  modelUsed: string;
}> {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-capcut-'));
  try {
    const targetW =
      params.aspectRatio === '9:16' ? 720 : params.aspectRatio === '1:1' ? 720 : 1280;
    const targetH =
      params.aspectRatio === '9:16' ? 1280 : params.aspectRatio === '1:1' ? 720 : 720;
    const speed = Math.min(1.5, Math.max(0.75, Number(params.speed || 1)));
    const colorFilter = resolveCapCutColorFilter(params.filter);
    const captionFilter = buildCapCutDrawtextFilter(params.captionText);
    const outPath = path.join(tmpDir, 'capcut_output.mp4');
    const execOpts = params.signal
      ? { timeout: 60000, signal: params.signal }
      : { timeout: 60000 };

    // Case 1: Editing an uploaded or AI-generated video buffer with CapCut Studio polish
    const attachedVid = !params.inputVideoBuffer
      ? params.attachments?.find(
          (a) =>
            a.dataBase64 &&
            (a.mimeType?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(a.name || ''))
        )
      : undefined;

    const sourceVideoBuf =
      params.inputVideoBuffer ||
      (attachedVid?.dataBase64
        ? Buffer.from(stripBase64DataPrefix(attachedVid.dataBase64), 'base64')
        : undefined);

    if (sourceVideoBuf && sourceVideoBuf.byteLength > 1024) {
      const ext = (params.inputVideoMimeType || attachedVid?.mimeType || '').includes('webm')
        ? 'webm'
        : 'mp4';
      const inPath = path.join(tmpDir, `input.${ext}`);
      await fsp.writeFile(inPath, sourceVideoBuf);
      const probed = await probeMediaFile(inPath);
      const maxTrim = Math.min(30, Math.max(2, probed.duration / speed));
      const fadeOutStart = Math.max(0.4, maxTrim - 0.25).toFixed(2);

      const vfParts = [
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=increase:flags=lanczos`,
        `crop=${targetW}:${targetH}`,
        'setsar=1',
        'fps=30',
        'unsharp=3:3:0.35:3:3:0.0',
      ];
      if (Math.abs(speed - 1) > 0.02) {
        vfParts.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
      }
      if (colorFilter) vfParts.push(colorFilter);
      if (captionFilter) vfParts.push(captionFilter);
      vfParts.push(`fade=t=in:st=0:d=0.20,fade=t=out:st=${fadeOutStart}:d=0.25`, 'format=yuv420p');

      const ffmpegArgs: string[] = ['-y', '-i', inPath, '-vf', vfParts.join(',')];
      ffmpegArgs.push('-t', maxTrim.toFixed(2));

      if (probed.hasAudio) {
        if (Math.abs(speed - 1) > 0.02) {
          ffmpegArgs.push('-af', `atempo=${speed.toFixed(2)}`);
        }
        ffmpegArgs.push('-c:a', 'aac', '-b:a', '128k');
      } else {
        ffmpegArgs.push('-an');
      }

      ffmpegArgs.push(
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-movflags',
        '+faststart',
        outPath
      );
      await execFileAsync('ffmpeg', ffmpegArgs, execOpts);
      const outBuf = await fsp.readFile(outPath);
      return {
        videoBuffer: outBuf,
        mimeType: 'video/mp4',
        filename: `capcut_kash_${Date.now().toString().slice(-6)}.mp4`,
        durationSeconds: Math.max(2, Math.round(maxTrim)),
        aspectRatio: params.aspectRatio,
        modelUsed: 'capcut-studio/ffmpeg-editor',
      };
    }

    // Case 2: Animating uploaded photo(s) into a CapCut Reel MP4 (never fabricates gradient backgrounds)
    const attachedImages = (params.attachments || []).filter(
      (a) => a.dataBase64 && a.mimeType?.startsWith('image/')
    );

    const frameBuffers: Array<{ buffer: Buffer; ext: string }> = [];
    if (attachedImages.length > 0 && params.useUploadedImage !== false) {
      for (const att of attachedImages.slice(0, 6)) {
        const ext = att.mimeType.includes('webp')
          ? 'webp'
          : att.mimeType.includes('jpeg') || att.mimeType.includes('jpg')
          ? 'jpg'
          : 'png';
        frameBuffers.push({
          buffer: Buffer.from(stripBase64DataPrefix(att.dataBase64!), 'base64'),
          ext,
        });
      }
    } else {
      throw new Error(
        'Para criar um vídeo do zero, é necessário usar um motor de geração de vídeo com IA ou enviar fotos/vídeo para edição.'
      );
    }

    const totalDuration = Math.min(12, Math.max(2, Math.round((params.durationSeconds || 3) / speed)));

    if (frameBuffers.length === 1) {
      const inImgPath = path.join(tmpDir, `frame0.${frameBuffers[0].ext}`);
      await fsp.writeFile(inImgPath, frameBuffers[0].buffer);
      const totalFrames = Math.max(45, Math.round(totalDuration * 30));
      const fadeOutStart = Math.max(0.5, totalDuration - 0.35).toFixed(2);

      const vfParts = [
        `scale=${targetW * 2}:${targetH * 2}:force_original_aspect_ratio=increase:flags=lanczos`,
        `crop=${targetW * 2}:${targetH * 2}`,
        'setsar=1',
        `zoompan=z='min(zoom+0.0018,1.18)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}:fps=30`,
      ];
      if (colorFilter) vfParts.push(colorFilter);
      if (captionFilter) vfParts.push(captionFilter);
      vfParts.push(`fade=t=in:st=0:d=0.30,fade=t=out:st=${fadeOutStart}:d=0.35`, 'format=yuv420p');

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-loop',
          '1',
          '-i',
          inImgPath,
          '-vf',
          vfParts.join(','),
          '-t',
          String(totalDuration),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '21',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          '-an',
          outPath,
        ],
        execOpts
      );
    } else {
      // Multi-photo CapCut reel montage with beat-cut segments + xfade transitions
      const transitionDur = 0.4;
      const perClip = Math.max(
        1.6,
        Number(((totalDuration + transitionDur * (frameBuffers.length - 1)) / frameBuffers.length).toFixed(2))
      );
      const clipFrames = Math.max(36, Math.round(perClip * 30));
      const clipPaths: string[] = [];

      for (let i = 0; i < frameBuffers.length; i++) {
        const imgPath = path.join(tmpDir, `img_${i}.${frameBuffers[i].ext}`);
        const segPath = path.join(tmpDir, `seg_${i}.mp4`);
        await fsp.writeFile(imgPath, frameBuffers[i].buffer);

        const zoomExpr =
          i % 2 === 0
            ? 'min(zoom+0.0018,1.15)'
            : 'if(lte(zoom,1.0),1.15,max(1.0,zoom-0.0016))';
        const segVf = [
          `scale=${targetW * 2}:${targetH * 2}:force_original_aspect_ratio=increase:flags=lanczos`,
          `crop=${targetW * 2}:${targetH * 2}`,
          'setsar=1',
          `zoompan=z='${zoomExpr}':d=${clipFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}:fps=30`,
          ...(colorFilter ? [colorFilter] : []),
          'format=yuv420p',
        ].join(',');

        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-loop',
            '1',
            '-i',
            imgPath,
            '-vf',
            segVf,
            '-t',
            String(perClip),
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-an',
            segPath,
          ],
          execOpts
        );
        clipPaths.push(segPath);
      }

      // Build smooth CapCut xfade transition chain
      const transitions = ['fade', 'smoothleft', 'wiperight', 'fadeblack', 'slideright'];
      let xfadeOk = false;
      try {
        const xfadeInputs: string[] = [];
        for (const p of clipPaths) {
          xfadeInputs.push('-i', p);
        }
        const filterChains: string[] = [];
        let prevLabel = '[0:v]';
        let offset = Math.max(0.5, perClip - transitionDur);
        for (let i = 1; i < clipPaths.length; i++) {
          const outLabel = i === clipPaths.length - 1 ? '[vxf]' : `[vx${i}]`;
          const tr = transitions[(i - 1) % transitions.length];
          filterChains.push(
            `${prevLabel}[${i}:v]xfade=transition=${tr}:duration=${transitionDur}:offset=${offset.toFixed(2)}${outLabel}`
          );
          prevLabel = outLabel;
          offset += perClip - transitionDur;
        }
        if (captionFilter) {
          filterChains.push(`${prevLabel}${captionFilter},format=yuv420p[vout]`);
        } else {
          filterChains.push(`${prevLabel}format=yuv420p[vout]`);
        }
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            ...xfadeInputs,
            '-filter_complex',
            filterChains.join(';'),
            '-map',
            '[vout]',
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-movflags',
            '+faststart',
            '-an',
            outPath,
          ],
          execOpts
        );
        xfadeOk = true;
      } catch {
        xfadeOk = false;
      }

      if (!xfadeOk) {
        const listFile = path.join(tmpDir, 'concat.txt');
        await fsp.writeFile(listFile, clipPaths.map((p) => `file '${p}'`).join('\n'), 'utf8');
        const finalVf = [
          ...(captionFilter ? [captionFilter] : []),
          'format=yuv420p',
        ];
        const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile];
        if (finalVf.length > 1 || captionFilter) {
          args.push('-vf', finalVf.join(','));
          args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21');
        } else {
          args.push('-c', 'copy');
        }
        args.push('-movflags', '+faststart', '-an', outPath);
        await execFileAsync('ffmpeg', args, execOpts);
      }
    }

    const outBuf = await fsp.readFile(outPath);
    return {
      videoBuffer: outBuf,
      mimeType: 'video/mp4',
      filename: `capcut_kash_${Date.now().toString().slice(-6)}.mp4`,
      durationSeconds: totalDuration,
      aspectRatio: params.aspectRatio,
      modelUsed: 'capcut-studio/ffmpeg-motion',
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function wrapPcmAsWavIfNeeded(
  buf: Buffer,
  mimeType?: string
): { buffer: Buffer; mimeType: string } {
  const lower = (mimeType || '').toLowerCase();
  if (buf.byteLength >= 4 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    return { buffer: buf, mimeType: 'audio/wav' };
  }
  if (!lower.includes('l16') && !lower.includes('pcm')) {
    return { buffer: buf, mimeType: mimeType || 'audio/wav' };
  }

  let sampleRate = 24000;
  const rateMatch = lower.match(/rate=(\d{4,6})/);
  if (rateMatch?.[1]) {
    sampleRate = Math.max(8000, Math.min(96000, Number(rateMatch[1])));
  }
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + buf.byteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(buf.byteLength, 40);
  return { buffer: Buffer.concat([header, buf]), mimeType: 'audio/wav' };
}

export async function transcribeAudioBufferWithGemini(
  audioBase64: string,
  mimeType: string,
  signal?: AbortSignal,
  preferredLanguage?: string
): Promise<string> {
  const cleanB64 = stripBase64DataPrefix(audioBase64);
  if (!cleanB64) throw new Error('Áudio vazio para transcrição.');
  const safeMime = mimeType && mimeType.startsWith('audio/') ? mimeType : 'audio/webm';
  const langLower = String(preferredLanguage || 'pt-BR').toLowerCase();
  const prefLabel = langLower.startsWith('fr')
    ? 'francês'
    : langLower.startsWith('en')
    ? 'inglês'
    : langLower.startsWith('es')
    ? 'espanhol'
    : 'português brasileiro';

  const interaction = await withRetry(
    () =>
      v1BetaAi.interactions.create(
        {
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              mime_type: safeMime,
              data: cleanB64,
            },
            {
              type: 'text',
              text: `Transcreva fielmente todo o áudio no idioma falado (preferência ${prefLabel} se ambíguo). Retorne apenas a transcrição limpa e pontuada, sem comentários extras.`,
            },
          ],
          store: false,
        },
        { timeout: 45000, signal }
      ),
    2,
    signal
  );

  const transcript = (interaction.output_text || '').trim();
  if (!transcript) {
    throw new Error('Não foi possível extrair texto audível deste áudio.');
  }
  return transcript;
}

export async function generateUniversalAudio(params: {
  mode?: 'tts' | 'dialogue' | 'music';
  text: string;
  voice?: string;
  style?: string;
  language?: string;
  speakers?: Array<{ speaker: string; voice: string }>;
  signal?: AbortSignal;
}): Promise<{
  audioBuffer: Buffer;
  mimeType: string;
  filename: string;
  modelUsed: string;
}> {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    throw new Error('GEMINI_API_KEY não configurada para síntese de áudio.');
  }
  const cleanText = String(params.text || '').trim().slice(0, 3500);
  if (!cleanText) {
    throw new Error('Informe o texto ou descrição sonora para gerar o áudio.');
  }

  const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
  const safeVoice = allowedVoices.includes(params.voice || '') ? params.voice! : 'Kore';
  const langLower = String(params.language || 'pt-BR').toLowerCase();
  const safeLang = langLower.startsWith('fr')
    ? 'fr-FR'
    : langLower.startsWith('en')
    ? 'en-US'
    : langLower.startsWith('es')
    ? 'es-ES'
    : 'pt-BR';
  const defaultStyleByLang: Record<string, string> = {
    'pt-BR': 'Natural, claro e expressivo em português brasileiro',
    'en-US': 'Natural, clear, and expressive in English',
    'es-ES': 'Natural, claro y expresivo en español',
    'fr-FR': 'Naturel, clair et expressif en français',
  };
  const mode = params.mode || (params.speakers && params.speakers.length >= 2 ? 'dialogue' : 'tts');

  if (mode === 'music') {
    const musicModels = ['lyria-3-clip-preview', 'lyria-3-pro-preview'];
    let lastMusicErr: unknown = null;
    for (const musicModel of musicModels) {
      try {
        const stream = await v1BetaAi.models.generateContentStream({
          model: musicModel,
          contents: cleanText,
          config: params.signal ? { abortSignal: params.signal } : undefined,
        });
        const chunks: Buffer[] = [];
        let outMime = 'audio/mpeg';
        for await (const chunk of stream) {
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              chunks.push(Buffer.from(part.inlineData.data, 'base64'));
              if (part.inlineData.mimeType) outMime = part.inlineData.mimeType;
            }
          }
        }
        const combined = Buffer.concat(chunks);
        if (combined.byteLength > 1024) {
          const normalized = wrapPcmAsWavIfNeeded(combined, outMime);
          const ext = normalized.mimeType.includes('wav') ? 'wav' : 'mp3';
          return {
            audioBuffer: normalized.buffer,
            mimeType: normalized.mimeType,
            filename: `kash_musica_${Date.now().toString().slice(-6)}.${ext}`,
            modelUsed: musicModel,
          };
        }
      } catch (err) {
        lastMusicErr = err;
      }
    }
    const rawMsg = lastMusicErr instanceof Error ? lastMusicErr.message : String(lastMusicErr || '');
    if (/400|403|404|429|billing|paid|quota|permission|not found|enabled/i.test(rawMsg)) {
      throw new Error(
        'A geração de trilhas musicais e efeitos sonoros (Lyria) exige faturamento ativo na API Gemini ou não está habilitada neste projeto.'
      );
    }
    throw new Error('O motor de geração musical Lyria não respondeu no momento. Tente novamente.');
  }

  const isDialogue = mode === 'dialogue' && Array.isArray(params.speakers) && params.speakers.length >= 2;
  const ttsModel = isDialogue ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
  const speechStyle = params.style?.trim() || defaultStyleByLang[safeLang] || defaultStyleByLang['pt-BR'];

  const speechConfig = isDialogue
    ? {
        speakers: params.speakers!.slice(0, 4).map((sp, idx) => ({
          speaker: sp.speaker.trim() || `Locutor ${idx + 1}`,
          voice: allowedVoices.includes(sp.voice) ? sp.voice : allowedVoices[idx % allowedVoices.length],
          language: safeLang,
        })),
      }
    : [{ language: safeLang, voice: safeVoice }];

  const interaction = await withRetry(
    () =>
      v1BetaAi.interactions.create(
        {
          model: ttsModel,
          input: [
            {
              type: 'text',
              text: cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: speechStyle,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: speechConfig },
          store: false,
        },
        { timeout: 60000, signal: params.signal }
      ),
    2,
    params.signal
  );

  const audioOut = interaction.output_audio;
  if (!audioOut?.data) {
    throw new Error('O sintetizador de voz não retornou áudio utilizável.');
  }
  const rawBuf = Buffer.from(audioOut.data, 'base64');
  const wrapped = wrapPcmAsWavIfNeeded(rawBuf, audioOut.mime_type);
  const ext = wrapped.mimeType.includes('mpeg') ? 'mp3' : 'wav';

  return {
    audioBuffer: wrapped.buffer,
    mimeType: wrapped.mimeType,
    filename: `kash_voz_${Date.now().toString().slice(-6)}.${ext}`,
    modelUsed: ttsModel,
  };
}

function isUiMotionRequest(prompt: string): boolean {
  return /\b(android|ios|iphone|one\s*ui|ui|ux|interface|aplicativo|app|mockup|prot[oó]tipo|dashboard|tela\s+(inicial|de\s+login|principal)|notifica[çc][aã]o|anima[çc][aã]o\s+de\s+(app|interface|sistema|tela))\b/i.test(
    prompt || ''
  );
}

function buildDeterministicUiMotionHtml(params: {
  prompt: string;
  width: number;
  height: number;
}): string {
  const isOneUi = /one\s*ui|samsung|galaxy/i.test(params.prompt);
  const isIos = /\bios\b|iphone|apple|cupertino/i.test(params.prompt);
  const platformLabel = isOneUi ? 'One UI 7 · Android' : isIos ? 'iOS 26 · Liquid Glass' : 'Android Material · KASH UI';
  const safeTitle = params.prompt.replace(/[<>&"']/g, '').trim().slice(0, 48) || 'Interface Mobile KASH';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${params.width}px;
    height: ${params.height}px;
    overflow: hidden;
    background: radial-gradient(circle at 22% 18%, #1d2b4f 0%, #090c14 68%);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #f8fafc;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ambient {
    position: absolute;
    width: 420px;
    height: 420px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(56,189,248,0.28), transparent 70%);
    filter: blur(28px);
    pointer-events: none;
  }
  .phone {
    position: relative;
    width: ${Math.min(Math.round(params.width * 0.72), 340)}px;
    height: ${Math.min(Math.round(params.height * 0.84), 660)}px;
    border-radius: ${isOneUi ? '40px' : '46px'};
    background: linear-gradient(160deg, rgba(28,34,50,0.92), rgba(11,14,22,0.96));
    border: 2px solid rgba(255,255,255,0.16);
    box-shadow: 0 32px 80px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.2);
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    transform-origin: center center;
  }
  .topbar { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #94a3b8; }
  .pill-island { width: 84px; height: 22px; border-radius: 999px; background: #05070c; margin: 0 auto 4px; border: 1px solid rgba(255,255,255,0.08); }
  .hero-card {
    background: linear-gradient(135deg, rgba(59,130,246,0.24), rgba(14,165,233,0.12));
    border: 1px solid rgba(255,255,255,0.18);
    border-radius: ${isOneUi ? '26px' : '22px'};
    padding: 16px;
  }
  .badge { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #7dd3fc; margin-bottom: 6px; }
  .title { font-size: 16px; font-weight: 700; line-height: 1.25; color: #ffffff; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .tile {
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 18px;
    padding: 12px;
  }
  .tile-label { font-size: 11px; color: #94a3b8; }
  .tile-val { font-size: 19px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .bar-wrap { height: 8px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; margin-top: 8px; }
  .bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #38bdf8, #34d399); width: 20%; }
  .notif {
    margin-top: auto;
    background: rgba(15,23,42,0.86);
    border: 1px solid rgba(56,189,248,0.35);
    border-radius: 18px;
    padding: 12px;
    font-size: 12px;
    color: #e2e8f0;
  }
</style>
</head>
<body>
  <div class="ambient" id="amb"></div>
  <div class="phone" id="phone">
    ${isIos ? '<div class="pill-island" id="island"></div>' : ''}
    <div class="topbar"><span>09:41</span><span>${platformLabel}</span><span>100%</span></div>
    <div class="hero-card" id="hero">
      <div class="badge">${platformLabel}</div>
      <div class="title">${safeTitle}</div>
      <div class="bar-wrap"><div class="bar-fill" id="bar"></div></div>
    </div>
    <div class="grid">
      <div class="tile" id="t1"><div class="tile-label">Desempenho</div><div class="tile-val" id="v1">60 FPS</div></div>
      <div class="tile" id="t2"><div class="tile-label">Status</div><div class="tile-val" id="v2">Ativo</div></div>
    </div>
    <div class="notif" id="notif">Interação concluída com fluidez e resposta instantânea.</div>
  </div>
  <script>
    window.__kashSetProgress = function(t) {
      var ease = t < 0.5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2)/2;
      var phone = document.getElementById('phone');
      var hero = document.getElementById('hero');
      var t1 = document.getElementById('t1');
      var t2 = document.getElementById('t2');
      var bar = document.getElementById('bar');
      var notif = document.getElementById('notif');
      var amb = document.getElementById('amb');
      var v1 = document.getElementById('v1');
      phone.style.transform = 'perspective(900px) rotateY(' + ((t - 0.5) * 10).toFixed(2) + 'deg) translateY(' + ((1 - ease) * 18).toFixed(1) + 'px) scale(' + (0.95 + ease * 0.05).toFixed(3) + ')';
      hero.style.transform = 'translateY(' + (Math.sin(t * Math.PI) * -6).toFixed(1) + 'px)';
      t1.style.opacity = String(Math.min(1, t * 2.4).toFixed(2));
      t1.style.transform = 'translateY(' + (Math.max(0, 1 - t * 2.4) * 16).toFixed(1) + 'px)';
      t2.style.opacity = String(Math.min(1, Math.max(0, (t - 0.15) * 2.4)).toFixed(2));
      t2.style.transform = 'translateY(' + (Math.max(0, 1 - Math.max(0, (t - 0.15) * 2.4)) * 16).toFixed(1) + 'px)';
      bar.style.width = Math.round(18 + ease * 82) + '%';
      v1.textContent = Math.round(60 + ease * 60) + ' FPS';
      var notifP = Math.min(1, Math.max(0, (t - 0.35) * 2.2));
      notif.style.opacity = String(notifP.toFixed(2));
      notif.style.transform = 'translateY(' + ((1 - notifP) * 24).toFixed(1) + 'px)';
      amb.style.transform = 'translate(' + (Math.cos(t * 6.28) * 60).toFixed(1) + 'px,' + (Math.sin(t * 6.28) * 40).toFixed(1) + 'px)';
    };
  </script>
</body>
</html>`;
}

export async function renderUiMotionAnimationToMp4(params: {
  prompt: string;
  aspectRatio: string;
  durationSeconds: number;
  signal?: AbortSignal;
}): Promise<{
  videoBuffer: Buffer;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  aspectRatio: string;
  modelUsed: string;
}> {
  const chromePath = await resolveChromeHeadlessPath();
  if (!chromePath) {
    throw new Error('Renderizador gráfico headless indisponível no servidor para animações UI.');
  }

  const width = params.aspectRatio === '9:16' ? 540 : params.aspectRatio === '1:1' ? 640 : 960;
  const height = params.aspectRatio === '9:16' ? 960 : params.aspectRatio === '1:1' ? 640 : 540;
  const duration = Math.min(5, Math.max(2, Math.round(params.durationSeconds || 3)));
  const fps = 24;
  const totalFrames = duration * fps;

  let animHtml = '';
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const uiPrompt = `You are a Principal Motion & Mobile UI Engineer (Android One UI, iOS Liquid Glass, React Web Apps).
Build a COMPLETE self-contained HTML5 + CSS + Vanilla JS interactive UI animation scene (${width}x${height}px viewport, ZERO external URLs/CDN/images) depicting:
"${params.prompt}"

MANDATORY TECHNICAL CONTRACT:
1. Define a deterministic function \`window.__kashSetProgress = function(t) { ... }\` where \`t\` is in [0, 1].
2. Every animated element (cards, phone frame, floating dock, notifications, charts, toggles, swipe panels, transitions) MUST update smoothly based on \`t\` using inline style transforms/opacity/width so frame capture at 24fps produces fluid 60fps-like motion!
3. Do NOT rely only on wall-clock timers or CSS infinite keyframes—drive key choreography inside \`window.__kashSetProgress(t)\`.
4. Body must have \`margin:0;overflow:hidden;width:${width}px;height:${height}px;\`.
5. Output ONLY raw HTML starting with <!DOCTYPE html> and ending with </html> (no markdown fences).`;
      const sig = composeToolSignal(params.signal, 20000);
      try {
        const resp = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: uiPrompt,
          config: { abortSignal: sig.signal },
        });
        const candidate = (resp.text || '')
          .replace(/^```(?:html)?\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        if (
          candidate.includes('<html') &&
          candidate.includes('__kashSetProgress') &&
          !/https?:\/\//i.test(candidate.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/gi, ''))
        ) {
          animHtml = candidate;
        }
      } finally {
        sig.cleanup();
      }
    } catch {
      animHtml = '';
    }
  }

  if (!animHtml) {
    animHtml = buildDeterministicUiMotionHtml({ prompt: params.prompt, width, height });
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-uimotion-'));
  const htmlPath = path.join(tmpDir, 'ui_motion.html');
  const outMp4 = path.join(tmpDir, 'ui_motion.mp4');
  let chromeProc: ReturnType<typeof spawn> | null = null;
  let ws: WebSocket | null = null;

  try {
    await fsp.writeFile(htmlPath, animHtml, 'utf8');

    const wsDebuggerBase = await new Promise<string>((resolve, reject) => {
      const proc = spawn(
        chromePath,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-gpu',
          '--hide-scrollbars',
          '--remote-debugging-port=0',
          `--window-size=${width},${height}`,
          'about:blank',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );
      chromeProc = proc;
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error('Timeout ao iniciar renderizador UI.')), 12000);
      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.stderr?.on('data', (chunk: Buffer) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/i);
        if (m?.[1]) {
          clearTimeout(timer);
          resolve(m[1].trim());
        }
      });
    });

    const parsedWs = new URL(wsDebuggerBase);
    const targetsRes = await fetch(`http://127.0.0.1:${parsedWs.port}/json/list`, {
      signal: AbortSignal.timeout(5000),
    });
    const targets = (await targetsRes.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
    const pageWsUrl =
      targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)?.webSocketDebuggerUrl ||
      targets.find((t) => t.webSocketDebuggerUrl)?.webSocketDebuggerUrl;
    if (!pageWsUrl) {
      throw new Error('Alvo CDP de renderização UI não disponível.');
    }

    ws = new WebSocket(pageWsUrl);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timeout na conexão CDP.')), 8000);
      ws!.once('open', () => {
        clearTimeout(t);
        resolve();
      });
      ws!.once('error', (e) => {
        clearTimeout(t);
        reject(e);
      });
    });

    let msgId = 1;
    const pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
    const waitEvents = new Map<string, Array<() => void>>();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          id?: number;
          method?: string;
          result?: Record<string, unknown>;
          error?: { message?: string };
        };
        if (typeof msg.id === 'number') {
          const entry = pending.get(msg.id);
          if (entry) {
            pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message || 'Erro CDP'));
            else entry.resolve(msg.result || {});
          }
        } else if (msg.method) {
          const listeners = waitEvents.get(msg.method);
          if (listeners?.length) {
            waitEvents.delete(msg.method);
            for (const fn of listeners) fn();
          }
        }
      } catch {
        // ignore parse errors
      }
    });

    const cdpSend = (method: string, cdpParams: Record<string, unknown> = {}) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const id = msgId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Timeout CDP (${method})`));
        }, 12000);
        pending.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
        });
        ws!.send(JSON.stringify({ id, method, params: cdpParams }));
      });

    const waitForEvent = (method: string, timeoutMs = 8000) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        const list = waitEvents.get(method) || [];
        list.push(() => {
          clearTimeout(timer);
          resolve();
        });
        waitEvents.set(method, list);
      });

    await cdpSend('Page.enable');
    await cdpSend('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const loadedPromise = waitForEvent('Page.loadEventFired', 6000);
    await cdpSend('Page.navigate', { url: `file://${htmlPath}` });
    await loadedPromise;

    for (let f = 0; f < totalFrames; f++) {
      if (params.signal?.aborted) {
        const abortErr = new Error('Renderização de animação cancelada.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const progress = totalFrames > 1 ? f / (totalFrames - 1) : 1;
      await cdpSend('Runtime.evaluate', {
        expression: `new Promise(function(r){try{if(typeof window.__kashSetProgress==='function'){window.__kashSetProgress(${progress.toFixed(5)});}}catch(e){}requestAnimationFrame(function(){r(true);});})`,
        awaitPromise: true,
      });
      const shot = await cdpSend('Page.captureScreenshot', { format: 'png' });
      const b64 = typeof shot.data === 'string' ? shot.data : '';
      if (!b64) throw new Error('Falha ao capturar frame da animação UI.');
      const framePath = path.join(tmpDir, `frame_${String(f).padStart(4, '0')}.png`);
      await fsp.writeFile(framePath, Buffer.from(b64, 'base64'));
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        String(fps),
        '-i',
        path.join(tmpDir, 'frame_%04d.png'),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-an',
        outMp4,
      ],
      params.signal ? { timeout: 45000, signal: params.signal } : { timeout: 45000 }
    );

    const videoBuffer = await fsp.readFile(outMp4);
    return {
      videoBuffer,
      mimeType: 'video/mp4',
      filename: `kash_uimotion_${Date.now().toString().slice(-6)}.mp4`,
      durationSeconds: duration,
      aspectRatio: params.aspectRatio,
      modelUsed: 'kash-ui-motion/cdp-24fps',
    };
  } finally {
    try {
      ws?.close();
    } catch {
      // ignore
    }
    try {
      if (chromeProc && !(chromeProc as { killed?: boolean }).killed) {
        (chromeProc as { kill: (sig: string) => void }).kill('SIGKILL');
      }
    } catch {
      // ignore
    }
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function generateUniversalVideo(params: {
  prompt: string;
  aspectRatio?: string;
  durationSeconds?: number;
  model?: string;
  filter?: string;
  speed?: number;
  captionText?: string;
  useUploadedImage?: boolean;
  attachments?: MessageAttachment[];
  signal?: AbortSignal;
}): Promise<{
  videoBuffer: Buffer;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  aspectRatio: string;
  modelUsed: string;
  srtContent?: string;
}> {
  if (params.signal?.aborted) {
    const err = new Error('Geração de vídeo cancelada.');
    err.name = 'AbortError';
    throw err;
  }

  const allowedRatios = ['16:9', '9:16', '1:1'];
  const safeRatio = allowedRatios.includes(params.aspectRatio || '')
    ? params.aspectRatio!
    : '16:9';
  const duration = Math.min(5, Math.max(2, Math.round(params.durationSeconds || 3)));
  const dims = resolveVideoDimensions(safeRatio);
  const selectedModel = (params.model || 'auto').toLowerCase();
  const safeFilter = (params.filter || 'original').toLowerCase();
  const safeSpeed = Math.min(1.5, Math.max(0.75, Number(params.speed || 1)));
  const { scenePrompt, inlineCaption } = extractCapCutPromptParts(params.prompt || '');
  const cleanCaption = (params.captionText || inlineCaption || '').trim();

  const hasAttachedVideo = Boolean(
    params.attachments?.some(
      (a) =>
        a.dataBase64 &&
        (a.mimeType?.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(a.name || ''))
    )
  );
  const attachedImages = (params.attachments || []).filter(
    (a) => a.dataBase64 && a.mimeType?.startsWith('image/')
  );
  const hasMultipleImages = attachedImages.length > 1;
  const attachedImg = attachedImages[0];
  const hasRefImage = Boolean(attachedImg?.dataBase64) && params.useUploadedImage !== false;

  const isDirectCapCutMediaEdit =
    hasAttachedVideo ||
    (hasMultipleImages && params.useUploadedImage !== false) ||
    (hasRefImage &&
      /\b(slideshow|montagem de fotos?|apenas legenda|s[oó] legenda|sem ia|foto est[aá]tica)\b/i.test(
        params.prompt || ''
      ));

  const englishPrompt = await translateVideoPromptToEnglish(
    scenePrompt || 'Cinematic smooth motion scene, high detail'
  );

  if (isDirectCapCutMediaEdit) {
    const edited = await processVideoWithFfmpegCapCut({
      prompt: englishPrompt,
      aspectRatio: safeRatio,
      durationSeconds: duration,
      filter: safeFilter,
      speed: safeSpeed,
      captionText: cleanCaption,
      attachments: params.attachments,
      useUploadedImage: params.useUploadedImage,
      signal: params.signal,
    });
    return {
      ...edited,
      ...(cleanCaption
        ? { srtContent: buildSrtCaption(cleanCaption, edited.durationSeconds) }
        : {}),
    };
  }

  // Real frame-by-frame UI Motion animation for Android, iOS, One UI & App showcase demos
  if (
    selectedModel === 'ui-motion' ||
    (!hasAttachedVideo && !hasRefImage && isUiMotionRequest(params.prompt || ''))
  ) {
    const uiVid = await renderUiMotionAnimationToMp4({
      prompt: scenePrompt || params.prompt || 'Interface moderna Android/iOS',
      aspectRatio: safeRatio,
      durationSeconds: duration,
      signal: params.signal,
    });
    const needsPost =
      safeFilter !== 'original' || Math.abs(safeSpeed - 1) > 0.02 || Boolean(cleanCaption);
    if (needsPost) {
      const postEdited = await processVideoWithFfmpegCapCut({
        prompt: englishPrompt,
        aspectRatio: safeRatio,
        durationSeconds: uiVid.durationSeconds,
        filter: safeFilter,
        speed: safeSpeed,
        captionText: cleanCaption,
        inputVideoBuffer: uiVid.videoBuffer,
        inputVideoMimeType: uiVid.mimeType,
        signal: params.signal,
      });
      return {
        ...postEdited,
        modelUsed: `${uiVid.modelUsed}+capcut-studio`,
        ...(cleanCaption
          ? { srtContent: buildSrtCaption(cleanCaption, postEdited.durationSeconds) }
          : {}),
      };
    }
    return uiVid;
  }

  const tryOmniFlash = async () => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      throw new Error('GEMINI_API_KEY ausente');
    }
    if (omniVideoCooldownUntil > Date.now()) {
      throw new Error('Gemini Omni em pausa temporária');
    }

    const omniDuration = `${Math.min(15, Math.max(3, duration))}s`;
    const omniRatio = safeRatio === '9:16' ? '9:16' : '16:9';
    const inputPayload =
      hasRefImage && attachedImg?.dataBase64
        ? [
            {
              type: 'image' as const,
              mime_type: attachedImg.mimeType || 'image/png',
              data: stripBase64DataPrefix(attachedImg.dataBase64),
            },
            {
              type: 'text' as const,
              text: englishPrompt,
            },
          ]
        : englishPrompt;

    try {
      const interaction = await v1BetaAi.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          input: inputPayload,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: omniRatio,
            duration: omniDuration,
            resolution: '720p',
          },
        },
        { timeout: 60000, signal: params.signal }
      );

      const videoPart = interaction.output_video;
      let videoBuffer: Buffer | null = null;
      let mimeType = videoPart?.mime_type || 'video/mp4';

      if (videoPart?.data) {
        videoBuffer = Buffer.from(videoPart.data, 'base64');
      } else if (
        videoPart?.uri &&
        videoPart.uri.startsWith('https://generativelanguage.googleapis.com/')
      ) {
        const dlSig = composeToolSignal(params.signal, 30000);
        try {
          const vidRes = await fetch(videoPart.uri, {
            headers: {
              'x-goog-api-key': process.env.GEMINI_API_KEY || '',
            },
            signal: dlSig.signal,
          });
          if (vidRes.ok) {
            videoBuffer = Buffer.from(await vidRes.arrayBuffer());
            mimeType = vidRes.headers.get('content-type') || mimeType;
          }
        } finally {
          dlSig.cleanup();
        }
      }

      if (!videoBuffer || videoBuffer.byteLength < 4096) {
        throw new Error('Gemini Omni retornou vídeo vazio.');
      }

      return {
        videoBuffer,
        mimeType: mimeType.includes('webm') ? 'video/webm' : 'video/mp4',
        filename: `kash_video_${Date.now().toString().slice(-6)}.mp4`,
        durationSeconds: Math.min(15, Math.max(3, duration)),
        aspectRatio: safeRatio,
        modelUsed: 'gemini-omni-1.2-flash',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/400|403|404|429|permission|quota|not found|unsupported|billing|paid/i.test(msg)) {
        omniVideoCooldownUntil = Date.now() + 5 * 60_000;
      }
      throw err;
    }
  };

  const tryLtxDistilled = async () => {
    const host = 'https://lightricks-ltx-video-distilled.hf.space';
    if ((freeVideoSpaceCooldown.get(host) || 0) > Date.now()) {
      throw new Error(`Motor ${host} em pausa temporária`);
    }
    let fileData: { path: string; meta: { _type: string } } | null = null;
    if (hasRefImage && attachedImg?.dataBase64) {
      fileData = await uploadImageToGradioSpace(
        host,
        Buffer.from(stripBase64DataPrefix(attachedImg.dataBase64), 'base64'),
        attachedImg.name || 'frame.png',
        attachedImg.mimeType || 'image/png',
        params.signal
      );
    }
    const endpointPath = fileData ? 'image_to_video' : 'text_to_video';
    const mode = fileData ? 'image-to-video' : 'text-to-video';
    const res = await callGradioVideoSpace({
      host,
      endpointPath,
      data: [
        englishPrompt,
        'worst quality, inconsistent motion, blurry, jittery, distorted, static freeze frame',
        fileData,
        null,
        dims.ltxHeight,
        dims.ltxWidth,
        mode,
        duration,
        9,
        Math.floor(Math.random() * 100000),
        true,
        1,
        true,
      ],
      timeoutMs: 70000,
      signal: params.signal,
    });
    const ext = res.mimeType === 'video/webm' ? 'webm' : 'mp4';
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: 'ltx-video-distilled',
    };
  };

  const tryWan21 = async () => {
    const host = 'https://multimodalart-wan2-1-fast.hf.space';
    if ((freeVideoSpaceCooldown.get(host) || 0) > Date.now()) {
      throw new Error(`Motor ${host} em pausa temporária`);
    }
    const keyframe = await generateFreeKeyframeImage({
      englishPrompt,
      width: dims.wanWidth,
      height: dims.wanHeight,
      attachments: params.attachments,
      useUploadedImage: params.useUploadedImage,
    });
    const fileData = await uploadImageToGradioSpace(
      host,
      keyframe.buffer,
      keyframe.filename,
      keyframe.mimeType,
      params.signal
    );
    const res = await callGradioVideoSpace({
      host,
      endpointPath: 'generate_video',
      data: [
        fileData,
        englishPrompt,
        dims.wanHeight,
        dims.wanWidth,
        'bright tones, overexposed, static, blurred details, worst quality, low quality',
        duration,
        1,
        4,
        Math.floor(Math.random() * 100000),
        true,
      ],
      timeoutMs: 75000,
      signal: params.signal,
    });
    const ext = res.mimeType === 'video/webm' ? 'webm' : 'mp4';
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: 'wan-2.1-fast',
    };
  };

  const tryLtx23 = async () => {
    const host = 'https://lightricks-ltx-2-3.hf.space';
    if ((freeVideoSpaceCooldown.get(host) || 0) > Date.now()) {
      throw new Error(`Motor ${host} em pausa temporária`);
    }
    const keyframe = await generateFreeKeyframeImage({
      englishPrompt,
      width: dims.wanWidth,
      height: dims.wanHeight,
      attachments: params.attachments,
      useUploadedImage: params.useUploadedImage,
    });
    const fileData = await uploadImageToGradioSpace(
      host,
      keyframe.buffer,
      keyframe.filename,
      keyframe.mimeType,
      params.signal
    );
    const res = await callGradioVideoSpace({
      host,
      endpointPath: 'generate_video',
      data: [
        fileData,
        englishPrompt,
        duration,
        false,
        Math.floor(Math.random() * 1000),
        true,
        dims.wanHeight,
        dims.wanWidth,
      ],
      timeoutMs: 75000,
      signal: params.signal,
    });
    const ext = res.mimeType === 'video/webm' ? 'webm' : 'mp4';
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: 'ltx-2.3',
    };
  };

  const tryCogVideoX = async () => {
    const host = 'https://zai-org-cogvideox-5b-space.hf.space';
    if ((freeVideoSpaceCooldown.get(host) || 0) > Date.now()) {
      throw new Error(`Motor ${host} em pausa temporária`);
    }
    let imageInput: { path: string; meta: { _type: string } } | null = null;
    if (hasRefImage && attachedImg?.dataBase64) {
      imageInput = await uploadImageToGradioSpace(
        host,
        Buffer.from(stripBase64DataPrefix(attachedImg.dataBase64), 'base64'),
        attachedImg.name || 'frame.png',
        attachedImg.mimeType || 'image/png',
        params.signal
      );
    }
    const res = await callGradioVideoSpace({
      host,
      endpointPath: 'generate',
      data: [
        englishPrompt,
        imageInput,
        null,
        0.8,
        Math.floor(Math.random() * 100000),
        false,
        true,
      ],
      timeoutMs: 85000,
      signal: params.signal,
    });
    const ext = res.mimeType === 'video/webm' ? 'webm' : 'mp4';
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: Math.max(duration, 4),
      aspectRatio: safeRatio,
      modelUsed: 'cogvideox-5b',
    };
  };

  const orderedProviders =
    selectedModel === 'wan-2.1'
      ? [tryWan21, tryLtxDistilled, tryLtx23, tryCogVideoX, tryOmniFlash]
      : selectedModel === 'ltx-video'
      ? [tryLtxDistilled, tryLtx23, tryWan21, tryCogVideoX, tryOmniFlash]
      : [tryOmniFlash, tryLtxDistilled, tryWan21, tryLtx23, tryCogVideoX];

  let generated: {
    videoBuffer: Buffer;
    mimeType: string;
    filename: string;
    durationSeconds: number;
    aspectRatio: string;
    modelUsed: string;
  } | null = null;
  let lastProviderError: unknown = null;

  for (const runner of orderedProviders) {
    if (params.signal?.aborted) {
      const err = new Error('Geração de vídeo cancelada.');
      err.name = 'AbortError';
      throw err;
    }
    try {
      generated = await runner();
      break;
    } catch (err) {
      if (params.signal?.aborted) {
        throw err;
      }
      lastProviderError = err;
    }
  }

  if (!generated) {
    if (hasRefImage) {
      const photoMotion = await processVideoWithFfmpegCapCut({
        prompt: englishPrompt,
        aspectRatio: safeRatio,
        durationSeconds: duration,
        filter: safeFilter,
        speed: safeSpeed,
        captionText: cleanCaption,
        attachments: params.attachments,
        useUploadedImage: params.useUploadedImage,
        signal: params.signal,
      });
      return {
        ...photoMotion,
        modelUsed: 'capcut-studio/photo-motion',
        ...(cleanCaption
          ? { srtContent: buildSrtCaption(cleanCaption, photoMotion.durationSeconds) }
          : {}),
      };
    }

    const detail = lastProviderError instanceof Error ? lastProviderError.message : 'Motores indisponíveis';
    console.warn('[Video Engine] Todos os provedores reais de vídeo falharam:', detail);
    throw new Error(
      'Os motores externos de vídeo por IA estão indisponíveis no momento (ou exigem faturamento ativo). Você também pode anexar fotos/vídeos para edição no CapCut Studio ou solicitar uma Animação UI de Aplicativo.'
    );
  }

  // Apply CapCut Studio finishing pass when CapCut Studio is active or user requested filter/speed/captions
  const needsCapCutPost =
    selectedModel === 'capcut-studio' ||
    safeFilter !== 'original' ||
    Math.abs(safeSpeed - 1) > 0.02 ||
    Boolean(cleanCaption) ||
    generated.aspectRatio !== safeRatio;

  if (needsCapCutPost) {
    const postEdited = await processVideoWithFfmpegCapCut({
      prompt: englishPrompt,
      aspectRatio: safeRatio,
      durationSeconds: generated.durationSeconds,
      filter: safeFilter,
      speed: safeSpeed,
      captionText: cleanCaption,
      inputVideoBuffer: generated.videoBuffer,
      inputVideoMimeType: generated.mimeType,
      signal: params.signal,
    });
    return {
      ...postEdited,
      modelUsed: `${generated.modelUsed}+capcut-studio`,
      ...(cleanCaption
        ? { srtContent: buildSrtCaption(cleanCaption, postEdited.durationSeconds) }
        : {}),
    };
  }

  return generated;
}

async function analyzeAttachmentsVisually(params: {
  question: string;
  attachments: MessageAttachment[];
}): Promise<string> {
  const imageParts: Part[] = [];
  for (const att of params.attachments) {
    if (att.dataBase64 && att.mimeType?.startsWith('image/')) {
      imageParts.push({
        inlineData: { data: stripBase64DataPrefix(att.dataBase64), mimeType: att.mimeType },
      });
    }
  }
  if (!imageParts.length) {
    return 'Nenhuma imagem foi anexada nesta conversa.';
  }

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            ...imageParts,
            {
              text: `${params.question || 'Descreva a imagem em detalhes e transcreva todo texto visível (OCR) fielmente.'}`,
            },
          ],
        },
      ],
    })
  );
  return (response.text || '').trim() || 'Imagem analisada sem texto identificável.';
}

export async function enrichAttachmentsForAnyModel(
  attachments: MessageAttachment[],
  modelSupportsNativeVision: boolean
): Promise<MessageAttachment[]> {
  if (!attachments.length) return attachments;

  return Promise.all(
    attachments.map(async (att) => {
      if (att.textPreview && att.textPreview.trim()) {
        return att;
      }

      if (att.mimeType?.startsWith('image/') && att.dataBase64) {
        if (modelSupportsNativeVision) return att;
        // Enable vision/OCR reading even on text-only models (e.g. Groq / OpenRouter text models)
        if (process.env.GEMINI_API_KEY?.trim()) {
          try {
            const visualText = await analyzeAttachmentsVisually({
              question:
                'Descreva esta imagem detalhadamente e realize OCR completo de todo texto, código, números ou tabelas visíveis.',
              attachments: [att],
            });
            return {
              ...att,
              textPreview: `[Análise Visual e OCR da imagem ${att.name}]:\n${visualText}`,
            };
          } catch {
            return att;
          }
        }
        return att;
      }

      if (att.mimeType?.startsWith('audio/') && att.dataBase64) {
        if (process.env.GEMINI_API_KEY?.trim()) {
          try {
            const transcript = await transcribeAudioBufferWithGemini(
              att.dataBase64,
              att.mimeType
            );
            return {
              ...att,
              textPreview: `[Transcrição automática do áudio ${att.name}]:\n${transcript}`,
            };
          } catch {
            return att;
          }
        }
        return att;
      }

      // PDF, DOCX, XLSX, ZIP, CSV, code files -> server extraction for ALL AI models
      const extracted = await extractServerAttachmentText(att);
      if (extracted) {
        return {
          ...att,
          textPreview: extracted,
        };
      }
      return att;
    })
  );
}

interface UniversalToolDef {
  name: string;
  description: string;
  parametersJsonSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  geminiParams: {
    type: Type;
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const UNIVERSAL_TOOL_DEFS: UniversalToolDef[] = [
  {
    name: 'web_search',
    description:
      'Pesquisa em tempo real na internet para notícias, documentação técnica, preços, eventos recentes e verificação de fatos. Sempre use antes de afirmar informações atuais.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Termos objetivos de busca na web.' },
      },
      required: ['query'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Termos objetivos de busca na web.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_webpage',
    description:
      'Abre uma URL pública específica e extrai seu título, conteúdo textual limpo e links principais para análise aprofundada.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL pública completa iniciando com https://.' },
      },
      required: ['url'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: 'URL pública completa iniciando com https://.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'generate_image',
    description:
      'Gera novas imagens ou EDITA/APRIMORA fotos anexadas (upscale real para 4K/HD preservando a foto original, remoção real de fundo transparente e variações) no motor visual KASH IA.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Descrição visual detalhada da foto, aprimoramento 4K, remoção de fundo ou criação.' },
        style: {
          type: 'string',
          enum: ['padrao', 'logo', 'ilustracao', 'realista', 'banner', '3d', 'cinematografico', 'remover_fundo', 'aprimorar_4k', 'variacao'],
          description: 'Estilo ou modo de edição visual (use aprimorar_4k para remasterizar em 4K e remover_fundo ao remover fundo).',
        },
        model: {
          type: 'string',
          enum: ['auto', 'flux-schnell', 'gemini-imagen', 'sd-3.5'],
          description: 'Motor de geração de fotos: auto, flux-schnell, gemini-imagen ou sd-3.5.',
        },
        aspectRatio: {
          type: 'string',
          enum: ['1:1', '16:9', '9:16', '4:3', '3:4'],
          description: 'Proporção da imagem.',
        },
        quality: {
          type: 'string',
          enum: ['padrao', 'alta'],
          description: 'Use "alta" sempre que pedir 4K, HD, upscale, nitidez ou aprimoramento.',
        },
        useUploadedImage: {
          type: 'boolean',
          description: 'SEMPRE true ao aprimorar para 4K/HD, restaurar, remover fundo ou editar a imagem enviada pelo usuário.',
        },
      },
      required: ['prompt'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: 'Descrição visual detalhada da foto, aprimoramento 4K, remoção de fundo ou criação.' },
        style: {
          type: Type.STRING,
          description: 'padrao, logo, ilustracao, realista, banner, 3d, cinematografico, remover_fundo, aprimorar_4k ou variacao.',
        },
        model: {
          type: Type.STRING,
          description: 'auto, flux-schnell, gemini-imagen ou sd-3.5.',
        },
        aspectRatio: {
          type: Type.STRING,
          description: '1:1, 16:9, 9:16, 4:3 ou 3:4.',
        },
        quality: {
          type: Type.STRING,
          description: 'padrao ou alta (use alta para 4K/aprimoramento).',
        },
        useUploadedImage: {
          type: Type.BOOLEAN,
          description: 'SEMPRE true para aprimorar 4K, remover fundo ou editar a foto enviada pelo usuário.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'generate_video',
    description:
      'Cria vídeos MP4 reais com IA (Gemini Omni, LTX-Video, Wan 2.1), gera animações reais quadro a quadro de interfaces Android, iOS, One UI e apps (model="ui-motion") ou edita mídia enviada no CapCut Studio (filtros, velocidade, legendas). Nunca simula imagem estática como vídeo.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Descrição da cena, animação UI (Android/iOS/One UI/app) ou edição estilo CapCut.',
        },
        model: {
          type: 'string',
          enum: ['auto', 'ui-motion', 'capcut-studio', 'ltx-video', 'wan-2.1'],
          description: 'Motor: ui-motion (animação real de interface/app em MP4), capcut-studio (edição mídia), ltx-video, wan-2.1 ou auto.',
        },
        aspectRatio: {
          type: 'string',
          enum: ['16:9', '9:16', '1:1'],
          description: 'Proporção do vídeo (16:9 horizontal, 9:16 Reels/Mobile, 1:1 quadrado).',
        },
        durationSeconds: {
          type: 'number',
          description: 'Duração desejada em segundos (entre 2 e 5). Padrão: 3.',
        },
        filter: {
          type: 'string',
          enum: ['original', 'cinematografico', 'vibrante', 'pb', 'neon'],
          description: 'Filtro visual estilo CapCut.',
        },
        speed: {
          type: 'number',
          description: 'Velocidade de reprodução (0.75, 1, 1.25 ou 1.5).',
        },
        captionText: {
          type: 'string',
          description: 'Texto curto de legenda/gancho para gravar sobre o vídeo no estilo CapCut.',
        },
        useUploadedImage: {
          type: 'boolean',
          description: 'True para animar ou editar imagem/vídeo enviado pelo usuário neste turno.',
        },
      },
      required: ['prompt'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description: 'Descrição da cena, animação UI ou edição CapCut.',
        },
        model: {
          type: Type.STRING,
          description: 'auto, ui-motion, capcut-studio, ltx-video ou wan-2.1.',
        },
        aspectRatio: {
          type: Type.STRING,
          description: '16:9, 9:16 ou 1:1.',
        },
        durationSeconds: {
          type: Type.NUMBER,
          description: 'Duração em segundos (2 a 5).',
        },
        filter: {
          type: Type.STRING,
          description: 'original, cinematografico, vibrante, pb ou neon.',
        },
        speed: {
          type: Type.NUMBER,
          description: 'Velocidade (0.75, 1, 1.25 ou 1.5).',
        },
        captionText: {
          type: Type.STRING,
          description: 'Legenda curta opcional para exibir sobre o vídeo.',
        },
        useUploadedImage: {
          type: Type.BOOLEAN,
          description: 'True para animar/editar mídia enviada.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'generate_audio',
    description:
      'Gera arquivo de áudio real (WAV/MP3) para reprodução e download no chat: narração com voz natural (mode="tts"), diálogo multi-voz (mode="dialogue") ou trilha/efeito sonoro via Lyria (mode="music").',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['tts', 'dialogue', 'music'],
          description: 'tts (narração), dialogue (múltiplos locutores) ou music (trilha/SFX).',
        },
        text: {
          type: 'string',
          description: 'Texto falado (para tts/dialogue) ou descrição sonora/musical detalhada.',
        },
        voice: {
          type: 'string',
          enum: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'],
          description: 'Voz natural para narração (tts).',
        },
        style: {
          type: 'string',
          description: 'Estilo de entonação, ex: "Calmo e profissional", "Empolgado".',
        },
        language: {
          type: 'string',
          enum: ['pt-BR', 'en-US', 'es-ES', 'fr-FR'],
          description: 'Idioma da locução (pt-BR, en-US, es-ES ou fr-FR).',
        },
        speakers: {
          type: 'array',
          description: 'Lista de locutores quando mode="dialogue".',
          items: {
            type: 'object',
            properties: {
              speaker: { type: 'string' },
              voice: { type: 'string', enum: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] },
            },
            required: ['speaker', 'voice'],
          },
        },
      },
      required: ['text'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: 'tts, dialogue ou music.' },
        text: { type: Type.STRING, description: 'Texto para fala ou prompt musical.' },
        voice: { type: Type.STRING, description: 'Kore, Puck, Charon, Fenrir ou Zephyr.' },
        style: { type: Type.STRING, description: 'Estilo de voz opcional.' },
        language: { type: Type.STRING, description: 'pt-BR, en-US, es-ES ou fr-FR.' },
        speakers: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              speaker: { type: Type.STRING },
              voice: { type: Type.STRING },
            },
          },
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'analyze_uploaded_image',
    description:
      'Extrai texto (OCR) e analisa detalhes visuais de imagens enviadas pelo usuário.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'O que investigar ou extrair da imagem.' },
      },
      required: ['question'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        question: { type: Type.STRING, description: 'O que investigar ou extrair da imagem.' },
      },
      required: ['question'],
    },
  },
  {
    name: 'generate_document',
    description:
      'Gera e armazena REALMENTE um arquivo executivo para download no servidor em PDF, DOCX, XLSX, PPTX, CSV, TXT, MD, HTML ou ZIP. Para PDF e DOCX, prefira estruturar com `title`, `subtitle` e array `sections` contendo `heading`, `body`, `bullets` e `table` (headers + rows) para renderização visual premium.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'html', 'zip'],
        },
        filename: { type: 'string', description: 'Nome do arquivo com extensão.' },
        title: { type: 'string', description: 'Título principal do documento.' },
        subtitle: { type: 'string', description: 'Subtítulo ou resumo introdutório no cabeçalho.' },
        content: { type: 'string', description: 'Texto introdutório ou conteúdo em Markdown limpo (headings, listas, tabelas).' },
        sections: {
          type: 'array',
          description: 'Seções estruturadas com título, texto, tópicos e tabela opcional.',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              body: { type: 'string' },
              bullets: { type: 'array', items: { type: 'string' } },
              table: {
                type: 'object',
                properties: {
                  headers: { type: 'array', items: { type: 'string' } },
                  rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                },
              },
            },
          },
        },
        sheets: {
          type: 'array',
          description: 'Abas de planilha para XLSX ou CSV.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              columns: { type: 'array', items: { type: 'string' } },
              rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
        slides: {
          type: 'array',
          description: 'Slides estruturados para PPTX.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              subtitle: { type: 'string' },
              body: { type: 'string' },
              bullets: { type: 'array', items: { type: 'string' } },
              notes: { type: 'string' },
            },
          },
        },
        files: {
          type: 'array',
          description: 'Lista de arquivos { path, content } para gerar pacote ZIP multi-arquivo.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              content: { type: 'string' },
            },
            required: ['path', 'content'],
          },
        },
        projectName: { type: 'string', description: 'Nome do projeto na Biblioteca.' },
      },
      required: ['format', 'filename'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        format: {
          type: Type.STRING,
          description: 'Formato real: pdf, docx, xlsx, pptx, csv, txt, md, html ou zip.',
        },
        filename: { type: Type.STRING, description: 'Nome do arquivo com extensão.' },
        title: { type: Type.STRING },
        subtitle: { type: Type.STRING },
        content: { type: Type.STRING },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              body: { type: Type.STRING },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
        sheets: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              columns: { type: Type.ARRAY, items: { type: Type.STRING } },
              rows: { type: Type.ARRAY, items: { type: Type.ARRAY, items: { type: Type.STRING } } },
            },
          },
        },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              body: { type: Type.STRING },
              bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
        files: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ['path', 'content'],
          },
        },
        projectName: { type: Type.STRING },
      },
      required: ['format', 'filename'],
    },
  },
  {
    name: 'create_project',
    description:
      'Cria um aplicativo, site completo ou projeto multi-arquivo real e executável (HTML/CSS/JS, React JSX ou PWA) na Biblioteca do usuário E gera automaticamente o pacote ZIP completo para download. Entregue código 100% completo, responsivo (390px a 1440px), sem TODOs ou URLs quebradas, com dados realistas em português, interações reais e persistência localStorage segura. Suporta estrutura Android APK (Capacitor/Gradle) quando solicitada.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string', description: 'Nome do projeto/aplicativo.' },
        files: {
          type: 'array',
          description: 'Lista completa de arquivos do projeto com caminho e código.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string' },
              content: { type: 'string' },
            },
            required: ['path', 'content'],
          },
        },
        includeAndroidApkStructure: {
          type: 'boolean',
          description: 'Se true, inclui capacitor.config.json, AndroidManifest.xml, build.gradle e BUILD_ANDROID_APK.md.',
        },
        androidPackageId: {
          type: 'string',
          description: 'Ex: com.kashia.meuapp',
        },
      },
      required: ['projectName', 'files'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        projectName: { type: Type.STRING },
        files: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              path: { type: Type.STRING },
              content: { type: Type.STRING },
            },
            required: ['path', 'content'],
          },
        },
        includeAndroidApkStructure: { type: Type.BOOLEAN },
        androidPackageId: { type: Type.STRING },
      },
      required: ['projectName', 'files'],
    },
  },
  {
    name: 'workspace_file_manager',
    description:
      'Lista, lê, atualiza ou converte arquivos salvos na Biblioteca/Área de Trabalho do usuário (ex: converter para PDF, DOCX, XLSX, PPTX, HTML, TXT ou ZIP, ou editar código existente).',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'read', 'update', 'convert'] },
        fileId: { type: 'number', description: 'ID do arquivo na Biblioteca.' },
        filename: { type: 'string', description: 'Nome parcial ou exato do arquivo.' },
        newContent: { type: 'string', description: 'Novo conteúdo completo para update.' },
        targetFormat: {
          type: 'string',
          enum: ['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'html', 'zip'],
        },
        confirmed: {
          type: 'boolean',
          description: 'Necessário true para sobrescrever conteúdo existente.',
        },
      },
      required: ['action'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING },
        fileId: { type: Type.NUMBER },
        filename: { type: Type.STRING },
        newContent: { type: Type.STRING },
        targetFormat: { type: Type.STRING },
        confirmed: { type: Type.BOOLEAN },
      },
      required: ['action'],
    },
  },
  {
    name: 'execute_code_sandbox',
    description:
      'Executa código JavaScript, TypeScript, Python 3 ou valida JSON em sandbox isolado seguro no servidor, podendo rodar testes automatizados (`testCode`) para verificar lógica e corrigir erros.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Código JavaScript, TypeScript, Python ou JSON para executar/validar.' },
        language: { type: 'string', enum: ['javascript', 'typescript', 'python', 'json'] },
        testCode: { type: 'string', description: 'Testes unitários opcionais executados após o código (assert/console).' },
      },
      required: ['code'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        code: { type: Type.STRING },
        language: { type: Type.STRING },
        testCode: { type: Type.STRING },
      },
      required: ['code'],
    },
  },
  {
    name: 'smart_calculator',
    description:
      'Executa cálculos matemáticos exatos, porcentagens, juros compostos (jurosCompostos(capital, taxaPct, meses)), médias (media(...)) e expressões científicas.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Expressão matemática, ex: "(1250 * 1.18) + pct(500, 15)" ou "jurosCompostos(1000, 2, 12)".',
        },
      },
      required: ['expression'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        expression: { type: Type.STRING },
      },
      required: ['expression'],
    },
  },
  {
    name: 'generate_diagram',
    description:
      'Cria diagramas, fluxogramas, arquitetura ou mapas mentais em sintaxe Mermaid e opcionalmente salva um visualizador HTML interativo para download.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        mermaidCode: { type: 'string', description: 'Código Mermaid válido (flowchart TD, sequenceDiagram, etc).' },
        saveInteractiveHtml: { type: 'boolean' },
      },
      required: ['title', 'mermaidCode'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        mermaidCode: { type: Type.STRING },
        saveInteractiveHtml: { type: Type.BOOLEAN },
      },
      required: ['title', 'mermaidCode'],
    },
  },
  {
    name: 'create_prompt_pack',
    description:
      'Cria e opcionalmente salva um pacote profissional de engenharia de prompts em Markdown (.md) pronto para copiar ou exportar.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        targetAi: { type: 'string', description: 'Ex: KASH IA, Gemini, ChatGPT, Claude, Midjourney.' },
        promptContent: { type: 'string', description: 'Texto completo do prompt estruturado.' },
        saveFile: { type: 'boolean' },
      },
      required: ['title', 'promptContent'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        targetAi: { type: Type.STRING },
        promptContent: { type: Type.STRING },
        saveFile: { type: Type.BOOLEAN },
      },
      required: ['title', 'promptContent'],
    },
  },
  {
    name: 'create_project_plan',
    description:
      'Organiza metas, fases, tarefas, prioridades e responsáveis em um plano estruturado e gera arquivo XLSX ou Markdown para acompanhamento.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        projectTitle: { type: 'string' },
        exportFormat: { type: 'string', enum: ['xlsx', 'md', 'pdf'] },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fase: { type: 'string' },
              tarefa: { type: 'string' },
              prioridade: { type: 'string' },
              prazo: { type: 'string' },
              status: { type: 'string' },
            },
            required: ['tarefa'],
          },
        },
      },
      required: ['projectTitle', 'tasks'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        projectTitle: { type: Type.STRING },
        exportFormat: { type: Type.STRING },
        tasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              fase: { type: Type.STRING },
              tarefa: { type: Type.STRING },
              prioridade: { type: Type.STRING },
              prazo: { type: Type.STRING },
              status: { type: Type.STRING },
            },
            required: ['tarefa'],
          },
        },
      },
      required: ['projectTitle', 'tasks'],
    },
  },
  {
    name: 'call_integration',
    description:
      'Lista ou aciona uma integração externa configurada pelo usuário no módulo KASH Connect (APIs REST, Webhooks ou RSS públicos). Use action="list" primeiro se não souber o ID ou nome. Métodos mutáveis (POST/PUT/PATCH/DELETE) exigem confirmed=true aprovado pelo usuário.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'call'] },
        integrationId: { type: 'number', description: 'ID da integração no KASH Connect.' },
        integrationName: { type: 'string', description: 'Nome parcial ou exato da integração.' },
        payloadJson: { type: 'string', description: 'JSON string opcional para body POST/PUT/PATCH.' },
        queryParamsJson: {
          type: 'string',
          description: 'JSON string opcional com parâmetros de query (ex: {"q":"teste"}).',
        },
        confirmed: {
          type: 'boolean',
          description: 'Necessário true (confirmado pelo usuário) para executar métodos POST, PUT, PATCH ou DELETE.',
        },
      },
      required: ['action'],
    },
    geminiParams: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING },
        integrationId: { type: Type.NUMBER },
        integrationName: { type: Type.STRING },
        payloadJson: { type: Type.STRING },
        queryParamsJson: { type: Type.STRING },
        confirmed: { type: Type.BOOLEAN },
      },
      required: ['action'],
    },
  },
];

export function getGeminiFunctionDeclarations(): FunctionDeclaration[] {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.geminiParams as FunctionDeclaration['parameters'],
  }));
}

export function getOpenAITools() {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parametersJsonSchema,
    },
  }));
}

export function getAnthropicTools() {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parametersJsonSchema,
  }));
}

export async function executeKashTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: KashToolContext
): Promise<KashToolResult> {
  const startedAt = Date.now();
  const label = TOOL_LABELS[toolName] || toolName;
  ctx.onToolEvent?.({ toolName, label, status: 'running' });

  const registerSavedFile = (file: WorkspaceFileRow) => {
    ctx.collectedSavedFiles.push(file);
    ctx.onFileCreated?.(file);
  };

  const denyToolAccess = (reason: string, requiredPlan?: string): KashToolResult => {
    logToolAudit({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      modelId: ctx.modelId,
      toolName,
      status: 'blocked',
      durationMs: Date.now() - startedAt,
      detail: reason,
    });
    ctx.onToolEvent?.({ toolName, label, status: 'error', detail: reason });
    return {
      ok: false,
      data: {
        error: reason,
        upgradeRequired: true,
        requiredPlan: requiredPlan || 'pro',
      },
    };
  };

  try {
    if (ctx.signal?.aborted) {
      const abortErr = new Error('Execução de ferramenta cancelada pelo usuário.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    checkToolRateLimit(ctx.userId, 'tool');

    if (toolName === 'web_search') {
      const access = await checkUserFeatureAccess(ctx.userId, 'web_search');
      if (!access.allowed) {
        return denyToolAccess(access.reason || 'Pesquisa na Web bloqueada para este plano.', access.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, 'web');
      const query = String(rawArgs.query || '').trim();
      const result = await runRealWebSearch(query, ctx.signal);
      for (const s of result.sources) {
        if (!ctx.collectedSources.has(s.uri)) {
          ctx.collectedSources.set(s.uri, s);
        }
      }
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: query,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: `${result.sources.length} fontes encontradas`,
      });
      return { ok: true, data: result };
    }

    if (toolName === 'read_webpage') {
      const access = await checkUserFeatureAccess(ctx.userId, 'web_search');
      if (!access.allowed) {
        return denyToolAccess(access.reason || 'Leitura web bloqueada para este plano.', access.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, 'web');
      const url = String(rawArgs.url || '').trim();
      const page = await runReadWebpage(url, ctx.signal);
      if (!ctx.collectedSources.has(page.url)) {
        ctx.collectedSources.set(page.url, { title: page.title, uri: page.url });
      }
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: page.url,
      });
      ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: page.title });
      return { ok: true, data: page };
    }

    if (toolName === 'generate_image') {
      const imgQuota = await checkUserQuota(ctx.userId, 'image');
      if (!imgQuota.allowed) {
        return denyToolAccess(
          imgQuota.reason || 'Limite diário de criação de imagens atingido.',
          'pro'
        );
      }
      checkToolRateLimit(ctx.userId, 'image');
      const prompt = String(rawArgs.prompt || '').trim();
      if (!prompt) throw new Error('Prompt visual vazio.');
      const intentCorpus = `${ctx.userMessage || ''} ${prompt}`.trim().toLowerCase();
      const hasAttachedImg = ctx.attachments.some(
        (a) => Boolean(a?.dataBase64) && Boolean(a?.mimeType?.startsWith('image/'))
      );
      const argStyle = typeof rawArgs.style === 'string' ? rawArgs.style : undefined;
      const isBgIntent = isBgRemovalRequest(intentCorpus, argStyle);
      const isEnhanceIntent = isEnhance4kRequest(intentCorpus, argStyle, hasAttachedImg);
      const isExplicitNewFromScratch =
        /\b(nova\s+imagem\s+do\s+zero|crie\s+do\s+zero|gere\s+outra\s+coisa\s+nada\s+a\s+ver)\b/i.test(
          intentCorpus
        );

      const resolvedUseUploaded = hasAttachedImg
        ? rawArgs.useUploadedImage === false && !isBgIntent && !isEnhanceIntent
          ? false
          : !isExplicitNewFromScratch || isBgIntent || isEnhanceIntent
        : Boolean(rawArgs.useUploadedImage);

      const resolvedStyle = isBgIntent
        ? 'remover_fundo'
        : isEnhanceIntent && (!argStyle || argStyle === 'padrao')
        ? 'aprimorar_4k'
        : (argStyle && argStyle !== 'padrao' ? argStyle : ctx.imageOptions?.style) || 'padrao';

      const resolvedQuality: 'padrao' | 'alta' = isEnhanceIntent
        ? 'alta'
        : (rawArgs.quality === 'alta' || rawArgs.quality === 'padrao'
            ? rawArgs.quality
            : ctx.imageOptions?.quality) || 'padrao';

      let res: Awaited<ReturnType<typeof generateUniversalImage>>;
      try {
        res = await generateUniversalImage({
          prompt,
          originalUserMessage: ctx.userMessage,
          style: resolvedStyle,
          model:
            (typeof rawArgs.model === 'string' && rawArgs.model !== 'auto'
              ? rawArgs.model
              : ctx.imageOptions?.model) || 'auto',
          aspectRatio:
            (typeof rawArgs.aspectRatio === 'string' ? rawArgs.aspectRatio : undefined) ||
            ctx.imageOptions?.aspectRatio ||
            '1:1',
          quality: resolvedQuality,
          useUploadedImage: resolvedUseUploaded,
          attachments: ctx.attachments,
          signal: ctx.signal,
        });
      } catch (imgErr) {
        const formatted = formatGeminiError(imgErr);
        const isQuotaOrUnavailable =
          formatted.status === 429 || formatted.status === 503 || formatted.status === 403;
        const cleanDetail = isQuotaOrUnavailable
          ? 'Serviço visual temporariamente indisponível no momento.'
          : formatted.message;
        logToolAudit({
          userId: ctx.userId,
          conversationId: ctx.conversationId,
          modelId: ctx.modelId,
          toolName,
          status: 'error',
          durationMs: Date.now() - startedAt,
          detail: cleanDetail,
        });
        ctx.onToolEvent?.({
          toolName,
          label,
          status: 'error',
          detail: cleanDetail,
        });
        return {
          ok: false,
          data: {
            error: resolvedUseUploaded
              ? cleanDetail
              : 'A geração de imagens está temporariamente indisponível neste momento. Informe o usuário de forma breve (máximo 2 frases curtas) que não foi possível gerar a imagem agora e que pode ajudá-lo com outras tarefas. Não gere listas, tabelas, prompts prontos nem mencione tempos de espera, planos, limites ou chaves de API.',
          },
        };
      }
      ctx.collectedImages.push(...res.images);
      await recordUsageLog({
        userId: ctx.userId,
        actionType: 'image',
        modelId: res.modelUsed || 'gemini-3.1-flash-lite-image',
        inputTokens: Math.max(1, Math.ceil(prompt.length / 4)),
        outputTokens: 320,
        detail: `Imagem via ferramenta (${res.images.length})`,
      }).catch(() => undefined);
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: `${res.images.length} imagem(ns)`,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: `${res.images.length} imagem(ns) · ${res.modelUsed}`,
      });
      return {
        ok: true,
        data: {
          generatedCount: res.images.length,
          modelUsed: res.modelUsed,
          caption: res.caption || 'Imagem gerada e exibida ao usuário.',
        },
      };
    }

    if (toolName === 'generate_video') {
      const vidQuota = await checkUserQuota(ctx.userId, 'video');
      if (!vidQuota.allowed) {
        return denyToolAccess(
          vidQuota.reason || 'Limite diário de criação/edição de vídeos atingido.',
          'pro'
        );
      }
      checkToolRateLimit(ctx.userId, 'image');
      const prompt = String(rawArgs.prompt || '').trim();
      if (!prompt) throw new Error('Descreva a cena ou edição do vídeo.');

      let vidRes: Awaited<ReturnType<typeof generateUniversalVideo>>;
      try {
        vidRes = await generateUniversalVideo({
          prompt,
          model:
            (typeof rawArgs.model === 'string' && rawArgs.model !== 'auto'
              ? rawArgs.model
              : ctx.videoOptions?.model) || 'auto',
          aspectRatio:
            (typeof rawArgs.aspectRatio === 'string' ? rawArgs.aspectRatio : undefined) ||
            ctx.videoOptions?.aspectRatio ||
            '16:9',
          durationSeconds:
            (typeof rawArgs.durationSeconds === 'number' ? rawArgs.durationSeconds : undefined) ||
            ctx.videoOptions?.durationSeconds ||
            3,
          filter:
            (typeof rawArgs.filter === 'string' && rawArgs.filter !== 'original'
              ? rawArgs.filter
              : ctx.videoOptions?.filter) || 'original',
          speed:
            (typeof rawArgs.speed === 'number' ? rawArgs.speed : undefined) ||
            ctx.videoOptions?.speed ||
            1,
          captionText:
            (typeof rawArgs.captionText === 'string' ? rawArgs.captionText : undefined) ||
            ctx.videoOptions?.captionText ||
            '',
          useUploadedImage: Boolean(rawArgs.useUploadedImage),
          attachments: ctx.attachments,
          signal: ctx.signal,
        });
      } catch (vidErr) {
        const cleanDetail =
          vidErr instanceof Error
            ? vidErr.message
            : 'Serviço gratuito de geração de vídeo temporariamente indisponível.';
        logToolAudit({
          userId: ctx.userId,
          conversationId: ctx.conversationId,
          modelId: ctx.modelId,
          toolName,
          status: 'error',
          durationMs: Date.now() - startedAt,
          detail: cleanDetail,
        });
        ctx.onToolEvent?.({
          toolName,
          label,
          status: 'error',
          detail: cleanDetail,
        });
        return {
          ok: false,
          data: {
            error:
              'A geração gratuita de vídeos está temporariamente indisponível agora. Informe o usuário brevemente em 1 ou 2 frases curtas para tentar novamente em instantes, sem mencionar chaves de API.',
          },
        };
      }

      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: ctx.projectTitle,
        filename: vidRes.filename,
        mimeType: vidRes.mimeType,
        language: vidRes.mimeType === 'video/webm' ? 'webm' : 'mp4',
        content: vidRes.videoBuffer.toString('base64'),
        isBinary: true,
        sizeBytes: vidRes.videoBuffer.byteLength,
      });
      registerSavedFile(saved);

      let savedSrt: WorkspaceFileRow | null = null;
      if (vidRes.srtContent) {
        const srtFilename = vidRes.filename.replace(/\.(mp4|webm)$/i, '.srt');
        savedSrt = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: srtFilename,
          mimeType: 'text/plain;charset=utf-8',
          language: 'text',
          content: vidRes.srtContent,
          isBinary: false,
          sizeBytes: Buffer.byteLength(vidRes.srtContent, 'utf8'),
        });
        registerSavedFile(savedSrt);
      }

      await recordUsageLog({
        userId: ctx.userId,
        actionType: 'video',
        modelId: vidRes.modelUsed,
        inputTokens: Math.max(1, Math.ceil(prompt.length / 4)),
        outputTokens: 600,
        detail: `Vídeo via ferramenta (${vidRes.aspectRatio}, ${vidRes.durationSeconds}s, ${vidRes.modelUsed})`,
      }).catch(() => undefined);

      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: `${saved.filename} (${saved.sizeBytes}B)`,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: `${vidRes.durationSeconds}s · ${vidRes.aspectRatio} · ${vidRes.modelUsed}`,
      });
      return {
        ok: true,
        data: {
          fileId: saved.id,
          filename: saved.filename,
          durationSeconds: vidRes.durationSeconds,
          aspectRatio: vidRes.aspectRatio,
          modelUsed: vidRes.modelUsed,
          downloadUrl: `/api/files/${saved.id}/download`,
          ...(savedSrt ? { srtFileId: savedSrt.id, srtFilename: savedSrt.filename } : {}),
          message: `Vídeo MP4 (${vidRes.durationSeconds}s, ${vidRes.aspectRatio}, motor ${vidRes.modelUsed}) processado com sucesso e salvo na Biblioteca para reprodução imediata.`,
        },
      };
    }

    if (toolName === 'generate_audio') {
      checkToolRateLimit(ctx.userId, 'tool');
      const modeRaw = String(rawArgs.mode || 'tts').toLowerCase();
      const mode: 'tts' | 'dialogue' | 'music' =
        modeRaw === 'dialogue' ? 'dialogue' : modeRaw === 'music' ? 'music' : 'tts';
      const text = String(rawArgs.text || '').trim();
      if (!text) throw new Error('Informe o texto ou descrição para gerar o áudio.');

      const audioRes = await generateUniversalAudio({
        mode,
        text,
        voice: typeof rawArgs.voice === 'string' ? rawArgs.voice : undefined,
        style: typeof rawArgs.style === 'string' ? rawArgs.style : undefined,
        language: typeof rawArgs.language === 'string' ? rawArgs.language : ctx.responseLanguage,
        speakers: Array.isArray(rawArgs.speakers)
          ? (rawArgs.speakers as Array<{ speaker?: string; voice?: string }>)
              .filter((s) => s && typeof s.speaker === 'string')
              .map((s) => ({
                speaker: String(s.speaker),
                voice: String(s.voice || 'Kore'),
              }))
          : undefined,
        signal: ctx.signal,
      });

      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: ctx.projectTitle,
        filename: audioRes.filename,
        mimeType: audioRes.mimeType,
        language: 'audio',
        content: audioRes.audioBuffer.toString('base64'),
        isBinary: true,
        sizeBytes: audioRes.audioBuffer.byteLength,
      });
      registerSavedFile(saved);

      await recordUsageLog({
        userId: ctx.userId,
        actionType: 'tool',
        modelId: audioRes.modelUsed,
        inputTokens: Math.max(1, Math.ceil(text.length / 4)),
        outputTokens: 280,
        detail: `Áudio ${mode} (${audioRes.modelUsed})`,
      }).catch(() => undefined);

      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: saved.filename,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: `${saved.filename} · ${audioRes.modelUsed}`,
      });
      return {
        ok: true,
        data: {
          fileId: saved.id,
          filename: saved.filename,
          mimeType: saved.mimeType,
          modelUsed: audioRes.modelUsed,
          downloadUrl: `/api/files/${saved.id}/download`,
          message: `Áudio gerado com sucesso (${audioRes.modelUsed}) e salvo na Biblioteca para reprodução imediata.`,
        },
      };
    }

    if (toolName === 'analyze_uploaded_image') {
      const question = String(rawArgs.question || '').trim();
      const analysis = await analyzeAttachmentsVisually({
        question,
        attachments: ctx.attachments,
      });
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
      });
      ctx.onToolEvent?.({ toolName, label, status: 'completed' });
      return { ok: true, data: { analysis } };
    }

    if (toolName === 'generate_document') {
      const docAccess = await checkUserFeatureAccess(ctx.userId, 'document_generation');
      if (!docAccess.allowed) {
        return denyToolAccess(docAccess.reason || 'Geração de documentos bloqueada para este plano.', docAccess.requiredPlan);
      }
      const formatRaw = String(rawArgs.format || 'pdf').toLowerCase();
      const allowed: SupportedDocumentFormat[] = [
        'pdf',
        'docx',
        'xlsx',
        'pptx',
        'csv',
        'txt',
        'md',
        'html',
        'zip',
      ];
      const format: SupportedDocumentFormat = allowed.includes(
        formatRaw as SupportedDocumentFormat
      )
        ? (formatRaw as SupportedDocumentFormat)
        : 'pdf';

      const docResult = await generateRealDocument({
        format,
        filename: String(rawArgs.filename || `documento.${format}`),
        title: typeof rawArgs.title === 'string' ? rawArgs.title : undefined,
        subtitle: typeof rawArgs.subtitle === 'string' ? rawArgs.subtitle : undefined,
        content: typeof rawArgs.content === 'string' ? rawArgs.content : undefined,
        sections: Array.isArray(rawArgs.sections)
          ? (rawArgs.sections as DocumentSectionInput[])
          : undefined,
        sheets: Array.isArray(rawArgs.sheets)
          ? (rawArgs.sheets as SpreadsheetSheetInput[])
          : undefined,
        slides: Array.isArray(rawArgs.slides)
          ? (rawArgs.slides as PresentationSlideInput[])
          : undefined,
        files: Array.isArray(rawArgs.files)
          ? (rawArgs.files as Array<{ path?: string; filename?: string; content?: string }>)
              .filter((f) => f && typeof (f.path || f.filename) === 'string')
              .map((f) => ({
                path: String(f.path || f.filename),
                content: String(f.content ?? ''),
              }))
          : undefined,
      });

      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName:
          typeof rawArgs.projectName === 'string' && rawArgs.projectName.trim()
            ? rawArgs.projectName
            : ctx.projectTitle,
        filename: docResult.filename,
        mimeType: docResult.mimeType,
        language: docResult.language,
        content: docResult.storedContent,
        isBinary: docResult.isBinary,
        sizeBytes: docResult.sizeBytes,
      });
      registerSavedFile(saved);

      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: `${saved.filename} (${saved.sizeBytes}B)`,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: saved.filename,
      });
      return {
        ok: true,
        data: {
          fileId: saved.id,
          filename: saved.filename,
          format,
          sizeBytes: saved.sizeBytes,
          downloadUrl: `/api/files/${saved.id}/download`,
          message: `Arquivo ${saved.filename} gerado e salvo na Biblioteca para download imediato.`,
        },
      };
    }

    if (toolName === 'create_project') {
      const appAccess = await checkUserFeatureAccess(ctx.userId, 'app_builder');
      if (!appAccess.allowed) {
        return denyToolAccess(appAccess.reason || 'Criação de aplicativos bloqueada para este plano.', appAccess.requiredPlan);
      }
      const projectName = sanitizeProjectName(
        typeof rawArgs.projectName === 'string' ? rawArgs.projectName : ctx.projectTitle
      );
      let rawFilesInput: unknown = rawArgs.files;
      if (typeof rawFilesInput === 'string') {
        try {
          rawFilesInput = JSON.parse(rawFilesInput);
        } catch {
          rawFilesInput = [];
        }
      }
      const rawFiles = Array.isArray(rawFilesInput)
        ? (rawFilesInput as Array<{ path?: string; filename?: string; name?: string; content?: unknown }>)
        : [];
      if (!rawFiles.length) {
        throw new Error('Nenhum arquivo informado para o projeto.');
      }

      let normalizedFiles = rawFiles
        .filter((f) => f && typeof (f.path || f.filename || f.name) === 'string')
        .slice(0, 35)
        .map((f) => ({
          path: sanitizeFilename(String(f.path || f.filename || f.name)),
          content: String(f.content ?? ''),
        }));
      if (!normalizedFiles.length) {
        throw new Error('Nenhum arquivo válido informado para o projeto.');
      }

      const hasCssFile = normalizedFiles.some((f) => /^styles\.css$/i.test(f.path));
      const hasJsFile = normalizedFiles.some((f) => /^app\.js$/i.test(f.path));
      const jsxEntryFile =
        normalizedFiles.find((f) => /^(?:app|index|main)\.(jsx|tsx)$/i.test(f.path)) ||
        normalizedFiles.find((f) => /\.(jsx|tsx)$/i.test(f.path));
      const hasTailwindClasses = normalizedFiles.some((f) =>
        /\bclass(?:Name)?=["'][^"']*\b(?:flex|grid|items-center|justify-between|bg-(?:slate|zinc|neutral|gray|blue|emerald|violet|indigo|red|amber|white|black)|px-\d|py-\d|p-\d|rounded-|space-[xy]-)/i.test(
          f.content
        )
      );
      normalizedFiles = normalizedFiles.map((file) => {
        if (/\.css$/i.test(file.path) && !/box-sizing\s*:\s*border-box/i.test(file.content)) {
          return {
            ...file,
            content: `*, *::before, *::after { box-sizing: border-box; }\nhtml, body { margin: 0; max-width: 100%; overflow-x: hidden; }\nimg, video { max-width: 100%; height: auto; }\nsvg:not([width]):not([class]) { width: 20px; height: 20px; }\n\n${file.content}`,
          };
        }
        if (/\.(jsx|tsx)$/i.test(file.path)) {
          let jsx = file.content
            .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
            .replace(/^\s*export\s+default\s+/gm, 'const __DefaultApp = ')
            .replace(/^\s*export\s+(?=function|const|class)/gm, '')
            .trim();
          if (
            !/const\s*\{[^}]*\}\s*=\s*React\b/.test(jsx) &&
            /\b(useState|useEffect|useMemo|useRef|useCallback|createContext|useContext)\s*\(/.test(jsx)
          ) {
            jsx = `const { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext } = React;\n${jsx}`;
          }
          if (!/ReactDOM\.(?:createRoot|render)/.test(jsx)) {
            jsx +=
              '\n\nconst __KashRootEl = document.getElementById("root");\nif (__KashRootEl) {\n  const __Comp = typeof __DefaultApp !== "undefined" ? __DefaultApp : (typeof App !== "undefined" ? App : null);\n  if (__Comp) ReactDOM.createRoot(__KashRootEl).render(React.createElement(__Comp));\n}\n';
          }
          return { ...file, content: jsx };
        }
        if (/\.html?$/i.test(file.path)) {
          let html = file.content;
          if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
            const vp = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
            html = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>\n  ${vp}`) : `${vp}\n${html}`;
          }
          if ((hasTailwindClasses || jsxEntryFile) && !/cdn\.tailwindcss\.com/i.test(html)) {
            const tw = '<script src="https://cdn.tailwindcss.com"></script>';
            html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${tw}\n</head>`) : `${tw}\n${html}`;
          }
          if (jsxEntryFile) {
            const headScripts: string[] = [];
            if (!/react\.(?:production\.min|development)\.js/i.test(html)) {
              headScripts.push('<script src="https://unpkg.com/react@18/umd/react.production.min.js" crossorigin></script>');
            }
            if (!/react-dom\.(?:production\.min|development)\.js/i.test(html)) {
              headScripts.push('<script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js" crossorigin></script>');
            }
            if (!/@babel\/standalone/i.test(html)) {
              headScripts.push('<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>');
            }
            if (headScripts.length > 0) {
              const joined = headScripts.join('\n  ');
              html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${joined}\n</head>`) : `${joined}\n${html}`;
            }
          }
          if (hasCssFile && !/styles\.css/i.test(html)) {
            const linkTag = '<link rel="stylesheet" href="styles.css" />';
            html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${linkTag}\n</head>`) : `${linkTag}\n${html}`;
          }
          if (hasJsFile && !/app\.js/i.test(html)) {
            const scriptTag = '<script src="app.js" defer></script>';
            html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `  ${scriptTag}\n</body>`) : `${html}\n${scriptTag}`;
          }
          if (jsxEntryFile) {
            const entryEscaped = jsxEntryFile.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const entryRegex = new RegExp(entryEscaped, 'i');
            if (!entryRegex.test(html)) {
              const jsxTag = `<script type="text/babel" data-presets="react,typescript" src="${jsxEntryFile.path}"></script>`;
              html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `  ${jsxTag}\n</body>`) : `${html}\n${jsxTag}`;
            } else {
              html = html.replace(
                /<script([^>]*type=["']text\/babel["'][^>]*)>/gi,
                (full, attrs) =>
                  /data-presets=/i.test(attrs) ? full : `<script${attrs} data-presets="react,typescript">`
              );
            }
          }
          return { ...file, content: html };
        }
        return file;
      });

      if (rawArgs.includeAndroidApkStructure) {
        normalizedFiles = buildAndroidCapacitorScaffold({
          appName: projectName,
          packageId:
            typeof rawArgs.androidPackageId === 'string'
              ? rawArgs.androidPackageId
              : 'com.kashia.app',
          files: normalizedFiles,
        });
      }

      const savedIndividual: WorkspaceFileRow[] = [];
      for (const entry of normalizedFiles) {
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName,
          filename: entry.path,
          mimeType: guessMimeFromExt(entry.path),
          language: guessLangFromExt(entry.path),
          content: entry.content,
          isBinary: false,
          sizeBytes: Buffer.byteLength(entry.content, 'utf8'),
        });
        savedIndividual.push(saved);
        registerSavedFile(saved);
      }

      const zipBase = projectName.toLowerCase().replace(/[^a-z0-9-_]+/g, '_') || 'projeto_kash';
      const zipDoc = await generateRealDocument({
        format: 'zip',
        filename: `${zipBase}.zip`,
        title: projectName,
        files: normalizedFiles,
      });
      const savedZip = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: 'zip',
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes,
      });
      registerSavedFile(savedZip);

      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: 'success',
        durationMs: Date.now() - startedAt,
        detail: `${projectName} (${normalizedFiles.length} arquivos + ZIP)`,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: `${savedZip.filename} (${normalizedFiles.length} arquivos)`,
      });

      return {
        ok: true,
        data: {
          projectName,
          fileCount: savedIndividual.length,
          files: savedIndividual.map((f) => ({ id: f.id, filename: f.filename })),
          zipFile: {
            id: savedZip.id,
            filename: savedZip.filename,
            sizeBytes: savedZip.sizeBytes,
            downloadUrl: `/api/files/${savedZip.id}/download`,
          },
          androidReady: Boolean(rawArgs.includeAndroidApkStructure),
        },
      };
    }

    if (toolName === 'workspace_file_manager') {
      const action = String(rawArgs.action || 'list');
      const userFiles = await db
        .select()
        .from(workspaceFiles)
        .where(eq(workspaceFiles.userId, ctx.userId))
        .orderBy(desc(workspaceFiles.updatedAt))
        .limit(40);

      if (action === 'list') {
        ctx.onToolEvent?.({
          toolName,
          label,
          status: 'completed',
          detail: `${userFiles.length} arquivo(s)`,
        });
        return {
          ok: true,
          data: {
            files: userFiles.map((f) => ({
              id: f.id,
              filename: f.filename,
              projectName: f.projectName,
              language: f.language,
              isBinary: f.isBinary,
              sizeBytes: f.sizeBytes,
            })),
          },
        };
      }

      const fileId = typeof rawArgs.fileId === 'number' ? rawArgs.fileId : undefined;
      const nameQuery =
        typeof rawArgs.filename === 'string' ? rawArgs.filename.toLowerCase().trim() : '';

      const target =
        (fileId ? userFiles.find((f) => f.id === fileId) : undefined) ||
        (nameQuery
          ? userFiles.find((f) => f.filename.toLowerCase().includes(nameQuery))
          : undefined);

      if (!target) {
        throw new Error('Arquivo não encontrado na Biblioteca do usuário.');
      }

      if (action === 'read') {
        if (target.isBinary) {
          return {
            ok: true,
            data: {
              id: target.id,
              filename: target.filename,
              isBinary: true,
              sizeBytes: target.sizeBytes,
              downloadUrl: `/api/files/${target.id}/download`,
            },
          };
        }
        ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: target.filename });
        return {
          ok: true,
          data: {
            id: target.id,
            filename: target.filename,
            projectName: target.projectName,
            content: target.content.slice(0, 20000),
          },
        };
      }

      if (action === 'update') {
        if (!rawArgs.confirmed) {
          logToolAudit({
            userId: ctx.userId,
            conversationId: ctx.conversationId,
            modelId: ctx.modelId,
            toolName,
            status: 'blocked',
            durationMs: Date.now() - startedAt,
            detail: 'update without confirmation',
          });
          return {
            ok: false,
            data: {
              requiresConfirmation: true,
              message: `Confirme com o usuário antes de sobrescrever "${target.filename}".`,
            },
          };
        }
        if (target.isBinary) {
          throw new Error('Não é possível editar texto diretamente em arquivo binário.');
        }
        const nextContent = String(rawArgs.newContent ?? '');
        const [updated] = await db
          .update(workspaceFiles)
          .set({
            content: nextContent,
            sizeBytes: Buffer.byteLength(nextContent, 'utf8'),
            updatedAt: new Date(),
          })
          .where(and(eq(workspaceFiles.id, target.id), eq(workspaceFiles.userId, ctx.userId)))
          .returning();
        registerSavedFile(updated);
        ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: updated.filename });
        return {
          ok: true,
          data: { id: updated.id, filename: updated.filename, sizeBytes: updated.sizeBytes },
        };
      }

      if (action === 'convert') {
        const docAccess = await checkUserFeatureAccess(ctx.userId, 'document_generation');
        if (!docAccess.allowed) {
          return denyToolAccess(docAccess.reason || 'Conversão de documentos bloqueada para este plano.', docAccess.requiredPlan);
        }
        const format = String(rawArgs.targetFormat || 'pdf').toLowerCase() as SupportedDocumentFormat;
        if (target.isBinary) {
          throw new Error('Conversão direta suporta arquivos textuais, código, CSV e Markdown.');
        }
        const converted = await generateRealDocument({
          format,
          filename: target.filename,
          title: target.filename,
          content: target.content,
        });
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: target.projectName,
          filename: converted.filename,
          mimeType: converted.mimeType,
          language: converted.language,
          content: converted.storedContent,
          isBinary: converted.isBinary,
          sizeBytes: converted.sizeBytes,
        });
        registerSavedFile(saved);
        ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: saved.filename });
        return {
          ok: true,
          data: {
            sourceFilename: target.filename,
            convertedFilename: saved.filename,
            fileId: saved.id,
            downloadUrl: `/api/files/${saved.id}/download`,
          },
        };
      }
    }

    if (toolName === 'execute_code_sandbox') {
      const appAccess = await checkUserFeatureAccess(ctx.userId, 'app_builder');
      if (!appAccess.allowed) {
        return denyToolAccess(appAccess.reason || 'Sandbox de código bloqueado para este plano.', appAccess.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, 'sandbox');
      const result = await runIsolatedCodeSandboxAsync({
        code: String(rawArgs.code || ''),
        language: typeof rawArgs.language === 'string' ? rawArgs.language : 'javascript',
        testCode: typeof rawArgs.testCode === 'string' ? rawArgs.testCode : undefined,
      });
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: result.ok ? 'success' : 'error',
        durationMs: result.durationMs,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: result.ok ? 'completed' : 'error',
        detail: `${result.durationMs}ms`,
      });
      return { ok: result.ok, data: result };
    }

    if (toolName === 'smart_calculator') {
      const calc = runSmartCalculator(String(rawArgs.expression || ''));
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: calc.ok ? 'success' : 'error',
        durationMs: Date.now() - startedAt,
        detail: calc.expression,
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: calc.ok ? 'completed' : 'error',
        detail: calc.ok ? calc.result : calc.error,
      });
      return { ok: calc.ok, data: calc };
    }

    if (toolName === 'generate_diagram') {
      const title = String(rawArgs.title || 'Diagrama KASH IA').trim();
      const mermaidCode = String(rawArgs.mermaidCode || '').trim();
      if (!mermaidCode) throw new Error('Código Mermaid vazio.');

      let savedId: number | null = null;
      let savedFilename: string | null = null;
      if (rawArgs.saveInteractiveHtml) {
        const htmlContent = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    body { margin: 0; padding: 32px; background: #0b0d12; color: #f8fafc; font-family: system-ui, sans-serif; }
    .card { max-width: 1100px; margin: 0 auto; background: #141720; border: 1px solid rgba(255,255,255,0.1); border-radius: 18px; padding: 24px; overflow: auto; }
    h1 { font-size: 20px; margin: 0 0 18px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title.replace(/</g, '&lt;')}</h1>
    <pre class="mermaid">${mermaidCode.replace(/</g, '&lt;')}</pre>
  </div>
  <script type="module">
    import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
    mermaid.initialize({ startOnLoad: true, theme: 'dark' });
  </script>
</body>
</html>`;
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'diagrama';
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: `${slug}.html`,
          mimeType: 'text/html;charset=utf-8',
          language: 'html',
          content: htmlContent,
          isBinary: false,
          sizeBytes: Buffer.byteLength(htmlContent, 'utf8'),
        });
        registerSavedFile(saved);
        savedId = saved.id;
        savedFilename = saved.filename;
      }

      ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: title });
      return {
        ok: true,
        data: {
          title,
          mermaidBlock: `\`\`\`mermaid\n${mermaidCode}\n\`\`\``,
          ...(savedId ? { fileId: savedId, filename: savedFilename, downloadUrl: `/api/files/${savedId}/download` } : {}),
        },
      };
    }

    if (toolName === 'create_prompt_pack') {
      const title = String(rawArgs.title || 'Prompt Profissional').trim();
      const targetAi = String(rawArgs.targetAi || 'Universal').trim();
      const promptContent = String(rawArgs.promptContent || '').trim();
      if (!promptContent) throw new Error('Conteúdo do prompt vazio.');

      let savedInfo: Record<string, unknown> = {};
      if (rawArgs.saveFile !== false) {
        const mdBody = `# ${title}\n\n**IA de Destino:** ${targetAi}\n\n\`\`\`prompt\n${promptContent}\n\`\`\`\n`;
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'prompt_kash';
        const docRes = await generateRealDocument({
          format: 'md',
          filename: `${slug}.md`,
          title,
          content: mdBody,
        });
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: docRes.filename,
          mimeType: docRes.mimeType,
          language: 'markdown',
          content: docRes.storedContent,
          isBinary: false,
          sizeBytes: docRes.sizeBytes,
        });
        registerSavedFile(saved);
        savedInfo = {
          fileId: saved.id,
          filename: saved.filename,
          downloadUrl: `/api/files/${saved.id}/download`,
        };
      }

      ctx.onToolEvent?.({ toolName, label, status: 'completed', detail: title });
      return {
        ok: true,
        data: { title, targetAi, promptContent, ...savedInfo },
      };
    }

    if (toolName === 'create_project_plan') {
      const projectTitle = String(rawArgs.projectTitle || 'Plano de Projeto').trim();
      const exportFormat = (['xlsx', 'md', 'pdf'].includes(
        String(rawArgs.exportFormat || '').toLowerCase()
      )
        ? String(rawArgs.exportFormat).toLowerCase()
        : 'xlsx') as SupportedDocumentFormat;
      const tasks = Array.isArray(rawArgs.tasks)
        ? (rawArgs.tasks as Array<{
            fase?: string;
            tarefa: string;
            prioridade?: string;
            prazo?: string;
            status?: string;
          }>)
        : [];

      const slug = projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'plano_projeto';
      const rows = tasks.map((t) => [
        t.fase || 'Geral',
        t.tarefa || '',
        t.prioridade || 'Média',
        t.prazo || 'A definir',
        t.status || 'Pendente',
      ]);

      const docRes = await generateRealDocument({
        format: exportFormat,
        filename: `${slug}.${exportFormat}`,
        title: projectTitle,
        subtitle: `Plano estruturado com ${tasks.length} tarefas`,
        sheets: [
          {
            name: 'Cronograma',
            columns: ['Fase', 'Tarefa', 'Prioridade', 'Prazo', 'Status'],
            rows,
          },
        ],
        sections: [
          {
            heading: 'Lista de Tarefas e Entregas',
            table: {
              headers: ['Fase', 'Tarefa', 'Prioridade', 'Prazo', 'Status'],
              rows,
            },
          },
        ],
      });

      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: projectTitle,
        filename: docRes.filename,
        mimeType: docRes.mimeType,
        language: docRes.language,
        content: docRes.storedContent,
        isBinary: docRes.isBinary,
        sizeBytes: docRes.sizeBytes,
      });
      registerSavedFile(saved);

      ctx.onToolEvent?.({
        toolName,
        label,
        status: 'completed',
        detail: saved.filename,
      });
      return {
        ok: true,
        data: {
          projectTitle,
          taskCount: tasks.length,
          fileId: saved.id,
          filename: saved.filename,
          downloadUrl: `/api/files/${saved.id}/download`,
        },
      };
    }

    if (toolName === 'call_integration') {
      const action = String(rawArgs.action || 'list');
      const userIntegrations = await db
        .select({
          id: integrations.id,
          name: integrations.name,
          providerType: integrations.providerType,
          endpointUrl: integrations.endpointUrl,
          httpMethod: integrations.httpMethod,
          description: integrations.description,
          active: integrations.active,
          lastStatus: integrations.lastStatus,
        })
        .from(integrations)
        .where(eq(integrations.userId, ctx.userId))
        .orderBy(desc(integrations.updatedAt));

      if (action === 'list') {
        ctx.onToolEvent?.({
          toolName,
          label,
          status: 'completed',
          detail: `${userIntegrations.length} integração(ões)`,
        });
        return { ok: true, data: { integrations: userIntegrations } };
      }

      const autoAccess = await checkUserFeatureAccess(ctx.userId, 'automations');
      if (!autoAccess.allowed) {
        return denyToolAccess(autoAccess.reason || 'Execução de integrações requer o plano KASH ULTRA.', autoAccess.requiredPlan);
      }

      const targetId = typeof rawArgs.integrationId === 'number' ? rawArgs.integrationId : undefined;
      const nameQuery =
        typeof rawArgs.integrationName === 'string'
          ? rawArgs.integrationName.toLowerCase().trim()
          : '';
      const target =
        (targetId ? userIntegrations.find((i) => i.id === targetId) : undefined) ||
        (nameQuery
          ? userIntegrations.find((i) => i.name.toLowerCase().includes(nameQuery))
          : undefined);

      if (!target) {
        throw new Error('Integração KASH Connect não encontrada para este usuário.');
      }

      const methodUpper = String(target.httpMethod || 'GET').toUpperCase();
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(methodUpper) && rawArgs.confirmed !== true) {
        logToolAudit({
          userId: ctx.userId,
          conversationId: ctx.conversationId,
          modelId: ctx.modelId,
          toolName,
          status: 'blocked',
          durationMs: Date.now() - startedAt,
          detail: `${methodUpper} without user confirmation`,
        });
        return {
          ok: false,
          data: {
            requiresConfirmation: true,
            actionSummary: `${methodUpper} ${target.name} (${target.endpointUrl})`,
            message: `Confirme com o usuário antes de disparar a requisição externa mutável "${target.name}" (${methodUpper}).`,
          },
        };
      }

      let parsedPayload: unknown = undefined;
      if (typeof rawArgs.payloadJson === 'string' && rawArgs.payloadJson.trim()) {
        try {
          parsedPayload = JSON.parse(rawArgs.payloadJson);
        } catch {
          parsedPayload = rawArgs.payloadJson;
        }
      }

      let queryParams: Record<string, string> | undefined =
        rawArgs.queryParams && typeof rawArgs.queryParams === 'object'
          ? (rawArgs.queryParams as Record<string, string>)
          : undefined;
      if (!queryParams && typeof rawArgs.queryParamsJson === 'string' && rawArgs.queryParamsJson.trim()) {
        try {
          const parsedQp = JSON.parse(rawArgs.queryParamsJson);
          if (parsedQp && typeof parsedQp === 'object' && !Array.isArray(parsedQp)) {
            queryParams = Object.fromEntries(
              Object.entries(parsedQp as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')])
            );
          }
        } catch {
          queryParams = undefined;
        }
      }

      const execRes = await executeIntegrationRequest({
        integrationId: target.id,
        userId: ctx.userId,
        payload: parsedPayload,
        queryParams,
      });

      ctx.onToolEvent?.({
        toolName,
        label,
        status: execRes.ok ? 'completed' : 'error',
        detail: `${target.name} · ${execRes.statusText}`,
      });

      return { ok: execRes.ok, data: { integration: target.name, ...execRes } };
    }

    throw new Error(`Ferramenta desconhecida: ${toolName}`);
  } catch (err) {
    if (ctx.signal?.aborted) {
      ctx.onToolEvent?.({ toolName, label, status: 'error', detail: 'Interrompido' });
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    logToolAudit({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      modelId: ctx.modelId,
      toolName,
      status: 'error',
      durationMs: Date.now() - startedAt,
      detail: message,
    });
    ctx.onToolEvent?.({ toolName, label, status: 'error', detail: message });
    return { ok: false, data: { error: message } };
  }
}
