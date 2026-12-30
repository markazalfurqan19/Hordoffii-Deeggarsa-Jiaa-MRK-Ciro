import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkSheet } from 'xlsx-js-style';
import { ETHIOPIAN_MONTHS, Member } from '../types';
import { MemberMonthlyTrackRow } from './financeEngine';
import { buildPeriodMatrixWorkbook, buildPledgeMatrixWorkbook } from './excelExport';

const sampleMemberA: Member = {
  id: 'm1',
  memberId: 'ALF-M-001',
  fullName: 'Abebe Bikila',
  phoneNumber: '+251911000001',
  category: 'supporter',
  status: 'active',
  monthlyPledgeETB: 500,
  createdAt: '2025-09-15T10:00:00Z',
  createdBy: 'test-admin',
};

const sampleMemberB: Member = {
  id: 'm2',
  memberId: 'ALF-M-002',
  fullName: 'Fatuma Roba',
  phoneNumber: '+251911000002',
  category: 'merchant',
  status: 'active',
  monthlyPledgeETB: 1000,
  createdAt: '2025-09-15T10:00:00Z',
  createdBy: 'test-admin',
};

function makeTrackRow(
  member: Member,
  statuses: Array<'paid' | 'partial' | 'pending' | 'unpaid_due' | 'upcoming' | 'none'>
): MemberMonthlyTrackRow {
  const baseline = member.monthlyPledgeETB;
  const cells = ETHIOPIAN_MONTHS.map((month, idx) => {
    const status = statuses[idx] ?? 'upcoming';
    const paidETB = status === 'paid' ? baseline : status === 'partial' ? baseline / 2 : 0;
    const pendingETB = status === 'pending' ? baseline : 0;
    const remainingETB = status === 'paid' ? 0 : Math.max(0, baseline - paidETB);
    return {
      month,
      monthIndex: idx,
      expectedETB: baseline,
      paidETB,
      pendingETB,
      remainingETB,
      status,
    };
  });
  const paidMonthsCount = cells.filter((c) => c.status === 'paid').length;
  const partialMonthsCount = cells.filter((c) => c.status === 'partial').length;
  const pendingMonthsCount = cells.filter((c) => c.status === 'pending').length;
  const unpaidDueMonthsCount = cells.filter((c) => c.status === 'unpaid_due').length;
  const paidTotalETB = cells.reduce((s, c) => s + c.paidETB, 0);
  const expectedTotalETB = cells.reduce((s, c) => s + c.expectedETB, 0);
  const pendingTotalETB = cells.reduce((s, c) => s + c.pendingETB, 0);
  const unpaidDueTotalETB = cells
    .filter((c) => c.status === 'unpaid_due')
    .reduce((s, c) => s + c.remainingETB, 0);

  return {
    member,
    pledge: null,
    category: member.category || 'other',
    baselineMonthlyETB: baseline,
    cells,
    expectedTotalETB,
    paidTotalETB,
    pendingTotalETB,
    unpaidDueTotalETB,
    paidMonthsCount,
    partialMonthsCount,
    pendingMonthsCount,
    unpaidDueMonthsCount,
    trackedMonthsCount: 12,
    adherencePct: expectedTotalETB > 0 ? Math.round((paidTotalETB / expectedTotalETB) * 1000) / 10 : 0,
  };
}

