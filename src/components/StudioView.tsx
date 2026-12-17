import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FilePlus2,
  FileText,
  FolderGit2,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Palette,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Terminal,
  Trash2,
  Wand2,
  WrapText,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  apiFetch,
  downloadPwaBundleFromServer,
  downloadWorkspaceFileFromServer,
  executeDirectTool,
  streamStudioGenerateApp,
} from '../lib/api.ts';
import {
  buildMultiFilePreviewDocument,
} from '../lib/appPreviewBuilder.ts';
import type { ModelDefinition, WorkspaceFile } from '../types/kash.ts';
import { GlassSelect } from './GlassSelect.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface StudioViewProps {
  files: WorkspaceFile[];
  models: ModelDefinition[];
  selectedModel: string;
  initialFileId?: number | null;
  onCreateFile: (payload: {
    filename: string;
    projectName: string;
    folderPath?: string;
    content: string;
    language: string;
  }) => Promise<WorkspaceFile>;
  onUpdateFile: (
    id: number,
    patch: { filename?: string; projectName?: string; content?: string }
  ) => Promise<void>;
  onDeleteFile?: (id: number) => Promise<void>;
  onEnsureFileContent?: (fileId: number) => Promise<WorkspaceFile | null>;
  onFileGenerated: (file: WorkspaceFile) => void;
  onFilesBatchCreated?: (files: WorkspaceFile[]) => void;
}

type StudioStack = 'web' | 'react' | 'pwa' | 'node';
type ThemeStyle = 'auto' | 'dark' | 'light' | 'corporate' | 'editorial';
type AiMode = 'generate' | 'edit-file' | 'edit-project';
type WorkspaceMode = 'editor' | 'split' | 'preview';
type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

interface ConsoleEntry {
  id: number;
  level: 'log' | 'warn' | 'error';
  text: string;
}

interface AiSnapshot {
  label: string;
  projectName: string;
  files: Array<{ id: number | null; filename: string; content: string }>;
}

