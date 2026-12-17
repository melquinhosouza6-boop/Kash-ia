import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import net from 'node:net';
import { promisify } from 'node:util';
import vm from 'node:vm';
import * as nodeModule from 'node:module';

const execFileAsync = promisify(execFile);

export function sanitizeFilename(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/')
    .replace(/[<>:"|?*\x00-\x1f]/g, '_')
    .trim();
  return cleaned.slice(0, 140) || `arquivo_${Date.now()}.txt`;
}

export function sanitizeProjectName(raw?: string): string {
  const cleaned = String(raw || '')
    .replace(/[<>:"|?*\x00-\x1f]/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || 'Projeto KASH';
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.') ||
      normalized.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }
  return false;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL inválida. Informe um endereço completo começando com https://');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas endereços HTTP ou HTTPS são permitidos.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    throw new Error('Acesso a endereços internos ou locais não é permitido.');
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Endereços IP privados ou reservados são bloqueados.');
    }
    return parsed;
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) {
      throw new Error('Domínio não encontrado.');
    }
    for (const entry of resolved) {
      if (isPrivateIpAddress(entry.address)) {
        throw new Error('O endereço resolve para uma rede privada e foi bloqueado por segurança.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('bloqueado')) {
      throw err;
    }
    throw new Error(`Não foi possível resolver o domínio "${host}".`);
  }

  return parsed;
}

type RateBucket = 'tool' | 'image' | 'sandbox' | 'web';

const RATE_LIMITS: Record<RateBucket, { max: number; windowMs: number }> = {
  tool: { max: 2000, windowMs: 10 * 60 * 1000 },
  image: { max: 1000, windowMs: 10 * 60 * 1000 },
  sandbox: { max: 1000, windowMs: 10 * 60 * 1000 },
  web: { max: 1000, windowMs: 10 * 60 * 1000 },
};

const userRateState = new Map<string, { count: number; resetAt: number }>();

export function checkToolRateLimit(userId: number, bucket: RateBucket): void {
  const cfg = RATE_LIMITS[bucket];
  const key = `${userId}:${bucket}`;
  const now = Date.now();
  const current = userRateState.get(key);
  if (!current || current.resetAt <= now) {
    userRateState.set(key, { count: 1, resetAt: now + cfg.windowMs });
    return;
  }
  if (current.count >= cfg.max) {
    throw new Error(
      `Limite temporário de utilização atingido para esta ferramenta (${bucket}). Aguarde alguns minutos.`
    );
  }
  current.count += 1;
}

const BLOCKED_CODE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brequire\s*\(/, reason: 'require()' },
  { pattern: /\bimport\s*\(/, reason: 'import() dinâmico' },
  { pattern: /\bchild_process\b/, reason: 'child_process' },
  {
    pattern: /\bprocess\s*\.\s*(?:env|exit|argv|cwd|binding|mainModule|kill|dlopen)\b/,
    reason: 'process.*',
  },
  { pattern: /\bglobalThis\b/, reason: 'globalThis' },
  { pattern: /\bFunction\s*\(/, reason: 'Function()' },
  { pattern: /\beval\s*\(/, reason: 'eval()' },
  { pattern: /\bfetch\s*\(/, reason: 'fetch()' },
  { pattern: /\bXMLHttpRequest\b/, reason: 'XMLHttpRequest' },
  { pattern: /\bWebSocket\b/, reason: 'WebSocket' },
  {
    pattern: /\bfs\s*\.\s*(?:read|write|append|unlink|rm|mkdir|readdir|stat|exists|open)/,
    reason: 'fs.*',
  },
];

const BLOCKED_PYTHON_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(?:import\s+(?:os|sys|subprocess|socket|http|urllib|requests|ctypes|shutil|pathlib|importlib|multiprocessing|threading|pty|fcntl|resource|signal|tempfile|glob|sqlite3|webbrowser|ftplib|smtplib|poplib|imaplib|ssl)\b|from\s+(?:os|sys|subprocess|socket|http|urllib|requests|ctypes|shutil|pathlib|importlib|multiprocessing|threading|pty|fcntl|resource|signal|tempfile|glob|sqlite3|ssl)\b)/,
    reason: 'módulo de sistema/rede proibido',
  },
  { pattern: /\bopen\s*\(/, reason: 'open()' },
  { pattern: /\b__import__\s*\(/, reason: '__import__()' },
  { pattern: /\beval\s*\(/, reason: 'eval()' },
  { pattern: /\bexec\s*\(/, reason: 'exec()' },
  { pattern: /\bcompile\s*\(/, reason: 'compile()' },
  { pattern: /\b(?:globals|locals|vars|dir|getattr|setattr|delattr|breakpoint|input)\s*\(/, reason: 'introspecção/I/O restrito' },
  { pattern: /\b__(?:builtins|subclasses|class|globals|mro|bases)__\b/, reason: 'acesso dunder restrito' },
];

function stripPythonCommentsAndStrings(source: string): string {
  return source
    .replace(/"""[\s\S]*?"""/g, '""')
    .replace(/'''[\s\S]*?'''/g, "''")
    .replace(/#[^\n\r]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

function stripCommentsAndStringsForScan(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n\r]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

function normalizeSnippetForSandbox(source: string): string {
  return source
    .replace(/^\s*import\s+type\b[\s\S]*?(?:from\s+['"][^'"]+['"]\s*;?|;)\s*$/gm, '')
    .replace(/^\s*import\s+(?:[\s\S]*?\bfrom\s+)?['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace(/^\s*export\s*\{[^}]*\}\s*;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, 'const __defaultExport = ')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b|enum\b)/gm, '');
}

function extractSandboxError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.name && !err.message.startsWith(err.name)
      ? `${err.name}: ${err.message}`
      : err.message;
  }
  if (err && typeof err === 'object') {
    const maybeErr = err as { name?: unknown; message?: unknown };
    if (typeof maybeErr.message === 'string' && maybeErr.message.trim()) {
      const name = typeof maybeErr.name === 'string' ? maybeErr.name : '';
      return name && !maybeErr.message.startsWith(name)
        ? `${name}: ${maybeErr.message}`
        : maybeErr.message;
    }
  }
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

function stripTsSyncFallback(source: string): string {
  const maybeStrip = (
    nodeModule as { stripTypeScriptTypes?: (src: string, opts?: { mode?: string }) => string }
  ).stripTypeScriptTypes;
  if (typeof maybeStrip === 'function') {
    try {
      return maybeStrip(source, { mode: 'transform' });
    } catch {
      try {
        return maybeStrip(source, { mode: 'strip' });
      } catch {
        // fall through to regex strip
      }
    }
  }
  return source
    .replace(/^\s*import\s+type\b[^;\n]*;?\s*$/gm, '')
    .replace(/^\s*export\s+(?:interface|type)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, '')
    .replace(/^\s*(?:interface|type)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, '')
    .replace(/\bas\s+[A-Za-z0-9_$.<>[\]|&\s]+(?=[,);}\n])/g, '');
}

async function transpileWithEsbuildOrFallback(
  source: string,
  lang: string
): Promise<string> {
  const isTs = ['ts', 'typescript', 'tsx'].includes(lang);
  const isJsx = ['jsx', 'tsx'].includes(lang);

  if (isTs || isJsx) {
    const esbuild = await import('esbuild');
    const loader = lang === 'tsx' ? 'tsx' : lang === 'jsx' ? 'jsx' : 'ts';
    const out = await esbuild.transform(source, {
      loader,
      target: 'es2022',
    });
    return out.code;
  }

  return source;
}

function wrapInAsyncIifeWithOptionalTailReturn(code: string): string[] {
  const trimmed = code.trim();
  const candidates: string[] = [];

  // Split last statement on newline or top-level semicolon when not ending with return
  const withoutTrailingSemi = trimmed.replace(/;+\s*$/, '');
  const splitIdx = Math.max(
    withoutTrailingSemi.lastIndexOf('\n'),
    withoutTrailingSemi.lastIndexOf(';')
  );
  const prefix = splitIdx >= 0 ? withoutTrailingSemi.slice(0, splitIdx + 1) : '';
  const tail = (splitIdx >= 0 ? withoutTrailingSemi.slice(splitIdx + 1) : withoutTrailingSemi).trim();

  if (
    tail &&
    !/^(?:const|let|var|function|async\s+function|class|if|else|for|while|do|switch|try|catch|finally|throw|return|interface|type|enum|\/\/|\/\*)\b/.test(
      tail
    )
  ) {
    candidates.push(`(async () => {\n"use strict";\n${prefix}\nreturn (${tail});\n})()`);
  }

  candidates.push(`(async () => {\n"use strict";\n${trimmed}\n})()`);
  return candidates;
}

async function prepareCodeForAsyncVm(
  source: string,
  lang: string
): Promise<{ compiledScript: string; isAsyncWrapped: boolean }> {
  const normalized = normalizeSnippetForSandbox(source);

  // First try direct script compilation (preserves async function returns & trailing expressions)
  try {
    const transpiled = await transpileWithEsbuildOrFallback(normalized, lang);
    const scriptText = `"use strict";\n${transpiled}`;
    new vm.Script(scriptText);
    return { compiledScript: scriptText, isAsyncWrapped: false };
  } catch {
    // Top-level return or top-level await -> compile inside async IIFE wrapper
  }

  const candidates = wrapInAsyncIifeWithOptionalTailReturn(normalized);
  let lastError: unknown;
  for (const wrapped of candidates) {
    try {
      const transpiled = await transpileWithEsbuildOrFallback(wrapped, lang);
      new vm.Script(transpiled);
      return { compiledScript: transpiled, isAsyncWrapped: true };
    } catch (err) {
      lastError = err;
    }
  }

  // Fallback to Node TS strip if esbuild fails unexpectedly
  try {
    const stripped = ['ts', 'typescript', 'tsx'].includes(lang)
      ? stripTsSyncFallback(normalized)
      : normalized;
    const wrappedFallback = `(async () => {\n"use strict";\n${stripped}\n})()`;
    new vm.Script(wrappedFallback);
    return { compiledScript: wrappedFallback, isAsyncWrapped: true };
  } catch (err) {
    throw lastError || err;
  }
}

function serializeSandboxValue(val: unknown): string {
  if (val === undefined) return '';
  if (typeof val === 'string') return val.slice(0, 8000);
  try {
    return JSON.stringify(val, null, 2).slice(0, 8000);
  } catch {
    return String(val).slice(0, 8000);
  }
}

function createSandboxContext(
  logs: string[],
  errors: string[],
  allowTimers: boolean,
  pendingTimers?: Set<ReturnType<typeof setTimeout>>,
  testStats?: { passed: number; failed: number }
): vm.Context {
  const pushLog = (arr: string[], args: unknown[]) => {
    if (arr.join('\n').length > 20000) return;
    const line = args
      .map((item) => {
        if (typeof item === 'string') return item;
        try {
          return JSON.stringify(item);
        } catch {
          return String(item);
        }
      })
      .join(' ');
    arr.push(line);
  };

  const safeAssert = (cond: unknown, message = 'Asserção falhou') => {
    if (cond) {
      if (testStats) testStats.passed += 1;
      return;
    }
    if (testStats) testStats.failed += 1;
    throw new Error(`AssertionError: ${message}`);
  };

  const safeAssertEqual = (actual: unknown, expected: unknown, message?: string) => {
    const equal =
      Object.is(actual, expected) ||
      (() => {
        try {
          return JSON.stringify(actual) === JSON.stringify(expected);
        } catch {
          return false;
        }
      })();
    safeAssert(
      equal,
      message || `Esperado ${String(expected)}, recebido ${String(actual)}`
    );
  };

  const safeTest = (name: string, fn: () => unknown) => {
    try {
      const beforePassed = testStats?.passed ?? 0;
      const out = fn();
      if (
        out &&
        typeof out === 'object' &&
        typeof (out as { then?: unknown }).then === 'function'
      ) {
        return Promise.resolve(out).then(() => {
          if (testStats && testStats.passed === beforePassed) {
            testStats.passed += 1;
          }
          pushLog(logs, [`PASS: ${name}`]);
        });
      }
      if (testStats && testStats.passed === beforePassed) {
        testStats.passed += 1;
      }
      pushLog(logs, [`PASS: ${name}`]);
    } catch (err) {
      if (testStats) testStats.failed += 1;
      pushLog(errors, [`FAIL (${name}): ${extractSandboxError(err, 'Falha no teste.')}`]);
    }
    return undefined;
  };

  const safeExpect = (actual: unknown) => ({
    toBe(expected: unknown) {
      safeAssert(Object.is(actual, expected), `Esperado ${String(expected)}, recebido ${String(actual)}`);
    },
    toEqual(expected: unknown) {
      safeAssert(
        JSON.stringify(actual) === JSON.stringify(expected),
        `Esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`
      );
    },
    toBeTruthy() {
      safeAssert(Boolean(actual), `Esperado valor verdadeiro, recebido ${String(actual)}`);
    },
  });

  const safeSetTimeout = allowTimers
    ? (fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        const clamped = Math.min(Math.max(0, Number(ms) || 0), 1000);
        const timer = setTimeout(() => {
          pendingTimers?.delete(timer);
          try {
            fn(...args);
          } catch (err) {
            pushLog(errors, [extractSandboxError(err, 'Erro em timer no sandbox.')]);
          }
        }, clamped);
        pendingTimers?.add(timer);
        return timer;
      }
    : undefined;

  const safeClearTimeout = allowTimers
    ? (timer: ReturnType<typeof setTimeout>) => {
        pendingTimers?.delete(timer);
        clearTimeout(timer);
      }
    : undefined;

  const sandboxGlobals = Object.assign(Object.create(null), {
    console: Object.freeze({
      log: (...args: unknown[]) => pushLog(logs, args),
      info: (...args: unknown[]) => pushLog(logs, args),
      debug: (...args: unknown[]) => pushLog(logs, args),
      warn: (...args: unknown[]) => pushLog(logs, args),
      dir: (...args: unknown[]) => pushLog(logs, args),
      table: (data: unknown) => pushLog(logs, [data]),
      error: (...args: unknown[]) => pushLog(errors, args),
    }),
    assert: safeAssert,
    assertEqual: safeAssertEqual,
    test: safeTest,
    it: safeTest,
    expect: safeExpect,
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    Intl,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    ...(typeof structuredClone === 'function' ? { structuredClone } : {}),
    process: undefined,
    require: undefined,
    module: undefined,
    exports: undefined,
    globalThis: undefined,
    global: undefined,
    fetch: undefined,
    XMLHttpRequest: undefined,
    WebSocket: undefined,
    ...(safeSetTimeout ? { setTimeout: safeSetTimeout, clearTimeout: safeClearTimeout } : {}),
  });

  return vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false },
  });
}

function validateSandboxInput(code: string, lang: string): {
  earlyReturn?: {
    ok: boolean;
    stdout: string;
    stderr: string;
    returnValue: string;
    durationMs: number;
  };
} {
  const start = Date.now();
  if (!code.trim()) {
    return {
      earlyReturn: {
        ok: false,
        stdout: '',
        stderr: 'Nenhum código fornecido para execução.',
        returnValue: '',
        durationMs: 0,
      },
    };
  }

  if (code.length > 32000) {
    return {
      earlyReturn: {
        ok: false,
        stdout: '',
        stderr: 'Código excede o limite de 32 KB para execução isolada.',
        returnValue: '',
        durationMs: 0,
      },
    };
  }

  if (lang === 'json') {
    try {
      const parsed = JSON.parse(code);
      return {
        earlyReturn: {
          ok: true,
          stdout: 'JSON válido.',
          stderr: '',
          returnValue: JSON.stringify(parsed, null, 2).slice(0, 12000),
          durationMs: Date.now() - start,
        },
      };
    } catch (err) {
      return {
        earlyReturn: {
          ok: false,
          stdout: '',
          stderr: extractSandboxError(err, 'JSON inválido.'),
          returnValue: '',
          durationMs: Date.now() - start,
        },
      };
    }
  }

  if (!['js', 'javascript', 'ecmascript', 'mjs', 'cjs', 'ts', 'typescript', 'jsx', 'tsx', 'python', 'py'].includes(lang)) {
    return {
      earlyReturn: {
        ok: false,
        stdout: '',
        stderr: `Execução isolada disponível para JavaScript, TypeScript, Python 3 e JSON (recebido: ${lang}). Para interfaces HTML/CSS/React completas, utilize a prévia ao vivo do KASH Studio.`,
        returnValue: '',
        durationMs: Date.now() - start,
      },
    };
  }

  if (lang === 'python' || lang === 'py') {
    const pyScannable = stripPythonCommentsAndStrings(code);
    for (const item of BLOCKED_PYTHON_PATTERNS) {
      if (item.pattern.test(pyScannable)) {
        return {
          earlyReturn: {
            ok: false,
            stdout: '',
            stderr: `Execução Python bloqueada por segurança (${item.reason}): I/O de disco, rede e reflexão do sistema não são permitidos no sandbox isolado.`,
            returnValue: '',
            durationMs: Date.now() - start,
          },
        };
      }
    }
    return {};
  }

  const scannable = stripCommentsAndStringsForScan(code);
  for (const item of BLOCKED_CODE_PATTERNS) {
    if (item.pattern.test(scannable)) {
      return {
        earlyReturn: {
          ok: false,
          stdout: '',
          stderr: `Execução bloqueada por segurança (${item.reason}): APIs de sistema, rede ou módulos externos não são permitidos no sandbox isolado.`,
          returnValue: '',
          durationMs: Date.now() - start,
        },
      };
    }
  }

  return {};
}

async function runIsolatedPythonSandbox(params: {
  code: string;
  testCode?: string;
}): Promise<{
  ok: boolean;
  stdout: string;
  stderr: string;
  returnValue: string;
  durationMs: number;
  testsPassed?: number;
  testsFailed?: number;
}> {
  const start = Date.now();
  const hasTests = Boolean(params.testCode?.trim());
  const combinedSource = hasTests
    ? `${params.code}\n\n# --- KASH TEST SUITE ---\n${params.testCode!.trim()}\n`
    : params.code;

  const check = validateSandboxInput(combinedSource, 'python');
  if (check.earlyReturn) {
    return check.earlyReturn;
  }

  const testHarness = hasTests
    ? [
        '',
        '__kash_passed = 0',
        '__kash_failed = 0',
        '__kash_test_fns = [v for k, v in list(locals().items()) if k.startswith("test_") and callable(v)]',
        'for __fn in __kash_test_fns:',
        '    try:',
        '        __fn()',
        '        __kash_passed += 1',
        '    except Exception as __e:',
        '        __kash_failed += 1',
        '        print(f"FAIL {__fn.__name__}: {__e}")',
        'if not __kash_test_fns:',
        '    __kash_passed = 1',
        'print(f"__KASH_TEST_SUMMARY__:{__kash_passed}:{__kash_failed}")',
      ].join('\n')
    : '';

  const finalScript = `${combinedSource}\n${testHarness}`;

  try {
    const { stdout, stderr } = await execFileAsync(
      '/usr/bin/python3',
      ['-I', '-B', '-c', finalScript],
      {
        timeout: 2500,
        maxBuffer: 256 * 1024,
        env: {
          PATH: '/usr/bin:/bin',
          PYTHONNOUSERSITE: '1',
          PYTHONDONTWRITEBYTECODE: '1',
          LANG: 'C.UTF-8',
        },
      }
    );
    let cleanOut = (stdout || '').slice(0, 16000);
    let testsPassed: number | undefined;
    let testsFailed: number | undefined;
    const summaryMatch = cleanOut.match(/__KASH_TEST_SUMMARY__:(\d+):(\d+)\s*$/);
    if (summaryMatch) {
      testsPassed = Number(summaryMatch[1]);
      testsFailed = Number(summaryMatch[2]);
      cleanOut = cleanOut.replace(/__KASH_TEST_SUMMARY__:\d+:\d+\s*$/, '').trimEnd();
    }
    return {
      ok: (testsFailed ?? 0) === 0,
      stdout: cleanOut,
      stderr: (stderr || '').slice(0, 8000),
      returnValue: '',
      durationMs: Date.now() - start,
      ...(hasTests ? { testsPassed, testsFailed } : {}),
    };
  } catch (err) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string; killed?: boolean };
    const cleanOut = String(execErr.stdout || '').slice(0, 16000);
    const errDetail = execErr.killed
      ? 'Execução Python excedeu o tempo limite de 2,5s no sandbox.'
      : String(execErr.stderr || execErr.message || 'Erro durante a execução Python.').slice(0, 8000);
    return {
      ok: false,
      stdout: cleanOut,
      stderr: errDetail,
      returnValue: '',
      durationMs: Date.now() - start,
      ...(hasTests ? { testsPassed: 0, testsFailed: 1 } : {}),
    };
  }
}

export function runIsolatedCodeSandbox(params: {
  code: string;
  language?: string;
}): {
  ok: boolean;
  stdout: string;
  stderr: string;
  returnValue: string;
  durationMs: number;
} {
  const start = Date.now();
  const lang = (params.language || 'javascript').toLowerCase().trim();
  const code = String(params.code || '');

  const check = validateSandboxInput(code, lang);
  if (check.earlyReturn) return check.earlyReturn;
  if (lang === 'python' || lang === 'py') {
    return {
      ok: false,
      stdout: '',
      stderr: 'Use a execução assíncrona do sandbox para Python 3.',
      returnValue: '',
      durationMs: Date.now() - start,
    };
  }

  const isTs = ['ts', 'typescript', 'tsx'].includes(lang);
  const normalized = normalizeSnippetForSandbox(code);
  const preparedCode = isTs ? stripTsSyncFallback(normalized) : normalized;

  const logs: string[] = [];
  const errors: string[] = [];
  const context = createSandboxContext(logs, errors, false);

  try {
    const result = vm.runInContext(`"use strict";\n${preparedCode}`, context, {
      timeout: 1500,
      displayErrors: true,
    });
    return {
      ok: true,
      stdout: logs.join('\n').slice(0, 16000),
      stderr: errors.join('\n').slice(0, 8000),
      returnValue: serializeSandboxValue(result),
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      stdout: logs.join('\n').slice(0, 16000),
      stderr: extractSandboxError(err, 'Erro durante a execução no sandbox.'),
      returnValue: '',
      durationMs: Date.now() - start,
    };
  }
}

export async function runIsolatedCodeSandboxAsync(params: {
  code: string;
  language?: string;
  testCode?: string;
}): Promise<{
  ok: boolean;
  stdout: string;
  stderr: string;
  returnValue: string;
  durationMs: number;
  testsPassed?: number;
  testsFailed?: number;
}> {
  const start = Date.now();
  const lang = (params.language || 'javascript').toLowerCase().trim();
  const code = String(params.code || '');
  const testCode = typeof params.testCode === 'string' ? params.testCode.trim() : '';

  if (lang === 'python' || lang === 'py') {
    return runIsolatedPythonSandbox({ code, testCode });
  }

  const combinedSource = testCode ? `${code}\n\n// --- KASH TEST SUITE ---\n${testCode}` : code;
  const check = validateSandboxInput(combinedSource, lang);
  if (check.earlyReturn) return check.earlyReturn;

  let compiledScript: string;
  try {
    const prepared = await prepareCodeForAsyncVm(combinedSource, lang);
    compiledScript = prepared.compiledScript;
  } catch (err) {
    return {
      ok: false,
      stdout: '',
      stderr: extractSandboxError(err, 'Erro ao transpilar código no sandbox.'),
      returnValue: '',
      durationMs: Date.now() - start,
      ...(testCode ? { testsPassed: 0, testsFailed: 1 } : {}),
    };
  }

  const logs: string[] = [];
  const errors: string[] = [];
  const testStats = testCode ? { passed: 0, failed: 0 } : undefined;
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const context = createSandboxContext(logs, errors, true, pendingTimers, testStats);

  try {
    const rawResult = vm.runInContext(compiledScript, context, {
      timeout: 1500,
      displayErrors: true,
    });

    const isPromiseLike =
      rawResult !== null &&
      (typeof rawResult === 'object' || typeof rawResult === 'function') &&
      typeof (rawResult as { then?: unknown }).then === 'function';

    const resolvedResult = isPromiseLike
      ? await Promise.race([
          Promise.resolve(rawResult),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Promise excedeu o tempo limite de 2s no sandbox.')), 2000)
          ),
        ])
      : rawResult;

    const passedCount = testStats ? (testStats.passed > 0 ? testStats.passed : errors.length === 0 ? 1 : 0) : undefined;
    const failedCount = testStats ? testStats.failed : undefined;

    return {
      ok: errors.length === 0 && (failedCount ?? 0) === 0,
      stdout: logs.join('\n').slice(0, 16000),
      stderr: errors.join('\n').slice(0, 8000),
      returnValue: serializeSandboxValue(resolvedResult),
      durationMs: Date.now() - start,
      ...(testStats ? { testsPassed: passedCount, testsFailed: failedCount } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      stdout: logs.join('\n').slice(0, 16000),
      stderr: extractSandboxError(err, 'Erro durante a execução no sandbox.'),
      returnValue: '',
      durationMs: Date.now() - start,
      ...(testStats ? { testsPassed: testStats.passed, testsFailed: Math.max(1, testStats.failed) } : {}),
    };
  } finally {
    for (const t of pendingTimers) {
      clearTimeout(t);
    }
    pendingTimers.clear();
  }
}

export function runSmartCalculator(expression: string): {
  ok: boolean;
  expression: string;
  result: string;
  error?: string;
} {
  const cleaned = String(expression || '').trim();
  if (!cleaned || cleaned.length > 500) {
    return {
      ok: false,
      expression: cleaned,
      result: '',
      error: 'Expressão matemática vazia ou muito longa.',
    };
  }

  // Only allow safe math characters, identifiers, numbers, brackets, commas, operators
  if (/[^0-9a-zA-Z_+\-*/%^().,\s]/.test(cleaned)) {
    return {
      ok: false,
      expression: cleaned,
      result: '',
      error: 'Expressão contém caracteres não permitidos.',
    };
  }

  const normalizedExpr = cleaned.replace(/\^/g, '**');
  const mathCtx = Object.assign(Object.create(null), {
    abs: Math.abs,
    acos: Math.acos,
    asin: Math.asin,
    atan: Math.atan,
    ceil: Math.ceil,
    cos: Math.cos,
    exp: Math.exp,
    floor: Math.floor,
    log: Math.log,
    log10: Math.log10,
    max: Math.max,
    min: Math.min,
    pow: Math.pow,
    round: Math.round,
    sin: Math.sin,
    sqrt: Math.sqrt,
    tan: Math.tan,
    PI: Math.PI,
    E: Math.E,
    pct: (valor: number, taxaPercentual: number) => (valor * taxaPercentual) / 100,
    jurosCompostos: (capital: number, taxaMensalPct: number, meses: number) =>
      capital * Math.pow(1 + taxaMensalPct / 100, meses),
    media: (...nums: number[]) =>
      nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0,
  });

  const ctx = vm.createContext(mathCtx, {
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    const val = vm.runInContext(`"use strict"; (${normalizedExpr})`, ctx, {
      timeout: 300,
    });
    if (typeof val === 'number' && !Number.isFinite(val)) {
      return {
        ok: false,
        expression: cleaned,
        result: '',
        error: 'Resultado numérico infinito ou indefinido.',
      };
    }
    return {
      ok: true,
      expression: cleaned,
      result: typeof val === 'object' ? JSON.stringify(val) : String(val),
    };
  } catch (err) {
    return {
      ok: false,
      expression: cleaned,
      result: '',
      error: err instanceof Error ? err.message : 'Expressão inválida.',
    };
  }
}

export function logToolAudit(entry: {
  userId: number;
  conversationId?: number | null;
  modelId: string;
  toolName: string;
  status: 'success' | 'blocked' | 'error';
  durationMs: number;
  detail?: string;
}): void {
  const safeDetail = (entry.detail || '').replace(/[\r\n]+/g, ' ').slice(0, 140);
  console.info(
    `[KASH_TOOLS_AUDIT] user=${entry.userId} conv=${entry.conversationId ?? '-'} model=${entry.modelId} tool=${entry.toolName} status=${entry.status} ms=${entry.durationMs}${safeDetail ? ` detail="${safeDetail}"` : ''}`
  );
}
