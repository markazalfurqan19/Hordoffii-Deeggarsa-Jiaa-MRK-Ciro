import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullWebsiteCodeTextFile,
  buildFullWebsiteSourceZipUint8Array,
  buildFunctionalWebsiteInstallerScript,
  buildWebsiteSourceFilenames,
  computeCrc32,
  decodeBase64ToUint8Array,
  formatSourceByteSize,
  type WebsiteSourceBundle,
} from './websiteSourceExport.ts';

const SAMPLE_PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

const SAMPLE_BUNDLE: WebsiteSourceBundle = {
  appName: 'Al-Furqaan',
  generatedAtIso: '2026-12-15T16:55:00.000Z',
  fileCount: 3,
  totalBytes: 105,
  files: [
    {
      path: 'index.html',
      content: '<!doctype html><html><body>Al-Furqaan</body></html>\n',
      bytes: 51,
      encoding: 'utf8',
    },
    {
      path: 'src/i18n/sample.ts',
      content: "export const MSG = 'Qindaa’ina · السَّلَامُ';\n",
      bytes: 46,
      encoding: 'utf8',
    },
    {
      path: 'public/icon.png',
      content: SAMPLE_PNG_BASE64,
      bytes: 8,
      encoding: 'base64',
    },
  ],
};

test('computeCrc32 matches standard IEEE 802.3 vector', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);
});

test('decodeBase64ToUint8Array decodes binary asset bytes accurately', () => {
  const decoded = decodeBase64ToUint8Array(SAMPLE_PNG_BASE64);
  assert.deepEqual(Array.from(decoded), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test('buildFullWebsiteCodeTextFile includes README, TOC, metadata, and verbatim file contents', () => {
  const output = buildFullWebsiteCodeTextFile(SAMPLE_BUNDLE);
  assert.ok(output.includes('AUTO-GENERATED FUNCTIONAL FULL WEBSITE CODE FILE'));
  assert.ok(output.includes('Total Files  : 4'));
  assert.ok(output.includes('README.md'));
  assert.ok(output.includes('[  2/4] index.html'));
  assert.ok(output.includes('[  3/4] src/i18n/sample.ts'));
  assert.ok(output.includes('[binary asset]'));
  assert.ok(output.includes('<!doctype html><html><body>Al-Furqaan</body></html>'));
  assert.ok(output.includes("export const MSG = 'Qindaa’ina · السَّلَامُ';"));
  assert.ok(output.includes('END OF AUTO-GENERATED FULL WEBSITE CODE FILE'));
});

test('buildFunctionalWebsiteInstallerScript produces a valid self-extracting Node ESM script', () => {
  const script = buildFunctionalWebsiteInstallerScript(SAMPLE_BUNDLE);
  assert.ok(script.startsWith('#!/usr/bin/env node'));
  assert.ok(script.includes("import fs from 'node:fs';"));
  assert.ok(script.includes('"path": "index.html"'));
  assert.ok(script.includes('"encoding": "base64"'));
  assert.ok(script.includes(SAMPLE_PNG_BASE64));
  assert.ok(script.includes('npm install'));
});

test('buildFullWebsiteSourceZipUint8Array generates valid PKZIP archive with binary assets & UTF-8 entries', () => {
  const zip = buildFullWebsiteSourceZipUint8Array(SAMPLE_BUNDLE);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint16(6, true), 0x0800);

  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 4);
  assert.equal(view.getUint16(eocdOffset + 10, true), 4);

  const cdStart = view.getUint32(eocdOffset + 16, true);
  assert.equal(view.getUint32(cdStart, true), 0x02014b50);

  const decoded = new TextDecoder().decode(zip);
  assert.ok(decoded.includes('README.md'));
  assert.ok(decoded.includes('index.html'));
  assert.ok(decoded.includes('src/i18n/sample.ts'));
  assert.ok(decoded.includes('public/icon.png'));
  assert.ok(decoded.includes('Qindaa’ina'));
});

test('buildWebsiteSourceFilenames and formatSourceByteSize format cleanly', () => {
  const names = buildWebsiteSourceFilenames('2026-12-15T10:00:00.000Z');
  assert.equal(names.codeTextFilename, 'al-furqaan-full-website-code-2026-12-15.txt');
  assert.equal(names.zipFilename, 'al-furqaan-functional-website-2026-12-15.zip');
  assert.equal(names.installerFilename, 'al-furqaan-functional-website-2026-12-15.mjs');
  assert.equal(formatSourceByteSize(512), '512 B');
  assert.equal(formatSourceByteSize(2048), '2.0 KB');
  assert.equal(formatSourceByteSize(2 * 1024 * 1024), '2.00 MB');
});
