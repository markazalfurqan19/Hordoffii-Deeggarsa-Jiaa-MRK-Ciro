import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyStatementFileName,
  buildMonthlyStatementRefCode,
  computeMonthlyStatementMethodBreakdown,
  computeMonthlyStatementStatusBreakdown,
} from './monthlyFinancialStatementPdf';
import type { Contribution } from '../types';
import type { MonthlyCollectionSummary } from './financeEngine';

test('buildMonthlyStatementFileName and ref code format Ethiopian month and year cleanly', () => {
  assert.equal(
    buildMonthlyStatementFileName('Muddee', 2019),
    'Al-Furqaan-Monthly-Financial-Statement-Muddee-2019-EC.pdf'
  );
  assert.equal(buildMonthlyStatementRefCode('Fulbaana', 2019), 'ALF-MFS-2019-01');
  assert.equal(buildMonthlyStatementRefCode('Muddee', 2019), 'ALF-MFS-2019-04');
});

test('computeMonthlyStatementMethodBreakdown excludes voided payments and calculates % shares', () => {
  const contribs: Contribution[] = [
    {
      id: 'c1',
      memberId: 'M1',
      memberName: 'A',
      receiptNumber: 'R1',
      amountETB: 750,
      ethiopianMonth: 'Mudde',
      ethiopianYear: 2019,
      paymentMethod: 'cbe',
      status: 'verified',
      recordedBy: 'u1',
    },
    {
      id: 'c2',
      memberId: 'M2',
      memberName: 'B',
      receiptNumber: 'R2',
      amountETB: 250,
      ethiopianMonth: 'Mudde',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      status: 'completed',
      recordedBy: 'u1',
    },
    {
      id: 'c3',
      memberId: 'M3',
      memberName: 'C',
      receiptNumber: 'R3',
      amountETB: 9999,
      ethiopianMonth: 'Mudde',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      status: 'voided',
      recordedBy: 'u1',
    },
  ];

  const rows = computeMonthlyStatementMethodBreakdown(contribs, 'en');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].method, 'cbe');
  assert.equal(rows[0].totalETB, 750);
  assert.equal(rows[0].sharePct, 75);
  assert.equal(rows[1].method, 'telebirr');
  assert.equal(rows[1].sharePct, 25);
});

test('computeMonthlyStatementStatusBreakdown aggregates counts and balances across all 5 statuses', () => {
  const summary = {
    expectedMembersCount: 2,
    totalExpectedETB: 2000,
    totalVerifiedCollectedETB: 1000,
    totalPendingVerificationETB: 0,
    totalUnpaidETB: 1000,
    collectionRatePct: 50,
    rows: [
      {
        status: 'paid',
        expectedAmountETB: 1000,
        paidAmountETB: 1000,
        remainingAmountETB: 0,
      },
      {
        status: 'unpaid',
        expectedAmountETB: 1000,
        paidAmountETB: 0,
        remainingAmountETB: 1000,
      },
    ],
  } as unknown as MonthlyCollectionSummary;

  const breakdown = computeMonthlyStatementStatusBreakdown(summary, 'en');
  assert.equal(breakdown.length, 5);
  const paidRow = breakdown.find((r) => r.key === 'paid');
  const unpaidRow = breakdown.find((r) => r.key === 'unpaid');
  assert.equal(paidRow?.count, 1);
  assert.equal(paidRow?.collectedETB, 1000);
  assert.equal(unpaidRow?.count, 1);
  assert.equal(unpaidRow?.remainingETB, 1000);
});
