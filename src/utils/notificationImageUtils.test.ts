import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ID_CARD_PNG_HEIGHT,
  ID_CARD_PNG_WIDTH,
  ID_CARD_PX_PER_METER,
  buildPaidStampBadgeLines,
  extractPaidMonthNamesFromNotification,
  extractPaymentStampDataFromNotification,
  getNotificationStampKind,
  injectPngPhysicalDimensions,
  isPaidPaymentNotification,
  tokenizeTextWithPaidMonths,
} from './notificationImageUtils';

function createMinimalPngBytes(): Uint8Array {
  // 8-byte PNG signature + 25-byte IHDR chunk + 12-byte IEND chunk
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = new Uint8Array(25);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, 13, false); // IHDR payload length = 13
  ihdr[4] = 0x49; // 'I'
  ihdr[5] = 0x48; // 'H'
  ihdr[6] = 0x44; // 'D'
  ihdr[7] = 0x52; // 'R'
  ihdrView.setUint32(8, ID_CARD_PNG_WIDTH, false);
  ihdrView.setUint32(12, ID_CARD_PNG_HEIGHT, false);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 6; // color type RGBA

  const iend = new Uint8Array([
    0x00, 0x00, 0x00, 0x00,
    0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);

  const out = new Uint8Array(signature.length + ihdr.length + iend.length);
  out.set(signature, 0);
  out.set(ihdr, signature.length);
  out.set(iend, signature.length + ihdr.length);
  return out;
}

function listPngChunkTypes(bytes: Uint8Array): string[] {
  const types: string[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    types.push(type);
    offset += 12 + len;
  }
  return types;
}

test('ID-card PNG pixel and physical metadata dimensions do not exceed CR80 ID card size', () => {
  const widthMm = (ID_CARD_PNG_WIDTH / ID_CARD_PX_PER_METER) * 1000;
  const heightMm = (ID_CARD_PNG_HEIGHT / ID_CARD_PX_PER_METER) * 1000;
  const aspectRatio = ID_CARD_PNG_WIDTH / ID_CARD_PNG_HEIGHT;

  // CR80 ID-1 standard: 85.60mm x 53.98mm (ratio ~1.586)
  assert.ok(widthMm <= 86, `Expected width <= 86mm, got ${widthMm.toFixed(2)}mm`);
  assert.ok(heightMm <= 54.5, `Expected height <= 54.5mm, got ${heightMm.toFixed(2)}mm`);
  assert.ok(Math.abs(aspectRatio - 85.6 / 53.98) < 0.01);
});

test('injectPngPhysicalDimensions inserts a valid 21-byte pHYs chunk after IHDR without duplicating', () => {
  const minimal = createMinimalPngBytes();
  const once = injectPngPhysicalDimensions(minimal);
  assert.deepEqual(listPngChunkTypes(once), ['IHDR', 'pHYs', 'IEND']);

  const physView = new DataView(once.buffer, once.byteOffset + 33, 21);
  assert.equal(physView.getUint32(0, false), 9); // payload length
  assert.equal(physView.getUint32(8, false), ID_CARD_PX_PER_METER);
  assert.equal(physView.getUint32(12, false), ID_CARD_PX_PER_METER);
  assert.equal(once[33 + 16], 1); // meter unit specifier

  // Re-injecting with custom density replaces existing pHYs cleanly
  const twice = injectPngPhysicalDimensions(once, 6500, 6500);
  assert.deepEqual(listPngChunkTypes(twice), ['IHDR', 'pHYs', 'IEND']);
  assert.equal(twice.length, once.length);
  const twiceView = new DataView(twice.buffer, twice.byteOffset + 33, 21);
  assert.equal(twiceView.getUint32(8, false), 6500);
  assert.equal(twiceView.getUint32(12, false), 6500);
});

test('isPaidPaymentNotification identifies paid events and ignores reminders/partial notices', () => {
  assert.equal(isPaidPaymentNotification({ eventType: 'payment_verified' }), true);
  assert.equal(isPaidPaymentNotification({ eventType: 'payment_recorded' }), true);
  assert.equal(isPaidPaymentNotification({ eventType: 'partial_payment' }), false);
  assert.equal(isPaidPaymentNotification({ eventType: 'monthly_reminder' }), false);
  assert.equal(isPaidPaymentNotification({ eventType: 'outstanding_reminder' }), false);
  assert.equal(isPaidPaymentNotification({ eventType: 'pledge_registered' }), false);
});

