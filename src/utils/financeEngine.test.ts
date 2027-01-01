import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addETB,
  buildBulkSmsDispatchUrl,
  buildCurrentMonthPendingReminders,
  buildGracePeriodBulkReminders,
  buildMemberNotificationDispatchTargets,
  buildMemberPledgeTimeline,
  buildNotificationDedupeKey,
  buildObligationDocId,
  buildTelegramDispatchUrl,
  buildWhatsAppDispatchUrl,
  computeBankTransferMigrationPlan,
  computeMemberCategoryDistribution,
  computeMemberCodeResequencePlan,
  computeMemberContributionFrequencyDistribution,
  computeMemberHealthSummary,
  computeMemberPastMonthsUnpaidSummary,
  computeMemberPeriodObligation,
  computeMembersMonthlyPledgedMatrix,
  computeMonthlyCollectionSummary,
  computeObligationBreakdown,
  computePaymentDateHeatmap,
  computePledgeAnnualProgress,
  computeRolling12MonthPerformance,
  computeYear12MonthPerformance,
  enumerateEthiopianPeriods,
  evaluateActivelyEngagedMembers,
  findDuplicateMember,
  formatMemberReceiptShareMessage,
  formatMonthlyPaymentReminderMessage,
  generateNextReceiptNumber,
  getDefaultBulkReminderTemplate,
  getHighestMemberCodeSequence,
  getMissingCriticalMemberFields,
  getNextAvailableMemberCode,
  isCurrentMonthPastDay20,
  isElapsedOrCurrentPastDay20Period,
  isMemberEffectivelyActive,
  isPeriodBeforeMemberRegistration,
  isPeriodInRange,
  resolveExpectedAmountForPeriod,
  subtractETB,
  validateContributionPayment,
} from './financeEngine';
import {
  buildFinancialSummaryPDF,
  buildMonthlyCollectionSummaryPDF,
  computeMemberSummaryRows,
} from './pdfGenerator';
import {
  buildSyncedPeriodRangeCSVString,
  buildSyncedPeriodRangeReportModel,
} from './excelExport';
import { parseMembersCSV, revalidateParsedImportRows } from './csvImport';
import {
  ETHIOPIAN_CALENDAR_MONTHS,
  ethiopianToIsoDate,
  formatEthiopianDate,
  getEthiopianMonthDays,
  gregorianToEthiopian,
  isEthiopianLeapYear,
  parseEthiopianDDMMYY,
} from './ethiopianCalendar';
import {
  AL_FURQAAN_BANK_ACCOUNTS,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyPledge,
  PledgeHistoryEntry,
} from '../types';
import { detectNewHighValuePendingPayments } from './desktopNotifications';
import {
  buildIdReportShareMessage,
  buildLinkShareUrls,
  buildMemberRegistrationUrl,
  buildNewMemberRegistrationShareMessage,
  generateRegistrationInviteId,
  parseMemberRegistrationToken,
} from './registrationLink';
import { buildMemberVerificationUrl } from './memberVerification';
import {
  googleUserToProfileUsername,
  identifierToAuthEmail,
  telegramHandleToUsername,
  validateTelegramHandle,
  validateWhatsAppPhone,
  whatsappPhoneToUsername,
} from './authUsername';

const memberA: Member = {
  id: 'ALF-M-001',
  memberId: 'ALF-M-001',
  fullName: 'Abebe Bikila',
  phoneNumber: '+251911223344',
  monthlyPledgeETB: 1000,
  status: 'monthly',
  createdBy: 'uid-1',
};

const memberB: Member = {
  id: 'ALF-M-002',
  memberId: 'ALF-M-002',
  fullName: 'Fatima Ahmed',
  phoneNumber: '0922334455',
  monthlyPledgeETB: 500,
  status: 'monthly',
  createdBy: 'uid-1',
};

const pledgeA: MonthlyPledge = {
  id: 'PLG-1',
  pledgeReference: 'ALF-PLG-0001',
  memberId: 'ALF-M-001',
  memberName: 'Abebe Bikila',
  monthlyAmountETB: 1000,
  startMonth: 'Fulbaana',
  startYear: 2018,
  durationType: 'ongoing',
  paymentFrequency: 'monthly',
  preferredPaymentMethod: 'telebirr',
  registrationDate: '2025-09-12',
  status: 'active',
  createdBy: 'uid-1',
};

const pledgeHistoryA: PledgeHistoryEntry[] = [
  {
    id: 'PH-1',
    pledgeId: 'PLG-1',
    pledgeReference: 'ALF-PLG-0001',
    memberId: 'ALF-M-001',
    memberName: 'Abebe Bikila',
    changeType: 'created',
    previousAmountETB: 0,
    newAmountETB: 500,
    newStatus: 'active',
    effectiveMonth: 'Fulbaana',
    effectiveYear: 2018,
    changedBy: 'uid-1',
    changedByEmail: 'admin@alfurqan.org',
    createdAt: '2025-09-12T08:00:00Z',
  },
  {
    id: 'PH-2',
    pledgeId: 'PLG-1',
    pledgeReference: 'ALF-PLG-0001',
    memberId: 'ALF-M-001',
    memberName: 'Abebe Bikila',
    changeType: 'amended',
    previousAmountETB: 500,
    newAmountETB: 1000,
    previousStatus: 'active',
    newStatus: 'active',
    effectiveMonth: 'Muddee',
    effectiveYear: 2018,
    reason: 'Member increased monthly pledge',
    changedBy: 'uid-1',
    changedByEmail: 'admin@alfurqan.org',
    createdAt: '2025-12-12T08:00:00Z',
  },
];

test('santim integer arithmetic prevents floating-point drift', () => {
  assert.equal(addETB(100.33, 99.67), 200);
  assert.equal(addETB(0.1, 0.2), 0.3);
  assert.equal(subtractETB(500.1, 100.05), 400.05);
});

test('deterministic obligation ID and notification dedupe key', () => {
  assert.equal(buildObligationDocId('ALF-M-001', 2018, 'Fulbaana'), 'OBL-ALF-M-001-2018-01');
  assert.equal(buildObligationDocId('ALF-M-001', 2018, 'Hagayya'), 'OBL-ALF-M-001-2018-12');
  assert.equal(
    buildNotificationDedupeKey('monthly_reminder', 'ALF-M-001', 2018, 'Muddee', 'whatsapp'),
    'monthly_reminder:ALF-M-001:2018-04:whatsapp'
  );
});

test('findDuplicateMember normalizes Ethiopian +251 and 09 phone formats', () => {
  const dupPhone = findDuplicateMember([memberA, memberB], '0911223344', 'ALF-M-999');
  assert.equal(dupPhone?.reason, 'phone');
  assert.equal(dupPhone?.existing.memberId, 'ALF-M-001');

  const dupCode = findDuplicateMember([memberA, memberB], '0999887766', 'alf-m-002');
  assert.equal(dupCode?.reason, 'memberId');
  assert.equal(dupCode?.existing.memberId, 'ALF-M-002');

  const selfEdit = findDuplicateMember([memberA], '0911223344', 'ALF-M-001', 'ALF-M-001');
  assert.equal(selfEdit, null);
});

test('resolveExpectedAmountForPeriod preserves historical pledge amounts before amendment', () => {
  // Prior to Muddee 2018, pledge was 500 ETB
  assert.equal(
    resolveExpectedAmountForPeriod({
      member: memberA,
      pledge: pledgeA,
      pledgeHistory: pledgeHistoryA,
      ethiopianYear: 2018,
      ethiopianMonth: 'Fulbaana',
    }),
    500
  );
  assert.equal(
    resolveExpectedAmountForPeriod({
      member: memberA,
      pledge: pledgeA,
      pledgeHistory: pledgeHistoryA,
      ethiopianYear: 2018,
      ethiopianMonth: 'Sadaasa',
    }),
    500
  );
  // From Muddee 2018 onward, amended pledge is 1000 ETB
  assert.equal(
    resolveExpectedAmountForPeriod({
      member: memberA,
      pledge: pledgeA,
      pledgeHistory: pledgeHistoryA,
      ethiopianYear: 2018,
      ethiopianMonth: 'Muddee',
    }),
    1000
  );
});

test('computeMemberPeriodObligation handles partial, pending, voided, and overdue states', () => {
  const contributions: Contribution[] = [
    {
      id: 'C-1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-001',
      amountETB: 400,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      recordedBy: 'uid-1',
      status: 'verified',
    },
    {
      id: 'C-2',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-002',
      amountETB: 250,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'cash',
      recordedBy: 'uid-1',
      status: 'completed',
    },
    {
      id: 'C-3',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-003',
      amountETB: 350,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'cbe',
      recordedBy: 'uid-1',
      status: 'voided',
    },
  ];

  const ob = computeMemberPeriodObligation({
    member: memberA,
    pledge: pledgeA,
    pledgeHistory: pledgeHistoryA,
    contributions,
    ethiopianYear: 2018,
    ethiopianMonth: 'Muddee',
    nowEth: { month: 'Muddee', year: 2018 },
  });

  assert.equal(ob.expectedAmountETB, 1000);
  assert.equal(ob.paidAmountETB, 650);
  assert.equal(ob.remainingAmountETB, 350);
  assert.equal(ob.status, 'partially_paid');

  // Past unpaid period becomes overdue
  const overdueOb = computeMemberPeriodObligation({
    member: memberA,
    pledge: pledgeA,
    pledgeHistory: pledgeHistoryA,
    contributions: [],
    ethiopianYear: 2018,
    ethiopianMonth: 'Onkololeessa',
    nowEth: { month: 'Muddee', year: 2018 },
  });
  assert.equal(overdueOb.status, 'overdue');
  assert.equal(overdueOb.expectedAmountETB, 500);
});

test('computeMonthlyCollectionSummary excludes pending verification from confirmed collection rate', () => {
  const contributions: Contribution[] = [
    {
      id: 'C-1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-010',
      amountETB: 500,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      recordedBy: 'uid-1',
      status: 'verified',
    },
    {
      id: 'C-2',
      memberId: 'ALF-M-002',
      memberName: 'Fatima Ahmed',
      receiptNumber: 'ALF-REC-011',
      amountETB: 500,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'bank_transfer',
      recordedBy: 'uid-1',
      status: 'pending',
    },
  ];

  const summary = computeMonthlyCollectionSummary({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions,
    ethiopianYear: 2018,
    ethiopianMonth: 'Muddee',
    nowEth: { month: 'Muddee', year: 2018 },
  });

  // Expected: 1000 (Abebe) + 500 (Fatima) = 1500
  // Confirmed Verified: 500 -> Collection rate = 500 / 1500 = 33.3%
  assert.equal(summary.totalExpectedETB, 1500);
  assert.equal(summary.totalVerifiedCollectedETB, 500);
  assert.equal(summary.totalPendingVerificationETB, 500);
  assert.equal(summary.collectionRatePct, 33.3);
  assert.equal(summary.partiallyPaidCount, 1);
  assert.equal(summary.pendingVerificationCount, 1);
});

