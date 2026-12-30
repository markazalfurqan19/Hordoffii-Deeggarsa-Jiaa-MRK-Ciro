import * as XLSXModule from 'xlsx-js-style';
import type * as XLSXTypes from 'xlsx-js-style';

const XLSX = (
  (XLSXModule as unknown as { utils?: typeof XLSXTypes.utils; default?: typeof XLSXTypes }).utils
    ? XLSXModule
    : (XLSXModule as unknown as { default: typeof XLSXTypes }).default
) as typeof XLSXTypes;
import {
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { MemberSummaryReportRow } from './pdfGenerator';
import {
  EthiopianPeriodRef,
  MatrixTrackCellStatus,
  MemberMonthlyTrackRow,
  MonthlyCollectionSummary,
  addETB,
  computeMemberPeriodObligation,
  computeMonthlyCollectionSummary,
  enumerateEthiopianPeriods,
  isElapsedOrCurrentPastDay20Period,
} from './financeEngine';

export interface SyncedPeriodRangeReportParams {
  members?: Member[];
  pledges?: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions?: Contribution[];
  rows?: MemberSummaryReportRow[];
  annualComparisonRows?: MonthlyCollectionSummary[];
  rangePeriods?: EthiopianPeriodRef[];
  periodRange?: {
    startMonth: string;
    startYear: number;
    endMonth: string;
    endYear: number;
  };
  rangeLabel?: string;
  searchFilter?: string;
  ethiopianYear: number;
  centerName: string;
  lang: Language;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  fileName?: string;
}

export type ExportColumnType = 'text' | 'currency' | 'integer' | 'percent';

export interface ExportColumnDef {
  header: string;
  width: number;
  type: ExportColumnType;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'emphasis';
}

export interface SyncedTableModel {
  title: string;
  subtitle: string;
  columns: ExportColumnDef[];
  rows: (string | number)[][];
  totalsRow: (string | number)[] | null;
}

export interface SyncedPeriodRangeReportModel {
  centerName: string;
  reportTitle: string;
  rangeLabel: string;
  generatedAtEth: string;
  searchFilter: string;
  periods: EthiopianPeriodRef[];
  totals: {
    memberCount: number;
    periodCount: number;
    ledgerCount: number;
    expectedETB: number;
    collectedETB: number;
    pendingETB: number;
    remainingETB: number;
    collectionRatePct: number;
  };
  memberContributionsTable: SyncedTableModel;
  periodComparisonTable: SyncedTableModel;
  paymentsLedgerTable: SyncedTableModel;
}

function getPeriodKey(year: number, month: string): string {
  return `${year}__${month}`;
}

function formatGenderText(gender: Member['gender'], lang: Language): string {
  if (gender === 'male') return lang === 'om' ? 'Dhiira' : 'Male';
  if (gender === 'female') return lang === 'om' ? 'Dubartii' : 'Female';
  return '';
}

function resolveMemberFilterMatch(
  member: Pick<
    Member,
    'memberId' | 'fullName' | 'phoneNumber' | 'altPhoneNumber' | 'city' | 'category' | 'telegramUsername' | 'whatsappPhone'
  >,
  query: string
): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    (member.fullName || '').toLowerCase().includes(q) ||
    (member.memberId || '').toLowerCase().includes(q) ||
    (member.phoneNumber || '').toLowerCase().includes(q) ||
    (member.altPhoneNumber || '').toLowerCase().includes(q) ||
    (member.whatsappPhone || '').toLowerCase().includes(q) ||
    (member.telegramUsername || '').toLowerCase().includes(q) ||
    (member.city || '').toLowerCase().includes(q) ||
    (member.category || '').toLowerCase().includes(q)
  );
}

/**
 * Single source of truth for period-range report data used identically across
 * Excel (.xlsx), CSV (.csv), and Google Sheets exports.
 */
