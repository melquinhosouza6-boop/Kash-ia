import React, { memo, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  AudioLines,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderPlus,
  GitBranch,
  Loader2,
  Maximize2,
  RefreshCw,
  Video,
  Wand2,
} from 'lucide-react';
import { downloadOriginalFile } from '../lib/fileExport.ts';
import {
  downloadWorkspaceFileFromServer,
  fetchWorkspaceFileBlobUrl,
  resolveApiUrl,
} from '../lib/api.ts';
import type { PreviewProjectFile } from '../lib/appPreviewBuilder.ts';
import type { WorkspaceFile } from '../types/kash.ts';
import { ChatAppPreviewCard, type SavedWebFileRef } from './ChatAppPreviewCard.tsx';

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [[rehypeKatex, { strict: false, throwOnError: false }]] as unknown as React.ComponentProps<typeof ReactMarkdown>['rehypePlugins'];

export function stabilizeStreamingMarkdown(text: string): string {
  const safe = typeof text === 'string' ? text : String(text ?? '');
  if (!safe) return '';

  let result = safe;
  let inFence = false;
  const lines = safe.split(/\r?\n/);
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
  }
  if (inFence) {
    result += '\n```';
    return result;
  }

  // Strip inline code and fenced blocks before counting unclosed $$ display math
  const outsideCode = safe
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
  const displayMathMatches = outsideCode.match(/\$\$/g);
  if (displayMathMatches && displayMathMatches.length % 2 === 1) {
    result += '\n$$';
  }
  return result;
}

interface ExtractedFileBlock {
  filename: string;
  language: string;
  content: string;
}

interface SavedFileMarker {
  id: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

type ContentSegment =
  | { type: 'markdown'; text: string }
  | { type: 'file'; file: ExtractedFileBlock }
  | { type: 'saved_file'; saved: SavedFileMarker };

function splitContentWithFiles(raw: string, streaming = false): ContentSegment[] {
  const safeRaw = typeof raw === 'string' ? raw : String(raw ?? '');
  const segments: ContentSegment[] = [];
  const combinedRegex =
    /<<<FILE:([^:>]+):?([^>]*)>>>\r?\n([\s\S]*?)<<<END_FILE>>>|<<<SAVED_FILE:(\d+):([^:]+):([^:]*):(\d+)>>>/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = combinedRegex.exec(safeRaw)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = safeRaw.slice(lastIndex, match.index).trim();
      if (textChunk) segments.push({ type: 'markdown', text: textChunk });
    }

    if (match[1] !== undefined) {
      segments.push({
        type: 'file',
        file: {
          filename: match[1].trim(),
          language: (match[2] || 'text').trim(),
          content: match[3].replace(/\r?\n$/, ''),
        },
      });
    } else if (match[4] !== undefined) {
      segments.push({
        type: 'saved_file',
        saved: {
          id: Number(match[4]),
          filename: match[5].trim(),
          mimeType: match[6].trim() || 'application/octet-stream',
          sizeBytes: Number(match[7] || 0),
        },
      });
    }

    lastIndex = combinedRegex.lastIndex;
  }

  if (lastIndex < safeRaw.length) {
    const tailRaw = safeRaw.slice(lastIndex);
    if (streaming) {
      const openFileMatch = /<<<FILE:([^:>]+):?([^>]*)>>>\r?\n([\s\S]*)$/.exec(tailRaw);
      if (openFileMatch) {
        const beforeFile = tailRaw.slice(0, openFileMatch.index).trim();
        if (beforeFile) segments.push({ type: 'markdown', text: beforeFile });
        segments.push({
          type: 'file',
          file: {
            filename: openFileMatch[1].trim(),
            language: (openFileMatch[2] || 'text').trim(),
            content: openFileMatch[3],
          },
        });
        return segments.length ? segments : [{ type: 'markdown', text: safeRaw }];
      }
    }
    const tail = tailRaw.trim();
    if (tail) segments.push({ type: 'markdown', text: tail });
  }

  return segments.length ? segments : [{ type: 'markdown', text: safeRaw }];
}

