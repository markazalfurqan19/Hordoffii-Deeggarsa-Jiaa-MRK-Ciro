import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const VIRTUAL_SOURCE_MODULE_ID = 'virtual:full-website-source';
const RESOLVED_VIRTUAL_SOURCE_MODULE_ID = `\0${VIRTUAL_SOURCE_MODULE_ID}`;

const ROOT_SOURCE_ALLOWLIST = [
  '.env.example',
  '.gitignore',
  'eslint.config.js',
  'firebase-applet-config.json',
  'firebase-blueprint.json',
  'firebase.json',
  'firestore.rules',
  'index.html',
  'metadata.json',
  'package.json',
  'security_spec.md',
  'tsconfig.json',
  'vite.config.ts',
];

const RUNTIME_PUBLIC_ASSETS = [
  'public/icon.svg',
  'public/favicon.ico',
  'public/favicon-48x48.png',
  'public/favicon-32x32.png',
  'public/favicon-16x16.png',
  'public/apple-touch-icon.png',
  'public/pwa-192x192.png',
  'public/pwa-512x512.png',
  'public/pwa-maskable-512x512.png',
  'public/og-image.jpg',
  'public/og-id-report.jpg',
  'public/og-register.jpg',
  'public/og-payment.jpg',
  'public/assets/aistudio/loog_6003b99d.jpg',
];

const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.json',
  '.md',
  '.html',
  '.rules',
  '.svg',
]);

const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'dev-dist', '.git', '.github', '.aistudio']);

type CollectedSourceEntry = {
  path: string;
  content: string;
  bytes: number;
  encoding: 'utf8' | 'base64';
};

function collectTextFilesRecursively(
  rootDir: string,
  currentDir: string,
  entries: CollectedSourceEntry[]
): void {
  if (!fs.existsSync(currentDir)) return;
  const items = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    if (SKIPPED_DIRS.has(item.name)) continue;
    const fullPath = path.join(currentDir, item.name);
    if (item.isDirectory()) {
      collectTextFilesRecursively(rootDir, fullPath, entries);
      continue;
    }
    if (!item.isFile()) continue;
    if (item.name.startsWith('.env') && item.name !== '.env.example') continue;
    const ext = path.extname(item.name).toLowerCase();
    if (!ALLOWED_TEXT_EXTENSIONS.has(ext)) continue;

    const stat = fs.statSync(fullPath);
    if (stat.size > 512 * 1024) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    entries.push({
      path: relPath,
      content,
      bytes: Buffer.byteLength(content, 'utf8'),
      encoding: 'utf8',
    });
  }
}

function buildLiveWebsiteSourceBundle(rootDir: string) {
  const files: CollectedSourceEntry[] = [];

  for (const fileName of ROOT_SOURCE_ALLOWLIST) {
    const fullPath = path.join(rootDir, fileName);
    if (!fs.existsSync(fullPath)) continue;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > 512 * 1024) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    files.push({
      path: fileName,
      content,
      bytes: Buffer.byteLength(content, 'utf8'),
      encoding: 'utf8',
    });
  }

  collectTextFilesRecursively(rootDir, path.join(rootDir, 'src'), files);

  for (const assetPath of RUNTIME_PUBLIC_ASSETS) {
    const fullPath = path.join(rootDir, assetPath);
    if (!fs.existsSync(fullPath)) continue;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > 1024 * 1024) continue;
    const ext = path.extname(assetPath).toLowerCase();
    if (ext === '.svg') {
      const content = fs.readFileSync(fullPath, 'utf8');
      files.push({
        path: assetPath,
        content,
        bytes: Buffer.byteLength(content, 'utf8'),
        encoding: 'utf8',
      });
    } else {
      const raw = fs.readFileSync(fullPath);
      files.push({
        path: assetPath,
        content: raw.toString('base64'),
        bytes: raw.byteLength,
        encoding: 'base64',
      });
    }
  }

  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  return {
    appName: 'Al-Furqaan · Sirna Buusii Miseensaa',
    generatedAtIso: new Date().toISOString(),
    fileCount: files.length,
    totalBytes,
    files,
  };
}

