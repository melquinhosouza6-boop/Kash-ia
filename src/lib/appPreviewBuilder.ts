export interface PreviewProjectFile {
  filename: string;
  content: string;
}

const BASE_SAFETY_STYLE = `<style data-kash-safety>
*, *::before, *::after { box-sizing: border-box; }
html, body { max-width: 100%; overflow-x: hidden; }
img, video { max-width: 100%; height: auto; }
svg:not([width]):not([class]) { width: 20px; height: 20px; }
</style>`;

export function buildConsoleBridgeScript(injectBridge: boolean): string {
  if (!injectBridge) return '';
  return `<script>
(function(){
  if (window.__kashBridgeInstalled) return;
  window.__kashBridgeInstalled = true;
  function createMemStorage() {
    var store = Object.create(null);
    return {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(store, String(k)) ? store[String(k)] : null; },
      setItem: function(k, v) { store[String(k)] = String(v); },
      removeItem: function(k) { delete store[String(k)]; },
      clear: function() { store = Object.create(null); },
      key: function(i) { var keys = Object.keys(store); return i >= 0 && i < keys.length ? keys[i] : null; },
      get length() { return Object.keys(store).length; }
    };
  }
  try {
    var __probe = window.localStorage;
    __probe.getItem('__kash_probe');
  } catch (e) {
    try { Object.defineProperty(window, 'localStorage', { value: createMemStorage(), configurable: true }); } catch (_) {}
  }
  try {
    var __probeSess = window.sessionStorage;
    __probeSess.getItem('__kash_probe');
  } catch (e) {
    try { Object.defineProperty(window, 'sessionStorage', { value: createMemStorage(), configurable: true }); } catch (_) {}
  }
  function send(level, parts) {
    try {
      var text = Array.prototype.slice.call(parts).map(function(p) {
        if (typeof p === 'string') return p;
        try { return JSON.stringify(p); } catch (e) { return String(p); }
      }).join(' ');
      window.parent.postMessage({ source: 'kash-studio-preview', level: level, text: text }, '*');
    } catch (e) {}
  }
  ['log','warn','error','info'].forEach(function(fn) {
    var orig = console[fn];
    console[fn] = function() {
      send(fn === 'info' ? 'log' : fn, arguments);
      if (orig) return orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(e) {
    send('error', [e.message + (e.lineno ? ' (linha ' + e.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', function(e) {
    send('error', ['Promise rejeitada:', e.reason && e.reason.message ? e.reason.message : String(e.reason)]);
  });
})();
</script>`;
}

function normalizePath(p: string): string {
  return p.replace(/^\.?\//, '').replace(/^\//, '').trim().toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function transformJsxForBrowser(rawJsx: string): string {
  let code = String(rawJsx || '')
    .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, 'const __DefaultComponent = ')
    .replace(/^\s*export\s+(?=function|const|let|var|class|type|interface)/gm, '')
    .replace(/<\/script>/gi, '<\\/script>');

  if (!/\bconst\s*\{[^}]*\buseState\b[^}]*\}\s*=\s*React/.test(code)) {
    code = `const { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext, Fragment } = React;\n${code}`;
  }

  if (!/ReactDOM\.(?:createRoot|render)\s*\(/.test(code)) {
    code += `\n\n;(function(){\n  var __el = document.getElementById('root');\n  var __Target = typeof __DefaultComponent !== 'undefined' ? __DefaultComponent : (typeof App !== 'undefined' ? App : null);\n  if (__el && __Target && typeof ReactDOM !== 'undefined') {\n    ReactDOM.createRoot(__el).render(React.createElement(__Target));\n  }\n})();`;
  }

  return code;
}

export function transformPlainJsForBrowser(rawJs: string): string {
  return String(rawJs || '')
    .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+(?=function|const|let|var|class)/gm, '')
    .replace(/<\/script>/gi, '<\\/script>');
}

