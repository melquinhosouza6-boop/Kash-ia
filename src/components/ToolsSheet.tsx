import React, { memo, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  AudioLines,
  BookOpen,
  Calculator,
  CalendarClock,
  Clapperboard,
  Code2,
  FilePlus2,
  FileSearch,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  ImagePlus,
  Languages,
  Layers,
  Palette,
  Play,
  Presentation,
  ScanEye,
  Search,
  Terminal,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import {
  KASH_TOOLS,
  KASH_TOOL_CATEGORIES,
  type ToolCategory,
  type ToolId,
} from '../types/kash.ts';
import { executeDirectTool } from '../lib/api.ts';

const TOOL_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  app_builder: Layers,
  image_generation: ImagePlus,
  video_generation: Video,
  audio_generation: AudioLines,
  file_creation: FilePlus2,
  presentation: Presentation,
  spreadsheet: FileSpreadsheet,
  diagram: GitBranch,
  coding: Code2,
  sandbox: Terminal,
  file_converter: ArrowLeftRight,
  document_analysis: FileSearch,
  image_analysis: ScanEye,
  summarize: FileText,
  web_search: Globe,
  prompt_engineering: Wand2,
  translate: Languages,
  calculator: Calculator,
  planning: CalendarClock,
  study: BookOpen,
  creative: Palette,
};

interface ToolsSheetProps {
  open: boolean;
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  onOpenStudio?: () => void;
  onOpenEdits?: () => void;
  onClose: () => void;
}

interface ToolGridCardProps {
  tool: (typeof KASH_TOOLS)[number];
  isSelected: boolean;
  onPick: (toolId: ToolId, isSelected: boolean) => void;
}

const ToolGridCard: React.FC<ToolGridCardProps> = memo(({ tool, isSelected, onPick }) => {
  const Icon = TOOL_ICONS[tool.id] || Globe;
  return (
    <button
      type="button"
      data-active={isSelected ? 'true' : 'false'}
      onClick={() => onPick(tool.id, isSelected)}
      className={`kash-tool-card kash-ios-glass-item min-h-[68px] flex items-start gap-3 p-3.5 rounded-2xl text-left active:scale-[0.98] cursor-pointer ${
        isSelected ? 'text-white' : 'text-slate-100'
      }`}
    >
      <div
        className={`w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 ${
          isSelected
            ? 'bg-white/[0.18] text-white'
            : 'bg-white/[0.1] text-slate-100'
        }`}
      >
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-white truncate">{tool.label}</span>
          {isSelected && (
            <span className="px-2 py-0.5 rounded-full bg-white/[0.16] text-[10px] font-semibold text-white shrink-0">
              Ativo
            </span>
          )}
        </div>
        <p className="text-xs text-slate-300/85 mt-0.5 line-clamp-2 leading-relaxed">
          {tool.description}
        </p>
      </div>
    </button>
  );
});

