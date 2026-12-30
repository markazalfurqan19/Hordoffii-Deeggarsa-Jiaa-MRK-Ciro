import test from 'node:test';
import assert from 'node:assert/strict';
import { convertETBToDisplay, ETB_PER_USD, formatMoney } from './currency.ts';
import { checkDuplicateReference, extractBankSmsDetails } from './smsRefExtractor.ts';
import {
  enqueueOfflineContribution,
  flushOfflineSyncQueue,
  loadOfflineSyncQueue,
  StorageLike,
} from './offlineSyncQueue.ts';
import { Contribution } from '../types.ts';
import {
  CBE_PRIMARY_ACCOUNT,
  CBE_PRIMARY_ACCOUNT_NAME,
  buildCbePaymentLink,
  buildCbeShareMessage,
  buildDirectPaymentLinks,
  formatCbeUssdRemark,
  parseCbePaymentLinkParams,
  parseCbeReceiptQrPayload,
  validateCbeFtReference,
  validatePaymentReference,
} from './paymentLink.ts';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

const sampleContribution: Contribution = {
  id: 'c1',
  memberId: 'ALF-M-001',
  memberName: 'Amina Hassan',
  receiptNumber: 'ALF-REC-001',
  amountETB: 1000,
  ethiopianMonth: 'Fulbaana',
  ethiopianYear: 2018,
  paymentMethod: 'bank_transfer',
  paymentDate: '2026-01-10',
  transactionReference: 'FT26010ABCDE',
  notes: '',
  recordedBy: 'staff@alfurqaan.org',
  status: 'completed',
  createdAt: '2026-01-10T10:00:00.000Z',
};

test('FX currency conversion converts ETB to USD at exact 1 USD = 161.60 ETB rate', () => {
  assert.equal(ETB_PER_USD, 161.6);
  assert.equal(convertETBToDisplay(1616, 'USD'), 10);
  assert.equal(convertETBToDisplay(1616, 'ETB'), 1616);
  assert.match(formatMoney(1616, 'USD'), /\$10\.00/);
  assert.equal(formatMoney(1616, 'ETB'), '1,616 ETB');
});

test('SMS Reference ID auto-extractor detects CBE FT code, Telebirr ref, and amount', () => {
  const cbe = extractBankSmsDetails(
    'Dear Customer, your account has been debited with ETB 1,500.00. Ref No FT26049XYZ99 Commercial Bank of Ethiopia.'
  );
  assert.equal(cbe.referenceId, 'FT26049XYZ99');
  assert.equal(cbe.amountETB, 1500);
  assert.equal(cbe.paymentMethod, 'bank_transfer');
  assert.equal(cbe.confidence, 'high');

  const telebirr = extractBankSmsDetails(
    'Telebirr: You have transferred Birr 750.50 successfully. Transaction ID: BHG45K92PL.'
  );
  assert.equal(telebirr.referenceId, 'BHG45K92PL');
  assert.equal(telebirr.amountETB, 750.5);
  assert.equal(telebirr.paymentMethod, 'telebirr');
});

test('Duplicate reference detector blocks ledger and offline queue collisions', () => {
  const ledgerDup = checkDuplicateReference('ft26010abcde', [sampleContribution]);
  assert.equal(ledgerDup.isDuplicate, true);
  assert.equal(ledgerDup.source, 'ledger');
  assert.equal(ledgerDup.matchedReceiptNumber, 'ALF-REC-001');

  const queueDup = checkDuplicateReference(
    'TXN99887766',
    [sampleContribution],
    [{ transactionReference: 'txn99887766', receiptNumber: 'ALF-REC-002', memberName: 'Bilal' }]
  );
  assert.equal(queueDup.isDuplicate, true);
  assert.equal(queueDup.source, 'offline_queue');

  const unique = checkDuplicateReference('FT99999UNIQUE', [sampleContribution]);
  assert.equal(unique.isDuplicate, false);
});

