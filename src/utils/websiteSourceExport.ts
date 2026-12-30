export interface WebsiteSourceFileEntry {
  path: string;
  content: string;
  bytes: number;
  encoding?: 'utf8' | 'base64';
}

export interface WebsiteSourceBundle {
  appName: string;
  generatedAtIso: string;
  fileCount: number;
  totalBytes: number;
  files: WebsiteSourceFileEntry[];
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return Uint8Array.from(Buffer.from(clean, 'base64'));
}

export function formatSourceByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildWebsiteSourceFilenames(generatedAtIso: string): {
  codeTextFilename: string;
  zipFilename: string;
  installerFilename: string;
} {
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(generatedAtIso)
    ? generatedAtIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  return {
    codeTextFilename: `al-furqaan-full-website-code-${datePart}.txt`,
    zipFilename: `al-furqaan-functional-website-${datePart}.zip`,
    installerFilename: `al-furqaan-functional-website-${datePart}.mjs`,
  };
}

export function buildBundleSetupReadme(bundle: WebsiteSourceBundle): string {
  return [
    `# ${bundle.appName}`,
    '',
    `Auto-generated complete functional source snapshot (${bundle.generatedAtIso}).`,
    `Total files included: ${bundle.fileCount} (${formatSourceByteSize(bundle.totalBytes)})`,
    '',
    '## Quick Start (Run Locally)',
    '```bash',
    'npm install',
    'npm run dev',
    '```',
    '',
    '## Production Build',
    '```bash',
    'npm run build',
    'npm run preview',
    '```',
    '',
    '## Notes',
    '- Copy `.env.example` to `.env` if you need custom environment variables.',
    '- Secrets (`.env`) and build caches (`node_modules/`, `dist/`) are automatically excluded.',
    '',
  ].join('\n');
}

function getEffectiveBundleFiles(bundle: WebsiteSourceBundle): WebsiteSourceFileEntry[] {
  const hasReadme = bundle.files.some((f) => f.path.toLowerCase() === 'readme.md');
  if (hasReadme) return bundle.files;
  const readmeContent = buildBundleSetupReadme(bundle);
  const readmeBytes = new TextEncoder().encode(readmeContent).length;
  return [
    {
      path: 'README.md',
      content: readmeContent,
      bytes: readmeBytes,
      encoding: 'utf8',
    },
    ...bundle.files,
  ];
}

export function buildFullWebsiteCodeTextFile(bundle: WebsiteSourceBundle): string {
  const divider = '='.repeat(80);
  const subDivider = '-'.repeat(80);
  const allFiles = getEffectiveBundleFiles(bundle);
  const totalFiles = allFiles.length;

  const lines: string[] = [
    divider,
    `${bundle.appName} — AUTO-GENERATED FUNCTIONAL FULL WEBSITE CODE FILE`,
    divider,
    `Generated At : ${bundle.generatedAtIso}`,
    `Total Files  : ${totalFiles}`,
    `Total Size   : ${formatSourceByteSize(bundle.totalBytes)} (${bundle.totalBytes.toLocaleString('en-US')} bytes)`,
    `Run Locally  : Extract .zip (or run .mjs installer), then execute: npm install && npm run dev`,
    `Security     : Secrets (.env, private credentials) & build artifacts automatically excluded`,
    divider,
    '',
    'TABLE OF CONTENTS',
    subDivider,
  ];

  allFiles.forEach((file, index) => {
    const tag = file.encoding === 'base64' ? ' [binary asset]' : '';
    lines.push(
      `[${String(index + 1).padStart(3, ' ')}/${totalFiles}] ${file.path} (${formatSourceByteSize(file.bytes)})${tag}`
    );
  });

  lines.push(subDivider, '');

  allFiles.forEach((file, index) => {
    lines.push(
      divider,
      `FILE [${index + 1}/${totalFiles}]: ${file.path} (${file.bytes.toLocaleString('en-US')} bytes)`,
      divider,
      file.encoding === 'base64'
        ? `[Binary asset (${formatSourceByteSize(file.bytes)}) — base64-encoded in the .mjs functional code file and stored as a native binary file in the .zip archive.]`
        : file.content.endsWith('\n')
          ? file.content.slice(0, -1)
          : file.content,
      ''
    );
  });

  lines.push(divider, 'END OF AUTO-GENERATED FULL WEBSITE CODE FILE', divider, '');
  return lines.join('\n');
}

