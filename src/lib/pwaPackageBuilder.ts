import zlib from 'node:zlib';
import JSZip from 'jszip';

export interface PwaSourceFile {
  filename: string;
  content: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

/**
 * Generates a crisp, valid RGBA PNG icon using Node's built-in zlib.
 * Supports rounded-rect app tile and 20% safe-zone padding when `maskable` is true.
 */
export function generateAppIconPng(params: {
  size: number;
  bgColor?: string;
  accentColor?: string;
  maskable?: boolean;
}): Buffer {
  const size = Math.max(48, Math.min(1024, Math.round(params.size)));
  const bg = hexToRgb(params.bgColor || '#090d16', [9, 13, 22]);
  const accent = hexToRgb(params.accentColor || '#2563eb', [37, 99, 235]);
  const accentLight: [number, number, number] = [
    Math.min(255, accent[0] + 68),
    Math.min(255, accent[1] + 68),
    Math.min(255, accent[2] + 45),
  ];

  // Raw scanlines: 1 filter byte + RGBA * size
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);
  const padRatio = params.maskable ? 0.2 : 0.08;
  const cardMin = size * padRatio;
  const cardMax = size * (1 - padRatio);
  const cornerRadius = size * 0.22;
  const cx = size / 2;
  const cy = size / 2;
  const emblemR = (cardMax - cardMin) * 0.28;