test('Offline Field-Sync Queue persists, prevents duplicates, and auto-flushes cleanly', async () => {
  const storage = createMemoryStorage();

  const dupReceipt = enqueueOfflineContribution(
    {
      memberId: 'ALF-M-002',
      memberName: 'Yusuf Ali',
      receiptNumber: 'ALF-REC-001', // collides with ledger
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      paymentDate: '2026-01-11',
      transactionReference: 'TB12345678',
      notes: '',
      status: 'completed',
    },
    [sampleContribution],
    storage
  );
  assert.equal(dupReceipt.ok, false);
  assert.equal(dupReceipt.reason, 'duplicate_receipt');

  const first = enqueueOfflineContribution(
    {
      memberId: 'ALF-M-002',
      memberName: 'Yusuf Ali',
      receiptNumber: 'ALF-REC-002',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      paymentDate: '2026-01-11',
      transactionReference: 'TB12345678',
      notes: '',
      status: 'completed',
    },
    [sampleContribution],
    storage
  );
  assert.equal(first.ok, true);
  assert.equal(loadOfflineSyncQueue(storage).length, 1);

  const dupTxQueued = enqueueOfflineContribution(
    {
      memberId: 'ALF-M-003',
      memberName: 'Fatima',
      receiptNumber: 'ALF-REC-003',
      amountETB: 600,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      paymentDate: '2026-01-11',
      transactionReference: 'tb12345678', // collides with offline queue
      notes: '',
      status: 'completed',
    },
    [sampleContribution],
    storage
  );
  assert.equal(dupTxQueued.ok, false);
  assert.equal(dupTxQueued.reason, 'duplicate_tx_ref');

  const dispatched: string[] = [];
  const flushed = await flushOfflineSyncQueue({
    existingContributions: [sampleContribution],
    storage,
    dispatchContribution: async (p) => {
      dispatched.push(p.receiptNumber);
    },
  });

  assert.equal(flushed.syncedCount, 1);
  assert.equal(flushed.failedCount, 0);
  assert.deepEqual(dispatched, ['ALF-REC-002']);
  assert.equal(loadOfflineSyncQueue(storage).length, 0);
});

import { computeMembersMonthlyPledgedMatrix } from './financeEngine.ts';
import { Member, MonthlyPledge } from '../types.ts';