const STARTER_TEMPLATE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>KASH Studio</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background: #07090e;
      color: #f8fafc;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .panel {
      width: 100%;
      max-width: 480px;
      background: #10141f;
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 16px;
      padding: 28px;
    }
    h1 { font-size: 20px; font-weight: 700; margin-bottom: 8px; }
    p { font-size: 14px; color: #94a3b8; line-height: 1.6; margin-bottom: 20px; }
    button {
      width: 100%;
      padding: 12px 16px;
      border-radius: 10px;
      border: 0;
      background: #2563eb;
      color: #fff;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    button:hover { background: #1d4ed8; }
    .out { margin-top: 14px; font-size: 13px; color: #93c5fd; min-height: 20px; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <div class="panel">
    <h1>KASH Studio</h1>
    <p>Descreva o aplicativo que deseja criar no painel acima e acompanhe a renderização instantânea na Prévia ao Vivo.</p>
    <button id="btn">Testar interação</button>
    <div id="out" class="out"></div>
  </div>
  <script>
    let clicks = 0;
    document.getElementById('btn').addEventListener('click', () => {
      clicks += 1;
      document.getElementById('out').textContent = 'Interação executada ' + clicks + ' vez(es).';
    });
  </script>
</body>
</html>`;

const STACK_OPTIONS: Array<{ value: StudioStack; label: string; shortLabel: string }> = [
  { value: 'web', label: 'Site / Web App (HTML + CSS + JS)', shortLabel: 'Site / Web' },
  { value: 'react', label: 'React 18 + Tailwind', shortLabel: 'React' },
  { value: 'pwa', label: 'App Mobile (PWA)', shortLabel: 'Mobile' },
  { value: 'node', label: 'Script JS / TypeScript', shortLabel: 'Script JS/TS' },
];

const THEME_STYLE_OPTIONS: Array<{ value: ThemeStyle; label: string }> = [
  { value: 'auto', label: 'Estilo Automático' },
  { value: 'dark', label: 'Escuro Moderno' },
  { value: 'light', label: 'Claro Minimalista' },
  { value: 'corporate', label: 'SaaS Corporativo' },
  { value: 'editorial', label: 'Editorial' },
];

const APP_STARTER_IDEAS: Array<{ title: string; prompt: string; stack: StudioStack }> = [
  {
    title: 'Painel Financeiro',
    prompt:
      'Controle financeiro pessoal completo com saldo atual, receitas e despesas por categoria, gráfico mensal em SVG/Canvas, metas de economia e persistência automática',
    stack: 'web',
  },
  {
    title: 'Quadro Kanban',
    prompt:
      'Quadro Kanban interativo com colunas A Fazer, Em Progresso e Concluído, filtros por prioridade, busca em tempo real e criação/edição de tarefas',
    stack: 'react',
  },
  {
    title: 'Hábitos Mobile',
    prompt:
      'Aplicativo mobile de acompanhamento de hábitos diários e foco com sequência de dias, barra inferior fixa e estatísticas semanais',
    stack: 'pwa',
  },
  {
    title: 'Landing Page SaaS',
    prompt:
      'Página de apresentação de produto SaaS com seção hero, demonstração interativa de calculadora de ROI, planos comparativos e formulário funcional',
    stack: 'web',
  },
];

const EVOLVE_QUICK_ACTIONS: Array<{ title: string; prompt: string }> = [
  {
    title: 'Responsivo no celular',
    prompt:
      'Ajuste todo o layout para ficar perfeito em telas de celular (390px), com espaçamento confortável e botões fáceis de tocar sem estourar a largura.',
  },
  {
    title: 'Refinar visual e fluidez',
    prompt:
      'Eleve o acabamento visual com tipografia mais clara, contraste equilibrado, transições rápidas e micro-interações polidas.',
  },
  {
    title: 'Busca e filtros',
    prompt:
      'Adicione barra de busca instantânea e filtros funcionais para navegar pelos itens em tempo real.',
  },
  {
    title: 'Validar e corrigir bugs',
    prompt:
      'Revise possíveis erros de JavaScript, valide entradas de formulário, trate estados vazios e garanta que todos os botões funcionem perfeitamente.',
  },
];

function normalizePath(p: string): string {
  return p.replace(/^\.?\//, '').replace(/^\//, '').trim().toLowerCase();
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatStudioCode(code: string, filename: string): { formatted: string; error?: string } {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'json') {
    try {
      return { formatted: JSON.stringify(JSON.parse(code), null, 2) };
    } catch (err) {
      return {
        formatted: code,
        error: err instanceof Error ? `JSON inválido: ${err.message}` : 'JSON inválido.',
      };
    }
  }

  if (ext === 'html' || ext === 'htm' || ext === 'svg') {
    const voidTags = new Set([
      'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
      'link', 'meta', 'param', 'source', 'track', 'wbr', '!doctype',
    ]);
    const lines = code
      .replace(/>\s*</g, '>\n<')
      .split('\n')
      .map((l) => l.trim())
      .filter((l, i, arr) => l.length > 0 || (i > 0 && arr[i - 1].length > 0));
    let indent = 0;
    const out: string[] = [];
    for (const line of lines) {
      const closingMatch = /^<\/([a-z0-9-]+)/i.exec(line);
      if (closingMatch) {
        indent = Math.max(0, indent - 1);
      }
      out.push(`${'  '.repeat(indent)}${line}`);
      const openMatch = /^<([a-z0-9!-]+)/i.exec(line);
      if (
        openMatch &&
        !closingMatch &&
        !voidTags.has(openMatch[1].toLowerCase()) &&
        !/\/>$/.test(line) &&
        !new RegExp(`</${openMatch[1]}>\\s*$`, 'i').test(line)
      ) {
        indent += 1;
      }
    }
    return { formatted: out.join('\n') };
  }

  if (['css', 'js', 'ts', 'jsx', 'tsx'].includes(ext)) {
    const rawLines = code.split('\n');
    let indent = 0;
    const out: string[] = [];
    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed) {
        if (out[out.length - 1] !== '') out.push('');
        continue;
      }
      const leadingClose = /^[}\])]/.test(trimmed) ? 1 : 0;
      const currentIndent = Math.max(0, indent - leadingClose);
      out.push(`${'  '.repeat(currentIndent)}${trimmed}`);
      const stripped = trimmed
        .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '')
        .replace(/\/\/.*$/, '');
      const opens = (stripped.match(/[{\[(]/g) || []).length;
      const closes = (stripped.match(/[}\])]/g) || []).length;
      indent = Math.max(0, indent + opens - closes);
    }
    return { formatted: out.join('\n').trimEnd() + '\n' };
  }

  return { formatted: code.split('\n').map((l) => l.trimEnd()).join('\n') };
}

export const StudioView: React.FC<StudioViewProps> = ({
  files = [],
  models = [],
  selectedModel,
  initialFileId,
  onCreateFile,
  onUpdateFile,
  onDeleteFile,
  onEnsureFileContent,
  onFileGenerated,
  onFilesBatchCreated,
}) => {
  const safeFiles = useMemo(() => (Array.isArray(files) ? files.filter(Boolean) : []), [files]);
  const safeModels = useMemo(() => (Array.isArray(models) ? models.filter(Boolean) : []), [models]);
  const editableFiles = useMemo(() => safeFiles.filter((f) => !f.isBinary), [safeFiles]);

  const projectGroups = useMemo(() => {
    const map = new Map<string, WorkspaceFile[]>();
    for (const f of editableFiles) {
      const proj = f.projectName?.trim() || 'KASH Studio';
      const arr = map.get(proj) || [];
      arr.push(f);
      map.set(proj, arr);
    }
    return map;
  }, [editableFiles]);

  const initialFile = useMemo(
    () =>
      (initialFileId ? editableFiles.find((f) => f.id === initialFileId) : undefined) ||
      editableFiles[0] ||
      null,
    [editableFiles, initialFileId]
  );

  const [selectedFileId, setSelectedFileId] = useState<number | null>(initialFile?.id ?? null);
  const [filename, setFilename] = useState(initialFile?.filename || 'index.html');
  const [projectName, setProjectName] = useState(initialFile?.projectName || 'App KASH Studio');

  // Track unsaved edits per file ID so switching tabs never loses work
  const [draftByFileId, setDraftByFileId] = useState<Record<number, string>>({});
  const [scratchCode, setScratchCode] = useState<string>(
    typeof initialFile?.content === 'string' && initialFile.content
      ? initialFile.content
      : STARTER_TEMPLATE_HTML
  );

  const activeSavedFile = useMemo(
    () => (selectedFileId ? editableFiles.find((f) => f.id === selectedFileId) || null : null),
    [editableFiles, selectedFileId]
  );

  const safeCode = useMemo(() => {
    if (selectedFileId && typeof draftByFileId[selectedFileId] === 'string') {
      return draftByFileId[selectedFileId];
    }
    if (activeSavedFile && typeof activeSavedFile.content === 'string') {
      return activeSavedFile.content;
    }
    return scratchCode;
  }, [selectedFileId, draftByFileId, activeSavedFile, scratchCode]);

  const updateCurrentCode = useCallback(
    (next: string) => {
      if (selectedFileId) {
        setDraftByFileId((prev) => ({ ...prev, [selectedFileId]: next }));
      } else {
        setScratchCode(next);
      }
    },
    [selectedFileId]
  );

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? 'editor' : 'split'
  );
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [aiPanelOpen, setAiPanelOpen] = useState(true);

  const [aiMode, setAiMode] = useState<AiMode>('generate');
  const [stack, setStack] = useState<StudioStack>('web');
  const [themeStyle, setThemeStyle] = useState<ThemeStyle>('auto');
  const [evolutionMode, setEvolutionMode] = useState<'evolve' | 'scratch'>('evolve');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiModel, setAiModel] = useState(() => {
    if (selectedModel && safeModels.some((m) => m.id === selectedModel)) {
      return selectedModel;
    }
    return safeModels[0]?.id || 'gemini-4-hydrogen';
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [streamFilesDetected, setStreamFilesDetected] = useState<string[]>([]);
  const [streamBytes, setStreamBytes] = useState<number>(0);
  const [streamElapsedSec, setStreamElapsedSec] = useState<number>(0);
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiSnapshots, setAiSnapshots] = useState<AiSnapshot[]>([]);

  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilenameInput, setNewFilenameInput] = useState('');
  const [renamingProject, setRenamingProject] = useState(false);
  const [renameProjectInput, setRenameProjectInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [sandboxOut, setSandboxOut] = useState<string | null>(null);
  const [sandboxTestCode, setSandboxTestCode] = useState<string>('');
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const [consoleFilter, setConsoleFilter] = useState<'all' | 'error'>('all');
  const [showConsole, setShowConsole] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [wordWrap, setWordWrap] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lineGutterRef = useRef<HTMLDivElement | null>(null);
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastPromptHeightRef = useRef<number>(42);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const [debouncedCode, setDebouncedCode] = useState(safeCode);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedCode(safeCode);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [safeCode]);

  // Elapsed timer while AI is generating/editing
  useEffect(() => {
    if (!aiLoading) {
      setStreamElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setStreamElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [aiLoading]);

  // Auto-grow AI prompt textarea via rAF without layout thrashing
  useEffect(() => {
    const el = promptTextareaRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(() => {
      el.style.height = 'auto';
      const next = Math.min(132, Math.max(40, el.scrollHeight));
      if (next !== lastPromptHeightRef.current) {
        lastPromptHeightRef.current = next;
      }
      el.style.height = `${next}px`;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [aiPrompt]);

  // Close export popover on outside pointer or Escape
  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointer = (e: MouseEvent | TouchEvent) => {
      if (exportMenuRef.current?.contains(e.target as Node)) return;
      setExportMenuOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('touchstart', handlePointer);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('touchstart', handlePointer);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!initialFileId) return;
    const found = editableFiles.find((f) => f.id === initialFileId);
    if (found) {
      setSelectedFileId(found.id);
      setFilename(found.filename || 'index.html');
      setProjectName(found.projectName || 'KASH Studio');
      const nextCode = typeof found.content === 'string' ? found.content : '';
      setDebouncedCode(nextCode);
      setSandboxOut(null);
      setErrorMsg(null);
      if (found.hasContent && !found.content && onEnsureFileContent) {
        void onEnsureFileContent(found.id).then((loaded) => {
          if (loaded?.content) {
            setDebouncedCode(loaded.content);
          }
        });
      }
    }
  }, [initialFileId, editableFiles, onEnsureFileContent]);

  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data as { source?: string; level?: 'log' | 'warn' | 'error'; text?: string } | null;
      if (!data || data.source !== 'kash-studio-preview' || !data.text) return;
      setConsoleEntries((prev) => [
        ...prev.slice(-39),
        {
          id: Date.now() + Math.random(),
          level: data.level || 'log',
          text: String(data.text).slice(0, 600),
        },
      ]);
      if (data.level === 'error') {
        setShowConsole(true);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreenPreview) {
        setIsFullscreenPreview(false);
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
        }
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreenPreview(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreenPreview]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => {
      setIsDesktop(mq.matches);
      if (!mq.matches) {
        setWorkspaceMode((prev) => (prev === 'split' ? 'editor' : prev));
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const activeProjectFiles = useMemo(() => {
    const list = projectGroups.get(projectName) || [];
    if (list.length > 0) return list;
    return editableFiles.filter((f) => f.projectName === projectName);
  }, [projectGroups, projectName, editableFiles]);

  const projectNamesList = useMemo(() => {
    const names = Array.from(projectGroups.keys());
    if (projectName && !names.includes(projectName)) {
      names.unshift(projectName);
    }
    return names;
  }, [projectGroups, projectName]);

  const unsavedFileIds = useMemo(() => {
    const dirty = new Set<number>();
    for (const f of activeProjectFiles) {
      if (typeof draftByFileId[f.id] === 'string' && draftByFileId[f.id] !== (f.content || '')) {
        dirty.add(f.id);
      }
    }
    return dirty;
  }, [activeProjectFiles, draftByFileId]);

  const hasUnsavedChanges = useMemo(() => {
    if (!activeSavedFile) return safeCode !== STARTER_TEMPLATE_HTML;
    return unsavedFileIds.size > 0;
  }, [activeSavedFile, safeCode, unsavedFileIds]);

  const getEffectiveFileContent = useCallback(
    (f: WorkspaceFile): string => {
      if (typeof draftByFileId[f.id] === 'string') return draftByFileId[f.id];
      return typeof f.content === 'string' ? f.content : '';
    },
    [draftByFileId]
  );

  const toggleFullscreenPreview = async () => {
    if (!isFullscreenPreview) {
      setWorkspaceMode('preview');
      setIsFullscreenPreview(true);
      try {
        await previewStageRef.current?.requestFullscreen?.();
      } catch {
        // CSS fixed inset-0 handles fullscreen cleanly inside iframes
      }
    } else {
      setIsFullscreenPreview(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  const selectFile = (file: WorkspaceFile) => {
    setSelectedFileId(file.id);
    setFilename(file.filename || 'index.html');
    setProjectName(file.projectName || 'KASH Studio');
    const nextCode = getEffectiveFileContent(file);
    setDebouncedCode(nextCode);
    setSandboxOut(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmDeleteId(null);
    if (file.hasContent && !file.content && onEnsureFileContent) {
      void onEnsureFileContent(file.id).then((loaded) => {
        if (loaded?.content) {
          setDebouncedCode(loaded.content);
        }
      });
    }
  };

  const handleSelectProject = (nextProj: string) => {
    setProjectName(nextProj);
    setRenamingProject(false);
    const projFiles = projectGroups.get(nextProj) || [];
    const entry =
      projFiles.find((f) => /^index\.html?$/i.test(f.filename)) ||
      projFiles.find((f) => /\.html?$/i.test(f.filename)) ||
      projFiles[0];
    if (entry) {
      selectFile(entry);
    } else {
      setSelectedFileId(null);
      setFilename('index.html');
      setScratchCode(STARTER_TEMPLATE_HTML);
      setDebouncedCode(STARTER_TEMPLATE_HTML);
    }
  };

  const handleNewPrototype = () => {
    const proj = `App_${Date.now().toString().slice(-4)}`;
    setSelectedFileId(null);
    setFilename('index.html');
    setProjectName(proj);
    setScratchCode(STARTER_TEMPLATE_HTML);
    setDebouncedCode(STARTER_TEMPLATE_HTML);
    setSandboxOut(null);
    setConsoleEntries([]);
    setAiMode('generate');
    setEvolutionMode('scratch');
    setAiPanelOpen(true);
    setStatusMsg(`Novo projeto "${proj}" iniciado. Descreva seu aplicativo abaixo para criar.`);
  };

  const handleRenameProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextName = renameProjectInput.trim().slice(0, 60);
    if (!nextName || nextName === projectName) {
      setRenamingProject(false);
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await Promise.all(
        activeProjectFiles.map((f) => onUpdateFile(f.id, { projectName: nextName }))
      );
      setProjectName(nextName);
      setRenamingProject(false);
      setStatusMsg(`Projeto renomeado para "${nextName}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Não foi possível renomear o projeto.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProjectFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFilenameInput.trim();
    if (!clean) return;
    setErrorMsg(null);
    try {
      const ext = clean.split('.').pop()?.toLowerCase() || 'txt';
      const starter =
        ext === 'css'
          ? '/* Estilos do app */\n'
          : ext === 'js'
          ? '// Lógica do app\n'
          : ext === 'jsx' || ext === 'tsx'
          ? 'const { useState } = React;\n\nfunction App() {\n  return <div>Novo componente</div>;\n}\n'
          : '';
      const created = await onCreateFile({
        filename: clean,
        projectName: projectName.trim() || 'App KASH Studio',
        folderPath: '/studio',
        content: starter,
        language: ext,
      });
      setNewFilenameInput('');
      setCreatingFile(false);
      selectFile(created);
      setStatusMsg(`Arquivo "${created.filename}" criado em ${created.projectName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar arquivo.');
    }
  };

  const handleSave = useCallback(async () => {
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const ext = filename.split('.').pop()?.toLowerCase() || 'html';
      if (selectedFileId) {
        const idsToSave = Array.from(new Set<number>([selectedFileId, ...Array.from(unsavedFileIds)]));
        await Promise.all(
          idsToSave.map((id) => {
            const target = activeProjectFiles.find((f) => f.id === id);
            const contentToSave =
              typeof draftByFileId[id] === 'string'
                ? draftByFileId[id]
                : target?.content || '';
            const nextFilename = id === selectedFileId ? filename : target?.filename;
            return onUpdateFile(id, {
              filename: nextFilename,
              projectName,
              content: contentToSave,
            });
          })
        );
        setDraftByFileId((prev) => {
          const next = { ...prev };
          for (const id of idsToSave) delete next[id];
          return next;
        });
        setStatusMsg(
          idsToSave.length > 1
            ? `${idsToSave.length} arquivos salvos em "${projectName}".`
            : `Arquivo "${filename}" salvo.`
        );
      } else {
        const created = await onCreateFile({
          filename,
          projectName,
          folderPath: '/studio',
          content: safeCode,
          language: ext,
        });
        setSelectedFileId(created.id);
        setStatusMsg(`Arquivo "${created.filename}" salvo no projeto "${projectName}".`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar arquivo.');
    } finally {
      setSaving(false);
    }
  }, [
    filename,
    selectedFileId,
    unsavedFileIds,
    activeProjectFiles,
    draftByFileId,
    projectName,
    onUpdateFile,
    onCreateFile,
    safeCode,
  ]);

  const captureSnapshot = (label: string) => {
    const snap: AiSnapshot = {
      label,
      projectName,
      files:
        activeProjectFiles.length > 0
          ? activeProjectFiles.map((f) => ({
              id: f.id,
              filename: f.filename,
              content: getEffectiveFileContent(f),
            }))
          : [{ id: null, filename, content: safeCode }],
    };
    setAiSnapshots((prev) => [snap, ...prev.slice(0, 4)]);
  };

  const handleRestoreSnapshot = async () => {
    const latest = aiSnapshots[0];
    if (!latest) return;
    setErrorMsg(null);
    if (latest.files.length === 1 && latest.files[0].id === null) {
      setSelectedFileId(null);
      setFilename(latest.files[0].filename);
      setScratchCode(latest.files[0].content);
      setDebouncedCode(latest.files[0].content);
    } else {
      const draftPatch: Record<number, string> = {};
      for (const item of latest.files) {
        if (item.id) {
          draftPatch[item.id] = item.content;
        }
      }
      setDraftByFileId((prev) => ({ ...prev, ...draftPatch }));
      const currentTarget =
        latest.files.find((f) => f.id === selectedFileId) || latest.files[0];
      if (currentTarget) {
        setDebouncedCode(currentTarget.content);
      }
    }
    setAiSnapshots((prev) => prev.slice(1));
    setPreviewNonce((n) => n + 1);
    setStatusMsg(`Estado anterior (${latest.label}) restaurado. Clique em Salvar se desejar confirmar.`);
  };

  const handleCancelAi = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiLoading(false);
    setStatusMsg('Geração interrompida.');
  };

  const executeAiEdit = async (opts: {
    scope: 'file' | 'project';
    instruction: string;
    runtimeError?: string;
  }) => {
    if (aiLoading) return;
    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;

    captureSnapshot(opts.runtimeError ? 'Antes da autocorreção' : `Antes de ${opts.scope === 'project' ? 'ajustar projeto' : `ajustar ${filename}`}`);
    setAiLoading(true);
    setStreamFilesDetected([]);
    setStreamBytes(0);
    setErrorMsg(null);
    setStatusMsg(
      opts.runtimeError
        ? 'Diagnosticando erro de execução e reparando arquivos...'
        : opts.scope === 'project'
        ? 'Aplicando atualização coordenada nos arquivos do projeto...'
        : `Aplicando melhorias em ${filename}...`
    );

    try {
      const res = await apiFetch<{
        updatedContent?: string;
        updatedFiles?: WorkspaceFile[];
        summary?: string;
        modelUsed?: string;
      }>('/api/studio/ai-edit', {
        method: 'POST',
        timeoutMs: 180_000,
        signal: ctrl.signal,
        body: JSON.stringify({
          filename,
          content: safeCode,
          instruction: opts.instruction,
          scope: opts.scope,
          runtimeError: opts.runtimeError,
          modelId: aiModel || 'gemini-4-hydrogen',
          projectName,
          projectFiles: activeProjectFiles.map((f) => ({
            filename: f.filename,
            content: getEffectiveFileContent(f),
          })),
        }),
      });

      if (Array.isArray(res?.updatedFiles) && res.updatedFiles.length > 0) {
        const updatedList = res.updatedFiles.filter(Boolean);
        onFilesBatchCreated?.(updatedList);
        setDraftByFileId((prev) => {
          const next = { ...prev };
          for (const uf of updatedList) delete next[uf.id];
          return next;
        });
        const target =
          updatedList.find((f) => f.filename === filename) ||
          updatedList.find((f) => /^index\.html?$/i.test(f.filename)) ||
          updatedList[0];
        if (target) {
          setSelectedFileId(target.id);
          setFilename(target.filename);
          setDebouncedCode(target.content || '');
        }
        setConsoleEntries([]);
        setPreviewNonce((n) => n + 1);
        setAiPrompt('');
        setStatusMsg(
          `${res.summary || 'Projeto atualizado'} (${updatedList.length} arquivo(s) · ${res.modelUsed || aiModel}).`
        );
      } else {
        if (typeof res?.updatedContent !== 'string' || !res.updatedContent.trim()) {
          throw new Error('A IA não retornou código atualizado para este arquivo.');
        }
        updateCurrentCode(res.updatedContent);
        setDebouncedCode(res.updatedContent);
        setConsoleEntries([]);
        setAiPrompt('');
        setPreviewNonce((n) => n + 1);
        setStatusMsg(
          `Arquivo "${filename}" atualizado via ${res.modelUsed || aiModel}. Clique em Salvar para persistir.`
        );
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setStatusMsg(null);
      const rawMsg = err instanceof Error ? err.message : 'Falha na operação de IA do Studio.';
      const cleanMsg =
        /unexpected token '<'|<!doctype|<html|not valid json/i.test(rawMsg)
          ? 'O servidor retornou uma resposta inválida ou demorou para responder. Tente novamente com Gemini 4 Flash.'
          : rawMsg;
      setErrorMsg(cleanMsg);
    } finally {
      if (aiAbortRef.current === ctrl) aiAbortRef.current = null;
      setAiLoading(false);
    }
  };

  const handleAiSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;

    if (aiMode === 'edit-file' || aiMode === 'edit-project') {
      await executeAiEdit({
        scope: aiMode === 'edit-project' ? 'project' : 'file',
        instruction: aiPrompt.trim(),
      });
      return;
    }

    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;

    captureSnapshot('Antes da criação com IA');
    setAiLoading(true);
    setStreamFilesDetected([]);
    setStreamBytes(0);
    setErrorMsg(null);
    setStatusMsg('Arquitetando estrutura e interface do aplicativo...');
    setConsoleEntries([]);

    try {
      const shouldEvolve =
        evolutionMode === 'evolve' && (selectedFileId !== null || activeProjectFiles.length > 0);
      const res = await streamStudioGenerateApp(
        {
          prompt: aiPrompt.trim(),
          projectName: shouldEvolve ? projectName : undefined,
          stack,
          themeStyle,
          evolutionMode: shouldEvolve ? 'evolve' : 'scratch',
          modelId: aiModel || 'gemini-4-hydrogen',
          existingFiles: shouldEvolve
            ? activeProjectFiles.map((f) => ({
                filename: f.filename,
                content: getEffectiveFileContent(f),
              }))
            : [],
          signal: ctrl.signal,
        },
        {
          onStatus: (message, chars, detected) => {
            setStatusMsg(message);
            if (typeof chars === 'number') setStreamBytes(chars);
            if (Array.isArray(detected)) setStreamFilesDetected(detected);
          },
        }
      );

      const createdFiles = Array.isArray(res?.files) ? res.files.filter(Boolean) : [];
      if (createdFiles.length === 0) {
        throw new Error(
          'O servidor não retornou os arquivos do aplicativo. Tente novamente ou use Gemini 4 Flash.'
        );
      }

      setDraftByFileId((prev) => {
        const next = { ...prev };
        for (const cf of createdFiles) delete next[cf.id];
        return next;
      });
      onFilesBatchCreated?.(createdFiles);
      createdFiles.forEach((f) => onFileGenerated(f));

      const entry =
        createdFiles.find((f) => f.filename === res?.entryFile) ||
        createdFiles.find((f) => /^index\.html?$/i.test(f.filename)) ||
        createdFiles[0];
      if (entry) {
        setSelectedFileId(entry.id);
        setFilename(entry.filename || 'index.html');
        setProjectName(res?.projectName || projectName || 'App KASH Studio');
        const nextContent = typeof entry.content === 'string' ? entry.content : '';
        setDebouncedCode(nextContent);
      }
      setPreviewNonce((n) => n + 1);
      setAiPrompt('');
      setEvolutionMode('evolve');
      setStatusMsg(
        `${res?.summary || 'Aplicativo criado'} (${createdFiles.length} arquivos · ${res?.modelUsed || aiModel}).`
      );
      if (stack !== 'node' && workspaceMode === 'editor') {
        setWorkspaceMode(isDesktop ? 'split' : 'preview');
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setStatusMsg(null);
      const rawMsg = err instanceof Error ? err.message : 'Falha na operação de IA do Studio.';
      const cleanMsg =
        /unexpected token '<'|<!doctype|<html|not valid json/i.test(rawMsg)
          ? 'O servidor retornou uma resposta inválida ou demorou para responder. Tente novamente com Gemini 4 Flash.'
          : rawMsg;
      setErrorMsg(cleanMsg);
    } finally {
      if (aiAbortRef.current === ctrl) aiAbortRef.current = null;
      setAiLoading(false);
    }
  };

  const handleRunJsSandbox = async (customTestCode?: string) => {
    setErrorMsg(null);
    setSandboxOut('Executando no sandbox...');
    const lower = filename.toLowerCase();
    const lang = lower.endsWith('.json')
      ? 'json'
      : lower.endsWith('.py')
      ? 'python'
      : lower.endsWith('.ts') || lower.endsWith('.tsx')
      ? 'typescript'
      : 'javascript';

    let payloadCode = safeCode;
    if (lang === 'javascript' || lang === 'typescript') {
      const siblingChunks: string[] = [];
      const importRegex = /^\s*import\s+[\s\S]*?\bfrom\s+['"](\.[^'"]+)['"]\s*;?\s*$/gm;
      let match: RegExpExecArray | null;
      while ((match = importRegex.exec(safeCode)) !== null) {
        const rel = match[1].replace(/^\.\//, '').replace(/\.(js|ts|mjs|cjs)$/i, '');
        const sibling = activeProjectFiles.find((f) => {
          if (f.filename === filename) return false;
          const clean = normalizePath(f.filename).replace(/\.(js|ts|mjs|cjs)$/i, '');
          return clean === rel.toLowerCase();
        });
        if (sibling) {
          siblingChunks.push(getEffectiveFileContent(sibling));
        }
      }
      if (siblingChunks.length > 0) {
        payloadCode = `${siblingChunks.join('\n\n')}\n\n${safeCode}`;
      }
    }

    try {
      const res = await executeDirectTool<{
        ok: boolean;
        stdout: string;
        stderr: string;
        returnValue: string;
        durationMs: number;
        testsPassed?: number;
        testsFailed?: number;
      }>('sandbox', {
        code: payloadCode,
        language: lang,
        ...(customTestCode?.trim() ? { testCode: customTestCode } : {}),
      });
      const testLine =
        typeof res.testsPassed === 'number' || typeof res.testsFailed === 'number'
          ? `Testes: ${res.testsPassed ?? 0} aprovados, ${res.testsFailed ?? 0} falhos`
          : '';
      const parts = [
        res.stdout ? `Saída:\n${res.stdout}` : '',
        res.returnValue ? `Retorno: ${res.returnValue}` : '',
        testLine,
        res.stderr ? `Erros:\n${res.stderr}` : '',
        `${res.ok ? 'Concluído' : 'Falhou'} em ${res.durationMs}ms (${lang.toUpperCase()})`,
      ].filter(Boolean);
      setSandboxOut(parts.join('\n\n'));
    } catch (err) {
      setSandboxOut(err instanceof Error ? err.message : 'Erro ao executar.');
    }
  };

  const handleExportStandaloneHtml = () => {
    const htmlBundle = buildMultiFilePreviewDocument({
      activeFilename: filename,
      activeCode: safeCode,
      projectFiles: activeProjectFiles.map((f) => ({
        filename: f.filename,
        content: getEffectiveFileContent(f),
      })),
      includeConsoleBridge: false,
    });
    const cleanBase =
      (projectName || 'app_kash').toLowerCase().replace(/[^a-z0-9-_]+/g, '_') || 'app_kash';
    const blob = new Blob([htmlBundle], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cleanBase}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMsg(`Arquivo único "${cleanBase}.html" compilado e baixado.`);
  };

  const handleExportFormat = async (format: 'pdf' | 'docx' | 'html' | 'zip') => {
    setExporting(true);
    setErrorMsg(null);
    try {
      const base =
        (format === 'zip' ? projectName : filename.replace(/\.[^.]+$/, ''))
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '_') || 'studio_kash';

      const projectBundleFiles = activeProjectFiles.map((f) => ({
        path: f.filename,
        content: f.id === selectedFileId ? safeCode : getEffectiveFileContent(f),
      }));
      if (!projectBundleFiles.some((f) => f.path === filename)) {
        projectBundleFiles.unshift({ path: filename, content: safeCode });
      }

      const out = await executeDirectTool<{ file: WorkspaceFile | null }>('generate_document', {
        format,
        filename: `${base}.${format}`,
        title: format === 'zip' ? projectName : filename,
        content: safeCode,
        ...(format === 'zip' ? { files: projectBundleFiles } : {}),
        projectName,
      });
      if (out?.file) {
        onFileGenerated(out.file);
        await downloadWorkspaceFileFromServer(out.file.id, out.file.filename);
        setStatusMsg(`Pacote "${out.file.filename}" gerado e baixado.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro na exportação.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportAndroid = async () => {
    setExporting(true);
    setErrorMsg(null);
    try {
      await handleSave();
      const out = await executeDirectTool<{ file: WorkspaceFile }>('export_android_zip', {
        projectName,
      });
      if (out?.file) {
        onFileGenerated(out.file);
        await downloadWorkspaceFileFromServer(out.file.id, out.file.filename);
        setStatusMsg(`Projeto Android Capacitor pronto: ${out.file.filename}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao gerar pacote Android.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPwa = async () => {
    setExporting(true);
    setErrorMsg(null);
    try {
      const files = activeProjectFiles.map((f) => ({
        filename: f.filename,
        content: f.id === selectedFileId ? safeCode : getEffectiveFileContent(f),
      }));
      if (!files.some((f) => f.filename === filename)) {
        files.unshift({ filename, content: safeCode });
      }
      await downloadPwaBundleFromServer({
        projectName,
        files,
      });
      setStatusMsg(`Pacote PWA instalável ("${projectName}") baixado com manifest, service worker e ícones.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao gerar pacote PWA.');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(safeCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Code Find matches
  const findMatches = useMemo(() => {
    const q = findQuery.trim();
    if (!q) return [] as number[];
    const lowerCode = safeCode.toLowerCase();
    const lowerQ = q.toLowerCase();
    const hits: number[] = [];
    let pos = 0;
    while (pos < lowerCode.length && hits.length < 300) {
      const idx = lowerCode.indexOf(lowerQ, pos);
      if (idx === -1) break;
      hits.push(idx);
      pos = idx + lowerQ.length;
    }
    return hits;
  }, [safeCode, findQuery]);

  const jumpToFindMatch = useCallback(
    (targetIdx: number) => {
      if (findMatches.length === 0 || !editorTextareaRef.current) return;
      const safeIdx = ((targetIdx % findMatches.length) + findMatches.length) % findMatches.length;
      setFindIndex(safeIdx);
      const start = findMatches[safeIdx];
      const end = start + findQuery.trim().length;
      const ta = editorTextareaRef.current;
      ta.focus();
      ta.setSelectionRange(start, end);
      const linesBefore = safeCode.slice(0, start).split('\n').length - 1;
      ta.scrollTop = Math.max(0, linesBefore * 21 - 80);
    },
    [findMatches, findQuery, safeCode]
  );

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void handleSave();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setFindOpen(true);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = `${safeCode.slice(0, start)}  ${safeCode.slice(end)}`;
      updateCurrentCode(next);
      window.requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  // Drag split-pane divider with pointer support and iframe pointer-shield
  const handleStartSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    setIsDraggingSplit(true);
    const onMove = (moveEvent: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const xInSplit = moveEvent.clientX - rect.left;
      const pct = Math.min(68, Math.max(32, (xInSplit / rect.width) * 100));
      setSplitRatio(pct);
    };
    const onUp = () => {
      setIsDraggingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleFormatCode = () => {
    const { formatted, error } = formatStudioCode(safeCode, filename);
    if (error) {
      setErrorMsg(error);
      return;
    }
    updateCurrentCode(formatted);
    setDebouncedCode(formatted);
    setStatusMsg(`Código de "${filename}" formatado.`);
  };

  const handleDeleteProjectFile = async (file: WorkspaceFile) => {
    if (!onDeleteFile) return;
    setErrorMsg(null);
    try {
      await onDeleteFile(file.id);
      setConfirmDeleteId(null);
      setDraftByFileId((prev) => {
        if (!(file.id in prev)) return prev;
        const next = { ...prev };
        delete next[file.id];
        return next;
      });
      if (selectedFileId === file.id) {
        const remaining = activeProjectFiles.filter((f) => f.id !== file.id);
        const nextTarget =
          remaining.find((f) => /^index\.html?$/i.test(f.filename)) || remaining[0];
        if (nextTarget) {
          selectFile(nextTarget);
        } else {
          setSelectedFileId(null);
          setFilename('index.html');
          setScratchCode(STARTER_TEMPLATE_HTML);
          setDebouncedCode(STARTER_TEMPLATE_HTML);
        }
      }
      setStatusMsg(`Arquivo "${file.filename}" excluído.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir arquivo.');
    }
  };

  const isMarkdown = /\.(md|markdown|txt)$/i.test(filename);
  const isRunnableScript = /\.(js|ts|json|mjs|cjs|py)$/i.test(filename);
  const lineCount = useMemo(() => safeCode.split('\n').length, [safeCode]);
  const lineNumbersText = useMemo(() => {
    const lines = new Array<string>(lineCount);
    for (let i = 0; i < lineCount; i += 1) {
      lines[i] = String(i + 1);
    }
    return lines.join('\n');
  }, [lineCount]);

  const previewHtmlDocument = useMemo(
    () =>
      buildMultiFilePreviewDocument({
        activeFilename: filename,
        activeCode: debouncedCode,
        projectFiles: activeProjectFiles.map((f) => ({
          filename: f.filename,
          content: getEffectiveFileContent(f),
        })),
      }),
    [filename, debouncedCode, activeProjectFiles, getEffectiveFileContent]
  );

  const hasWebPreviewInProject = useMemo(
    () =>
      /\.(html|htm|svg|jsx|tsx)$/i.test(filename) ||
      activeProjectFiles.some((f) => /\.(html|htm)$/i.test(f.filename)),
    [filename, activeProjectFiles]
  );

  const errorEntries = useMemo(
    () => consoleEntries.filter((e) => e.level === 'error'),
    [consoleEntries]
  );

  const visibleConsoleEntries = useMemo(
    () => (consoleFilter === 'error' ? errorEntries : consoleEntries),
    [consoleFilter, errorEntries, consoleEntries]
  );

  const handleAutoFixRuntimeErrors = () => {
    if (errorEntries.length === 0 || aiLoading) return;
    const combinedErrors = Array.from(new Set(errorEntries.map((e) => e.text)))
      .slice(0, 4)
      .join('\n');
    void executeAiEdit({
      scope: activeProjectFiles.length > 1 ? 'project' : 'file',
      instruction: `Corrija definitivamente o(s) seguinte(s) erro(s) de execução detectado(s) na prévia ao vivo, preservando toda a interface e funcionalidades existentes.`,
      runtimeError: combinedErrors,
    });
  };

  const showPreviewPane =
    workspaceMode === 'preview' || workspaceMode === 'split' || isFullscreenPreview;
  const showEditorPane =
    !isFullscreenPreview && (workspaceMode === 'editor' || workspaceMode === 'split');

  const previewNode = showPreviewPane ? (
    <div
      ref={previewStageRef}
      style={
        !isFullscreenPreview && workspaceMode === 'split' && isDesktop
          ? { flexBasis: `${100 - splitRatio}%`, flexGrow: 1, flexShrink: 1 }
          : undefined
      }
      className={
        isFullscreenPreview
          ? 'fixed inset-0 z-[9999] flex flex-col bg-[var(--kash-bg)] overflow-hidden'
          : 'flex-1 flex flex-col bg-[var(--kash-bg)] overflow-hidden min-w-0 min-h-0'
      }
    >
      {/* Preview Control Bar */}
      <div className="px-3 sm:px-4 py-2 border-b border-white/[0.06] bg-[var(--kash-header-bg)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {workspaceMode === 'preview' && !isFullscreenPreview && (
            <button
              type="button"
              onClick={() => setWorkspaceMode(isDesktop ? 'split' : 'editor')}
              className="kash-ios-glass-pill-subtle min-h-[34px] px-3 py-1 rounded-full text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5 text-slate-300" />
              <span className="hidden sm:inline">Editor e IA</span>
            </button>
          )}
          <div className="min-w-0 flex items-center gap-2 text-xs text-slate-300">
            <span className="font-semibold text-white truncate">
              {hasWebPreviewInProject ? projectName : filename}
            </span>
            {hasWebPreviewInProject && !isMarkdown && (
              <span className="hidden xl:inline text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                ·{' '}
                {previewDevice === 'mobile'
                  ? '390px'
                  : previewDevice === 'tablet'
                  ? '768px'
                  : '100%'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasWebPreviewInProject && !isMarkdown && (
            <div className="flex items-center p-0.5 rounded-full bg-white/[0.05]">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                title="Desktop (Tela larga)"
                data-active={previewDevice === 'desktop' ? 'true' : undefined}
                className={`min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  previewDevice === 'desktop'
                    ? 'bg-[var(--kash-accent-active-bg)] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('tablet')}
                title="Tablet (768px)"
                data-active={previewDevice === 'tablet' ? 'true' : undefined}
                className={`min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-medium hidden sm:flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  previewDevice === 'tablet'
                    ? 'bg-[var(--kash-accent-active-bg)] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Tablet className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Tablet</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                title="Celular (390px)"
                data-active={previewDevice === 'mobile' ? 'true' : undefined}
                className={`min-h-[28px] px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  previewDevice === 'mobile'
                    ? 'bg-[var(--kash-accent-active-bg)] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Celular</span>
              </button>
            </div>
          )}

          {errorEntries.length > 0 && (
            <button
              type="button"
              onClick={handleAutoFixRuntimeErrors}
              disabled={aiLoading}
              className="min-h-[32px] px-3 rounded-full bg-red-600/90 hover:bg-red-500 text-[11px] font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Corrigir erro</span>
            </button>
          )}

          {hasWebPreviewInProject && !isMarkdown && (
            <>
              <button
                type="button"
                onClick={() => {
                  setConsoleEntries([]);
                  setPreviewNonce((n) => n + 1);
                }}
                title="Recarregar prévia"
                className="kash-ios-glass-pill-subtle min-h-[32px] min-w-[32px] px-2 rounded-full text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowConsole((v) => !v)}
                className={`min-h-[32px] px-3 rounded-full text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  errorEntries.length > 0
                    ? 'bg-red-500/20 text-red-200'
                    : showConsole
                    ? 'bg-[var(--kash-accent-active-bg)] text-white'
                    : 'kash-ios-glass-pill-subtle text-slate-300 hover:text-white'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span className="tabular-nums hidden sm:inline">
                  Console {consoleEntries.length > 0 ? `(${consoleEntries.length})` : ''}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void toggleFullscreenPreview()}
            title={isFullscreenPreview ? 'Sair da tela cheia (Esc)' : 'Abrir prévia em tela cheia'}
            className={`min-h-[32px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              isFullscreenPreview
                ? 'bg-white text-[#08090a] hover:bg-slate-200'
                : 'kash-ios-glass-cta text-white'
            }`}
          >
            {isFullscreenPreview ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Sair</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tela cheia</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Preview Viewport */}
      {isMarkdown ? (
        <div className="flex-1 overflow-y-auto kash-scroll p-6 bg-[var(--kash-bg)]">
          <div className="max-w-3xl mx-auto">
            <MarkdownRenderer content={safeCode} />
          </div>
        </div>
      ) : !hasWebPreviewInProject ? (
        <div className="flex-1 overflow-y-auto kash-scroll p-6 flex flex-col items-center justify-center bg-[var(--kash-bg)]">
          <div className="w-full max-w-lg kash-ios-group rounded-[24px] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{filename}</p>
                <p className="text-xs text-slate-400 mt-1">
                  Script ou arquivo de dados sem página HTML vinculada. Execute direto no sandbox seguro para testar a saída.
                </p>
              </div>
              {isRunnableScript && (
                <button
                  type="button"
                  onClick={() => void handleRunJsSandbox(sandboxTestCode)}
                  className="min-h-[36px] px-4 rounded-full bg-white text-[#08090a] hover:bg-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Executar</span>
                </button>
              )}
            </div>

            {isRunnableScript && !filename.toLowerCase().endsWith('.json') && (
              <div className="space-y-1">
                <label className="block text-[11px] text-slate-400">
                  Testes automatizados (opcional · assert / assertEqual / test)
                </label>
                <textarea
                  rows={2}
                  value={sandboxTestCode}
                  onChange={(e) => setSandboxTestCode(e.target.value)}
                  placeholder={
                    filename.toLowerCase().endsWith('.py')
                      ? 'Ex: assert soma(2, 3) == 5'
                      : 'Ex: assertEqual(soma(2, 3), 5)'
                  }
                  spellCheck={false}
                  className="w-full p-2.5 rounded-xl bg-black/40 border border-white/[0.08] font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-400/50"
                />
              </div>
            )}

            {sandboxOut ? (
              <pre className="max-h-72 overflow-auto kash-scroll p-3.5 rounded-2xl bg-black/40 text-xs font-mono text-emerald-200 whitespace-pre-wrap">
                {sandboxOut}
              </pre>
            ) : (
              <div className="p-3.5 rounded-2xl bg-black/30 text-xs text-slate-400 tabular-nums">
                {lineCount} linhas · {formatBytesCompact(safeCode.length)}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className={`flex-1 overflow-auto kash-scroll bg-[#05060a] flex items-stretch justify-center min-h-0 ${
            previewDevice === 'desktop'
              ? 'p-0'
              : isFullscreenPreview
              ? 'p-4 sm:p-6'
              : 'p-2 sm:p-4'
          }`}
        >
          <iframe
            key={`${projectName}-${previewNonce}`}
            title="Pré-visualização ao Vivo KASH Studio"
            sandbox="allow-scripts allow-forms allow-modals allow-downloads"
            srcDoc={previewHtmlDocument}
            className={`bg-white border-0 ${isDraggingSplit ? 'pointer-events-none' : ''} ${
              previewDevice === 'mobile'
                ? 'w-[390px] max-w-full h-full rounded-[28px] shadow-2xl'
                : previewDevice === 'tablet'
                ? 'w-[768px] max-w-full h-full rounded-[20px] shadow-2xl'
                : 'w-full h-full rounded-none'
            }`}
          />
        </div>
      )}

      {/* Runtime Console Drawer */}
      {showConsole && hasWebPreviewInProject && !isMarkdown && (
        <div className="max-h-48 overflow-y-auto kash-scroll border-t border-white/[0.06] bg-[var(--kash-panel-bg)] p-3 font-mono text-[11px] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2 text-slate-400 mb-1.5">
            <div className="flex items-center gap-2">
              <span className="font-sans font-semibold text-slate-200">Console</span>
              <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.05] font-sans">
                <button
                  type="button"
                  onClick={() => setConsoleFilter('all')}
                  className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer ${
                    consoleFilter === 'all' ? 'bg-white/[0.14] text-white' : 'text-slate-400'
                  }`}
                >
                  Todos ({consoleEntries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleFilter('error')}
                  className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer ${
                    consoleFilter === 'error' ? 'bg-red-500/25 text-red-200' : 'text-slate-400'
                  }`}
                >
                  Erros ({errorEntries.length})
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3 font-sans">
              {errorEntries.length > 0 && (
                <button
                  type="button"
                  onClick={handleAutoFixRuntimeErrors}
                  disabled={aiLoading}
                  className="text-red-300 hover:text-red-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Wrench className="w-3 h-3" />
                  <span>Corrigir com IA</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setConsoleEntries([])}
                className="hover:text-white cursor-pointer"
              >
                Limpar
              </button>
            </div>
          </div>
          {visibleConsoleEntries.length === 0 ? (
            <p className="text-slate-500 font-sans">
              {consoleFilter === 'error'
                ? 'Nenhum erro registrado.'
                : 'Nenhum log ou erro registrado.'}
            </p>
          ) : (
            visibleConsoleEntries.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.level === 'error'
                    ? 'text-red-300'
                    : entry.level === 'warn'
                    ? 'text-amber-300'
                    : 'text-slate-300'
                }
              >
                [{entry.level}] {entry.text}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[var(--kash-bg)]">
      {/* Clean Top Studio Header */}
      {!isFullscreenPreview && (
        <div className="px-3 sm:px-5 py-2.5 border-b border-white/[0.06] bg-[var(--kash-header-bg)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {/* Left: Brand, Project Switcher, Rename & New App */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="hidden xl:flex items-center gap-2 pr-1">
              <Code2 className="w-4 h-4 text-slate-300 shrink-0" />
              <span className="font-display text-sm font-bold text-white whitespace-nowrap">
                KASH Studio
              </span>
            </div>

            {renamingProject ? (
              <form onSubmit={handleRenameProject} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={renameProjectInput}
                  onChange={(e) => setRenameProjectInput(e.target.value)}
                  placeholder="Nome do projeto"
                  autoFocus
                  className="min-h-[36px] w-36 sm:w-44 px-3 rounded-full bg-white/[0.08] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[34px] px-3 rounded-full bg-white text-[#08090a] hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  OK
                </button>
                <button
                  type="button"
                  onClick={() => setRenamingProject(false)}
                  aria-label="Cancelar renomeação"
                  className="min-h-[34px] min-w-[34px] rounded-full kash-ios-glass-pill-subtle text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <GlassSelect
                  ariaLabel="Selecionar projeto no Studio"
                  value={projectName}
                  align="left"
                  options={projectNamesList.map((proj) => {
                    const count = projectGroups.get(proj)?.length || 0;
                    return {
                      value: proj,
                      label: proj,
                      description:
                        count > 0 ? `${count} ${count === 1 ? 'arquivo' : 'arquivos'}` : 'Rascunho',
                      icon: FolderGit2,
                    };
                  })}
                  onChange={(nextProj) => handleSelectProject(nextProj)}
                  menuWidthClass="w-[248px]"
                  triggerClassName="min-h-[36px] max-w-[148px] sm:max-w-[188px] kash-ios-glass-pill-subtle !border-0 text-xs"
                />
                {activeProjectFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameProjectInput(projectName);
                      setRenamingProject(true);
                    }}
                    title="Renomear projeto"
                    aria-label="Renomear projeto"
                    className="min-h-[34px] min-w-[34px] rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleNewPrototype}
              className="kash-ios-glass-pill-subtle min-h-[36px] px-3 rounded-full text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-slate-300" />
              <span className="hidden sm:inline">Novo App</span>
            </button>
          </div>

          {/* Center: Borderless iOS 3-Mode Workspace Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-full bg-white/[0.05]">
            <button
              type="button"
              onClick={() => setWorkspaceMode('editor')}
              data-active={workspaceMode === 'editor' ? 'true' : undefined}
              className={`min-h-[32px] px-3.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                workspaceMode === 'editor'
                  ? 'kash-ios-glass-pill-subtle text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Editor</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('split')}
              data-active={workspaceMode === 'split' ? 'true' : undefined}
              className={`hidden lg:flex min-h-[32px] px-3.5 py-1 rounded-full text-xs font-medium items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                workspaceMode === 'split'
                  ? 'kash-ios-glass-pill-subtle text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Dividido</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('preview')}
              data-active={workspaceMode === 'preview' ? 'true' : undefined}
              className={`min-h-[32px] px-3.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                workspaceMode === 'preview'
                  ? 'kash-ios-glass-pill-subtle text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Prévia</span>
            </button>
          </div>

          {/* Right: Run, Save & Unified Export Menu */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isRunnableScript && workspaceMode !== 'preview' && (
              <button
                type="button"
                onClick={() => void handleRunJsSandbox(sandboxTestCode)}
                className="min-h-[36px] px-3 rounded-full bg-emerald-500/18 hover:bg-emerald-500/28 text-xs font-medium text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Executar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap transition-colors ${
                hasUnsavedChanges
                  ? 'bg-white text-[#08090a] hover:bg-slate-200'
                  : 'kash-ios-glass-pill-subtle text-slate-200'
              }`}
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span className="tabular-nums">
                {unsavedFileIds.size > 1
                  ? `Salvar (${unsavedFileIds.size})`
                  : hasUnsavedChanges
                  ? 'Salvar*'
                  : 'Salvar'}
              </span>
            </button>

            {/* Export Popover */}
            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                disabled={exporting}
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                className="kash-ios-glass-pill-subtle min-h-[36px] px-3 rounded-full text-xs font-medium text-slate-100 flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {exporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-slate-300" />
                )}
                <span className="hidden sm:inline">Exportar</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-[22px] kash-glass-panel p-1.5 z-[80]"
                >
                  {hasWebPreviewInProject && !isMarkdown && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportStandaloneHtml();
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-[16px] flex items-center gap-2.5 text-left text-slate-100 hover:bg-white/[0.08] cursor-pointer transition-colors"
                    >
                      <div className="w-7 h-7 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <FileCode2 className="w-3.5 h-3.5 text-slate-200" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium leading-tight">HTML único</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Arquivo pronto para abrir offline
                        </p>
                      </div>
                    </button>
                  )}

                  {isMarkdown && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        void handleExportFormat('pdf');
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-[16px] flex items-center gap-2.5 text-left text-slate-100 hover:bg-white/[0.08] cursor-pointer transition-colors"
                    >
                      <div className="w-7 h-7 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                        <FileText className="w-3.5 h-3.5 text-slate-200" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium leading-tight">Exportar PDF</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Documento formatado
                        </p>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleExportFormat('zip');
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-[16px] flex items-center gap-2.5 text-left text-slate-100 hover:bg-white/[0.08] cursor-pointer transition-colors"
                  >
                    <div className="w-7 h-7 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                      <FileArchive className="w-3.5 h-3.5 text-slate-200" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium leading-tight">Projeto completo (.zip)</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        Todos os arquivos do projeto
                      </p>
                    </div>
                  </button>

                  {hasWebPreviewInProject && !isMarkdown && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        void handleExportPwa();
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-[16px] flex items-center gap-2.5 text-left text-slate-100 hover:bg-white/[0.08] cursor-pointer transition-colors"
                    >
                      <div className="w-7 h-7 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                        <Smartphone className="w-3.5 h-3.5 text-emerald-300" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium leading-tight">App PWA (.zip)</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          Instalável com manifest, ícones e offline
                        </p>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleExportAndroid();
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-[16px] flex items-center gap-2.5 text-left text-slate-100 hover:bg-white/[0.08] cursor-pointer transition-colors"
                  >
                    <div className="w-7 h-7 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0">
                      <Smartphone className="w-3.5 h-3.5 text-slate-200" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium leading-tight">Pacote Android (APK)</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        Projeto Capacitor compilável
                      </p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Status / Error Banner */}
      {!isFullscreenPreview && (errorMsg || statusMsg) && (
        <div
          className={`px-4 py-2 text-xs border-b shrink-0 flex items-center justify-between gap-3 ${
            errorMsg
              ? 'bg-red-500/10 border-red-500/25 text-red-200'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
          }`}
        >
          <span className="min-w-0 truncate">{errorMsg || statusMsg}</span>
          <div className="flex items-center gap-2 shrink-0">
            {!errorMsg && workspaceMode !== 'preview' && hasWebPreviewInProject && (
              <button
                type="button"
                onClick={() => setWorkspaceMode('preview')}
                className="px-3 py-1 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 text-[11px] font-semibold text-emerald-100 cursor-pointer whitespace-nowrap transition-colors"
              >
                Ver Prévia
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setStatusMsg(null);
              }}
              className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer whitespace-nowrap"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Main Content Stage */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Desktop File Drawer */}
        {showEditorPane && (
          <aside className="hidden lg:flex w-60 border-r border-white/[0.06] bg-white/[0.015] flex-col shrink-0 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 truncate flex items-center gap-1.5">
                <FolderGit2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate tabular-nums">Arquivos ({activeProjectFiles.length})</span>
              </span>
              <button
                type="button"
                onClick={() => setCreatingFile((v) => !v)}
                title="Novo arquivo neste projeto"
                aria-label="Novo arquivo neste projeto"
                className="p-1.5 rounded-full hover:bg-white/[0.08] text-slate-300 hover:text-white cursor-pointer transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {creatingFile && (
              <form
                onSubmit={handleCreateProjectFile}
                className="p-2 border-b border-white/[0.06] bg-white/[0.03] flex gap-1.5"
              >
                <input
                  type="text"
                  value={newFilenameInput}
                  onChange={(e) => setNewFilenameInput(e.target.value)}
                  placeholder="ex: styles.css"
                  autoFocus
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-white/[0.07] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs font-mono text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-full bg-white text-[#08090a] hover:bg-slate-200 text-xs font-semibold cursor-pointer"
                >
                  OK
                </button>
              </form>
            )}

            <div className="flex-1 overflow-y-auto kash-scroll p-2 space-y-1">
              {activeProjectFiles.map((file) => {
                const active = selectedFileId === file.id;
                const isDirty = unsavedFileIds.has(file.id);
                const liveContent = getEffectiveFileContent(file);
                return (
                  <div
                    key={file.id}
                    data-active={active ? 'true' : undefined}
                    className={`group flex items-center gap-1 rounded-2xl transition-colors ${
                      active
                        ? 'kash-ios-glass-item text-white'
                        : 'text-slate-300 hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectFile(file)}
                      className="flex-1 min-w-0 text-left px-3 py-2 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-medium truncate">
                          {file.filename}
                          {isDirty ? ' *' : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          {file.language} · {formatBytesCompact(liveContent.length || file.sizeBytes)}
                        </p>
                      </div>
                    </button>
                    {onDeleteFile &&
                      (confirmDeleteId === file.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDeleteProjectFile(file)}
                          className="mr-1.5 px-2.5 py-1 rounded-full bg-red-600 text-[10px] font-semibold text-white cursor-pointer whitespace-nowrap"
                        >
                          Excluir
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(file.id)}
                          aria-label={`Excluir ${file.filename}`}
                          className="mr-1.5 p-1.5 rounded-full opacity-0 group-hover:opacity-100 text-slate-500 hover:text-red-300 cursor-pointer transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                );
              })}

              {activeProjectFiles.length === 0 && (
                <p className="text-xs text-slate-500 p-3 text-center leading-relaxed">
                  Descreva um aplicativo ao lado para gerar os arquivos ou clique em + para criar manualmente.
                </p>
              )}
            </div>
          </aside>
        )}

        {/* Resizable Split Stage (Editor + Preview) */}
        <div
          ref={splitContainerRef}
          className="flex-1 flex flex-col lg:flex-row overflow-hidden min-w-0 min-h-0"
        >
          {/* Editor & AI Column */}
          {showEditorPane && (
            <div
              style={
                workspaceMode === 'split' && isDesktop
                  ? { flexBasis: `${splitRatio}%`, flexGrow: 0, flexShrink: 0 }
                  : undefined
              }
              className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0"
            >
              {/* AI Builder Header Toggle */}
              <div className="px-3.5 sm:px-4 py-2 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setAiPanelOpen((v) => !v)}
                  className="flex items-center gap-2 text-xs font-semibold text-slate-100 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-slate-300" />
                  <span>Arquiteto IA</span>
                  {aiPanelOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] text-slate-400 hidden sm:inline">Arquivo:</span>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder="index.html"
                    aria-label="Nome do arquivo no Studio"
                    className="w-32 sm:w-40 min-h-[30px] px-3 rounded-full bg-white/[0.06] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs font-mono text-white focus:outline-none"
                  />
                </div>
              </div>

              {aiPanelOpen && (
                <form
                  onSubmit={handleAiSubmit}
                  className="px-3.5 sm:px-4 py-3 border-b border-white/[0.06] bg-white/[0.015] space-y-2.5 shrink-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* AI Mode Tabs */}
                    <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.05] overflow-x-auto max-w-full">
                      <button
                        type="button"
                        onClick={() => setAiMode('generate')}
                        className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                          aiMode === 'generate'
                            ? 'bg-[var(--kash-accent-active-bg)] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Criar / Evoluir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiMode('edit-file')}
                        className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                          aiMode === 'edit-file'
                            ? 'bg-[var(--kash-accent-active-bg)] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Editar {filename}</span>
                      </button>
                      {activeProjectFiles.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setAiMode('edit-project')}
                          className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                            aiMode === 'edit-project'
                              ? 'bg-[var(--kash-accent-active-bg)] text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>Projeto</span>
                        </button>
                      )}
                    </div>

                    {/* Stack Capsules */}
                    {aiMode === 'generate' && (
                      <div className="flex flex-wrap items-center gap-1">
                        {STACK_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setStack(opt.value)}
                            title={opt.label}
                            data-active={stack === opt.value ? 'true' : undefined}
                            className={`kash-ios-glass-pill-subtle px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                              stack === opt.value
                                ? 'text-white'
                                : 'text-slate-400 hover:text-slate-100'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Visual Theme + Evolve/Scratch Switch */}
                  {aiMode === 'generate' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <GlassSelect
                          ariaLabel="Estilo visual do aplicativo"
                          value={themeStyle}
                          align="left"
                          options={THEME_STYLE_OPTIONS.map((t) => ({
                            value: t.value,
                            label: t.label,
                            icon: Palette,
                          }))}
                          onChange={(v) => setThemeStyle(v as ThemeStyle)}
                          menuWidthClass="w-[216px]"
                          triggerClassName="!min-h-[30px] px-3 kash-ios-glass-pill-subtle !border-0 text-[11px]"
                        />
                      </div>

                      {activeProjectFiles.length > 0 && (
                        <div className="flex items-center gap-1 p-0.5 rounded-full bg-white/[0.05]">
                          <button
                            type="button"
                            onClick={() => setEvolutionMode('evolve')}
                            className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer whitespace-nowrap transition-colors ${
                              evolutionMode === 'evolve'
                                ? 'bg-white/[0.14] text-white font-medium'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Evoluir atual
                          </button>
                          <button
                            type="button"
                            onClick={() => setEvolutionMode('scratch')}
                            className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer whitespace-nowrap transition-colors ${
                              evolutionMode === 'scratch'
                                ? 'bg-white/[0.14] text-white font-medium'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Novo do zero
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Matte Composer Box Matching KASH Chat */}
                  <div className="kash-liquid-composer rounded-[22px] p-2.5 space-y-2">
                    <textarea
                      ref={promptTextareaRef}
                      rows={1}
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleAiSubmit();
                        }
                      }}
                      placeholder={
                        aiMode === 'generate'
                          ? 'Descreva o aplicativo, layout e funcionalidades desejadas...'
                          : aiMode === 'edit-project'
                          ? 'Peça mudanças coordenadas em todo o projeto...'
                          : `Peça ajustes para ${filename}...`
                      }
                      className="w-full min-h-[40px] max-h-[132px] px-2 py-1 bg-transparent text-xs sm:text-[13px] text-white placeholder:text-slate-400/80 focus:outline-none resize-none leading-relaxed"
                    />

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <GlassSelect
                        ariaLabel="Modelo para o KASH Studio"
                        value={
                          safeModels.some((m) => m.id === aiModel)
                            ? aiModel
                            : safeModels[0]?.id || 'gemini-4-hydrogen'
                        }
                        align="left"
                        options={safeModels.map((m) => {
                          const planTag =
                            m.requiredPlan === 'ultra'
                              ? ' · ULTRA'
                              : m.requiredPlan === 'pro'
                              ? ' · PRO'
                              : '';
                          const availNote =
                            m.available === false ? ' · Indisponível no momento' : '';
                          return {
                            value: m.id,
                            label: `${m.label}${planTag}`,
                            description: `${m.description}${availNote}`,
                            icon: m.tier === 'raciocinio' ? Brain : m.tier === 'rapido' ? Zap : Cpu,
                          };
                        })}
                        onChange={(v) => setAiModel(v)}
                        menuWidthClass="w-[272px]"
                        triggerClassName="!min-h-[34px] px-3 kash-ios-glass-pill-subtle !border-0 text-xs max-w-[205px]"
                      />

                      {aiLoading ? (
                        <button
                          type="button"
                          onClick={handleCancelAi}
                          className="min-h-[34px] px-3.5 rounded-full bg-red-600/90 hover:bg-red-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Parar</span>
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={!aiPrompt.trim()}
                          className="min-h-[34px] px-4 rounded-full bg-white text-[#08090a] hover:bg-slate-200 disabled:bg-white/[0.1] disabled:text-slate-500 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <span>
                            {aiMode === 'generate'
                              ? evolutionMode === 'evolve' && activeProjectFiles.length > 0
                                ? 'Evoluir'
                                : 'Criar App'
                              : 'Aplicar'}
                          </span>
                          <ArrowUp className="w-3.5 h-3.5 stroke-[2.4]" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Streaming Build Progress Strip */}
                  {aiLoading && (
                    <div className="px-3.5 py-2 rounded-2xl kash-ios-group flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                      <div className="flex items-center gap-2 min-w-0">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-200 shrink-0" />
                        <span className="truncate">{statusMsg || 'Gerando aplicativo...'}</span>
                      </div>
                      <div className="flex items-center gap-3 text-slate-400 tabular-nums shrink-0">
                        {streamFilesDetected.length > 0 && (
                          <span className="font-mono text-slate-200">
                            {streamFilesDetected.join(' · ')}
                          </span>
                        )}
                        {streamBytes > 0 && <span>{(streamBytes / 1024).toFixed(1)} KB</span>}
                        <span>{streamElapsedSec}s</span>
                      </div>
                    </div>
                  )}

                  {/* Context-Aware Quick Ideas when prompt is empty */}
                  {!aiPrompt.trim() && !aiLoading && (
                    <div className="flex items-center gap-1.5 overflow-x-auto kash-scroll pb-0.5">
                      {aiMode === 'generate' &&
                      (evolutionMode === 'scratch' || activeProjectFiles.length === 0) ? (
                        <>
                          <span className="text-[11px] text-slate-500 shrink-0">Modelos:</span>
                          {APP_STARTER_IDEAS.map((idea) => (
                            <button
                              key={idea.title}
                              type="button"
                              onClick={() => {
                                setStack(idea.stack);
                                setAiPrompt(idea.prompt);
                              }}
                              className="kash-ios-glass-pill-subtle px-3 py-1 rounded-full text-[11px] text-slate-200 hover:text-white whitespace-nowrap cursor-pointer shrink-0"
                            >
                              {idea.title}
                            </button>
                          ))}
                        </>
                      ) : (
                        <>
                          <span className="text-[11px] text-slate-500 shrink-0">Melhorias:</span>
                          {EVOLVE_QUICK_ACTIONS.map((item) => (
                            <button
                              key={item.title}
                              type="button"
                              onClick={() => setAiPrompt(item.prompt)}
                              className="kash-ios-glass-pill-subtle px-3 py-1 rounded-full text-[11px] text-slate-200 hover:text-white whitespace-nowrap cursor-pointer shrink-0"
                            >
                              {item.title}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </form>
              )}

              {/* Mobile & Tablet File Tabs + New File Action */}
              <div className="lg:hidden border-b border-white/[0.06] bg-[var(--kash-header-bg)] shrink-0">
                <div className="px-3 py-2 flex items-center gap-1.5 overflow-x-auto kash-scroll">
                  <button
                    type="button"
                    onClick={() => setCreatingFile((v) => !v)}
                    aria-label="Novo arquivo"
                    className="kash-ios-glass-pill-subtle px-2.5 py-1.5 rounded-full text-[11px] font-medium text-slate-200 flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    <span>Novo</span>
                  </button>

                  {activeProjectFiles.map((file) => {
                    const active = selectedFileId === file.id;
                    const isDirty = unsavedFileIds.has(file.id);
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => selectFile(file)}
                        data-active={active ? 'true' : undefined}
                        className={`px-3 py-1.5 rounded-full font-mono text-[11px] whitespace-nowrap cursor-pointer shrink-0 transition-colors ${
                          active
                            ? 'bg-[var(--kash-accent-active-bg)] text-white font-semibold'
                            : 'bg-white/[0.05] text-slate-300'
                        }`}
                      >
                        {file.filename}
                        {isDirty ? ' *' : ''}
                      </button>
                    );
                  })}
                </div>

                {creatingFile && (
                  <form
                    onSubmit={handleCreateProjectFile}
                    className="px-3 pb-2 flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={newFilenameInput}
                      onChange={(e) => setNewFilenameInput(e.target.value)}
                      placeholder="ex: styles.css"
                      autoFocus
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-white/[0.07] border border-transparent focus:border-[var(--kash-accent-focus)] text-xs font-mono text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-full bg-white text-[#08090a] text-xs font-semibold cursor-pointer"
                    >
                      Criar
                    </button>
                  </form>
                )}
              </div>

              {/* Editor Sub-toolbar: Clean Metadata, Format, Wrap, Search, Copy & Snapshot Undo */}
              <div className="px-3 py-1.5 border-b border-white/[0.06] bg-white/[0.015] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
                <div className="flex items-center gap-2 min-w-0 tabular-nums">
                  <span className="font-mono text-slate-200 truncate">{filename}</span>
                  <span aria-hidden="true">·</span>
                  <span>{lineCount} linhas</span>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline">{formatBytesCompact(safeCode.length)}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {aiSnapshots.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleRestoreSnapshot()}
                      title="Restaurar versão anterior antes da última edição da IA"
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Desfazer IA</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleFormatCode}
                    title="Formatar indentação do código"
                    className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span className="hidden sm:inline">Formatar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWordWrap((v) => !v)}
                    title="Alternar quebra de linha automática"
                    className={`px-2.5 py-1 rounded-full flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                      wordWrap
                        ? 'bg-[var(--kash-accent-active-bg)] text-white'
                        : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-300'
                    }`}
                  >
                    <WrapText className="w-3 h-3" />
                    <span className="hidden md:inline">Quebra</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFindOpen((v) => !v)}
                    title="Buscar no código (Ctrl+F)"
                    className={`px-2.5 py-1 rounded-full flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                      findOpen
                        ? 'bg-[var(--kash-accent-active-bg)] text-white'
                        : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-300'
                    }`}
                  >
                    <Search className="w-3 h-3" />
                    <span className="hidden sm:inline">Buscar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span className="hidden sm:inline">Copiar</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Inline Code Find Bar */}
              {findOpen && (
                <div className="px-3 py-1.5 border-b border-white/[0.06] bg-[var(--kash-panel-bg)] flex items-center gap-2 text-xs shrink-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={findQuery}
                    onChange={(e) => {
                      setFindQuery(e.target.value);
                      setFindIndex(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        jumpToFindMatch(e.shiftKey ? findIndex - 1 : findIndex + 1);
                      } else if (e.key === 'Escape') {
                        setFindOpen(false);
                      }
                    }}
                    placeholder="Buscar termo no arquivo..."
                    autoFocus
                    className="flex-1 min-w-0 bg-white/[0.06] border border-transparent focus:border-[var(--kash-accent-focus)] rounded-full px-3 py-1 text-xs font-mono text-white focus:outline-none"
                  />
                  <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                    {findQuery.trim()
                      ? findMatches.length > 0
                        ? `${(findIndex % findMatches.length) + 1}/${findMatches.length}`
                        : '0/0'
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => jumpToFindMatch(findIndex - 1)}
                    disabled={findMatches.length === 0}
                    className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 cursor-pointer"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToFindMatch(findIndex + 1)}
                    disabled={findMatches.length === 0}
                    className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 cursor-pointer"
                  >
                    Próximo
                  </button>
                  <button
                    type="button"
                    onClick={() => setFindOpen(false)}
                    aria-label="Fechar busca"
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 120fps Code Editor with Single-Node Synchronized Line Numbers */}
              <div className="flex-1 flex min-h-0 overflow-hidden bg-[var(--kash-bg)]">
                {!wordWrap && (
                  <div
                    ref={lineGutterRef}
                    aria-hidden="true"
                    className="hidden sm:block w-12 py-4 pr-2.5 bg-white/[0.015] border-r border-white/[0.06] text-right font-mono text-[12px] leading-[21px] text-slate-600 select-none overflow-hidden whitespace-pre tabular-nums shrink-0"
                  >
                    {lineNumbersText}
                  </div>
                )}

                <textarea
                  ref={editorTextareaRef}
                  value={safeCode}
                  onChange={(e) => updateCurrentCode(e.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  wrap={wordWrap ? 'soft' : 'off'}
                  onScroll={(e) => {
                    if (lineGutterRef.current) {
                      lineGutterRef.current.scrollTop = e.currentTarget.scrollTop;
                    }
                  }}
                  spellCheck={false}
                  aria-label="Editor de código KASH Studio"
                  className={`flex-1 w-full py-4 px-3.5 bg-transparent text-[13px] leading-[21px] font-mono text-slate-100 focus:outline-none resize-none overflow-auto kash-scroll ${
                    wordWrap ? 'whitespace-pre-wrap' : 'whitespace-pre'
                  }`}
                />
              </div>

              {sandboxOut && hasWebPreviewInProject && (
                <pre className="max-h-44 overflow-auto kash-scroll p-3 border-t border-white/[0.06] bg-[var(--kash-panel-bg)] text-xs font-mono text-emerald-200 whitespace-pre-wrap shrink-0">
                  {sandboxOut}
                </pre>
              )}
            </div>
          )}

          {/* Resizable Split Handle on Desktop */}
          {!isFullscreenPreview && workspaceMode === 'split' && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar editor e prévia"
              onPointerDown={handleStartSplitDrag}
              className={`hidden lg:flex w-1.5 cursor-col-resize items-center justify-center transition-colors shrink-0 ${
                isDraggingSplit ? 'bg-white/40' : 'bg-white/[0.05] hover:bg-white/25'
              }`}
            />
          )}

          {/* Dedicated Live Preview Stage */}
          {!isFullscreenPreview && previewNode}
          {isFullscreenPreview && typeof document !== 'undefined' && previewNode
            ? createPortal(previewNode, document.body)
            : null}
        </div>
      </div>
    </div>
  );
};
