import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { formatChartPercent } from '../utils/chartFormatters';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  EyeOff,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  MessageSquare,
  Printer,
  Search,
  Send,
  Share2,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AL_FURQAAN_BANK_ACCOUNTS,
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
  MemberSummaryReportRow,
  buildMemberGeneralReportPDF,
  computeMemberSummaryRows,
  downloadMemberGeneralReportCSV,
} from '../utils/pdfGenerator';
import {
  MissingCriticalMemberFieldsResult,
  addETB,
  buildMemberNotificationDispatchTargets,
  buildSmsDispatchUrl,
  buildTelegramDispatchUrl,
  buildWhatsAppDispatchUrl,
  computeMonthlyCollectionSummary,
  computeYear12MonthPerformance,
  getMissingCriticalMemberFields,
  isElapsedOrCurrentPastDay20Period,
  isMemberEffectivelyActive,
  isPeriodBeforeMemberRegistration,
} from '../utils/financeEngine';
import { downloadMemberContributionsExcel } from '../utils/excelExport';
import { printSheetElement } from '../utils/printHelper';
import { AlFurqaanSignature, AlFurqaanStamp } from './AlFurqaanStamp';
import { MemberQuickFillModal } from './MemberQuickFillModal';

interface MemberGeneralReportViewProps {
  members: Member[];
  pledges?: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  canEditMember?: (member: Member) => boolean;
  canEditAccountEmail?: boolean;
  onQuickUpdateMember?: (member: Member, updates: QuickFillMemberUpdate) => Promise<void>;
  onPrintVersionChange?: (active: boolean) => void;
  lang: Language;
}

const OCCUPATION_FILTER_KEYS: MemberCategory[] = [
  'student',
  'teacher',
  'supporter',
  'merchant',
  'gov_employee',
  'self_employed',
  'ngo',
  'other',
];