test('validateContributionPayment prevents invalid amounts, duplicate receipts/txRefs, and overpayments', () => {
  const existing: Contribution[] = [
    {
      id: 'C-1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2018-0001',
      transactionReference: 'TX-998877',
      amountETB: 400,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'telebirr',
      recordedBy: 'uid-1',
      status: 'completed',
    },
  ];

  assert.equal(
    validateContributionPayment({
      amountETB: 0,
      receiptNumber: 'ALF-REC-NEW',
      memberId: 'ALF-M-001',
      ethiopianYear: 2018,
      ethiopianMonth: 'Muddee',
      expectedAmountETB: 1000,
      alreadyPaidOrPendingETB: 400,
      existingContributions: existing,
    }).errorCode,
    'invalid_amount'
  );

  assert.equal(
    validateContributionPayment({
      amountETB: 600,
      receiptNumber: 'ALF-REC-2018-0001',
      memberId: 'ALF-M-001',
      ethiopianYear: 2018,
      ethiopianMonth: 'Muddee',
      expectedAmountETB: 1000,
      alreadyPaidOrPendingETB: 400,
      existingContributions: existing,
    }).errorCode,
    'duplicate_receipt'
  );

  assert.equal(
    validateContributionPayment({
      amountETB: 600,
      receiptNumber: 'ALF-REC-2018-0002',
      transactionReference: 'TX-998877',
      memberId: 'ALF-M-001',
      ethiopianYear: 2018,
      ethiopianMonth: 'Muddee',
      expectedAmountETB: 1000,
      alreadyPaidOrPendingETB: 400,
      existingContributions: existing,
    }).errorCode,
    'duplicate_tx_ref'
  );

  assert.equal(
    validateContributionPayment({
      amountETB: 700,
      receiptNumber: 'ALF-REC-2018-0002',
      memberId: 'ALF-M-001',
      ethiopianYear: 2018,
      ethiopianMonth: 'Muddee',
      expectedAmountETB: 1000,
      alreadyPaidOrPendingETB: 400,
      existingContributions: existing,
      allowAdvanceOrOverpayment: false,
    }).errorCode,
    'exceeds_outstanding'
  );

  const ok = validateContributionPayment({
    amountETB: 600,
    receiptNumber: 'ALF-REC-2018-0002',
    transactionReference: 'TX-998878',
    memberId: 'ALF-M-001',
    ethiopianYear: 2018,
    ethiopianMonth: 'Muddee',
    expectedAmountETB: 1000,
    alreadyPaidOrPendingETB: 400,
    existingContributions: existing,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.remainingBeforePaymentETB, 600);
  assert.equal(ok.remainingAfterPaymentETB, 0);
});

test('getNextAvailableMemberCode continues monotonically from highest issued code and shared sequence while computeMemberCodeResequencePlan compacts gaps on demand', () => {
  const memberGap1: Member = { ...memberB, id: 'doc-70', memberId: 'ALF-M-070', fullName: 'Hassen Ali' };
  const memberGap2: Member = { ...memberB, id: 'doc-72', memberId: 'ALF-M-072', fullName: 'Khadija Omar' };

  assert.equal(getNextAvailableMemberCode([]), 'ALF-M-001');
  assert.equal(getNextAvailableMemberCode([], 85), 'ALF-M-086');
  assert.equal(getNextAvailableMemberCode([memberA, memberB, memberGap1]), 'ALF-M-071');
  assert.equal(
    getNextAvailableMemberCode([memberA, { ...memberB, memberId: 'ALF-M-003' }]),
    'ALF-M-004'
  );
  assert.equal(getNextAvailableMemberCode([memberA, memberB], 85), 'ALF-M-086');
  assert.equal(getHighestMemberCodeSequence([memberA, memberGap2, memberGap1]), 72);

  const plan = computeMemberCodeResequencePlan([memberGap2, memberA, memberGap1, memberB]);
  assert.deepEqual(
    plan.map((p) => `${p.oldCode}->${p.newCode}`),
    ['ALF-M-070->ALF-M-003', 'ALF-M-072->ALF-M-004']
  );

  // Already sequential members produce zero changes
  assert.equal(computeMemberCodeResequencePlan([memberA, memberB]).length, 0);
});

test('parseMembersCSV continues auto-generated member codes sequentially from max(existing, csvExplicit, sharedSequence)', () => {
  const csv = [
    'Full Name,Phone Number,Monthly Pledge,Member ID',
    'Fatima Ahmed,0911223344,500,',
    'Bilal Hassan,0922334455,1000,ALF-M-090',
    'Sumaya Ali,0933445566,750,',
  ].join('\n');

  const rows = parseMembersCSV(csv, [memberA, memberB], true, 85);
  assert.equal(rows.length, 3);
  assert.equal(
    rows.filter((r) => Boolean(r.error)).length,
    0
  );
  assert.deepEqual(
    rows.map((r) => r.memberId),
    ['ALF-M-091', 'ALF-M-090', 'ALF-M-092']
  );
});

test('ethiopianCalendar formats DD/MM/YY with Afaan Oromo & Amharic months and handles leap years accurately', () => {
  // Ethiopian Enkutatash (Fulbaana 1 / መስከረም 1) 2018 E.C. = 2025-09-11
  assert.equal(ethiopianToIsoDate(2018, 1, 1), '2025-09-11');
  assert.equal(formatEthiopianDate('2025-09-11'), '01/01/18');
  assert.equal(
    formatEthiopianDate('2025-09-11', { withMonthName: true }),
    '01/01/18 (Fulbaana / መስከረም)'
  );
  assert.equal(
    formatEthiopianDate('2025-09-11', { withMonthName: true, asciiSafe: true }),
    '01/01/18 (Fulbaana / Meskerem)'
  );

  // Ethiopian leap year 2019 E.C. (2019 % 4 === 3) has 6 days in Qaammee (month 13)
  assert.equal(isEthiopianLeapYear(2019), true);
  assert.equal(isEthiopianLeapYear(2018), false);
  assert.equal(getEthiopianMonthDays(2019, 13), 6);
  assert.equal(getEthiopianMonthDays(2018, 13), 5);
  assert.equal(ETHIOPIAN_CALENDAR_MONTHS[12].oromo, 'Qaammee');
  assert.equal(ETHIOPIAN_CALENDAR_MONTHS[12].amharic, 'ጳጉሜን');

  // Parse DD/MM/YY input back to canonical Gregorian ISO date and verify round-trip
  const parsed = parseEthiopianDDMMYY('09/03/19');
  assert.ok(parsed);
  assert.equal(parsed.day, 9);
  assert.equal(parsed.month, 3);
  assert.equal(parsed.year, 2019);
  assert.equal(parsed.oromoMonth, 'Sadaasa');
  assert.equal(parsed.amharicMonth, 'ኅዳር');

  const iso = ethiopianToIsoDate(parsed.year, parsed.month, parsed.day);
  assert.equal(formatEthiopianDate(iso), '09/03/19');

  // Direct Gregorian Date object conversion matches ISO conversion
  const roundTrip = gregorianToEthiopian(new Date(2026, 10, 18)); // 2026-11-18 local
  assert.equal(roundTrip.year, 2019);
  assert.equal(roundTrip.month, 3);
  assert.equal(roundTrip.day, 9);
});

test('computePledgeAnnualProgress sums confirmed year contributions vs annual expected pledge', () => {
  const contribs: Contribution[] = [
    {
      id: 'c1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'R-1',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'c2',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'R-2',
      amountETB: 2000,
      ethiopianMonth: 'Onkololeessa',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'c3',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'R-3',
      amountETB: 3000,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'cbe',
      recordedBy: 'u1',
      status: 'pending',
    },
    {
      id: 'c4',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'R-4',
      amountETB: 1000,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2019,
      paymentMethod: 'cbe',
      recordedBy: 'u1',
      status: 'voided',
    },
    {
      id: 'c5',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'R-5',
      amountETB: 5000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2018,
      paymentMethod: 'cbe',
      recordedBy: 'u1',
      status: 'verified',
    },
  ];

  // pledgeA = 1000/month => 12,000 annual expected; confirmed 2019 = 1000 + 2000 = 3000 (25%)
  const progress = computePledgeAnnualProgress({
    pledge: pledgeA,
    contributions: contribs,
    ethiopianYear: 2019,
  });

  assert.equal(progress.annualExpectedETB, 12000);
  assert.equal(progress.totalPaidETB, 3000);
  assert.equal(progress.remainingETB, 9000);
  assert.equal(progress.progressPct, 25);
});

test('computeBankTransferMigrationPlan targets only non-bank_transfer valid records', () => {
  const contribs: Contribution[] = [
    {
      id: 'c-cash',
      memberId: 'ALF-M-001',
      memberName: 'Abebe',
      receiptNumber: 'R-1',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'c-bank',
      memberId: 'ALF-M-001',
      memberName: 'Abebe',
      receiptNumber: 'R-2',
      amountETB: 500,
      ethiopianMonth: 'Onkoloolessa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'c-tele',
      memberId: 'ALF-M-002',
      memberName: 'Bekele',
      receiptNumber: 'R-3',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      recordedBy: 'u1',
      status: 'pending',
    },
  ];
  const pledges: MonthlyPledge[] = [
    { ...pledgeA, id: 'plg-1', preferredPaymentMethod: 'telebirr' },
    { ...pledgeA, id: 'plg-2', preferredPaymentMethod: 'bank_transfer' },
    { ...pledgeA, id: 'bad/id', preferredPaymentMethod: 'cash' },
  ];

  const plan = computeBankTransferMigrationPlan(contribs, pledges);
  assert.deepEqual(plan.contributionIds, ['c-cash', 'c-tele']);
  assert.deepEqual(plan.pledgeIds, ['plg-1']);
  assert.equal(plan.totalToUpdate, 3);
});

test('Karoora fixed monthly plan stays identical across all months of the year unless modified and Haftee = Karoora - Raawwii', () => {
  const midYearPledge: MonthlyPledge = {
    ...pledgeA,
    id: 'plg-mid',
    monthlyAmountETB: 750,
    startMonth: 'Sadaasa',
    startYear: 2019,
    durationType: 'ongoing',
    status: 'active',
  };
  const midYearHistory: PledgeHistoryEntry[] = [
    {
      ...pledgeHistoryA[0],
      id: 'ph-mid',
      pledgeId: 'plg-mid',
      newAmountETB: 750,
      effectiveMonth: 'Sadaasa',
      effectiveYear: 2019,
    },
  ];
  const staleObligation = {
    id: 'OBL-ALF-M-001-2019-01',
    memberId: 'ALF-M-001',
    memberName: 'Abebe Bikila',
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    expectedAmountETB: 0,
    paidAmountETB: 0,
    pendingAmountETB: 0,
    remainingAmountETB: 0,
    status: 'unpaid' as const,
    createdBy: 'uid-1',
  };

  for (const month of ['Fulbaana', 'Onkoloolessa', 'Sadaasa', 'Hagayya']) {
    const ob = computeMemberPeriodObligation({
      member: memberA,
      pledge: midYearPledge,
      pledgeHistory: midYearHistory,
      existingObligation: month === 'Fulbaana' ? staleObligation : null,
      contributions: [
        {
          id: 'c-ful',
          memberId: 'ALF-M-001',
          memberName: 'Abebe Bikila',
          receiptNumber: 'R-FUL',
          amountETB: 250,
          ethiopianMonth: 'Fulbaana',
          ethiopianYear: 2019,
          paymentMethod: 'bank_transfer',
          recordedBy: 'uid-1',
          status: 'completed',
        },
      ],
      ethiopianYear: 2019,
      ethiopianMonth: month,
      nowEth: { month: 'Sadaasa', year: 2019 },
    });

    assert.equal(ob.expectedAmountETB, 750);
    if (month === 'Fulbaana') {
      assert.equal(ob.paidAmountETB, 250);
      assert.equal(ob.remainingAmountETB, 500);
    } else {
      assert.equal(ob.paidAmountETB, 0);
      assert.equal(ob.remainingAmountETB, 750);
    }
  }
});

test('Dhaabbataa (legacy inactive) member with monthlyPledgeETB > 0 keeps monthly Karoora across 12 months and computes Haftee = Karoora - Raawwii', () => {
  const dhaabbataaMember: Member = {
    id: 'ALF-M-001',
    memberId: 'ALF-M-001',
    fullName: 'Firaa Maahdii MD',
    phoneNumber: '+251919644471',
    monthlyPledgeETB: 100,
    status: 'inactive',
    createdBy: 'uid-1',
  };

  assert.equal(isMemberEffectivelyActive(dhaabbataaMember), true);
  assert.equal(isMemberEffectivelyActive({ status: 'inactive', monthlyPledgeETB: 0 }), false);
  assert.equal(isMemberEffectivelyActive({ status: 'suspended', monthlyPledgeETB: 100 }), false);

  const paidTenMonths: Contribution[] = ETHIOPIAN_MONTHS.slice(0, 10).map((month, idx) => ({
    id: `c-2019-${idx}`,
    memberId: 'ALF-M-001',
    memberName: 'Firaa Maahdii MD',
    receiptNumber: `REC-2019-${idx + 1}`,
    amountETB: 100,
    ethiopianMonth: month,
    ethiopianYear: 2019,
    paymentMethod: 'bank_transfer',
    recordedBy: 'uid-1',
    status: 'completed',
  }));

  const yearObs = ETHIOPIAN_MONTHS.map((month) =>
    computeMemberPeriodObligation({
      member: dhaabbataaMember,
      pledge: null,
      pledgeHistory: [],
      existingObligation: null,
      contributions: paidTenMonths,
      ethiopianYear: 2019,
      ethiopianMonth: month,
      nowEth: { month: 'Waxabajjii', year: 2019 },
    })
  );

  const yearExpected = addETB(...yearObs.map((o) => o.expectedAmountETB));
  const yearPaid = addETB(...yearObs.map((o) => o.paidAmountETB));
  const yearRemaining = Math.max(0, subtractETB(yearExpected, yearPaid));

  assert.equal(yearExpected, 1200);
  assert.equal(yearPaid, 1000);
  assert.equal(yearRemaining, 200);

  // Suspended member remains 0 expected
  assert.equal(
    resolveExpectedAmountForPeriod({
      member: { ...dhaabbataaMember, status: 'suspended' },
      pledge: null,
      pledgeHistory: [],
      ethiopianYear: 2019,
      ethiopianMonth: 'Fulbaana',
    }),
    0
  );
});

test('computeObligationBreakdown explains zero and non-zero Haftee across all payment states', () => {
  const noPlan = computeObligationBreakdown({ expectedETB: 0, paidETB: 100, pendingETB: 0 });
  assert.equal(noPlan.remainingETB, 0);
  assert.equal(noPlan.reason, 'no_plan_expected');

  const paidFull = computeObligationBreakdown({ expectedETB: 500, paidETB: 500, pendingETB: 0 });
  assert.equal(paidFull.remainingETB, 0);
  assert.equal(paidFull.reason, 'paid_in_full');

  const overpaid = computeObligationBreakdown({ expectedETB: 500, paidETB: 700, pendingETB: 0 });
  assert.equal(overpaid.remainingETB, 0);
  assert.equal(overpaid.overpaidETB, 200);
  assert.equal(overpaid.reason, 'overpaid');

  const coveredByPending = computeObligationBreakdown({
    expectedETB: 1000,
    paidETB: 400,
    pendingETB: 600,
  });
  assert.equal(coveredByPending.remainingETB, 600);
  assert.equal(coveredByPending.projectedRemainingAfterPendingETB, 0);
  assert.equal(coveredByPending.reason, 'covered_by_pending');

  const partialWithPending = computeObligationBreakdown({
    expectedETB: 1000,
    paidETB: 300,
    pendingETB: 200,
  });
  assert.equal(partialWithPending.remainingETB, 700);
  assert.equal(partialWithPending.projectedRemainingAfterPendingETB, 500);
  assert.equal(partialWithPending.reason, 'partially_paid_with_pending');

  const overdue = computeObligationBreakdown({
    expectedETB: 500,
    paidETB: 0,
    pendingETB: 0,
    isPastPeriod: true,
  });
  assert.equal(overdue.remainingETB, 500);
  assert.equal(overdue.reason, 'overdue_unpaid');
});

test('buildMemberPledgeTimeline contrasts initial creation vs amendments and synthesizes baseline when missing', () => {
  const summaries = buildMemberPledgeTimeline({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
  });

  const summaryA = summaries.find((s) => s.memberId === 'ALF-M-001');
  assert.ok(summaryA);
  assert.equal(summaryA.initialAmountETB, 500);
  assert.equal(summaryA.currentAmountETB, 1000);
  assert.equal(summaryA.netChangeETB, 500);
  assert.equal(summaryA.annualImpactETB, 6000);
  assert.equal(summaryA.amendmentCount, 1);
  assert.equal(summaryA.events[0].changeType, 'created');
  assert.equal(summaryA.events[0].isSynthesizedBaseline, false);
  assert.equal(summaryA.events[1].changeType, 'amended');
  assert.equal(summaryA.events[1].deltaETB, 500);

  // memberB has no PledgeHistoryEntry rows, so a baseline 'created' event is synthesized
  const summaryB = summaries.find((s) => s.memberId === 'ALF-M-002');
  assert.ok(summaryB);
  assert.equal(summaryB.initialAmountETB, 500);
  assert.equal(summaryB.currentAmountETB, 500);
  assert.equal(summaryB.netChangeETB, 0);
  assert.equal(summaryB.amendmentCount, 0);
  assert.equal(summaryB.events[0].changeType, 'created');
  assert.equal(summaryB.events[0].isSynthesizedBaseline, true);
});

test('revalidateParsedImportRows validates inline CSV edits and paidMonths updates', () => {
  const edited = revalidateParsedImportRows(
    [
      {
        rowNumber: 2,
        memberId: 'ALF-M-001',
        fullName: 'Abebe Edited',
        phoneNumber: '+251911223344',
        category: 'merchant',
        email: '',
        city: 'Chiro',
        monthlyPledgeETB: 1200,
        status: 'monthly',
        paidMonths: [{ ethiopianMonth: 'Fulbaana', ethiopianYear: 2019, amountETB: 1200 }],
        isUpdate: false,
      },
      {
        rowNumber: 3,
        memberId: 'ALF-M-001',
        fullName: 'Duplicate Row',
        phoneNumber: '+251955667788',
        category: 'other',
        email: '',
        city: '',
        monthlyPledgeETB: 500,
        status: 'monthly',
        paidMonths: [],
        isUpdate: false,
      },
    ],
    [memberA],
    true
  );

  assert.equal(edited[0].isUpdate, true);
  assert.equal(edited[0].error, undefined);
  assert.equal(edited[0].paidMonths.length, 1);
  assert.equal(edited[1].error, 'Duplicate in CSV (ALF-M-001)');

  // Fixing duplicate code in row 2 clears the error
  const fixed = revalidateParsedImportRows(
    [edited[0], { ...edited[1], memberId: 'ALF-M-099' }],
    [memberA],
    true
  );
  assert.equal(fixed[1].error, undefined);
  assert.equal(fixed[1].isUpdate, false);
});

test('computeRolling12MonthPerformance spans Ethiopian year boundaries chronologically and compares expected vs actual verified collections', () => {
  const contributions: Contribution[] = [
    {
      id: 'r1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2018-0010',
      amountETB: 1000,
      ethiopianMonth: 'Muddee',
      ethiopianYear: 2018,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'r2',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2019-0001',
      amountETB: 750,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'r3',
      memberId: 'ALF-M-002',
      memberName: 'Fatima Ahmed',
      receiptNumber: 'ALF-CSV-M-002-2019-03',
      amountETB: 500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'pending',
    },
  ];

  const series = computeRolling12MonthPerformance({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions,
    endYear: 2019,
    endMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(series.length, 12);
  // First month of rolling window ending Sadaasa 2019 is Muddee 2018
  assert.equal(series[0].ethiopianYear, 2018);
  assert.equal(series[0].ethiopianMonth, 'Muddee');
  assert.equal(series[0].expectedETB, 1500);
  assert.equal(series[0].collectedETB, 1000);
  assert.equal(series[0].varianceETB, -500);

  // Fulbaana 2019 (index 9) has 750 verified out of 1500 expected (50%)
  assert.equal(series[9].ethiopianYear, 2019);
  assert.equal(series[9].ethiopianMonth, 'Fulbaana');
  assert.equal(series[9].collectedETB, 750);
  assert.equal(series[9].collectionRatePct, 50);

  // Sadaasa 2019 (index 11) excludes pending 500 from actual verified collections
  assert.equal(series[11].ethiopianYear, 2019);
  assert.equal(series[11].ethiopianMonth, 'Sadaasa');
  assert.equal(series[11].collectedETB, 0);
  assert.equal(series[11].pendingETB, 500);
});

test('generateNextReceiptNumber creates unique sequential ALF-REC receipts for single & batch verification', () => {
  const existing: Pick<Contribution, 'receiptNumber' | 'status'>[] = [
    { receiptNumber: 'ALF-REC-2019-0001', status: 'completed' },
    { receiptNumber: 'ALF-REC-2019-0004', status: 'verified' },
    { receiptNumber: 'ALF-CSV-M-001-2019-03', status: 'pending' },
    { receiptNumber: 'ALF-REC-2018-0099', status: 'completed' },
  ];

  const single = generateNextReceiptNumber({
    ethiopianYear: 2019,
    existingContributions: existing,
  });
  assert.equal(single, 'ALF-REC-2019-0005');

  const reserved = new Set<string>();
  const batch1 = generateNextReceiptNumber({
    ethiopianYear: 2019,
    existingContributions: existing,
    reservedReceipts: reserved,
  });
  const batch2 = generateNextReceiptNumber({
    ethiopianYear: 2019,
    existingContributions: existing,
    reservedReceipts: reserved,
  });
  assert.equal(batch1, 'ALF-REC-2019-0005');
  assert.equal(batch2, 'ALF-REC-2019-0006');
});

test('computeMemberContributionFrequencyDistribution separates consistent on-time members from irregular contributors over 12 months', () => {
  const memberC: Member = {
    ...memberB,
    id: 'ALF-M-003',
    memberId: 'ALF-M-003',
    fullName: 'Usman Yusuf',
    monthlyPledgeETB: 300,
    status: 'monthly',
  };

  // Window ending Sadaasa 2019 includes 12 months starting Muddee 2018
  const consistentContribs: Contribution[] = [
    ...ETHIOPIAN_MONTHS.slice(3, 12).map((m, idx) => ({
      id: `con-2018-${idx}`,
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: `REC-A-18-${idx}`,
      amountETB: 1000,
      ethiopianMonth: m,
      ethiopianYear: 2018,
      paymentMethod: 'bank_transfer' as const,
      recordedBy: 'u1',
      status: 'completed' as const,
    })),
    ...ETHIOPIAN_MONTHS.slice(0, 2).map((m, idx) => ({
      id: `con-2019-${idx}`,
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: `REC-A-19-${idx}`,
      amountETB: 1000,
      ethiopianMonth: m,
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer' as const,
      recordedBy: 'u1',
      status: 'verified' as const,
    })),
    // Member B pays only 3 months out of 12 -> irregular (25%)
    ...ETHIOPIAN_MONTHS.slice(0, 3).map((m, idx) => ({
      id: `irr-2019-${idx}`,
      memberId: 'ALF-M-002',
      memberName: memberB.fullName,
      receiptNumber: `REC-B-19-${idx}`,
      amountETB: 500,
      ethiopianMonth: m,
      ethiopianYear: 2019,
      paymentMethod: 'cash' as const,
      recordedBy: 'u1',
      status: 'completed' as const,
    })),
    // Member C has only a pending payment -> 0 verified paid months -> rare (0%)
    {
      id: 'pend-2019-1',
      memberId: 'ALF-M-003',
      memberName: memberC.fullName,
      receiptNumber: 'REC-C-PEND',
      amountETB: 300,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      recordedBy: 'u1',
      status: 'pending',
    },
  ];

  const dist = computeMemberContributionFrequencyDistribution({
    members: [memberA, memberB, memberC],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: consistentContribs,
    endYear: 2019,
    endMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(dist.windowStartLabel, 'Muddee 2018 E.C.');
  assert.equal(dist.windowEndLabel, 'Sadaasa 2019 E.C.');
  assert.equal(dist.totalEvaluatedMembers, 3);

  const rowA = dist.memberRows.find((r) => r.member.memberId === 'ALF-M-001');
  const rowB = dist.memberRows.find((r) => r.member.memberId === 'ALF-M-002');
  const rowC = dist.memberRows.find((r) => r.member.memberId === 'ALF-M-003');

  assert.equal(rowA?.paidMonthsCount, 11);
  assert.equal(rowA?.tier, 'consistent');
  assert.equal(rowB?.paidMonthsCount, 3);
  assert.equal(rowB?.tier, 'irregular');
  assert.equal(rowC?.paidMonthsCount, 0);
  assert.equal(rowC?.tier, 'rare');

  const consistentBucket = dist.tierBuckets.find((b) => b.tier === 'consistent');
  const irregularBucket = dist.tierBuckets.find((b) => b.tier === 'irregular');
  const rareBucket = dist.tierBuckets.find((b) => b.tier === 'rare');
  assert.equal(consistentBucket?.memberCount, 1);
  assert.equal(irregularBucket?.memberCount, 1);
  assert.equal(rareBucket?.memberCount, 1);
});

test('buildCurrentMonthPendingReminders detects unpaid members, personalizes balance messages, and deduplicates', () => {
  const contribs: Contribution[] = [
    // Member A paid partially (400 out of 1000 -> 600 remaining)
    {
      id: 'part-1',
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: 'ALF-REC-2019-0010',
      amountETB: 400,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    // Member B has zero payments -> 500 remaining
  ];

  // Assume Member A already received a WhatsApp reminder this month
  const existingNotifications = [
    {
      dedupeKey: buildNotificationDedupeKey(
        'monthly_reminder',
        'ALF-M-001',
        2019,
        'Sadaasa',
        'whatsapp'
      ),
    },
  ];

  const plan = buildCurrentMonthPendingReminders({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    notifications: existingNotifications,
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    channel: 'whatsapp',
    centerName: 'Al-Furqaan Center',
    lang: 'en',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(plan.unpaidMembersCount, 2);
  assert.equal(plan.zeroContributionCount, 1);
  assert.equal(plan.partialPaymentCount, 1);
  assert.equal(plan.totalOutstandingETB, 1100);
  assert.equal(plan.alreadyRemindedCount, 1);
  assert.equal(plan.readyToGenerateCount, 1);
  assert.equal(plan.toCreate.length, 1);
  assert.equal(plan.toCreate[0].recipientMemberId, 'ALF-M-002');
  assert.match(plan.toCreate[0].message, /Fatima Ahmed/);
  assert.match(plan.toCreate[0].message, /500 ETB/);
});

test('computePaymentDateHeatmap maps contributions onto 13 Ethiopian months, handles leap years, excludes voided, and finds lowest-activity periods', () => {
  // Fulbaana 1, 2019 E.C. = 2026-09-11; Onkololeessa 5, 2019 E.C. = ethiopianToIsoDate(2019, 2, 5)
  const fulbaana1 = ethiopianToIsoDate(2019, 1, 1);
  const onkololeessa5 = ethiopianToIsoDate(2019, 2, 5);
  const qaammee6 = ethiopianToIsoDate(2019, 13, 6);

  const contribs: Contribution[] = [
    {
      id: 'h-1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2019-0001',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      paymentDate: fulbaana1,
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'h-2',
      memberId: 'ALF-M-002',
      memberName: 'Fatima Ahmed',
      receiptNumber: 'ALF-REC-2019-0002',
      amountETB: 300,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      paymentDate: fulbaana1,
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'h-3',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2019-0003',
      amountETB: 200,
      ethiopianMonth: 'Onkololeessa',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      paymentDate: onkololeessa5,
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'h-4',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      receiptNumber: 'ALF-REC-2019-0004',
      amountETB: 150,
      ethiopianMonth: 'Hagayya',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      paymentDate: qaammee6,
      recordedBy: 'u1',
      status: 'completed',
    },
    // Voided payment should be ignored
    {
      id: 'h-void',
      memberId: 'ALF-M-002',
      memberName: 'Fatima Ahmed',
      receiptNumber: 'ALF-REC-2019-0005',
      amountETB: 999,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      paymentDate: fulbaana1,
      recordedBy: 'u1',
      status: 'voided',
    },
  ];

  const leapHeatmap = computePaymentDateHeatmap({
    contributions: contribs,
    ethiopianYear: 2019,
  });

  assert.equal(leapHeatmap.months.length, 13);
  assert.equal(leapHeatmap.totalDaysInYear, 366);
  assert.equal(leapHeatmap.months[12].daysInMonth, 6);
  assert.equal(leapHeatmap.totalPayments, 4);
  assert.equal(leapHeatmap.totalAmountETB, 1150);
  assert.equal(leapHeatmap.activeDaysCount, 3);
  assert.equal(leapHeatmap.maxDayCount, 2);
  assert.equal(leapHeatmap.maxDayAmountETB, 800);
  assert.equal(leapHeatmap.busiestMonth?.monthName, 'Fulbaana');
  assert.equal(leapHeatmap.busiestMonth?.totalPayments, 2);
  assert.equal(leapHeatmap.months[12].days[5].count, 1);

  // Regular zero-payment months appear first in lowestActivityMonths
  assert.equal(leapHeatmap.lowestActivityMonths.length, 3);
  assert.equal(leapHeatmap.lowestActivityMonths[0].totalPayments, 0);
  assert.equal(leapHeatmap.lowestActivityMonths[0].monthName, 'Sadaasa');

  // Non-leap year 2018 E.C. has 365 days and 5 days in Qaammee
  const nonLeapHeatmap = computePaymentDateHeatmap({
    contributions: contribs,
    ethiopianYear: 2018,
  });
  assert.equal(nonLeapHeatmap.totalDaysInYear, 365);
  assert.equal(nonLeapHeatmap.months[12].daysInMonth, 5);
  assert.equal(nonLeapHeatmap.totalPayments, 0);
});

test('getMissingCriticalMemberFields flags blank or placeholder critical fields and counts complete records accurately', () => {
  const incomplete = getMissingCriticalMemberFields({
    memberId: 'ALF-M-010',
    phoneNumber: ' - ',
    email: '',
    memberAccountEmail: '',
    city: '',
    gender: 'unspecified',
  });
  assert.equal(incomplete.hasMissingCritical, true);
  assert.deepEqual(incomplete.missingFields, ['phoneNumber', 'email', 'city', 'gender']);

  const accountEmailSatisfiesEmail = getMissingCriticalMemberFields({
    memberId: 'ALF-M-011',
    phoneNumber: '+251911002233',
    email: '',
    memberAccountEmail: 'member@gmail.com',
    city: 'Chiro',
    gender: 'male',
  });
  assert.equal(accountEmailSatisfiesEmail.hasMissingCritical, false);
  assert.deepEqual(accountEmailSatisfiesEmail.missingFields, []);
});

test('buildGracePeriodBulkReminders checks grace period threshold, renders template, skips missing phones, and deduplicates across WhatsApp & SMS', () => {
  const noPhoneMember: Member = {
    ...memberB,
    id: 'ALF-M-009',
    memberId: 'ALF-M-009',
    fullName: 'No Phone Donor',
    phoneNumber: ' - ',
    monthlyPledgeETB: 400,
  };

  // Before grace period (day 15 <= gracePeriodDay 20)
  const beforeGrace = buildGracePeriodBulkReminders({
    members: [memberA, memberB, noPhoneMember],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: [],
    notifications: [],
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    currentDay: 15,
    gracePeriodDay: 20,
    channelMode: 'both',
    templateText: getDefaultBulkReminderTemplate('en'),
    centerName: 'Al-Furqaan Center',
    lang: 'en',
    nowEth: { month: 'Sadaasa', year: 2019, day: 15 },
  });

  assert.equal(beforeGrace.isGracePeriodPassed, false);
  assert.equal(beforeGrace.daysRemainingInGrace, 5);
  assert.equal(beforeGrace.daysPastGrace, 0);

  // After grace period (day 22 > 20), with Member A already reminded via whatsapp
  const existingNotifications = [
    {
      dedupeKey: buildNotificationDedupeKey(
        'outstanding_reminder',
        'ALF-M-001',
        2019,
        'Sadaasa',
        'whatsapp'
      ),
    },
  ];

  const afterGrace = buildGracePeriodBulkReminders({
    members: [memberA, memberB, noPhoneMember],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: [],
    notifications: existingNotifications,
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    currentDay: 22,
    gracePeriodDay: 20,
    channelMode: 'both',
    templateText: getDefaultBulkReminderTemplate('en'),
    centerName: 'Al-Furqaan Center',
    lang: 'en',
    nowEth: { month: 'Sadaasa', year: 2019, day: 22 },
  });

  assert.equal(afterGrace.isGracePeriodPassed, true);
  assert.equal(afterGrace.daysPastGrace, 2);
  assert.equal(afterGrace.eligibleMembersCount, 3);
  assert.equal(afterGrace.withPhoneCount, 2);
  assert.equal(afterGrace.missingPhoneCount, 1);
  // Member A needs SMS only (1) + Member B needs WhatsApp & SMS (2) + NoPhone skipped = 3 payloads
  assert.equal(afterGrace.readyToSendCount, 3);
  assert.equal(afterGrace.toCreate.every((n) => n.eventType === 'outstanding_reminder'), true);

  const memberBItem = afterGrace.items.find((i) => i.obligation.member.memberId === 'ALF-M-002');
  assert.ok(memberBItem);
  assert.match(memberBItem.formattedMessage, /Fatima Ahmed/);
  assert.match(memberBItem.formattedMessage, /500 ETB/);
  assert.match(memberBItem.formattedMessage, /Day 20/);
  assert.match(memberBItem.whatsappUrl, /^https:\/\/wa\.me\/251922334455\?text=/);
  assert.match(memberBItem.smsUrl, /^sms:0922334455\?body=/);
});

test('evaluateActivelyEngagedMembers ranks engaged contributors, computes Ethiopian registration dates, and builds certificate serial codes', () => {
  const suspendedMember: Member = {
    ...memberB,
    id: 'ALF-M-008',
    memberId: 'ALF-M-008',
    fullName: 'Suspended User',
    status: 'suspended',
    monthlyPledgeETB: 500,
    registrationDate: '2026-09-12',
  };

  const contribs: Contribution[] = [
    ...['Fulbaana', 'Onkololeessa', 'Sadaasa', 'Muddee'].map((m, i) => ({
      id: `cert-a-${i}`,
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: `ALF-REC-2019-00${i + 1}`,
      amountETB: 1000,
      ethiopianMonth: m,
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer' as const,
      recordedBy: 'u1',
      status: 'completed' as const,
    })),
    // Member B only paid 1 month -> below default threshold of 3 months
    {
      id: 'cert-b-1',
      memberId: 'ALF-M-002',
      memberName: memberB.fullName,
      receiptNumber: 'ALF-REC-2019-0010',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'verified',
    },
    // Suspended member even with 3 months should not be actively engaged
    ...['Fulbaana', 'Onkololeessa', 'Sadaasa'].map((m, i) => ({
      id: `cert-s-${i}`,
      memberId: 'ALF-M-008',
      memberName: suspendedMember.fullName,
      receiptNumber: `ALF-REC-2019-002${i}`,
      amountETB: 500,
      ethiopianMonth: m,
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer' as const,
      recordedBy: 'u1',
      status: 'completed' as const,
    })),
  ];

  const evaluated = evaluateActivelyEngagedMembers({
    members: [
      { ...memberA, registrationDate: '2026-09-11' },
      memberB,
      suspendedMember,
    ],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    ethiopianYear: 2019,
    minPaidMonths: 3,
    nowEth: { month: 'Muddee', year: 2019 },
  });

  assert.equal(evaluated.length, 3);
  assert.equal(evaluated[0].member.memberId, 'ALF-M-001');
  assert.equal(evaluated[0].isActivelyEngaged, true);
  assert.equal(evaluated[0].paidMonthsYearCount, 4);
  assert.equal(evaluated[0].totalContributedYearETB, 4000);
  assert.equal(evaluated[0].certificateCode, 'ALF-CERT-2019-001');
  assert.equal(evaluated[0].registrationDateDisplay, '01/01/19');
  assert.equal(evaluated[0].scheduleLabelOm, "Dhaabbataa Ji'aa");
  assert.equal(evaluated[0].scheduleLabelAm, 'ቋሚ ወርሃዊ');

  const bRecord = evaluated.find((r) => r.member.memberId === 'ALF-M-002');
  assert.equal(bRecord?.isActivelyEngaged, false);
  assert.equal(bRecord?.engagementTier, 'contributor');

  const sRecord = evaluated.find((r) => r.member.memberId === 'ALF-M-008');
  assert.equal(sRecord?.isActivelyEngaged, false);
});

test('computeYear12MonthPerformance orders all 12 Ethiopian months left-to-right (Fulbaana -> Hagayya) and holds baseline monthly Plan steady until amended', () => {
  const m1: Member = {
    ...memberA,
    id: 'ALF-M-101',
    memberId: 'ALF-M-101',
    fullName: 'Donor One',
    monthlyPledgeETB: 10000,
    status: 'monthly',
  };
  const m2: Member = {
    ...memberB,
    id: 'ALF-M-102',
    memberId: 'ALF-M-102',
    fullName: 'Donor Two',
    monthlyPledgeETB: 7000,
    status: 'monthly',
  };

  // Two active pledges in 2019 totaling 17,000 ETB/month initially; Donor Two increases to 9,000 in Ebla 2019 (19,000 ETB/month from Ebla onward)
  const pledges: MonthlyPledge[] = [
    {
      ...pledgeA,
      id: 'PLG-101',
      memberId: 'ALF-M-101',
      memberName: 'Donor One',
      monthlyAmountETB: 10000,
      startMonth: 'Fulbaana',
      startYear: 2019,
      status: 'active',
    },
    {
      ...pledgeA,
      id: 'PLG-102',
      memberId: 'ALF-M-102',
      memberName: 'Donor Two',
      monthlyAmountETB: 9000,
      startMonth: 'Fulbaana',
      startYear: 2019,
      status: 'active',
    },
  ];

  const history: PledgeHistoryEntry[] = [
    {
      ...pledgeHistoryA[0],
      id: 'PH-101',
      pledgeId: 'PLG-101',
      memberId: 'ALF-M-101',
      memberName: 'Donor One',
      changeType: 'created',
      previousAmountETB: 0,
      newAmountETB: 10000,
      effectiveMonth: 'Fulbaana',
      effectiveYear: 2019,
    },
    {
      ...pledgeHistoryA[0],
      id: 'PH-102',
      pledgeId: 'PLG-102',
      memberId: 'ALF-M-102',
      memberName: 'Donor Two',
      changeType: 'created',
      previousAmountETB: 0,
      newAmountETB: 7000,
      effectiveMonth: 'Fulbaana',
      effectiveYear: 2019,
    },
    {
      ...pledgeHistoryA[1],
      id: 'PH-103',
      pledgeId: 'PLG-102',
      memberId: 'ALF-M-102',
      memberName: 'Donor Two',
      changeType: 'amended',
      previousAmountETB: 7000,
      newAmountETB: 9000,
      effectiveMonth: 'Ebla',
      effectiveYear: 2019,
    },
  ];

  const contribs: Contribution[] = [
    {
      id: 'y-ful-1',
      memberId: 'ALF-M-101',
      memberName: 'Donor One',
      receiptNumber: 'ALF-REC-2019-0101',
      amountETB: 10000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'y-ebl-1',
      memberId: 'ALF-M-102',
      memberName: 'Donor Two',
      receiptNumber: 'ALF-REC-2019-0102',
      amountETB: 9000,
      ethiopianMonth: 'Ebla',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
  ];

  const series = computeYear12MonthPerformance({
    members: [m1, m2],
    pledges,
    pledgeHistory: history,
    obligations: [],
    contributions: contribs,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(series.length, 12);
  assert.deepEqual(
    series.map((pt) => pt.ethiopianMonth),
    [...ETHIOPIAN_MONTHS]
  );
  assert.equal(series[0].shortLabel, 'Fulbaana');
  assert.equal(series[11].shortLabel, 'Hagayya');

  // Months Fulbaana (0) through Bitootessa (6) hold steady at 17,000 ETB Plan
  for (let i = 0; i <= 6; i += 1) {
    assert.equal(series[i].expectedETB, 17000);
  }
  // Months Ebla (7) through Hagayya (11) reflect the update to 19,000 ETB Plan
  for (let i = 7; i <= 11; i += 1) {
    assert.equal(series[i].expectedETB, 19000);
  }

  // Actual Raawwii matches verified contributions in respective months
  assert.equal(series[0].collectedETB, 10000);
  assert.equal(series[1].collectedETB, 0);
  assert.equal(series[7].collectedETB, 9000);
  assert.equal(series[11].collectedETB, 0);
});

test('enumerateEthiopianPeriods, isPeriodInRange, and range-scoped frequency distribution handle single, same-year, and cross-year ranges', () => {
  const single = enumerateEthiopianPeriods(2019, 'Sadaasa', 2019, 'Sadaasa');
  assert.equal(single.length, 1);
  assert.equal(single[0].month, 'Sadaasa');
  assert.equal(single[0].year, 2019);

  const crossYear = enumerateEthiopianPeriods(2018, 'Waxabajjii', 2019, 'Onkololeessa');
  assert.deepEqual(
    crossYear.map((p) => `${p.month}-${p.year}`),
    [
      'Waxabajjii-2018',
      'Adoolessa-2018',
      'Hagayya-2018',
      'Fulbaana-2019',
      'Onkololeessa-2019',
    ]
  );

  assert.equal(isPeriodInRange(2018, 'Waxabajjii', 2018, 'Waxabajjii', 2019, 'Onkololeessa'), true);
  assert.equal(isPeriodInRange(2018, 'Hagayya', 2018, 'Waxabajjii', 2019, 'Onkololeessa'), true);
  assert.equal(isPeriodInRange(2019, 'Onkololeessa', 2018, 'Waxabajjii', 2019, 'Onkololeessa'), true);
  assert.equal(isPeriodInRange(2018, 'Caamsaa', 2018, 'Waxabajjii', 2019, 'Onkololeessa'), false);
  assert.equal(isPeriodInRange(2019, 'Sadaasa', 2018, 'Waxabajjii', 2019, 'Onkololeessa'), false);

  const contribs: Contribution[] = [
    {
      id: 'rng-1',
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: 'ALF-REC-2018-0901',
      amountETB: 1000,
      ethiopianMonth: 'Adoolessa',
      ethiopianYear: 2018,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    {
      id: 'rng-2',
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: 'ALF-REC-2019-0902',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
    // Outside selected range (Sadaasa 2019) should not count
    {
      id: 'rng-3',
      memberId: 'ALF-M-002',
      memberName: memberB.fullName,
      receiptNumber: 'ALF-REC-2019-0903',
      amountETB: 500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'completed',
    },
  ];

  const dist = computeMemberContributionFrequencyDistribution({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    startYear: 2018,
    startMonth: 'Waxabajjii',
    endYear: 2019,
    endMonth: 'Onkololeessa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(dist.windowStartLabel, 'Waxabajjii 2018 E.C.');
  assert.equal(dist.windowEndLabel, 'Onkololeessa 2019 E.C.');
  assert.equal(dist.monthBins.length, 6); // 0..5 months
  const rowA = dist.memberRows.find((r) => r.member.memberId === 'ALF-M-001');
  const rowB = dist.memberRows.find((r) => r.member.memberId === 'ALF-M-002');
  assert.equal(rowA?.expectedMonthsCount, 5);
  assert.equal(rowA?.paidMonthsCount, 2);
  assert.equal(rowA?.totalPaid12ETB, 2000);
  assert.equal(rowB?.paidMonthsCount, 0);
});

test('computeMemberHealthSummary accurately classifies active, suspended, and pending members with healthLevel thresholds', () => {
  const memberActivePaid: Member = {
    ...memberA,
    id: 'ALF-M-201',
    memberId: 'ALF-M-201',
    fullName: 'Active Paid',
    monthlyPledgeETB: 500,
    status: 'monthly',
  };
  const memberPendingVerify: Member = {
    ...memberB,
    id: 'ALF-M-202',
    memberId: 'ALF-M-202',
    fullName: 'Pending Verify',
    monthlyPledgeETB: 500,
    status: 'monthly',
  };
  const memberUnpaid: Member = {
    ...memberB,
    id: 'ALF-M-203',
    memberId: 'ALF-M-203',
    fullName: 'Unpaid Active',
    monthlyPledgeETB: 500,
    status: 'monthly',
  };
  const memberSuspended: Member = {
    ...memberB,
    id: 'ALF-M-204',
    memberId: 'ALF-M-204',
    fullName: 'Suspended Member',
    monthlyPledgeETB: 500,
    status: 'suspended',
  };
  const memberZeroInactive: Member = {
    ...memberB,
    id: 'ALF-M-205',
    memberId: 'ALF-M-205',
    fullName: 'Inactive Zero',
    monthlyPledgeETB: 0,
    status: 'inactive',
  };

  const contribs: Contribution[] = [
    {
      id: 'mh-1',
      memberId: 'ALF-M-201',
      memberName: 'Active Paid',
      receiptNumber: 'ALF-REC-2019-1001',
      amountETB: 500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'mh-2',
      memberId: 'ALF-M-202',
      memberName: 'Pending Verify',
      receiptNumber: 'ALF-REC-2019-1002',
      amountETB: 500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'pending',
    },
  ];

  const allMembers = [
    memberActivePaid,
    memberPendingVerify,
    memberUnpaid,
    memberSuspended,
    memberZeroInactive,
  ];

  const monthSummary = computeMonthlyCollectionSummary({
    members: allMembers,
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: contribs,
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  const health = computeMemberHealthSummary({
    members: allMembers,
    monthSummary,
    contributions: contribs,
  });

  assert.equal(health.totalMembers, 5);
  assert.equal(health.activeCount, 3);
  assert.equal(health.suspendedCount, 2); // 40% suspended -> attention
  assert.equal(health.pendingVerificationMembersCount, 1);
  assert.equal(health.unpaidBalanceMembersCount, 1);
  assert.equal(health.pendingCount, 2);
  assert.equal(health.activeRatePct, 60);
  assert.equal(health.suspendedRatePct, 40);
  assert.equal(health.healthLevel, 'attention');

  // Healthy scenario: all active and paid
  const healthyMembers = [memberActivePaid];
  const healthySummary = computeMonthlyCollectionSummary({
    members: healthyMembers,
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: contribs,
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });
  const healthyState = computeMemberHealthSummary({
    members: healthyMembers,
    monthSummary: healthySummary,
    contributions: contribs,
  });
  assert.equal(healthyState.activeCount, 1);
  assert.equal(healthyState.suspendedCount, 0);
  assert.equal(healthyState.pendingCount, 0);
  assert.equal(healthyState.healthLevel, 'healthy');
});

test('computeMemberCategoryDistribution groups members by category with counts, shares, and active pledge totals', () => {
  const members: Member[] = [
    { ...memberA, id: 'c-1', memberId: 'ALF-M-301', category: 'student', monthlyPledgeETB: 200, status: 'monthly' },
    { ...memberA, id: 'c-2', memberId: 'ALF-M-302', category: 'student', monthlyPledgeETB: 300, status: 'monthly' },
    { ...memberA, id: 'c-3', memberId: 'ALF-M-303', category: 'teacher', monthlyPledgeETB: 500, status: 'monthly' },
    { ...memberA, id: 'c-4', memberId: 'ALF-M-304', category: 'supporter', monthlyPledgeETB: 1000, status: 'suspended' },
    { ...memberA, id: 'c-5', memberId: 'ALF-M-305', category: undefined, monthlyPledgeETB: 150, status: 'monthly' },
  ];

  const dist = computeMemberCategoryDistribution(members);
  assert.equal(dist[0].category, 'student');
  assert.equal(dist[0].count, 2);
  assert.equal(dist[0].activeCount, 2);
  assert.equal(dist[0].sharePct, 40);
  assert.equal(dist[0].totalMonthlyPledgeETB, 500);

  const teacherRow = dist.find((d) => d.category === 'teacher');
  assert.equal(teacherRow?.count, 1);
  assert.equal(teacherRow?.sharePct, 20);
  assert.equal(teacherRow?.totalMonthlyPledgeETB, 500);

  const supporterRow = dist.find((d) => d.category === 'supporter');
  assert.equal(supporterRow?.count, 1);
  assert.equal(supporterRow?.activeCount, 0);
  assert.equal(supporterRow?.totalMonthlyPledgeETB, 0);

  const otherRow = dist.find((d) => d.category === 'other');
  assert.equal(otherRow?.count, 1);
  assert.equal(otherRow?.totalMonthlyPledgeETB, 150);

  assert.deepEqual(computeMemberCategoryDistribution([]), []);
});

test('computeMemberPastMonthsUnpaidSummary and computeMemberSummaryRows compute elapsed unpaid months and total unpaid pledge ETB accurately', () => {
  // Reference date: Muddee (month 4) 2019 -> past elapsed months are Fulbaana (1), Onkololeessa (2), Sadaasa (3)
  const nowRef = { month: 'Muddee', year: 2019 };
  const memberActive: Member = {
    ...memberA,
    id: 'p-1',
    memberId: 'ALF-M-401',
    fullName: 'Active Partial',
    monthlyPledgeETB: 500,
    status: 'monthly',
  };
  const memberSuspended: Member = {
    ...memberB,
    id: 'p-2',
    memberId: 'ALF-M-402',
    fullName: 'Suspended User',
    monthlyPledgeETB: 500,
    status: 'suspended',
  };

  const contribs: Contribution[] = [
    // Fulbaana paid in full (500)
    {
      id: 'pu-1',
      memberId: 'ALF-M-401',
      memberName: 'Active Partial',
      receiptNumber: 'ALF-REC-2019-2001',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'completed',
    },
    // Onkololeessa partially paid (200 of 500 -> 300 unpaid)
    {
      id: 'pu-2',
      memberId: 'ALF-M-401',
      memberName: 'Active Partial',
      receiptNumber: 'ALF-REC-2019-2002',
      amountETB: 200,
      ethiopianMonth: 'Onkololeessa',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
    // Sadaasa unpaid (0 of 500 -> 500 unpaid)
    // Muddee unpaid, but Muddee is current month so NOT counted in past elapsed unpaid!
  ];

  const pastSummary = computeMemberPastMonthsUnpaidSummary({
    member: memberActive,
    monthAmounts: { Fulbaana: 500, Onkololeessa: 200 },
    ethiopianYear: 2019,
    nowEth: nowRef,
  });

  assert.equal(pastSummary.pastElapsedMonthsCount, 3);
  assert.equal(pastSummary.missedPastMonthsCount, 2);
  assert.equal(pastSummary.missedPastPledgeTotalETB, 800);
  assert.deepEqual(pastSummary.missedPastMonthNames, ['Onkololeessa', 'Sadaasa']);

  const rows = computeMemberSummaryRows([memberActive, memberSuspended], contribs, 2019, nowRef);
  const activeRow = rows.find((r) => r.memberId === 'ALF-M-401');
  const suspendedRow = rows.find((r) => r.memberId === 'ALF-M-402');

  assert.equal(activeRow?.pastElapsedMonthsCount, 3);
  assert.equal(activeRow?.missedPastMonthsCount, 2);
  assert.equal(activeRow?.missedPastPledgeTotalETB, 800);

  // Suspended member has 0 expected pledge -> 0 missed past months and 0 missed past ETB
  assert.equal(suspendedRow?.missedPastMonthsCount, 0);
  assert.equal(suspendedRow?.missedPastPledgeTotalETB, 0);
});

test('buildSyncedPeriodRangeReportModel and buildSyncedPeriodRangeCSVString synchronize period summary, member matrix, and ledger across date ranges and filters', () => {
  const contribs: Contribution[] = [
    {
      id: 'sr-1',
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: 'ALF-REC-2019-3001',
      amountETB: 1000,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'bank_transfer',
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'sr-2',
      memberId: 'ALF-M-002',
      memberName: memberB.fullName,
      receiptNumber: 'ALF-REC-2019-3002',
      amountETB: 250,
      ethiopianMonth: 'Onkololeessa',
      ethiopianYear: 2019,
      paymentMethod: 'telebirr',
      recordedBy: 'u1',
      status: 'completed',
    },
    // Outside selected 2-month range (Sadaasa) -> must be excluded
    {
      id: 'sr-3',
      memberId: 'ALF-M-001',
      memberName: memberA.fullName,
      receiptNumber: 'ALF-REC-2019-3003',
      amountETB: 1000,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'completed',
    },
  ];

  const periods = enumerateEthiopianPeriods(2019, 'Fulbaana', 2019, 'Onkololeessa');
  const fullModel = buildSyncedPeriodRangeReportModel({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    rangePeriods: periods,
    ethiopianYear: 2019,
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'en',
    nowEth: { month: 'Muddee', year: 2019 },
  });

  assert.equal(fullModel.periods.length, 2);
  assert.equal(fullModel.totals.memberCount, 2);
  assert.equal(fullModel.totals.periodCount, 2);
  assert.equal(fullModel.totals.ledgerCount, 2);
  // Expected: memberA (1000 * 2) + memberB (500 * 2) = 3000 ETB; Verified: 1000 + 250 = 1250 ETB
  assert.equal(fullModel.totals.expectedETB, 3000);
  assert.equal(fullModel.totals.collectedETB, 1250);
  assert.equal(fullModel.totals.remainingETB, 1750);
  assert.equal(fullModel.periodComparisonTable.totalsRow?.[4], 3000);
  assert.equal(fullModel.periodComparisonTable.totalsRow?.[5], 1250);
  assert.equal(fullModel.memberContributionsTable.totalsRow?.[18], 1250);
  assert.equal(fullModel.paymentsLedgerTable.totalsRow?.[7], 1250);

  // Filtered CSV respects searchFilter cleanly across all 3 synced sections
  const filteredCsv = buildSyncedPeriodRangeCSVString({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    rangePeriods: periods,
    searchFilter: 'Fatima',
    ethiopianYear: 2019,
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'en',
    nowEth: { month: 'Muddee', year: 2019 },
  });

  assert.match(filteredCsv, /Fatima Ahmed/);
  assert.doesNotMatch(filteredCsv, /Abebe Bikila/);
  assert.match(filteredCsv, /\[SECTION 1\] PERIOD COMPARISON SUMMARY/);
  assert.match(filteredCsv, /\[SECTION 2\] MEMBER CONTRIBUTIONS MATRIX/);
  assert.match(filteredCsv, /\[SECTION 3\] PAYMENTS LEDGER/);
});

test('AL_FURQAAN_BANK_ACCOUNTS exposes all 6 official center bank accounts with exact account numbers', () => {
  assert.equal(AL_FURQAAN_BANK_ACCOUNTS.length, 6);
  assert.deepEqual(
    AL_FURQAAN_BANK_ACCOUNTS.map((a) => ({
      bank: a.bankShortName,
      account: a.accountNumber,
      name: a.accountName ?? null,
    })),
    [
      { bank: 'CBE', account: '1000642788314', name: 'Markazul Furqan Ye Hifzcenter' },
      { bank: 'Hijraa', account: '1007912350001', name: 'Hifzii Quran Al Fur' },
      { bank: 'Awash', account: '014251493991800', name: 'Hifzii Quran Al' },
      { bank: 'CBO', account: '1000093683677', name: 'Wirt.Hif.Qur.Al Fur.' },
      { bank: 'Siinqee Baank', account: '1079490491918', name: null },
      { bank: 'Rammis', account: '1010000319901', name: 'Markazul Furqaan Hifz Center' },
    ]
  );
});

test('Day 20-30 payment window activates on Day 20 and produces exact Oromo reminder wording', () => {
  const expectedExact =
    "Assalaamu Alaykum Kadiir Bakar (ALF-M-097), Guyyaan Kaffaltii Deeggarsa ji'aa Al-furqaan (Guyyaa 20 Haga 30) Waan Ga'eef, Deeggarsa Giddu-gala Hifzii Qur'aanaa Al-Furqaan kan ji'a Sadaasa 2019 E.C. Waadaa ji'aa 300 ETB akka kaffaltan kabajaan isin yaadachiisna. Jazaakumullaahu Khayran.";

  const directMsg = formatMonthlyPaymentReminderMessage({
    lang: 'om',
    fullName: 'Kadiir Bakar',
    memberId: 'ALF-M-097',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    ethiopianMonth: 'Sadaasa',
    ethiopianYear: 2019,
    amountETBFormatted: '300 ETB',
    paymentDay: 20,
  });
  assert.equal(directMsg, expectedExact);

  const memberKadiir: Member = {
    id: 'kadiir-97',
    memberId: 'ALF-M-097',
    fullName: 'Kadiir Bakar',
    phoneNumber: '+251911223344',
    monthlyPledgeETB: 300,
    status: 'monthly',
    createdBy: 'u1',
  };

  const day20Plan = buildGracePeriodBulkReminders({
    members: [memberKadiir],
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: [],
    notifications: [],
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    currentDay: 20,
    gracePeriodDay: 20,
    channelMode: 'whatsapp',
    templateText: getDefaultBulkReminderTemplate('om'),
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'om',
    nowEth: { month: 'Sadaasa', year: 2019, day: 20 },
  });

  assert.equal(day20Plan.isGracePeriodPassed, true);
  assert.equal(day20Plan.isWithinPaymentWindow, true);
  assert.equal(day20Plan.items.length, 1);
  assert.equal(day20Plan.items[0].formattedMessage, expectedExact);

  const pendingPlan = buildCurrentMonthPendingReminders({
    members: [memberKadiir],
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: [],
    notifications: [],
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    channel: 'whatsapp',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'om',
    paymentDay: 20,
    nowEth: { month: 'Sadaasa', year: 2019 },
  });
  assert.equal(pendingPlan.toCreate.length, 1);
  assert.equal(pendingPlan.toCreate[0].message, expectedExact);
});

test('computeRolling12MonthPerformance populates 12-month member status counts and Telegram dispatch URLs', () => {
  const memberPaid: Member = {
    id: 'm1',
    memberId: 'ALF-M-001',
    fullName: 'Abebe Bikila',
    phoneNumber: '+251911000001',
    monthlyPledgeETB: 500,
    status: 'monthly',
    registrationDate: '2025-09-01',
    createdBy: 'u1',
  };
  const memberPartial: Member = {
    id: 'm2',
    memberId: 'ALF-M-002',
    fullName: 'Fatima Ahmed',
    phoneNumber: '+251911000002',
    monthlyPledgeETB: 400,
    status: 'monthly',
    registrationDate: '2025-09-01',
    createdBy: 'u1',
  };
  const memberPending: Member = {
    id: 'm3',
    memberId: 'ALF-M-003',
    fullName: 'Usman Ali',
    phoneNumber: '+251911000003',
    monthlyPledgeETB: 300,
    status: 'monthly',
    registrationDate: '2025-09-01',
    createdBy: 'u1',
  };
  const memberUnpaid: Member = {
    id: 'm4',
    memberId: 'ALF-M-004',
    fullName: 'Hawa Kedir',
    phoneNumber: '+251911000004',
    monthlyPledgeETB: 200,
    status: 'monthly',
    registrationDate: '2025-09-01',
    createdBy: 'u1',
  };

  const contribs: Contribution[] = [
    {
      id: 'c1',
      memberId: 'ALF-M-001',
      memberName: 'Abebe Bikila',
      amountETB: 500,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentDate: '2026-11-20',
      paymentMethod: 'bank_transfer',
      receiptNumber: 'ALF-REC-2019-0001',
      status: 'completed',
      recordedBy: 'u1',
    },
    {
      id: 'c2',
      memberId: 'ALF-M-002',
      memberName: 'Fatima Ahmed',
      amountETB: 150,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentDate: '2026-11-21',
      paymentMethod: 'bank_transfer',
      receiptNumber: 'ALF-REC-2019-0002',
      status: 'completed',
      recordedBy: 'u1',
    },
    {
      id: 'c3',
      memberId: 'ALF-M-003',
      memberName: 'Usman Ali',
      amountETB: 300,
      ethiopianMonth: 'Sadaasa',
      ethiopianYear: 2019,
      paymentDate: '2026-11-22',
      paymentMethod: 'bank_transfer',
      receiptNumber: 'ALF-REC-2019-0003',
      status: 'pending',
      recordedBy: 'u1',
    },
  ];

  const series = computeRolling12MonthPerformance({
    members: [memberPaid, memberPartial, memberPending, memberUnpaid],
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: contribs,
    endYear: 2019,
    endMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  assert.equal(series.length, 12);
  const lastPoint = series[series.length - 1];
  assert.equal(lastPoint.ethiopianMonth, 'Sadaasa');
  assert.equal(lastPoint.ethiopianYear, 2019);
  assert.equal(lastPoint.evaluatedMembersCount, 4);
  assert.equal(lastPoint.paidFullCount, 1);
  assert.equal(lastPoint.partiallyPaidCount, 1);
  assert.equal(lastPoint.pendingVerificationCount, 1);
  assert.equal(lastPoint.unpaidCount, 1);

  const tgUrl = buildTelegramDispatchUrl("Giddu-gala Hifzii Qur'aanaa Al-Furqaan", 'Assalaamu Alaykum');
  assert.match(tgUrl, /^https:\/\/t\.me\/share\/url\?/);
  assert.match(tgUrl, /Assalaamu\+Alaykum|Assalaamu%20Alaykum/);

  const bulk = buildGracePeriodBulkReminders({
    members: [memberUnpaid],
    pledges: [],
    pledgeHistory: [],
    obligations: [],
    contributions: [],
    notifications: [],
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    currentDay: 20,
    gracePeriodDay: 20,
    channelMode: 'both',
    templateText: getDefaultBulkReminderTemplate('om'),
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'om',
    nowEth: { month: 'Sadaasa', year: 2019, day: 20 },
  });
  assert.equal(bulk.items.length, 1);
  assert.match(bulk.items[0].telegramUrl, /^https:\/\/t\.me\/share\/url\?/);
});

test('detectNewHighValuePendingPayments detects new or escalated pending payments and deduplicates seen IDs', () => {
  const makeContrib = (id: string, amountETB: number, status: Contribution['status']): Contribution => ({
    id,
    memberId: 'ALF-M-001',
    memberName: 'Abebe Bikila',
    amountETB,
    ethiopianMonth: 'Sadaasa',
    ethiopianYear: 2019,
    paymentDate: '2026-11-25',
    paymentMethod: 'bank_transfer',
    receiptNumber: `ALF-REC-2019-${id}`,
    status,
    recordedBy: 'u1',
  });

  const existingHigh = makeContrib('1', 6000, 'pending');
  const existingLow = makeContrib('2', 1200, 'pending');
  const existingCompleted = makeContrib('3', 9000, 'completed');

  const seeded = new Set<string>(['1']);
  const firstDelta = detectNewHighValuePendingPayments({
    previousContributions: [existingHigh, existingLow, existingCompleted],
    nextContributions: [
      existingHigh,
      existingLow,
      existingCompleted,
      makeContrib('4', 5000, 'pending'),
      makeContrib('5', 4999, 'pending'),
      makeContrib('6', 12000, 'completed'),
    ],
    thresholdETB: 5000,
    seenAlertedIds: seeded,
  });

  assert.deepEqual(
    firstDelta.triggered.map((c) => c.id),
    ['4']
  );
  assert.equal(firstDelta.nextSeenIds.has('4'), true);

  // Escalating #2 from 1200 -> 5500 while pending triggers once; #4 does not re-trigger
  const secondDelta = detectNewHighValuePendingPayments({
    previousContributions: [
      existingHigh,
      existingLow,
      makeContrib('4', 5000, 'pending'),
    ],
    nextContributions: [
      existingHigh,
      makeContrib('2', 5500, 'pending'),
      makeContrib('4', 5000, 'pending'),
    ],
    thresholdETB: 5000,
    seenAlertedIds: firstDelta.nextSeenIds,
  });

  assert.deepEqual(
    secondDelta.triggered.map((c) => c.id),
    ['2']
  );

  // Subsequent snapshot without changes triggers nothing
  const thirdDelta = detectNewHighValuePendingPayments({
    previousContributions: [
      existingHigh,
      makeContrib('2', 5500, 'pending'),
      makeContrib('4', 5000, 'pending'),
    ],
    nextContributions: [
      existingHigh,
      makeContrib('2', 5500, 'pending'),
      makeContrib('4', 5000, 'pending'),
    ],
    thresholdETB: 5000,
    seenAlertedIds: secondDelta.nextSeenIds,
  });

  assert.equal(thirdDelta.triggered.length, 0);
});

test('ID Report Link (?verify=) and New Member Registration Link (?register=) generate separately and build WhatsApp & SMS dispatch URLs', () => {
  const [summaryRow] = computeMemberSummaryRows(
    [memberA],
    [
      {
        id: 'id-rpt-1',
        memberId: memberA.memberId,
        memberName: memberA.fullName,
        receiptNumber: 'ALF-REC-2019-9901',
        amountETB: 1000,
        ethiopianMonth: 'Fulbaana',
        ethiopianYear: 2019,
        paymentMethod: 'bank_transfer',
        recordedBy: 'u1',
        status: 'verified',
      },
    ],
    2019,
    { month: 'Onkololeessa', year: 2019 }
  );

  const idReportUrl = buildMemberVerificationUrl({
    row: summaryRow,
    ethiopianYear: 2019,
    origin: 'https://alfurqaan.example.com/app',
    issuedDateIso: '2026-12-01',
    nowEth: { month: 'Onkololeessa', year: 2019 },
  });

  const inviteId = generateRegistrationInviteId();
  const registrationUrl = buildMemberRegistrationUrl({
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    inviteId,
    defaultPledgeETB: 500,
    defaultCategory: 'supporter',
    origin: 'https://alfurqaan.example.com/app',
  });

  assert.match(idReportUrl, /^https:\/\/alfurqaan\.example\.com\/app\?verify=/);
  assert.doesNotMatch(idReportUrl, /[?&]register=/);

  assert.match(registrationUrl, /^https:\/\/alfurqaan\.example\.com\/app\?register=/);
  assert.doesNotMatch(registrationUrl, /[?&]verify=/);

  const regToken = new URL(registrationUrl).searchParams.get('register');
  assert.ok(regToken);
  const parsedInvite = parseMemberRegistrationToken(regToken);
  assert.ok(parsedInvite);
  assert.equal(parsedInvite.inviteId, inviteId);
  assert.equal(parsedInvite.defaultPledgeETB, 500);
  assert.equal(parsedInvite.defaultCategory, 'supporter');
  assert.equal(parsedInvite.centerName, "Giddu-gala Hifzii Qur'aanaa Al-Furqaan");

  // Bare ?register=1 shorthand is also supported
  const bareParsed = parseMemberRegistrationToken('1');
  assert.ok(bareParsed);

  const idMessage = buildIdReportShareMessage({
    lang: 'om',
    memberName: memberA.fullName,
    memberId: memberA.memberId,
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    ethiopianYear: 2019,
    url: idReportUrl,
    gender: 'male',
  });
  assert.equal(
    idMessage,
    `Assalaamu Alaykum Wa Rahmatullaahi Wa Barakaatuh Kabajamoo Deeggaraa Markaz Al-Furqaan Obbo ${memberA.fullName} (${memberA.memberId}), Haala Hirmaannaa Deeggarsa Markazaaf Ji'aan(2019 E.C.) Taasisaa Jirtanii Beekuuf/Hordofuuf Liinkii Gadi Kana Fayyadamuun(Tuquudhaan) Ilaalaa.\n\n${idReportUrl}\n\nJazaakumullaahu Khayran.`
  );
  const femaleIdMessage = buildIdReportShareMessage({
    lang: 'om',
    memberName: 'Faaximaa Alii',
    memberId: 'ALF-M-123',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    ethiopianYear: 2019,
    url: idReportUrl,
    gender: 'female',
  });
  assert.ok(femaleIdMessage.includes('Aadde Faaximaa Alii (ALF-M-123)'));
  const prefixedIdMessage = buildIdReportShareMessage({
    lang: 'om',
    memberName: 'Obbo Aliyyii Abraahim',
    memberId: 'ALF-M-122',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    ethiopianYear: 2019,
    url: idReportUrl,
    gender: 'male',
  });
  assert.ok(prefixedIdMessage.includes('Markaz Al-Furqaan Obbo Aliyyii Abraahim (ALF-M-122)'));
  const unspecifiedGenderMessage = buildIdReportShareMessage({
    lang: 'om',
    memberName: 'Aliyyii Abraahim',
    memberId: 'ALF-M-122',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    ethiopianYear: 2019,
    url: idReportUrl,
    gender: 'unspecified',
  });
  assert.equal(
    unspecifiedGenderMessage,
    `Assalaamu Alaykum Wa Rahmatullaahi Wa Barakaatuh Kabajamoo Deeggaraa Markaz Al-Furqaan Obbo/Aadde Aliyyii Abraahim (ALF-M-122), Haala Hirmaannaa Deeggarsa Markazaaf Ji'aan(2019 E.C.) Taasisaa Jirtanii Beekuuf/Hordofuuf Liinkii Gadi Kana Fayyadamuun(Tuquudhaan) Ilaalaa.\n\n${idReportUrl}\n\nJazaakumullaahu Khayran.`
  );
  const idShare = buildLinkShareUrls(memberA.phoneNumber, idMessage);
  assert.match(idShare.whatsappUrl, /^https:\/\/wa\.me\/251911223344\?text=/);
  assert.match(idShare.smsUrl, /^sms:251911223344\?body=|^sms:\+?251911223344\?body=/);
  assert.match(decodeURIComponent(idShare.whatsappUrl), /\?verify=/);
  assert.match(decodeURIComponent(idShare.smsUrl), /\?verify=/);

  const regMessage = buildNewMemberRegistrationShareMessage({
    lang: 'om',
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    url: registrationUrl,
  });
  const regShare = buildLinkShareUrls('0922334455', regMessage);
  assert.match(regShare.whatsappUrl, /^https:\/\/wa\.me\/251922334455\?text=/);
  assert.match(regShare.smsUrl, /^sms:0922334455\?body=/);
  assert.match(decodeURIComponent(regShare.whatsappUrl), /\?register=/);
  assert.match(decodeURIComponent(regShare.smsUrl), /\?register=/);
});

test('Telegram, WhatsApp, and Google auth identifier helpers validate and normalize cleanly', () => {
  const tgValid = validateTelegramHandle('https://t.me/AlFurqaan_Member/');
  assert.equal(tgValid.valid, true);
  assert.equal(tgValid.normalized, 'alfurqaan_member');
  assert.equal(tgValid.displayHandle, '@alfurqaan_member');
  assert.equal(telegramHandleToUsername('@AlFurqaan_Member'), 'tg.alfurqaan_member');
  assert.equal(identifierToAuthEmail('t.me/AlFurqaan_Member', 'telegram'), 'tg.alfurqaan_member@users.alfurqaan.local');

  const tgInvalid = validateTelegramHandle('ab');
  assert.equal(tgInvalid.valid, false);
  assert.equal(tgInvalid.errorKey, 'tooShort');

  const waValid = validateWhatsAppPhone('0911-22-33-44');
  assert.equal(waValid.valid, true);
  assert.equal(waValid.digits, '251911223344');
  assert.equal(waValid.displayPhone, '+251911223344');
  assert.equal(whatsappPhoneToUsername('0911223344'), 'wa.251911223344');
  assert.equal(identifierToAuthEmail('+251 911 223 344'), 'wa.251911223344@users.alfurqaan.local');

  const waInvalid = validateWhatsAppPhone('123');
  assert.equal(waInvalid.valid, false);
  assert.equal(waInvalid.errorKey, 'invalidPhone');

  const googleUsername = googleUserToProfileUsername('Kadiir.Bakar@gmail.com', 'uid123456');
  assert.equal(googleUsername, 'kadiir.bakar');
  const shortGoogleUsername = googleUserToProfileUsername('a@b.com', 'UID_998877');
  assert.match(shortGoogleUsername, /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/);
  assert.equal(identifierToAuthEmail('user@gmail.com'), 'user@gmail.com');
});

test('buildTelegramDispatchUrl, buildBulkSmsDispatchUrl, and buildMemberNotificationDispatchTargets resolve registered phone, WhatsApp, and Telegram handle', () => {
  const directTg = buildTelegramDispatchUrl('Al-Furqaan', 'Assalaamu Alaykum', '@Kadiir_Bakar');
  assert.equal(directTg, 'https://t.me/Kadiir_Bakar?text=Assalaamu%20Alaykum');

  const shareTg = buildTelegramDispatchUrl('Al-Furqaan', 'Assalaamu Alaykum', '');
  assert.match(shareTg, /^https:\/\/t\.me\/share\/url\?url=Al-Furqaan&text=Assalaamu%20Alaykum$/);

  const bulkSms = buildBulkSmsDispatchUrl(
    ['+251 911 223 344', '0922-334-455', '+251911223344', '12'],
    'Test reminder'
  );
  assert.equal(bulkSms, 'sms:+251911223344,0922334455?body=Test%20reminder');

  const memberWithContacts: Member = {
    ...memberA,
    phoneNumber: '+251911223344',
    whatsappPhone: '0935097339',
    telegramUsername: '@abebe_tg',
  };
  const targets = buildMemberNotificationDispatchTargets(
    memberWithContacts,
    'Assalaamu Alaykum',
    'Al-Furqaan'
  );
  assert.equal(targets.hasPhone, true);
  assert.equal(targets.hasWhatsApp, true);
  assert.equal(targets.hasTelegramUsername, true);
  assert.equal(targets.registeredPhone, '+251911223344');
  assert.equal(targets.whatsappPhone, '+251935097339');
  assert.equal(targets.telegramUsername, '@abebe_tg');
  assert.equal(targets.smsUrl, 'sms:+251911223344?body=Assalaamu%20Alaykum');
  assert.equal(targets.whatsappUrl, 'https://wa.me/251935097339?text=Assalaamu%20Alaykum');
  assert.equal(targets.telegramUrl, 'https://t.me/abebe_tg?text=Assalaamu%20Alaykum');

  assert.equal(
    buildWhatsAppDispatchUrl('0711223344', 'Hi'),
    'https://wa.me/251711223344?text=Hi'
  );
  assert.equal(
    buildWhatsAppDispatchUrl('00251911223344', 'Hi'),
    'https://wa.me/251911223344?text=Hi'
  );

  const receiptMsg = formatMemberReceiptShareMessage({
    lang: 'om',
    centerName: 'Al-Furqaan',
    receiptNumber: 'ALF-REC-2019-001',
    memberName: 'Abebe Bikila',
    memberId: 'ALF-M-001',
    ethiopianMonth: 'Fulbaana',
    ethiopianYear: 2019,
    amountETBFormatted: '1,000 ETB',
    paymentMethodLabel: 'Bank Transfer',
    statusLabel: 'Verified',
    reference: 'FT24312K9X8B',
  });
  assert.match(receiptMsg, /ALF-REC-2019-001/);
  assert.match(receiptMsg, /FT24312K9X8B/);
});

test('buildSyncedPeriodRangeCSVString includes Telegram and WhatsApp columns cleanly while preserving existing numeric total columns', () => {
  const membersWithSocial: Member[] = [
    {
      ...memberA,
      telegramUsername: '@abebe_tg',
      whatsappPhone: '+251935097339',
    },
    memberB,
  ];
  const contribs: Contribution[] = [
    {
      id: 'c-csv-1',
      memberId: memberA.memberId,
      memberName: memberA.fullName,
      amountETB: 1250,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentDate: '2026-09-20',
      paymentMethod: 'telebirr',
      receiptNumber: 'ALF-REC-2019-1001',
      status: 'verified',
      recordedBy: 'uid-1',
    },
  ];
  const periods = enumerateEthiopianPeriods(2019, 'Fulbaana', 2019, 'Fulbaana');
  const model = buildSyncedPeriodRangeReportModel({
    members: membersWithSocial,
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    rangePeriods: periods,
    ethiopianYear: 2019,
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'en',
    nowEth: { month: 'Fulbaana', year: 2019 },
  });

  assert.equal(model.memberContributionsTable.totalsRow?.[18], 1250);
  const headers = model.memberContributionsTable.columns.map((c) => c.header);
  assert.equal(headers[headers.length - 2], 'Telegram');
  assert.equal(headers[headers.length - 1], 'WhatsApp');

  const csv = buildSyncedPeriodRangeCSVString({
    members: membersWithSocial,
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: contribs,
    rangePeriods: periods,
    ethiopianYear: 2019,
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    lang: 'en',
    nowEth: { month: 'Fulbaana', year: 2019 },
  });
  assert.match(csv, /Telegram,WhatsApp/);
  assert.match(csv, /@abebe_tg/);
  assert.match(csv, /\+251935097339/);
});

test('current Ethiopian month counts in Ji oota Hin Hirmaatamin once Day 20 passes (day > 20 or Qaammee)', () => {
  const memberActive: Member = {
    ...memberA,
    id: 'd20-1',
    memberId: 'ALF-M-701',
    fullName: 'Sadaasa Test Member',
    monthlyPledgeETB: 500,
    status: 'monthly',
  };

  // Fulbaana & Onkololeessa paid in full; Sadaasa (current month) unpaid
  const monthAmountsUnpaidCurrent = { Fulbaana: 500, Onkololeessa: 500 };

  // Day 19 & Day 20: current month (Sadaasa) has NOT passed Day 20 -> NOT counted in missed months
  assert.equal(isCurrentMonthPastDay20({ month: 'Sadaasa', year: 2019, day: 19, monthNumber: 3 }), false);
  assert.equal(isCurrentMonthPastDay20({ month: 'Sadaasa', year: 2019, day: 20, monthNumber: 3 }), false);

  const day20Summary = computeMemberPastMonthsUnpaidSummary({
    member: memberActive,
    monthAmounts: monthAmountsUnpaidCurrent,
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 20, monthNumber: 3 },
  });
  assert.equal(day20Summary.pastElapsedMonthsCount, 2);
  assert.equal(day20Summary.missedPastMonthsCount, 0);
  assert.equal(day20Summary.missedPastPledgeTotalETB, 0);
  assert.deepEqual(day20Summary.missedPastMonthNames, []);

  // Day 21 & Day 28: current month has passed Day 20 -> Sadaasa IS counted as unpaid/missed
  assert.equal(isCurrentMonthPastDay20({ month: 'Sadaasa', year: 2019, day: 21, monthNumber: 3 }), true);
  assert.equal(isElapsedOrCurrentPastDay20Period(2019, 'Sadaasa', { month: 'Sadaasa', year: 2019, day: 28, monthNumber: 3 }), true);
  assert.equal(isElapsedOrCurrentPastDay20Period(2019, 'Muddee', { month: 'Sadaasa', year: 2019, day: 28, monthNumber: 3 }), false);

  const day28Summary = computeMemberPastMonthsUnpaidSummary({
    member: memberActive,
    monthAmounts: { Fulbaana: 500, Onkololeessa: 500, Sadaasa: 200 },
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 28, monthNumber: 3 },
  });
  assert.equal(day28Summary.pastElapsedMonthsCount, 3);
  assert.equal(day28Summary.missedPastMonthsCount, 1);
  assert.equal(day28Summary.missedPastPledgeTotalETB, 300);
  assert.deepEqual(day28Summary.missedPastMonthNames, ['Sadaasa']);

  // Paid in full for Sadaasa on Day 28 -> 0 missed
  const day28PaidSummary = computeMemberPastMonthsUnpaidSummary({
    member: memberActive,
    monthAmounts: { Fulbaana: 500, Onkololeessa: 500, Sadaasa: 500 },
    ethiopianYear: 2019,
    nowEth: { month: 'Sadaasa', year: 2019, day: 28, monthNumber: 3 },
  });
  assert.equal(day28PaidSummary.pastElapsedMonthsCount, 3);
  assert.equal(day28PaidSummary.missedPastMonthsCount, 0);
  assert.equal(day28PaidSummary.missedPastPledgeTotalETB, 0);

  // computeMemberSummaryRows (used by Kaardii Gabaasaa ID) propagates Day 28 count
  const contribs: Contribution[] = [
    {
      id: 'c-d20-1',
      memberId: 'ALF-M-701',
      memberName: 'Sadaasa Test Member',
      receiptNumber: 'ALF-REC-2019-7001',
      amountETB: 500,
      ethiopianMonth: 'Fulbaana',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'verified',
    },
    {
      id: 'c-d20-2',
      memberId: 'ALF-M-701',
      memberName: 'Sadaasa Test Member',
      receiptNumber: 'ALF-REC-2019-7002',
      amountETB: 500,
      ethiopianMonth: 'Onkololeessa',
      ethiopianYear: 2019,
      paymentMethod: 'cash',
      recordedBy: 'u1',
      status: 'verified',
    },
  ];
  const cardRowsDay28 = computeMemberSummaryRows([memberActive], contribs, 2019, {
    month: 'Sadaasa',
    year: 2019,
    day: 28,
    monthNumber: 3,
  });
  assert.equal(cardRowsDay28[0].pastElapsedMonthsCount, 3);
  assert.equal(cardRowsDay28[0].missedPastMonthsCount, 1);
  assert.equal(cardRowsDay28[0].missedPastPledgeTotalETB, 500);

  // Qaammee (monthNumber 13) maps to Hagayya and has passed Day 20 of Hagayya
  assert.equal(isCurrentMonthPastDay20({ month: 'Hagayya', year: 2019, day: 2, monthNumber: 13 }), true);
});

test('buildMonthlyCollectionSummaryPDF and buildFinancialSummaryPDF generate valid formatted PDF blobs', async () => {
  const monthSummary = computeMonthlyCollectionSummary({
    members: [memberA, memberB],
    pledges: [pledgeA],
    pledgeHistory: pledgeHistoryA,
    obligations: [],
    contributions: [],
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    nowEth: { month: 'Sadaasa', year: 2019 },
  });

  const center = {
    centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
    phone: '+251991272425',
    updatedAt: '2026-12-10T00:00:00Z',
  };

  const monthPdf = await buildMonthlyCollectionSummaryPDF({
    center,
    ethiopianYear: 2019,
    ethiopianMonth: 'Sadaasa',
    summary: monthSummary,
    lang: 'om',
  });
  assert.equal(monthPdf.fileName, 'Al-Furqaan-Monthly-Collection-Sadaasa-2019-EC.pdf');
  assert.ok(monthPdf.blob.size > 1000);
  const monthHeader = await monthPdf.blob.slice(0, 5).text();
  assert.equal(monthHeader, '%PDF-');

  const summaryPdf = await buildFinancialSummaryPDF({
    center,
    ethiopianYear: 2019,
    ethiopianMonth: 'Fulbaana 2019 - Sadaasa 2019 E.C.',
    monthSummary,
    annualComparisonRows: [monthSummary],
    annualTotals: {
      expected: monthSummary.totalExpectedETB,
      collected: monthSummary.totalVerifiedCollectedETB,
      pending: monthSummary.totalPendingVerificationETB,
      remaining: monthSummary.totalUnpaidETB,
      ratePct: monthSummary.collectionRatePct,
    },
    lang: 'en',
    autoPrint: false,
    customFileName: 'Al-Furqaan-Financial-Summary-Test.pdf',
  });
  assert.equal(summaryPdf.fileName, 'Al-Furqaan-Financial-Summary-Test.pdf');
  assert.ok(summaryPdf.blob.size > 1000);
  const summaryHeader = await summaryPdf.blob.slice(0, 5).text();
  assert.equal(summaryHeader, '%PDF-');
});

test('isPeriodBeforeMemberRegistration excludes pre-registration unpaid months from unpaid summaries and monthly pledge matrix while preserving retroactive payments', () => {
  // Member registered on Sadaasa 15, 2019 E.C. (month 3)
  const midYearMember: Member = {
    ...memberA,
    id: 'mid-1',
    memberId: 'ALF-M-901',
    fullName: 'Mid Year Registrant',
    monthlyPledgeETB: 500,
    registrationDate: '15/03/2019',
    status: 'monthly',
  };

  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2019, 'Fulbaana'), true);
  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2019, 'Onkololeessa'), true);
  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2019, 'Sadaasa'), false);
  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2019, 'Muddee'), false);
  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2018, 'Hagayya'), true);
  assert.equal(isPeriodBeforeMemberRegistration(midYearMember, 2020, 'Fulbaana'), false);

  // Member with no registrationDate / createdAt keeps legacy behavior
  const noRegMember: Member = { ...memberA, registrationDate: undefined, createdAt: undefined };
  assert.equal(isPeriodBeforeMemberRegistration(noRegMember, 2019, 'Fulbaana'), false);

  // Reference date: Amajjii 10, 2019 E.C. (month 5) -> elapsed months overall are Fulbaana..Muddee (1..4)
  // For mid-year registrant (Sadaasa = 3), only Sadaasa & Muddee are eligible elapsed months!
  const nowEth = { month: 'Amajjii', year: 2019, day: 10, monthNumber: 5 };
  const unpaidSummary = computeMemberPastMonthsUnpaidSummary({
    member: midYearMember,
    monthAmounts: { Muddee: 500 },
    ethiopianYear: 2019,
    nowEth,
  });
  assert.equal(unpaidSummary.pastElapsedMonthsCount, 2);
  assert.equal(unpaidSummary.missedPastMonthsCount, 1);
  assert.equal(unpaidSummary.missedPastPledgeTotalETB, 500);
  assert.deepEqual(unpaidSummary.missedPastMonthNames, ['Sadaasa']);

  // Matrix excludes pre-reg unpaid months (status='none', expectedETB=0) and counts retroactive payment
  const matrix = computeMembersMonthlyPledgedMatrix({
    members: [midYearMember],
    pledges: [],
    pledgeHistory: [],
    contributions: [
      {
        id: 'retro-1',
        memberId: 'ALF-M-901',
        memberName: midYearMember.fullName,
        receiptNumber: 'ALF-REC-2019-9001',
        amountETB: 500,
        ethiopianMonth: 'Fulbaana',
        ethiopianYear: 2019,
        paymentMethod: 'cash',
        recordedBy: 'u1',
        status: 'verified',
      },
    ],
    ethiopianYear: 2019,
    nowEth,
  });
  const row = matrix.rows[0];
  assert.equal(row.cells[0].status, 'paid'); // Retroactive payment kept
  assert.equal(row.cells[1].status, 'none'); // Onkololeessa blank (pre-reg unpaid)
  assert.equal(row.cells[1].expectedETB, 0);
  assert.equal(row.cells[2].status, 'unpaid_due'); // Sadaasa eligible & unpaid
  assert.equal(row.cells[3].status, 'unpaid_due'); // Muddee eligible & unpaid
  assert.equal(row.unpaidDueMonthsCount, 2);
  assert.equal(row.trackedMonthsCount, 11); // Fulbaana (paid) + Sadaasa..Hagayya (10)
  assert.equal(matrix.columnTotals[1].dueCount, 0); // Onkololeessa not counted as due
  assert.equal(matrix.columnTotals[2].dueCount, 1); // Sadaasa counted as due
});