export const ToolsSheet: React.FC<ToolsSheetProps> = ({
  open,
  activeTool,
  onSelectTool,
  onOpenStudio,
  onOpenEdits,
  onClose,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ToolCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickUtility, setQuickUtility] = useState<'none' | 'calculator' | 'sandbox'>('none');
  const [sandboxLang, setSandboxLang] = useState<'javascript' | 'typescript' | 'python' | 'json'>('javascript');

  const [calcExpr, setCalcExpr] = useState('jurosCompostos(1000, 2.5, 12)');
  const [calcOutput, setCalcOutput] = useState<string | null>(null);
  const [calcLoading, setCalcLoading] = useState(false);

  const [sandboxCode, setSandboxCode] = useState(
    'const itens = [12, 24, 36];\nconst soma = itens.reduce((a, b) => a + b, 0);\nconsole.log("Soma:", soma);\nsoma;'
  );
  const [sandboxTestCode, setSandboxTestCode] = useState('');
  const [sandboxResult, setSandboxResult] = useState<{
    ok: boolean;
    stdout: string;
    stderr: string;
    returnValue: string;
    durationMs: number;
    testsPassed?: number;
    testsFailed?: number;
  } | null>(null);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return KASH_TOOLS.filter((tool) => {
      if (selectedCategory !== 'all' && tool.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        tool.label.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.shortLabel.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  const groupedSections = useMemo(() => {
    return KASH_TOOL_CATEGORIES.filter(
      (cat) => selectedCategory === 'all' || cat.id === selectedCategory
    )
      .map((cat) => ({
        ...cat,
        tools: filteredTools.filter((t) => t.category === cat.id),
      }))
      .filter((sec) => sec.tools.length > 0);
  }, [filteredTools, selectedCategory]);

  const handleRunCalc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calcExpr.trim()) return;
    setCalcLoading(true);
    try {
      const res = await executeDirectTool<{
        ok: boolean;
        result: string;
        error?: string;
      }>('calculator', { expression: calcExpr });
      setCalcOutput(res.ok ? `Resultado: ${res.result}` : `Erro: ${res.error}`);
    } catch (err) {
      setCalcOutput(err instanceof Error ? err.message : 'Erro ao calcular.');
    } finally {
      setCalcLoading(false);
    }
  };

  const handleRunSandbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandboxCode.trim()) return;
    setSandboxLoading(true);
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
        code: sandboxCode,
        language: sandboxLang,
        ...(sandboxTestCode.trim() ? { testCode: sandboxTestCode } : {}),
      });
      setSandboxResult(res);
    } catch (err) {
      setSandboxResult({
        ok: false,
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Erro ao executar código.',
        returnValue: '',
        durationMs: 0,
      });
    } finally {
      setSandboxLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 24, opacity: 0, scale: 0.985 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 18, opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            style={{ willChange: 'transform, opacity' }}
            className="w-full sm:max-w-3xl kash-tools-sheet border-t sm:border border-white/[0.15] rounded-t-[28px] sm:rounded-[28px] max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-white/30 rounded-full mx-auto mt-3 mb-1" />

            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Central de Ferramentas KASH IA
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Disponível em todos os modelos de IA conectados
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar ferramentas"
                className="kash-ios-pill min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-full text-slate-100 hover:text-white active:scale-90 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Category filter + search + direct utilities */}
            <div className="px-5 py-3 border-b border-white/[0.08] space-y-2.5 bg-[#10131a]">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar ferramenta (PDF, APK, planilha, imagem, código...)"
                    className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 rounded-xl bg-[#0c0e13] border border-white/[0.14] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-white/30"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenStudio && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenStudio();
                      }}
                      className="kash-ios-glass-item min-h-[40px] sm:min-h-[38px] px-3.5 rounded-full text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>KASH Studio</span>
                    </button>
                  )}
                  {onOpenEdits && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenEdits();
                      }}
                      className="kash-ios-glass-item min-h-[40px] sm:min-h-[38px] px-3.5 rounded-full text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <Clapperboard className="w-3.5 h-3.5 text-violet-300" />
                      <span>KASH Edits</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-active={quickUtility === 'calculator' ? 'true' : 'false'}
                    onClick={() =>
                      setQuickUtility((v) => (v === 'calculator' ? 'none' : 'calculator'))
                    }
                    className="kash-ios-glass-item min-h-[40px] sm:min-h-[38px] px-3.5 rounded-full text-xs font-medium text-slate-100 hover:text-white flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Calc Rápida</span>
                  </button>
                  <button
                    type="button"
                    data-active={quickUtility === 'sandbox' ? 'true' : 'false'}
                    onClick={() =>
                      setQuickUtility((v) => (v === 'sandbox' ? 'none' : 'sandbox'))
                    }
                    className="kash-ios-glass-item min-h-[40px] sm:min-h-[38px] px-3.5 rounded-full text-xs font-medium text-slate-100 hover:text-white flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>Sandbox JS/TS/Py</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-white text-[#08090a]'
                      : 'kash-ios-glass-pill-subtle text-slate-200 hover:text-white'
                  }`}
                >
                  Todas
                </button>
                {KASH_TOOL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-white text-[#08090a]'
                        : 'kash-ios-glass-pill-subtle text-slate-200 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 overflow-y-auto kash-scroll space-y-5 pb-safe">
              {/* Interactive Quick Utilities */}
              {quickUtility === 'calculator' && (
                <form
                  onSubmit={handleRunCalc}
                  className="rounded-2xl border border-blue-500/30 bg-[#0c1019] p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-blue-300">
                      Calculadora Inteligente (suporta pct(), jurosCompostos(), media(), sqrt())
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuickUtility('none')}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={calcExpr}
                      onChange={(e) => setCalcExpr(e.target.value)}
                      placeholder="Ex: jurosCompostos(1000, 2, 12) ou (450 * 0.15)"
                      className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#07090e] border border-white/[0.1] font-mono text-xs text-white focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={calcLoading}
                      className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {calcLoading ? '...' : 'Calcular'}
                    </button>
                  </div>
                  {calcOutput && (
                    <p className="text-xs font-mono text-slate-200 bg-black/40 px-3 py-2 rounded-lg">
                      {calcOutput}
                    </p>
                  )}
                </form>
              )}

              {quickUtility === 'sandbox' && (
                <form
                  onSubmit={handleRunSandbox}
                  className="rounded-2xl border border-violet-500/30 bg-[#100e19] p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-violet-300">
                        Sandbox Isolado de Execução
                      </span>
                      <select
                        aria-label="Linguagem do Sandbox"
                        value={sandboxLang}
                        onChange={(e) => {
                          const next = e.target.value as 'javascript' | 'typescript' | 'python' | 'json';
                          setSandboxLang(next);
                          if (next === 'typescript') {
                            setSandboxCode(
                              'interface Item { nome: string; valor: number }\nconst itens: Item[] = [{ nome: "Pro", valor: 49 }, { nome: "Extra", valor: 20 }];\nconst total: number = itens.reduce((acc, i) => acc + i.valor, 0);\nconsole.log("Total TS:", total);\ntotal;'
                            );
                          } else if (next === 'python') {
                            setSandboxCode(
                              'def fatorial(n):\n    return 1 if n <= 1 else n * fatorial(n - 1)\n\nprint("5! =", fatorial(5))'
                            );
                          } else if (next === 'json') {
                            setSandboxCode('{\n  "app": "KASH IA",\n  "versao": 2,\n  "ativo": true\n}');
                          } else {
                            setSandboxCode(
                              'const itens = [12, 24, 36];\nconst soma = itens.reduce((a, b) => a + b, 0);\nconsole.log("Soma:", soma);\nsoma;'
                            );
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-[#07080d] border border-white/[0.1] text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="javascript" className="bg-[#141519]">JavaScript</option>
                        <option value="typescript" className="bg-[#141519]">TypeScript</option>
                        <option value="python" className="bg-[#141519]">Python 3</option>
                        <option value="json" className="bg-[#141519]">JSON</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuickUtility('none')}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={sandboxCode}
                    onChange={(e) => setSandboxCode(e.target.value)}
                    spellCheck={false}
                    className="w-full p-3 rounded-xl bg-[#07080d] border border-white/[0.1] font-mono text-xs text-slate-100 focus:outline-none focus:border-violet-500"
                  />
                  {sandboxLang !== 'json' && (
                    <div className="space-y-1">
                      <label className="block text-[11px] text-slate-400">
                        Testes automatizados (opcional · assert / test)
                      </label>
                      <textarea
                        rows={2}
                        value={sandboxTestCode}
                        onChange={(e) => setSandboxTestCode(e.target.value)}
                        placeholder={
                          sandboxLang === 'python'
                            ? 'Ex: assert fatorial(5) == 120'
                            : 'Ex: assertEqual(soma, 72)'
                        }
                        spellCheck={false}
                        className="w-full p-2.5 rounded-xl bg-[#07080d] border border-white/[0.08] font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Sem acesso à rede, sistema de arquivos ou variáveis de ambiente
                    </span>
                    <button
                      type="submit"
                      disabled={sandboxLoading}
                      className="min-h-[36px] px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{sandboxLoading ? 'Executando...' : 'Executar'}</span>
                    </button>
                  </div>
                  {sandboxResult && (
                    <div className="rounded-xl bg-black/45 border border-white/[0.08] p-3 text-xs font-mono space-y-1">
                      <p className={sandboxResult.ok ? 'text-emerald-300' : 'text-red-300'}>
                        {sandboxResult.ok ? 'Sucesso' : 'Erro'} · {sandboxResult.durationMs}ms
                        {typeof sandboxResult.testsPassed === 'number' ||
                        typeof sandboxResult.testsFailed === 'number'
                          ? ` · Testes: ${sandboxResult.testsPassed ?? 0} aprovados, ${
                              sandboxResult.testsFailed ?? 0
                            } falhos`
                          : ''}
                      </p>
                      {sandboxResult.stdout && (
                        <pre className="text-slate-200 whitespace-pre-wrap">
                          {sandboxResult.stdout}
                        </pre>
                      )}
                      {sandboxResult.returnValue && (
                        <pre className="text-blue-300 whitespace-pre-wrap">
                          Retorno: {sandboxResult.returnValue}
                        </pre>
                      )}
                      {sandboxResult.stderr && (
                        <pre className="text-red-300 whitespace-pre-wrap">
                          {sandboxResult.stderr}
                        </pre>
                      )}
                    </div>
                  )}
                </form>
              )}

              {/* Categorized Tools */}
              {groupedSections.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Nenhuma ferramenta encontrada para "{searchQuery}".
                </div>
              ) : (
                groupedSections.map((section) => (
                  <div key={section.id} className="space-y-2.5">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                        {section.label}
                      </h4>
                      <p className="text-[11px] text-slate-500">{section.description}</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {section.tools.map((tool) => (
                        <ToolGridCard
                          key={tool.id}
                          tool={tool}
                          isSelected={activeTool === tool.id}
                          onPick={(id, wasSelected) => {
                            onSelectTool(wasSelected ? 'chat' : id);
                            onClose();
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