test('computeMembersMonthlyPledgedMatrix tracks 12 Ethiopian months, Day-20 grace, partial/pending status, and category totals', () => {
  const m1: Member = {
    id: 'm1',
    fullName: 'Amina Hassan',
    phoneNumber: '+251911000001',
    memberId: 'ALF-M-001',
    monthlyPledgeETB: 1000,
    status: 'monthly',
    category: 'merchant',
    createdBy: 'admin',
  };
  const m2: Member = {
    id: 'm2',
    fullName: 'Bilal Omar',
    phoneNumber: '+251911000002',
    memberId: 'ALF-M-002',
    monthlyPledgeETB: 500,
    status: 'monthly',
    category: 'student',
    createdBy: 'admin',
  };
  const p1: MonthlyPledge = {
    id: 'p1',
    pledgeReference: 'ALF-PLG-0001',
    memberId: 'ALF-M-001',
    memberName: 'Amina Hassan',
    monthlyAmountETB: 1000,
    startMonth: 'Fulbaana',
    startYear: 2018,
    durationType: 'ongoing',
    paymentFrequency: 'monthly',
    registrationDate: '2025-09-12',
    preferredPaymentMethod: 'bank_transfer',
    status: 'active',
    createdBy: 'admin',
    createdAt: '2025-09-12T00:00:00Z',
  };
  const p2: MonthlyPledge = {
    id: 'p2',
    pledgeReference: 'ALF-PLG-0002',
    memberId: 'ALF-M-002',
    memberName: 'Bilal Omar',
    monthlyAmountETB: 500,
    startMonth: 'Fulbaana',
    startYear: 2018,
    durationType: 'ongoing',
    paymentFrequency: 'monthly',
    registrationDate: '2025-09-12',
    preferredPaymentMethod: 'telebirr',
    status: 'active',
    createdBy: 'admin',
    createdAt: '2025-09-12T00:00:00Z',
  };

  const contribs: Contribution[] = [
    { ...sampleContribution, ethiopianMonth: 'Fulbaana', amountETB: 1000, status: 'completed' },
    { ...sampleContribution, id: 'c2', receiptNumber: 'R2', ethiopianMonth: 'Onkololeessa', amountETB: 400, status: 'verified' },
    { ...sampleContribution, id: 'c3', receiptNumber: 'R3', memberId: 'ALF-M-002', memberName: 'Bilal Omar', ethiopianMonth: 'Fulbaana', amountETB: 500, status: 'pending' },
  ];

  // Current month Sadaasa Day 25 (> Day 20 => Sadaasa is due, Taahsaa/Muddee+ upcoming)
  const matrix = computeMembersMonthlyPledgedMatrix({
    members: [m1, m2],
    pledges: [p1, p2],
    pledgeHistory: [],
    contributions: contribs,
    ethiopianYear: 2018,
    nowEth: { month: 'Sadaasa', year: 2018, day: 25, monthNumber: 3 },
  });

  assert.equal(matrix.rows.length, 2);
  const r1 = matrix.rows.find((r) => r.member.memberId === 'ALF-M-001')!;
  const r2 = matrix.rows.find((r) => r.member.memberId === 'ALF-M-002')!;

  assert.equal(r1.category, 'merchant');
  assert.equal(r1.cells[0].status, 'paid'); // Fulbaana
  assert.equal(r1.cells[1].status, 'partial'); // Onkololeessa
  assert.equal(r1.cells[2].status, 'unpaid_due'); // Sadaasa Day 25
  assert.equal(r1.cells[3].status, 'upcoming'); // Muddee
  assert.equal(r1.paidTotalETB, 1400);

  assert.equal(r2.category, 'student');
  assert.equal(r2.cells[0].status, 'pending');
  assert.equal(matrix.columnTotals[0].paidCount, 1);
});

test('CBE *889# payment link builder & URL parser round-trip checkout metadata', () => {
  const link = buildCbePaymentLink({
    origin: 'https://alfurqan.org/',
    memberId: 'ALF-M-014',
    memberName: 'Abdi Ahmed',
    amountETB: 1500,
    orderId: 'ORD-902',
    month: 'Sadaasa',
    year: 2018,
  });

  const url = new URL(link);
  assert.equal(url.searchParams.get('pay'), '1');
  assert.equal(url.searchParams.get('orderId'), 'ORD-902');
  assert.equal(url.searchParams.get('memberId'), 'ALF-M-014');

  const parsed = parseCbePaymentLinkParams(url.search);
  assert.ok(parsed);
  assert.equal(parsed?.orderId, 'ORD-902');
  assert.equal(parsed?.memberId, 'ALF-M-014');
  assert.equal(parsed?.memberName, 'Abdi Ahmed');
  assert.equal(parsed?.amountETB, 1500);
  assert.equal(parsed?.month, 'Sadaasa');
  assert.equal(parsed?.year, 2018);

  assert.equal(parseCbePaymentLinkParams('?verify=abc'), null);
  assert.equal(CBE_PRIMARY_ACCOUNT, '1000642788314');
  assert.equal(CBE_PRIMARY_ACCOUNT_NAME, 'Markazul Furqan Ye Hifzcenter');
});