export function buildFunctionalWebsiteInstallerScript(bundle: WebsiteSourceBundle): string {
  const allFiles = getEffectiveBundleFiles(bundle);
  const serializedEntries = allFiles.map((file) => ({
    path: file.path.replace(/\\/g, '/').replace(/^\/+/, ''),
    encoding: file.encoding || 'utf8',
    content: file.content,
  }));

  return [
    '#!/usr/bin/env node',
    `// ${bundle.appName} — Auto-Generated Functional Full Website Code File`,
    `// Generated At: ${bundle.generatedAtIso}`,
    `// Usage: node <this-file>.mjs [target-directory]`,
    '// Automatically recreates the complete runnable website codebase on disk.',
    '',
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    '',
    'const FILES = ' + JSON.stringify(serializedEntries, null, 2) + ';',
    '',
    "const targetArg = process.argv[2] || 'al-furqaan-website';",
    'const outRoot = path.resolve(process.cwd(), targetArg);',
    'fs.mkdirSync(outRoot, { recursive: true });',
    '',
    'for (const entry of FILES) {',
    '  const normalized = path.normalize(entry.path).replace(/^(\\.\\.(\\/|\\\\|$))+/, "");',
    '  const destPath = path.join(outRoot, normalized);',
    '  if (!destPath.startsWith(outRoot + path.sep) && destPath !== outRoot) continue;',
    '  fs.mkdirSync(path.dirname(destPath), { recursive: true });',
    "  if (entry.encoding === 'base64') {",
    "    fs.writeFileSync(destPath, Buffer.from(entry.content, 'base64'));",
    '  } else {',
    "    fs.writeFileSync(destPath, entry.content, 'utf8');",
    '  }',
    '}',
    '',
    'console.log(`Extracted ${FILES.length} files into ${outRoot}`);',
    'console.log(`Next steps:\\n  cd ${targetArg}\\n  npm install\\n  npm run dev`);',
    '',
  ].join('\n');
}

