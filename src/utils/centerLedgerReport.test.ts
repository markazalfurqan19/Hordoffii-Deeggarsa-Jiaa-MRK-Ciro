import test from 'node:test';
import assert from 'node:assert/strict';
import type { Contribution, Member, MonthlyPledge } from '../types.ts';
import { computeMonthlyCollectionSummary } from './financeEngine.ts';
import {
  buildCenterFinancialLedgerData,
  buildFilteredMemberContributionCSV,
} from './centerLedgerReport.ts';

const members: Member[] = [
  {
    id: 'm1',
    memberId: 'ALF-M-001',
    fullName: 'Abdurahmaan, Ali',
    phoneNumber: '+251911000111',
    whatsappPhone: '+251911000111',
    telegramUsername: '@abdu_ali',
    monthlyPledgeETB: 500,
    status: 'active',
    category: 'supporter',
    city: 'Chiro',
    notes: '=SUM(A1)',
    createdBy: 'admin',
  },
  {
    id: 'm2',
    memberId: 'ALF-M-002',
    fullName: 'Faaximaa Hasan',
    phoneNumber: '+251922000222',
    monthlyPledgeETB: 300,
    status: 'active',
    category: 'teacher',
    city: 'Chiro',
    createdBy: 'admin',
  },
];

const pledges: MonthlyPledge[] = [
  {
    id: 'p1',
    pledgeReference: 'PLG-001',
    memberId: 'ALF-M-001',
    memberName: 'Abdurahmaan, Ali',
    monthlyAmountETB: 500,
    startMonth: 'Fulbaana',
    startYear: 2019,
    durationType: 'ongoing',
    paymentFrequency: 'monthly',
    preferredPaymentMethod: 'cbe_birr',
    registrationDate: '2026-09-12',
    status: 'active',
    createdBy: 'admin',
  },
];

const contributions: Contribution[] = [
  {
    id: 'c1',
    memberId: 'ALF-M-001',
    memberName: 'Abdurahmaan, Ali',
    receiptNumber: 'ALF-2019-001',
    amountETB: 500,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    paymentMethod: 'cbe_birr',
    transactionReference: 'FT100',
    status: 'verified',
    recordedBy: 'admin',
    paymentDate: '2026-09-15',
  },
  {
    id: 'c2',
    memberId: 'ALF-M-002',
    memberName: 'Faaximaa Hasan',
    receiptNumber: 'ALF-2019-002',
    amountETB: 300,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    paymentMethod: 'telebirr',
    status: 'pending',
    recordedBy: 'admin',
    paymentDate: '2026-09-18',
  },
  {
    id: 'c3',
    memberId: 'ALF-M-002',
    memberName: 'Faaximaa Hasan',
    receiptNumber: 'ALF-2019-003',
    amountETB: 300,
    ethiopianMonth: 'Onkololeessa',
    ethiopianYear: 2019,
    paymentMethod: 'cash',
    status: 'completed',
    recordedBy: 'admin',
    paymentDate: '2026-10-15',
  },
  {
    id: 'c4',
    memberId: 'ALF-M-001',
    memberName: 'Abdurahmaan, Ali',
    receiptNumber: 'ALF-2019-004',
    amountETB: 200,
    ethiopianMonth: 'Onkololeessa',
    ethiopianYear: 2019,
    paymentMethod: 'cash',
    status: 'voided',
    recordedBy: 'admin',
    paymentDate: '2026-10-16',
  },
];

const monthlyRows = ['Fulbaana', 'Onkololeessa'].map((ethiopianMonth) =>
  computeMonthlyCollectionSummary({
    members,
    pledges,
    pledgeHistory: [],
    obligations: [],
    contributions,
    ethiopianYear: 2019,
    ethiopianMonth,
    nowEth: { month: 'Muddee', year: 2019 },
  })
);

test('buildCenterFinancialLedgerData aggregates targets, verified running balance, and method breakdown', () => {
  const data = buildCenterFinancialLedgerData({
    monthlyRows,
    contributions,
    rangeLabel: 'Fulbaana 2019 – Onkololeessa 2019 E.C.',
    lang: 'en',
  });

  assert.equal(data.expectedETB, 1600);
  assert.equal(data.verifiedCollectedETB, 800);
  assert.equal(data.pendingETB, 300);
  assert.equal(data.voidedETB, 200);
  assert.equal(data.remainingETB, 800);
  assert.equal(data.collectionRatePct, 50);
  assert.equal(data.verifiedTxCount, 2);
  assert.equal(data.pendingTxCount, 1);
  assert.equal(data.voidedTxCount, 1);

  assert.deepEqual(
    data.entries.map((e) => e.runningVerifiedBalanceETB),
    [500, 500, 800, 800]
  );
  assert.equal(data.methodBreakdown[0].method, 'cbe_birr');
  assert.equal(data.methodBreakdown[0].verifiedETB, 500);
  assert.equal(data.methodBreakdown[0].sharePct, 62.5);
});

test('buildFilteredMemberContributionCSV outputs UTF-8 BOM, escaped fields, totals row, and accurate contribution stats', () => {
  const csv = buildFilteredMemberContributionCSV({
    members,
    pledges,
    monthlyRows,
    contributions,
    rangeLabel: 'Fulbaana 2019 – Onkololeessa 2019 E.C.',
  });

  assert.ok(csv.startsWith('\uFEFFMemberID,FullName,Gender,Status,Category'));
  const lines = csv.slice(1).split('\n');
  assert.equal(lines.length, 4); // header + 2 members + totals row
  assert.ok(lines[1].includes('"Abdurahmaan, Ali"'));
  assert.ok(lines[1].includes('@abdu_ali'));
  assert.ok(lines[1].includes(',1000,500,0,500,50,1,ALF-2019-001'));
  assert.ok(lines[2].includes(',600,300,300,300,50,2,ALF-2019-003'));
  assert.ok(lines[3].startsWith('TOTAL,2 members'));
  assert.ok(lines[3].includes(',1600,800,300,800,50,3,'));
});
