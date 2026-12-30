import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyCollectionCSV,
  buildMonthlyCollectionCsvFileName,
  escapeMonthlyCsvCell,
} from './monthlyCollectionCsv';
import { ComputedMemberObligation } from './financeEngine';
import { Contribution, Member, MonthlyPledge } from '../types';

function makeMember(overrides: Partial<Member> = {}): Member {
  return {
    id: 'm1',
    memberId: 'ALF-M-001',
    fullName: 'Ahmad Ali',
    phoneNumber: '+251911223344',
    monthlyPledgeETB: 500,
    status: 'active',
    createdBy: 'uid-admin',
    createdAt: '2025-09-11T00:00:00.000Z',
    updatedAt: '2025-09-11T00:00:00.000Z',
    ...overrides,
  };
}

function makeContribution(overrides: Partial<Contribution> = {}): Contribution {
  return {
    id: 'c1',
    receiptNumber: 'ALF-R-0001',
    memberId: 'm1',
    memberName: 'Ahmad Ali',
    amountETB: 300,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    paymentMethod: 'telebirr',
    recordedBy: 'uid-admin',
    status: 'verified',
    createdAt: '2026-09-15T10:00:00.000Z',
    ...overrides,
  };
}

function makeRow(overrides: Partial<ComputedMemberObligation> = {}): ComputedMemberObligation {
  const member = overrides.member || makeMember();
  const pledge: MonthlyPledge | null =
    overrides.pledge === undefined
      ? {
          id: 'p1',
          pledgeReference: 'PLG-2019-001',
          memberId: member.id,
          memberName: member.fullName,
          monthlyAmountETB: 500,
          startYear: 2019,
          startMonth: 'Fulbaana',
          durationType: 'ongoing',
          paymentFrequency: 'monthly',
          preferredPaymentMethod: 'telebirr',
          registrationDate: '2026-09-11',
          status: 'active',
          createdBy: 'uid-admin',
          createdAt: '2026-09-11T00:00:00.000Z',
          updatedAt: '2026-09-11T00:00:00.000Z',
        }
      : overrides.pledge;

  return {
    obligationKey: `${member.id}-2019-Fulbaana`,
    member,
    pledge,
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    expectedAmountETB: 500,
    paidAmountETB: 300,
    pendingAmountETB: 100,
    remainingAmountETB: 100,
    status: 'partially_paid',
    payments: [makeContribution()],
    breakdown: {
      expectedETB: 500,
      paidETB: 300,
      pendingETB: 100,
      remainingETB: 100,
      currentMonthDueETB: 100,
      unpaidCreditETB: 0,
    },
    ...overrides,
  } as ComputedMemberObligation;
}

test('escapeMonthlyCsvCell properly escapes commas, quotes, and newlines', () => {
  assert.equal(escapeMonthlyCsvCell('Simple'), 'Simple');
  assert.equal(escapeMonthlyCsvCell('Ali, Ahmad'), '"Ali, Ahmad"');
  assert.equal(escapeMonthlyCsvCell('Say "Salaam"'), '"Say ""Salaam"""');
  assert.equal(escapeMonthlyCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"');
  assert.equal(escapeMonthlyCsvCell(null), '');
});

test('buildMonthlyCollectionCSV outputs UTF-8 BOM, headers, escaped values, receipt numbers, and total row', () => {
  const row1 = makeRow({
    member: makeMember({ id: 'm1', memberId: 'ALF-M-001', fullName: 'Ali, "Umar" Hasan' }),
    expectedAmountETB: 500,
    paidAmountETB: 300,
    pendingAmountETB: 100,
    remainingAmountETB: 100,
    status: 'partially_paid',
    payments: [
      makeContribution({ receiptNumber: 'ALF-R-0001', status: 'verified' }),
      makeContribution({ id: 'c2', receiptNumber: 'ALF-R-0002', status: 'voided' }),
      makeContribution({ id: 'c3', receiptNumber: 'ALF-R-0003', status: 'pending' }),
    ],
  });
  const row2 = makeRow({
    member: makeMember({
      id: 'm2',
      memberId: 'ALF-M-002',
      fullName: 'Fatuma Bekele',
      phoneNumber: '+251922334455',
    }),
    pledge: null,
    expectedAmountETB: 750.5,
    paidAmountETB: 750.5,
    pendingAmountETB: 0,
    remainingAmountETB: 0,
    status: 'paid',
    payments: [
      makeContribution({ id: 'c4', memberId: 'm2', receiptNumber: 'ALF-R-0004', amountETB: 750.5 }),
    ],
  });

  const csv = buildMonthlyCollectionCSV({
    rows: [row1, row2],
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    statusFilter: 'all',
    lang: 'en',
  });

  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\n');
  assert.equal(lines.length, 4);
  assert.equal(
    lines[0],
    '#,MemberID,FullName,PhoneNumber,PledgeReference,EthiopianMonth,EthiopianYear,ExpectedETB,PaidETB,PendingVerificationETB,RemainingBalanceETB,Status,ReceiptNumbers'
  );
  assert.ok(lines[1].includes('"Ali, ""Umar"" Hasan"'));
  assert.ok(lines[1].includes('ALF-R-0001; ALF-R-0003'));
  assert.ok(!lines[1].includes('ALF-R-0002'));
  assert.equal(lines[3], ',TOTAL,Total (2),,,Fulbaana,2019,1250.5,1050.5,100,100,,');
});

test('buildMonthlyCollectionCSV supports Afaan Oromoo status labels and empty rows', () => {
  const csv = buildMonthlyCollectionCSV({
    rows: [],
    ethiopianMonth: 'Onkololeessa',
    ethiopianYear: 2019,
    statusFilter: 'overdue',
    lang: 'om',
  });

  const lines = csv.slice(1).split('\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], ',TOTAL,Waliigala (0),,,Onkololeessa,2019,0,0,0,0,,');
});

test('buildMonthlyCollectionCsvFileName sanitizes month, status, and optional search query', () => {
  assert.equal(
    buildMonthlyCollectionCsvFileName({
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      statusFilter: 'all',
    }),
    'Al-Furqaan-Monthly-Collection-Fulbaana-2019-EC-all.csv'
  );
  assert.equal(
    buildMonthlyCollectionCsvFileName({
      ethiopianMonth: 'Qaammee / Pagume',
      ethiopianYear: 2019,
      statusFilter: 'partially_paid',
      searchQuery: 'Ahmad Ali!',
    }),
    'Al-Furqaan-Monthly-Collection-Qaammee-Pagume-2019-EC-partially_paid-Ahmad-Ali.csv'
  );
});
