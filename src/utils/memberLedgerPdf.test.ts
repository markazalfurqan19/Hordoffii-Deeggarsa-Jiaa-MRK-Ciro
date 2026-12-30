import test from 'node:test';
import assert from 'node:assert/strict';
import type { Contribution, Member, MonthlyPledge, PledgeHistoryEntry } from '../types.ts';
import {
  buildMemberLedgerPdfFileName,
  buildMemberLedgerSummaryData,
  formatStatementDateRangeLabel,
} from './memberLedgerPdf.ts';

const baseMember: Member = {
  id: 'm1',
  memberId: 'ALF-M-042',
  fullName: 'Abdurahmaan Ahmad',
  phoneNumber: '+251911223344',
  monthlyPledgeETB: 500,
  status: 'active',
  category: 'supporter',
  city: 'Chiro',
  kebele: 'Kebele 01',
  registrationDate: '2025-09-12',
  createdBy: 'admin',
};

const basePledge: MonthlyPledge = {
  id: 'p1',
  pledgeReference: 'PLG-042',
  memberId: 'ALF-M-042',
  memberName: 'Abdurahmaan Ahmad',
  monthlyAmountETB: 500,
  startMonth: 'Fulbaana',
  startYear: 2018,
  durationType: 'ongoing',
  paymentFrequency: 'monthly',
  preferredPaymentMethod: 'cbe_birr',
  registrationDate: '2025-09-12',
  status: 'active',
  createdBy: 'admin',
};

const sampleContributions: Contribution[] = [
  {
    id: 'c1',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    receiptNumber: 'ALF-2019-001',
    amountETB: 500,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    paymentMethod: 'cbe_birr',
    transactionReference: 'FT2019A',
    status: 'verified',
    recordedBy: 'admin',
    paymentDate: '2026-09-15',
  },
  {
    id: 'c2',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    receiptNumber: 'ALF-2019-002',
    amountETB: 250,
    ethiopianMonth: 'Onkololeessa',
    ethiopianYear: 2019,
    paymentMethod: 'telebirr',
    transactionReference: 'TB2019B',
    status: 'pending',
    recordedBy: 'admin',
    paymentDate: '2026-10-16',
  },
  {
    id: 'c3',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    receiptNumber: 'ALF-2019-003',
    amountETB: 500,
    ethiopianMonth: 'Onkololeessa',
    ethiopianYear: 2019,
    paymentMethod: 'cash',
    status: 'voided',
    recordedBy: 'admin',
    paymentDate: '2026-10-17',
  },
  {
    id: 'c4',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    receiptNumber: 'ALF-2019-004',
    amountETB: 500,
    ethiopianMonth: 'Sadaasa',
    ethiopianYear: 2019,
    paymentMethod: 'bank_transfer',
    transactionReference: 'FT2019C',
    status: 'completed',
    recordedBy: 'admin',
    paymentDate: '2026-11-18',
  },
  {
    id: 'c_old',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    receiptNumber: 'ALF-2018-099',
    amountETB: 400,
    ethiopianMonth: 'Hagayya',
    ethiopianYear: 2018,
    paymentMethod: 'cash',
    status: 'verified',
    recordedBy: 'admin',
    paymentDate: '2026-08-20',
  },
  {
    id: 'c_other',
    memberId: 'ALF-M-999',
    memberName: 'Other Member',
    receiptNumber: 'ALF-2019-999',
    amountETB: 900,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    paymentMethod: 'cash',
    status: 'verified',
    recordedBy: 'admin',
    paymentDate: '2026-09-20',
  },
];

const samplePledgeHistory: PledgeHistoryEntry[] = [
  {
    id: 'h1',
    pledgeId: 'p1',
    pledgeReference: 'PLG-042',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    changeType: 'created',
    previousAmountETB: 0,
    newAmountETB: 300,
    newStatus: 'active',
    effectiveMonth: 'Fulbaana',
    effectiveYear: 2018,
    changedBy: 'admin',
    changedByEmail: 'admin@example.com',
    createdAt: '2025-09-12T08:00:00Z',
  },
  {
    id: 'h2',
    pledgeId: 'p1',
    pledgeReference: 'PLG-042',
    memberId: 'ALF-M-042',
    memberName: 'Abdurahmaan Ahmad',
    changeType: 'amended',
    previousAmountETB: 300,
    newAmountETB: 500,
    newStatus: 'active',
    effectiveMonth: 'Fulbaana',
    effectiveYear: 2019,
    changedBy: 'admin',
    changedByEmail: 'admin@example.com',
    createdAt: '2026-09-12T08:00:00Z',
  },
];

