import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderPlus,
  Loader2,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { editCanvasWithAi } from '../lib/api.ts';
import type { KashAccentColor } from '../types/kash.ts';

interface CanvasSidePanelProps {
  title: string;
  content: string;
  modelId: string;
  accentColor: KashAccentColor;
  onChangeTitle: (next: string) => void;
  onChangeContent: (next: string) => void;
  onClose: () => void;
  onSaveToWorkspace: (title: string, content: string) => Promise<void>;
  onExportFile: (title: string, content: string, format: 'pdf' | 'docx') => Promise<void>;
}

interface ContentBlock {
  id: string;
  start: number;
  end: number;
  text: string;
}

function splitIntoEditableBlocks(markdown: string): ContentBlock[] {
  const safe = markdown || '';
  if (!safe.trim()) return [];
  const blocks: ContentBlock[] = [];
  const lines = safe.split('\n');
  let offset = 0;
  let currentStart = 0;
  let buffer: string[] = [];
  let inFence = false;

  const flush = (endOffset: number) => {
    const joined = buffer.join('\n');
    if (joined.trim()) {
      blocks.push({
        id: `blk-${currentStart}-${endOffset}`,
        start: currentStart,
        end: endOffset,
        text: joined,
      });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineLen = line.length + (i < lines.length - 1 ? 1 : 0);

    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      if (buffer.length === 0) currentStart = offset;
      buffer.push(line);
      offset += lineLen;
      continue;
    }

    if (!inFence && line.trim() === '' && buffer.length > 0) {
      flush(offset);
      offset += lineLen;
      currentStart = offset;
      continue;
    }

    if (!inFence && /^#{1,4}\s+/.test(line) && buffer.length > 0) {
      flush(offset - 1 >= currentStart ? offset : currentStart);
      currentStart = offset;
    }

    if (buffer.length === 0) {
      currentStart = offset;
    }
    buffer.push(line);
    offset += lineLen;
  }

  flush(safe.length);
  return blocks;
}

const QUICK_AI_ACTIONS = [
  { id: 'melhorar', label: 'Melhorar clareza', instruction: 'Melhore a clareza, fluidez e elegância mantendo todas as informações importantes.' },
  { id: 'curto', label: 'Mais curto', instruction: 'Resuma e torne o texto mais conciso e direto ao ponto.' },
  { id: 'detalhar', label: 'Detalhar', instruction: 'Aprofunde com mais detalhes práticos, exemplos claros e boa estrutura.' },
  { id: 'corrigir', label: 'Corrigir', instruction: 'Revise gramática, ortografia, pontuação e concordância mantendo o tom.' },
  { id: 'profissional', label: 'Tom executivo', instruction: 'Reescreva com tom profissional, executivo e bem organizado.' },
  { id: 'traduzir', label: 'Traduzir (EN)', instruction: 'Translate cleanly into natural English preserving formatting and technical terms.' },
  { id: 'traduzir-fr', label: 'Traduzir (FR)', instruction: 'Traduisez fidèlement en français naturel en conservant la mise en forme et les termes techniques.' },
];

