import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Pencil,
  Percent,
  Search,
  Wallet,
} from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MonthlyObligation,
  MonthlyPledge,
  ObligationStatus,
  PledgeHistoryEntry,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { computeMonthlyCollectionSummary } from '../utils/financeEngine';
import { buildMonthlyCollectionSummaryPDF } from '../utils/pdfGenerator';
import { downloadMonthlyCollectionCSV } from '../utils/monthlyCollectionCsv';
import { HafteeBreakdownCell } from './HafteeBreakdownCell';

interface MonthlyCollectionsViewProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings?: CenterSetting;
  loading: boolean;
  canWrite: boolean;
  canEditContribution?: (c: Contribution) => boolean;
  lang: Language;
  onGenerateObligations: (month: string, year: number) => Promise<number>;
  onPayObligation: (
    member: Member,
    period: { month: string; year: number; amountETB: number }
  ) => void;
  onEditContribution?: (contribution: Contribution) => void;
  selectedMonth?: string;
  selectedYear?: number;
  onPeriodChange?: (month: string, year: number) => void;
  globalSearch?: string;
}

export const MonthlyCollectionsView: React.FC<MonthlyCollectionsViewProps> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  centerSettings,
  loading,
  canWrite,
  canEditContribution,
  lang,
  onGenerateObligations,
  onPayObligation,
  onEditContribution,
  selectedMonth: controlledMonth,
  selectedYear: controlledYear,
  onPeriodChange,
  globalSearch,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const [localMonth, setLocalMonth] = useState<string>(currentEth.month);
  const [localYear, setLocalYear] = useState<number>(currentEth.year);
  const selectedMonth = controlledMonth ?? localMonth;
  const selectedYear = controlledYear ?? localYear;
  const setSelectedMonth = (mo: string) => {
    setLocalMonth(mo);
    onPeriodChange?.(mo, selectedYear);
  };
  const setSelectedYear = (yr: number) => {
    setLocalYear(yr);
    onPeriodChange?.(selectedMonth, yr);
  };
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (globalSearch !== undefined) {
      setSearch(globalSearch);
    }
  }, [globalSearch]);
  const [statusFilter, setStatusFilter] = useState<'all' | ObligationStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [generating, setGenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [csvExported, setCsvExported] = useState(false);
  const [genMessage, setGenMessage] = useState<string | null>(null);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year, currentEth.year - 1, currentEth.year + 1]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    obligations.forEach((ob) => yrs.add(ob.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, obligations, currentEth.year]);

  const summary = useMemo(
    () =>
      computeMonthlyCollectionSummary({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: selectedYear,
        ethiopianMonth: selectedMonth,
        nowEth: currentEth,
      }),
    [
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      selectedYear,
      selectedMonth,
      currentEth,
    ]
  );

  const availableCategories = useMemo(() => {
    const counts = new Map<MemberCategory, number>();
    summary.rows.forEach((row) => {
      const cat = row.member.category || 'other';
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
  }, [summary.rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && (row.member.category || 'other') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.member.fullName.toLowerCase().includes(q) ||
        row.member.memberId.toLowerCase().includes(q) ||
        (row.pledge?.pledgeReference || '').toLowerCase().includes(q)
      );
    });
  }, [summary.rows, statusFilter, categoryFilter, search]);

  const handleGenerate = async () => {
    setGenerating(true);
    setGenMessage(null);
    try {
      const created = await onGenerateObligations(selectedMonth, selectedYear);
      setGenMessage(
        lang === 'om'
          ? `${selectedMonth} ${selectedYear} E.C.: Dirqama haaraa ${created} qophaa’eera.`
          : `${selectedMonth} ${selectedYear} E.C.: Created ${created} new obligation record(s).`
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleExportMonthPdf = async () => {
    setExportingPdf(true);
    try {
      const filterParts: string[] = [];
      if (statusFilter !== 'all') {
        filterParts.push(t.obligationStatus[statusFilter]);
      }
      if (categoryFilter !== 'all') {
        filterParts.push(t.memberCategories[categoryFilter] || categoryFilter);
      }
      if (search.trim()) {
        filterParts.push(`"${search.trim()}"`);
      }
      const built = await buildMonthlyCollectionSummaryPDF({
        center: centerSettings || {
          centerName: t.centerDefaultName,
          updatedAt: new Date().toISOString(),
        },
        ethiopianYear: selectedYear,
        ethiopianMonth: selectedMonth,
        summary,
        filteredRows,
        filterLabel: filterParts.length > 0 ? filterParts.join(' · ') : undefined,
        lang,
      });
      built.save();
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportMonthCsv = () => {
    if (filteredRows.length === 0) return;
    downloadMonthlyCollectionCSV({
      rows: filteredRows,
      ethiopianMonth: selectedMonth,
      ethiopianYear: selectedYear,
      statusFilter,
      lang,
      searchQuery: search,
    });
    setCsvExported(true);
    setGenMessage(`${t.labels.monthCsvExported} (${filteredRows.length})`);
    window.setTimeout(() => setCsvExported(false), 2400);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 5 Monthly Collection KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="truncate">{t.collections.expectedTotal}</span>
            <Wallet className="w-4 h-4 text-[#203B5B] dark:text-[#C6A15B] shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
            {formatETB(summary.totalExpectedETB)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500">
            {summary.expectedMembersCount} {lang === 'om' ? 'miseensa' : 'members'}
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/40 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="truncate">{t.collections.verifiedCollected}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 truncate">
            {formatETB(summary.totalVerifiedCollectedETB)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500">
            {summary.paidFullCount} {lang === 'om' ? 'guutuu' : 'full'} · {summary.partiallyPaidCount}{' '}
            {lang === 'om' ? 'gartokkee' : 'partial'}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/40 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="truncate">{t.collections.pendingVerification}</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono-tabular text-amber-700 dark:text-amber-400 truncate">
            {formatETB(summary.totalPendingVerificationETB)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500">
            {summary.pendingVerificationCount} {lang === 'om' ? 'eegaa jira' : 'awaiting review'}
          </div>
        </div>

        <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/40 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="truncate">{t.collections.unpaidBalance}</span>
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono-tabular text-rose-700 dark:text-rose-400 truncate">
            {formatETB(summary.totalUnpaidETB)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500">
            {summary.unpaidCount} {lang === 'om' ? 'hin kaffalamne' : 'unpaid/overdue'}
          </div>
        </div>

        <div className="rounded-xl border border-[#C6A15B]/40 bg-white dark:bg-[#0F172A] p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="truncate">{t.collections.collectionRate}</span>
            <Percent className="w-4 h-4 text-[#C6A15B] shrink-0" />
          </div>
          <div className="mt-1.5 text-lg font-bold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC]">
            {summary.collectionRatePct}%
          </div>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#1E293B] overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-all"
              style={{ width: `${summary.collectionRatePct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Period & Filter Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Coins className="w-4 h-4 text-emerald-600" />
              <span>
                {t.collections.title} · {selectedMonth} {selectedYear} E.C.
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t.collections.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1 gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#C6A15B] shrink-0" />
              <select
                aria-label={t.labels.ethiopianMonth}
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent py-1 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                {ETHIOPIAN_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <select
                aria-label={t.labels.ethiopianYear}
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="bg-transparent py-1 text-xs font-mono-tabular font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr} E.C.
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportMonthCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {csvExported ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>{t.labels.exportMonthCSV}</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf || summary.rows.length === 0}
              onClick={() => void handleExportMonthPdf()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#C6A15B] shrink-0" />
              <span>{exportingPdf ? '...' : t.labels.exportMonthPDF}</span>
            </button>

            {canWrite && (
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-60"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>{generating ? '...' : t.actions.generateObligations}</span>
              </button>
            )}
          </div>
        </div>

        {genMessage && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            {genMessage}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.labels.searchMembers}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.labels.category}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | MemberCategory)}
              className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#203B5B] cursor-pointer"
            >
              <option value="all">
                {lang === 'om' ? `Hojii: Hunda (${summary.rows.length})` : `Category: All (${summary.rows.length})`}
              </option>
              {availableCategories.map(({ cat, count }) => (
                <option key={cat} value={cat}>
                  {t.memberCategories[cat] || cat} ({count})
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
              {(
                ['all', 'paid', 'partially_paid', 'pending_verification', 'unpaid', 'overdue'] as const
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white dark:bg-[#1E293B] text-[#14243A] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {st === 'all' ? t.labels.allStatuses : t.obligationStatus[st]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Member Obligations Table */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {lang === 'om'
              ? `Miseensi dirqama ji'a ${selectedMonth} ${selectedYear} E.C. qabu hin argamne.`
              : `No obligations found for ${selectedMonth} ${selectedYear} E.C.`}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0B1120]/60">
                  <th className="py-3 pl-6 pr-3 whitespace-nowrap">{t.labels.fullName}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t.pledges.pledgeRef}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{t.labels.expectedAmount}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{t.labels.alreadyPaid}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{t.collections.pendingVerification}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{t.labels.remainingBalance}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t.labels.statusLabel}</th>
                  {canWrite && (
                    <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">{t.labels.actions}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B] text-xs">
                {filteredRows.map((row) => (
                  <tr
                    key={row.obligationKey}
                    className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/40 transition-colors"
                  >
                    <td className="py-3 pl-6 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {row.member.fullName}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">
                        {row.member.memberId} · {row.member.phoneNumber}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.pledge?.pledgeReference || (
                        <span className="text-[11px] text-slate-400">
                          {lang === 'om' ? 'Waadaa Dursaa' : 'Profile Pledge'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatETB(row.expectedAmountETB)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {formatETB(row.paidAmountETB)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-amber-600 dark:text-amber-400 whitespace-nowrap">
                      {row.pendingAmountETB > 0 ? formatETB(row.pendingAmountETB) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <HafteeBreakdownCell
                        breakdown={row.breakdown}
                        periodLabel={`${selectedMonth} ${selectedYear} E.C.`}
                        lang={lang}
                        className={
                          row.remainingAmountETB === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }
                      />
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          row.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                            : row.status === 'partially_paid'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400'
                            : row.status === 'pending_verification'
                            ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                            : row.status === 'overdue'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {t.obligationStatus[row.status]}
                      </span>
                    </td>
                    {canWrite && (
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {onEditContribution &&
                            row.payments
                              .filter((p) => (canEditContribution ? canEditContribution(p) : true))
                              .map((p, pIdx, arr) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => onEditContribution(p)}
                                  title={`${t.actions.edit} (${p.receiptNumber})`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>
                                    {arr.length > 1
                                      ? `${t.actions.edit} #${pIdx + 1}`
                                      : t.actions.edit}
                                  </span>
                                </button>
                              ))}
                          {row.remainingAmountETB > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                onPayObligation(row.member, {
                                  month: selectedMonth,
                                  year: selectedYear,
                                  amountETB: row.remainingAmountETB,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors"
                            >
                              <CreditCard className="w-3 h-3" />
                              <span>
                                {row.paidAmountETB > 0
                                  ? t.actions.payRemaining
                                  : lang === 'om'
                                  ? 'Kaffali'
                                  : 'Record Pay'}
                              </span>
                            </button>
                          ) : (
                            row.payments.length === 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{t.obligationStatus.paid}</span>
                              </span>
                            )
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