export function buildSyncedPeriodRangeReportModel(
  params: SyncedPeriodRangeReportParams
): SyncedPeriodRangeReportModel {
  const {
    members,
    pledges = [],
    pledgeHistory = [],
    obligations = [],
    contributions = [],
    rows: precomputedRows,
    annualComparisonRows,
    rangePeriods: inputPeriods,
    periodRange,
    rangeLabel: inputRangeLabel,
    searchFilter = '',
    ethiopianYear,
    centerName,
    lang,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const trimmedFilter = searchFilter.trim();
  const safeCenterName = centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";
  const generatedAtEth = formatEthiopianDate(new Date(), { withMonthName: true });

  const periods: EthiopianPeriodRef[] =
    inputPeriods && inputPeriods.length > 0
      ? inputPeriods
      : periodRange
      ? enumerateEthiopianPeriods(
          periodRange.startYear,
          periodRange.startMonth,
          periodRange.endYear,
          periodRange.endMonth
        )
      : enumerateEthiopianPeriods(
          ethiopianYear,
          ETHIOPIAN_MONTHS[0],
          ethiopianYear,
          ETHIOPIAN_MONTHS[11]
        );

  const rangeLabel =
    inputRangeLabel ||
    (periods.length <= 1
      ? periods[0]?.label || `${ethiopianYear} E.C.`
      : `${periods[0].month} ${periods[0].year} – ${periods[periods.length - 1].month} ${
          periods[periods.length - 1].year
        } E.C.`);

  const allowedPeriodKeys = new Set(periods.map((p) => getPeriodKey(p.year, p.month)));

  const reportTitle =
    lang === 'om'
      ? `Gabaasa Hirmaannaa fi Faayinaansii (${rangeLabel})`
      : `Member Contributions & Financial Report (${rangeLabel})`;

  // --------------------------------------------------------------------------
  // 1. Member Contributions Table (Filtered Range + Search Synced)
  // --------------------------------------------------------------------------
  const baseMemberColumns: ExportColumnDef[] = [
    { header: lang === 'om' ? 'Koodii Miseensaa' : 'Member ID', width: 15, type: 'text', tone: 'emphasis' },
    { header: lang === 'om' ? 'Maqaa Guutuu' : 'Full Name', width: 28, type: 'text', tone: 'emphasis' },
    { header: lang === 'om' ? 'Bilbila' : 'Phone', width: 16, type: 'text' },
    { header: lang === 'om' ? 'Bilbila Dabalataa' : 'Alt Phone', width: 16, type: 'text' },
    { header: lang === 'om' ? 'Saala' : 'Gender', width: 11, type: 'text' },
    { header: lang === 'om' ? 'Imeelii' : 'Email', width: 24, type: 'text' },
    { header: lang === 'om' ? 'Hojii Miseensaa' : 'Category', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Teessoo' : 'City', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Aanaa / Kebele' : 'Kebele', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Halqaa / Garee' : 'Halqa', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Guyyaa Galmee' : 'Registration Date', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Haala Hirmaannaa' : 'Status', width: 13, type: 'text' },
    { header: lang === 'om' ? 'Yaadannoo Miseensaa' : 'Notes', width: 24, type: 'text' },
    {
      header: lang === 'om' ? "Raawwii Waadaa Ji'aa (ETB)" : 'Monthly Pledge (ETB)',
      width: 19,
      type: 'currency',
    },
    {
      header:
        periods.length === 12
          ? lang === 'om'
            ? 'Karoora Yeroo Filatame (ETB)'
            : 'Range Expected Plan (ETB)'
          : lang === 'om'
          ? `Karoora Ji'oota ${periods.length} (ETB)`
          : `Expected (${periods.length} Mo) (ETB)`,
      width: 22,
      type: 'currency',
    },
    {
      header: lang === 'om' ? "Ji'oota Hirmaate" : 'Months Paid',
      width: 15,
      type: 'integer',
    },
    {
      header: lang === 'om' ? "Ji'oota Dabree Hin Kaffalamin" : 'Past Unpaid Months',
      width: 18,
      type: 'integer',
    },
    {
      header: lang === 'om' ? "Ida'ama Waadaa Ji'oota Dabree (ETB)" : 'Past Unpaid Pledge Total (ETB)',
      width: 24,
      type: 'currency',
      tone: 'negative',
    },
    {
      header: lang === 'om' ? "Ida'ama Mirkanaa'e (ETB)" : 'Verified Collected (ETB)',
      width: 22,
      type: 'currency',
      tone: 'positive',
    },
    {
      header: lang === 'om' ? 'Mirkaneessa Eega (ETB)' : 'Pending Verification (ETB)',
      width: 21,
      type: 'currency',
      tone: 'warning',
    },
    {
      header: lang === 'om' ? 'Haftee Hin Kaffalamin (ETB)' : 'Remaining Balance (ETB)',
      width: 22,
      type: 'currency',
      tone: 'negative',
    },
    ...periods.map((p): ExportColumnDef => ({
      header: `${p.month} ${p.year}`,
      width: 16,
      type: 'currency',
    })),
    { header: 'Telegram', width: 18, type: 'text' },
    { header: 'WhatsApp', width: 17, type: 'text' },
  ];

  const memberMatrixRows: (string | number)[][] = [];
  let totalMonthlyPledge = 0;
  let totalRangeExpected = 0;
  let totalMissedPastETB = 0;
  let totalVerifiedPaid = 0;
  let totalPending = 0;
  let totalRemaining = 0;
  const periodColumnTotals = new Array<number>(periods.length).fill(0);

  let filteredMembersList: Member[] = [];

  if (members && members.length > 0) {
    filteredMembersList = members.filter((m) => resolveMemberFilterMatch(m, trimmedFilter));

    const pledgeByMember = new Map<string, MonthlyPledge>();
    pledges.forEach((p) => {
      const prev = pledgeByMember.get(p.memberId);
      if (!prev || p.status === 'active') {
        pledgeByMember.set(p.memberId, p);
      }
    });

    const obligationLookup = new Map<string, MonthlyObligation>();
    obligations.forEach((ob) => {
      obligationLookup.set(`${ob.memberId}__${ob.ethiopianYear}__${ob.ethiopianMonth}`, ob);
    });

    for (const member of filteredMembersList) {
      const pledge = pledgeByMember.get(member.memberId) || null;
      const periodObs = periods.map((p) =>
        computeMemberPeriodObligation({
          member,
          pledge,
          pledgeHistory,
          existingObligation:
            obligationLookup.get(`${member.memberId}__${p.year}__${p.month}`) || null,
          contributions,
          ethiopianYear: p.year,
          ethiopianMonth: p.month,
          nowEth,
        })
      );

      const monthlyPledgeETB = Number(member.monthlyPledgeETB) || pledge?.monthlyAmountETB || 0;
      const rangeExpectedETB = addETB(...periodObs.map((o) => o.expectedAmountETB));
      const verifiedPaidETB = addETB(...periodObs.map((o) => o.paidAmountETB));
      const pendingETB = addETB(...periodObs.map((o) => o.pendingAmountETB));
      const remainingETB = addETB(...periodObs.map((o) => o.remainingAmountETB));
      const monthsPaidCount = periodObs.filter((o) => o.paidAmountETB > 0).length;

      const pastUnpaidObs = periodObs.filter(
        (o) =>
          isElapsedOrCurrentPastDay20Period(o.ethiopianYear, o.ethiopianMonth, nowEth) &&
          o.expectedAmountETB > 0 &&
          o.remainingAmountETB > 0
      );
      const missedPastMonthsCount = pastUnpaidObs.length;
      const missedPastPledgeTotalETB = addETB(...pastUnpaidObs.map((o) => o.remainingAmountETB));

      totalMonthlyPledge = addETB(totalMonthlyPledge, monthlyPledgeETB);
      totalRangeExpected = addETB(totalRangeExpected, rangeExpectedETB);
      totalMissedPastETB = addETB(totalMissedPastETB, missedPastPledgeTotalETB);
      totalVerifiedPaid = addETB(totalVerifiedPaid, verifiedPaidETB);
      totalPending = addETB(totalPending, pendingETB);
      totalRemaining = addETB(totalRemaining, remainingETB);

      const periodAmounts = periodObs.map((o, idx) => {
        periodColumnTotals[idx] = addETB(periodColumnTotals[idx], o.paidAmountETB);
        return o.paidAmountETB;
      });

      const regSource = member.registrationDate || member.createdAt;
      const regDateStr = regSource ? formatEthiopianDate(regSource) : '';

      memberMatrixRows.push([
        member.memberId,
        member.fullName,
        member.phoneNumber || '',
        member.altPhoneNumber || '',
        formatGenderText(member.gender, lang),
        member.email || member.memberAccountEmail || '',
        member.category || 'other',
        member.city || '',
        member.kebele || '',
        member.halqa || '',
        regDateStr,
        member.status,
        member.notes || '',
        monthlyPledgeETB,
        rangeExpectedETB,
        monthsPaidCount,
        missedPastMonthsCount,
        missedPastPledgeTotalETB,
        verifiedPaidETB,
        pendingETB,
        remainingETB,
        ...periodAmounts,
        member.telegramUsername || '',
        member.whatsappPhone || member.phoneNumber || '',
      ]);
    }
  } else if (precomputedRows && precomputedRows.length > 0) {
    const filteredSummaryRows = precomputedRows.filter((r) =>
      resolveMemberFilterMatch(r.member, trimmedFilter)
    );
    filteredMembersList = filteredSummaryRows.map((r) => r.member);

    for (const r of filteredSummaryRows) {
      const m = r.member;
      const regSource = m.registrationDate || m.createdAt;
      const regDateStr = regSource ? formatEthiopianDate(regSource) : '';

      totalMonthlyPledge = addETB(totalMonthlyPledge, r.monthlyPledgeETB);
      totalRangeExpected = addETB(totalRangeExpected, r.annualPledgeETB);
      totalMissedPastETB = addETB(totalMissedPastETB, r.missedPastPledgeTotalETB);
      totalVerifiedPaid = addETB(totalVerifiedPaid, r.totalContributedETB);
      totalRemaining = addETB(totalRemaining, r.remainingPledgeETB);

      const periodAmounts = periods.map((p, idx) => {
        const amt = r.monthAmounts[p.month] || 0;
        periodColumnTotals[idx] = addETB(periodColumnTotals[idx], amt);
        return amt;
      });

      memberMatrixRows.push([
        r.memberId,
        r.memberName,
        r.phoneNumber || '',
        m.altPhoneNumber || '',
        formatGenderText(m.gender, lang),
        m.email || m.memberAccountEmail || '',
        m.category || 'other',
        m.city || '',
        m.kebele || '',
        m.halqa || '',
        regDateStr,
        m.status,
        m.notes || '',
        r.monthlyPledgeETB,
        r.annualPledgeETB,
        r.monthsParticipated,
        r.missedPastMonthsCount,
        r.missedPastPledgeTotalETB,
        r.totalContributedETB,
        0,
        r.remainingPledgeETB,
        ...periodAmounts,
        m.telegramUsername || '',
        m.whatsappPhone || m.phoneNumber || '',
      ]);
    }
  }

  const filterNote = trimmedFilter
    ? `  |  ${lang === 'om' ? 'Calala' : 'Filter'}: "${trimmedFilter}"`
    : '';
  const memberSubtitle = `${reportTitle}  |  ${lang === 'om' ? 'Guyyaa' : 'Generated'}: ${generatedAtEth}  |  ${
    memberMatrixRows.length
  } ${lang === 'om' ? 'Miseensota' : 'Members'}${filterNote}`;

  const memberTotalsRow: (string | number)[] = [
    lang === 'om' ? 'WALIIGALA' : 'TOTAL',
    `${memberMatrixRows.length} ${lang === 'om' ? 'Miseensota' : 'Members'}`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalMonthlyPledge,
    totalRangeExpected,
    '',
    '',
    totalMissedPastETB,
    totalVerifiedPaid,
    totalPending,
    totalRemaining,
    ...periodColumnTotals,
    '',
    '',
  ];

  // --------------------------------------------------------------------------
  // 2. Period Comparison Summary Table (Synced with Range & Filter)
  // --------------------------------------------------------------------------
  const computedComparisonRows: MonthlyCollectionSummary[] =
    members && members.length > 0
      ? periods.map((p) =>
          computeMonthlyCollectionSummary({
            members: filteredMembersList,
            pledges,
            pledgeHistory,
            obligations,
            contributions,
            ethiopianYear: p.year,
            ethiopianMonth: p.month,
            nowEth,
          })
        )
      : annualComparisonRows || [];

  const compColumns: ExportColumnDef[] = [
    { header: lang === 'om' ? 'Yeroo (Period)' : 'Period', width: 22, type: 'text', tone: 'emphasis' },
    { header: lang === 'om' ? "Ji'a Itoophiyaa" : 'Ethiopian Month', width: 17, type: 'text' },
    { header: lang === 'om' ? 'Bara (E.C.)' : 'Year (E.C.)', width: 12, type: 'integer' },
    { header: lang === 'om' ? 'Miseensota Eegaman' : 'Expected Members', width: 18, type: 'integer' },
    {
      header: lang === 'om' ? "Waadaa / Karoora Ji'aa (ETB)" : 'Expected Karoora (ETB)',
      width: 24,
      type: 'currency',
    },
    {
      header: lang === 'om' ? 'Buusii Mirkanaa\'e (ETB)' : 'Verified Collected (ETB)',
      width: 24,
      type: 'currency',
      tone: 'positive',
    },
    {
      header: lang === 'om' ? 'Mirkaneessa Eega (ETB)' : 'Pending Verification (ETB)',
      width: 22,
      type: 'currency',
      tone: 'warning',
    },
    {
      header: lang === 'om' ? 'Haftee Hin Kaffalamin (ETB)' : 'Remaining Unpaid (ETB)',
      width: 23,
      type: 'currency',
      tone: 'negative',
    },
    {
      header: lang === 'om' ? 'Raawwii (%)' : 'Collection Rate (%)',
      width: 17,
      type: 'percent',
      tone: 'emphasis',
    },
  ];

  const compExpectedTotal = addETB(...computedComparisonRows.map((r) => r.totalExpectedETB));
  const compCollectedTotal = addETB(...computedComparisonRows.map((r) => r.totalVerifiedCollectedETB));
  const compPendingTotal = addETB(...computedComparisonRows.map((r) => r.totalPendingVerificationETB));
  const compRemainingTotal = addETB(...computedComparisonRows.map((r) => r.totalUnpaidETB));
  const compRatePct =
    compExpectedTotal > 0
      ? Math.min(100, Math.round((compCollectedTotal / compExpectedTotal) * 1000) / 10)
      : 0;

  const compUniqueExpectedMembers = new Set<string>();
  computedComparisonRows.forEach((s) => {
    s.rows.forEach((r) => {
      if (r.expectedAmountETB > 0) {
        compUniqueExpectedMembers.add(r.member.memberId);
      }
    });
  });

  const compRows: (string | number)[][] = computedComparisonRows.map((r) => [
    `${r.ethiopianMonth} ${r.ethiopianYear} E.C.`,
    r.ethiopianMonth,
    r.ethiopianYear,
    r.expectedMembersCount,
    r.totalExpectedETB,
    r.totalVerifiedCollectedETB,
    r.totalPendingVerificationETB,
    r.totalUnpaidETB,
    r.collectionRatePct,
  ]);

  const compTotalsRow: (string | number)[] = [
    lang === 'om' ? 'WALIIGALA YEROO' : 'PERIOD TOTAL',
    `${computedComparisonRows.length} ${lang === 'om' ? "Ji'oota" : 'Months'}`,
    '',
    compUniqueExpectedMembers.size,
    compExpectedTotal,
    compCollectedTotal,
    compPendingTotal,
    compRemainingTotal,
    compRatePct,
  ];

  // --------------------------------------------------------------------------
  // 3. Payments Ledger Table (Filtered by Range + Filtered Members)
  // --------------------------------------------------------------------------
  const filteredMemberIds = new Set(filteredMembersList.map((m) => m.memberId));
  const ledgerItems = contributions
    .filter((c) => {
      if (c.status === 'voided') return false;
      if (!allowedPeriodKeys.has(getPeriodKey(c.ethiopianYear, c.ethiopianMonth))) return false;
      if (filteredMembersList.length > 0 || trimmedFilter) {
        return filteredMemberIds.has(c.memberId);
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      const idxA = periods.findIndex(
        (p) => p.year === a.ethiopianYear && p.month === a.ethiopianMonth
      );
      const idxB = periods.findIndex(
        (p) => p.year === b.ethiopianYear && p.month === b.ethiopianMonth
      );
      if (idxA !== idxB) return idxA - idxB;
      return (a.receiptNumber || '').localeCompare(b.receiptNumber || '');
    });

  const ledgerColumns: ExportColumnDef[] = [
    { header: lang === 'om' ? 'Lakk. Nagahee' : 'Receipt #', width: 20, type: 'text', tone: 'emphasis' },
    { header: lang === 'om' ? 'Koodii Miseensaa' : 'Member ID', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Maqaa Miseensaa' : 'Member Name', width: 26, type: 'text', tone: 'emphasis' },
    { header: lang === 'om' ? 'Yeroo (Period)' : 'Period', width: 19, type: 'text' },
    { header: lang === 'om' ? "Ji'a" : 'Month', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Bara (E.C.)' : 'Year (E.C.)', width: 12, type: 'integer' },
    { header: lang === 'om' ? 'Haala Kaffaltii' : 'Payment Method', width: 17, type: 'text' },
    { header: lang === 'om' ? 'Hanga (ETB)' : 'Amount (ETB)', width: 18, type: 'currency', tone: 'positive' },
    { header: lang === 'om' ? 'Haala Mirkanaa' : 'Status', width: 15, type: 'text' },
    { header: lang === 'om' ? 'Lakk. Ragaan' : 'Ref / Proof', width: 22, type: 'text' },
    { header: lang === 'om' ? 'Yaadannoo' : 'Notes', width: 24, type: 'text' },
    { header: lang === 'om' ? 'Guyyaa Galmee' : 'Recorded Date (E.C.)', width: 19, type: 'text' },
  ];

  const ledgerTotalETB = addETB(...ledgerItems.map((c) => c.amountETB));
  const ledgerRows: (string | number)[][] = ledgerItems.map((c) => [
    c.receiptNumber,
    c.memberId,
    c.memberName,
    `${c.ethiopianMonth} ${c.ethiopianYear} E.C.`,
    c.ethiopianMonth,
    c.ethiopianYear,
    c.paymentMethod,
    c.amountETB,
    c.status === 'completed' || c.status === 'verified'
      ? lang === 'om'
        ? "Mirkanaa'e"
        : TRANSLATIONS[lang].status[c.status] || 'Verified'
      : TRANSLATIONS[lang].status[c.status] || c.status,
    c.proofFileName || c.transactionReference || '',
    c.notes || '',
    c.paymentDate || c.createdAt ? formatEthiopianDate(c.paymentDate || c.createdAt) : '',
  ]);

  const ledgerTotalsRow: (string | number)[] = [
    lang === 'om' ? 'WALIIGALA' : 'TOTAL',
    `${ledgerItems.length} ${lang === 'om' ? 'Kaffaltii' : 'Payments'}`,
    '',
    '',
    '',
    '',
    '',
    ledgerTotalETB,
    '',
    '',
    '',
    '',
  ];

  const summaryExpected =
    computedComparisonRows.length > 0 ? compExpectedTotal : totalRangeExpected;
  const summaryCollected =
    computedComparisonRows.length > 0 ? compCollectedTotal : totalVerifiedPaid;
  const summaryPending =
    computedComparisonRows.length > 0 ? compPendingTotal : totalPending;
  const summaryRemaining =
    computedComparisonRows.length > 0 ? compRemainingTotal : totalRemaining;
  const summaryRatePct =
    summaryExpected > 0
      ? Math.min(100, Math.round((summaryCollected / summaryExpected) * 1000) / 10)
      : 0;

  return {
    centerName: safeCenterName,
    reportTitle,
    rangeLabel,
    generatedAtEth,
    searchFilter: trimmedFilter,
    periods,
    totals: {
      memberCount: memberMatrixRows.length,
      periodCount: computedComparisonRows.length,
      ledgerCount: ledgerRows.length,
      expectedETB: summaryExpected,
      collectedETB: summaryCollected,
      pendingETB: summaryPending,
      remainingETB: summaryRemaining,
      collectionRatePct: summaryRatePct,
    },
    memberContributionsTable: {
      title: lang === 'om' ? 'Gabaasa Hirmaannaa Miseensotaa' : 'Member Contributions Report',
      subtitle: memberSubtitle,
      columns: baseMemberColumns,
      rows: memberMatrixRows,
      totalsRow: memberTotalsRow,
    },
    periodComparisonTable: {
      title:
        lang === 'om'
          ? `Madaallii Waadaa fi Sassaabbii (${rangeLabel})`
          : `Period Pledges vs Actual Collected (${rangeLabel})`,
      subtitle: `${safeCenterName}  |  ${rangeLabel}  |  ${
        lang === 'om' ? 'Guyyaa' : 'Generated'
      }: ${generatedAtEth}${filterNote}`,
      columns: compColumns,
      rows: compRows,
      totalsRow: compTotalsRow,
    },
    paymentsLedgerTable: {
      title:
        lang === 'om'
          ? `Galmee Kaffaltiiwwanii (${rangeLabel})`
          : `Payments Collection Ledger (${rangeLabel})`,
      subtitle: `${safeCenterName}  |  ${rangeLabel}  |  ${ledgerItems.length} ${
        lang === 'om' ? 'Kaffaltiiwwan' : 'Transactions'
      }${filterNote}`,
      columns: ledgerColumns,
      rows: ledgerRows,
      totalsRow: ledgerTotalsRow,
    },
  };
}

/* ========================================================================== */
/* Professional Styled Excel (.xlsx) Worksheet Builder                        */
/* ========================================================================== */

const THIN_SLATE_BORDER = {
  top: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  left: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  right: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
};

const HEADER_BORDER = {
  top: { style: 'thin' as const, color: { rgb: '14243A' } },
  bottom: { style: 'medium' as const, color: { rgb: 'C6A15B' } },
  left: { style: 'thin' as const, color: { rgb: '334155' } },
  right: { style: 'thin' as const, color: { rgb: '334155' } },
};

const TOTALS_BORDER = {
  top: { style: 'medium' as const, color: { rgb: '14243A' } },
  bottom: { style: 'double' as const, color: { rgb: '14243A' } },
  left: { style: 'thin' as const, color: { rgb: 'C6A15B' } },
  right: { style: 'thin' as const, color: { rgb: 'C6A15B' } },
};

function buildStyledExcelSheet(centerName: string, table: SyncedTableModel): XLSXTypes.WorkSheet {
  const colCount = Math.max(1, table.columns.length);
  const lastColIdx = colCount - 1;

  const bannerRow = [centerName, ...new Array(colCount - 1).fill('')];
  const subtitleRow = [
    `${table.title}  —  ${table.subtitle}`,
    ...new Array(colCount - 1).fill(''),
  ];
  const spacerRow = new Array(colCount).fill('');
  const headerRow = table.columns.map((c) => c.header);

  const aoa: (string | number)[][] = [
    bannerRow,
    subtitleRow,
    spacerRow,
    headerRow,
    ...table.rows,
  ];
  if (table.totalsRow && table.rows.length > 0) {
    aoa.push(table.totalsRow);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Merge institutional header banners across full table width
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastColIdx } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastColIdx } },
  ];

  // Column widths & row heights
  ws['!cols'] = table.columns.map((c) => ({ wch: c.width }));
  const rowHeights: { hpt: number }[] = [
    { hpt: 28 },
    { hpt: 22 },
    { hpt: 8 },
    { hpt: 28 },
    ...table.rows.map(() => ({ hpt: 20 })),
  ];
  if (table.totalsRow && table.rows.length > 0) {
    rowHeights.push({ hpt: 24 });
  }
  ws['!rows'] = rowHeights;

  // Freeze institutional banner + header rows for spreadsheet navigation
  (ws as XLSXTypes.WorkSheet & { '!views'?: unknown[] })['!views'] = [
    { state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', activeCell: 'A5' },
  ];

  // Enable AutoFilter on Header Row + Data Rows (excluding totals row)
  const lastDataRowIdx = 3 + table.rows.length;
  if (table.rows.length > 0) {
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 3, c: 0 },
        e: { r: lastDataRowIdx, c: lastColIdx },
      }),
    };
  }

  // Style Row 0: Midnight Navy Banner + Gold Title
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '14243A' } },
      font: { name: 'Calibri', sz: 13, bold: true, color: { rgb: 'E7D5AC' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: { bottom: { style: 'thin', color: { rgb: 'C6A15B' } } },
    };
  }

  // Style Row 1: Royal Navy Metadata Strip
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 1, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '203B5B' } },
      font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: { bottom: { style: 'medium', color: { rgb: 'C6A15B' } } },
    };
  }

  // Style Row 3: Column Headers
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 3, c });
    const colDef = table.columns[c];
    const isNumeric = colDef.type !== 'text';
    if (!ws[addr]) ws[addr] = { t: 's', v: colDef.header };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '14243A' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: {
        horizontal: isNumeric ? 'right' : 'left',
        vertical: 'center',
        wrapText: true,
      },
      border: HEADER_BORDER,
    };
  }

  // Style Data Rows (Rows 4 .. 3 + table.rows.length)
  for (let i = 0; i < table.rows.length; i += 1) {
    const r = 4 + i;
    const zebraRgb = i % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      const colDef = table.columns[c];
      const isNumeric = colDef.type !== 'text';
      const numericVal = typeof cell.v === 'number' ? cell.v : Number(cell.v) || 0;

      let textRgb = '0F172A';
      let isBold = colDef.tone === 'emphasis';
      if (colDef.tone === 'positive' && numericVal > 0) {
        textRgb = '047857';
        isBold = true;
      } else if (colDef.tone === 'negative' && numericVal > 0) {
        textRgb = 'BE123C';
        isBold = true;
      } else if (colDef.tone === 'warning' && numericVal > 0) {
        textRgb = 'B45309';
      }

      let numFmt: string | undefined;
      if (colDef.type === 'currency') numFmt = '#,##0.00';
      else if (colDef.type === 'integer') numFmt = '#,##0';
      else if (colDef.type === 'percent') numFmt = '0.0';

      cell.s = {
        fill: { patternType: 'solid', fgColor: { rgb: zebraRgb } },
        font: { name: 'Calibri', sz: 9.5, bold: isBold, color: { rgb: textRgb } },
        alignment: {
          horizontal: isNumeric ? 'right' : 'left',
          vertical: 'center',
        },
        border: THIN_SLATE_BORDER,
        ...(numFmt ? { numFmt } : {}),
      };
    }
  }

  // Style Totals Row
  if (table.totalsRow && table.rows.length > 0) {
    const totalRowIdx = 4 + table.rows.length;
    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: totalRowIdx, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const colDef = table.columns[c];
      const isNumeric = colDef.type !== 'text' && ws[addr].v !== '';

      let numFmt: string | undefined;
      if (isNumeric) {
        if (colDef.type === 'currency') numFmt = '#,##0.00';
        else if (colDef.type === 'integer') numFmt = '#,##0';
        else if (colDef.type === 'percent') numFmt = '0.0';
      }

      ws[addr].s = {
        fill: { patternType: 'solid', fgColor: { rgb: 'F3E7CC' } },
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '14243A' } },
        alignment: {
          horizontal: isNumeric ? 'right' : 'left',
          vertical: 'center',
        },
        border: TOTALS_BORDER,
        ...(numFmt ? { numFmt } : {}),
      };
    }
  }

  return ws;
}