test('CBE FT reference validator & USSD remark formatter handle valid and invalid codes', () => {
  assert.equal(validateCbeFtReference('  ft25112k9x8b ').valid, true);
  assert.equal(validateCbeFtReference('  ft25112k9x8b ').normalized, 'FT25112K9X8B');
  assert.equal(validateCbeFtReference('').errorReason, 'empty');
  assert.equal(validateCbeFtReference('FT12').errorReason, 'too_short');
  assert.equal(validateCbeFtReference('TX99887766').errorReason, 'invalid_prefix');

  assert.equal(
    formatCbeUssdRemark({ orderId: 'ORD-101', memberName: 'Fatima Ali' }),
    'ORD-101 - Fatima Ali'
  );
  assert.equal(
    formatCbeUssdRemark({ memberId: 'ALF-M-009', memberName: 'Yusuf Omar' }),
    'ALF-M-009 - Yusuf Omar'
  );
});

test('parseCbeReceiptQrPayload parses official CBE receipt URLs, Telebirr receipt URLs, JSON, and raw text', () => {
  const cbeUrl = parseCbeReceiptQrPayload('https://apps.cbe.com.et:100/?id=FT25112K9X8B1000642788314');
  assert.equal(cbeUrl.valid, true);
  assert.equal(cbeUrl.channel, 'cbe');
  assert.equal(cbeUrl.referenceId, 'FT25112K9X8B1000642788314');
  assert.equal(cbeUrl.receiptUrl, 'https://apps.cbe.com.et:100/?id=FT25112K9X8B1000642788314');

  const telebirrUrl = parseCbeReceiptQrPayload('https://transactioninfo.ethiotelecom.et/receipt/BHG45K92PL');
  assert.equal(telebirrUrl.valid, true);
  assert.equal(telebirrUrl.channel, 'telebirr');
  assert.equal(telebirrUrl.referenceId, 'BHG45K92PL');

  const jsonQr = parseCbeReceiptQrPayload(
    JSON.stringify({ reference: 'FT24901AB12CD', amount: 1500, payerName: 'Hassen Yusuf' })
  );
  assert.equal(jsonQr.valid, true);
  assert.equal(jsonQr.channel, 'cbe');
  assert.equal(jsonQr.referenceId, 'FT24901AB12CD');
  assert.equal(jsonQr.amountETB, 1500);
  assert.equal(jsonQr.payerName, 'Hassen Yusuf');

  assert.equal(validatePaymentReference('BHG45K92PL', 'telebirr').valid, true);
});

test('buildDirectPaymentLinks returns direct USSD and checkout links for CBE (*889#) and telebirr -> CBE (*127# / SuperApp)', () => {
  const links = buildDirectPaymentLinks({
    origin: 'https://alfurqan.org/',
    centerSettings: {
      centerName: 'Al-Furqaan Center',
      phone: '+251991272425',
      bankAccountDetails: 'CBE: 1000642788314 | Telebirr: +251 935 097 339',
    },
    amountETB: 1000,
    orderId: 'ORD-77',
  });

  assert.equal(links.cbe.accountNumber, CBE_PRIMARY_ACCOUNT);
  assert.equal(links.cbe.accountName, CBE_PRIMARY_ACCOUNT_NAME);
  assert.equal(links.cbe.ussdDialUrl, 'tel:*889%23');
  assert.match(links.cbe.websiteUrl, /channel=cbe/);

  assert.equal(links.telebirr.accountNumber, CBE_PRIMARY_ACCOUNT);
  assert.equal(links.telebirr.accountName, CBE_PRIMARY_ACCOUNT_NAME);
  assert.equal(links.telebirr.ussdDialUrl, 'tel:*127%23');
  assert.match(links.telebirr.websiteUrl, /channel=telebirr/);

  const telebirrMsg = buildCbeShareMessage({
    lang: 'en',
    channel: 'telebirr',
    centerName: 'Al-Furqaan Center',
    url: links.telebirr.websiteUrl,
    amountETB: 1000,
    orderId: 'ORD-77',
  });
  assert.match(telebirrMsg, /\*127#/);
  assert.match(telebirrMsg, /Send Money → Transfer to Bank/);
  assert.match(telebirrMsg, /Commercial Bank of Ethiopia \(CBE\)/);
  assert.match(telebirrMsg, /1000642788314/);
  assert.match(telebirrMsg, /telebirr PIN/);
});



