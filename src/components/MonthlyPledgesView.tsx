import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  GitCommitHorizontal,
  Grid3X3,
  History,
  Landmark,
  Minus,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MonthlyPledge,
  PledgeHistoryEntry,
  PledgeStatus,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  addETB,
  computeMembersMonthlyPledgedMatrix,
  computePledgeAnnualProgress,
} from '../utils/financeEngine';
import { downloadPledgeMatrixExcel } from '../utils/excelExport';
import { downloadPledgeMatrixPDF } from '../utils/pdfGenerator';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { AnimatedCounter } from './AnimatedCounter';
import { PledgeTimelineView } from './PledgeTimelineView';

interface MonthlyPledgesViewProps {
  members?: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  contributions?: Contribution[];
  centerSettings?: CenterSetting;
  currency?: DisplayCurrency;
  loading: boolean;
  canWrite: boolean;
  lang: Language;
  onAddPledge: () => void;
  onAmendPledge: (pledge: MonthlyPledge) => void;
  onPayPeriod?: (
    member: Member,
    period: { month: string; year: number; amountETB?: number }
  ) => void;
  onChangeStatus: (pledge: MonthlyPledge, nextStatus: PledgeStatus, reason: string) => Promise<void>;
  onGenerateObligations: (month: string, year: number) => Promise<number>;
  onSetAllBankTransfer?: () => Promise<{ contributionsUpdated: number; pledgesUpdated: number }>;
  globalSearch?: string;
}

const ORDERED_MEMBER_CATEGORIES: MemberCategory[] = [
  'student',
  'teacher',
  'supporter',
  'merchant',
  'gov_employee',
  'self_employed',
  'ngo',
  'other',
];