const WEB_ASSET_EXT_RE = /\.(html?|css|js|mjs|jsx|ts|tsx|svg|json)$/i;
const WEB_ENTRY_EXT_RE = /\.(html?|jsx|tsx|svg)$/i;

function extractPreviewableProjectFromSegments(segments: ContentSegment[]): {
  inlineFiles: PreviewProjectFile[];
  savedFileRefs: SavedWebFileRef[];
  hasWebProject: boolean;
} {
  const inlineFiles: PreviewProjectFile[] = [];
  const savedFileRefs: SavedWebFileRef[] = [];

  for (const seg of segments) {
    if (seg.type === 'file' && WEB_ASSET_EXT_RE.test(seg.file.filename)) {
      inlineFiles.push({ filename: seg.file.filename, content: seg.file.content });
    } else if (seg.type === 'saved_file' && WEB_ASSET_EXT_RE.test(seg.saved.filename)) {
      savedFileRefs.push({
        id: seg.saved.id,
        filename: seg.saved.filename,
        mimeType: seg.saved.mimeType,
        sizeBytes: seg.saved.sizeBytes,
      });
    }
  }

  let hasEntry =
    inlineFiles.some((f) => WEB_ENTRY_EXT_RE.test(f.filename)) ||
    savedFileRefs.some((f) => WEB_ENTRY_EXT_RE.test(f.filename));

  if (!hasEntry) {
    const mdBlocks: PreviewProjectFile[] = [];
    const mdText = segments
      .filter((s): s is Extract<ContentSegment, { type: 'markdown' }> => s.type === 'markdown')
      .map((s) => s.text)
      .join('\n\n');

    const fenceRe = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
    let m: RegExpExecArray | null;
    let htmlCount = 0;
    let jsxCount = 0;
    let cssCount = 0;
    let jsCount = 0;

    while ((m = fenceRe.exec(mdText)) !== null) {
      const lang = (m[1] || '').trim().toLowerCase();
      const body = (m[2] || '').trim();
      if (!body || body.length < 40) continue;

      if (lang === 'html' || lang === 'htm') {
        const isRenderableHtml =
          /<!doctype\s+html|<html[\s>]|<body[\s>]|<div[\s>]|<main[\s>]|<section[\s>]|<script[\s>]|<style[\s>]/i.test(
            body
          );
        if (isRenderableHtml) {
          htmlCount += 1;
          mdBlocks.push({
            filename: htmlCount === 1 ? 'index.html' : `pagina_${htmlCount}.html`,
            content: body,
          });
        }
      } else if (lang === 'jsx' || lang === 'tsx') {
        const isReactApp =
          /function\s+App\b|const\s+App\s*=|export\s+default|ReactDOM\.(?:createRoot|render)/i.test(
            body
          );
        if (isReactApp) {
          jsxCount += 1;
          mdBlocks.push({
            filename: jsxCount === 1 ? `App.${lang}` : `Component_${jsxCount}.${lang}`,
            content: body,
          });
        }
      } else if (lang === 'css') {
        cssCount += 1;
        mdBlocks.push({
          filename: cssCount === 1 ? 'styles.css' : `styles_${cssCount}.css`,
          content: body,
        });
      } else if (lang === 'js' || lang === 'javascript') {
        jsCount += 1;
        mdBlocks.push({
          filename: jsCount === 1 ? 'app.js' : `script_${jsCount}.js`,
          content: body,
        });
      }
    }

    if (mdBlocks.some((f) => WEB_ENTRY_EXT_RE.test(f.filename))) {
      for (const b of mdBlocks) {
        if (!inlineFiles.some((f) => f.filename.toLowerCase() === b.filename.toLowerCase())) {
          inlineFiles.push(b);
        }
      }
      hasEntry = true;
    } else if (/create_project\s*\(/i.test(mdText)) {
      const pathKeyRe = /(?:path|filename)\s*:\s*(['"`])([^'"`]+)\1[\s\S]{0,160}?content\s*:\s*(['"`])/g;
      let pm: RegExpExecArray | null;
      while ((pm = pathKeyRe.exec(mdText)) !== null) {
        const filename = pm[2].trim();
        const startIdx = pathKeyRe.lastIndex - 1;
        const quote = mdText[startIdx];
        let body = '';
        let i = startIdx + 1;
        let closed = false;
        while (i < mdText.length) {
          const ch = mdText[i];
          if (ch === '\\' && i + 1 < mdText.length) {
            const nxt = mdText[i + 1];
            if (quote === '`') {
              if (nxt === '`' || nxt === '$' || nxt === '\\') { body += nxt; i += 2; continue; }
            } else {
              if (nxt === 'n') { body += '\n'; i += 2; continue; }
              if (nxt === 'r') { body += '\r'; i += 2; continue; }
              if (nxt === 't') { body += '\t'; i += 2; continue; }
              if (nxt === quote || nxt === '\\') { body += nxt; i += 2; continue; }
            }
            body += ch + nxt;
            i += 2;
            continue;
          }
          if (ch === quote) { closed = true; i += 1; break; }
          body += ch;
          i += 1;
        }
        if (closed) {
          pathKeyRe.lastIndex = i;
          if (WEB_ASSET_EXT_RE.test(filename) && body.trim() && !inlineFiles.some((f) => f.filename.toLowerCase() === filename.toLowerCase())) {
            inlineFiles.push({ filename, content: body.trim() });
          }
        }
      }
      if (inlineFiles.some((f) => WEB_ENTRY_EXT_RE.test(f.filename))) {
        hasEntry = true;
      }
    }
  }

  return {
    inlineFiles,
    savedFileRefs,
    hasWebProject: hasEntry,
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const WorkspaceVideoPlayer: React.FC<{
  fileId: number;
  mediaUrl?: string;
  filename: string;
  sizeBytes: number;
  downloading: boolean;
  onDownload: () => void;
  onOpenWorkspace?: () => void;
}> = memo(({ fileId, mediaUrl, filename, sizeBytes, downloading, onDownload, onOpenWorkspace }) => {
  const resolvedMediaUrl = mediaUrl ? resolveApiUrl(mediaUrl) : '';
  const [blobUrl, setBlobUrl] = useState<string | null>(resolvedMediaUrl || null);
  const [loading, setLoading] = useState(!resolvedMediaUrl);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (resolvedMediaUrl && retryTick === 0) {
      setBlobUrl(resolvedMediaUrl);
      setLoading(false);
      setLoadError(false);
      return;
    }

    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setLoadError(false);

    fetchWorkspaceFileBlobUrl(fileId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [fileId, resolvedMediaUrl, retryTick]);

  const sizeLabel = formatBytes(sizeBytes);

  return (
    <div className="my-3 rounded-2xl overflow-hidden border border-violet-500/30 bg-[#0d1018] shadow-lg">
      <div className="relative bg-black flex items-center justify-center min-h-[200px] max-h-[380px]">
        {loading ? (
          <div className="flex flex-col items-center gap-2 py-10 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
            <span className="text-xs">Carregando vídeo MP4...</span>
          </div>
        ) : loadError || !blobUrl ? (
          <div className="flex flex-col items-center gap-2.5 py-10 px-4 text-center">
            <Video className="w-7 h-7 text-slate-500" />
            <p className="text-xs text-slate-400">Não foi possível reproduzir a prévia do vídeo.</p>
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tentar novamente</span>
            </button>
          </div>
        ) : (
          <video
            src={blobUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[380px] bg-black"
          />
        )}
      </div>

      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#111521]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
            <Video className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-white truncate">{filename}</p>
            <p className="text-[11px] text-slate-400">
              Vídeo MP4 gerado {sizeLabel ? `· ${sizeLabel}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloading}
            onClick={onDownload}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-violet-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Baixando...' : 'Baixar MP4'}</span>
          </button>
          {onOpenWorkspace && (
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Biblioteca
            </button>
          )}
        </div>
      </div>
    </div>
  );
});

const WorkspaceAudioPlayer: React.FC<{
  fileId: number;
  mediaUrl?: string;
  filename: string;
  sizeBytes: number;
  downloading: boolean;
  onDownload: () => void;
  onOpenWorkspace?: () => void;
}> = memo(({ fileId, mediaUrl, filename, sizeBytes, downloading, onDownload, onOpenWorkspace }) => {
  const resolvedMediaUrl = mediaUrl ? resolveApiUrl(mediaUrl) : '';
  const [blobUrl, setBlobUrl] = useState<string | null>(resolvedMediaUrl || null);
  const [loading, setLoading] = useState(!resolvedMediaUrl);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (resolvedMediaUrl && retryTick === 0) {
      setBlobUrl(resolvedMediaUrl);
      setLoading(false);
      setLoadError(false);
      return;
    }

    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setLoadError(false);

    fetchWorkspaceFileBlobUrl(fileId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [fileId, resolvedMediaUrl, retryTick]);

  const sizeLabel = formatBytes(sizeBytes);

  return (
    <div className="my-3 rounded-2xl overflow-hidden border border-emerald-500/30 bg-[#0d1413] shadow-lg">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#111918]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
            <AudioLines className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-white truncate">{filename}</p>
            <p className="text-[11px] text-slate-400">
              Áudio gerado {sizeLabel ? `· ${sizeLabel}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloading}
            onClick={onDownload}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Baixando...' : 'Baixar áudio'}</span>
          </button>
          {onOpenWorkspace && (
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Biblioteca
            </button>
          )}
        </div>
      </div>

      <div className="px-4 py-3 bg-[#090d0c]">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
            <span>Carregando reprodutor de áudio...</span>
          </div>
        ) : loadError || !blobUrl ? (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span>Não foi possível carregar o áudio.</span>
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="px-3 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tentar novamente</span>
            </button>
          </div>
        ) : (
          <audio src={blobUrl} controls preload="metadata" className="w-full" />
        )}
      </div>
    </div>
  );
});