function buildExecutiveSummaryTable(
  model: SyncedPeriodRangeReportModel,
  lang: Language
): SyncedTableModel {
  return {
    title: lang === 'om' ? 'Cuunfaa Gabaasa Filatame' : 'Executive Report Summary',
    subtitle: `${model.rangeLabel}  |  ${lang === 'om' ? 'Guyyaa' : 'Generated'}: ${
      model.generatedAtEth
    }${model.searchFilter ? `  |  Filter: "${model.searchFilter}"` : ''}`,
    columns: [
      { header: lang === 'om' ? 'Safartuu / Ibsa' : 'Report Metric', width: 34, type: 'text', tone: 'emphasis' },
      { header: lang === 'om' ? 'Gatii / Lakkoofsa' : 'Value', width: 26, type: 'text' },
      { header: lang === 'om' ? 'Ibsa Dabalataa' : 'Notes', width: 38, type: 'text' },
    ],
    rows: [
      [lang === 'om' ? 'Dhaabbata' : 'Organization', model.centerName, ''],
      [lang === 'om' ? 'Yeroo Filatame' : 'Selected Date Range', model.rangeLabel, `${model.totals.periodCount} ${lang === 'om' ? "ji'a" : 'month(s)'}`],
      [lang === 'om' ? 'Calala Miseensaa' : 'Active Search Filter', model.searchFilter || (lang === 'om' ? 'Hunda (Calala malee)' : 'All members (unfiltered)'), ''],
      [lang === 'om' ? 'Baay\'ina Miseensotaa' : 'Members Included', model.totals.memberCount, ''],
      [lang === 'om' ? 'Baay\'ina Kaffaltiiwwanii' : 'Payment Transactions', model.totals.ledgerCount, ''],
      [lang === 'om' ? 'Karoora Waliigalaa (ETB)' : 'Total Expected Plan (ETB)', model.totals.expectedETB.toFixed(2), 'ETB'],
      [lang === 'om' ? 'Buusii Mirkanaa\'e (ETB)' : 'Verified Collected (ETB)', model.totals.collectedETB.toFixed(2), 'ETB'],
      [lang === 'om' ? 'Mirkaneessa Eega (ETB)' : 'Pending Verification (ETB)', model.totals.pendingETB.toFixed(2), 'ETB'],
      [lang === 'om' ? 'Haftee Hin Kaffalamin (ETB)' : 'Remaining Balance (ETB)', model.totals.remainingETB.toFixed(2), 'ETB'],
      [lang === 'om' ? 'Raawwii Sassaabbii (%)' : 'Collection Rate (%)', `${model.totals.collectionRatePct}%`, ''],
    ],
    totalsRow: null,
  };
}