function downloadMatrixCsv(
  headers: string[],
  rows: (string | number)[][],
  fileName: string
): void {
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

export const MonthlyPledgesView: React.FC<MonthlyPledgesViewProps> = ({
  members = [],
  pledges,
  pledgeHistory,
  contributions = [],
  centerSettings,
  currency = 'ETB',
  loading,
  canWrite,
  lang,
  onAddPledge,
  onAmendPledge,
  onPayPeriod,
  onChangeStatus,
  onGenerateObligations,
  onSetAllBankTransfer,
  globalSearch,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const [search, setSearch] = useState('');
  useEffect(() => {
    if (globalSearch !== undefined) {
      setSearch(globalSearch);
    }
  }, [globalSearch]);
  const [statusFilter, setStatusFilter] = useState<'all' | PledgeStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [subView, setSubView] = useState<'pledges' | 'matrix' | 'timeline' | 'history'>('pledges');
  const [matrixTrackMode, setMatrixTrackMode] = useState<'tracks' | 'amounts'>('tracks');
  const [matrixComplianceFilter, setMatrixComplianceFilter] = useState<
    'all' | 'on_track' | 'unpaid_due' | 'pending'
  >('all');

  const [genMonth, setGenMonth] = useState<string>(currentEth.month);
  const [genYear, setGenYear] = useState<number>(currentEth.year);
  const [progressYear, setProgressYear] = useState<number>(currentEth.year);
  const [generating, setGenerating] = useState(false);
  const [exportingMatrixPdf, setExportingMatrixPdf] = useState(false);
  const [genNotice, setGenNotice] = useState<string | null>(null);
  const [confirmBankMigration, setConfirmBankMigration] = useState(false);
  const [migratingBankTransfer, setMigratingBankTransfer] = useState(false);

  const memberByCode = useMemo(() => {
    const map = new Map<string, Member>();
    members.forEach((m) => map.set(m.memberId, m));
    return map;
  }, [members]);

  const getPledgeMemberCategory = (memberId: string): MemberCategory => {
    return memberByCode.get(memberId)?.category || 'other';
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | MemberCategory, number> = {
      all: pledges.length,
      student: 0,
      teacher: 0,
      supporter: 0,
      merchant: 0,
      gov_employee: 0,
      self_employed: 0,
      ngo: 0,
      other: 0,
    };
    pledges.forEach((p) => {
      const cat = memberByCode.get(p.memberId)?.category || 'other';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [pledges, memberByCode]);

  const nonBankPledgeCount = useMemo(
    () => pledges.filter((p) => p.preferredPaymentMethod !== 'bank_transfer').length,
    [pledges]
  );

  const handleConfirmBankTransferAll = async () => {
    if (!onSetAllBankTransfer || migratingBankTransfer) return;
    setMigratingBankTransfer(true);
    try {
      const res = await onSetAllBankTransfer();
      setConfirmBankMigration(false);
      setGenNotice(
        lang === 'om'
          ? `Waadaa ${res.pledgesUpdated} fi kaffaltii ${res.contributionsUpdated} gara "Bank Transfer" jijjiirameera.`
          : `Updated ${res.pledgesUpdated} pledge(s) and ${res.contributionsUpdated} payment(s) to Bank Transfer.`
      );
    } finally {
      setMigratingBankTransfer(false);
    }
  };

  const availableProgressYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year]);

  const [statusPrompt, setStatusPrompt] = useState<{
    pledge: MonthlyPledge;
    nextStatus: PledgeStatus;
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const categoryScopedPledges = useMemo(() => {
    if (categoryFilter === 'all') return pledges;
    return pledges.filter((p) => getPledgeMemberCategory(p.memberId) === categoryFilter);
  }, [pledges, categoryFilter, memberByCode]);

  const categoryScopedMembers = useMemo(() => {
    if (categoryFilter === 'all') return members;
    return members.filter((m) => (m.category || 'other') === categoryFilter);
  }, [members, categoryFilter]);

  const stats = useMemo(() => {
    const active = categoryScopedPledges.filter((p) => p.status === 'active');
    const suspended = categoryScopedPledges.filter((p) => p.status === 'suspended');
    const cancelled = categoryScopedPledges.filter(
      (p) => p.status === 'cancelled' || p.status === 'completed'
    );
    const activeCommitment = addETB(...active.map((p) => p.monthlyAmountETB));
    return {
      total: categoryScopedPledges.length,
      activeCount: active.length,
      suspendedCount: suspended.length,
      inactiveCount: cancelled.length,
      activeCommitment,
    };
  }, [categoryScopedPledges]);

  const filteredPledges = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryScopedPledges.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.memberName.toLowerCase().includes(q) ||
        p.memberId.toLowerCase().includes(q) ||
        p.pledgeReference.toLowerCase().includes(q)
      );
    });
  }, [categoryScopedPledges, search, statusFilter]);

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...pledgeHistory]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .filter((h) => {
        if (categoryFilter !== 'all' && getPledgeMemberCategory(h.memberId) !== categoryFilter) {
          return false;
        }
        if (!q) return true;
        return (
          h.memberName.toLowerCase().includes(q) ||
          h.memberId.toLowerCase().includes(q) ||
          h.pledgeReference.toLowerCase().includes(q) ||
          (h.reason || '').toLowerCase().includes(q)
        );
      });
  }, [pledgeHistory, search, categoryFilter, memberByCode]);

  const matrixModel = useMemo(
    () =>
      computeMembersMonthlyPledgedMatrix({
        members,
        pledges,
        pledgeHistory,
        contributions,
        ethiopianYear: progressYear,
        nowEth: currentEth,
      }),
    [members, pledges, pledgeHistory, contributions, progressYear, currentEth]
  );

  const matrixCategoryCounts = useMemo(() => {
    const counts: Record<'all' | MemberCategory, number> = {
      all: matrixModel.rows.length,
      student: 0,
      teacher: 0,
      supporter: 0,
      merchant: 0,
      gov_employee: 0,
      self_employed: 0,
      ngo: 0,
      other: 0,
    };
    matrixModel.rows.forEach((r) => {
      counts[r.category] = (counts[r.category] || 0) + 1;
    });
    return counts;
  }, [matrixModel.rows]);

  const filteredMatrixRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matrixModel.rows.filter((row) => {
      if (categoryFilter !== 'all' && row.category !== categoryFilter) return false;
      if (matrixComplianceFilter === 'on_track' && row.unpaidDueMonthsCount > 0) return false;
      if (matrixComplianceFilter === 'unpaid_due' && row.unpaidDueMonthsCount === 0) return false;
      if (matrixComplianceFilter === 'pending' && row.pendingMonthsCount === 0) return false;
      if (!q) return true;
      return (
        row.member.fullName.toLowerCase().includes(q) ||
        row.member.memberId.toLowerCase().includes(q) ||
        (row.pledge?.pledgeReference || '').toLowerCase().includes(q)
      );
    });
  }, [matrixModel.rows, categoryFilter, matrixComplianceFilter, search]);

  const filteredMatrixTotals = useMemo(() => {
    const colTotals = ETHIOPIAN_MONTHS.map((month, idx) => {
      const expectedETB = addETB(...filteredMatrixRows.map((r) => r.cells[idx]?.expectedETB || 0));
      const paidETB = addETB(...filteredMatrixRows.map((r) => r.cells[idx]?.paidETB || 0));
      const paidCount = filteredMatrixRows.filter((r) => r.cells[idx]?.status === 'paid').length;
      const dueCount = filteredMatrixRows.filter(
        (r) => r.cells[idx]?.status === 'unpaid_due' || r.cells[idx]?.status === 'partial'
      ).length;
      return { month, expectedETB, paidETB, paidCount, dueCount };
    });
    const expectedTotalETB = addETB(...filteredMatrixRows.map((r) => r.expectedTotalETB));
    const paidTotalETB = addETB(...filteredMatrixRows.map((r) => r.paidTotalETB));
    const adherencePct =
      expectedTotalETB > 0
        ? Math.min(100, Math.round((paidTotalETB / expectedTotalETB) * 1000) / 10)
        : 0;
    return { colTotals, expectedTotalETB, paidTotalETB, adherencePct };
  }, [filteredMatrixRows]);

  const activeMatrixFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter !== 'all') {
      parts.push(t.memberCategories[categoryFilter] || categoryFilter);
    }
    if (matrixComplianceFilter === 'on_track') parts.push(t.pledges.onTrackOnly);
    else if (matrixComplianceFilter === 'unpaid_due') parts.push(t.pledges.unpaidDueOnly);
    else if (matrixComplianceFilter === 'pending') parts.push(t.pledges.pendingOnly);
    if (search.trim()) parts.push(`"${search.trim()}"`);
    return parts.join(' | ');
  }, [categoryFilter, matrixComplianceFilter, search, t]);

  const handleExportMatrixCsv = () => {
    const headers = [
      'Member ID',
      'Full Name',
      'Category',
      'Monthly Pledge (ETB)',
      ...ETHIOPIAN_MONTHS.map((m) => `${m} (ETB)`),
      'Total Paid (ETB)',
      'Expected Year (ETB)',
      'Unpaid Due (ETB)',
      'Adherence %',
    ];
    const rows = filteredMatrixRows.map((r) => [
      r.member.memberId,
      r.member.fullName,
      t.memberCategories[r.category] || r.category,
      r.baselineMonthlyETB,
      ...r.cells.map((c) => (c.paidETB > 0 ? c.paidETB : c.status === 'unpaid_due' ? 0 : '')),
      r.paidTotalETB,
      r.expectedTotalETB,
      r.unpaidDueTotalETB,
      `${r.adherencePct}%`,
    ]);
    downloadMatrixCsv(headers, rows, `AlFurqaan_Pledge_Matrix_${progressYear}EC.csv`);
  };

  const handleExportMatrixExcel = () => {
    if (filteredMatrixRows.length === 0) return;
    downloadPledgeMatrixExcel({
      centerName: centerSettings?.centerName || t.centerDefaultName,
      ethiopianYear: progressYear,
      rows: filteredMatrixRows,
      filterLabel: activeMatrixFilterLabel || undefined,
      lang,
      fileName: `Al-Furqaan-Gabatee-Jaa-Matrix-${progressYear}-EC.xlsx`,
    });
  };

  const handleExportMatrixPDF = async () => {
    if (filteredMatrixRows.length === 0 || exportingMatrixPdf) return;
    setExportingMatrixPdf(true);
    try {
      await downloadPledgeMatrixPDF({
        rows: filteredMatrixRows,
        center: centerSettings || {
          centerName: t.centerDefaultName,
          phone: '',
          email: '',
          bankAccountDetails: '',
        },
        ethiopianYear: progressYear,
        mode: matrixTrackMode,
        filterLabel: activeMatrixFilterLabel || undefined,
        lang,
        customFileName: `Al-Furqaan-Gabatee-Jaa-Matrix-${progressYear}-EC.pdf`,
      });
    } finally {
      setExportingMatrixPdf(false);
    }
  };

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusPrompt) return;
    setUpdatingStatus(true);
    try {
      await onChangeStatus(
        statusPrompt.pledge,
        statusPrompt.nextStatus,
        statusReason.trim() || t.pledgeStatus[statusPrompt.nextStatus]
      );
      setStatusPrompt(null);
      setStatusReason('');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenNotice(null);
    try {
      const createdCount = await onGenerateObligations(genMonth, genYear);
      setGenNotice(
        lang === 'om'
          ? `${genMonth} ${genYear} E.C.: Dirqama haaraa ${createdCount} qophaa’eera.`
          : `${genMonth} ${genYear} E.C.: Created ${createdCount} new monthly obligation(s).`
      );
    } finally {
      setGenerating(false);
    }
  };

  const activeCategoryCountMap = subView === 'matrix' ? matrixCategoryCounts : categoryCounts;

  if (loading) {
    return (
      <div className="rounded-xl border alf-border alf-surface p-6 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-12 rounded alf-surface-muted animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border alf-border alf-surface p-4">
          <div className="text-xs font-medium alf-text-muted">
            {lang === 'om' ? 'Waadaa Waliigalaa' : 'Total Registered Pledges'}
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-primary">
            <AnimatedCounter value={stats.total} />
          </div>
        </div>
        <div className="rounded-xl border alf-border alf-surface p-4">
          <div className="text-xs font-medium alf-text-muted">
            {lang === 'om' ? 'Waadaa Sochii Irra Jiran' : 'Active Pledges'}
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-brand">
            <AnimatedCounter value={stats.activeCount} />
          </div>
        </div>
        <div className="rounded-xl border alf-border alf-surface p-4">
          <div className="text-xs font-medium alf-text-muted">{t.kpi.totalPledged}</div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-gold">
            <AnimatedCounter
              value={stats.activeCommitment}
              formatter={(v) => formatMoney(v, currency)}
            />
          </div>
        </div>
        <div className="rounded-xl border alf-border alf-surface p-4">
          <div className="text-xs font-medium alf-text-muted">
            {lang === 'om' ? 'Yeroof Dhaabame / Haqame' : 'Suspended / Closed'}
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular text-amber-600 dark:text-amber-400">
            <AnimatedCounter value={stats.suspendedCount} /> /{' '}
            <AnimatedCounter value={stats.inactiveCount} />
          </div>
        </div>
      </div>

      {/* Header + Toolbar + Member Category Filter Tabs */}
      <div className="rounded-xl border alf-border alf-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold alf-text-primary flex items-center gap-2">
              <Award className="w-4 h-4 alf-text-gold" />
              <span>{t.pledges.title}</span>
            </h2>
            <p className="text-xs alf-text-muted mt-0.5">{t.pledges.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border alf-border alf-surface-muted">
              <button
                type="button"
                onClick={() => setSubView('pledges')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  subView === 'pledges'
                    ? 'alf-btn-primary shadow-xs'
                    : 'alf-text-secondary hover:opacity-85'
                }`}
              >
                {t.nav.pledges} ({categoryScopedPledges.length})
              </button>
              <button
                type="button"
                onClick={() => setSubView('matrix')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  subView === 'matrix'
                    ? 'alf-btn-primary shadow-xs'
                    : 'alf-text-secondary hover:opacity-85'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                <span>
                  {t.pledges.matrixTab} ({filteredMatrixRows.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSubView('timeline')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  subView === 'timeline'
                    ? 'alf-btn-primary shadow-xs'
                    : 'alf-text-secondary hover:opacity-85'
                }`}
              >
                <GitCommitHorizontal className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'Tartiiba Seenaa' : 'Timeline'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSubView('history')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  subView === 'history'
                    ? 'alf-btn-primary shadow-xs'
                    : 'alf-text-secondary hover:opacity-85'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  {t.pledges.historyTitle} ({filteredHistory.length})
                </span>
              </button>
            </div>

            {canWrite && (
              <button
                type="button"
                onClick={onAddPledge}
                className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.actions.addPledge}</span>
              </button>
            )}
          </div>
        </div>

        {/* Fast Member Category Filter Tabs */}
        <div
          role="tablist"
          aria-label={t.labels.category}
          className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-2 border-t alf-border"
        >
          <button
            type="button"
            role="tab"
            aria-selected={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              categoryFilter === 'all'
                ? 'alf-btn-primary border-transparent shadow-xs'
                : 'alf-border alf-surface-muted alf-text-secondary hover:alf-text-primary'
            }`}
          >
            <span>{t.pledges.allCategories}</span>
            <span className="font-mono-tabular opacity-80">({activeCategoryCountMap.all})</span>
          </button>
          {ORDERED_MEMBER_CATEGORIES.map((cat) => {
            const count = activeCategoryCountMap[cat] || 0;
            const isSelected = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setCategoryFilter(cat)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'alf-btn-primary border-transparent shadow-xs'
                    : count === 0
                    ? 'alf-border alf-surface alf-text-muted opacity-70 hover:opacity-100'
                    : 'alf-border alf-surface-muted alf-text-secondary hover:alf-text-primary'
                }`}
              >
                <span>{t.memberCategories[cat]}</span>
                <span className="font-mono-tabular opacity-80">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t alf-border">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 alf-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'om'
                  ? 'Maqaa miseensaa, koodii ykn lakk. waadaan barbaadi...'
                  : 'Search by member name, ID, or pledge ref...'
              }
              className="w-full rounded-lg border alf-border alf-surface-muted pl-9 pr-3 py-2 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          {(subView === 'pledges' || subView === 'matrix') && (
            <div className="flex flex-wrap items-center gap-2">
              {availableProgressYears.length > 0 && (
                <select
                  aria-label={t.labels.ethiopianYear}
                  value={progressYear}
                  onChange={(e) => setProgressYear(Number(e.target.value))}
                  className="rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 text-xs font-mono-tabular font-semibold alf-text-primary"
                >
                  {availableProgressYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr} E.C.
                    </option>
                  ))}
                </select>
              )}

              {subView === 'pledges' && (
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border alf-border alf-surface-muted">
                  {(['all', 'active', 'suspended', 'completed', 'cancelled'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === st
                          ? 'alf-surface alf-text-primary shadow-xs font-semibold'
                          : 'alf-text-muted hover:alf-text-primary'
                      }`}
                    >
                      {st === 'all' ? t.labels.allStatuses : t.pledgeStatus[st]}
                    </button>
                  ))}
                </div>
              )}

              {subView === 'matrix' && (
                <>
                  <div className="flex items-center gap-1 p-1 rounded-lg border alf-border alf-surface-muted">
                    {(['tracks', 'amounts'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setMatrixTrackMode(mode)}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          matrixTrackMode === mode
                            ? 'alf-surface alf-text-primary shadow-xs'
                            : 'alf-text-muted hover:alf-text-primary'
                        }`}
                      >
                        {mode === 'tracks' ? t.pledges.compactTracks : t.pledges.amountsMode}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={filteredMatrixRows.length === 0 || exportingMatrixPdf}
                    onClick={() => void handleExportMatrixPDF()}
                    className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{exportingMatrixPdf ? '...' : t.pledges.exportMatrixPdf}</span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredMatrixRows.length === 0}
                    onClick={handleExportMatrixExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>{t.pledges.exportMatrixExcel}</span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredMatrixRows.length === 0}
                    onClick={handleExportMatrixCsv}
                    className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted px-3 py-1.5 text-xs font-semibold alf-text-primary hover:opacity-85 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5 alf-text-brand" />
                    <span>{t.pledges.exportMatrixCsv}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {canWrite && (
          <div className="rounded-lg border alf-border alf-surface-muted px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs alf-text-secondary">
              <strong className="font-semibold alf-text-gold">
                {t.actions.generateObligations}:
              </strong>{' '}
              <span className="alf-text-muted">{t.collections.generateHint}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={genMonth}
                onChange={(e) => setGenMonth(e.target.value)}
                className="rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-xs alf-text-primary"
              >
                {ETHIOPIAN_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={2010}
                max={2050}
                value={genYear}
                onChange={(e) => setGenYear(Number(e.target.value) || currentEth.year)}
                className="w-20 rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-xs font-mono-tabular alf-text-primary"
              />
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>{generating ? '...' : t.actions.generateObligations}</span>
              </button>
            </div>
          </div>
        )}

        {canWrite && onSetAllBankTransfer && nonBankPledgeCount > 0 && (
          <div className="rounded-lg border border-blue-300/60 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-blue-950 dark:text-blue-200">
              <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {lang === 'om'
                  ? `Waadaan ${nonBankPledgeCount} karaa biroon galmaa’an gara "Bank Transfer" jijjiiri.`
                  : `${nonBankPledgeCount} recorded pledge(s) use another preferred payment method. Set all recorded data to Bank Transfer.`}
              </span>
            </div>
            {confirmBankMigration ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={migratingBankTransfer}
                  onClick={() => void handleConfirmBankTransferAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${migratingBankTransfer ? 'animate-spin' : ''}`} />
                  <span>
                    {migratingBankTransfer
                      ? '...'
                      : lang === 'om'
                      ? 'Mirkaneessi (Bank Transfer)'
                      : 'Confirm Bank Transfer'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={migratingBankTransfer}
                  onClick={() => setConfirmBankMigration(false)}
                  className="px-2.5 py-1.5 rounded-lg border alf-border alf-surface text-xs font-semibold alf-text-primary"
                >
                  {t.actions.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBankMigration(true)}
                className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-semibold shrink-0"
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>
                  {lang === 'om' ? 'Hunda Bank Transfer Godhi' : 'Set All to Bank Transfer'}
                </span>
              </button>
            )}
          </div>
        )}

        {genNotice && (
          <div className="rounded-lg border border-emerald-300/60 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{genNotice}</span>
          </div>
        )}
      </div>

      {/* Inline Status Change Modal */}
      {statusPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center alf-backdrop p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void handleConfirmStatusChange(e)}
            className="w-full max-w-md rounded-2xl border alf-border alf-surface p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-sm font-bold alf-text-primary">
              {statusPrompt.pledge.memberName} ({statusPrompt.pledge.pledgeReference}) →{' '}
              {t.pledgeStatus[statusPrompt.nextStatus]}
            </h3>
            <div>
              <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                {t.pledges.reason} *
              </label>
              <input
                type="text"
                required
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={
                  lang === 'om' ? 'Sababa jijjiirama haala waadaa...' : 'Reason for status change...'
                }
                className="w-full rounded-lg border alf-border alf-surface-muted px-3 py-2 text-xs alf-text-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setStatusPrompt(null);
                  setStatusReason('');
                }}
                className="px-3.5 py-1.5 rounded-lg border alf-border text-xs font-semibold alf-text-secondary"
              >
                {t.actions.cancel}
              </button>
              <button
                type="submit"
                disabled={updatingStatus}
                className="px-3.5 py-1.5 rounded-lg alf-btn-primary text-xs font-semibold disabled:opacity-50"
              >
                {updatingStatus ? '...' : t.actions.save}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Subviews */}
      {subView === 'pledges' ? (
        <div className="rounded-xl border alf-border alf-surface overflow-hidden">
          {filteredPledges.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold alf-text-primary">{t.pledges.emptyTitle}</p>
              <p className="text-xs alf-text-muted max-w-md mx-auto">{t.pledges.emptyHint}</p>
              <div className="flex items-center justify-center gap-2">
                {categoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('all')}
                    className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted px-3.5 py-2 text-xs font-semibold alf-text-primary"
                  >
                    {t.pledges.allCategories}
                  </button>
                )}
                {canWrite && (
                  <button
                    type="button"
                    onClick={onAddPledge}
                    className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.actions.addPledge}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b alf-border text-xs font-semibold alf-text-muted alf-surface-muted">
                    <th className="py-3 pl-6 pr-3 whitespace-nowrap">{t.pledges.pledgeRef}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.labels.fullName}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.labels.category}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.pledges.startPeriod}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.pledges.durationType}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.pledges.preferredMethod}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{t.labels.statusLabel}</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      {t.pledges.monthlyAmount}
                    </th>
                    <th className="py-3 px-3 min-w-[190px] whitespace-nowrap">
                      {t.pledges.annualProgress} ({progressYear} E.C.)
                    </th>
                    {canWrite && (
                      <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        {t.labels.actions}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y alf-border text-xs">
                  {filteredPledges.map((p) => {
                    const memberCat = getPledgeMemberCategory(p.memberId);
                    const progress =
                      p.status === 'active'
                        ? computePledgeAnnualProgress({
                            pledge: p,
                            contributions,
                            ethiopianYear: progressYear,
                          })
                        : null;
                    const barColor =
                      !progress
                        ? ''
                        : progress.progressPct >= 100
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : progress.progressPct >= 50
                        ? 'bg-sky-600 dark:bg-sky-500'
                        : progress.progressPct > 0
                        ? 'bg-amber-500'
                        : 'bg-slate-300 dark:bg-slate-700';

                    return (
                      <tr key={p.id} className="hover:bg-slate-500/5 transition-colors">
                        <td className="py-3 pl-6 pr-3 font-mono-tabular font-semibold alf-text-primary whitespace-nowrap">
                          {p.pledgeReference}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold alf-text-primary whitespace-nowrap">
                            {p.memberName}
                          </div>
                          <div className="text-[11px] font-mono-tabular alf-text-muted">
                            {p.memberId}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs alf-text-secondary whitespace-nowrap">
                          {t.memberCategories[memberCat]}
                        </td>
                        <td className="py-3 px-3 alf-text-secondary whitespace-nowrap">
                          {p.startMonth} {p.startYear} E.C.
                        </td>
                        <td className="py-3 px-3 alf-text-muted whitespace-nowrap">
                          {p.durationType === 'fixed'
                            ? `${p.durationMonths || 12} ${t.memberReport.monthsUnit}`
                            : t.pledges.ongoing}
                        </td>
                        <td className="py-3 px-3 alf-text-muted whitespace-nowrap">
                          {t.paymentMethods[p.preferredPaymentMethod] || p.preferredPaymentMethod}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold ${
                              p.status === 'active'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : p.status === 'suspended'
                                ? 'text-amber-600 dark:text-amber-300'
                                : p.status === 'completed'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.pledgeStatus[p.status]}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-bold alf-text-gold whitespace-nowrap">
                          {formatMoney(p.monthlyAmountETB, currency)}
                        </td>
                        <td className="py-3 px-3 min-w-[190px]">
                          {progress ? (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                                <span className="alf-text-secondary truncate">
                                  {formatMoney(progress.totalPaidETB, currency)} /{' '}
                                  {formatMoney(progress.annualExpectedETB, currency)}
                                </span>
                                <span className="font-bold alf-text-primary shrink-0">
                                  {progress.progressPct}%
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`${p.memberName} ${t.pledges.annualProgress}`}
                                aria-valuenow={progress.progressPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="h-2 w-full rounded-full alf-surface-muted overflow-hidden"
                              >
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                                  style={{ width: `${progress.progressPct}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="alf-text-muted">—</span>
                          )}
                        </td>
                        {canWrite && (
                          <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {p.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => onAmendPledge(p)}
                                  className="inline-flex items-center gap-1 rounded-md border alf-border px-2.5 py-1 text-[11px] font-semibold alf-text-primary hover:opacity-80"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>{t.pledges.amendBtn}</span>
                                </button>
                              )}
                              {p.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusPrompt({ pledge: p, nextStatus: 'suspended' })
                                  }
                                  title={t.pledges.suspendBtn}
                                  className="p-1.5 rounded-md text-amber-600 hover:bg-amber-500/10"
                                >
                                  <PauseCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {p.status === 'suspended' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusPrompt({ pledge: p, nextStatus: 'active' })
                                  }
                                  title={t.pledges.reactivateBtn}
                                  className="p-1.5 rounded-md text-emerald-600 hover:bg-emerald-500/10"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {p.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusPrompt({ pledge: p, nextStatus: 'cancelled' })
                                  }
                                  title={t.pledges.cancelBtn}
                                  className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : subView === 'matrix' ? (
        <div className="rounded-xl border alf-border alf-surface overflow-hidden">
          {/* Matrix Header Strip */}
          <div className="p-4 border-b alf-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold alf-text-primary">
                {t.pledges.matrixTitle} ({progressYear} E.C.)
              </h3>
              <p className="text-xs alf-text-muted mt-0.5">{t.pledges.matrixSubtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border alf-border alf-surface-muted">
                {(
                  [
                    { id: 'all', label: t.pledges.allCompliance },
                    { id: 'on_track', label: t.pledges.onTrackOnly },
                    { id: 'unpaid_due', label: t.pledges.unpaidDueOnly },
                    { id: 'pending', label: t.pledges.pendingOnly },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMatrixComplianceFilter(item.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      matrixComplianceFilter === item.id
                        ? 'alf-surface alf-text-primary shadow-xs font-semibold'
                        : 'alf-text-muted hover:alf-text-primary'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Matrix Legend Strip (Unboxed clean legend) */}
          <div className="px-4 py-2.5 border-b alf-border alf-surface-muted flex flex-wrap items-center justify-between gap-3 text-[11px]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                <Check className="w-3.5 h-3.5" />
                <span>{t.pledges.paidStatus}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-300 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                <span>{t.pledges.partialStatus}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                <span>{t.pledges.pendingStatus}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{t.pledges.unpaidDueStatus}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 alf-text-muted font-medium">
                <Minus className="w-3.5 h-3.5" />
                <span>{t.pledges.upcomingStatus}</span>
              </span>
            </div>

            <div className="font-mono-tabular font-semibold alf-text-primary">
              <span>{formatMoney(filteredMatrixTotals.paidTotalETB, currency)}</span>
              <span className="alf-text-muted mx-1">/</span>
              <span className="alf-text-gold">
                {formatMoney(filteredMatrixTotals.expectedTotalETB, currency)}
              </span>
              <span className="ml-2 alf-text-brand">({filteredMatrixTotals.adherencePct}%)</span>
            </div>
          </div>

          {filteredMatrixRows.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-sm font-semibold alf-text-primary">{t.pledges.matrixEmpty}</p>
              {categoryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setMatrixComplianceFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted px-3 py-1.5 text-xs font-semibold alf-text-primary"
                >
                  {t.pledges.allCategories}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b alf-border text-[11px] font-semibold alf-text-muted alf-surface-muted">
                    <th className="py-2.5 pl-4 pr-3 sticky left-0 z-10 alf-surface-muted min-w-[205px] whitespace-nowrap">
                      {t.labels.fullName}
                    </th>
                    {ETHIOPIAN_MONTHS.map((m) => (
                      <th
                        key={m}
                        title={m}
                        className="py-2.5 px-1.5 text-center font-mono-tabular whitespace-nowrap min-w-[66px]"
                      >
                        {m.slice(0, 4)}
                      </th>
                    ))}
                    <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap min-w-[130px]">
                      {t.pledges.adherenceCol}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y alf-border text-xs">
                  {filteredMatrixRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-slate-500/5 transition-colors">
                      <td className="py-2.5 pl-4 pr-3 sticky left-0 z-10 alf-surface border-r alf-border">
                        <div className="font-semibold alf-text-primary truncate max-w-[190px]">
                          {row.member.fullName}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] alf-text-muted font-mono-tabular whitespace-nowrap">
                          <span>{row.member.memberId}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{t.memberCategories[row.category]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="alf-text-gold font-semibold">
                            {formatMoney(row.baselineMonthlyETB, currency)}
                          </span>
                        </div>
                      </td>

                      {row.cells.map((cell) => {
                        const isPayable =
                          Boolean(canWrite && onPayPeriod) &&
                          (cell.status === 'unpaid_due' ||
                            cell.status === 'partial' ||
                            cell.status === 'upcoming');

                        const cellStatusLabel =
                          cell.status === 'paid'
                            ? t.pledges.paidStatus
                            : cell.status === 'partial'
                            ? t.pledges.partialStatus
                            : cell.status === 'pending'
                            ? t.pledges.pendingStatus
                            : cell.status === 'unpaid_due'
                            ? t.pledges.unpaidDueStatus
                            : cell.status === 'upcoming'
                            ? t.pledges.upcomingStatus
                            : t.pledges.noPlanStatus;

                        const cellTone =
                          cell.status === 'paid'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : cell.status === 'partial'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            : cell.status === 'pending'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                            : cell.status === 'unpaid_due'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                            : cell.status === 'upcoming'
                            ? 'alf-surface-muted alf-text-muted alf-border'
                            : 'opacity-35 alf-text-muted border-transparent';

                        const tooltipText = `${row.member.fullName} · ${cell.month} ${progressYear}: ${cellStatusLabel}${
                          cell.expectedETB > 0
                            ? ` (${formatMoney(cell.paidETB, currency)} / ${formatMoney(
                                cell.expectedETB,
                                currency
                              )})`
                            : ''
                        }${isPayable ? ` — ${t.pledges.payMonthTooltip}` : ''}`;

                        const compactInner =
                          matrixTrackMode === 'amounts' ? (
                            <span className="font-mono-tabular text-[10px] font-bold">
                              {cell.paidETB > 0
                                ? currency === 'USD'
                                  ? formatMoney(cell.paidETB, 'USD')
                                  : Math.round(cell.paidETB).toLocaleString()
                                : cell.pendingETB > 0
                                ? `(${Math.round(cell.pendingETB)})`
                                : cell.status === 'unpaid_due'
                                ? '!'
                                : cell.status === 'upcoming'
                                ? '·'
                                : '—'}
                            </span>
                          ) : cell.status === 'paid' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : cell.status === 'partial' ? (
                            <span className="font-mono-tabular text-[10px] font-bold">½</span>
                          ) : cell.status === 'pending' ? (
                            <Clock className="w-3 h-3" />
                          ) : cell.status === 'unpaid_due' ? (
                            <AlertCircle className="w-3.5 h-3.5" />
                          ) : cell.status === 'upcoming' ? (
                            <Minus className="w-3 h-3" />
                          ) : (
                            <span className="text-[10px]">—</span>
                          );

                        return (
                          <td key={cell.month} className="py-2 px-1 text-center">
                            {isPayable ? (
                              <button
                                type="button"
                                title={tooltipText}
                                aria-label={tooltipText}
                                onClick={() =>
                                  onPayPeriod?.(row.member, {
                                    month: cell.month,
                                    year: progressYear,
                                    amountETB:
                                      cell.remainingETB > 0
                                        ? cell.remainingETB
                                        : row.baselineMonthlyETB,
                                  })
                                }
                                className={`w-full h-7 rounded-md border inline-flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${cellTone}`}
                              >
                                {compactInner}
                              </button>
                            ) : (
                              <div
                                title={tooltipText}
                                className={`w-full h-7 rounded-md border inline-flex items-center justify-center ${cellTone}`}
                              >
                                {compactInner}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="font-mono-tabular font-bold alf-text-primary">
                          {row.paidMonthsCount}/{row.trackedMonthsCount}{' '}
                          <span className="alf-text-brand">({row.adherencePct}%)</span>
                        </div>
                        <div className="h-1.5 w-24 ml-auto mt-1 rounded-full alf-surface-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.adherencePct >= 100
                                ? 'bg-emerald-500'
                                : row.adherencePct >= 50
                                ? 'bg-amber-400'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${row.adherencePct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 alf-border alf-surface-muted text-[11px] font-mono-tabular font-bold">
                    <td className="py-2.5 pl-4 pr-3 sticky left-0 z-10 alf-surface-muted border-r alf-border alf-text-primary">
                      {lang === 'om' ? 'Ida’ama Ji’aa' : 'Monthly Totals'} ({filteredMatrixRows.length})
                    </td>
                    {filteredMatrixTotals.colTotals.map((col) => (
                      <td
                        key={col.month}
                        title={`${col.month}: ${formatMoney(col.paidETB, currency)} / ${formatMoney(
                          col.expectedETB,
                          currency
                        )}`}
                        className="py-2.5 px-1 text-center"
                      >
                        <div className="alf-text-brand">
                          {col.paidCount}/{filteredMatrixRows.length}
                        </div>
                        <div className="text-[10px] alf-text-muted font-normal truncate max-w-[64px] mx-auto">
                          {currency === 'USD'
                            ? formatMoney(col.paidETB, 'USD')
                            : Math.round(col.paidETB).toLocaleString()}
                        </div>
                      </td>
                    ))}
                    <td className="py-2.5 pl-3 pr-4 text-right alf-text-gold">
                      {filteredMatrixTotals.adherencePct}%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      ) : subView === 'timeline' ? (
        <PledgeTimelineView
          members={categoryScopedMembers}
          pledges={categoryScopedPledges}
          pledgeHistory={filteredHistory}
          lang={lang}
        />
      ) : (
        <div className="rounded-xl border alf-border alf-surface overflow-hidden">
          {filteredHistory.length === 0 ? (
            <div className="p-10 text-center text-xs alf-text-muted">
              {lang === 'om'
                ? 'Seenaan jijjiirama waadaa hin galmoofne.'
                : 'No pledge amendment history recorded yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b alf-border text-xs font-semibold alf-text-muted alf-surface-muted">
                    <th className="py-2.5 pl-6 pr-3">{t.auditLog.time}</th>
                    <th className="py-2.5 px-3">{t.pledges.pledgeRef}</th>
                    <th className="py-2.5 px-3">{t.labels.fullName}</th>
                    <th className="py-2.5 px-3">{t.auditLog.actionCol}</th>
                    <th className="py-2.5 px-3">{t.pledges.effectivePeriod}</th>
                    <th className="py-2.5 px-3 text-right">{t.labels.amountETB}</th>
                    <th className="py-2.5 pl-3 pr-6">{t.pledges.reason}</th>
                  </tr>
                </thead>
                <tbody className="divide-y alf-border text-xs">
                  {filteredHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-500/5">
                      <td className="py-2.5 pl-6 pr-3 font-mono-tabular text-[11px] alf-text-muted whitespace-nowrap">
                        {formatEthiopianDate(h.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular font-semibold alf-text-primary whitespace-nowrap">
                        {h.pledgeReference}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold alf-text-primary">{h.memberName}</div>
                        <div className="text-[11px] font-mono-tabular alf-text-muted">
                          {h.memberId}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="text-[11px] font-semibold alf-text-secondary">
                          {t.pledgeChangeTypes[h.changeType]}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap alf-text-secondary">
                        {h.effectiveMonth} {h.effectiveYear} E.C.
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular whitespace-nowrap">
                        <span className="alf-text-muted">{formatMoney(h.previousAmountETB, currency)}</span>{' '}
                        →{' '}
                        <strong className="alf-text-primary">
                          {formatMoney(h.newAmountETB, currency)}
                        </strong>
                      </td>
                      <td className="py-2.5 pl-3 pr-6 alf-text-secondary">
                        {h.reason || '—'}
                        <div className="text-[10px] alf-text-muted font-mono-tabular">
                          {h.changedByEmail}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