test('buildMemberLedgerPdfFileName formats sanitized year and all-time filenames', () => {
  assert.equal(
    buildMemberLedgerPdfFileName({ memberId: 'ALF-M-042', fullName: 'Test' }, 2019, 'year'),
    'Al-Furqaan-Ledger-ALF-M-042-2019-EC.pdf'
  );
  assert.equal(
    buildMemberLedgerPdfFileName({ memberId: ' alf/m 042 ', fullName: 'Test' }, 2019, 'all'),
    'Al-Furqaan-Ledger-ALF-M-042-All-Time.pdf'
  );
});

test('buildMemberLedgerSummaryData computes year totals, running verified balance, and preserves lifetime verified sum', () => {
  const data = buildMemberLedgerSummaryData({
    member: baseMember,
    pledges: [basePledge],
    pledgeHistory: samplePledgeHistory,
    contributions: sampleContributions,
    ethiopianYear: 2019,
    scope: 'year',
    lang: 'en',
    nowEth: { year: 2019, month: 'Muddee', day: 10, monthNumber: 4 },
  });

  assert.equal(data.transactions.length, 4);
  assert.deepEqual(
    data.transactions.map((t) => t.receiptNumber),
    ['ALF-2019-001', 'ALF-2019-002', 'ALF-2019-003', 'ALF-2019-004']
  );
  assert.deepEqual(
    data.transactions.map((t) => t.runningVerifiedBalanceETB),
    [500, 500, 500, 1000]
  );

  assert.equal(data.totals.verifiedETB, 1000);
  assert.equal(data.totals.pendingETB, 250);
  assert.equal(data.totals.voidedOrRejectedETB, 500);
  assert.equal(data.totals.verifiedCount, 2);
  assert.equal(data.totals.pendingCount, 1);
  assert.equal(data.totals.voidedCount, 1);

  assert.equal(data.lifetimeVerifiedETB, 1400);
  assert.equal(data.lifetimePendingETB, 250);
  assert.equal(data.lifetimeTransactionCount, 5);
  assert.equal(data.yearExpectedETB, 6000);
  assert.equal(data.yearVerifiedPaidETB, 1000);
  assert.equal(data.yearRemainingETB, 5000);
  assert.equal(data.paidMonthsCount, 2);
  assert.equal(data.pledgeHistory[0].id, 'h2');
});

test('buildMemberLedgerSummaryData includes prior years in all-time scope in chronological order', () => {
  const data = buildMemberLedgerSummaryData({
    member: baseMember,
    pledges: [basePledge],
    contributions: sampleContributions,
    ethiopianYear: 2019,
    scope: 'all',
    lang: 'om',
    nowEth: { year: 2019, month: 'Muddee', day: 10, monthNumber: 4 },
  });

  assert.equal(data.transactions.length, 5);
  assert.equal(data.transactions[0].receiptNumber, 'ALF-2018-099');
  assert.deepEqual(
    data.transactions.map((t) => t.runningVerifiedBalanceETB),
    [400, 900, 900, 900, 1400]
  );
  assert.equal(data.totals.verifiedETB, 1400);
});

test('buildMemberLedgerSummaryData filters custom date ranges inclusively and computes method breakdown', () => {
  const data = buildMemberLedgerSummaryData({
    member: baseMember,
    pledges: [basePledge],
    contributions: sampleContributions,
    ethiopianYear: 2019,
    scope: 'custom',
    // Intentionally reversed to confirm normalizeCustomBounds orders them cleanly
    startDate: '2026-10-31',
    endDate: '2026-09-01',
    lang: 'en',
    nowEth: { year: 2019, month: 'Muddee', day: 10, monthNumber: 4 },
  });

  assert.equal(data.startDate, '2026-09-01');
  assert.equal(data.endDate, '2026-10-31');
  assert.deepEqual(
    data.transactions.map((t) => t.receiptNumber),
    ['ALF-2019-001', 'ALF-2019-002', 'ALF-2019-003']
  );
  assert.equal(data.totals.verifiedETB, 500);
  assert.equal(data.totals.pendingETB, 250);
  assert.equal(data.totals.voidedOrRejectedETB, 500);
  assert.equal(data.methodBreakdown[0].method, 'cbe_birr');
  assert.equal(data.methodBreakdown[0].verifiedETB, 500);

  assert.equal(
    buildMemberLedgerPdfFileName(
      { memberId: 'ALF-M-042', fullName: 'Test' },
      2019,
      'custom',
      '2026-09-01',
      '2026-10-31'
    ),
    'Al-Furqaan-Statement-ALF-M-042-2026-09-01_to_2026-10-31.pdf'
  );
  assert.equal(
    formatStatementDateRangeLabel('2026-09-01', '2026-10-31', 'en'),
    '2026-09-01 to 2026-10-31'
  );
});