export function downloadMemberContributionsExcel(params: SyncedPeriodRangeReportParams) {
  const model = buildSyncedPeriodRangeReportModel(params);
  const fileName =
    params.fileName ||
    `Al-Furqaan-Member-Contributions-${params.ethiopianYear}-EC.xlsx`;

  const wb = XLSX.utils.book_new();

  const wsSummary = buildStyledExcelSheet(
    model.centerName,
    buildExecutiveSummaryTable(model, params.lang)
  );
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');

  const wsMembers = buildStyledExcelSheet(model.centerName, model.memberContributionsTable);
  XLSX.utils.book_append_sheet(wb, wsMembers, 'Member Contributions');

  if (model.periodComparisonTable.rows.length > 0) {
    const wsComp = buildStyledExcelSheet(model.centerName, model.periodComparisonTable);
    XLSX.utils.book_append_sheet(wb, wsComp, 'Period Comparison');
  }

  if (model.paymentsLedgerTable.rows.length > 0) {
    const wsLedger = buildStyledExcelSheet(model.centerName, model.paymentsLedgerTable);
    XLSX.utils.book_append_sheet(wb, wsLedger, 'Payments Ledger');
  }

  XLSX.writeFile(wb, fileName);
}

export function downloadStyledSingleTableExcel(params: {
  centerName: string;
  sheetName: string;
  fileName: string;
  table: SyncedTableModel;
}) {
  const wb = XLSX.utils.book_new();
  const ws = buildStyledExcelSheet(params.centerName, params.table);
  XLSX.utils.book_append_sheet(wb, ws, params.sheetName.slice(0, 31) || 'Report');
  XLSX.writeFile(wb, params.fileName);
}

/* ========================================================================== */
/* Interactive Bordered Monthly Matrix Excel (.xlsx) Builder                  */
/* ========================================================================== */

export interface PledgeMatrixExcelParams {
  centerName: string;
  ethiopianYear: number;
  rows: MemberMonthlyTrackRow[];
  months?: string[];
  filterLabel?: string;
  lang: Language;
  fileName?: string;
}

export interface PeriodMatrixExcelRow {
  member: Member;
  periodAmounts: {
    label: string;
    paidETB: number;
    expectedETB?: number;
    status?: MatrixTrackCellStatus;
  }[];
  totalPaidETB: number;
}

export interface PeriodMatrixExcelParams {
  centerName: string;
  rangeLabel: string;
  periods: EthiopianPeriodRef[];
  rows: PeriodMatrixExcelRow[];
  filterLabel?: string;
  lang: Language;
  fileName?: string;
}

function makeGridBorder(opts?: {
  top?: 'thin' | 'medium' | 'double';
  bottom?: 'thin' | 'medium' | 'double';
  left?: 'thin' | 'medium';
  right?: 'thin' | 'medium';
  color?: string;
  topColor?: string;
  bottomColor?: string;
  leftColor?: string;
  rightColor?: string;
}) {
  const defColor = opts?.color || '94A3B8';
  return {
    top: { style: opts?.top || 'thin', color: { rgb: opts?.topColor || defColor } },
    bottom: { style: opts?.bottom || 'thin', color: { rgb: opts?.bottomColor || defColor } },
    left: { style: opts?.left || 'thin', color: { rgb: opts?.leftColor || defColor } },
    right: { style: opts?.right || 'thin', color: { rgb: opts?.rightColor || defColor } },
  };
}

function getMatrixStatusCellPalette(status: MatrixTrackCellStatus, isAltRow: boolean) {
  switch (status) {
    case 'paid':
      return {
        fillRgb: 'ECFDF5',
        fontRgb: '047857',
        borderColor: '86EFAC',
        bold: true,
      };
    case 'partial':
      return {
        fillRgb: 'FFFBEB',
        fontRgb: 'B45309',
        borderColor: 'FCD34D',
        bold: true,
      };
    case 'pending':
      return {
        fillRgb: 'EFF6FF',
        fontRgb: '1D4ED8',
        borderColor: '93C5FD',
        bold: true,
      };
    case 'unpaid_due':
      return {
        fillRgb: 'FFF1F2',
        fontRgb: 'BE123C',
        borderColor: 'FDA4AF',
        bold: true,
      };
    case 'upcoming':
      return {
        fillRgb: isAltRow ? 'F1F5F9' : 'F8FAFC',
        fontRgb: '64748B',
        borderColor: 'CBD5E1',
        bold: false,
      };
    default:
      return {
        fillRgb: isAltRow ? 'F8FAFC' : 'FFFFFF',
        fontRgb: '94A3B8',
        borderColor: 'CBD5E1',
        bold: false,
      };
  }
}