export const CanvasSidePanel: React.FC<CanvasSidePanelProps> = memo(({
  title,
  content,
  modelId,
  accentColor,
  onChangeTitle,
  onChangeContent,
  onClose,
  onSaveToWorkspace,
  onExportFile,
}) => {
  const [mode, setMode] = useState<'blocks' | 'edit'>('blocks');
  const [history, setHistory] = useState<string[]>([]);
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number; text: string } | null>(null);
  const [instruction, setInstruction] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);
  const [savedWorkspace, setSavedWorkspace] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setSelectedRange(null);
    setAiError(null);
  }, [title]);

  const blocks = useMemo(() => splitIntoEditableBlocks(content), [content]);

  const pushHistoryAndApply = useCallback(
    (nextContent: string) => {
      setHistory((prev) => [...prev.slice(-19), content]);
      onChangeContent(nextContent);
    },
    [content, onChangeContent]
  );

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      onChangeContent(previous);
      setSelectedRange(null);
      return prev.slice(0, -1);
    });
  };

  const handleTextareaSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) {
      const slice = content.slice(start, end);
      if (slice.trim().length >= 3) {
        setSelectedRange({ start, end, text: slice });
        return;
      }
    }
    if (mode === 'edit') {
      setSelectedRange(null);
    }
  };

  const handleRunAiEdit = async (customInstruction?: string) => {
    const promptText = (customInstruction ?? instruction).trim();
    if (!promptText || aiBusy || !content.trim()) return;
    setAiBusy(true);
    setAiError(null);

    try {
      const targetRange = selectedRange;
      const res = await editCanvasWithAi({
        fullContent: content,
        selectedText: targetRange?.text || undefined,
        instruction: promptText,
        modelId,
      });

      const revised = res.revisedText || '';
      if (!revised.trim()) {
        throw new Error('A IA retornou um conteúdo vazio. Tente outra instrução.');
      }

      if (res.isPartialEdit && targetRange) {
        const before = content.slice(0, targetRange.start);
        const after = content.slice(targetRange.end);
        const nextContent = `${before}${revised}${after}`;
        pushHistoryAndApply(nextContent);
        setSelectedRange({
          start: targetRange.start,
          end: targetRange.start + revised.length,
          text: revised,
        });
      } else {
        pushHistoryAndApply(revised);
        setSelectedRange(null);
      }

      if (!customInstruction) {
        setInstruction('');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Não foi possível aplicar a edição com IA.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSave = async () => {
    if (savingWorkspace || !content.trim()) return;
    setSavingWorkspace(true);
    try {
      await onSaveToWorkspace(title.trim() || 'Documento Canvas', content);
      setSavedWorkspace(true);
      setTimeout(() => setSavedWorkspace(false), 2000);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erro ao salvar na Biblioteca.');
    } finally {
      setSavingWorkspace(false);
    }
  };

  const handleExport = async (format: 'pdf' | 'docx') => {
    if (exportingFormat || !content.trim()) return;
    setExportingFormat(format);
    setAiError(null);
    try {
      await onExportFile(title.trim() || 'Documento Canvas', content, format);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : `Falha ao exportar em ${format.toUpperCase()}.`);
    } finally {
      setExportingFormat(null);
    }
  };

  const accentButtonClass =
    accentColor === 'electric'
      ? 'bg-blue-500 text-white hover:bg-blue-400'
      : accentColor === 'violet'
      ? 'bg-violet-500 text-white hover:bg-violet-400'
      : accentColor === 'white'
      ? 'bg-white text-[#08090a] hover:bg-slate-200'
      : accentColor === 'carbon'
      ? 'bg-[#1c1f24] text-white hover:bg-[#252930]'
      : 'bg-emerald-500 text-[#04130d] hover:bg-emerald-400';

  const activeBlockRingClass =
    accentColor === 'electric'
      ? 'bg-blue-500/14 shadow-[0_0_0_1px_rgba(96,165,250,0.45)]'
      : accentColor === 'violet'
      ? 'bg-violet-500/14 shadow-[0_0_0_1px_rgba(167,139,250,0.45)]'
      : accentColor === 'white' || accentColor === 'carbon'
      ? 'bg-white/[0.12] shadow-[0_0_0_1px_rgba(255,255,255,0.28)]'
      : 'bg-emerald-500/14 shadow-[0_0_0_1px_rgba(52,211,153,0.45)]';

  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      aria-label="Modo Canvas"
      className="fixed inset-0 z-40 lg:static lg:inset-auto lg:z-20 w-full lg:w-[47%] xl:w-[49%] h-full flex flex-col bg-[var(--kash-bg)] lg:border-l lg:border-white/[0.08] overflow-hidden"
    >
      {/* Top Bar */}
      <div className="px-3.5 sm:px-4 py-3 pt-safe kash-glass-panel rounded-none border-x-0 border-t-0 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-full kash-ios-glass-item flex items-center justify-center text-slate-100 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => onChangeTitle(e.target.value)}
            aria-label="Título do documento no Canvas"
            placeholder="Título do Canvas..."
            className="min-w-0 flex-1 bg-transparent text-sm font-display font-semibold text-white placeholder:text-slate-500 focus:outline-none truncate"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="p-1 rounded-full kash-ios-glass-pill-subtle flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setMode('blocks')}
              className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                mode === 'blocks' ? 'bg-white/[0.16] text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Blocos</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                mode === 'edit' ? 'bg-white/[0.16] text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Editar</span>
            </button>
          </div>

          {history.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              title="Desfazer última alteração"
              aria-label="Desfazer"
              className="kash-ios-pill min-h-[36px] min-w-[36px] px-2.5 rounded-full text-xs text-slate-200 hover:text-white flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Desfazer</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar Canvas"
            className="kash-ios-pill min-h-[36px] min-w-[36px] rounded-full text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Action Strip */}
      <div className="px-3.5 sm:px-4 py-2 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-white/[0.02]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="kash-ios-glass-pill-subtle min-h-[32px] px-3 rounded-full text-[11px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>

          <button
            type="button"
            disabled={savingWorkspace}
            onClick={() => void handleSave()}
            className="kash-ios-glass-pill-subtle min-h-[32px] px-3 rounded-full text-[11px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {savingWorkspace ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : savedWorkspace ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <FolderPlus className="w-3.5 h-3.5" />
            )}
            <span>{savedWorkspace ? 'Salvo na Biblioteca' : 'Salvar na Biblioteca'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('pdf')}
            className="kash-ios-glass-pill-subtle min-h-[32px] px-3 rounded-full text-[11px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {exportingFormat === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>PDF</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('docx')}
            className="kash-ios-glass-pill-subtle min-h-[32px] px-3 rounded-full text-[11px] font-medium text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {exportingFormat === 'docx' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>Word (.docx)</span>
          </button>
        </div>

        <span className="text-[11px] text-slate-400">
          {mode === 'blocks'
            ? 'Toque em um bloco para editar só aquele trecho'
            : 'Selecione um trecho para ajustar só ele'}
        </span>
      </div>

      {/* Scrollable Editor / Block Preview */}
      <div className="flex-1 overflow-y-auto kash-scroll px-3.5 sm:px-5 py-4">
        {mode === 'blocks' ? (
          <div className="space-y-2.5 max-w-3xl mx-auto">
            {blocks.length === 0 ? (
              <div className="kash-ios-glass-item rounded-2xl p-6 text-center text-xs text-slate-400">
                Documento vazio. Alterne para &quot;Editar&quot; para escrever ou peça à IA abaixo.
              </div>
            ) : (
              blocks.map((blk) => {
                const isSelected =
                  selectedRange?.start === blk.start && selectedRange?.end === blk.end;
                return (
                  <div
                    key={blk.id}
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setSelectedRange((prev) =>
                        prev?.start === blk.start && prev?.end === blk.end
                          ? null
                          : { start: blk.start, end: blk.end, text: blk.text }
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRange((prev) =>
                          prev?.start === blk.start && prev?.end === blk.end
                            ? null
                            : { start: blk.start, end: blk.end, text: blk.text }
                        );
                      }
                    }}
                    className={`rounded-2xl px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? activeBlockRingClass
                        : 'hover:bg-white/[0.045]'
                    }`}
                  >
                    <MarkdownRenderer content={blk.text} />
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="h-full max-w-3xl mx-auto">
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => {
                onChangeContent(e.target.value);
              }}
              onSelect={handleTextareaSelection}
              onMouseUp={handleTextareaSelection}
              onKeyUp={handleTextareaSelection}
              placeholder="Escreva ou cole aqui o conteúdo para editar no Canvas..."
              className="w-full h-full min-h-[360px] p-4 rounded-2xl bg-white/[0.04] text-[14px] leading-relaxed text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none focus:bg-white/[0.055] font-sans"
            />
          </div>
        )}
      </div>

      {/* Bottom AI Precision Bar */}
      <div className="p-3 sm:p-4 pb-safe kash-glass-panel rounded-none border-x-0 border-b-0 space-y-2.5 shrink-0">
        {aiError && (
          <div className="px-3 py-2 rounded-xl bg-red-500/15 text-xs text-red-200 flex items-center justify-between gap-2">
            <span className="truncate">{aiError}</span>
            <button
              type="button"
              onClick={() => setAiError(null)}
              className="text-red-300 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {selectedRange && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/[0.08] text-[11px] text-slate-200">
            <span className="truncate">
              Foco ativo: <strong className="text-white">{selectedRange.text.trim().slice(0, 56)}</strong>
              {selectedRange.text.trim().length > 56 ? '…' : ''} ({selectedRange.text.length} chars)
            </span>
            <button
              type="button"
              onClick={() => setSelectedRange(null)}
              className="text-slate-300 hover:text-white font-medium shrink-0 cursor-pointer"
            >
              Documento todo
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {QUICK_AI_ACTIONS.map((act) => (
            <button
              key={act.id}
              type="button"
              disabled={aiBusy || !content.trim()}
              onClick={() => void handleRunAiEdit(act.instruction)}
              className="kash-ios-glass-pill-subtle shrink-0 min-h-[30px] px-3 rounded-full text-[11px] font-medium text-slate-200 hover:text-white cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {act.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunAiEdit();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            disabled={aiBusy}
            placeholder={
              selectedRange
                ? 'Peça à IA para alterar apenas o trecho selecionado...'
                : 'Peça à IA para ajustar, expandir ou reescrever o Canvas...'
            }
            className="flex-1 min-h-[42px] px-3.5 rounded-full bg-white/[0.08] text-xs sm:text-[13px] text-white placeholder:text-slate-400 focus:outline-none focus:bg-white/[0.11]"
          />
          <button
            type="submit"
            disabled={aiBusy || !instruction.trim() || !content.trim()}
            className={`min-h-[42px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 transition-colors ${accentButtonClass}`}
          >
            {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            <span>{aiBusy ? 'Editando...' : 'Aplicar'}</span>
          </button>
        </form>
      </div>
    </motion.aside>
  );
});