function fullWebsiteSourcePlugin(): Plugin {
  const rootDir = import.meta.dirname;
  return {
    name: 'alfurqaan-full-website-source',
    resolveId(id) {
      if (id === VIRTUAL_SOURCE_MODULE_ID) {
        return RESOLVED_VIRTUAL_SOURCE_MODULE_ID;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_SOURCE_MODULE_ID) {
        const bundle = buildLiveWebsiteSourceBundle(rootDir);
        return `export default ${JSON.stringify(bundle)};`;
      }
      return null;
    },
    handleHotUpdate({ server }) {
      const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_SOURCE_MODULE_ID);
      if (mod) {
        server.moduleGraph.invalidateModule(mod);
      }
    },
  };
}

const DEFAULT_PUBLIC_APP_URL =
  'https://ais-pre-3udpm6akbqg5z4ir5tkvhc-631843664803.europe-west3.run.app';

function resolvePublicOgBaseUrl(raw?: string): string {
  const candidate = (raw || '').trim().replace(/\/+$/, '');
  if (!candidate) return DEFAULT_PUBLIC_APP_URL;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      host.startsWith('ais-dev-') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local')
    ) {
      return DEFAULT_PUBLIC_APP_URL;
    }
    return candidate;
  } catch {
    return DEFAULT_PUBLIC_APP_URL;
  }
}

type SocialMetaPayload = {
  title: string;
  description: string;
  imagePath: string;
  altText: string;
};

const SERVER_LINK_META: Record<string, SocialMetaPayload> = {
  default: {
    title: 'Sirna Buusii Miseensaa Al-Furqaan',
    description:
      "Giddu-gala Hifzii Qur'aanaa Al-Furqaan: Sirna to'annoo miseensotaa, buusii ji'aa, kaffaltii, nagahee PDF fi gabaasa faayinaansii.",
    imagePath: '/og-image.jpg',
    altText: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan official logo and digital portal card",
  },
  id_report: {
    title: 'Gabaasa Miseensa Al-Furqaan',
    description:
      "Liinkii mirkaneessaa fi seenaa buusii ji'oota 12 (Fulbaana-Hagayya) Giddu-gala Hifzii Qur'aanaa Al-Furqaan.",
    imagePath: '/og-id-report.jpg',
    altText: 'Al-Furqaan Member ID Report Card verification link preview with center logo',
  },
  register: {
    title: 'Fuula Galmee Miseensa Haaraa · Al-Furqaan',
    description:
      "Deeggarsa Giddu-gala Hifzii Qur'aanaa Al-Furqaan keessatti Telegram, Google ykn Email’n salphaatti of-galmeessaa.",
    imagePath: '/og-register.jpg',
    altText: 'Al-Furqaan New Member Registration invite preview with official center logo',
  },
  payment: {
    title: 'Kaffaltii Salphaa · CBE (*889#) Fi telebirr (*127#)',
    description:
      'Gara herreega Markazul Furqaan (CBE 1000642788314) salphaatti kaffalaa koodii FT/Ref mirkaneessaaf ergaa.',
    imagePath: '/og-payment.jpg',
    altText: 'Markazul Furqan CBE and telebirr payment link preview with official logo',
  },
  portal: {
    title: 'Poortaalii Deeggaraa Al-Furqaan',
    description:
      'Kaardii ID dijitaalaa CR80 mirkaneessaa, kaffaltii CBE/telebirr raawwadhaa, akkasumas SMS baankii qulqulleessaa.',
    imagePath: '/og-id-report.jpg',
    altText: 'Al-Furqaan Public Supporter Portal preview with official logo',
  },
  receipt: {
    title: 'Mirkaneessa Nagahee Buusii PDF · Al-Furqaan',
    description:
      "Nagahee kaffaltii buusii Giddu-gala Hifzii Qur'aanaa Al-Furqaan QR koodiin mirkaneessaa fi ragaa galmee ilaalaa.",
    imagePath: '/og-id-report.jpg',
    altText: 'Al-Furqaan official PDF receipt verification card with center logo',
  },
};

function escapeMetaAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveSocialMetaForRequestUrl(originalUrl?: string): SocialMetaPayload & { query: string } {
  const rawUrl = originalUrl || '/';
  const qIndex = rawUrl.indexOf('?');
  const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
  const params = new URLSearchParams(query);

  const rcpt = params.get('rcpt');
  if (rcpt) {
    const parts = rcpt.split('|').map((p) => p.trim());
    if (parts.length >= 4 && parts[0] && parts[1]) {
      const [receiptNo, memberId, amountRaw, period] = parts;
      const amount = Number(amountRaw);
      const amountLabel = Number.isFinite(amount) ? `${amount.toLocaleString('en-US')} ETB` : amountRaw;
      return {
        title: `Nagahee ${receiptNo} · Al-Furqaan`,
        description: `Mirkaneessa nagahee miseensa ${memberId} (${amountLabel} · ${period}) Giddu-gala Hifzii Qur'aanaa Al-Furqaan.`,
        imagePath: '/og-id-report.jpg',
        altText: `Al-Furqaan receipt ${receiptNo} verification preview`,
        query,
      };
    }
    return { ...SERVER_LINK_META.receipt, query };
  }

  const verify = (params.get('verify') || '').trim().toLowerCase();
  if (verify === 'pay' || params.has('pay') || params.has('amount')) {
    return { ...SERVER_LINK_META.payment, query };
  }
  if (verify === 'portal') {
    return { ...SERVER_LINK_META.portal, query };
  }
  if (verify) {
    return { ...SERVER_LINK_META.id_report, query };
  }
  if (params.has('register') || params.has('reg')) {
    return { ...SERVER_LINK_META.register, query };
  }
  return { ...SERVER_LINK_META.default, query };
}

function injectSocialMetaIntoHtml(html: string, baseOrigin: string, originalUrl?: string): string {
  const resolved = resolveSocialMetaForRequestUrl(originalUrl);
  const absImage = `${baseOrigin}${resolved.imagePath}`;
  const fullPageUrl = `${baseOrigin}/${resolved.query}`;
  const safeTitle = escapeMetaAttr(resolved.title);
  const safeDesc = escapeMetaAttr(resolved.description);
  const safeAlt = escapeMetaAttr(resolved.altText);
  const safeImg = escapeMetaAttr(absImage);
  const safeUrl = escapeMetaAttr(fullPageUrl);

  let out = html.replace(/%APP_OG_BASE_URL%/g, baseOrigin);
  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`);
  out = out.replace(
    /(<meta\s+name="description"\s+content=")[^"]*(")/i,
    `$1${safeDesc}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:url"\s+content=")[^"]*(")/i,
    `$1${safeUrl}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:title"\s+content=")[^"]*(")/i,
    `$1${safeTitle}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:description"\s+content=")[^"]*(")/i,
    `$1${safeDesc}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:image"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:image:url"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:image:secure_url"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+property="og:image:alt"\s+content=")[^"]*(")/i,
    `$1${safeAlt}$2`
  );
  out = out.replace(
    /(<meta\s+itemprop="name"\s+content=")[^"]*(")/i,
    `$1${safeTitle}$2`
  );
  out = out.replace(
    /(<meta\s+itemprop="description"\s+content=")[^"]*(")/i,
    `$1${safeDesc}$2`
  );
  out = out.replace(
    /(<meta\s+itemprop="image"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:url"\s+content=")[^"]*(")/i,
    `$1${safeUrl}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i,
    `$1${safeTitle}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i,
    `$1${safeDesc}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:image:src"\s+content=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  out = out.replace(
    /(<meta\s+name="twitter:image:alt"\s+content=")[^"]*(")/i,
    `$1${safeAlt}$2`
  );
  out = out.replace(
    /(<link\s+rel="image_src"\s+href=")[^"]*(")/i,
    `$1${safeImg}$2`
  );
  return out;
}

function socialMetaTransformPlugin(): Plugin {
  const envBase = resolvePublicOgBaseUrl(process.env.APP_URL || process.env.VITE_APP_URL);
  return {
    name: 'alfurqaan-social-meta-transform',
    transformIndexHtml(html, ctx) {
      return injectSocialMetaIntoHtml(html, envBase, ctx?.originalUrl);
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      socialMetaTransformPlugin(),
      fullWebsiteSourcePlugin(),
      ...(command === 'build'
        ? [
            VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon-48x48.png',
          'favicon-32x32.png',
          'favicon-16x16.png',
          'assets/aistudio/loog_6003b99d.jpg',
          'og-image.jpg',
          'og-id-report.jpg',
          'og-register.jpg',
          'og-payment.jpg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Sirna Buusii Miseensaa Al-Furqaan',
          short_name: 'Al-Furqaan',
          description:
            'Giddu-gala Hifzii Qur’aanaa Al-Furqaan: Sirna to\'annoo miseensotaa, buusii ji\'aa, kaffaltii, nagahee fi gabaasa faayinaansii.',
          theme_color: '#0B1F3A',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/favicon-48x48.png',
              sizes: '48x48',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