export function buildPledgeMatrixWorkbook(params: PledgeMatrixExcelParams): XLSXTypes.WorkBook {
  const {
    centerName,
    ethiopianYear,
    rows,
    months = [...ETHIOPIAN_MONTHS],
    filterLabel,
    lang,
  } = params;

  const t = TRANSLATIONS[lang];
  const safeCenterName = centerName || t.centerDefaultName;
  const generatedAtEth = formatEthiopianDate(new Date(), { withMonthName: true });
  const monthCount = months.length;

  // Columns:
  // 0:#, 1:MemberID, 2:FullName, 3:Phone, 4:Category, 5:MonthlyPledge
  // 6 .. 6+monthCount-1 : Months
  // 6+monthCount : PaidMonths
  // 7+monthCount : PendingETB
  // 8+monthCount : TotalPaidETB
  // 9+monthCount : ExpectedYearETB
  // 10+monthCount: UnpaidDueETB
  // 11+monthCount: AdherencePct
  const firstMonthColIdx = 6;
  const lastMonthColIdx = firstMonthColIdx + monthCount - 1;
  const paidMonthsColIdx = lastMonthColIdx + 1;
  const pendingColIdx = paidMonthsColIdx + 1;
  const totalPaidColIdx = pendingColIdx + 1;
  const expectedColIdx = totalPaidColIdx + 1;
  const unpaidDueColIdx = expectedColIdx + 1;
  const adherenceColIdx = unpaidDueColIdx + 1;
  const totalCols = adherenceColIdx + 1;
  const lastColIdx = totalCols - 1;

  const colHeaders: string[] = [
    '#',
    t.labels.memberCode,
    t.labels.fullName,
    t.labels.phone,
    lang === 'om' ? 'Garee' : 'Category',
    t.pledges.monthlyAmount,
    ...months,
    lang === 'om' ? "Ji'oota Kaffalame" : 'Paid Mo.',
    lang === 'om' ? 'Mirkaneessa Eegu (ETB)' : 'Pending (ETB)',
    lang === 'om' ? 'Ida’ama Kaffalame (ETB)' : 'Total Paid (ETB)',
    lang === 'om' ? 'Karoora Waggaa (ETB)' : 'Expected Year (ETB)',
    lang === 'om' ? 'Haftee Hin Kaffalamin (ETB)' : 'Unpaid Due (ETB)',
    t.pledges.adherenceCol,
  ];

  const firstDataRowIdx = 5; // 0-indexed Row 6 in Excel
  const lastDataRowIdx = Math.max(firstDataRowIdx, firstDataRowIdx + rows.length - 1);
  const totalsRowIdx = firstDataRowIdx + rows.length;
  const excelFirstDataRow = firstDataRowIdx + 1;
  const excelLastDataRow = lastDataRowIdx + 1;
  const excelTotalsRow = totalsRowIdx + 1;

  const firstMonthColLetter = XLSX.utils.encode_col(firstMonthColIdx);
  const lastMonthColLetter = XLSX.utils.encode_col(lastMonthColIdx);
  const totalPaidColLetter = XLSX.utils.encode_col(totalPaidColIdx);
  const expectedColLetter = XLSX.utils.encode_col(expectedColIdx);
  const unpaidDueColLetter = XLSX.utils.encode_col(unpaidDueColIdx);
  const adherenceColLetter = XLSX.utils.encode_col(adherenceColIdx);

  const emptyRow = () => new Array<string | number>(totalCols).fill('');

  // Row 0: Center Institutional Header
  const row0 = emptyRow();
  row0[0] = `${safeCenterName}  |  ${t.pledges.matrixTitle} (${ethiopianYear} E.C.)`;

  // Row 1: Report Context & Filter Strip
  const row1 = emptyRow();
  row1[0] = [
    `${lang === 'om' ? 'Bara' : 'Year'}: ${ethiopianYear} E.C.`,
    `${lang === 'om' ? 'Miseensota' : 'Members'}: ${rows.length}`,
    filterLabel ? `${lang === 'om' ? 'Calala' : 'Filter'}: ${filterLabel}` : null,
    `${lang === 'om' ? 'Guyyaa Qophaa’e' : 'Generated'}: ${generatedAtEth}`,
  ]
    .filter(Boolean)
    .join('   |   ');

  // Row 2: Executive KPI Summary Strip (Formula-linked when data exists)
  const row2 = emptyRow();
  row2[0] = lang === 'om' ? 'CUUNFAA:' : 'SUMMARY:';
  row2[1] = rows.length;
  row2[2] = lang === 'om' ? 'Miseensota Galmaa’an' : 'Members in Matrix';
  row2[3] = lang === 'om' ? 'Karoora (ETB):' : 'Expected (ETB):';
  row2[4] = 0;
  row2[5] = lang === 'om' ? 'Raawwii (ETB):' : 'Total Paid (ETB):';
  row2[6] = 0;
  row2[7] = lang === 'om' ? 'Haftee (ETB):' : 'Unpaid Due (ETB):';
  row2[8] = 0;
  row2[9] = lang === 'om' ? 'Raawwii %:' : 'Adherence %:';
  row2[10] = 0;

  // Row 3: Spacer
  const row3 = emptyRow();

  // Row 4: Interactive Table Header
  const row4 = colHeaders;

  const dataRows: (string | number)[][] = rows.map((row, idx) => {
    const monthValues = months.map((mName) => {
      const cell = row.cells.find((c) => c.month === mName);
      if (!cell) return 0;
      if (cell.paidETB > 0) return cell.paidETB;
      if (cell.status === 'unpaid_due' || cell.status === 'pending') return 0;
      return '';
    });

    return [
      idx + 1,
      row.member.memberId,
      row.member.fullName,
      row.member.phoneNumber || '',
      t.memberCategories[row.category] || row.category,
      row.baselineMonthlyETB,
      ...monthValues,
      row.paidMonthsCount,
      row.pendingTotalETB,
      row.paidTotalETB,
      row.expectedTotalETB,
      row.unpaidDueTotalETB,
      row.adherencePct / 100,
    ];
  });

  const totalsRow: (string | number)[] = emptyRow();
  totalsRow[0] = '';
  totalsRow[1] = lang === 'om' ? 'WALIIGALA' : 'TOTAL';
  totalsRow[2] = `${rows.length} ${lang === 'om' ? 'Miseensota' : 'Members'}`;
  totalsRow[3] = '';
  totalsRow[4] = '';
  totalsRow[5] = addETB(...rows.map((r) => r.baselineMonthlyETB));
  months.forEach((mName, mIdx) => {
    totalsRow[firstMonthColIdx + mIdx] = addETB(
      ...rows.map((r) => r.cells.find((c) => c.month === mName)?.paidETB || 0)
    );
  });
  totalsRow[paidMonthsColIdx] = rows.reduce((s, r) => s + r.paidMonthsCount, 0);
  totalsRow[pendingColIdx] = addETB(...rows.map((r) => r.pendingTotalETB));
  totalsRow[totalPaidColIdx] = addETB(...rows.map((r) => r.paidTotalETB));
  totalsRow[expectedColIdx] = addETB(...rows.map((r) => r.expectedTotalETB));
  totalsRow[unpaidDueColIdx] = addETB(...rows.map((r) => r.unpaidDueTotalETB));
  const grandExpected = addETB(...rows.map((r) => r.expectedTotalETB));
  const grandPaid = addETB(...rows.map((r) => r.paidTotalETB));
  totalsRow[adherenceColIdx] = grandExpected > 0 ? Math.min(1, grandPaid / grandExpected) : 0;

  const aoa: (string | number)[][] = [row0, row1, row2, row3, row4, ...dataRows];
  if (rows.length > 0) {
    aoa.push(totalsRow);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Merge institutional header & KPI label groups cleanly
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastColIdx } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastColIdx } },
  ];

  // Column widths sized cleanly for readability and zero truncation
  ws['!cols'] = [
    { wch: 5 }, // #
    { wch: 14 }, // Member ID
    { wch: 26 }, // Full Name
    { wch: 16 }, // Phone
    { wch: 17 }, // Category
    { wch: 16 }, // Monthly Pledge
    ...months.map(() => ({ wch: 13 })),
    { wch: 12 }, // Paid Months
    { wch: 16 }, // Pending
    { wch: 18 }, // Total Paid
    { wch: 18 }, // Expected Year
    { wch: 18 }, // Unpaid Due
    { wch: 14 }, // Adherence %
  ];

  const rowHeights: { hpt: number }[] = [
    { hpt: 30 }, // Row 0 Banner
    { hpt: 22 }, // Row 1 Filter/Meta
    { hpt: 24 }, // Row 2 Executive KPI Strip
    { hpt: 8 }, // Row 3 Spacer
    { hpt: 30 }, // Row 4 Table Headers
    ...rows.map(() => ({ hpt: 21 })),
  ];
  if (rows.length > 0) {
    rowHeights.push({ hpt: 25 }); // Totals Row
  }
  ws['!rows'] = rowHeights;

  // Freeze professional header + first 3 columns (#, Member ID, Full Name)
  (ws as XLSXTypes.WorkSheet & { '!views'?: unknown[] })['!views'] = [
    {
      state: 'frozen',
      xSplit: 3,
      ySplit: 5,
      topLeftCell: 'D6',
      activeCell: 'D6',
    },
  ];

  // Interactive Excel AutoFilter covering header row (row 4) through last member row
  if (rows.length > 0) {
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 4, c: 0 },
        e: { r: lastDataRowIdx, c: lastColIdx },
      }),
    };
  }

  // Style Row 0: Deep Midnight Navy Institutional Title
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '14243A' } },
      font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: 'E7D5AC' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: makeGridBorder({
        top: 'medium',
        bottom: 'thin',
        left: c === 0 ? 'medium' : 'thin',
        right: c === lastColIdx ? 'medium' : 'thin',
        topColor: '14243A',
        bottomColor: 'C6A15B',
        leftColor: '14243A',
        rightColor: '14243A',
      }),
    };
  }

  // Style Row 1: Royal Navy Subtitle & Metadata
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 1, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '203B5B' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: makeGridBorder({
        top: 'thin',
        bottom: 'medium',
        left: c === 0 ? 'medium' : 'thin',
        right: c === lastColIdx ? 'medium' : 'thin',
        topColor: 'C6A15B',
        bottomColor: 'C6A15B',
        leftColor: '14243A',
        rightColor: '14243A',
      }),
    };
  }

  // Wire Live Executive KPI Formulas in Row 2 (pointing to Totals Row)
  if (rows.length > 0) {
    ws[XLSX.utils.encode_cell({ r: 2, c: 4 })] = {
      t: 'n',
      v: grandExpected,
      f: `${expectedColLetter}${excelTotalsRow}`,
    };
    ws[XLSX.utils.encode_cell({ r: 2, c: 6 })] = {
      t: 'n',
      v: grandPaid,
      f: `${totalPaidColLetter}${excelTotalsRow}`,
    };
    ws[XLSX.utils.encode_cell({ r: 2, c: 8 })] = {
      t: 'n',
      v: addETB(...rows.map((r) => r.unpaidDueTotalETB)),
      f: `${unpaidDueColLetter}${excelTotalsRow}`,
    };
    ws[XLSX.utils.encode_cell({ r: 2, c: 10 })] = {
      t: 'n',
      v: grandExpected > 0 ? Math.min(1, grandPaid / grandExpected) : 0,
      f: `${adherenceColLetter}${excelTotalsRow}`,
    };
  }

  // Style Row 2: Bordered KPI Header Bar
  const kpiValueCols = new Set([1, 4, 6, 8, 10]);
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 2, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    const isVal = kpiValueCols.has(c);
    const numFmt =
      c === 1
        ? '#,##0'
        : c === 10
        ? '0.0%'
        : c === 4 || c === 6 || c === 8
        ? '#,##0.00'
        : undefined;
    const valColor =
      c === 6 ? '047857' : c === 8 ? 'BE123C' : c === 10 ? '1E3A8A' : '14243A';

    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: isVal ? 'FFFFFF' : 'F8F4EA' } },
      font: {
        name: 'Calibri',
        sz: isVal ? 10.5 : 9.5,
        bold: true,
        color: { rgb: isVal ? valColor : '334155' },
      },
      alignment: {
        horizontal: isVal ? 'right' : c === 0 ? 'left' : 'right',
        vertical: 'center',
      },
      border: makeGridBorder({
        top: 'thin',
        bottom: 'medium',
        left: c === 0 ? 'medium' : 'thin',
        right: c === lastColIdx ? 'medium' : 'thin',
        color: 'CBD5E1',
        bottomColor: 'C6A15B',
        leftColor: c === 0 ? '14243A' : 'CBD5E1',
        rightColor: c === lastColIdx ? '14243A' : 'CBD5E1',
      }),
      ...(numFmt ? { numFmt } : {}),
    };
  }

  // Style Row 4: Interactive Table Header Row
  for (let c = 0; c <= lastColIdx; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 4, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: colHeaders[c] || '' };
    const isCentered = c === 0 || c === paidMonthsColIdx || (c >= firstMonthColIdx && c <= lastMonthColIdx);
    const isRight = c === 5 || (c >= pendingColIdx && c <= adherenceColIdx && c !== paidMonthsColIdx);
    ws[addr].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '0B1F3A' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: {
        horizontal: isRight ? 'right' : isCentered ? 'center' : 'left',
        vertical: 'center',
        wrapText: true,
      },
      border: makeGridBorder({
        top: 'medium',
        bottom: 'medium',
        left: c === 0 ? 'medium' : 'thin',
        right: c === lastColIdx ? 'medium' : 'thin',
        topColor: '14243A',
        bottomColor: 'C6A15B',
        leftColor: c === 0 ? '14243A' : '334155',
        rightColor: c === lastColIdx ? '14243A' : '334155',
      }),
    };
  }

  // Style Data Rows with All-Around Borders + Semantic Matrix Colors + Interactive Excel Formulas
  for (let i = 0; i < rows.length; i += 1) {
    const r = firstDataRowIdx + i;
    const excelRowNum = r + 1;
    const isAltRow = i % 2 === 1;
    const zebraRgb = isAltRow ? 'F8FAFC' : 'FFFFFF';
    const rowObj = rows[i];

    // Attach dynamic formulas on Paid Months, Total Paid, and Adherence %
    const monthRange = `${firstMonthColLetter}${excelRowNum}:${lastMonthColLetter}${excelRowNum}`;
    ws[XLSX.utils.encode_cell({ r, c: paidMonthsColIdx })] = {
      t: 'n',
      v: rowObj.paidMonthsCount,
      f: `COUNTIF(${monthRange},">0")`,
    };
    ws[XLSX.utils.encode_cell({ r, c: totalPaidColIdx })] = {
      t: 'n',
      v: rowObj.paidTotalETB,
      f: `SUM(${monthRange})`,
    };
    ws[XLSX.utils.encode_cell({ r, c: adherenceColIdx })] = {
      t: 'n',
      v: rowObj.adherencePct / 100,
      f: `IF(${expectedColLetter}${excelRowNum}>0,MIN(1,${totalPaidColLetter}${excelRowNum}/${expectedColLetter}${excelRowNum}),0)`,
    };

    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const cell = ws[addr];

      const isMonthCol = c >= firstMonthColIdx && c <= lastMonthColIdx;
      let fillRgb = zebraRgb;
      let fontRgb = '0F172A';
      let borderColor = 'CBD5E1';
      let bold = c === 1 || c === 2 || c === totalPaidColIdx || c === adherenceColIdx;
      let horizontal: 'left' | 'center' | 'right' = 'left';
      let numFmt: string | undefined;

      if (c === 0) {
        horizontal = 'center';
        fontRgb = '64748B';
        numFmt = '0';
      } else if (c === 1) {
        fontRgb = '1E3A8A';
      } else if (c === 5) {
        horizontal = 'right';
        numFmt = '#,##0.00';
      } else if (isMonthCol) {
        horizontal = 'right';
        const mName = months[c - firstMonthColIdx];
        const trackCell = rowObj.cells.find((item) => item.month === mName);
        const palette = getMatrixStatusCellPalette(trackCell?.status || 'none', isAltRow);
        fillRgb = palette.fillRgb;
        fontRgb = palette.fontRgb;
        borderColor = palette.borderColor;
        bold = palette.bold;
        if (typeof cell.v === 'number') {
          numFmt = '#,##0.00';
        }
      } else if (c === paidMonthsColIdx) {
        horizontal = 'center';
        numFmt = '0';
      } else if (c === pendingColIdx) {
        horizontal = 'right';
        numFmt = '#,##0.00';
        if (rowObj.pendingTotalETB > 0) {
          fontRgb = '1D4ED8';
          bold = true;
        }
      } else if (c === totalPaidColIdx) {
        horizontal = 'right';
        numFmt = '#,##0.00';
        fontRgb = '047857';
      } else if (c === expectedColIdx) {
        horizontal = 'right';
        numFmt = '#,##0.00';
      } else if (c === unpaidDueColIdx) {
        horizontal = 'right';
        numFmt = '#,##0.00';
        if (rowObj.unpaidDueTotalETB > 0) {
          fontRgb = 'BE123C';
          bold = true;
        }
      } else if (c === adherenceColIdx) {
        horizontal = 'right';
        numFmt = '0.0%';
        fontRgb =
          rowObj.adherencePct >= 100
            ? '047857'
            : rowObj.adherencePct >= 50
            ? 'B45309'
            : 'BE123C';
      }

      cell.s = {
        fill: { patternType: 'solid', fgColor: { rgb: fillRgb } },
        font: { name: 'Calibri', sz: 9.5, bold, color: { rgb: fontRgb } },
        alignment: { horizontal, vertical: 'center' },
        border: makeGridBorder({
          top: 'thin',
          bottom: 'thin',
          left: c === 0 ? 'medium' : 'thin',
          right: c === lastColIdx ? 'medium' : 'thin',
          color: borderColor,
          leftColor: c === 0 ? '14243A' : borderColor,
          rightColor: c === lastColIdx ? '14243A' : borderColor,
        }),
        ...(numFmt ? { numFmt } : {}),
      };
    }
  }

  // Style Grand Totals Footer Row with Live SUM Formulas & Double Bottom Border
  if (rows.length > 0) {
    const sumCols = [
      5,
      ...months.map((_, mIdx) => firstMonthColIdx + mIdx),
      paidMonthsColIdx,
      pendingColIdx,
      totalPaidColIdx,
      expectedColIdx,
      unpaidDueColIdx,
    ];

    sumCols.forEach((cIdx) => {
      const colLetter = XLSX.utils.encode_col(cIdx);
      const addr = XLSX.utils.encode_cell({ r: totalsRowIdx, c: cIdx });
      const prevVal = typeof ws[addr]?.v === 'number' ? (ws[addr].v as number) : 0;
      ws[addr] = {
        t: 'n',
        v: prevVal,
        f: `SUM(${colLetter}${excelFirstDataRow}:${colLetter}${excelLastDataRow})`,
      };
    });

    ws[XLSX.utils.encode_cell({ r: totalsRowIdx, c: adherenceColIdx })] = {
      t: 'n',
      v: grandExpected > 0 ? Math.min(1, grandPaid / grandExpected) : 0,
      f: `IF(${expectedColLetter}${excelTotalsRow}>0,MIN(1,${totalPaidColLetter}${excelTotalsRow}/${expectedColLetter}${excelTotalsRow}),0)`,
    };

    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: totalsRowIdx, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const isRight = c === 5 || (c >= firstMonthColIdx && c <= adherenceColIdx && c !== paidMonthsColIdx);
      const isCenter = c === paidMonthsColIdx;
      const numFmt =
        c === paidMonthsColIdx
          ? '#,##0'
          : c === adherenceColIdx
          ? '0.0%'
          : c === 5 || (c >= firstMonthColIdx && c <= unpaidDueColIdx)
          ? '#,##0.00'
          : undefined;

      ws[addr].s = {
        fill: { patternType: 'solid', fgColor: { rgb: 'F3E7CC' } },
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '14243A' } },
        alignment: {
          horizontal: isRight ? 'right' : isCenter ? 'center' : 'left',
          vertical: 'center',
        },
        border: makeGridBorder({
          top: 'medium',
          bottom: 'double',
          left: c === 0 ? 'medium' : 'thin',
          right: c === lastColIdx ? 'medium' : 'thin',
          topColor: '14243A',
          bottomColor: '14243A',
          leftColor: c === 0 ? '14243A' : 'C6A15B',
          rightColor: c === lastColIdx ? '14243A' : 'C6A15B',
        }),
        ...(numFmt ? { numFmt } : {}),
      };
    }
  }

  // Sheet 2: Interactive Monthly Summary Table
  const summaryTable: SyncedTableModel = {
    title: lang === 'om' ? "Cuunfaa Sassaabbii Ji'oota 12" : '12-Month Matrix Summary',
    subtitle: `${ethiopianYear} E.C.${filterLabel ? `  |  ${filterLabel}` : ''}  |  ${generatedAtEth}`,
    columns: [
      { header: '#', width: 6, type: 'integer' },
      { header: t.labels.ethiopianMonth, width: 18, type: 'text', tone: 'emphasis' },
      { header: lang === 'om' ? 'Kaffalan' : 'Paid Members', width: 16, type: 'integer', tone: 'positive' },
      { header: lang === 'om' ? 'Haftee / Gartokkee' : 'Due / Partial', width: 16, type: 'integer', tone: 'negative' },
      { header: t.collections.expectedTotal, width: 20, type: 'currency' },
      { header: t.collections.verifiedCollected, width: 20, type: 'currency', tone: 'positive' },
      { header: t.collections.collectionRate, width: 16, type: 'percent', tone: 'emphasis' },
    ],
    rows: months.map((mName, idx) => {
      const mExp = addETB(...rows.map((r) => r.cells.find((c) => c.month === mName)?.expectedETB || 0));
      const mPaid = addETB(...rows.map((r) => r.cells.find((c) => c.month === mName)?.paidETB || 0));
      const paidCnt = rows.filter((r) => r.cells.find((c) => c.month === mName)?.status === 'paid').length;
      const dueCnt = rows.filter((r) => {
        const st = r.cells.find((c) => c.month === mName)?.status;
        return st === 'unpaid_due' || st === 'partial';
      }).length;
      const pct = mExp > 0 ? Math.min(100, Math.round((mPaid / mExp) * 1000) / 10) : 0;
      return [idx + 1, mName, paidCnt, dueCnt, mExp, mPaid, pct];
    }),
    totalsRow: [
      '',
      lang === 'om' ? 'WALIIGALA' : 'TOTAL',
      rows.reduce((s, r) => s + r.paidMonthsCount, 0),
      rows.reduce((s, r) => s + r.unpaidDueMonthsCount + r.partialMonthsCount, 0),
      grandExpected,
      grandPaid,
      grandExpected > 0 ? Math.min(100, Math.round((grandPaid / grandExpected) * 1000) / 10) : 0,
    ],
  };
  const wsMonthlySummary = buildStyledExcelSheet(safeCenterName, summaryTable);

  // Sheet 3: Bordered Color Legend & Interactive Table Guide
  const legendTable: SyncedTableModel = {
    title: lang === 'om' ? 'Ibsa Bifa & Qajeelfama Gabatee' : 'Status Legend & Interactive Table Guide',
    subtitle: `${safeCenterName}  |  ${ethiopianYear} E.C.`,
    columns: [
      { header: lang === 'om' ? 'Haala' : 'Status', width: 22, type: 'text', tone: 'emphasis' },
      { header: lang === 'om' ? 'Bifa Seelii' : 'Cell Color', width: 20, type: 'text' },
      { header: lang === 'om' ? 'Hiika Isaa' : 'Meaning', width: 58, type: 'text' },
    ],
    rows: [
      [
        t.pledges.paidStatus,
        'Emerald Green',
        lang === 'om'
          ? 'Waadaan ji’a kanaa guutummaatti kaffalamee mirkanaa’eera.'
          : 'Monthly pledge fully paid and verified.',
      ],
      [
        t.pledges.partialStatus,
        'Amber Gold',
        lang === 'om'
          ? 'Kaffaltiin gartokkee galmaa’eera; hafteen ni jira.'
          : 'Partial payment verified; remaining balance still due.',
      ],
      [
        t.pledges.pendingStatus,
        'Sky Blue',
        lang === 'om'
          ? 'Ragaan kaffaltii ergamee mirkaneessa eegaa jira.'
          : 'Payment recorded and awaiting Finance Officer verification.',
      ],
      [
        t.pledges.unpaidDueStatus,
        'Rose Crimson',
        lang === 'om'
          ? 'Guyyaan kaffaltii (Guyyaa 20) darbee kaffaltiin hin galmoofne.'
          : 'Past Day-20 grace window with unpaid balance due.',
      ],
      [
        t.pledges.upcomingStatus,
        'Neutral Slate',
        lang === 'om'
          ? 'Ji’a gara fuulduraa ykn yeroon kaffaltii isaa hin geenye.'
          : 'Upcoming future Ethiopian month within the pledge cycle.',
      ],
    ],
    totalsRow: null,
  };
  const wsLegend = buildStyledExcelSheet(safeCenterName, legendTable);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Gabatee Ji'aa Matrix");
  XLSX.utils.book_append_sheet(wb, wsMonthlySummary, 'Monthly Summary');
  XLSX.utils.book_append_sheet(wb, wsLegend, 'Legend & Guide');
  return wb;
}

