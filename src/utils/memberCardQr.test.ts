import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberQrFilename,
  generateMemberVerificationQrDataUrl,
  generateMemberVerificationQrPng,
  generateMemberVerificationQrSvg,
} from './memberCardQr';

test('buildMemberQrFilename sanitizes member IDs and maps formats cleanly', () => {
  assert.equal(
    buildMemberQrFilename('ALF-M-042', 2019, 'png'),
    'Al-Furqaan-QR-ALF-M-042-2019-EC.png'
  );
  assert.equal(
    buildMemberQrFilename('ALF M/042!', 2019, 'svg'),
    'Al-Furqaan-QR-ALF-M-042-2019-EC.svg'
  );
  assert.equal(
    buildMemberQrFilename('ALF-M-042', 2019, 'poster'),
    'Al-Furqaan-QR-Poster-ALF-M-042-2019-EC.png'
  );
});

test('generateMemberVerificationQrSvg outputs valid vector SVG markup', async () => {
  const svg = await generateMemberVerificationQrSvg('https://example.org/?verify=test123', {
    errorCorrectionLevel: 'M',
    margin: 2,
  });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('</svg>'));
});

test('generateMemberVerificationQrPng outputs PNG data URL and rejects blank URLs', async () => {
  const pngUrl = await generateMemberVerificationQrPng('https://example.org/?verify=test123', {
    size: 256,
    errorCorrectionLevel: 'H',
  });
  assert.ok(pngUrl.startsWith('data:image/png;base64,'));

  await assert.rejects(() => generateMemberVerificationQrPng('   '));
});

test('generateMemberVerificationQrDataUrl returns inline SVG data URL or empty string when blank', async () => {
  const dataUrl = await generateMemberVerificationQrDataUrl('https://example.org/?verify=abc');
  assert.ok(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.equal(await generateMemberVerificationQrDataUrl(''), '');
});