function toDosDateTime(iso: string): { dosTime: number; dosDate: number } {
  const parsed = new Date(iso);
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = Math.max(1980, d.getUTCFullYear());
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = Math.floor(d.getUTCSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export function buildFullWebsiteSourceZipUint8Array(bundle: WebsiteSourceBundle): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = toDosDateTime(bundle.generatedAtIso);
  const utf8Flag = 0x0800;
  const allFiles = getEffectiveBundleFiles(bundle);

  interface PreparedZipEntry {
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc: number;
    localHeaderOffset: number;
  }

  const entries: PreparedZipEntry[] = [];
  let offset = 0;

  for (const file of allFiles) {
    const cleanPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanPath) continue;
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes =
      file.encoding === 'base64'
        ? decodeBase64ToUint8Array(file.content)
        : encoder.encode(file.content);
    const crc = computeCrc32(dataBytes);
    entries.push({
      nameBytes,
      dataBytes,
      crc,
      localHeaderOffset: offset,
    });
    offset += 30 + nameBytes.length + dataBytes.length;
  }

  const centralDirectoryStart = offset;
  let centralDirectorySize = 0;
  for (const entry of entries) {
    centralDirectorySize += 46 + entry.nameBytes.length;
  }

  const totalZipSize = centralDirectoryStart + centralDirectorySize + 22;
  const buffer = new Uint8Array(totalZipSize);
  const view = new DataView(buffer.buffer);

  for (const entry of entries) {
    let p = entry.localHeaderOffset;
    view.setUint32(p, 0x04034b50, true);
    view.setUint16(p + 4, 20, true);
    view.setUint16(p + 6, utf8Flag, true);
    view.setUint16(p + 8, 0, true);
    view.setUint16(p + 10, dosTime, true);
    view.setUint16(p + 12, dosDate, true);
    view.setUint32(p + 14, entry.crc, true);
    view.setUint32(p + 18, entry.dataBytes.length, true);
    view.setUint32(p + 22, entry.dataBytes.length, true);
    view.setUint16(p + 26, entry.nameBytes.length, true);
    view.setUint16(p + 28, 0, true);
    p += 30;
    buffer.set(entry.nameBytes, p);
    p += entry.nameBytes.length;
    buffer.set(entry.dataBytes, p);
  }

  let cdCursor = centralDirectoryStart;
  for (const entry of entries) {
    view.setUint32(cdCursor, 0x02014b50, true);
    view.setUint16(cdCursor + 4, 20, true);
    view.setUint16(cdCursor + 6, 20, true);
    view.setUint16(cdCursor + 8, utf8Flag, true);
    view.setUint16(cdCursor + 10, 0, true);
    view.setUint16(cdCursor + 12, dosTime, true);
    view.setUint16(cdCursor + 14, dosDate, true);
    view.setUint32(cdCursor + 16, entry.crc, true);
    view.setUint32(cdCursor + 20, entry.dataBytes.length, true);
    view.setUint32(cdCursor + 24, entry.dataBytes.length, true);
    view.setUint16(cdCursor + 28, entry.nameBytes.length, true);
    view.setUint16(cdCursor + 30, 0, true);
    view.setUint16(cdCursor + 32, 0, true);
    view.setUint16(cdCursor + 34, 0, true);
    view.setUint16(cdCursor + 36, 0, true);
    view.setUint32(cdCursor + 38, 0, true);
    view.setUint32(cdCursor + 42, entry.localHeaderOffset, true);
    cdCursor += 46;
    buffer.set(entry.nameBytes, cdCursor);
    cdCursor += entry.nameBytes.length;
  }

  view.setUint32(cdCursor, 0x06054b50, true);
  view.setUint16(cdCursor + 4, 0, true);
  view.setUint16(cdCursor + 6, 0, true);
  view.setUint16(cdCursor + 8, entries.length, true);
  view.setUint16(cdCursor + 10, entries.length, true);
  view.setUint32(cdCursor + 12, centralDirectorySize, true);
  view.setUint32(cdCursor + 16, centralDirectoryStart, true);
  view.setUint16(cdCursor + 20, 0, true);

  return buffer;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyTextWithFallback(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below handles sandboxed iframe clipboard restrictions
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Clipboard copy failed');
  }
}

export function downloadFullWebsiteCodeText(bundle: WebsiteSourceBundle): string {
  const text = buildFullWebsiteCodeTextFile(bundle);
  const { codeTextFilename } = buildWebsiteSourceFilenames(bundle.generatedAtIso);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, codeTextFilename);
  return codeTextFilename;
}

export function downloadFunctionalWebsiteInstaller(bundle: WebsiteSourceBundle): string {
  const script = buildFunctionalWebsiteInstallerScript(bundle);
  const { installerFilename } = buildWebsiteSourceFilenames(bundle.generatedAtIso);
  const blob = new Blob([script], { type: 'text/javascript;charset=utf-8' });
  triggerBlobDownload(blob, installerFilename);
  return installerFilename;
}

export function downloadFullWebsiteSourceZip(bundle: WebsiteSourceBundle): string {
  const zipBytes = buildFullWebsiteSourceZipUint8Array(bundle);
  const { zipFilename } = buildWebsiteSourceFilenames(bundle.generatedAtIso);
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  triggerBlobDownload(blob, zipFilename);
  return zipFilename;
}

export function downloadSingleSourceFile(file: WebsiteSourceFileEntry): string {
  const baseName = file.path.split('/').pop() || 'website-file.txt';
  if (file.encoding === 'base64') {
    const raw = decodeBase64ToUint8Array(file.content);
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    triggerBlobDownload(blob, baseName);
  } else {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, baseName);
  }
  return baseName;
}