export function downloadPledgeMatrixExcel(params: PledgeMatrixExcelParams): void {
  const wb = buildPledgeMatrixWorkbook(params);
  const fileName =
    params.fileName || `Al-Furqaan-Gabatee-Jaa-Matrix-${params.ethiopianYear}-EC.xlsx`;
  XLSX.writeFile(wb, fileName);
}

export function buildPeriodMatrixWorkbook(params: PeriodMatrixExcelParams): XLSXTypes.WorkBook {
  const { centerName, rangeLabel, periods, rows, filterLabel, lang } = params;
  const t = TRANSLATIONS[lang];
  const safeCenterName = centerName || t.centerDefaultName;
  const generatedAtEth = formatEthiopianDate(new Date(), { withMonthName: true });

  const firstPeriodCol = 5;
  const lastPeriodCol = firstPeriodCol + periods.length - 1;
  const totalCol = lastPeriodCol + 1;
  const totalCols = totalCol + 1;
  const lastColIdx = totalCols - 1;

  const firstDataRowIdx = 4;
  const lastDataRowIdx = Math.max(firstDataRowIdx, firstDataRowIdx + rows.length - 1);
  const totalsRowIdx = firstDataRowIdx + rows.length;
  const excelFirstDataRow = firstDataRowIdx + 1;
  const excelLastDataRow = lastDataRowIdx + 1;

  const firstPeriodLetter = XLSX.utils.encode_col(firstPeriodCol);
  const lastPeriodLetter = XLSX.utils.encode_col(lastPeriodCol);

  const emptyRow = () => new Array<string | number>(totalCols).fill('');
  const row0 = emptyRow();
  row0[0] = `${safeCenterName}  |  ${t.labels.monthlyMatrix} (${rangeLabel})`;
  const row1 = emptyRow();
  row1[0] = [
    `${lang === 'om' ? 'Yeroo' : 'Period'}: ${rangeLabel}`,
    `${lang === 'om' ? 'Miseensota' : 'Members'}: ${rows.length}`,
    filterLabel ? `${lang === 'om' ? 'Calala' : 'Filter'}: ${filterLabel}` : null,
    `${lang === 'om' ? 'Guyyaa' : 'Generated'}: ${generatedAtEth}`,
  ]
    .filter(Boolean)
    .join('   |   ');
  const row2 = emptyRow();
  const headerRow: string[] = [
    '#',
    t.labels.memberCode,
    t.labels.fullName,
    t.labels.phone,
    lang === 'om' ? 'Garee' : 'Category',
    ...periods.map((p) => `${p.month} ${p.year}`),
    t.kpi.totalCollected,
  ];

  const dataRows: (string | number)[][] = rows.map((r, idx) => [
    idx + 1,
    r.member.memberId,
    r.member.fullName,
    r.member.phoneNumber || '',
    t.memberCategories[r.member.category || 'other'] || r.member.category || '',
    ...periods.map((p) => {
      const hit = r.periodAmounts.find((pa) => pa.label === `${p.year}__${p.month}`);
      return hit && hit.paidETB > 0 ? hit.paidETB : 0;
    }),
    r.totalPaidETB,
  ]);

  const totalsRow: (string | number)[] = emptyRow();
  totalsRow[1] = lang === 'om' ? 'WALIIGALA' : 'TOTAL';
  totalsRow[2] = `${rows.length} ${lang === 'om' ? 'Miseensota' : 'Members'}`;
  periods.forEach((p, idx) => {
    totalsRow[firstPeriodCol + idx] = addETB(
      ...rows.map((r) => r.periodAmounts.find((pa) => pa.label === `${p.year}__${p.month}`)?.paidETB || 0)
    );
  });
  totalsRow[totalCol] = addETB(...rows.map((r) => r.totalPaidETB));

  const aoa: (string | number)[][] = [row0, row1, row2, headerRow, ...dataRows];
  if (rows.length > 0) {
    aoa.push(totalsRow);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastColIdx } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastColIdx } },
  ];
  ws['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 26 },
    { wch: 16 },
    { wch: 17 },
    ...periods.map(() => ({ wch: 15 })),
    { wch: 19 },
  ];
  const rowHeights: { hpt: number }[] = [
    { hpt: 30 },
    { hpt: 22 },
    { hpt: 8 },
    { hpt: 28 },
    ...rows.map(() => ({ hpt: 20 })),
  ];
  if (rows.length > 0) rowHeights.push({ hpt: 24 });
  ws['!rows'] = rowHeights;

  (ws as XLSXTypes.WorkSheet & { '!views'?: unknown[] })['!views'] = [
    { state: 'frozen', xSplit: 3, ySplit: 4, topLeftCell: 'D5', activeCell: 'D5' },
  ];
  if (rows.length > 0) {
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 3, c: 0 },
        e: { r: lastDataRowIdx, c: lastColIdx },
      }),
    };
  }

  for (let c = 0; c <= lastColIdx; c += 1) {
    const a0 = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[a0]) ws[a0] = { t: 's', v: '' };
    ws[a0].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '14243A' } },
      font: { name: 'Calibri', sz: 13.5, bold: true, color: { rgb: 'E7D5AC' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: makeGridBorder({ bottom: 'thin', bottomColor: 'C6A15B', color: '14243A' }),
    };

    const a1 = XLSX.utils.encode_cell({ r: 1, c });
    if (!ws[a1]) ws[a1] = { t: 's', v: '' };
    ws[a1].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '203B5B' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: makeGridBorder({ bottom: 'medium', bottomColor: 'C6A15B', color: '203B5B' }),
    };

    const a3 = XLSX.utils.encode_cell({ r: 3, c });
    if (!ws[a3]) ws[a3] = { t: 's', v: headerRow[c] || '' };
    ws[a3].s = {
      fill: { patternType: 'solid', fgColor: { rgb: '0B1F3A' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: {
        horizontal: c >= firstPeriodCol ? 'right' : c === 0 ? 'center' : 'left',
        vertical: 'center',
        wrapText: true,
      },
      border: makeGridBorder({
        top: 'medium',
        bottom: 'medium',
        left: c === 0 ? 'medium' : 'thin',
        right: c === lastColIdx ? 'medium' : 'thin',
        topColor: '14243A',
        bottomColor: 'C6A15B',
        leftColor: c === 0 ? '14243A' : '334155',
        rightColor: c === lastColIdx ? '14243A' : '334155',
      }),
    };
  }

  for (let i = 0; i < rows.length; i += 1) {
    const r = firstDataRowIdx + i;
    const excelRowNum = r + 1;
    const isAlt = i % 2 === 1;
    const zebraRgb = isAlt ? 'F8FAFC' : 'FFFFFF';

    ws[XLSX.utils.encode_cell({ r, c: totalCol })] = {
      t: 'n',
      v: rows[i].totalPaidETB,
      f: `SUM(${firstPeriodLetter}${excelRowNum}:${lastPeriodLetter}${excelRowNum})`,
    };

    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const cell = ws[addr];
      const numVal = typeof cell.v === 'number' ? cell.v : 0;
      const isPeriod = c >= firstPeriodCol && c <= lastPeriodCol;
      const fillRgb = isPeriod && numVal > 0 ? 'ECFDF5' : zebraRgb;
      const fontRgb =
        c === totalCol || (isPeriod && numVal > 0)
          ? '047857'
          : isPeriod
          ? '94A3B8'
          : c === 1
          ? '1E3A8A'
          : '0F172A';
      const borderColor = isPeriod && numVal > 0 ? '86EFAC' : 'CBD5E1';

      cell.s = {
        fill: { patternType: 'solid', fgColor: { rgb: fillRgb } },
        font: {
          name: 'Calibri',
          sz: 9.5,
          bold: c === 1 || c === 2 || c === totalCol || (isPeriod && numVal > 0),
          color: { rgb: fontRgb },
        },
        alignment: {
          horizontal: c >= firstPeriodCol ? 'right' : c === 0 ? 'center' : 'left',
          vertical: 'center',
        },
        border: makeGridBorder({
          top: 'thin',
          bottom: 'thin',
          left: c === 0 ? 'medium' : 'thin',
          right: c === lastColIdx ? 'medium' : 'thin',
          color: borderColor,
          leftColor: c === 0 ? '14243A' : borderColor,
          rightColor: c === lastColIdx ? '14243A' : borderColor,
        }),
        ...(c >= firstPeriodCol ? { numFmt: '#,##0.00' } : {}),
      };
    }
  }

  if (rows.length > 0) {
    for (let c = firstPeriodCol; c <= totalCol; c += 1) {
      const colLetter = XLSX.utils.encode_col(c);
      const addr = XLSX.utils.encode_cell({ r: totalsRowIdx, c });
      const val = typeof ws[addr]?.v === 'number' ? (ws[addr].v as number) : 0;
      ws[addr] = {
        t: 'n',
        v: val,
        f: `SUM(${colLetter}${excelFirstDataRow}:${colLetter}${excelLastDataRow})`,
      };
    }

    for (let c = 0; c <= lastColIdx; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: totalsRowIdx, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      ws[addr].s = {
        fill: { patternType: 'solid', fgColor: { rgb: 'F3E7CC' } },
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '14243A' } },
        alignment: {
          horizontal: c >= firstPeriodCol ? 'right' : 'left',
          vertical: 'center',
        },
        border: makeGridBorder({
          top: 'medium',
          bottom: 'double',
          left: c === 0 ? 'medium' : 'thin',
          right: c === lastColIdx ? 'medium' : 'thin',
          topColor: '14243A',
          bottomColor: '14243A',
          leftColor: c === 0 ? '14243A' : 'C6A15B',
          rightColor: c === lastColIdx ? '14243A' : 'C6A15B',
        }),
        ...(c >= firstPeriodCol ? { numFmt: '#,##0.00' } : {}),
      };
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Matrix');
  return wb;
}