export const MemberGeneralReportView: React.FC<MemberGeneralReportViewProps> = ({
  members,
  pledges = [],
  pledgeHistory = [],
  obligations = [],
  contributions,
  centerSettings,
  canEditMember,
  canEditAccountEmail = false,
  onQuickUpdateMember,
  onPrintVersionChange,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const mr = t.memberReport;
  const currentEth = getCurrentEthiopianDate();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const trendChartRef = useRef<HTMLDivElement | null>(null);
  const memberBreakdownTableRef = useRef<HTMLDivElement | null>(null);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year]);

  const [selectedYear, setSelectedYear] = useState<number>(currentEth.year);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [onlyMissingFilter, setOnlyMissingFilter] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('all');
  const [busyAction, setBusyAction] = useState<'pdf' | 'share' | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [printVersion, setPrintVersion] = useState(false);
  const [quickFillMember, setQuickFillMember] = useState<Member | null>(null);
  const [copiedAccountNo, setCopiedAccountNo] = useState<string | null>(null);

  const handleCopyAccount = async (accountNumber: string) => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopiedAccountNo(accountNumber);
      window.setTimeout(() => {
        setCopiedAccountNo((prev) => (prev === accountNumber ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard write errors in restricted iframe environments
    }
  };

  useEffect(() => {
    onPrintVersionChange?.(printVersion);
    return () => {
      onPrintVersionChange?.(false);
    };
  }, [printVersion, onPrintVersionChange]);

  const allSummaryRows = useMemo(
    () => computeMemberSummaryRows(members, contributions, selectedYear),
    [members, contributions, selectedYear]
  );

  const missingByMemberId = useMemo(() => {
    const map = new Map<string, MissingCriticalMemberFieldsResult>();
    allSummaryRows.forEach((r) => {
      map.set(r.member.id, getMissingCriticalMemberFields(r.member));
    });
    return map;
  }, [allSummaryRows]);

  const baseFilteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSummaryRows.filter((row) => {
      if (categoryFilter !== 'all' && (row.member.category || 'other') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const m = row.member;
      return (
        row.memberName.toLowerCase().includes(q) ||
        row.memberId.toLowerCase().includes(q) ||
        row.phoneNumber.toLowerCase().includes(q) ||
        (m.altPhoneNumber || '').toLowerCase().includes(q) ||
        (m.city || '').toLowerCase().includes(q) ||
        (m.kebele || '').toLowerCase().includes(q) ||
        (m.halqa || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.memberAccountEmail || '').toLowerCase().includes(q)
      );
    });
  }, [allSummaryRows, categoryFilter, searchQuery]);

  const missingSummaryStats = useMemo(() => {
    let totalMembersMissing = 0;
    let phoneCount = 0;
    let emailCount = 0;
    let cityCount = 0;
    let genderCount = 0;
    let firstMissingMember: Member | null = null;

    baseFilteredRows.forEach((row) => {
      const info = missingByMemberId.get(row.member.id);
      if (!info || !info.hasMissingCritical) return;
      totalMembersMissing += 1;
      if (!firstMissingMember) firstMissingMember = row.member;
      if (info.missingPhone) phoneCount += 1;
      if (info.missingEmail) emailCount += 1;
      if (info.missingCity) cityCount += 1;
      if (info.missingGender) genderCount += 1;
    });

    return {
      totalMembersMissing,
      phoneCount,
      emailCount,
      cityCount,
      genderCount,
      firstMissingMember: firstMissingMember as Member | null,
    };
  }, [baseFilteredRows, missingByMemberId]);

  const filteredRows = useMemo(() => {
    if (!onlyMissingFilter) return baseFilteredRows;
    return baseFilteredRows.filter((row) => missingByMemberId.get(row.member.id)?.hasMissingCritical);
  }, [baseFilteredRows, onlyMissingFilter, missingByMemberId]);

  const focusedRow: MemberSummaryReportRow | null = useMemo(() => {
    if (selectedMemberId === 'all') return null;
    return allSummaryRows.find((r) => r.memberId === selectedMemberId) || null;
  }, [allSummaryRows, selectedMemberId]);

  const activeRows = useMemo(
    () => (focusedRow ? [focusedRow] : filteredRows),
    [focusedRow, filteredRows]
  );

  const totals = useMemo(() => {
    return activeRows.reduce(
      (acc, r) => {
        acc.annual += r.annualPledgeETB;
        acc.paid += r.totalContributedETB;
        acc.remaining += r.remainingPledgeETB;
        acc.missedPastTotal += r.missedPastPledgeTotalETB;
        return acc;
      },
      { annual: 0, paid: 0, remaining: 0, missedPastTotal: 0 }
    );
  }, [activeRows]);

  const oversightMetrics = useMemo(() => {
    const activeMembers = members.filter(isMemberEffectivelyActive);
    const activePledges = pledges.filter((p) => p.status === 'active');
    const explicitActiveCommitment = addETB(...activePledges.map((p) => p.monthlyAmountETB));
    const pledgedMemberIds = new Set(pledges.map((p) => p.memberId));
    const legacyActivePledgedMembers = activeMembers.filter(
      (m) => !pledgedMemberIds.has(m.memberId) && (m.monthlyPledgeETB || 0) > 0
    );
    const legacyActiveCommitment = addETB(
      ...legacyActivePledgedMembers.map((m) => m.monthlyPledgeETB || 0)
    );
    const totalMonthlyCommittedETB = addETB(explicitActiveCommitment, legacyActiveCommitment);
    const activePledgesCount = activePledges.length + legacyActivePledgedMembers.length;

    const currentMonthSummary = computeMonthlyCollectionSummary({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear: currentEth.year,
      ethiopianMonth: currentEth.month,
      nowEth: currentEth,
    });

    return {
      totalRegisteredMembers: members.length,
      activeMembersCount: activeMembers.length,
      inactiveOrSuspendedCount: Math.max(0, members.length - activeMembers.length),
      activePledgesCount,
      totalMonthlyCommittedETB,
      annualizedCommittedETB: addETB(...Array(12).fill(totalMonthlyCommittedETB)),
      currentMonthSummary,
    };
  }, [members, pledges, pledgeHistory, obligations, contributions, currentEth]);

  const currentYearTrendData = useMemo(() => {
    const series = computeYear12MonthPerformance({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear: currentEth.year,
      nowEth: currentEth,
    });

    const totalCollectedYear = addETB(...series.map((s) => s.collectedETB));
    const totalExpectedYear = addETB(...series.map((s) => s.expectedETB));
    const overallRatePct =
      totalExpectedYear > 0
        ? Math.min(100, Math.round((totalCollectedYear / totalExpectedYear) * 1000) / 10)
        : 0;

    return {
      points: series.map((s) => ({
        month: s.shortLabel.slice(0, 4),
        fullMonth: s.fullLabel,
        collectedETB: s.collectedETB,
        expectedETB: s.expectedETB,
        pendingETB: s.pendingETB,
        collectionRatePct: s.collectionRatePct,
      })),
      totalCollectedYear,
      totalExpectedYear,
      overallRatePct,
    };
  }, [members, pledges, pledgeHistory, obligations, contributions, currentEth]);

  const selectedYearTrendSeries = useMemo(
    () =>
      computeYear12MonthPerformance({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
      }),
    [members, pledges, pledgeHistory, obligations, contributions, selectedYear, currentEth]
  );

  const shareSummaryText = useMemo(() => {
    if (focusedRow) {
      const m = focusedRow.member;
      const loc = [m.city, m.kebele].filter(Boolean).join(' / ');
      const regSource = m.registrationDate || m.createdAt;
      const regStr = regSource ? formatEthiopianDate(regSource, { withMonthName: true }) : '';
      return [
        mr.quranAyah,
        mr.documentHeader,
        `Bara (E.C.): ${selectedYear}`,
        `${mr.columns.memberName}: ${focusedRow.memberName} (${focusedRow.memberId})`,
        focusedRow.phoneNumber ? `${t.labels.phone}: ${focusedRow.phoneNumber}` : '',
        m.altPhoneNumber ? `${mr.altPhone}: ${m.altPhoneNumber}` : '',
        `${mr.category}: ${t.memberCategories[m.category || 'other']}`,
        loc ? `${mr.addressLocation}: ${loc}` : '',
        m.halqa ? `${mr.halqa}: ${m.halqa}` : '',
        regStr ? `${mr.regDate}: ${regStr}` : '',
        `${mr.columns.monthlyPledge}: ${formatETB(focusedRow.monthlyPledgeETB)}`,
        `${mr.columns.annualPledge}: ${formatETB(focusedRow.annualPledgeETB)}`,
        `${mr.columns.monthsParticipated}: ${focusedRow.monthsParticipated} / 12 ${mr.monthsUnit}`,
        `${mr.columns.missedPastMonths}: ${focusedRow.missedPastMonthsCount} / ${focusedRow.pastElapsedMonthsCount} ${mr.monthsUnit}`,
        `${mr.columns.missedPastPledgeTotal}: ${formatETB(focusedRow.missedPastPledgeTotalETB)}`,
        `${mr.columns.totalContributed}: ${formatETB(focusedRow.totalContributedETB)}`,
        `${mr.columns.remainingPledge}: ${formatETB(focusedRow.remainingPledgeETB)}`,
        '',
        `${mr.bankAccountsTitle}:`,
        ...AL_FURQAAN_BANK_ACCOUNTS.map(
          (acct) =>
            `• ${acct.bankShortName}: ${acct.accountNumber}${
              acct.accountName ? ` (${acct.accountName})` : ''
            }`
        ),
        '',
        `${mr.galataLabel}:`,
        mr.galataMessage,
        mr.galataAmharic,
        mr.galataArabic,
        mr.quranAyah,
        mr.directorTitle,
        mr.stampLine1,
      ]
        .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
        .join('\n');
    }

    return [
      mr.quranAyah,
      mr.documentHeader,
      `Bara (E.C.): ${selectedYear}`,
      `${mr.summaryMembersCount}: ${activeRows.length}`,
      `${mr.summaryAnnualTotal}: ${formatETB(totals.annual)}`,
      `${mr.summaryCollectedTotal}: ${formatETB(totals.paid)}`,
      `${mr.summaryMissedPastTotal}: ${formatETB(totals.missedPastTotal)}`,
      `${mr.summaryRemainingTotal}: ${formatETB(totals.remaining)}`,
      '',
      `${mr.bankAccountsTitle}:`,
      ...AL_FURQAAN_BANK_ACCOUNTS.map(
        (acct) =>
          `• ${acct.bankShortName}: ${acct.accountNumber}${
            acct.accountName ? ` (${acct.accountName})` : ''
          }`
      ),
      '',
      `${mr.galataLabel}:`,
      mr.galataMessage,
      mr.galataAmharic,
      mr.galataArabic,
      mr.quranAyah,
      mr.directorTitle,
    ].join('\n');
  }, [focusedRow, activeRows.length, totals, mr, selectedYear, t]);

  const whatsappHref = useMemo(() => {
    const phone = focusedRow
      ? focusedRow.member.whatsappPhone || focusedRow.phoneNumber || focusedRow.member.altPhoneNumber || ''
      : '';
    return buildWhatsAppDispatchUrl(phone, shareSummaryText);
  }, [focusedRow, shareSummaryText]);

  const smsHref = useMemo(() => {
    const phone = focusedRow
      ? focusedRow.phoneNumber || focusedRow.member.altPhoneNumber || focusedRow.member.whatsappPhone || ''
      : '';
    return buildSmsDispatchUrl(phone, shareSummaryText);
  }, [focusedRow, shareSummaryText]);

  const telegramHref = useMemo(() => {
    const centerOrOrigin =
      typeof window !== 'undefined'
        ? window.location.origin
        : centerSettings.centerName || 'Al-Furqaan';
    return buildTelegramDispatchUrl(
      centerOrOrigin,
      shareSummaryText,
      focusedRow?.member.telegramUsername
    );
  }, [focusedRow, shareSummaryText, centerSettings.centerName]);

  const handleDownloadPDF = async () => {
    if (activeRows.length === 0) return;
    setBusyAction('pdf');
    setShareNotice(null);
    try {
      const built = await buildMemberGeneralReportPDF({
        rows: activeRows,
        center: centerSettings,
        ethiopianYear: selectedYear,
        singleMember: focusedRow,
        yearTrendRows: selectedYearTrendSeries,
        lang,
        customFileName: focusedRow
          ? `Al-Furqaan-Annual-Statement-${focusedRow.memberId}-${selectedYear}-EC.pdf`
          : undefined,
      });
      built.save();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSingleRowPDF = async (row: MemberSummaryReportRow) => {
    if (busyAction !== null) return;
    setBusyAction('pdf');
    setShareNotice(null);
    try {
      const built = await buildMemberGeneralReportPDF({
        rows: [row],
        center: centerSettings,
        ethiopianYear: selectedYear,
        singleMember: row,
        yearTrendRows: selectedYearTrendSeries,
        lang,
        customFileName: `Al-Furqaan-Annual-Statement-${row.memberId}-${selectedYear}-EC.pdf`,
      });
      built.save();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePDF = async () => {
    if (activeRows.length === 0) return;
    setBusyAction('share');
    setShareNotice(null);
    try {
      const built = await buildMemberGeneralReportPDF({
        rows: activeRows,
        center: centerSettings,
        ethiopianYear: selectedYear,
        singleMember: focusedRow,
        yearTrendRows: selectedYearTrendSeries,
        lang,
        customFileName: focusedRow
          ? `Al-Furqaan-Annual-Statement-${focusedRow.memberId}-${selectedYear}-EC.pdf`
          : undefined,
      });
      const pdfFile = new File([built.blob], built.fileName, {
        type: 'application/pdf',
      });

      const nav = typeof navigator !== 'undefined' ? navigator : null;
      const canShareFiles =
        Boolean(nav && typeof nav.share === 'function') &&
        (!nav?.canShare || nav.canShare({ files: [pdfFile] }));

      if (canShareFiles && nav) {
        try {
          await nav.share({
            files: [pdfFile],
            title: mr.documentHeader,
            text: shareSummaryText,
          });
          setShareNotice(mr.shareSuccessNotice);
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          // Fall through to downloading the PDF file for manual Telegram/WhatsApp attachment
        }
      }

      built.save();
      setShareNotice(mr.shareFallbackNotice);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadCSV = () => {
    if (activeRows.length === 0) return;
    const fileName = focusedRow
      ? `Gabaasa-${focusedRow.memberId}-${selectedYear}-EC.csv`
      : `Gabaasa-Walii-galaa-Miseensootaa-${selectedYear}-EC.csv`;
    downloadMemberGeneralReportCSV(activeRows, selectedYear, fileName);
  };

  const handleDownloadExcel = () => {
    if (activeRows.length === 0) return;
    const fileName = focusedRow
      ? `Gabaasa-${focusedRow.memberId}-${selectedYear}-EC.xlsx`
      : `Gabaasa-Walii-galaa-Miseensootaa-${selectedYear}-EC.xlsx`;
    downloadMemberContributionsExcel({
      rows: activeRows,
      ethiopianYear: selectedYear,
      centerName: centerSettings.centerName || t.centerDefaultName,
      lang,
      fileName,
    });
  };

  const handleQuickFillSave = async (target: Member, updates: QuickFillMemberUpdate) => {
    if (!onQuickUpdateMember) return;
    await onQuickUpdateMember(target, updates);
    setShareNotice(`${mr.quickFillSaved} (${target.memberId} — ${target.fullName})`);
  };

  return (
    <div className="space-y-6">
      {/* Minimalist Print Version Control Strip (Hidden on physical paper) */}
      {printVersion && (
        <div className="no-print rounded-xl border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <Printer className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-white">
              {mr.printVersionLabel}:
            </span>
            <span>{mr.printVersionHint}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={() =>
                printSheetElement(
                  sheetRef.current,
                  focusedRow
                    ? `${focusedRow.memberId}-${selectedYear}-EC`
                    : `Al-Furqaan-Member-Summary-${selectedYear}-EC`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.actions.printReceipt}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintVersion(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>{mr.exitPrintVersion}</span>
            </button>
          </div>
        </div>
      )}

      {/* High-Level Financial Oversight KPI Card Grid & Current Year Monthly Collection Trend Chart */}
      {!printVersion && (
        <div className="no-print space-y-4">
          {/* 3-Card Financial Oversight KPI Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. Total Registered Members */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {mr.totalRegisteredMembers}
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {oversightMetrics.totalRegisteredMembers}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5 text-[#14243A] dark:text-[#E7D5AC]" />
                </div>
              </div>
              <div className="pt-2.5 border-t border-slate-100 dark:border-[#1E293B] text-xs font-mono-tabular text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {oversightMetrics.activeMembersCount} {mr.activeMembersSub}
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {oversightMetrics.inactiveOrSuspendedCount} {mr.inactiveMembersSub}
                </span>
              </div>
            </div>

            {/* 2. Active Pledges */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {mr.activePledgesLabel}
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                    <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-white">
                      {oversightMetrics.activePledgesCount}
                    </span>
                    <span className="text-sm font-bold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC]">
                      ({formatETB(oversightMetrics.totalMonthlyCommittedETB)} / {mr.perMonthShort})
                    </span>
                  </div>
                </div>
                <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center shrink-0">
                  <CalendarCheck className="w-5 h-5 text-[#B48A3E] dark:text-[#E7D5AC]" />
                </div>
              </div>
              <div className="pt-2.5 border-t border-slate-100 dark:border-[#1E293B] text-xs font-mono-tabular text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {mr.pledgedMembersSub}:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {oversightMetrics.activePledgesCount}
                  </strong>
                </span>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {formatETB(oversightMetrics.annualizedCommittedETB)} / {mr.perYearShort}
                </span>
              </div>
            </div>

            {/* 3. Current Month Collection Status */}
            {(() => {
              const cm = oversightMetrics.currentMonthSummary;
              const statusTone =
                cm.collectionRatePct >= 80
                  ? {
                      text: mr.statusOnTrack,
                      textClass: 'text-emerald-700 dark:text-emerald-400',
                      barClass: 'bg-emerald-600',
                    }
                  : cm.collectionRatePct >= 40
                  ? {
                      text: mr.statusInProgress,
                      textClass: 'text-amber-700 dark:text-amber-400',
                      barClass: 'bg-amber-500',
                    }
                  : {
                      text: mr.statusNeedsFollowup,
                      textClass: 'text-rose-700 dark:text-rose-400',
                      barClass: 'bg-rose-600',
                    };

              return (
                <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                        <span>{mr.currentMonthStatusLabel}</span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono-tabular text-slate-700 dark:text-slate-300">
                          {currentEth.month} {currentEth.year} E.C.
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
                        <span className="text-2xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                          {formatETB(cm.totalVerifiedCollectedETB)}
                        </span>
                        <span className={`text-xs font-bold font-mono-tabular ${statusTone.textClass}`}>
                          {cm.collectionRatePct}% · {statusTone.text}
                        </span>
                      </div>
                    </div>
                    <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center shrink-0">
                      <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${statusTone.barClass}`}
                        style={{ width: `${Math.min(100, Math.max(0, cm.collectionRatePct))}%` }}
                      />
                    </div>
                    <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {mr.expectedShort}: {formatETB(cm.totalExpectedETB)}
                      </span>
                      <span>
                        {cm.paidFullCount}/{cm.expectedMembersCount} {mr.paidShort}
                        {cm.totalPendingVerificationETB > 0
                          ? ` · ${mr.pendingShort}: ${formatETB(cm.totalPendingVerificationETB)}`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Monthly Collection Trends Recharts LineChart (Current Ethiopian Year) */}
          <div ref={trendChartRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center shrink-0 mt-0.5">
                  <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {mr.trendChartTitle} {currentEth.year} E.C.
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {mr.trendChartSubtitle}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
                <span>
                  {mr.collectedShort}:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatETB(currentYearTrendData.totalCollectedYear)}
                  </strong>
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
                <span>
                  {mr.expectedShort}:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {formatETB(currentYearTrendData.totalExpectedYear)}
                  </strong>
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
                <span>
                  {mr.collectionRateLabel}:{' '}
                  <strong className="text-[#14243A] dark:text-[#E7D5AC]">
                    {currentYearTrendData.overallRatePct}%
                  </strong>
                </span>
                <PngExportButton
                  targetRef={trendChartRef}
                  filename={`Al-Furqaan-Member-Trend-${currentEth.year}-EC`}
                  lang={lang}
                  compact
                />
              </div>
            </div>

            <SafeChartContainer className="w-full" minHeight={256} aspect={2.8} maxHeight={320}>
                <LineChart
                  data={currentYearTrendData.points}
                  margin={{ top: 22, right: 16, left: 4, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    opacity={0.22}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={60}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatETB(Number(value || 0)),
                      String(name || ''),
                    ]}
                    labelFormatter={(_, payload) => {
                      const pt = payload?.[0]?.payload as
                        | {
                            fullMonth?: string;
                            collectionRatePct?: number;
                            pendingETB?: number;
                          }
                        | undefined;
                      if (!pt?.fullMonth) return '';
                      const pendingNote =
                        pt.pendingETB && pt.pendingETB > 0
                          ? ` · ${mr.trendChartPending}: ${formatETB(pt.pendingETB)}`
                          : '';
                      return `${pt.fullMonth} (${pt.collectionRatePct ?? 0}%)${pendingNote}`;
                    }}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Line
                    type="monotone"
                    dataKey="expectedETB"
                    name={mr.trendChartExpected}
                    stroke="#C6A15B"
                    strokeWidth={2.25}
                    strokeDasharray="6 3"
                    dot={{ r: 3, fill: '#C6A15B', strokeWidth: 2, stroke: '#ffffff' }}
                    activeDot={{ r: 5, fill: '#203B5B', stroke: '#C6A15B', strokeWidth: 2 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="collectedETB"
                    name={mr.trendChartCollected}
                    stroke="#059669"
                    strokeWidth={2.75}
                    dot={{ r: 4, fill: '#059669', strokeWidth: 2, stroke: '#ffffff' }}
                    activeDot={{ r: 6, fill: '#047857', stroke: '#A7F3D0', strokeWidth: 2 }}
                  >
                    <LabelList
                      dataKey="collectionRatePct"
                      position="top"
                      offset={8}
                      formatter={formatChartPercent}
                      style={{ fontSize: 10, fontWeight: 700, fill: '#047857' }}
                    />
                  </Line>
                </LineChart>
            </SafeChartContainer>
          </div>

          {/* Filtered Selection Report Metrics Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {mr.summaryMembersCount}
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
                  {activeRows.length}
                </div>
              </div>
              <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {mr.summaryAnnualTotal}
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
                  {formatETB(totals.annual)}
                </div>
              </div>
              <CalendarCheck className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {mr.summaryCollectedTotal}
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 truncate">
                  {formatETB(totals.paid)}
                </div>
              </div>
              <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>

            <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/40 bg-white dark:bg-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {mr.summaryMissedPastTotal}
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono-tabular text-rose-700 dark:text-rose-400 truncate">
                  {formatETB(totals.missedPastTotal)}
                </div>
              </div>
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {mr.summaryRemainingTotal}
                </div>
                <div className="mt-0.5 text-lg font-bold font-mono-tabular text-amber-700 dark:text-amber-400 truncate">
                  {formatETB(totals.remaining)}
                </div>
              </div>
              <UserCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            </div>
          </div>
        </div>
      )}

      {/* Missing Critical Member Info Alert & Quick Filter */}
      {!printVersion && missingSummaryStats.totalMembersMissing > 0 && (
        <div className="no-print rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-amber-950 dark:text-amber-200">
                {mr.missingDataTitle} · {missingSummaryStats.totalMembersMissing}{' '}
                {lang === 'om' ? 'Miseensota' : 'Member(s)'}
              </div>
              <div className="text-amber-900/90 dark:text-amber-300/90 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tabular">
                {missingSummaryStats.phoneCount > 0 && (
                  <span>
                    {mr.missingFieldLabels.phoneNumber}: {missingSummaryStats.phoneCount}
                  </span>
                )}
                {missingSummaryStats.emailCount > 0 && (
                  <span>
                    {mr.missingFieldLabels.email}: {missingSummaryStats.emailCount}
                  </span>
                )}
                {missingSummaryStats.cityCount > 0 && (
                  <span>
                    {mr.missingFieldLabels.city}: {missingSummaryStats.cityCount}
                  </span>
                )}
                {missingSummaryStats.genderCount > 0 && (
                  <span>
                    {mr.missingFieldLabels.gender}: {missingSummaryStats.genderCount}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!focusedRow && (
              <button
                type="button"
                onClick={() => setOnlyMissingFilter((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors whitespace-nowrap ${
                  onlyMissingFilter
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-white dark:bg-[#0F172A] border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70'
                }`}
              >
                <span>
                  {onlyMissingFilter
                    ? mr.showAllFilter
                    : `${mr.missingOnlyFilter} (${missingSummaryStats.totalMembersMissing})`}
                </span>
              </button>
            )}
            {onQuickUpdateMember &&
              missingSummaryStats.firstMissingMember &&
              (!canEditMember || canEditMember(missingSummaryStats.firstMissingMember)) && (
                <button
                  type="button"
                  onClick={() => setQuickFillMember(missingSummaryStats.firstMissingMember)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>
                    {mr.quickFillBtn} ({missingSummaryStats.firstMissingMember.memberId})
                  </span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Filter & Export Controls */}
      {!printVersion && (
      <div className="no-print rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {lang === 'om' ? 'Barbaacha Miseensaa' : 'Search Member'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.labels.searchMembers}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Individual Member Selector */}
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {mr.individualFilterLabel}
            </label>
            <select
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="all">{mr.allFilteredOption}</option>
              {allSummaryRows.map((row) => (
                <option key={row.member.id} value={row.memberId}>
                  {row.memberId} — {row.memberName}
                </option>
              ))}
            </select>
          </div>

          {/* Occupation Filter */}
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {t.labels.category}
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | MemberCategory)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="all">{t.labels.allCategories}</option>
              {OCCUPATION_FILTER_KEYS.map((cat) => (
                <option key={cat} value={cat}>
                  {t.memberCategories[cat]}
                </option>
              ))}
            </select>
          </div>

          {/* Ethiopian Year */}
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {t.labels.ethiopianYear}
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} E.C.
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="pt-3 border-t border-slate-100 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {focusedRow ? (
              <button
                type="button"
                onClick={() => setSelectedMemberId('all')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{mr.clearMemberSelection}</span>
              </button>
            ) : (
              <span>{mr.selectMemberHint}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={activeRows.length === 0 || busyAction !== null}
              onClick={() => void handleDownloadPDF()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{busyAction === 'pdf' ? '...' : mr.downloadPdf}</span>
            </button>

            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={handleDownloadCSV}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{mr.downloadCsv}</span>
            </button>

            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={handleDownloadExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Excel (.xlsx) Buusi' : 'Download Excel (.xlsx)'}</span>
            </button>

            <PngExportButton
              targetRef={sheetRef}
              filename={
                focusedRow
                  ? `Gabaasa-${focusedRow.memberId}-${selectedYear}-EC`
                  : `Gabaasa-Walii-galaa-Miseensootaa-${selectedYear}-EC`
              }
              lang={lang}
              className="py-2 px-3"
            />

            <button
              type="button"
              role="switch"
              aria-checked={printVersion}
              onClick={() => setPrintVersion((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                printVersion
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{mr.printVersionLabel}</span>
            </button>

            <button
              type="button"
              disabled={activeRows.length === 0}
              onClick={() =>
                printSheetElement(
                  sheetRef.current,
                  focusedRow
                    ? `${focusedRow.memberId}-${selectedYear}-EC`
                    : `Al-Furqaan-Member-Summary-${selectedYear}-EC`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.actions.printReceipt}</span>
            </button>

            <button
              type="button"
              disabled={activeRows.length === 0 || busyAction !== null}
              onClick={() => void handleSharePDF()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{busyAction === 'share' ? '...' : mr.sharePdfBtn}</span>
            </button>

            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>

            <a
              href={smsHref}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-3 py-2 text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 whitespace-nowrap shrink-0 transition-colors"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>SMS</span>
            </a>

            <a
              href={telegramHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 px-3 py-2 text-xs font-semibold text-sky-800 dark:text-sky-300 whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Telegram</span>
            </a>
          </div>
        </div>

        {shareNotice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{shareNotice}</span>
          </div>
        )}
      </div>
      )}

      {/* Official Document Sheet (Premium Islamic Corporate One-Page Landscape Layout) */}
      <div
        ref={sheetRef}
        className={`print-receipt-sheet print-general-report-sheet max-w-[1180px] mx-auto bg-white text-slate-900 overflow-hidden ${
          printVersion
            ? 'rounded-none border border-slate-500 shadow-none'
            : 'rounded-xl border border-[#C6A15B]/50 shadow-sm'
        }`}
      >
        {/* Top Quranic Ayah Bar */}
        <div
          dir="rtl"
          lang="ar"
          className={`print-general-report-ayah ${
            printVersion
              ? 'px-6 py-2 border-b border-slate-300 bg-slate-50 text-center'
              : 'bg-[#08172C] px-6 py-2 border-b border-[#C6A15B]/60 text-center'
          }`}
        >
          <p
            className={`font-certificate-arabic ${
              printVersion
                ? 'text-sm font-bold text-slate-900 leading-relaxed'
                : 'text-sm sm:text-base font-semibold text-[#F3DF9E] leading-relaxed'
            }`}
          >
            {mr.quranAyah}
          </p>
        </div>

        {/* Islamic Corporate Header (Navy + Royal Blue + Gold Accent + Logo) */}
        <div
          className={`print-general-report-header relative ${
            printVersion
              ? 'px-6 py-3.5 border-b-2 border-slate-900 bg-white text-slate-900 flex flex-wrap items-center justify-between gap-4'
              : 'alf-geometric-banner bg-gradient-to-r from-[#0B1F3A] via-[#14243A] to-[#1E3A8A] px-6 py-4 border-b-2 border-[#C6A15B] flex flex-wrap items-center justify-between gap-4 text-white'
          }`}
        >
          <div className="flex items-center gap-4 min-w-0">
            <img
              src="/assets/aistudio/loog_6003b99d.jpg"
              alt="Al-Furqaan Logo"
              className={
                printVersion
                  ? 'w-12 h-12 rounded-full object-cover border border-slate-500 bg-white shrink-0'
                  : 'w-14 h-14 rounded-full object-cover border-2 border-[#D4AF37] bg-white shrink-0'
              }
            />
            <div className="min-w-0">
              <div
                className={`text-[10px] font-bold uppercase tracking-[0.16em] ${
                  printVersion ? 'text-slate-600' : 'text-[#E7D5AC]'
                }`}
              >
                {mr.stampLine1} · {mr.stampLine2}
              </div>
              <h2
                className={`font-display mt-0.5 ${
                  printVersion
                    ? 'text-base sm:text-lg font-bold text-slate-950 leading-snug'
                    : 'text-base sm:text-xl font-bold text-white leading-snug'
                }`}
              >
                {mr.documentHeader}
              </h2>
              <p
                className={`text-[11px] mt-0.5 ${
                  printVersion ? 'text-slate-700' : 'text-slate-200'
                }`}
              >
                {mr.stampLine3}
                {centerSettings.phone ? ` · ${centerSettings.phone}` : ''}
              </p>
            </div>
          </div>

          <div
            className={`text-right shrink-0 px-3.5 py-2 rounded-lg border ${
              printVersion
                ? 'border-slate-300 bg-slate-50'
                : 'border-[#C6A15B]/45 bg-[#08172C]/70'
            }`}
          >
            <div
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                printVersion ? 'text-slate-600' : 'text-[#E7D5AC]'
              }`}
            >
              {t.labels.ethiopianYear}
            </div>
            <div
              className={`text-lg font-bold font-mono-tabular leading-tight ${
                printVersion ? 'text-slate-950' : 'text-white'
              }`}
            >
              {selectedYear} E.C.
            </div>
            <div
              className={`text-[11px] font-mono-tabular mt-0.5 ${
                printVersion ? 'text-slate-700' : 'text-slate-300'
              }`}
            >
              {formatEthiopianDate(new Date(), { withMonthName: true })}
            </div>
          </div>
        </div>

        {/* Document Body */}
        {activeRows.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <div className="text-sm font-semibold text-slate-800">{mr.noDataTitle}</div>
            <div className="text-xs text-slate-500">{mr.noDataHint}</div>
          </div>
        ) : focusedRow ? (
          /* Individual Member Detailed One-Page Landscape Statement */
          <div className={`print-general-report-body ${printVersion ? 'p-4 space-y-3' : 'p-5 space-y-4'}`}>
            {(() => {
              const m = focusedRow.member;
              const missingInfo = missingByMemberId.get(m.id) || getMissingCriticalMemberFields(m);
              const canEditThisMember =
                Boolean(onQuickUpdateMember) && (!canEditMember || canEditMember(m));
              const addressText = [m.city, m.kebele].filter(Boolean).join(' · ') || '—';
              const emailText =
                [m.email, m.memberAccountEmail]
                  .filter((v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx)
                  .join(' / ') || '—';
              const regSource = m.registrationDate || m.createdAt;
              const regDateText = regSource
                ? formatEthiopianDate(regSource, { withMonthName: true })
                : '—';
              const genderText = mr.genderLabels[m.gender || 'unspecified'];
              const highlightMissing = !printVersion;
              const statusLabel = t.status[m.status] || m.status;
              const paymentStanding =
                focusedRow.missedPastMonthsCount === 0 && focusedRow.monthsParticipated > 0
                  ? lang === 'om'
                    ? 'Haala Gaarii'
                    : 'Good Standing'
                  : focusedRow.missedPastMonthsCount > 0
                  ? lang === 'om'
                    ? 'Hordoffii Barbaada'
                    : 'Past Due'
                  : statusLabel;

              return (
                <>
                  {/* Member Identity Ribbon */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border ${
                      printVersion
                        ? 'border-slate-400 bg-slate-50'
                        : 'border-[#1E3A8A]/20 bg-[#F4F6F9]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#1E3A8A] block">
                          {mr.columns.memberName}
                        </span>
                        <span className="text-base font-bold text-[#0B1F3A]">
                          {focusedRow.memberName}
                        </span>
                      </div>
                      <span className="text-slate-300 hidden sm:inline" aria-hidden="true">|</span>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                        <span className="font-mono-tabular font-bold text-[#0B1F3A] bg-white border border-slate-200 px-2 py-0.5 rounded">
                          {focusedRow.memberId}
                        </span>
                        {focusedRow.phoneNumber && (
                          <span className="font-mono-tabular font-semibold">
                            {focusedRow.phoneNumber}
                          </span>
                        )}
                        <span>{t.memberCategories[m.category || 'other']}</span>
                        {m.city && <span>· {m.city}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {mr.status}
                        </div>
                        <div className="text-xs font-bold text-[#0B1F3A]">
                          {statusLabel} · {paymentStanding}
                        </div>
                      </div>
                      {!printVersion && canEditThisMember && (
                        <button
                          type="button"
                          onClick={() => setQuickFillMember(m)}
                          className={`no-print inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            missingInfo.hasMissingCritical
                              ? 'bg-amber-600 hover:bg-amber-700 text-white'
                              : 'border border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>{mr.quickFillBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Financial Dashboard KPI Cards (5 Cards: Monthly, Annual, Total Paid, Outstanding/Past Due, Status) */}
                  <div className="print-general-report-kpis grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    <div
                      className={`rounded-lg border border-t-2 px-3 py-2.5 bg-white ${
                        printVersion ? 'border-slate-400 border-t-slate-800' : 'border-slate-200 border-t-[#0B1F3A]'
                      }`}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {mr.columns.monthlyPledge}
                      </div>
                      <div className="mt-1 text-base font-bold font-mono-tabular text-[#0B1F3A]">
                        {formatETB(focusedRow.monthlyPledgeETB)}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-500">
                        {statusLabel}
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border border-t-2 px-3 py-2.5 bg-white ${
                        printVersion ? 'border-slate-400 border-t-slate-800' : 'border-slate-200 border-t-[#1E3A8A]'
                      }`}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {mr.columns.annualPledge}
                      </div>
                      <div className="mt-1 text-base font-bold font-mono-tabular text-[#1E3A8A]">
                        {formatETB(focusedRow.annualPledgeETB)}
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-mono-tabular text-slate-500">
                        12 × {formatETB(focusedRow.monthlyPledgeETB)}
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border border-t-2 px-3 py-2.5 bg-white ${
                        printVersion ? 'border-slate-400 border-t-slate-800' : 'border-slate-200 border-t-emerald-700'
                      }`}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {mr.columns.totalContributed}
                      </div>
                      <div
                        className={`mt-1 text-base font-bold font-mono-tabular ${
                          printVersion ? 'text-slate-950' : 'text-emerald-700'
                        }`}
                      >
                        {formatETB(focusedRow.totalContributedETB)}
                      </div>
                      <div className="mt-0.5 text-[10.5px] font-mono-tabular text-slate-500">
                        {focusedRow.monthsParticipated} / 12 {mr.monthsUnit}
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border border-t-2 px-3 py-2.5 bg-white ${
                        printVersion ? 'border-slate-400 border-t-slate-800' : 'border-slate-200 border-t-[#C6A15B]'
                      }`}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {mr.columns.remainingPledge}
                      </div>
                      <div
                        className={`mt-1 text-base font-bold font-mono-tabular ${
                          printVersion ? 'text-slate-950' : 'text-amber-800'
                        }`}
                      >
                        {formatETB(focusedRow.remainingPledgeETB)}
                      </div>
                      <div
                        className={`mt-0.5 text-[10.5px] font-mono-tabular ${
                          !printVersion && focusedRow.missedPastPledgeTotalETB > 0
                            ? 'text-rose-700 font-semibold'
                            : 'text-slate-500'
                        }`}
                      >
                        {mr.columns.missedPastPledgeTotal}: {formatETB(focusedRow.missedPastPledgeTotalETB)}
                      </div>
                    </div>

                    <div
                      className={`rounded-lg border border-t-2 px-3 py-2.5 bg-white ${
                        printVersion
                          ? 'border-slate-400 border-t-slate-800'
                          : focusedRow.missedPastMonthsCount > 0
                          ? 'border-rose-200 border-t-rose-700'
                          : 'border-slate-200 border-t-[#C6A15B]'
                      }`}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                        {mr.columns.missedPastMonthsShort}
                      </div>
                      <div
                        className={`mt-1 text-base font-bold font-mono-tabular ${
                          printVersion
                            ? 'text-slate-950'
                            : focusedRow.missedPastMonthsCount > 0
                            ? 'text-rose-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {focusedRow.missedPastMonthsCount} / {focusedRow.pastElapsedMonthsCount}{' '}
                        {mr.monthsUnit}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-500 truncate" title={mr.columns.missedPastMonths}>
                        {paymentStanding}
                      </div>
                    </div>
                  </div>

                  {/* Landscape Split: Member & Registration Info (5 cols) + 12-Month Payment History Table (7 cols) */}
                  <div className="print-general-report-split grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    {/* Left Column: Member Details & Registration Information */}
                    <div
                      className={`lg:col-span-5 rounded-lg border overflow-hidden flex flex-col ${
                        printVersion ? 'border-slate-400 bg-white' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div
                        className={`px-3.5 py-2 border-b flex items-center justify-between ${
                          printVersion
                            ? 'border-slate-400 bg-slate-100 text-slate-950'
                            : 'border-[#C6A15B]/45 bg-[#0B1F3A] text-white'
                        }`}
                      >
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          {mr.memberDetailsTitle}
                        </span>
                        <span
                          className={`text-[10px] font-mono-tabular ${
                            printVersion ? 'text-slate-600' : 'text-[#E7D5AC]'
                          }`}
                        >
                          {focusedRow.memberId}
                        </span>
                      </div>

                      <div className="print-general-report-details p-3.5 flex-1">
                        <div className="print-general-report-details-grid grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                          <div
                            className={
                              highlightMissing && missingInfo.missingPhone
                                ? 'rounded border border-amber-300 bg-amber-50/70 px-2 py-1'
                                : ''
                            }
                          >
                            <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                              <span>{t.labels.phone}</span>
                              {highlightMissing && missingInfo.missingPhone && (
                                <span className="text-[9.5px] font-bold text-amber-700">
                                  {mr.missingLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                              {focusedRow.phoneNumber || '—'}
                            </div>
                          </div>

                          <div>
                            <div className="text-[10.5px] text-slate-500">{mr.altPhone}</div>
                            <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                              {m.altPhoneNumber || '—'}
                            </div>
                          </div>

                          <div
                            className={
                              highlightMissing && missingInfo.missingGender
                                ? 'rounded border border-amber-300 bg-amber-50/70 px-2 py-1'
                                : ''
                            }
                          >
                            <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                              <span>{mr.gender}</span>
                              {highlightMissing && missingInfo.missingGender && (
                                <span className="text-[9.5px] font-bold text-amber-700">
                                  {mr.missingLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-semibold text-slate-900">{genderText}</div>
                          </div>

                          <div>
                            <div className="text-[10.5px] text-slate-500">{mr.category}</div>
                            <div className="mt-0.5 font-semibold text-slate-900">
                              {t.memberCategories[m.category || 'other']}
                            </div>
                          </div>

                          <div
                            className={
                              highlightMissing && missingInfo.missingCity
                                ? 'rounded border border-amber-300 bg-amber-50/70 px-2 py-1'
                                : ''
                            }
                          >
                            <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                              <span>{mr.addressLocation}</span>
                              {highlightMissing && missingInfo.missingCity && (
                                <span className="text-[9.5px] font-bold text-amber-700">
                                  {mr.missingLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-semibold text-slate-900">{addressText}</div>
                          </div>

                          <div>
                            <div className="text-[10.5px] text-slate-500">{mr.halqa}</div>
                            <div className="mt-0.5 font-semibold text-slate-900">{m.halqa || '—'}</div>
                          </div>

                          <div
                            className={
                              highlightMissing && missingInfo.missingEmail
                                ? 'rounded border border-amber-300 bg-amber-50/70 px-2 py-1'
                                : ''
                            }
                          >
                            <div className="text-[10.5px] text-slate-500 flex items-center justify-between">
                              <span>{mr.email}</span>
                              {highlightMissing && missingInfo.missingEmail && (
                                <span className="text-[9.5px] font-bold text-amber-700">
                                  {mr.missingLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-semibold text-slate-900 break-all">
                              {emailText}
                            </div>
                          </div>

                          <div>
                            <div className="text-[10.5px] text-slate-500">{mr.regDate}</div>
                            <div className="mt-0.5 font-mono-tabular font-semibold text-slate-900">
                              {regDateText}
                            </div>
                          </div>

                          <div className="col-span-2 pt-2 border-t border-slate-200/80">
                            <div className="text-[10.5px] text-slate-500">{mr.notes}</div>
                            <div className="mt-0.5 text-slate-800">{m.notes || '—'}</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Column: 12-Month Payment History Structured Table */}
                    <div
                      ref={memberBreakdownTableRef}
                      className={`lg:col-span-7 rounded-lg border overflow-hidden flex flex-col ${
                        printVersion ? 'border-slate-400 bg-white' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div
                        className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${
                          printVersion
                            ? 'border-slate-400 bg-slate-100 text-slate-950'
                            : 'border-[#C6A15B]/45 bg-[#1E3A8A] text-white'
                        }`}
                      >
                        <span className="text-[11px] font-bold uppercase tracking-wider">
                          {mr.monthlyBreakdownTitle} · {selectedYear} E.C.
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10.5px] font-mono-tabular font-semibold ${
                              printVersion ? 'text-slate-700' : 'text-[#F3DF9E]'
                            }`}
                          >
                            {focusedRow.monthsParticipated} /{' '}
                            {ETHIOPIAN_MONTHS.filter(
                              (month) =>
                                (focusedRow.monthAmounts[month] || 0) > 0 ||
                                !isPeriodBeforeMemberRegistration(
                                  focusedRow.member,
                                  selectedYear,
                                  month
                                )
                            ).length}{' '}
                            {mr.monthsUnit} ·{' '}
                            {formatETB(focusedRow.totalContributedETB)}
                          </span>
                          <PngExportButton
                            targetRef={memberBreakdownTableRef}
                            filename={`Gabaasa-Ji-aa-${focusedRow.memberId}-${selectedYear}-EC`}
                            lang={lang}
                            compact
                          />
                        </div>
                      </div>

                      <div className="overflow-x-auto flex-1">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr
                              className={
                                printVersion
                                  ? 'bg-slate-100 border-b border-slate-400 text-[10.5px] font-bold text-slate-900'
                                  : 'bg-[#F4F6F9] border-b border-slate-200 text-[10.5px] font-bold text-[#0B1F3A]'
                              }
                            >
                              <th className="py-2 px-2.5 w-7 text-center">#</th>
                              <th className="py-2 px-2">{t.labels.ethiopianMonth}</th>
                              <th className="py-2 px-2">{t.labels.statusLabel}</th>
                              <th className="py-2 px-2.5 text-right border-r border-slate-200">
                                {t.labels.amountETB}
                              </th>
                              <th className="py-2 px-2.5 w-7 text-center">#</th>
                              <th className="py-2 px-2">{t.labels.ethiopianMonth}</th>
                              <th className="py-2 px-2">{t.labels.statusLabel}</th>
                              <th className="py-2 px-2.5 text-right">{t.labels.amountETB}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/80">
                            {ETHIOPIAN_MONTHS.slice(0, 6).map((leftMonth, idx) => {
                              const rightMonth = ETHIOPIAN_MONTHS[idx + 6];
                              const leftAmt = focusedRow.monthAmounts[leftMonth] || 0;
                              const rightAmt = focusedRow.monthAmounts[rightMonth] || 0;
                              const leftPaid = leftAmt > 0;
                              const rightPaid = rightAmt > 0;
                              const leftBeforeReg =
                                !leftPaid &&
                                isPeriodBeforeMemberRegistration(
                                  focusedRow.member,
                                  selectedYear,
                                  leftMonth
                                );
                              const rightBeforeReg =
                                !rightPaid &&
                                isPeriodBeforeMemberRegistration(
                                  focusedRow.member,
                                  selectedYear,
                                  rightMonth
                                );
                              const leftPastUnpaid =
                                !leftPaid &&
                                !leftBeforeReg &&
                                focusedRow.monthlyPledgeETB > 0 &&
                                isElapsedOrCurrentPastDay20Period(selectedYear, leftMonth, currentEth);
                              const rightPastUnpaid =
                                !rightPaid &&
                                !rightBeforeReg &&
                                focusedRow.monthlyPledgeETB > 0 &&
                                isElapsedOrCurrentPastDay20Period(selectedYear, rightMonth, currentEth);

                              const formatStatusLabel = (
                                paid: boolean,
                                pastUnpaid: boolean,
                                beforeReg: boolean
                              ) =>
                                beforeReg
                                  ? ''
                                  : paid
                                  ? lang === 'om'
                                    ? 'Kafaleera'
                                    : 'Paid'
                                  : pastUnpaid
                                  ? lang === 'om'
                                    ? 'Hin Kaffale'
                                    : 'Unpaid (Past)'
                                  : lang === 'om'
                                  ? 'Eegama'
                                  : 'Pending';

                              return (
                                <tr key={leftMonth} className={idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                                  <td className="py-2 px-2.5 text-center font-mono-tabular text-slate-400">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-2 font-semibold text-slate-900 whitespace-nowrap">
                                    {leftMonth}
                                  </td>
                                  <td
                                    className={`py-2 px-2 font-semibold whitespace-nowrap ${
                                      printVersion
                                        ? 'text-slate-800'
                                        : leftPaid
                                        ? 'text-emerald-700'
                                        : leftPastUnpaid
                                        ? 'text-rose-700'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {formatStatusLabel(leftPaid, leftPastUnpaid, leftBeforeReg)}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-tabular font-bold border-r border-slate-200 whitespace-nowrap ${
                                      printVersion
                                        ? 'text-slate-950'
                                        : leftPaid
                                        ? 'text-slate-900'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {leftBeforeReg ? '' : leftPaid ? formatETB(leftAmt) : '—'}
                                  </td>

                                  <td className="py-2 px-2.5 text-center font-mono-tabular text-slate-400">
                                    {idx + 7}
                                  </td>
                                  <td className="py-2 px-2 font-semibold text-slate-900 whitespace-nowrap">
                                    {rightMonth}
                                  </td>
                                  <td
                                    className={`py-2 px-2 font-semibold whitespace-nowrap ${
                                      printVersion
                                        ? 'text-slate-800'
                                        : rightPaid
                                        ? 'text-emerald-700'
                                        : rightPastUnpaid
                                        ? 'text-rose-700'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {formatStatusLabel(rightPaid, rightPastUnpaid, rightBeforeReg)}
                                  </td>
                                  <td
                                    className={`py-2 px-2.5 text-right font-mono-tabular font-bold whitespace-nowrap ${
                                      printVersion
                                        ? 'text-slate-950'
                                        : rightPaid
                                        ? 'text-slate-900'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {rightBeforeReg ? '' : rightPaid ? formatETB(rightAmt) : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr
                              className={
                                printVersion
                                  ? 'border-t-2 border-slate-900 bg-slate-100 font-bold text-slate-950'
                                  : 'border-t-2 border-[#0B1F3A]/20 bg-[#F4F6F9] font-bold text-[#0B1F3A]'
                              }
                            >
                              <td colSpan={3} className="py-2 px-3">
                                {mr.columns.monthsParticipated}: {focusedRow.monthsParticipated} /{' '}
                                {ETHIOPIAN_MONTHS.filter(
                                  (month) =>
                                    (focusedRow.monthAmounts[month] || 0) > 0 ||
                                    !isPeriodBeforeMemberRegistration(
                                      focusedRow.member,
                                      selectedYear,
                                      month
                                    )
                                ).length}{' '}
                                · {mr.columns.missedPastMonthsShort}:{' '}
                                {focusedRow.missedPastMonthsCount} /{' '}
                                {focusedRow.pastElapsedMonthsCount}
                              </td>
                              <td colSpan={5} className="py-2 px-3 text-right font-mono-tabular">
                                {mr.columns.totalContributed}: {formatETB(focusedRow.totalContributedETB)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        ) : (
          /* Filtered Multi-Member Summary Table */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className={
                    printVersion
                      ? 'border-b border-slate-400 bg-slate-100 text-[11px] font-bold text-slate-900'
                      : 'border-b border-[#C6A15B]/45 bg-[#0B1F3A] text-[11px] font-bold text-white'
                  }
                >
                  <th className={printVersion ? 'py-2 pl-4 pr-2 min-w-[170px]' : 'py-3 pl-6 pr-3 min-w-[190px]'}>
                    {mr.columns.memberName}
                  </th>
                  <th className={printVersion ? 'py-2 px-2 min-w-[190px]' : 'py-3 px-3 min-w-[210px]'}>
                    {mr.memberProfileColumn}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right whitespace-nowrap`}>
                    {mr.columns.monthlyPledge}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right whitespace-nowrap`}>
                    {mr.columns.annualPledge}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-center whitespace-nowrap`}>
                    {mr.columns.monthsParticipated}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-center whitespace-nowrap`}>
                    {mr.columns.missedPastMonthsShort}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right whitespace-nowrap`}>
                    {mr.columns.missedPastPledgeTotal}
                  </th>
                  <th className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right whitespace-nowrap`}>
                    {mr.columns.totalContributed}
                  </th>
                  <th className={`${printVersion ? 'py-2 pl-2 pr-4' : 'py-3 pl-3 pr-6'} text-right whitespace-nowrap`}>
                    {mr.columns.remainingPledge}
                  </th>
                </tr>
              </thead>
              <tbody className={printVersion ? 'divide-y divide-slate-300' : 'divide-y divide-slate-100'}>
                {filteredRows.map((row) => {
                  const m = row.member;
                  const missingInfo =
                    missingByMemberId.get(m.id) || getMissingCriticalMemberFields(m);
                  const canEditThisMember =
                    Boolean(onQuickUpdateMember) && (!canEditMember || canEditMember(m));
                  const locText = [m.city, m.kebele].filter(Boolean).join(' / ');
                  const genderLabel =
                    m.gender && m.gender !== 'unspecified'
                      ? mr.genderLabels[m.gender]
                      : '';
                  const emailText = m.email || m.memberAccountEmail || '';
                  const regSource = m.registrationDate || m.createdAt;
                  const regDateStr = regSource ? formatEthiopianDate(regSource) : '';
                  const categoryLabel = t.memberCategories[m.category || 'other'];
                  const statusLabel = t.status[m.status] || m.status;
                  const missingLabels = missingInfo.missingFields.map(
                    (fKey) => mr.missingFieldLabels[fKey]
                  );

                  return (
                    <tr
                      key={row.member.id}
                      onClick={printVersion ? undefined : () => setSelectedMemberId(row.memberId)}
                      className={
                        printVersion
                          ? 'bg-white'
                          : missingInfo.hasMissingCritical
                          ? 'bg-amber-50/35 hover:bg-amber-50/75 cursor-pointer transition-colors'
                          : 'hover:bg-blue-50/50 cursor-pointer transition-colors'
                      }
                    >
                      <td className={`${printVersion ? 'py-2 pl-4 pr-2' : 'py-3 pl-6 pr-3'} align-top`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-slate-900 whitespace-nowrap">
                            {row.memberName}
                          </div>
                          {!printVersion && (
                            <div
                              className="no-print inline-flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {(() => {
                                const centerName = centerSettings.centerName || t.centerDefaultName;
                                const rowMsg =
                                  lang === 'om'
                                    ? `Assalaamu Alaykum ${row.memberName} (${row.memberId}), Gabaasa Bara ${selectedYear} E.C. (${centerName}): Waadaa Waggaa ${formatETB(row.annualPledgeETB)}, Kaffalame ${formatETB(row.totalContributedETB)}, Haftee ${formatETB(row.remainingPledgeETB)}. Jazaakumullaahu Khayran.`
                                    : `Assalamu Alaikum ${row.memberName} (${row.memberId}), ${selectedYear} E.C. Summary (${centerName}): Annual Pledge ${formatETB(row.annualPledgeETB)}, Paid ${formatETB(row.totalContributedETB)}, Remaining ${formatETB(row.remainingPledgeETB)}. Jazakumullahu Khayran.`;
                                const targets = buildMemberNotificationDispatchTargets(
                                  m,
                                  rowMsg,
                                  centerName
                                );
                                return (
                                  <>
                                    {targets.hasWhatsApp && (
                                      <a
                                        href={targets.whatsappUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={`WhatsApp: ${targets.whatsappPhone}`}
                                        aria-label={`WhatsApp ${row.memberName}`}
                                        className="p-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white transition-colors"
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                      </a>
                                    )}
                                    {targets.hasPhone && (
                                      <a
                                        href={targets.smsUrl}
                                        title={`SMS: ${targets.registeredPhone}`}
                                        aria-label={`SMS ${row.memberName}`}
                                        className="p-1 rounded border border-blue-200 bg-blue-50 text-[#0B1F3A] hover:bg-[#0B1F3A] hover:text-white transition-colors"
                                      >
                                        <MessageSquare className="w-3 h-3" />
                                      </a>
                                    )}
                                  </>
                                );
                              })()}
                              <button
                                type="button"
                                title={`${t.actions.downloadMemberStatementPdf} (${selectedYear} E.C.)`}
                                aria-label={`${t.actions.downloadMemberStatementPdf}: ${row.memberName}`}
                                disabled={busyAction !== null}
                                onClick={() => void handleDownloadSingleRowPDF(row)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white hover:bg-[#0B1F3A] hover:text-white hover:border-[#0B1F3A] px-1.5 py-0.5 text-[10px] font-semibold text-[#0B1F3A] disabled:opacity-45 shrink-0 transition-colors"
                              >
                                <FileText className="w-3 h-3" />
                                <span>PDF</span>
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={
                              printVersion
                                ? 'font-mono text-[10px] text-slate-700 font-semibold'
                                : 'font-mono text-[11px] bg-slate-100 text-[#0B1F3A] px-1.5 py-0.5 rounded'
                            }
                          >
                            {row.memberId}
                          </span>
                          {row.phoneNumber ? (
                            <span className="text-[11px] font-mono-tabular text-slate-600">
                              {row.phoneNumber}
                            </span>
                          ) : (
                            !printVersion && (
                              <span className="text-[10px] font-semibold text-amber-700">
                                ({mr.missingFieldLabels.phoneNumber} {mr.missingLabel})
                              </span>
                            )
                          )}
                          {m.altPhoneNumber && (
                            <span className="text-[11px] font-mono-tabular text-slate-500">
                              / {m.altPhoneNumber}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} align-top`}>
                        <div className="text-[11px] font-medium text-slate-800">
                          {categoryLabel}
                          {genderLabel ? ` · ${genderLabel}` : ''}
                          <span className="text-slate-400 mx-1">·</span>
                          <span className={printVersion ? 'text-slate-900 font-semibold' : 'text-[#1E3A8A] font-semibold'}>
                            {statusLabel}
                          </span>
                        </div>
                        {(locText || m.halqa) && (
                          <div className="mt-0.5 text-[11px] text-slate-600">
                            {[locText, m.halqa ? `${mr.halqa}: ${m.halqa}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        {(regDateStr || emailText) && (
                          <div className="mt-0.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                            {regDateStr && (
                              <span className="font-mono-tabular">
                                {mr.regDate}: {regDateStr}
                              </span>
                            )}
                            {emailText && <span className="truncate max-w-[200px]">{emailText}</span>}
                          </div>
                        )}
                        {m.notes && (
                          <div
                            className="mt-0.5 text-[11px] text-slate-500 italic truncate max-w-[240px]"
                            title={m.notes}
                          >
                            {m.notes}
                          </div>
                        )}
                        {!printVersion && missingInfo.hasMissingCritical && (
                          <div className="no-print mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                {mr.missingLabel}: {missingLabels.join(', ')}
                              </span>
                            </span>
                            {canEditThisMember && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setQuickFillMember(m);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-amber-600 hover:bg-amber-700 px-2 py-0.5 text-[10px] font-bold text-white transition-colors"
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>{mr.quickFillBtn}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right font-mono-tabular text-slate-700 whitespace-nowrap align-top`}>
                        {formatETB(row.monthlyPledgeETB)}
                      </td>
                      <td className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right font-mono-tabular text-slate-800 font-medium whitespace-nowrap align-top`}>
                        {formatETB(row.annualPledgeETB)}
                      </td>
                      <td
                        className={`${printVersion ? 'py-2 px-2 text-slate-900' : 'py-3 px-3 text-[#0B1F3A]'} text-center font-mono-tabular font-semibold whitespace-nowrap align-top`}
                      >
                        {row.monthsParticipated} / 12
                      </td>
                      <td
                        className={`${
                          printVersion
                            ? 'py-2 px-2 text-slate-900'
                            : row.missedPastMonthsCount > 0
                            ? 'py-3 px-3 text-rose-700'
                            : 'py-3 px-3 text-emerald-700'
                        } text-center font-mono-tabular font-semibold whitespace-nowrap align-top`}
                      >
                        {row.missedPastMonthsCount} / {row.pastElapsedMonthsCount}
                      </td>
                      <td
                        className={`${
                          printVersion
                            ? 'py-2 px-2 text-slate-900'
                            : row.missedPastPledgeTotalETB > 0
                            ? 'py-3 px-3 text-rose-700'
                            : 'py-3 px-3 text-slate-500'
                        } text-right font-mono-tabular font-bold whitespace-nowrap align-top`}
                      >
                        {formatETB(row.missedPastPledgeTotalETB)}
                      </td>
                      <td
                        className={`${printVersion ? 'py-2 px-2 text-slate-900' : 'py-3 px-3 text-emerald-700'} text-right font-mono-tabular font-bold whitespace-nowrap align-top`}
                      >
                        {formatETB(row.totalContributedETB)}
                      </td>
                      <td
                        className={`${printVersion ? 'py-2 pl-2 pr-4 text-slate-900' : 'py-3 pl-3 pr-6 text-amber-700'} text-right font-mono-tabular font-semibold whitespace-nowrap align-top`}
                      >
                        {formatETB(row.remainingPledgeETB)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr
                  className={
                    printVersion
                      ? 'border-t-2 border-slate-900 bg-slate-100 font-bold text-slate-950'
                      : 'border-t-2 border-[#0B1F3A]/20 bg-[#F4F6F9] font-bold text-[#0B1F3A]'
                  }
                >
                  <td className={printVersion ? 'py-2 pl-4 pr-2' : 'py-3 pl-6 pr-3'}>
                    WALIIGALA ({filteredRows.length})
                  </td>
                  <td className={printVersion ? 'py-2 px-2' : 'py-3 px-3'} />
                  <td className={printVersion ? 'py-2 px-2' : 'py-3 px-3'} />
                  <td className={`${printVersion ? 'py-2 px-2' : 'py-3 px-3'} text-right font-mono-tabular whitespace-nowrap`}>
                    {formatETB(totals.annual)}
                  </td>
                  <td className={printVersion ? 'py-2 px-2' : 'py-3 px-3'} />
                  <td className={printVersion ? 'py-2 px-2' : 'py-3 px-3'} />
                  <td
                    className={`${printVersion ? 'py-2 px-2 text-slate-950' : 'py-3 px-3 text-rose-800'} text-right font-mono-tabular whitespace-nowrap`}
                  >
                    {formatETB(totals.missedPastTotal)}
                  </td>
                  <td
                    className={`${printVersion ? 'py-2 px-2 text-slate-950' : 'py-3 px-3 text-emerald-800'} text-right font-mono-tabular whitespace-nowrap`}
                  >
                    {formatETB(totals.paid)}
                  </td>
                  <td
                    className={`${printVersion ? 'py-2 pl-2 pr-4 text-slate-950' : 'py-3 pl-3 pr-6 text-amber-800'} text-right font-mono-tabular whitespace-nowrap`}
                  >
                    {formatETB(totals.remaining)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Official Donation Bank Accounts in Separate Clearly Labeled Columns */}
        <div
          className={`print-general-report-accounts ${
            printVersion ? 'px-4 pt-2.5 pb-2' : 'px-5 pt-1 pb-3.5'
          }`}
        >
          <div
            className={`overflow-hidden border ${
              printVersion
                ? 'border-slate-500 bg-white'
                : 'rounded-lg border-[#1E3A8A]/25 bg-white'
            }`}
          >
            <div
              className={`print-general-report-accounts-header px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b ${
                printVersion
                  ? 'border-slate-400 bg-slate-100 text-slate-950'
                  : 'border-[#C6A15B]/50 bg-[#0B1F3A] text-white'
              }`}
            >
              <span className="text-[11px] font-bold uppercase tracking-wider text-inherit">
                {mr.bankAccountsTitle}
              </span>
              <span
                className={`text-[10px] font-semibold tracking-wide ${
                  printVersion ? 'text-slate-600' : 'text-[#F3DF9E]'
                }`}
              >
                {mr.bankAccountsSubtitle}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr
                    className={
                      printVersion
                        ? 'bg-slate-100 border-b border-slate-400 text-[10px] font-bold text-slate-900'
                        : 'bg-[#F4F6F9] border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-[#1E3A8A]'
                    }
                  >
                    <th className="py-1.5 px-2.5">{lang === 'om' ? 'Baankii' : 'Bank'}</th>
                    <th className="py-1.5 px-2.5">{lang === 'om' ? 'Lakk. Herregaa' : 'Account Number'}</th>
                    <th className="py-1.5 px-2.5 border-r border-slate-200">
                      {lang === 'om' ? 'Maqaa Herregaa' : 'Account Holder'}
                    </th>
                    <th className="py-1.5 px-2.5">{lang === 'om' ? 'Baankii' : 'Bank'}</th>
                    <th className="py-1.5 px-2.5">{lang === 'om' ? 'Lakk. Herregaa' : 'Account Number'}</th>
                    <th className="py-1.5 px-2.5">
                      {lang === 'om' ? 'Maqaa Herregaa' : 'Account Holder'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {[0, 1, 2].map((rowIdx) => {
                    const leftAcct = AL_FURQAAN_BANK_ACCOUNTS[rowIdx * 2];
                    const rightAcct = AL_FURQAAN_BANK_ACCOUNTS[rowIdx * 2 + 1];
                    const leftCopied = leftAcct ? copiedAccountNo === leftAcct.accountNumber : false;
                    const rightCopied = rightAcct ? copiedAccountNo === rightAcct.accountNumber : false;

                    return (
                      <tr key={rowIdx} className={rowIdx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                        <td className="py-1.5 px-2.5 font-bold text-[#0B1F3A] whitespace-nowrap">
                          {leftAcct?.bankShortName || '—'}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono-tabular font-bold text-slate-950 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{leftAcct?.accountNumber || '—'}</span>
                            {!printVersion && leftAcct && (
                              <button
                                type="button"
                                onClick={() => void handleCopyAccount(leftAcct.accountNumber)}
                                aria-label={`${mr.copyAccount} ${leftAcct.bankShortName} ${leftAcct.accountNumber}`}
                                className={`no-print inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[9.5px] font-semibold transition-colors ${
                                  leftCopied
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
                                }`}
                              >
                                {leftCopied ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2.5 text-[11px] text-slate-700 border-r border-slate-200">
                          {leftAcct?.accountName || '—'}
                        </td>

                        <td className="py-1.5 px-2.5 font-bold text-[#0B1F3A] whitespace-nowrap">
                          {rightAcct?.bankShortName || '—'}
                        </td>
                        <td className="py-1.5 px-2.5 font-mono-tabular font-bold text-slate-950 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{rightAcct?.accountNumber || '—'}</span>
                            {!printVersion && rightAcct && (
                              <button
                                type="button"
                                onClick={() => void handleCopyAccount(rightAcct.accountNumber)}
                                aria-label={`${mr.copyAccount} ${rightAcct.bankShortName} ${rightAcct.accountNumber}`}
                                className={`no-print inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[9.5px] font-semibold transition-colors ${
                                  rightCopied
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
                                }`}
                              >
                                {rightCopied ? <Check className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2.5 text-[11px] text-slate-700">
                          {rightAcct?.accountName || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Official Footer: Trilingual Galata + Islamic Decorative Trim + Organization Branding + Stamp & Director Signature */}
        <div
          className={`print-general-report-footer ${
            printVersion
              ? 'px-4 py-3 border-t border-slate-400 bg-white flex flex-col md:flex-row items-stretch md:items-end justify-between gap-4'
              : 'px-5 py-3.5 border-t-2 border-[#C6A15B]/55 bg-[#F4F6F9] flex flex-col md:flex-row items-stretch md:items-end justify-between gap-5'
          }`}
        >
          <div
            className={`print-general-report-galata flex-1 overflow-hidden border ${
              printVersion
                ? 'border-slate-500 bg-white'
                : 'rounded-lg border-[#C6A15B]/65 bg-white'
            }`}
          >
            {/* Refined Galata Header Strip */}
            <div
              className={`print-general-report-galata-header px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b ${
                printVersion
                  ? 'border-slate-400 bg-slate-100 text-slate-950'
                  : 'border-[#C6A15B]/50 bg-[#0B1F3A] text-[#F3DF9E]'
              }`}
            >
              <span className="text-[11px] font-bold tracking-wide uppercase">
                {mr.galataLabel} · {mr.stampLine1}
              </span>
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider ${
                  printVersion ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {mr.stampLine3}
              </span>
            </div>

            {/* Trilingual 3-Column Gratitude Grid (Body Text Only — Bold & Clear) */}
            <div
              className={`print-general-report-galata-grid grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x ${
                printVersion ? 'divide-slate-300' : 'divide-slate-200'
              }`}
            >
              {/* Afaan Oromoo */}
              <div className="px-3.5 py-2 flex items-center">
                <p className="text-xs font-bold italic text-slate-950 leading-snug">
                  {mr.galataMessage}
                </p>
              </div>

              {/* Amharic */}
              <div className="px-3.5 py-2 flex items-center">
                <p
                  lang="am"
                  className="text-xs font-bold text-slate-950 leading-snug"
                >
                  {mr.galataAmharic}
                </p>
              </div>

              {/* Arabic (RTL) */}
              <div dir="rtl" lang="ar" className="px-3.5 py-2 flex items-center text-right">
                <p className="text-[13.5px] font-bold font-certificate-arabic text-slate-950 leading-snug w-full">
                  {mr.galataArabic}
                </p>
              </div>
            </div>

            {/* Quranic Ayah Footer Strip */}
            <div
              dir="rtl"
              lang="ar"
              className={`print-general-report-galata-ayah px-3.5 py-1 border-t text-center ${
                printVersion
                  ? 'border-slate-300 bg-slate-50 text-slate-950'
                  : 'border-[#C6A15B]/45 bg-[#1E3A8A]/5 text-[#0B1F3A]'
              }`}
            >
              <p className="text-[12.5px] font-bold font-certificate-arabic leading-relaxed">
                {mr.quranAyah}
              </p>
            </div>
          </div>

          <div className="print-general-report-stamp-col flex flex-col items-center self-end md:self-auto shrink-0">
            <AlFurqaanStamp size={printVersion ? 92 : 100} opacity={0.86} />
            <AlFurqaanSignature width={printVersion ? 148 : 158} className="-mt-1" />
          </div>
        </div>
      </div>

      {/* Quick Fill Missing Member Info Modal */}
      <MemberQuickFillModal
        member={quickFillMember}
        canEditAccountEmail={canEditAccountEmail}
        lang={lang}
        onClose={() => setQuickFillMember(null)}
        onSave={handleQuickFillSave}
      />
    </div>
  );
};