test('buildPledgeMatrixWorkbook creates 3 interactive sheets with professional headers, formulas, frozen panes, and bordered semantic cells', () => {
  const row1 = makeTrackRow(sampleMemberA, [
    'paid',
    'partial',
    'pending',
    'unpaid_due',
    'upcoming',
  ]);
  const row2 = makeTrackRow(sampleMemberB, ['paid', 'paid', 'paid', 'paid', 'upcoming']);

  const wb = buildPledgeMatrixWorkbook({
    centerName: 'Markazul-Furqaan',
    ethiopianYear: 2018,
    rows: [row1, row2],
    filterLabel: 'Supporter',
    lang: 'om',
  });

  assert.deepEqual(wb.SheetNames, [
    "Gabatee Ji'aa Matrix",
    'Monthly Summary',
    'Legend & Guide',
  ]);

  const ws = wb.Sheets["Gabatee Ji'aa Matrix"] as WorkSheet & {
    '!views'?: Array<{ state: string; xSplit: number; ySplit: number; topLeftCell: string }>;
  };
  assert.ok(ws['!autofilter']?.ref, 'Expected AutoFilter on matrix sheet');
  assert.ok((ws['!merges']?.length || 0) >= 2, 'Expected merged header banners');
  assert.equal(ws['!views']?.[0]?.state, 'frozen');
  assert.equal(ws['!views']?.[0]?.xSplit, 3);
  assert.equal(ws['!views']?.[0]?.ySplit, 5);
  assert.equal(ws['!views']?.[0]?.topLeftCell, 'D6');

  // Verify Midnight Navy professional header
  assert.equal(ws['A1']?.s?.fill?.fgColor?.rgb, '14243A');
  assert.equal(ws['A1']?.s?.font?.color?.rgb, 'E7D5AC');
  assert.equal(ws['A2']?.s?.fill?.fgColor?.rgb, '203B5B');

  // Verify semantic bordered month cells on Row 6 (index 5): G=paid, H=partial, I=pending, J=unpaid_due
  assert.equal(ws['G6']?.s?.fill?.fgColor?.rgb, 'ECFDF5');
  assert.equal(ws['H6']?.s?.fill?.fgColor?.rgb, 'FFFBEB');
  assert.equal(ws['I6']?.s?.fill?.fgColor?.rgb, 'EFF6FF');
  assert.equal(ws['J6']?.s?.fill?.fgColor?.rgb, 'FFF1F2');

  // All-around borders present on data cells and totals row
  assert.ok(ws['G6']?.s?.border?.top && ws['G6']?.s?.border?.bottom);
  assert.ok(ws['G6']?.s?.border?.left && ws['G6']?.s?.border?.right);
  assert.equal(ws['B8']?.s?.fill?.fgColor?.rgb, 'F3E7CC');
  assert.equal(ws['B8']?.s?.border?.bottom?.style, 'double');

  // Live formulas on row 6 (Paid Mo.=S, Total Paid=U, Adherence %=X) & KPI strip Row 3
  assert.match(String(ws['S6']?.f || ''), /^COUNTIF\(/);
  assert.match(String(ws['U6']?.f || ''), /^SUM\(/);
  assert.match(String(ws['X6']?.f || ''), /^IF\(/);
  assert.match(String(ws['U8']?.f || ''), /^SUM\(/);
  assert.equal(ws['G3']?.f, 'U8');
});

test('buildPeriodMatrixWorkbook creates bordered interactive table with row and column SUM formulas', () => {
  const periods = [
    {
      year: 2018,
      month: ETHIOPIAN_MONTHS[0],
      ordinal: 2018 * 12 + 0,
      label: `${ETHIOPIAN_MONTHS[0]} 2018`,
      shortLabel: 'Ful 18',
    },
    {
      year: 2018,
      month: ETHIOPIAN_MONTHS[1],
      ordinal: 2018 * 12 + 1,
      label: `${ETHIOPIAN_MONTHS[1]} 2018`,
      shortLabel: 'Onk 18',
    },
  ];

  const wb = buildPeriodMatrixWorkbook({
    centerName: 'Markazul-Furqaan',
    rangeLabel: 'Fulbaana 2018 – Onkololeessa 2018 E.C.',
    periods,
    rows: [
      {
        member: sampleMemberA,
        periodAmounts: [
          { label: `2018__${ETHIOPIAN_MONTHS[0]}`, paidETB: 500 },
          { label: `2018__${ETHIOPIAN_MONTHS[1]}`, paidETB: 0 },
        ],
        totalPaidETB: 500,
      },
    ],
    lang: 'en',
  });

  assert.deepEqual(wb.SheetNames, ['Monthly Matrix']);
  const ws = wb.Sheets['Monthly Matrix'];
  assert.ok(ws['!autofilter']?.ref);
  // Row 5 (index 4) columns F (Fulbaana=500), G (Onkololeessa=0), H (Total Paid formula)
  assert.equal(ws['F5']?.s?.fill?.fgColor?.rgb, 'ECFDF5');
  assert.match(String(ws['H5']?.f || ''), /^SUM\(F5:G5\)$/);
  // Totals row 6
  assert.match(String(ws['F6']?.f || ''), /^SUM\(F5:F5\)$/);
  assert.equal(ws['F6']?.s?.border?.bottom?.style, 'double');
});
