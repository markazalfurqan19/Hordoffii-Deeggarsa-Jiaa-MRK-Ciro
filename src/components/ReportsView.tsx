import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Cloud,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  IdCard,
  ListChecks,
  Printer,
} from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  QuickFillMemberUpdate,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  buildFinancialSummaryPDF,
  buildMemberGeneralReportPDF,
  buildMembersDirectoryPdfFileName,
  computeMemberSummaryRows,
  downloadContributionsCSV,
  downloadLedgerReportPDF,
  downloadMemberGeneralReportCSV,
  downloadMembersCSV,
  downloadMembersPDF,
  downloadPeriodMatrixPDF,
} from '../utils/pdfGenerator';
import {
  downloadMemberContributionsExcel,
  downloadPeriodMatrixExcel,
  downloadStyledSingleTableExcel,
  downloadSyncedPeriodRangeCSV,
} from '../utils/excelExport';
import {
  MonthlyCollectionSummary,
  addETB,
  computeMonthlyCollectionSummary,
  enumerateEthiopianPeriods,
  isMemberEffectivelyActive,
  isPeriodInRange,
} from '../utils/financeEngine';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { MonthlyTargetProgressChart } from './MonthlyTargetProgressChart';
import { MemberFrequencyChart } from './MemberFrequencyChart';
import { GoogleWorkspacePanel } from './GoogleWorkspacePanel';
import { MemberGeneralReportView } from './MemberGeneralReportView';
import { PngExportButton } from './PngExportButton';
import { PeriodRangePicker, PeriodRangeValue } from './PeriodRangePicker';
import { WorkspaceAutoSyncState } from '../hooks/useWorkspaceAutoSync';
import {
  downloadCenterFinancialLedgerPDF,
  downloadFilteredMemberContributionCSV,
} from '../utils/centerLedgerReport';
import { downloadMonthlyFinancialStatementPDF } from '../utils/monthlyFinancialStatementPdf';

export type ReportSubTab = 'monthly' | 'annual' | 'member' | 'registers' | 'workspace';

interface ReportsViewProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  workspaceSync: WorkspaceAutoSyncState;
  initialTab?: ReportSubTab;
  canEditMember?: (member: Member) => boolean;
  canEditAccountEmail?: boolean;
  onQuickUpdateMember?: (member: Member, updates: QuickFillMemberUpdate) => Promise<void>;
  subNavStyle?: 'underline' | 'segmented';
  onOpenMemberCards?: () => void;
  lang: Language;
}

