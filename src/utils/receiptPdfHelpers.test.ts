import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceiptFileName,
  buildReceiptQrPayload,
  formatAmountInWordsETB,
  getReceiptStatusPalette,
  parseReceiptQrParam,
} from './receiptPdfHelpers.ts';

test('formatAmountInWordsETB converts whole and fractional Birr values cleanly', () => {
  assert.equal(formatAmountInWordsETB(0), 'Zero Ethiopian Birr Only');
  assert.equal(formatAmountInWordsETB(500), 'Five Hundred Ethiopian Birr Only');
  assert.equal(
    formatAmountInWordsETB(1525),
    'One Thousand Five Hundred Twenty Five Ethiopian Birr Only'
  );
  assert.equal(
    formatAmountInWordsETB(1200.5),
    'One Thousand Two Hundred Ethiopian Birr and Fifty Cents Only'
  );
});

test('buildReceiptFileName sanitizes unsafe filename characters', () => {
  assert.equal(buildReceiptFileName('ALF-REC-2019-0042'), 'ALF-REC-2019-0042.pdf');
  assert.equal(buildReceiptFileName('RCPT / 2026 #12 '), 'RCPT-2026-12.pdf');
});

test('buildReceiptQrPayload embeds verification route and receipt summary', () => {
  const payload = buildReceiptQrPayload(
    {
      receiptNumber: 'ALF-REC-2019-0009',
      memberId: 'ALF-M-004',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      status: 'verified',
      transactionReference: 'FT25112XYZ',
    },
    'https://al-furqaan.org'
  );
  assert.ok(payload.startsWith('https://al-furqaan.org/?verify=portal&rcpt='));
  assert.ok(decodeURIComponent(payload).includes('ALF-REC-2019-0009|ALF-M-004|1000'));
  assert.ok(decodeURIComponent(payload).includes('REF:FT25112XYZ'));
});

test('parseReceiptQrParam decodes receipt QR URLs and rejects invalid values', () => {
  const url = buildReceiptQrPayload(
    {
      receiptNumber: 'ALF-REC-2019-0009',
      memberId: 'ALF-M-004',
      amountETB: 1500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      status: 'verified',
      transactionReference: 'FT998877AA',
    },
    'https://al-furqaan.org'
  );
  assert.deepEqual(parseReceiptQrParam(url), {
    receiptNumber: 'ALF-REC-2019-0009',
    memberId: 'ALF-M-004',
    amountETB: 1500,
    period: 'Sadaasa-2019',
    status: 'verified',
    transactionReference: 'FT998877AA',
  });

  const withoutRef = parseReceiptQrParam('?verify=portal&rcpt=ALF-REC-2019-0010|ALF-M-008|500|Mudde-2019|completed');
  assert.deepEqual(withoutRef, {
    receiptNumber: 'ALF-REC-2019-0010',
    memberId: 'ALF-M-008',
    amountETB: 500,
    period: 'Mudde-2019',
    status: 'completed',
  });

  assert.equal(parseReceiptQrParam(''), null);
  assert.equal(parseReceiptQrParam('?verify=portal'), null);
  assert.equal(parseReceiptQrParam('ALF-REC|only|three'), null);
  assert.equal(parseReceiptQrParam('ALF-REC|M1|not-a-number|Mudde-2019|completed'), null);
});

test('getReceiptStatusPalette returns semantic RGB palettes', () => {
  assert.deepEqual(getReceiptStatusPalette('verified').fg, [4, 120, 87]);
  assert.deepEqual(getReceiptStatusPalette('pending').fg, [180, 83, 9]);
  assert.deepEqual(getReceiptStatusPalette('voided').fg, [190, 18, 60]);
});