export function downloadPeriodMatrixExcel(params: PeriodMatrixExcelParams): void {
  const wb = buildPeriodMatrixWorkbook(params);
  const slug = params.rangeLabel.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  const fileName = params.fileName || `Al-Furqaan-Period-Matrix-${slug}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/* ========================================================================== */
/* Professional Synced CSV Exporter                                           */
/* ========================================================================== */

function escapeCSVCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatCSVTableSection(
  sectionLabel: string,
  table: SyncedTableModel
): string[] {
  const lines: string[] = [];
  lines.push([sectionLabel, table.title].map(escapeCSVCell).join(','));
  lines.push(table.columns.map((c) => escapeCSVCell(c.header)).join(','));
  for (const row of table.rows) {
    lines.push(row.map(escapeCSVCell).join(','));
  }
  if (table.totalsRow && table.rows.length > 0) {
    lines.push(table.totalsRow.map(escapeCSVCell).join(','));
  }
  return lines;
}

export function buildSyncedPeriodRangeCSVString(params: SyncedPeriodRangeReportParams): string {
  const model = buildSyncedPeriodRangeReportModel(params);
  const { lang } = params;

  const lines: string[] = [
    [
      lang === 'om' ? 'Dhaabbata' : 'Organization',
      model.centerName,
      lang === 'om' ? 'Gabaasa' : 'Report',
      model.reportTitle,
    ]
      .map(escapeCSVCell)
      .join(','),
    [
      lang === 'om' ? 'Yeroo Filatame' : 'Period Range',
      model.rangeLabel,
      lang === 'om' ? 'Guyyaa Qophaa\'e' : 'Generated (E.C.)',
      model.generatedAtEth,
      ...(model.searchFilter
        ? [lang === 'om' ? 'Calala Miseensaa' : 'Member Filter', model.searchFilter]
        : []),
    ]
      .map(escapeCSVCell)
      .join(','),
    [
      lang === 'om' ? 'Cuunfaa Waliigalaa' : 'Executive Summary',
      `${lang === 'om' ? 'Miseensota' : 'Members'}: ${model.totals.memberCount}`,
      `${lang === 'om' ? 'Karoora' : 'Expected ETB'}: ${model.totals.expectedETB.toFixed(2)}`,
      `${lang === 'om' ? 'Raawwii Mirkanaa\'e' : 'Verified Collected ETB'}: ${model.totals.collectedETB.toFixed(2)}`,
      `${lang === 'om' ? 'Mirkaneessa Eega' : 'Pending ETB'}: ${model.totals.pendingETB.toFixed(2)}`,
      `${lang === 'om' ? 'Haftee' : 'Remaining ETB'}: ${model.totals.remainingETB.toFixed(2)}`,
      `${lang === 'om' ? 'Raawwii (%)' : 'Rate (%)'}: ${model.totals.collectionRatePct}%`,
    ]
      .map(escapeCSVCell)
      .join(','),
    '',
  ];

  if (model.periodComparisonTable.rows.length > 0) {
    lines.push(
      ...formatCSVTableSection(
        lang === 'om' ? '[KUTAA 1] MADAALLII YEROO' : '[SECTION 1] PERIOD COMPARISON SUMMARY',
        model.periodComparisonTable
      )
    );
    lines.push('');
  }

  lines.push(
    ...formatCSVTableSection(
      lang === 'om' ? '[KUTAA 2] GABATEE HIRMAANNAA MISEENSOTAA' : '[SECTION 2] MEMBER CONTRIBUTIONS MATRIX',
      model.memberContributionsTable
    )
  );

  if (model.paymentsLedgerTable.rows.length > 0) {
    lines.push('');
    lines.push(
      ...formatCSVTableSection(
        lang === 'om' ? '[KUTAA 3] GALMEE KAFFALTIIWWANII' : '[SECTION 3] PAYMENTS LEDGER',
        model.paymentsLedgerTable
      )
    );
  }

  return lines.join('\r\n');
}

export function downloadSyncedPeriodRangeCSV(params: SyncedPeriodRangeReportParams) {
  const csv = buildSyncedPeriodRangeCSVString(params);
  const fileName =
    params.fileName || `Al-Furqaan-Filtered-Report-${params.ethiopianYear}-EC.csv`;
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