function downloadSimpleCSV(headers: string[], rows: (string | number)[][], fileName: string) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  centerSettings,
  workspaceSync,
  initialTab = 'monthly',
  canEditMember,
  canEditAccountEmail = false,
  onQuickUpdateMember,
  subNavStyle = 'underline',
  onOpenMemberCards,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year]);

  const [subTab, setSubTab] = useState<ReportSubTab>(initialTab);
  const [periodRange, setPeriodRange] = useState<PeriodRangeValue>({
    startMonth: ETHIOPIAN_MONTHS[0],
    startYear: currentEth.year,
    endMonth: ETHIOPIAN_MONTHS[11],
    endYear: currentEth.year,
  });
  const [memberSearchFilter, setMemberSearchFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [registerType, setRegisterType] = useState<
    'pledges' | 'unpaid' | 'partial' | 'payments' | 'registrations'
  >('unpaid');
  const [printingReport, setPrintingReport] = useState(false);
  const [memberReportPrintVersion, setMemberReportPrintVersion] = useState(false);
  const [statementMemberId, setStatementMemberId] = useState('');
  const [downloadingStatementId, setDownloadingStatementId] = useState<string | null>(null);
  const [exportingMatrixPdf, setExportingMatrixPdf] = useState(false);
  const [exportingCenterLedgerPdf, setExportingCenterLedgerPdf] = useState(false);
  const [exportingMonthlyStatementPdf, setExportingMonthlyStatementPdf] = useState(false);
  const [exportingMembersPdf, setExportingMembersPdf] = useState(false);
  const financialComparisonRef = useRef<HTMLDivElement | null>(null);
  const matrixCardRef = useRef<HTMLDivElement | null>(null);
  const registersCardRef = useRef<HTMLDivElement | null>(null);

  const availableCategories = useMemo(() => {
    const counts = new Map<MemberCategory, number>();
    members.forEach((m) => {
      const cat = m.category || 'other';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    const order: MemberCategory[] = [
      'student',
      'teacher',
      'supporter',
      'merchant',
      'gov_employee',
      'self_employed',
      'ngo',
      'other',
    ];
    return order
      .filter((cat) => (counts.get(cat) || 0) > 0)
      .map((cat) => ({ cat, count: counts.get(cat) || 0 }));
  }, [members]);

  const hasMemberFilter = Boolean(memberSearchFilter.trim()) || categoryFilter !== 'all';

  const activeFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter !== 'all') {
      parts.push(t.memberCategories[categoryFilter] || categoryFilter);
    }
    if (memberSearchFilter.trim()) {
      parts.push(memberSearchFilter.trim());
    }
    return parts.length > 0 ? parts.join(' · ') : undefined;
  }, [categoryFilter, memberSearchFilter, t.memberCategories]);

  const filteredMembersScope = useMemo(() => {
    const q = memberSearchFilter.trim().toLowerCase();
    return members.filter((m) => {
      if (categoryFilter !== 'all' && (m.category || 'other') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (m.fullName || '').toLowerCase().includes(q) ||
        (m.memberId || '').toLowerCase().includes(q) ||
        (m.phoneNumber || '').toLowerCase().includes(q) ||
        (m.altPhoneNumber || '').toLowerCase().includes(q) ||
        (m.whatsappPhone || '').toLowerCase().includes(q) ||
        (m.telegramUsername || '').toLowerCase().includes(q) ||
        (m.city || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q)
      );
    });
  }, [members, memberSearchFilter, categoryFilter]);

  const activeMembers = useMemo(
    () => members.filter(isMemberEffectivelyActive),
    [members]
  );

  const filteredActiveMembers = useMemo(
    () => filteredMembersScope.filter(isMemberEffectivelyActive),
    [filteredMembersScope]
  );

  const rangePeriods = useMemo(
    () =>
      enumerateEthiopianPeriods(
        periodRange.startYear,
        periodRange.startMonth,
        periodRange.endYear,
        periodRange.endMonth
      ),
    [periodRange]
  );

  const rangeLabel = useMemo(() => {
    if (rangePeriods.length <= 1) {
      return `${periodRange.startMonth} ${periodRange.startYear} E.C.`;
    }
    return `${periodRange.startMonth} ${periodRange.startYear} – ${periodRange.endMonth} ${periodRange.endYear} E.C.`;
  }, [rangePeriods.length, periodRange]);

  const rangeSlug = useMemo(() => {
    if (rangePeriods.length <= 1) {
      return `${periodRange.startMonth}-${periodRange.startYear}-EC`;
    }
    return `${periodRange.startMonth}-${periodRange.startYear}_to_${periodRange.endMonth}-${periodRange.endYear}-EC`;
  }, [rangePeriods.length, periodRange]);

  const filteredMemberIdsSet = useMemo(
    () => new Set(filteredMembersScope.map((m) => m.memberId)),
    [filteredMembersScope]
  );

  const filteredMemberSummaryRows = useMemo(() => {
    const allRows = computeMemberSummaryRows(members, contributions, periodRange.endYear);
    if (!hasMemberFilter) return allRows;
    return allRows.filter((r) => filteredMemberIdsSet.has(r.memberId));
  }, [members, contributions, periodRange.endYear, hasMemberFilter, filteredMemberIdsSet]);

  const rangeContributions = useMemo(
    () =>
      contributions.filter(
        (c) =>
          c.status !== 'voided' &&
          (!hasMemberFilter || filteredMemberIdsSet.has(c.memberId)) &&
          isPeriodInRange(
            c.ethiopianYear,
            c.ethiopianMonth,
            periodRange.startYear,
            periodRange.startMonth,
            periodRange.endYear,
            periodRange.endMonth
          )
      ),
    [contributions, periodRange, hasMemberFilter, filteredMemberIdsSet]
  );

  const rangeComparisonRows = useMemo(() => {
    return rangePeriods.map((p) =>
      computeMonthlyCollectionSummary({
        members: filteredMembersScope,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: p.year,
        ethiopianMonth: p.month,
        nowEth: currentEth,
      })
    );
  }, [rangePeriods, filteredMembersScope, pledges, pledgeHistory, obligations, contributions, currentEth]);

  const rangeTotals = useMemo(() => {
    const expected = addETB(...rangeComparisonRows.map((r) => r.totalExpectedETB));
    const collected = addETB(...rangeComparisonRows.map((r) => r.totalVerifiedCollectedETB));
    const pending = addETB(...rangeComparisonRows.map((r) => r.totalPendingVerificationETB));
    const remaining = addETB(...rangeComparisonRows.map((r) => r.totalUnpaidETB));
    const ratePct =
      expected > 0 ? Math.min(100, Math.round((collected / expected) * 1000) / 10) : 0;
    return { expected, collected, pending, remaining, ratePct };
  }, [rangeComparisonRows]);

  const rangeSummary: MonthlyCollectionSummary = useMemo(() => {
    const expectedMemberIds = new Set<string>();
    let paidFullCount = 0;
    let partiallyPaidCount = 0;
    let pendingVerificationCount = 0;
    let unpaidCount = 0;
    const partialPaidTotals: number[] = [];

    rangeComparisonRows.forEach((rowSummary) => {
      paidFullCount += rowSummary.paidFullCount;
      partiallyPaidCount += rowSummary.partiallyPaidCount;
      pendingVerificationCount += rowSummary.pendingVerificationCount;
      unpaidCount += rowSummary.unpaidCount;
      partialPaidTotals.push(rowSummary.totalPartiallyPaidETB);
      rowSummary.rows.forEach((r) => {
        if (r.expectedAmountETB > 0) {
          expectedMemberIds.add(r.member.memberId);
        }
      });
    });

    return {
      ethiopianMonth: rangeLabel,
      ethiopianYear: periodRange.endYear,
      totalExpectedETB: rangeTotals.expected,
      totalVerifiedCollectedETB: rangeTotals.collected,
      totalPendingVerificationETB: rangeTotals.pending,
      totalUnpaidETB: rangeTotals.remaining,
      totalPartiallyPaidETB: addETB(...partialPaidTotals),
      expectedMembersCount: expectedMemberIds.size,
      paidFullCount,
      partiallyPaidCount,
      pendingVerificationCount,
      unpaidCount,
      collectionRatePct: rangeTotals.ratePct,
      rows: rangeComparisonRows.flatMap((s) => s.rows),
    };
  }, [rangeComparisonRows, rangeTotals, rangeLabel, periodRange.endYear]);

  const paymentLookup = useMemo(() => {
    const map = new Map<string, number>();
    rangeContributions.forEach((c) => {
      const key = `${c.memberId}__${c.ethiopianYear}__${c.ethiopianMonth}`;
      map.set(key, (map.get(key) || 0) + c.amountETB);
    });
    return map;
  }, [rangeContributions]);

  const handleDownloadReportExcel = () => {
    downloadMemberContributionsExcel({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      annualComparisonRows: rangeComparisonRows,
      rangePeriods,
      periodRange,
      rangeLabel,
      searchFilter: memberSearchFilter,
      ethiopianYear: periodRange.endYear,
      centerName: centerSettings.centerName || t.centerDefaultName,
      lang,
      nowEth: currentEth,
      fileName: `Al-Furqaan-Report-${rangeSlug}.xlsx`,
    });
  };

  const handleExportDisplayedCSV = () => {
    if (subTab === 'registers') {
      handleExportRegisterCSV();
      return;
    }
    if (subTab === 'member') {
      downloadMemberGeneralReportCSV(
        filteredMemberSummaryRows,
        periodRange.endYear,
        `Al-Furqaan-Member-Financial-Summary-${periodRange.endYear}-EC.csv`
      );
      return;
    }
    downloadSyncedPeriodRangeCSV({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      annualComparisonRows: rangeComparisonRows,
      rangePeriods,
      periodRange,
      rangeLabel,
      searchFilter: memberSearchFilter,
      ethiopianYear: periodRange.endYear,
      centerName: centerSettings.centerName || t.centerDefaultName,
      lang,
      nowEth: currentEth,
      fileName: `Al-Furqaan-Financial-Summary-${rangeSlug}.csv`,
    });
  };

  const handlePrintFinancialSummaryPDF = async () => {
    setPrintingReport(true);
    try {
      const built = await buildFinancialSummaryPDF({
        center: centerSettings,
        ethiopianYear: periodRange.endYear,
        ethiopianMonth: rangeLabel,
        monthSummary: rangeSummary,
        annualComparisonRows: rangeComparisonRows,
        annualTotals: rangeTotals,
        lang,
        autoPrint: true,
        customFileName: `Al-Furqaan-Financial-Summary-${rangeSlug}.pdf`,
      });
      built.save();
    } finally {
      setPrintingReport(false);
    }
  };

  const handleDownloadFinancialSummaryPDF = async () => {
    setPrintingReport(true);
    try {
      const built = await buildFinancialSummaryPDF({
        center: centerSettings,
        ethiopianYear: periodRange.endYear,
        ethiopianMonth: rangeLabel,
        monthSummary: rangeSummary,
        annualComparisonRows: rangeComparisonRows,
        annualTotals: rangeTotals,
        lang,
        autoPrint: false,
        customFileName: `Al-Furqaan-Financial-Summary-${rangeSlug}.pdf`,
      });
      built.save();
    } finally {
      setPrintingReport(false);
    }
  };

  const handleDownloadCenterLedgerPDF = async () => {
    if (exportingCenterLedgerPdf) return;
    setExportingCenterLedgerPdf(true);
    try {
      await downloadCenterFinancialLedgerPDF({
        center: centerSettings,
        monthlyRows: rangeComparisonRows,
        contributions: rangeContributions,
        membersCount: filteredMembersScope.length,
        rangeLabel,
        filterLabel: activeFilterLabel,
        lang,
        customFileName: `Al-Furqaan-Center-Ledger-${rangeSlug}.pdf`,
      });
    } finally {
      setExportingCenterLedgerPdf(false);
    }
  };

  const handleDownloadMonthlyFinancialStatementPDF = async () => {
    if (exportingMonthlyStatementPdf) return;
    setExportingMonthlyStatementPdf(true);
    try {
      const targetMonth = periodRange.endMonth;
      const targetYear = periodRange.endYear;
      const singleMonthSummary = computeMonthlyCollectionSummary({
        members: filteredMembersScope,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: targetYear,
        ethiopianMonth: targetMonth,
        nowEth: currentEth,
      });
      const scopedContribs = hasMemberFilter
        ? contributions.filter((c) => filteredMemberIdsSet.has(c.memberId))
        : contributions;
      await downloadMonthlyFinancialStatementPDF({
        center: centerSettings,
        ethiopianMonth: targetMonth,
        ethiopianYear: targetYear,
        summary: singleMonthSummary,
        contributions: scopedContribs,
        filterLabel: activeFilterLabel,
        lang,
      });
    } finally {
      setExportingMonthlyStatementPdf(false);
    }
  };

  const handleExportMembersAndSummaryCSV = () => {
    if (filteredMembersScope.length === 0) return;
    downloadFilteredMemberContributionCSV({
      members: filteredMembersScope,
      pledges,
      monthlyRows: rangeComparisonRows,
      contributions: rangeContributions,
      rangeLabel,
      fileName: `Al-Furqaan-Members-Summary-${rangeSlug}.csv`,
    });
  };

  const handleDownloadIndividualMemberPDF = async (memberId: string) => {
    const target = members.find((m) => m.memberId === memberId);
    if (!target || downloadingStatementId) return;
    setDownloadingStatementId(target.memberId);
    try {
      const [row] = computeMemberSummaryRows([target], contributions, periodRange.endYear);
      if (!row) return;
      const built = await buildMemberGeneralReportPDF({
        rows: [row],
        center: centerSettings,
        ethiopianYear: periodRange.endYear,
        singleMember: row,
        lang,
        customFileName: `Al-Furqaan-Annual-Statement-${target.memberId}-${periodRange.endYear}-EC.pdf`,
      });
      built.save();
    } finally {
      setDownloadingStatementId(null);
    }
  };

  const handleExportPeriodMatrixPDF = async () => {
    if (filteredActiveMembers.length === 0 || exportingMatrixPdf) return;
    setExportingMatrixPdf(true);
    try {
      await downloadPeriodMatrixPDF({
        center: centerSettings,
        rangeLabel,
        periods: rangePeriods,
        members: filteredActiveMembers,
        paymentLookup,
        filterLabel: activeFilterLabel,
        lang,
        customFileName: `Al-Furqaan-Period-Matrix-${rangeSlug}.pdf`,
      });
    } finally {
      setExportingMatrixPdf(false);
    }
  };

  const handleExportPeriodMatrixExcel = () => {
    if (filteredActiveMembers.length === 0) return;
    const rows = filteredActiveMembers.map((member) => {
      let totalPaidETB = 0;
      const periodAmounts = rangePeriods.map((p) => {
        const paidETB = paymentLookup.get(`${member.memberId}__${p.year}__${p.month}`) || 0;
        totalPaidETB = addETB(totalPaidETB, paidETB);
        return {
          label: `${p.year}__${p.month}`,
          paidETB,
        };
      });
      return { member, periodAmounts, totalPaidETB };
    });
    downloadPeriodMatrixExcel({
      centerName: centerSettings.centerName || t.centerDefaultName,
      rangeLabel,
      periods: rangePeriods,
      rows,
      filterLabel: activeFilterLabel,
      lang,
      fileName: `Al-Furqaan-Period-Matrix-${rangeSlug}.xlsx`,
    });
  };


  const handleDownloadRegisterExcel = () => {
    const centerName = centerSettings.centerName || t.centerDefaultName;
    const generatedAt = formatEthiopianDate(new Date(), { withMonthName: true });
    if (registerType === 'pledges') {
      const filteredPledges = pledges.filter(
        (p) => !hasMemberFilter || filteredMemberIdsSet.has(p.memberId)
      );
      downloadStyledSingleTableExcel({
        centerName,
        sheetName: 'Pledges Register',
        fileName: `Al-Furqaan-Pledges-Register-${rangeSlug}.xlsx`,
        table: {
          title: lang === 'om' ? 'Galmee Waadaa' : 'Pledges Register',
          subtitle: `${rangeLabel}  |  ${generatedAt}`,
          columns: [
            { header: t.pledges.pledgeRef, width: 18, type: 'text', tone: 'emphasis' },
            { header: t.labels.memberCode, width: 15, type: 'text' },
            { header: t.labels.fullName, width: 26, type: 'text', tone: 'emphasis' },
            { header: t.pledges.monthlyAmount, width: 18, type: 'currency', tone: 'positive' },
            { header: t.pledges.startPeriod, width: 19, type: 'text' },
            { header: t.pledges.durationType, width: 14, type: 'text' },
            { header: t.pledges.preferredMethod, width: 18, type: 'text' },
            { header: t.labels.statusLabel, width: 14, type: 'text' },
          ],
          rows: filteredPledges.map((p) => [
            p.pledgeReference,
            p.memberId,
            p.memberName,
            p.monthlyAmountETB,
            `${p.startMonth} ${p.startYear} E.C.`,
            p.durationType === 'fixed' ? `${p.durationMonths || 12}m` : 'ongoing',
            t.paymentMethods[p.preferredPaymentMethod] || p.preferredPaymentMethod,
            t.pledgeStatus[p.status] || p.status,
          ]),
          totalsRow: [
            lang === 'om' ? 'WALIIGALA' : 'TOTAL',
            `${filteredPledges.length}`,
            '',
            addETB(...filteredPledges.map((p) => p.monthlyAmountETB)),
            '',
            '',
            '',
            '',
          ],
        },
      });
    } else if (registerType === 'unpaid' || registerType === 'partial') {
      const rows = rangeSummary.rows.filter((r) =>
        registerType === 'unpaid'
          ? r.status === 'unpaid' || r.status === 'overdue'
          : r.status === 'partially_paid'
      );
      downloadStyledSingleTableExcel({
        centerName,
        sheetName: registerType === 'unpaid' ? 'Unpaid & Overdue' : 'Partial Payments',
        fileName: `Al-Furqaan-${registerType}-${rangeSlug}.xlsx`,
        table: {
          title:
            registerType === 'unpaid'
              ? lang === 'om'
                ? 'Galmee Hin Kaffalle / Darbe'
                : 'Unpaid & Overdue Register'
              : lang === 'om'
              ? 'Galmee Gartokkee Kaffalan'
              : 'Partial Payments Register',
          subtitle: `${rangeLabel}  |  ${generatedAt}`,
          columns: [
            { header: t.labels.memberCode, width: 15, type: 'text', tone: 'emphasis' },
            { header: t.labels.fullName, width: 26, type: 'text', tone: 'emphasis' },
            { header: t.labels.phone, width: 16, type: 'text' },
            { header: t.labels.ethiopianMonth, width: 19, type: 'text' },
            { header: t.labels.expectedAmount, width: 18, type: 'currency' },
            { header: t.labels.alreadyPaid, width: 18, type: 'currency', tone: 'positive' },
            { header: t.labels.remainingBalance, width: 18, type: 'currency', tone: 'negative' },
            { header: t.labels.statusLabel, width: 16, type: 'text' },
          ],
          rows: rows.map((r) => [
            r.member.memberId,
            r.member.fullName,
            r.member.phoneNumber,
            `${r.ethiopianMonth} ${r.ethiopianYear} E.C.`,
            r.expectedAmountETB,
            r.paidAmountETB,
            r.remainingAmountETB,
            t.obligationStatus[r.status] || r.status,
          ]),
          totalsRow: [
            lang === 'om' ? 'WALIIGALA' : 'TOTAL',
            `${rows.length}`,
            '',
            '',
            addETB(...rows.map((r) => r.expectedAmountETB)),
            addETB(...rows.map((r) => r.paidAmountETB)),
            addETB(...rows.map((r) => r.remainingAmountETB)),
            '',
          ],
        },
      });
    } else if (registerType === 'payments') {
      downloadStyledSingleTableExcel({
        centerName,
        sheetName: 'Payments Register',
        fileName: `Al-Furqaan-Payments-Register-${rangeSlug}.xlsx`,
        table: {
          title: lang === 'om' ? 'Galmee Kaffaltii' : 'Payment Collection Register',
          subtitle: `${rangeLabel}  |  ${generatedAt}`,
          columns: [
            { header: t.labels.receiptNo, width: 20, type: 'text', tone: 'emphasis' },
            { header: t.labels.memberCode, width: 15, type: 'text' },
            { header: t.labels.fullName, width: 26, type: 'text', tone: 'emphasis' },
            { header: t.labels.ethiopianMonth, width: 19, type: 'text' },
            { header: t.labels.paymentMethod, width: 18, type: 'text' },
            { header: t.labels.amountETB, width: 18, type: 'currency', tone: 'positive' },
            { header: t.labels.statusLabel, width: 15, type: 'text' },
          ],
          rows: rangeContributions.map((c) => [
            c.receiptNumber,
            c.memberId,
            c.memberName,
            `${c.ethiopianMonth} ${c.ethiopianYear} E.C.`,
            t.paymentMethods[c.paymentMethod] || c.paymentMethod,
            c.amountETB,
            t.status[c.status] || c.status,
          ]),
          totalsRow: [
            lang === 'om' ? 'WALIIGALA' : 'TOTAL',
            `${rangeContributions.length}`,
            '',
            '',
            '',
            addETB(...rangeContributions.map((c) => c.amountETB)),
            '',
          ],
        },
      });
    } else {
      handleDownloadReportExcel();
    }
  };

  const handleExportRegisterCSV = () => {
    if (registerType === 'pledges') {
      const filteredPledges = pledges.filter(
        (p) => !hasMemberFilter || filteredMemberIdsSet.has(p.memberId)
      );
      downloadSimpleCSV(
        ['PledgeRef', 'MemberID', 'MemberName', 'MonthlyETB', 'StartPeriod', 'Duration', 'Method', 'Status'],
        filteredPledges.map((p) => [
          p.pledgeReference,
          p.memberId,
          p.memberName,
          p.monthlyAmountETB,
          `${p.startMonth} ${p.startYear}`,
          p.durationType === 'fixed' ? `${p.durationMonths || 12}m` : 'ongoing',
          p.preferredPaymentMethod,
          p.status,
        ]),
        `Al-Furqaan-Pledges-Register-${rangeSlug}.csv`
      );
    } else if (registerType === 'unpaid' || registerType === 'partial') {
      const rows = rangeSummary.rows.filter((r) =>
        registerType === 'unpaid'
          ? r.status === 'unpaid' || r.status === 'overdue'
          : r.status === 'partially_paid'
      );
      downloadSimpleCSV(
        ['MemberID', 'MemberName', 'Phone', 'Period', 'ExpectedETB', 'PaidETB', 'RemainingETB', 'Status'],
        rows.map((r) => [
          r.member.memberId,
          r.member.fullName,
          r.member.phoneNumber,
          `${r.ethiopianMonth} ${r.ethiopianYear}`,
          r.expectedAmountETB,
          r.paidAmountETB,
          r.remainingAmountETB,
          r.status,
        ]),
        `Al-Furqaan-${registerType}-${rangeSlug}.csv`
      );
    } else if (registerType === 'payments') {
      downloadContributionsCSV(rangeContributions, `Al-Furqaan-Payments-Register-${rangeSlug}.csv`, true);
    } else {
      downloadMembersCSV(filteredMembersScope, pledges);
    }
  };

  const handleExportMembersRegisterPDF = async () => {
    const sorted = [...members].sort((a, b) => a.memberId.localeCompare(b.memberId));
    if (sorted.length === 0) return;
    setExportingMembersPdf(true);
    try {
      await downloadMembersPDF(sorted, centerSettings, lang, {
        scope: 'complete',
        filterSummary:
          lang === 'om'
            ? `Ulaagaa: Galmee Miseensotaa Guutuu (${sorted.length} Miseensota)`
            : `Scope: Complete Member Directory (${sorted.length} Members)`,
        pledges,
        fileName: buildMembersDirectoryPdfFileName('complete'),
      });
    } finally {
      setExportingMembersPdf(false);
    }
  };

  const hideBannerForPrintVersion = subTab === 'member' && memberReportPrintVersion;

  return (
    <div className="reports-print-container space-y-6">
      {/* Print-Only A4 Institutional Report Header for Monthly / Annual / Registers */}
      {subTab !== 'member' && (
        <div className="print-only-block border-b-2 border-slate-900 pb-3 mb-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan"
                className="w-10 h-10 rounded-full object-cover border border-slate-400"
              />
              <div>
                <h1 className="text-base font-bold text-slate-950">
                  {centerSettings.centerName || t.centerDefaultName}
                </h1>
                <p className="text-xs text-slate-700">
                  {t.nav.reports} — {rangeLabel}
                </p>
              </div>
            </div>
            <div className="text-right text-[11px] font-mono-tabular text-slate-700">
              <div>{rangePeriods.length} {lang === 'om' ? "ji'a" : 'month(s)'}</div>
              <div>{formatEthiopianDate(new Date(), { withMonthName: true })}</div>
            </div>
          </div>
        </div>
      )}

      {/* Institutional Report Header + Period Range Picker & Sub-Tab Bar */}
      {!hideBannerForPrintVersion && (
        <div className="alf-geometric-banner rounded-2xl border border-[#C6A15B]/35 p-5 text-white space-y-4 no-print">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan Logo"
                className="w-11 h-11 rounded-full object-cover border-2 border-[#C6A15B] bg-white shrink-0"
              />
              <div className="min-w-0">
                <h2 className="text-base font-bold text-white truncate">
                  {centerSettings.centerName || t.centerDefaultName}
                </h2>
                <p className="text-xs text-[#E7D5AC] font-mono-tabular">
                  {t.nav.reports} · {rangeLabel}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t.labels.category}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | MemberCategory)}
                className="rounded-lg border border-white/20 bg-[#203B5B] px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-[#C6A15B] cursor-pointer"
              >
                <option value="all" className="text-slate-900">
                  {lang === 'om' ? `Hojii: Hunda (${members.length})` : `Category: All (${members.length})`}
                </option>
                {availableCategories.map(({ cat, count }) => (
                  <option key={cat} value={cat} className="text-slate-900">
                    {t.memberCategories[cat] || cat} ({count})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={memberSearchFilter}
                onChange={(e) => setMemberSearchFilter(e.target.value)}
                placeholder={
                  lang === 'om' ? 'Miseensa calali (Excel / CSV)...' : 'Filter member (Excel / CSV)...'
                }
                className="rounded-lg border border-white/20 bg-[#203B5B] px-3 py-1.5 text-xs text-white placeholder:text-slate-300 focus:outline-none focus:ring-1 focus:ring-[#C6A15B] w-48"
              />
              <button
                type="button"
                disabled={exportingMonthlyStatementPdf}
                onClick={() => void handleDownloadMonthlyFinancialStatementPDF()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5904b] px-3 py-1.5 text-xs font-bold text-[#14243A] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                title={
                  lang === 'om'
                    ? `Ibsa Faayinaansii Ji'aa (${periodRange.endMonth} ${periodRange.endYear} E.C.)`
                    : `Monthly Financial Statement (${periodRange.endMonth} ${periodRange.endYear} E.C.)`
                }
              >
                <FileText className="w-3.5 h-3.5" />
                <span>
                  {exportingMonthlyStatementPdf
                    ? '...'
                    : lang === 'om'
                      ? `Ibsa Ji'aa PDF (${periodRange.endMonth})`
                      : `Monthly Statement PDF (${periodRange.endMonth})`}
                </span>
              </button>
              <button
                type="button"
                disabled={exportingCenterLedgerPdf}
                onClick={() => void handleDownloadCenterLedgerPDF()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>
                  {exportingCenterLedgerPdf
                    ? '...'
                    : lang === 'om'
                      ? 'PDF Galmee Guutuu'
                      : 'Full Ledger PDF'}
                </span>
              </button>
              <button
                type="button"
                disabled={printingReport}
                onClick={() => void handleDownloadFinancialSummaryPDF()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>
                  {printingReport
                    ? '...'
                    : lang === 'om'
                      ? 'PDF Cuunfaa Faayinaansii'
                      : 'Summary PDF'}
                </span>
              </button>
              <button
                type="button"
                disabled={printingReport}
                onClick={() => void handlePrintFinancialSummaryPDF()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{printingReport ? '...' : t.actions.printReport}</span>
              </button>
              <button
                type="button"
                disabled={filteredMembersScope.length === 0}
                onClick={handleExportMembersAndSummaryCSV}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {lang === 'om'
                    ? 'CSV Miseensota Fi Cuunfaa'
                    : 'Members & Summary CSV'}
                </span>
              </button>
              <button
                type="button"
                disabled={filteredMemberSummaryRows.length === 0 && rangeContributions.length === 0}
                onClick={handleExportDisplayedCSV}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'CSV Baasi' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={filteredMemberSummaryRows.length === 0}
                onClick={handleDownloadReportExcel}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{t.actions.downloadReport}</span>
              </button>
              {onOpenMemberCards && (
                <button
                  type="button"
                  onClick={onOpenMemberCards}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Gabaasa Miseensaa Fi Liinkiilee' : 'ID Cards & Links'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Direct Individual Member Annual Financial Statement PDF Download */}
          <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <select
                aria-label={t.actions.memberStatementPlaceholder}
                value={statementMemberId}
                onChange={(e) => setStatementMemberId(e.target.value)}
                className="rounded-lg border border-white/20 bg-[#203B5B] px-3 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#C6A15B] min-w-[230px] max-w-sm"
              >
                <option value="">{t.actions.memberStatementPlaceholder}</option>
                {filteredMembersScope.map((m) => (
                  <option key={m.id} value={m.memberId}>
                    {m.memberId} — {m.fullName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!statementMemberId || downloadingStatementId !== null}
                onClick={() => void handleDownloadIndividualMemberPDF(statementMemberId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5904b] px-3 py-1.5 text-xs font-bold text-[#14243A] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>
                  {downloadingStatementId === statementMemberId && statementMemberId
                    ? '...'
                    : `${t.actions.downloadMemberStatementPdf} (${periodRange.endYear} E.C.)`}
                </span>
              </button>
            </div>
          </div>

          {/* Date Range Picker Component */}
          <div className="pt-2 border-t border-white/10">
            <PeriodRangePicker
              value={periodRange}
              availableYears={availableYears}
              monthsCount={rangePeriods.length}
              lang={lang}
              onChange={setPeriodRange}
            />
          </div>
        </div>
      )}

      {/* Simple Clean Sub-Menu Navigation Bar for Reports */}
      {!hideBannerForPrintVersion && (
        <nav
          aria-label={t.nav.reports}
          className="no-print rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 overflow-x-auto"
        >
          {subNavStyle === 'underline' ? (
            <div className="flex items-center gap-6">
              {(
                [
                  ['monthly', lang === 'om' ? "Gabaasa Yeroo Fi Ji'aa" : 'Period Collection Report', <BarChart3 className="w-3.5 h-3.5" />],
                  ['annual', lang === 'om' ? 'Madaallii Fi Gabatee' : 'Period Breakdown & Matrix', <FileText className="w-3.5 h-3.5" />],
                  ['member', t.nav.memberReports, <FileBarChart2 className="w-3.5 h-3.5" />],
                  ['registers', lang === 'om' ? 'Galmeewwan Hojii' : 'Operational Registers', <ListChecks className="w-3.5 h-3.5" />],
                  ['workspace', 'Google Workspace', <Cloud className="w-3.5 h-3.5" />],
                ] as const
              ).map(([key, label, icon]) => {
                const isActive = subTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSubTab(key)}
                    className={`relative py-3 px-0.5 text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      isActive
                        ? 'font-bold text-[#0A3161] dark:text-[#F3D97C]'
                        : 'font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span
                      className={
                        isActive
                          ? 'text-[#0A3161] dark:text-[#F3D97C]'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {icon}
                    </span>
                    <span>{label}</span>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0A3161] dark:bg-[#C6A15B]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-2 flex items-center gap-1.5">
              {(
                [
                  ['monthly', lang === 'om' ? "Gabaasa Yeroo Fi Ji'aa" : 'Period Collection Report', <BarChart3 className="w-3.5 h-3.5" />],
                  ['annual', lang === 'om' ? 'Madaallii Fi Gabatee' : 'Period Breakdown & Matrix', <FileText className="w-3.5 h-3.5" />],
                  ['member', t.nav.memberReports, <FileBarChart2 className="w-3.5 h-3.5" />],
                  ['registers', lang === 'om' ? 'Galmeewwan Hojii' : 'Operational Registers', <ListChecks className="w-3.5 h-3.5" />],
                  ['workspace', 'Google Workspace', <Cloud className="w-3.5 h-3.5" />],
                ] as const
              ).map(([key, label, icon]) => {
                const isActive = subTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSubTab(key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[#0A3161] text-white dark:bg-[#C6A15B] dark:text-[#14243A] font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1E293B] hover:text-slate-900 dark:hover:text-white font-medium'
                    }`}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>
      )}

      {/* 1. Range / Monthly Collection Report (9 Metrics) */}
      {subTab === 'monthly' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t.labels.monthlyAccountingTitle} · {rangeLabel}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {rangeContributions.length}{' '}
                  {lang === 'om' ? 'kaffaltiiwwan yeroo filatame keessatti' : 'payment records in selected range'}
                  {' · '}
                  {rangePeriods.length} {lang === 'om' ? "ji'a" : 'month(s)'}
                </p>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingMonthlyStatementPdf}
                  onClick={() => void handleDownloadMonthlyFinancialStatementPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#163156] border border-[#C6A15B]/60 px-3.5 py-2 text-xs font-bold text-[#F3DF9E] disabled:opacity-50 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>
                    {exportingMonthlyStatementPdf
                      ? '...'
                      : lang === 'om'
                        ? `Ibsa Faayinaansii Ji'aa PDF (${periodRange.endMonth})`
                        : `Monthly Statement PDF (${periodRange.endMonth})`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={exportingCenterLedgerPdf}
                  onClick={() => void handleDownloadCenterLedgerPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5904b] px-3.5 py-2 text-xs font-bold text-[#14243A] disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {exportingCenterLedgerPdf
                      ? '...'
                      : lang === 'om'
                        ? 'PDF Galmee Guutuu'
                        : 'Full Ledger PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={printingReport}
                  onClick={() => void handleDownloadFinancialSummaryPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>
                    {printingReport
                      ? '...'
                      : lang === 'om'
                        ? 'PDF Cuunfaa Faayinaansii'
                        : 'Export Summary PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={rangeContributions.length === 0}
                  onClick={() =>
                    void downloadLedgerReportPDF(
                      rangeContributions,
                      activeMembers,
                      centerSettings,
                      rangeLabel,
                      lang,
                      `Al-Furqaan-${rangeSlug}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.actions.exportPDF}</span>
                </button>
              </div>
            </div>

            {/* All 9 Required Metrics Aggregated Across Selected Start-End Range */}
            <div className="reports-kpi-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] p-3">
                <div className="text-[11px] text-slate-500">
                  1. {lang === 'om' ? 'Miseensota Eegaman' : 'Expected Members'}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {rangeSummary.expectedMembersCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] p-3">
                <div className="text-[11px] text-slate-500">2. {t.collections.expectedTotal}</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {formatETB(rangeSummary.totalExpectedETB)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3">
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  3. {t.collections.verifiedCollected}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-300">
                  {formatETB(rangeSummary.totalVerifiedCollectedETB)}
                </div>
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-3">
                <div className="text-[11px] text-amber-800 dark:text-amber-300">
                  4. {t.collections.pendingVerification}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-amber-700 dark:text-amber-300">
                  {formatETB(rangeSummary.totalPendingVerificationETB)}
                </div>
              </div>
              <div className="rounded-lg border border-[#C6A15B]/40 p-3">
                <div className="text-[11px] text-slate-500">9. {t.collections.collectionRate}</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC]">
                  {rangeSummary.collectionRatePct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] p-3">
                <div className="text-[11px] text-slate-500">
                  5. {lang === 'om' ? 'Guutummaatti Kaffalan' : 'Full Paid Obligations'}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                  {rangeSummary.paidFullCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] p-3 col-span-2 sm:col-span-1">
                <div className="text-[11px] text-slate-500">
                  6. {lang === 'om' ? 'Gartokkee Kaffalan' : 'Partial Paid'}
                </div>
                <div className="mt-1 text-sm font-bold font-mono-tabular text-blue-700 dark:text-blue-400">
                  {rangeSummary.partiallyPaidCount} ({formatETB(rangeSummary.totalPartiallyPaidETB)})
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] p-3">
                <div className="text-[11px] text-slate-500">
                  7. {lang === 'om' ? 'Hin Kaffalle / Darbe' : 'Unpaid / Overdue'}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-rose-700 dark:text-rose-400">
                  {rangeSummary.unpaidCount}
                </div>
              </div>
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 p-3 col-span-2">
                <div className="text-[11px] text-rose-700 dark:text-rose-400">
                  8. {t.collections.unpaidBalance}
                </div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-rose-700 dark:text-rose-300">
                  {formatETB(rangeSummary.totalUnpaidETB)}
                </div>
              </div>
            </div>
          </div>

          <MonthlyTargetProgressChart
            periodRows={rangeComparisonRows}
            rangeLabel={rangeLabel}
            lang={lang}
          />

          <MonthlyTrendChart
            periodRows={rangeComparisonRows}
            rangeLabel={rangeLabel}
            lang={lang}
          />

          <MemberFrequencyChart
            members={members}
            pledges={pledges}
            pledgeHistory={pledgeHistory}
            obligations={obligations}
            contributions={contributions}
            startYear={periodRange.startYear}
            startMonth={periodRange.startMonth}
            endYear={periodRange.endYear}
            endMonth={periodRange.endMonth}
            lang={lang}
          />
        </div>
      )}

      {/* 2. Period Breakdown & Compliance Matrix */}
      {subTab === 'annual' && (
        <div className="space-y-6">
          <MonthlyTargetProgressChart
            periodRows={rangeComparisonRows}
            rangeLabel={rangeLabel}
            lang={lang}
          />

          <div ref={financialComparisonRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'om' ? 'Madaallii Faayinaansii' : 'Period Financial Comparison'} · {rangeLabel}
                </h3>
                <div className="text-xs text-slate-500 font-mono-tabular mt-0.5">
                  {t.collections.expectedTotal}: {formatETB(rangeTotals.expected)} ·{' '}
                  {t.collections.verifiedCollected}: {formatETB(rangeTotals.collected)} ({rangeTotals.ratePct}%)
                </div>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportingCenterLedgerPdf}
                  onClick={() => void handleDownloadCenterLedgerPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5904b] px-3.5 py-2 text-xs font-bold text-[#14243A] disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {exportingCenterLedgerPdf
                      ? '...'
                      : lang === 'om'
                        ? 'PDF Galmee Guutuu'
                        : 'Full Ledger PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={printingReport}
                  onClick={() => void handleDownloadFinancialSummaryPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>
                    {printingReport
                      ? '...'
                      : lang === 'om'
                        ? 'PDF Madaallii Faayinaansii'
                        : 'Export Financial Summary PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={rangeContributions.length === 0}
                  onClick={() =>
                    void downloadLedgerReportPDF(
                      rangeContributions,
                      activeMembers,
                      centerSettings,
                      rangeLabel,
                      lang,
                      `Al-Furqaan-Report-${rangeSlug}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.actions.exportPDF}</span>
                </button>
                <PngExportButton
                  targetRef={financialComparisonRef}
                  filename={`Al-Furqaan-Financial-Comparison-${rangeSlug}`}
                  lang={lang}
                />
              </div>
            </div>

            <div className="reports-table-wrap overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500">
                    <th className="py-2.5 px-3">{t.labels.ethiopianMonth}</th>
                    <th className="py-2.5 px-3 text-right">{t.collections.expectedTotal}</th>
                    <th className="py-2.5 px-3 text-right">{t.collections.verifiedCollected}</th>
                    <th className="py-2.5 px-3 text-right">{t.collections.pendingVerification}</th>
                    <th className="py-2.5 px-3 text-right">{t.collections.unpaidBalance}</th>
                    <th className="py-2.5 px-3 text-right">{t.collections.collectionRate}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {rangeComparisonRows.map((row) => (
                    <tr
                      key={`${row.ethiopianYear}-${row.ethiopianMonth}`}
                      className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/40"
                    >
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {row.ethiopianMonth} {row.ethiopianYear} E.C.
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular">
                        {formatETB(row.totalExpectedETB)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatETB(row.totalVerifiedCollectedETB)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular text-amber-600 dark:text-amber-400">
                        {row.totalPendingVerificationETB > 0
                          ? formatETB(row.totalPendingVerificationETB)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular text-rose-600 dark:text-rose-400">
                        {formatETB(row.totalUnpaidETB)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular font-bold text-[#14243A] dark:text-[#E7D5AC]">
                        {row.collectionRatePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-[#1E293B] bg-slate-50/90 dark:bg-[#0B1120] font-bold text-slate-900 dark:text-white">
                    <td className="py-2.5 px-3">
                      {lang === 'om' ? 'WALIIGALA' : 'TOTAL'} ({rangeComparisonRows.length})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">
                      {formatETB(rangeTotals.expected)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-emerald-700 dark:text-emerald-400">
                      {formatETB(rangeTotals.collected)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-amber-600 dark:text-amber-400">
                      {formatETB(rangeTotals.pending)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-rose-600 dark:text-rose-400">
                      {formatETB(rangeTotals.remaining)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#14243A] dark:text-[#E7D5AC]">
                      {rangeTotals.ratePct}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Ethiopian Calendar Period Compliance Matrix */}
          <div ref={matrixCardRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t.labels.monthlyMatrix} · {rangeLabel}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span className="text-[#1E3A8A] dark:text-blue-400 font-semibold">✓ {t.labels.paid}</span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span>— {t.labels.unpaid}</span>
                </div>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredActiveMembers.length === 0 || exportingMatrixPdf}
                  onClick={() => void handleExportPeriodMatrixPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>{exportingMatrixPdf ? '...' : t.actions.matrixPdfBtn}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredActiveMembers.length === 0}
                  onClick={handleExportPeriodMatrixExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{t.actions.matrixExcelBtn}</span>
                </button>
                <PngExportButton
                  targetRef={matrixCardRef}
                  filename={`Al-Furqaan-Gabatee-${rangeSlug}`}
                  lang={lang}
                  compact
                />
              </div>
            </div>

            {filteredActiveMembers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {t.labels.emptyMembers}
              </div>
            ) : (
              <div className="reports-table-wrap overflow-x-auto">
                <table className="w-full text-left border-collapse table-auto">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[#1E293B] text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0B1120]/60">
                      <th className="py-2.5 px-3 sticky left-0 bg-slate-50 dark:bg-[#0B1120] z-10 border-r border-slate-200 dark:border-[#1E293B] min-w-[170px]">
                        {t.labels.fullName}
                      </th>
                      {rangePeriods.map((p) => (
                        <th key={`${p.year}-${p.month}`} className="py-2.5 px-1.5 text-center whitespace-nowrap">
                          {p.shortLabel}
                        </th>
                      ))}
                      <th className="py-2.5 px-3 text-right whitespace-nowrap border-l border-slate-200 dark:border-[#1E293B]">
                        {t.kpi.totalCollected}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]/80 text-xs">
                    {filteredActiveMembers.map((member) => {
                      let memberRangeSum = 0;
                      return (
                        <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/50">
                          <td className="py-2 px-3 sticky left-0 bg-white dark:bg-[#0F172A] z-10 whitespace-nowrap border-r border-slate-100 dark:border-[#1E293B]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {member.fullName}
                                </div>
                                <div className="text-[11px] font-mono-tabular text-slate-500">
                                  {member.memberId}
                                </div>
                              </div>
                              <button
                                type="button"
                                title={`${t.actions.downloadMemberStatementPdf} (${periodRange.endYear} E.C.)`}
                                aria-label={`${t.actions.downloadMemberStatementPdf}: ${member.fullName}`}
                                disabled={downloadingStatementId !== null}
                                onClick={() => void handleDownloadIndividualMemberPDF(member.memberId)}
                                className="no-print p-1.5 rounded-md border border-slate-200 dark:border-[#1E293B] text-slate-500 hover:text-[#14243A] dark:hover:text-[#E7D5AC] hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-45 shrink-0 transition-colors"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          {rangePeriods.map((p) => {
                            const paidAmount =
                              paymentLookup.get(`${member.memberId}__${p.year}__${p.month}`) || 0;
                            memberRangeSum += paidAmount;
                            return (
                              <td
                                key={`${p.year}-${p.month}`}
                                className="py-2 px-1.5 text-center font-mono-tabular text-[11px] whitespace-nowrap"
                                title={paidAmount > 0 ? formatETB(paidAmount) : t.labels.unpaid}
                              >
                                {paidAmount > 0 ? (
                                  <span className="font-semibold text-[#1E3A8A] dark:text-blue-400">
                                    {paidAmount >= 1000
                                      ? `${(paidAmount / 1000).toFixed(1)}k`
                                      : paidAmount}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-700">—</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2 px-3 text-right font-mono-tabular font-bold text-slate-900 dark:text-white whitespace-nowrap border-l border-slate-100 dark:border-[#1E293B]">
                            {formatETB(memberRangeSum)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Individual Member Summary Reports */}
      {subTab === 'member' && (
        <MemberGeneralReportView
          members={members}
          pledges={pledges}
          pledgeHistory={pledgeHistory}
          obligations={obligations}
          contributions={contributions}
          centerSettings={centerSettings}
          canEditMember={canEditMember}
          canEditAccountEmail={canEditAccountEmail}
          onQuickUpdateMember={onQuickUpdateMember}
          onPrintVersionChange={setMemberReportPrintVersion}
          lang={lang}
        />
      )}

      {/* 4. Operational Registers */}
      {subTab === 'registers' && (
        <div ref={registersCardRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="no-print p-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
              {(
                [
                  ['unpaid', lang === 'om' ? 'Hin Kaffalle / Darbe' : 'Unpaid & Overdue'],
                  ['partial', lang === 'om' ? 'Gartokkee Kaffalan' : 'Partial Payments'],
                  ['pledges', lang === 'om' ? 'Galmee Waadaa' : 'Pledges Register'],
                  ['payments', lang === 'om' ? 'Galmee Kaffaltii' : 'Payment Collection Register'],
                  ['registrations', lang === 'om' ? 'Galmee Miseensotaa' : 'Member Registrations'],
                ] as const
              ).map(([rKey, rLabel]) => (
                <button
                  key={rKey}
                  type="button"
                  onClick={() => setRegisterType(rKey)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    registerType === rKey
                      ? 'bg-white dark:bg-[#1E293B] text-[#14243A] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {rLabel}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {registerType === 'registrations' && (
                <button
                  type="button"
                  disabled={members.length === 0 || exportingMembersPdf}
                  onClick={() => void handleExportMembersRegisterPDF()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] border border-[#D4AF37]/60 px-3 py-1.5 text-xs font-bold text-[#F3DF9E] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {exportingMembersPdf
                      ? '...'
                      : lang === 'om'
                      ? `PDF Galmee Guutuu (${members.length})`
                      : `Complete Directory PDF (${members.length})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportRegisterCSV}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {registerType === 'registrations'
                    ? lang === 'om'
                      ? `CSV Galmee (${filteredMembersScope.length})`
                      : `Directory CSV (${filteredMembersScope.length})`
                    : lang === 'om'
                    ? `CSV Kaffaltii (${rangeContributions.length})`
                    : `Payments CSV (${rangeContributions.length})`}
                </span>
              </button>
              <button
                type="button"
                onClick={handleDownloadRegisterExcel}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{t.actions.downloadReport}</span>
              </button>
              <PngExportButton
                targetRef={registersCardRef}
                filename={`Al-Furqaan-Register-${registerType}-${rangeSlug}`}
                lang={lang}
                compact
              />
            </div>
          </div>

          <div className="reports-table-wrap overflow-x-auto">
            {registerType === 'pledges' && (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500">
                    <th className="py-2.5 px-4">{t.pledges.pledgeRef}</th>
                    <th className="py-2.5 px-4">{t.labels.fullName}</th>
                    <th className="py-2.5 px-4">{t.pledges.startPeriod}</th>
                    <th className="py-2.5 px-4">{t.labels.statusLabel}</th>
                    <th className="py-2.5 px-4 text-right">{t.pledges.monthlyAmount}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {pledges
                    .filter((p) => !hasMemberFilter || filteredMemberIdsSet.has(p.memberId))
                    .map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold">{p.pledgeReference}</td>
                      <td className="py-2.5 px-4 font-semibold">{p.memberName} ({p.memberId})</td>
                      <td className="py-2.5 px-4">{p.startMonth} {p.startYear} E.C.</td>
                      <td className="py-2.5 px-4">{t.pledgeStatus[p.status]}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-bold">{formatETB(p.monthlyAmountETB)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {(registerType === 'unpaid' || registerType === 'partial') && (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500">
                    <th className="py-2.5 px-4">{t.labels.fullName}</th>
                    <th className="py-2.5 px-4">{t.labels.phone}</th>
                    <th className="py-2.5 px-4">{t.labels.ethiopianMonth}</th>
                    <th className="py-2.5 px-4 text-right">{t.labels.expectedAmount}</th>
                    <th className="py-2.5 px-4 text-right">{t.labels.alreadyPaid}</th>
                    <th className="py-2.5 px-4 text-right">{t.labels.remainingBalance}</th>
                    <th className="py-2.5 px-4">{t.labels.statusLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {rangeSummary.rows
                    .filter((r) =>
                      registerType === 'unpaid'
                        ? r.status === 'unpaid' || r.status === 'overdue'
                        : r.status === 'partially_paid'
                    )
                    .map((r) => (
                      <tr key={r.obligationKey}>
                        <td className="py-2.5 px-4 font-semibold">
                          {r.member.fullName} ({r.member.memberId})
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular">{r.member.phoneNumber}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono-tabular">
                          {r.ethiopianMonth} {r.ethiopianYear}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular">{formatETB(r.expectedAmountETB)}</td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular text-emerald-700">{formatETB(r.paidAmountETB)}</td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-rose-600">{formatETB(r.remainingAmountETB)}</td>
                        <td className="py-2.5 px-4">{t.obligationStatus[r.status]}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            )}

            {registerType === 'payments' && (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500">
                    <th className="py-2.5 px-4">{t.labels.receiptNo}</th>
                    <th className="py-2.5 px-4">{t.labels.fullName}</th>
                    <th className="py-2.5 px-4">{t.labels.ethiopianMonth}</th>
                    <th className="py-2.5 px-4">{t.labels.paymentMethod}</th>
                    <th className="py-2.5 px-4 text-right">{t.labels.amountETB}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {rangeContributions.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold">{c.receiptNumber}</td>
                      <td className="py-2.5 px-4 font-semibold">{c.memberName} ({c.memberId})</td>
                      <td className="py-2.5 px-4">{c.ethiopianMonth} {c.ethiopianYear}</td>
                      <td className="py-2.5 px-4">{t.paymentMethods[c.paymentMethod] || c.paymentMethod}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-bold">{formatETB(c.amountETB)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {registerType === 'registrations' && (
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500">
                    <th className="py-2.5 px-4">{t.labels.memberCode}</th>
                    <th className="py-2.5 px-4">{t.labels.fullName}</th>
                    <th className="py-2.5 px-4">{t.labels.phone}</th>
                    <th className="py-2.5 px-4">{t.labels.registrationDate}</th>
                    <th className="py-2.5 px-4 text-right">{t.labels.monthlyPledge}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {filteredMembersScope.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold">{m.memberId}</td>
                      <td className="py-2.5 px-4 font-semibold">{m.fullName}</td>
                      <td className="py-2.5 px-4 font-mono-tabular">{m.phoneNumber}</td>
                      <td className="py-2.5 px-4 font-mono-tabular">
                        {formatEthiopianDate(m.registrationDate || m.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-bold">{formatETB(m.monthlyPledgeETB)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 5. Google Workspace (Sheets, Drive, Gmail) */}
      {subTab === 'workspace' && (
        <GoogleWorkspacePanel
          members={members}
          contributions={contributions}
          centerSettings={centerSettings}
          ethiopianYear={periodRange.endYear}
          workspaceSync={workspaceSync}
          lang={lang}
        />
      )}
    </div>
  );
};