  for (let y = 0; y < size; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // None filter
    for (let x = 0; x < size; x++) {
      const px = rowOff + 1 + x * 4;
      let r = bg[0];
      let g = bg[1];
      let b = bg[2];
      let a = 255;

      // Determine whether pixel is inside rounded tile (non-maskable has rounded outer transparency)
      let inTile = true;
      if (!params.maskable) {
        const dx = Math.max(cardMin + cornerRadius - x, 0, x - (cardMax - cornerRadius));
        const dy = Math.max(cardMin + cornerRadius - y, 0, y - (cardMax - cornerRadius));
        if (x < cardMin || x > cardMax || y < cardMin || y > cardMax) {
          inTile = false;
        } else if (dx * dx + dy * dy > cornerRadius * cornerRadius) {
          inTile = false;
        }
      }

      if (!inTile) {
        r = 0;
        g = 0;
        b = 0;
        a = 0;
      } else {
        // Subtle diagonal gradient inside icon tile
        const t = (x + y) / (2 * size);
        r = Math.round(bg[0] * (1 - t * 0.35) + accent[0] * (t * 0.35));
        g = Math.round(bg[1] * (1 - t * 0.35) + accent[1] * (t * 0.35));
        b = Math.round(bg[2] * (1 - t * 0.35) + accent[2] * (t * 0.35));

        // Central geometric emblem (rounded ring + glowing spark core)
        const dist = Math.hypot(x - cx, y - cy);
        if (dist <= emblemR) {
          const coreT = dist / emblemR;
          r = Math.round(accentLight[0] * (1 - coreT * 0.5) + accent[0] * (coreT * 0.5));
          g = Math.round(accentLight[1] * (1 - coreT * 0.5) + accent[1] * (coreT * 0.5));
          b = Math.round(accentLight[2] * (1 - coreT * 0.5) + accent[2] * (coreT * 0.5));
        } else if (dist <= emblemR * 1.48 && dist >= emblemR * 1.24) {
          r = 255;
          g = 255;
          b = 255;
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildAppIconSvg(appName: string, themeColor: string, bgColor: string): string {
  const initial = (appName || 'K').trim().charAt(0).toUpperCase() || 'K';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bgColor}" />
      <stop offset="100%" stop-color="${themeColor}" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)" />
  <circle cx="256" cy="256" r="146" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="18" />
  <text x="256" y="294" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="190" font-weight="800" fill="#ffffff">${initial.replace(/[<>&"]/g, '')}</text>
</svg>
`;
}

function sanitizeSafeSlug(raw: string): string {
  return (
    raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'meu-app-pwa'
  );
}

function sanitizeArchivePath(rawPath: string): string {
  const clean = String(rawPath || 'arquivo.txt')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return clean || 'arquivo.txt';
}

function extractThemeColor(html: string): string {
  const metaMatch = /<meta[^>]*name=["']theme-color["'][^>]*content=["']([^"']+)["']/i.exec(html);
  if (metaMatch?.[1] && /^#[0-9a-fA-F]{6}$/.test(metaMatch[1].trim())) {
    return metaMatch[1].trim();
  }
  return '#2563eb';
}

function ensureReactAppHtml(files: PwaSourceFile[], appName: string): {
  indexHtml: string;
  extraFiles: PwaSourceFile[];
} {
  const htmlFile =
    files.find((f) => /^index\.html?$/i.test(f.filename)) ||
    files.find((f) => /\.(html|htm)$/i.test(f.filename));

  if (htmlFile) {
    return {
      indexHtml: htmlFile.content,
      extraFiles: files.filter((f) => f.filename !== htmlFile.filename),
    };
  }

  const jsxFile = files.find((f) => /\.(jsx|tsx)$/i.test(f.filename));
  const cssFiles = files.filter((f) => /\.css$/i.test(f.filename));
  const jsFiles = files.filter((f) => /\.js$/i.test(f.filename) && !/^sw\.js$/i.test(f.filename));

  if (jsxFile) {
    const cssLinks = cssFiles
      .map((f) => `  <link rel="stylesheet" href="./${sanitizeArchivePath(f.filename)}" />`)
      .join('\n');
    const cleanedJsx = jsxFile.content
      .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
      .replace(/^\s*export\s+default\s+/gm, 'const __DefaultComponent = ')
      .replace(/^\s*export\s+(?=function|const|let|var|class|type|interface)/gm, '');
    const withReactHooks = /\bconst\s*\{[^}]*\buseState\b[^}]*\}\s*=\s*React/.test(cleanedJsx)
      ? cleanedJsx
      : `const { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext, Fragment } = React;\n${cleanedJsx}`;
    const withMount = /ReactDOM\.(?:createRoot|render)\s*\(/.test(withReactHooks)
      ? withReactHooks
      : `${withReactHooks}\n\n;(function(){var el=document.getElementById('root');var C=typeof __DefaultComponent!=='undefined'?__DefaultComponent:(typeof App!=='undefined'?App:null);if(el&&C&&typeof ReactDOM!=='undefined'){ReactDOM.createRoot(el).render(React.createElement(C));}})();`;

    const synthesizedHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${appName.replace(/[<>&"]/g, '')}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
${cssLinks}
</head>
<body class="bg-[#090b10] text-slate-100 min-h-screen">
  <div id="root"></div>
  <script type="text/babel" data-presets="react,typescript" src="./${sanitizeArchivePath(jsxFile.filename)}"></script>
</body>
</html>`;

    const updatedFiles = files.map((f) =>
      f.filename === jsxFile.filename ? { ...f, content: withMount } : f
    );
    return {
      indexHtml: synthesizedHtml,
      extraFiles: updatedFiles,
    };
  }

  const cssTags = cssFiles
    .map((f) => `  <link rel="stylesheet" href="./${sanitizeArchivePath(f.filename)}" />`)
    .join('\n');
  const jsTags = jsFiles
    .map((f) => `  <script src="./${sanitizeArchivePath(f.filename)}" defer></script>`)
    .join('\n');

  const fallbackHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${appName.replace(/[<>&"]/g, '')}</title>
${cssTags}
</head>
<body>
  <main id="app" style="font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:20px;">
    <h1>${appName.replace(/[<>&"]/g, '')}</h1>
  </main>
${jsTags}
</body>
</html>`;

  return { indexHtml: fallbackHtml, extraFiles: files };
}

function patchHtmlWithPwaTags(rawHtml: string, appName: string, themeColor: string): string {
  let html = rawHtml;
  const safeTitle = appName.replace(/[<>&"]/g, '');

  const headTags: string[] = [];
  if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
    headTags.push(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />'
    );
  }
  if (!/<meta[^>]*name=["']theme-color["']/i.test(html)) {
    headTags.push(`<meta name="theme-color" content="${themeColor}" />`);
  }
  if (!/<meta[^>]*name=["']mobile-web-app-capable["']/i.test(html)) {
    headTags.push('<meta name="mobile-web-app-capable" content="yes" />');
  }
  if (!/<meta[^>]*name=["']apple-mobile-web-app-capable["']/i.test(html)) {
    headTags.push('<meta name="apple-mobile-web-app-capable" content="yes" />');
  }
  if (!/<meta[^>]*name=["']apple-mobile-web-app-title["']/i.test(html)) {
    headTags.push(`<meta name="apple-mobile-web-app-title" content="${safeTitle}" />`);
  }
  if (!/<meta[^>]*name=["']apple-mobile-web-app-status-bar-style["']/i.test(html)) {
    headTags.push('<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />');
  }
  if (!/<link[^>]*rel=["']icon["']/i.test(html)) {
    headTags.push('<link rel="icon" type="image/svg+xml" href="./icon.svg" />');
  }
  if (!/<link[^>]*rel=["']apple-touch-icon["']/i.test(html)) {
    headTags.push('<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />');
  }

  // Always point manifest cleanly to ./manifest.webmanifest
  html = html.replace(/<link[^>]*rel=["']manifest["'][^>]*>\s*/gi, '');
  headTags.push('<link rel="manifest" href="./manifest.webmanifest" />');

  if (headTags.length > 0) {
    const joined = headTags.map((t) => `  ${t}`).join('\n');
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `${joined}\n</head>`);
    } else if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>\n${joined}`);
    } else {
      html = `<head>\n${joined}\n</head>\n${html}`;
    }
  }

  const swRegisterScript = `
  <script data-kash-pwa-sw>
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
      });
    }
  </script>`;

  if (!/navigator\.serviceWorker\.register/i.test(html)) {
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${swRegisterScript}\n</body>`);
    } else {
      html = `${html}\n${swRegisterScript}`;
    }
  }

  return html;
}

export async function buildPwaPackageZip(params: {
  projectName: string;
  files: PwaSourceFile[];
}): Promise<{ filename: string; buffer: Buffer }> {
  const cleanName = (params.projectName || 'Meu App Web').trim().slice(0, 60) || 'Meu App Web';
  const slug = sanitizeSafeSlug(cleanName);
  const shortName = cleanName.replace(/\s+/g, ' ').trim().slice(0, 12) || 'MeuApp';

  const filteredInput = (params.files || []).filter(
    (f) => f && f.filename && !/\.zip$/i.test(f.filename)
  );
  const { indexHtml: rawHtml, extraFiles } = ensureReactAppHtml(filteredInput, cleanName);
  const themeColor = extractThemeColor(rawHtml);
  const bgColor = '#090d16';
  const finalIndexHtml = patchHtmlWithPwaTags(rawHtml, cleanName, themeColor);

  const assetPaths = ['./', './index.html', './manifest.webmanifest', './icon.svg', './pwa-192x192.png', './pwa-512x512.png', './apple-touch-icon.png'];
  for (const f of extraFiles) {
    const cleanPath = sanitizeArchivePath(f.filename);
    if (!/^(manifest\.webmanifest|manifest\.json|sw\.js|index\.html?)$/i.test(cleanPath)) {
      assetPaths.push(`./${cleanPath}`);
    }
  }

  const manifestObj = {
    id: './',
    name: cleanName,
    short_name: shortName,
    description: `${cleanName} — Aplicativo Web Instalável (PWA) gerado no KASH IA`,
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'portrait-primary',
    theme_color: themeColor,
    background_color: bgColor,
    lang: 'pt-BR',
    icons: [
      {
        src: './pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: './icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };

  const cacheVersion = `kash-pwa-${slug}-v1`;
  const swJs = `const CACHE_NAME = '${cacheVersion}';
const CORE_ASSETS = ${JSON.stringify(Array.from(new Set(assetPaths)), null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
`;

  const readmeTxt = `${cleanName} - Pacote PWA Instalavel
====================================

Arquivos incluidos neste pacote PWA:
- index.html (com meta tags PWA iOS/Android e registro do Service Worker)
- manifest.webmanifest (nome, tema, modo standalone e icones 192/512/maskable)
- sw.js (Service Worker com cache offline)
- pwa-192x192.png, pwa-512x512.png, pwa-maskable-512x512.png, apple-touch-icon.png, icon.svg

Como testar ou publicar:
1. Extraia os arquivos desta pasta.
2. Sirva localmente com qualquer servidor HTTP (ex: npx serve .) ou publique em Vercel, Netlify, GitHub Pages ou Cloudflare Pages (HTTPS).
3. No Chrome / Edge / Safari (iOS): abra a URL e clique em "Instalar aplicativo" ou "Adicionar a Tela de Inicio".
`;

  const zip = new JSZip();
  zip.file('index.html', finalIndexHtml);
  zip.file('manifest.webmanifest', JSON.stringify(manifestObj, null, 2));
  zip.file('sw.js', swJs);
  zip.file('icon.svg', buildAppIconSvg(cleanName, themeColor, bgColor));
  zip.file('pwa-192x192.png', generateAppIconPng({ size: 192, bgColor, accentColor: themeColor }));
  zip.file('pwa-512x512.png', generateAppIconPng({ size: 512, bgColor, accentColor: themeColor }));
  zip.file(
    'pwa-maskable-512x512.png',
    generateAppIconPng({ size: 512, bgColor, accentColor: themeColor, maskable: true })
  );
  zip.file(
    'apple-touch-icon.png',
    generateAppIconPng({ size: 180, bgColor, accentColor: themeColor })
  );
  zip.file('README-PWA.txt', readmeTxt);

  for (const f of extraFiles) {
    const cleanPath = sanitizeArchivePath(f.filename);
    if (
      /^(index\.html?|manifest\.webmanifest|manifest\.json|sw\.js|icon\.svg|pwa-192x192\.png|pwa-512x512\.png|pwa-maskable-512x512\.png|apple-touch-icon\.png|README-PWA\.txt)$/i.test(
        cleanPath
      )
    ) {
      continue;
    }
    zip.file(cleanPath, f.content ?? '');
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return {
    filename: `${slug}-pwa.zip`,
    buffer,
  };
}