const CodeBlock: React.FC<{
  language: string;
  code: string;
  onSaveToWorkspace?: (filename: string, language: string, content: string) => void;
  onOpenInStudio?: (file: { fileId?: number; filename: string; language: string; content: string }) => void;
}> = memo(({ language, code, onSaveToWorkspace, onOpenInStudio }) => {
  const [copied, setCopied] = useState(false);
  const lowerLang = (language || '').toLowerCase();
  const isPrompt = lowerLang === 'prompt';
  const isMermaid = lowerLang === 'mermaid';
  const isStudioCandidate = ['html', 'htm', 'css', 'js', 'javascript', 'jsx', 'ts', 'tsx', 'svg'].includes(lowerLang);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const inferFilename = () => {
    const extMap: Record<string, string> = {
      javascript: 'js',
      typescript: 'ts',
      python: 'py',
      html: 'html',
      css: 'css',
      json: 'json',
      bash: 'sh',
      sql: 'sql',
      tsx: 'tsx',
      jsx: 'jsx',
      svg: 'svg',
      prompt: 'md',
      mermaid: 'mmd',
    };
    const ext = extMap[lowerLang] || 'txt';
    return `${isPrompt ? 'prompt' : isMermaid ? 'diagrama' : isStudioCandidate && ext === 'html' ? 'index' : 'codigo_' + Date.now().toString().slice(-4)}.${ext}`;
  };

  const handleSave = () => {
    onSaveToWorkspace?.(inferFilename(), language || 'text', code);
  };

  const handleDownloadMermaidHtml = () => {
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>Diagrama KASH IA</title><style>body{margin:0;padding:32px;background:#0b0d12;color:#f8fafc;font-family:system-ui,sans-serif}.card{max-width:1100px;margin:0 auto;background:#141720;border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:24px;overflow:auto}</style></head><body><div class="card"><pre class="mermaid">${code.replace(
      /</g,
      '&lt;'
    )}</pre></div><script type="module">import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';mermaid.initialize({startOnLoad:true,theme:'dark'});</script></body></html>`;
    downloadOriginalFile(`diagrama_${Date.now().toString().slice(-4)}.html`, html, 'text/html');
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-white/[0.08] bg-[#090b10]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#11141d] border-b border-white/[0.06] text-xs text-slate-400">
        <span className="font-mono text-[11px] text-slate-300 flex items-center gap-1.5">
          {isPrompt && <Wand2 className="w-3.5 h-3.5 text-violet-400" />}
          {isMermaid && <GitBranch className="w-3.5 h-3.5 text-blue-400" />}
          <span>{isPrompt ? 'prompt estruturado' : isMermaid ? 'diagrama mermaid' : language || 'código'}</span>
        </span>
        <div className="flex items-center gap-1.5">
          {isPrompt && (
            <button
              type="button"
              onClick={() => downloadOriginalFile('prompt_kash.md', code, 'text/markdown')}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-white/[0.06] text-violet-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar .MD</span>
            </button>
          )}
          {isMermaid && (
            <button
              type="button"
              onClick={handleDownloadMermaidHtml}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-white/[0.06] text-blue-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Visualizador HTML</span>
            </button>
          )}
          {onOpenInStudio && isStudioCandidate && (
            <button
              type="button"
              onClick={() =>
                onOpenInStudio({
                  filename: inferFilename(),
                  language: language || 'text',
                  content: code,
                })
              }
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-blue-500/15 text-blue-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Abrir no Studio</span>
            </button>
          )}
          {onSaveToWorkspace && (
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-white/[0.06] text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Biblioteca</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-white/[0.06] text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-blue-400" />
                <span className="text-blue-400">Copiado</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono text-slate-200 whitespace-pre-wrap">
        <code>{code}</code>
      </pre>
    </div>
  );
});

const STATIC_MARKDOWN_COMPONENTS: Record<string, React.ComponentType<any>> = {
  h1: ({ children }) => (
    <h1 className="font-display text-xl font-bold text-white mt-4 mb-2">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="font-display text-lg font-semibold text-white mt-4 mb-2">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="font-display text-base font-semibold text-white mt-3 mb-1.5">{children}</h3>
  ),
  p: ({ children }) => <p className="mb-2.5 last:mb-0 text-slate-200">{children}</p>,
  ul: ({ children }) => (
    <ul className="list-disc pl-5 mb-3 space-y-1.5 text-slate-200">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 mb-3 space-y-1.5 text-slate-200">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-slate-300 italic">
      {children}
    </blockquote>
  ),
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
    const safeHref =
      href && (href.startsWith('https://') || href.startsWith('http://'))
        ? href
        : '#';
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-400 hover:text-blue-300 underline underline-offset-2"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-xl border border-white/[0.08]">
      <table className="w-full text-left text-sm border-collapse">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="bg-[#131620] px-3 py-2 font-semibold text-slate-200 border-b border-white/[0.08]">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 text-slate-300 border-b border-white/[0.05]">
      {children}
    </td>
  ),
};

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
  workspaceFiles?: WorkspaceFile[];
  onSaveToWorkspace?: (filename: string, language: string, content: string) => void;
  onOpenWorkspace?: () => void;
  onOpenInStudio?: (file: { fileId?: number; filename: string; language: string; content: string }) => void;
  onOpenImage?: (src: string, alt?: string) => void;
}