export function buildMultiFilePreviewDocument(params: {
  activeFilename: string;
  activeCode: string;
  projectFiles: PreviewProjectFile[];
  includeConsoleBridge?: boolean;
}): string {
  const activeFilename = String(params.activeFilename || 'index.html');
  const activeCode = typeof params.activeCode === 'string' ? params.activeCode : '';
  const bridge = buildConsoleBridgeScript(params.includeConsoleBridge !== false);

  const projectFiles = Array.isArray(params.projectFiles)
    ? params.projectFiles.map((f) => ({
        filename: String(f?.filename || ''),
        content: typeof f?.content === 'string' ? f.content : '',
      }))
    : [];

  const effectiveFiles = projectFiles.map((f) =>
    f.filename === activeFilename ? { ...f, content: activeCode } : f
  );
  if (!effectiveFiles.some((f) => f.filename === activeFilename)) {
    effectiveFiles.unshift({ filename: activeFilename, content: activeCode });
  }

  const isCurrentHtml = /\.(html|htm)$/i.test(activeFilename);
  const isCurrentSvg = /\.svg$/i.test(activeFilename);
  const isCurrentJsx = /\.(jsx|tsx)$/i.test(activeFilename);

  if (isCurrentSvg) {
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">${bridge}</head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#090b10;">${activeCode}</body></html>`;
  }

  const entryHtmlFile = isCurrentHtml
    ? effectiveFiles.find((f) => f.filename === activeFilename)
    : effectiveFiles.find((f) => /^index\.html?$/i.test(f.filename)) ||
      effectiveFiles.find((f) => /\.(html|htm)$/i.test(f.filename));

  if (!entryHtmlFile && isCurrentJsx) {
    const cssFiles = effectiveFiles.filter((f) => /\.css$/i.test(f.filename));
    const stylesBlock = cssFiles.map((f) => `<style>${f.content}</style>`).join('\n');
    const cleanJsx = transformJsxForBrowser(activeCode);
    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  ${bridge}
  ${BASE_SAFETY_STYLE}
  ${stylesBlock}
</head>
<body class="bg-[#090b10] text-slate-100 min-h-screen">
  <div id="root"></div>
  <script type="text/babel" data-presets="react,typescript">
    ${cleanJsx}
  </script>
</body>
</html>`;
  }

  if (!entryHtmlFile) {
    return `<!doctype html><html><head><meta charset="utf-8">${bridge}</head><body style="background:#090b10;color:#e2e8f0;font-family:ui-monospace,monospace;padding:20px;margin:0;white-space:pre-wrap;font-size:13px;line-height:1.55;">${activeCode
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</body></html>`;
  }

  let html = typeof entryHtmlFile.content === 'string' ? entryHtmlFile.content : '';
  const inlinedNames = new Set<string>();

  for (const f of effectiveFiles) {
    if (f.filename === entryHtmlFile.filename) continue;
    const norm = normalizePath(f.filename);
    const base = normalizePath(f.filename.split('/').pop() || f.filename);
    const nameRegex = `(?:\\.\\/|\\/)?(?:${escapeRegExp(norm)}|${escapeRegExp(base)})`;

    if (/\.css$/i.test(f.filename)) {
      const linkRegex = new RegExp(
        `<link[^>]*href=["']${nameRegex}(?:\\?[^"']*)?["'][^>]*>`,
        'gi'
      );
      if (linkRegex.test(html)) {
        html = html.replace(linkRegex, `<style>/* ${f.filename} */\n${f.content}</style>`);
        inlinedNames.add(f.filename);
      }
    } else if (/\.(js|jsx|ts|tsx)$/i.test(f.filename)) {
      const scriptRegex = new RegExp(
        `<script([^>]*)src=["']${nameRegex}(?:\\?[^"']*)?["']([^>]*)><\\/script>`,
        'gi'
      );
      if (scriptRegex.test(html)) {
        const isBabel =
          /\.(jsx|tsx)$/i.test(f.filename) || /type=["']text\/babel["']/i.test(html);
        const safeJs = isBabel
          ? transformJsxForBrowser(f.content)
          : transformPlainJsForBrowser(f.content);
        html = html.replace(scriptRegex, (_m, a1 = '', a2 = '') => {
          const rawAttrs = `${a1} ${a2}`.trim();
          const cleanedAttrs = rawAttrs.replace(/\btype=["']module["']/gi, '').trim();
          const hasType = /\btype=/i.test(cleanedAttrs);
          const hasPresets = /\bdata-presets=/i.test(cleanedAttrs);
          const typeAttr = !hasType && isBabel ? ' type="text/babel"' : '';
          const presetsAttr = isBabel && !hasPresets ? ' data-presets="react,typescript"' : '';
          return `<script${typeAttr}${presetsAttr}${cleanedAttrs ? ` ${cleanedAttrs}` : ''}>\n${safeJs}\n</script>`;
        });
        inlinedNames.add(f.filename);
      }
    }
  }

  const remainingCss = effectiveFiles
    .filter((f) => /\.css$/i.test(f.filename) && !inlinedNames.has(f.filename))
    .map((f) => `<style>/* ${f.filename} */\n${f.content}</style>`)
    .join('\n');

  const remainingJs = effectiveFiles
    .filter(
      (f) =>
        /\.(js|jsx|tsx)$/i.test(f.filename) &&
        !inlinedNames.has(f.filename) &&
        !/^sw\.js$/i.test(f.filename)
    )
    .map((f) => {
      if (/\.(jsx|tsx)$/i.test(f.filename)) {
        return `<script type="text/babel" data-presets="react,typescript">\n${transformJsxForBrowser(f.content)}\n</script>`;
      }
      return `<script>\n${transformPlainJsForBrowser(f.content)}\n</script>`;
    })
    .join('\n');

  const usesTailwind = effectiveFiles.some((f) =>
    /\bclass(?:Name)?=["'][^"']*\b(?:flex|grid|items-center|justify-between|bg-(?:slate|zinc|neutral|gray|blue|emerald|violet|indigo|red|amber|white|black)|px-\d|py-\d|p-\d|rounded-|space-[xy]-)/i.test(
      f.content
    )
  );
  const needsTailwindCdn = usesTailwind && !/cdn\.tailwindcss\.com/i.test(html);
  const needsViewport = !/<meta[^>]*name=["']viewport["']/i.test(html);
  const needsReactUmd =
    (effectiveFiles.some((f) => /\.(jsx|tsx)$/i.test(f.filename)) ||
      /type=["']text\/babel["']/i.test(html)) &&
    !/unpkg\.com\/react@/i.test(html);

  const headInjections = [
    needsViewport ? '<meta name="viewport" content="width=device-width, initial-scale=1.0" />' : '',
    bridge,
    BASE_SAFETY_STYLE,
    needsTailwindCdn ? '<script src="https://cdn.tailwindcss.com"></script>' : '',
    needsReactUmd
      ? [
          '<script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>',
          '<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>',
          '<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>',
        ].join('\n')
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1>\n${headInjections}`);
  } else {
    html = `${headInjections}\n${html}`;
  }

  if (remainingCss) {
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `${remainingCss}\n</head>`);
    } else {
      html = `${remainingCss}\n${html}`;
    }
  }

  if (remainingJs) {
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${remainingJs}\n</body>`);
    } else {
      html = `${html}\n${remainingJs}`;
    }
  }

  return html;
}

export function extractHtmlTitle(files: PreviewProjectFile[], fallback = 'Meu App Web'): string {
  const htmlFile =
    files.find((f) => /^index\.html?$/i.test(f.filename)) ||
    files.find((f) => /\.(html|htm)$/i.test(f.filename));
  if (htmlFile) {
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(htmlFile.content);
    if (titleMatch?.[1]?.trim()) {
      return titleMatch[1].trim().slice(0, 60);
    }
  }
  return fallback;
}