test('extractPaymentStampDataFromNotification extracts receipt number, amount, and date for auto-fill', () => {
  const verified = extractPaymentStampDataFromNotification({
    eventType: 'payment_verified',
    title: 'Payment Verified: ALF-REC-2019-0042',
    message: 'Abdurrahman Ahmad payment of 1,500.50 ETB for Mudde 2019 has been verified.',
    createdAt: '2026-12-23T08:00:00Z',
  });
  assert.ok(verified);
  assert.equal(verified.receiptNumber, 'ALF-REC-2019-0042');
  assert.equal(verified.amountETB, 1500.5);
  assert.equal(verified.paymentDate, '2026-12-23T08:00:00Z');
  assert.equal(verified.includeDirectorSignature, true);
  assert.ok(verified.opacity && verified.opacity >= 0.9 && verified.opacity <= 1);

  const recorded = extractPaymentStampDataFromNotification({
    eventType: 'payment_recorded',
    title: 'Payment Recorded: REC-2019-0105',
    message: 'Fatuma Ali paid 2000 Birr (Mudde 2019).',
    createdAt: '2026-12-20T10:00:00Z',
  });
  assert.ok(recorded);
  assert.equal(recorded.receiptNumber, 'REC-2019-0105');
  assert.equal(recorded.amountETB, 2000);

  const reminder = extractPaymentStampDataFromNotification({
    eventType: 'monthly_reminder',
    title: 'Monthly Reminder',
    message: 'Please pay 500 ETB before day 20.',
    createdAt: '2026-12-20T10:00:00Z',
  });
  assert.equal(reminder, null);
});

test('extractPaidMonthNamesFromNotification and tokenizeTextWithPaidMonths identify paid months cleanly', () => {
  assert.deepEqual(
    extractPaidMonthNamesFromNotification({
      message: 'Fatuma Ali paid 2000 ETB (Fulbaana, Onkololeessa, Mudde 2019).',
    }),
    ['Fulbaana', 'Onkololeessa', 'Muddee']
  );

  assert.deepEqual(
    extractPaidMonthNamesFromNotification({
      message: 'Payment of 500 ETB verified.',
      ethiopianMonth: 'Amajjii',
    }),
    ['Amajjii']
  );

  assert.deepEqual(tokenizeTextWithPaidMonths('Paid for Fulbaana, Sadaasa 2019.'), [
    { text: 'Paid for ', isMonth: false },
    { text: 'Fulbaana', isMonth: true },
    { text: ', ', isMonth: false },
    { text: 'Sadaasa', isMonth: true },
    { text: ' 2019.', isMonth: false },
  ]);
});

test('getNotificationStampKind assigns paid stamp to paid notices and official seal to all other notices', () => {
  assert.equal(getNotificationStampKind({ eventType: 'payment_verified' }), 'paid_stamp');
  assert.equal(getNotificationStampKind({ eventType: 'payment_recorded' }), 'paid_stamp');
  assert.equal(getNotificationStampKind({ eventType: 'monthly_reminder' }), 'official_seal');
  assert.equal(getNotificationStampKind({ eventType: 'outstanding_reminder' }), 'official_seal');
  assert.equal(getNotificationStampKind({ eventType: 'partial_payment' }), 'official_seal');
  assert.equal(getNotificationStampKind({ eventType: 'pledge_registered' }), 'official_seal');
});

test('buildPaidStampBadgeLines formats unified KAFFALAMEERA · PAID badge lines with clean fallbacks', () => {
  assert.deepEqual(
    buildPaidStampBadgeLines({
      paidStampFill: { receiptNumber: 'ALF-REC-2019-0345', amountETB: 1200 },
      memberCode: 'ALF-M-121',
    }),
    {
      headerLine: 'KAFFALAMEERA · PAID',
      referenceLine: 'REC: ALF-REC-2019-0345',
      statusLine: '1,200 ETB · VERIFIED',
    }
  );

  assert.deepEqual(
    buildPaidStampBadgeLines({
      paidStampFill: {},
      memberCode: 'ALF-M-121',
    }),
    {
      headerLine: 'KAFFALAMEERA · PAID',
      referenceLine: 'ID: ALF-M-121',
      statusLine: 'PAYMENT VERIFIED',
    }
  );
});


