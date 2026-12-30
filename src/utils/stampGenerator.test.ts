import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PAYMENT_STAMP_ASPECT_RATIO,
  OFFICIAL_STAMP_ASPECT_RATIO,
  formatPaymentStampFields,
  formatStampAmount,
} from './stampGenerator';

test('stamp aspect ratios match measured cropped transparent WebP bounds', () => {
  assert.ok(OFFICIAL_STAMP_ASPECT_RATIO > 0.99 && OFFICIAL_STAMP_ASPECT_RATIO < 1.01);
  assert.ok(PAYMENT_STAMP_ASPECT_RATIO > 1.79 && PAYMENT_STAMP_ASPECT_RATIO < 1.81);
});

test('formatStampAmount formats whole and fractional Birr values cleanly', () => {
  assert.equal(formatStampAmount(undefined), '');
  assert.equal(formatStampAmount(500), '500');
  assert.equal(formatStampAmount(1500), '1,500');
  assert.equal(formatStampAmount(1250.5), '1,250.50');
});

test('formatPaymentStampFields converts ISO payment dates to Ethiopian DD / MM / YY fields', () => {
  const fields = formatPaymentStampFields({
    receiptNumber: 'ALF-REC-2019-0042',
    paymentDate: '2026-11-18',
    amountETB: 1500,
    signatureText: 'Ustaaz Khadiir',
  });
  assert.equal(fields.receiptText, 'ALF-REC-2019-0042');
  assert.match(fields.dayText, /^\d{2}$/);
  assert.match(fields.monthText, /^\d{2}$/);
  assert.equal(fields.yearSuffixText, '19');
  assert.equal(fields.amountText, '1,500');
  assert.equal(fields.signatureText, 'Ustaaz Khadiir');
});

test('formatPaymentStampFields respects explicit Ethiopian date fields when supplied', () => {
  const fields = formatPaymentStampFields({
    receiptNumber: 'ALF-REC-2019-0099',
    ethiopianDay: 5,
    ethiopianMonthNumber: 4,
    ethiopianYear: 2019,
    amountETB: 200,
  });
  assert.equal(fields.dayText, '05');
  assert.equal(fields.monthText, '04');
  assert.equal(fields.yearSuffixText, '19');
  assert.equal(fields.amountText, '200');
});