const MarkdownBlock: React.FC<{
  text: string;
  components: Record<string, React.ComponentType<any>>;
}> = memo(({ text, components }) => (
  <ReactMarkdown
    remarkPlugins={REMARK_PLUGINS}
    rehypePlugins={REHYPE_PLUGINS}
    components={components}
  >
    {text}
  </ReactMarkdown>
));

function splitStreamingMarkdownBlocks(text: string): string[] {
  const safeText = typeof text === 'string' ? text : String(text ?? '');
  if (safeText.length < 120 || !safeText.includes('\n\n')) return [safeText];
  const parts = safeText.split('\n\n');
  if (parts.length <= 1) return [safeText];

  const blocks: string[] = [];
  let buffer = '';
  let insideFence = false;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    buffer = buffer ? `${buffer}\n\n${part}` : part;
    const fenceMatches = part.match(/```/g);
    if (fenceMatches && fenceMatches.length % 2 === 1) {
      insideFence = !insideFence;
    }
    if (!insideFence && i < parts.length - 1) {
      blocks.push(buffer);
      buffer = '';
    }
  }

  if (buffer) {
    blocks.push(buffer);
  }
  return blocks.length > 0 ? blocks : [safeText];
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = memo(({
  content,
  streaming = false,
  workspaceFiles,
  onSaveToWorkspace,
  onOpenWorkspace,
  onOpenInStudio,
  onOpenImage,
}) => {
  const segments = useMemo(() => splitContentWithFiles(content, streaming), [content, streaming]);
  const previewProject = useMemo(() => {
    if (streaming) {
      return { inlineFiles: [], savedFileRefs: [], hasWebProject: false };
    }
    return extractPreviewableProjectFromSegments(segments);
  }, [segments, streaming]);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const mediaUrlById = useMemo(() => {
    const map = new Map<number, string>();
    for (const f of workspaceFiles || []) {
      if (f.mediaUrl) map.set(f.id, f.mediaUrl);
    }
    return map;
  }, [workspaceFiles]);

  const markdownComponents = useMemo(
    () => ({
      ...STATIC_MARKDOWN_COMPONENTS,
      img: ({ src, alt }: { src?: string; alt?: string }) => {
        if (!src) return null;
        const resolved = resolveApiUrl(src);
        if (!onOpenImage) {
          return (
            <img
              src={resolved}
              alt={alt || 'Imagem'}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="my-2.5 max-h-80 w-auto rounded-2xl border border-white/[0.1] object-contain bg-[#0c0e15]"
            />
          );
        }
        return (
          <button
            type="button"
            onClick={() => onOpenImage(resolved, alt)}
            aria-label={alt ? `Abrir imagem em tela cheia: ${alt}` : 'Abrir imagem em tela cheia'}
            className="group relative my-2.5 inline-block max-w-full rounded-2xl overflow-hidden border border-white/[0.12] bg-[#0c0e15] shadow-lg cursor-zoom-in text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <img
              src={resolved}
              alt={alt || 'Imagem'}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="max-h-80 w-auto max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
            />
            <span className="pointer-events-none absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/75 border border-white/15 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" />
            </span>
          </button>
        );
      },
      code: ({ className, children }: { className?: string; children?: React.ReactNode }) => {
        const match = /language-(\w+)/.exec(className || '');
        const rawCode = String(children).replace(/\n$/, '');
        const isBlock = Boolean(match) || rawCode.includes('\n');
        if (isBlock) {
          return (
            <CodeBlock
              language={match?.[1] || 'texto'}
              code={rawCode}
              onSaveToWorkspace={onSaveToWorkspace}
              onOpenInStudio={onOpenInStudio}
            />
          );
        }
        return (
          <code className="px-1.5 py-0.5 rounded-md bg-white/[0.08] font-mono text-[13px] text-blue-200">
            {children}
          </code>
        );
      },
    }),
    [onSaveToWorkspace, onOpenInStudio, onOpenImage]
  );

  const handleServerDownload = async (saved: SavedFileMarker) => {
    setDownloadingId(saved.id);
    try {
      await downloadWorkspaceFileFromServer(saved.id, saved.filename);
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div
      className={`space-y-3 text-[15px] leading-[1.68] text-slate-100 break-words ${
        streaming ? 'kash-stream-block' : ''
      }`}
    >
      {segments.map((seg, idx) => {
        if (seg.type === 'saved_file') {
          const isVideo =
            seg.saved.mimeType.toLowerCase().startsWith('video/') ||
            /\.(mp4|webm|mov)$/i.test(seg.saved.filename);
          if (isVideo) {
            return (
              <WorkspaceVideoPlayer
                key={`saved-video-${seg.saved.id}-${idx}`}
                fileId={seg.saved.id}
                mediaUrl={mediaUrlById.get(seg.saved.id)}
                filename={seg.saved.filename}
                sizeBytes={seg.saved.sizeBytes}
                downloading={downloadingId === seg.saved.id}
                onDownload={() => void handleServerDownload(seg.saved)}
                onOpenWorkspace={onOpenWorkspace}
              />
            );
          }

          const isAudio =
            seg.saved.mimeType.toLowerCase().startsWith('audio/') ||
            /\.(wav|mp3|ogg|m4a|aac|flac|opus)$/i.test(seg.saved.filename);
          if (isAudio) {
            return (
              <WorkspaceAudioPlayer
                key={`saved-audio-${seg.saved.id}-${idx}`}
                fileId={seg.saved.id}
                mediaUrl={mediaUrlById.get(seg.saved.id)}
                filename={seg.saved.filename}
                sizeBytes={seg.saved.sizeBytes}
                downloading={downloadingId === seg.saved.id}
                onDownload={() => void handleServerDownload(seg.saved)}
                onOpenWorkspace={onOpenWorkspace}
              />
            );
          }

          const ext = seg.saved.filename.split('.').pop()?.toUpperCase() || 'ARQUIVO';
          const sizeLabel = formatBytes(seg.saved.sizeBytes);
          return (
            <div
              key={`saved-${seg.saved.id}-${idx}`}
              className="rounded-2xl border border-emerald-500/30 bg-[#0e1514] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-white truncate">
                    {seg.saved.filename}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {ext} gerado no servidor {sizeLabel ? `· ${sizeLabel}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingId === seg.saved.id}
                  onClick={() => void handleServerDownload(seg.saved)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingId === seg.saved.id ? 'Baixando...' : 'Baixar arquivo'}</span>
                </button>
                {onOpenInStudio && /\.(html|htm|css|js|jsx|ts|tsx|json|md|svg)$/i.test(seg.saved.filename) && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInStudio({
                        fileId: seg.saved.id,
                        filename: seg.saved.filename,
                        language: ext.toLowerCase(),
                        content: '',
                      })
                    }
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-400/30 text-blue-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>Abrir no Studio</span>
                  </button>
                )}
                {onOpenWorkspace && (
                  <button
                    type="button"
                    onClick={onOpenWorkspace}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer whitespace-nowrap"
                  >
                    Biblioteca
                  </button>
                )}
              </div>
            </div>
          );
        }

        if (seg.type === 'file') {
          return (
            <div
              key={`file-${idx}`}
              className="rounded-xl border border-blue-500/30 bg-[#0e121c] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.06] bg-[#131826]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileCode2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-mono text-xs font-medium text-white truncate">
                    {seg.file.filename}
                  </span>
                  <span className="text-xs text-slate-400 shrink-0">
                    · {seg.file.language}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadOriginalFile(seg.file.filename, seg.file.content)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar</span>
                  </button>
                  {onOpenInStudio && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenInStudio({
                          filename: seg.file.filename,
                          language: seg.file.language,
                          content: seg.file.content,
                        })
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Code2 className="w-3.5 h-3.5 text-blue-400" />
                      <span>Abrir no Studio</span>
                    </button>
                  )}
                  {onOpenWorkspace && (
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Biblioteca</span>
                    </button>
                  )}
                </div>
              </div>
              <pre className="p-3.5 max-h-64 overflow-auto text-xs font-mono text-slate-300 leading-relaxed">
                <code>{seg.file.content}</code>
              </pre>
            </div>
          );
        }

        if (streaming) {
          const blocks = splitStreamingMarkdownBlocks(seg.text);
          const lastIdx = blocks.length - 1;
          return (
            <React.Fragment key={`md-${idx}`}>
              {blocks.map((blockText, bIdx) => (
                <MarkdownBlock
                  key={`md-${idx}-${bIdx}`}
                  text={bIdx === lastIdx ? stabilizeStreamingMarkdown(blockText) : blockText}
                  components={markdownComponents}
                />
              ))}
            </React.Fragment>
          );
        }

        return (
          <MarkdownBlock
            key={`md-${idx}`}
            text={seg.text}
            components={markdownComponents}
          />
        );
      })}

      {previewProject.hasWebProject && !streaming && (
        <ChatAppPreviewCard
          inlineFiles={previewProject.inlineFiles}
          savedFileRefs={previewProject.savedFileRefs}
          workspaceFiles={workspaceFiles}
          onOpenWorkspace={onOpenWorkspace}
          onOpenInStudio={onOpenInStudio}
        />
      )}
    </div>
  );
});
