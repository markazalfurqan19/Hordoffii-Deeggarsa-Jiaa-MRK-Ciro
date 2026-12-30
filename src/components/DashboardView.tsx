import React, { useMemo, useRef, useState } from 'react';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Award,
  BarChart3,
  Bell,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  FileText,
  IdCard,
  PieChart as PieChartIcon,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MonthlyObligation,
  MonthlyPledge,
  PaymentMethod,
  PledgeHistoryEntry,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { downloadReceiptPDF } from '../utils/pdfGenerator';
import {
  addETB,
  computeMemberCategoryDistribution,
  computeMemberHealthSummary,
  computeMonthlyCollectionSummary,
  isMemberEffectivelyActive,
} from '../utils/financeEngine';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { AnimatedCounter } from './AnimatedCounter';
import { CollectionAndStatusTrendsChart } from './CollectionAndStatusTrendsChart';
import { MonthlyIncomeGrowthChart } from './MonthlyIncomeGrowthChart';
import { MonthlyTargetGaugeCard } from './MonthlyTargetGaugeCard';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { DashboardHifzAttendanceCard } from './DashboardHifzAttendanceCard';

const CATEGORY_CHART_COLORS: Record<MemberCategory, string> = {
  student: 'var(--alf-chart-1)',
  teacher: 'var(--alf-chart-2)',
  supporter: 'var(--alf-chart-3)',
  merchant: 'var(--alf-chart-4)',
  gov_employee: 'var(--alf-chart-5)',
  self_employed: 'var(--alf-chart-6)',
  ngo: 'var(--alf-chart-7)',
  other: 'var(--alf-chart-8)',
};

interface DashboardViewProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  currency?: DisplayCurrency;
  loading: boolean;
  canWrite: boolean;
  canManageFinance?: boolean;
  suggestedMemberCode?: string;
  lang: Language;
  onOpenNewContribution: () => void;
  onOpenNewMember: () => void;
  onOpenNewPledge: () => void;
  onNavigateTab: (
    tab:
      | 'members'
      | 'pledges'
      | 'timeline'
      | 'collections'
      | 'contributions'
      | 'reports'
      | 'memberCards'
      | 'notifications'
  ) => void;
  selectedMonth?: string;
  selectedYear?: number;
  onPeriodChange?: (month: string, year: number) => void;
  currentUserUid?: string;
  currentUserName?: string;
  canViewAttendance?: boolean;
  canDeleteAttendance?: boolean;
  onInspectVerifyToken?: (token: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  centerSettings,
  currency = 'ETB',
  loading,
  canWrite,
  canManageFinance = true,
  suggestedMemberCode,
  lang,
  onOpenNewContribution,
  onOpenNewMember,
  onOpenNewPledge,
  onNavigateTab,
  selectedMonth: controlledMonth,
  selectedYear: controlledYear,
  onPeriodChange,
  currentUserUid,
  currentUserName,
  canViewAttendance = false,
  canDeleteAttendance = false,
  onInspectVerifyToken,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const [localYear, setLocalYear] = useState<number>(currentEth.year);
  const [localMonth, setLocalMonth] = useState<string>(currentEth.month);
  const selectedYear = controlledYear ?? localYear;
  const selectedMonth = controlledMonth ?? localMonth;
  const setSelectedYear = (yr: number) => {
    setLocalYear(yr);
    onPeriodChange?.(selectedMonth, yr);
  };
  const setSelectedMonth = (mo: string) => {
    setLocalMonth(mo);
    onPeriodChange?.(mo, selectedYear);
  };
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [standingFilter, setStandingFilter] = useState<'all' | 'active' | 'pending' | 'suspended'>(
    'all'
  );
  const healthSummaryRef = useRef<HTMLDivElement | null>(null);
  const monthStatusRef = useRef<HTMLDivElement | null>(null);
  const paymentMixRef = useRef<HTMLDivElement | null>(null);
  const categoryChartRef = useRef<HTMLElement | null>(null);
  const recentContribsRef = useRef<HTMLDivElement | null>(null);
  const outstandingRef = useRef<HTMLDivElement | null>(null);
  const latestMembersRef = useRef<HTMLDivElement | null>(null);
  const recentPledgesRef = useRef<HTMLDivElement | null>(null);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year, selectedYear]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year, selectedYear]);

  const previousEthPeriod = useMemo(() => {
    const idx = (ETHIOPIAN_MONTHS as readonly string[]).indexOf(currentEth.month);
    if (idx > 0) {
      return { month: ETHIOPIAN_MONTHS[idx - 1], year: currentEth.year };
    }
    return { month: ETHIOPIAN_MONTHS[11], year: currentEth.year - 1 };
  }, [currentEth.month, currentEth.year]);

  const memberCategoryCounts = useMemo(() => {
    const counts = new Map<MemberCategory, number>();
    members.forEach((m) => {
      const cat = m.category || 'other';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return counts;
  }, [members]);

  const availableCategories = useMemo(() => {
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
    return order.filter((cat) => (memberCategoryCounts.get(cat) || 0) > 0);
  }, [memberCategoryCounts]);

  const availablePaymentMethods = useMemo(() => {
    const methods = new Set<PaymentMethod>();
    contributions.forEach((c) => {
      if (c.status !== 'voided') methods.add(c.paymentMethod);
    });
    const order: PaymentMethod[] = [
      'bank_transfer',
      'cbe',
      'telebirr',
      'ebirr',
      'cbe_birr',
      'awash',
      'cash',
      'other',
    ];
    return order.filter((pm) => methods.has(pm));
  }, [contributions]);

  // Base month summary (category/method agnostic) used to accurately classify 'pending' standing
  const standingLookup = useMemo(() => {
    const baseMonthSummary = computeMonthlyCollectionSummary({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear: selectedYear,
      ethiopianMonth: selectedMonth,
      nowEth: currentEth,
    });
    const unpaidMemberIds = new Set(
      baseMonthSummary.rows
        .filter((r) => r.remainingAmountETB > 0 || r.pendingAmountETB > 0)
        .map((r) => r.member.memberId)
    );
    const pendingContribMemberIds = new Set(
      contributions.filter((c) => c.status === 'pending').map((c) => c.memberId)
    );
    return { unpaidMemberIds, pendingContribMemberIds };
  }, [members, pledges, pledgeHistory, obligations, contributions, selectedYear, selectedMonth, currentEth]);

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (categoryFilter !== 'all' && (m.category || 'other') !== categoryFilter) {
        return false;
      }
      if (standingFilter !== 'all') {
        const isActive = isMemberEffectivelyActive(m);
        const isPending =
          isActive &&
          (standingLookup.unpaidMemberIds.has(m.memberId) ||
            standingLookup.pendingContribMemberIds.has(m.memberId));
        if (standingFilter === 'active' && !isActive) return false;
        if (standingFilter === 'suspended' && isActive) return false;
        if (standingFilter === 'pending' && !isPending) return false;
      }
      return true;
    });
  }, [members, categoryFilter, standingFilter, standingLookup]);

  const filteredMemberIds = useMemo(
    () => new Set(filteredMembers.map((m) => m.memberId)),
    [filteredMembers]
  );

  const filteredPledges = useMemo(
    () => pledges.filter((p) => filteredMemberIds.has(p.memberId)),
    [pledges, filteredMemberIds]
  );

  const filteredPledgeHistory = useMemo(
    () => pledgeHistory.filter((h) => filteredMemberIds.has(h.memberId)),
    [pledgeHistory, filteredMemberIds]
  );

  const filteredObligations = useMemo(
    () => obligations.filter((o) => filteredMemberIds.has(o.memberId)),
    [obligations, filteredMemberIds]
  );

  const filteredContributions = useMemo(() => {
    return contributions.filter((c) => {
      if (
        (categoryFilter !== 'all' || standingFilter !== 'all') &&
        !filteredMemberIds.has(c.memberId)
      ) {
        return false;
      }
      if (paymentMethodFilter !== 'all' && c.paymentMethod !== paymentMethodFilter) {
        return false;
      }
      return true;
    });
  }, [contributions, categoryFilter, standingFilter, paymentMethodFilter, filteredMemberIds]);

  const hasActiveSlicers =
    categoryFilter !== 'all' || paymentMethodFilter !== 'all' || standingFilter !== 'all';

  const activeSlicerCount =
    (categoryFilter !== 'all' ? 1 : 0) +
    (paymentMethodFilter !== 'all' ? 1 : 0) +
    (standingFilter !== 'all' ? 1 : 0);

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter !== 'all') {
      parts.push(t.memberCategories[categoryFilter] || categoryFilter);
    }
    if (paymentMethodFilter !== 'all') {
      parts.push(t.paymentMethods[paymentMethodFilter] || paymentMethodFilter);
    }
    if (standingFilter !== 'all') {
      parts.push(
        standingFilter === 'active'
          ? lang === 'om'
            ? 'Sochii Irra'
            : 'Active'
          : standingFilter === 'pending'
          ? lang === 'om'
            ? 'Eegaa'
            : 'Pending'
          : lang === 'om'
          ? 'Dhorkame'
          : 'Suspended'
      );
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }, [categoryFilter, paymentMethodFilter, standingFilter, t.memberCategories, t.paymentMethods, lang]);

  const resetAllSlicers = () => {
    setCategoryFilter('all');
    setPaymentMethodFilter('all');
    setStandingFilter('all');
    setSelectedMonth(currentEth.month);
    setSelectedYear(currentEth.year);
  };

  const monthSummary = useMemo(
    () =>
      computeMonthlyCollectionSummary({
        members: filteredMembers,
        pledges: filteredPledges,
        pledgeHistory: filteredPledgeHistory,
        obligations: filteredObligations,
        contributions: filteredContributions,
        ethiopianYear: selectedYear,
        ethiopianMonth: selectedMonth,
        nowEth: currentEth,
      }),
    [
      filteredMembers,
      filteredPledges,
      filteredPledgeHistory,
      filteredObligations,
      filteredContributions,
      selectedYear,
      selectedMonth,
      currentEth,
    ]
  );

  const dashboardKPIs = useMemo(() => {
    const activeMembers = filteredMembers.filter(isMemberEffectivelyActive);
    const activePledges = filteredPledges.filter((p) => p.status === 'active');
    const explicitActiveCommitment = addETB(...activePledges.map((p) => p.monthlyAmountETB));
    const pledgedMemberIds = new Set(filteredPledges.map((p) => p.memberId));
    const legacyActiveCommitment = addETB(
      ...activeMembers
        .filter((m) => !pledgedMemberIds.has(m.memberId))
        .map((m) => m.monthlyPledgeETB || 0)
    );
    const totalMonthlyPledged = addETB(explicitActiveCommitment, legacyActiveCommitment);
    const pendingVerificationsCount = filteredContributions.filter(
      (c) => c.status === 'pending'
    ).length;

    return {
      activeMembersCount: activeMembers.length,
      totalMonthlyPledged,
      expectedETB: monthSummary.totalExpectedETB,
      verifiedETB: monthSummary.totalVerifiedCollectedETB,
      collectionRatePct: monthSummary.collectionRatePct,
      unpaidETB: monthSummary.totalUnpaidETB,
      pendingVerificationsCount,
    };
  }, [filteredMembers, filteredPledges, filteredContributions, monthSummary]);

  const memberHealth = useMemo(
    () =>
      computeMemberHealthSummary({
        members: filteredMembers,
        monthSummary,
        contributions: filteredContributions,
      }),
    [filteredMembers, monthSummary, filteredContributions]
  );

  const channelBreakdown = useMemo(() => {
    const valid = contributions.filter((c) => {
      if (c.status === 'voided' || c.ethiopianYear !== selectedYear) return false;
      if (
        (categoryFilter !== 'all' || standingFilter !== 'all') &&
        !filteredMemberIds.has(c.memberId)
      ) {
        return false;
      }
      return true;
    });
    const total = valid.reduce((s, c) => s + c.amountETB, 0) || 1;
    const map = new Map<PaymentMethod, number>();
    valid.forEach((c) => {
      map.set(c.paymentMethod, (map.get(c.paymentMethod) || 0) + c.amountETB);
    });
    return Array.from(map.entries())
      .map(([method, amount]) => ({
        method,
        label: t.paymentMethods[method] || method,
        amount,
        pct: Math.round((amount / total) * 100),
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [contributions, selectedYear, categoryFilter, standingFilter, filteredMemberIds, t.paymentMethods]);

  const categoryChartData = useMemo(
    () =>
      computeMemberCategoryDistribution(members).map((item) => ({
        ...item,
        label: t.memberCategories[item.category] || item.category,
        color: CATEGORY_CHART_COLORS[item.category] || 'var(--alf-chart-8)',
      })),
    [members, t.memberCategories]
  );

  const recentContributions = useMemo(
    () =>
      [...filteredContributions]
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .slice(0, 5),
    [filteredContributions]
  );

  const outstandingMembers = useMemo(
    () =>
      monthSummary.rows
        .filter((r) => r.remainingAmountETB > 0)
        .sort((a, b) => b.remainingAmountETB - a.remainingAmountETB)
        .slice(0, 5),
    [monthSummary.rows]
  );

  const latestMembers = useMemo(
    () =>
      [...filteredMembers]
        .sort((a, b) =>
          (b.registrationDate || b.createdAt || '').localeCompare(
            a.registrationDate || a.createdAt || ''
          )
        )
        .slice(0, 5),
    [filteredMembers]
  );

  const recentPledges = useMemo(
    () =>
      [...filteredPledges]
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .slice(0, 5),
    [filteredPledges]
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-28 rounded-2xl alf-surface-muted border animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="h-24 rounded-xl border alf-surface animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl border alf-surface animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!canManageFinance && canWrite && members.length === 0 && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50/70 dark:bg-emerald-950/40 p-4 flex flex-wrap items-center justify-between gap-4 shadow-xs">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold alf-text-primary">{t.labels.selfRegisterTitle}</span>
              {suggestedMemberCode && (
                <span className="rounded-md border alf-surface px-2 py-0.5 text-[11px] font-mono-tabular font-bold alf-text-brand">
                  {suggestedMemberCode}
                </span>
              )}
            </div>
            <p className="text-xs alf-text-secondary">{t.labels.selfRegisterDesc}</p>
          </div>
          <button
            type="button"
            onClick={onOpenNewMember}
            className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-bold transition-colors shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{t.labels.selfRegisterBtn}</span>
          </button>
        </div>
      )}

      {/* Executive Welcome Header + Period Switcher + Focused Actions */}
      <section className="alf-geometric-banner rounded-2xl border border-amber-400/35 px-6 py-5 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <img
              src="/assets/aistudio/loog_6003b99d.jpg"
              alt="Al-Furqaan"
              className="w-12 h-12 rounded-full object-cover border-2 border-amber-400 bg-white shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-amber-200 leading-snug">
                {centerSettings.centerName || t.centerDefaultName}
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
                {lang === 'om'
                  ? 'Cuunfaa Waadaa fi Sassaabbii Buusii'
                  : 'Executive Financial & Pledge Overview'}
              </h2>
              <div className="text-[11px] font-mono-tabular text-emerald-100/80 mt-0.5 flex flex-wrap items-center gap-2">
                <span>{formatEthiopianDate(new Date(), { withMonthName: true })} E.C.</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedMonth} {selectedYear} E.C.
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 gap-1.5 text-xs">
              <Calendar className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <select
                aria-label={t.labels.ethiopianMonth}
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-white font-semibold focus:outline-none"
              >
                {ETHIOPIAN_MONTHS.map((m) => (
                  <option key={m} value={m} className="text-slate-900">
                    {m}
                  </option>
                ))}
              </select>
              <span className="text-white/40">/</span>
              <select
                aria-label={t.labels.ethiopianYear}
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="bg-transparent font-mono-tabular text-white font-semibold focus:outline-none"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr} className="text-slate-900">
                    {yr} E.C.
                  </option>
                ))}
              </select>
            </div>

            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={onOpenNewMember}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5 text-amber-200" />
                  <span>{t.actions.addMember}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenNewPledge}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>{t.actions.addPledge}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenNewContribution}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.actions.recordPayment}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Executive Slicers Bar */}
      <section
        className="alf-surface rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        aria-label={lang === 'om' ? 'Slicers Daashboordii' : 'Dashboard Slicers'}
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold alf-text-primary shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5 alf-text-brand" />
            <span>{lang === 'om' ? 'Slicers:' : 'Slicers:'}</span>
          </div>

          {/* Quick Period Presets */}
          <div
            className="inline-flex items-center gap-0.5 rounded-lg border alf-border alf-surface-muted p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label={lang === 'om' ? 'Yeroo Ariifachiisaa' : 'Quick Period'}
          >
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(currentEth.month);
                setSelectedYear(currentEth.year);
              }}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedMonth === currentEth.month && selectedYear === currentEth.year
                  ? 'alf-btn-primary shadow-xs'
                  : 'alf-text-secondary hover:alf-text-primary'
              }`}
            >
              {lang === 'om' ? "Ji'a Kana" : 'This Month'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(previousEthPeriod.month);
                setSelectedYear(previousEthPeriod.year);
              }}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedMonth === previousEthPeriod.month && selectedYear === previousEthPeriod.year
                  ? 'alf-btn-primary shadow-xs'
                  : 'alf-text-secondary hover:alf-text-primary'
              }`}
            >
              {lang === 'om' ? "Ji'a Darbe" : 'Last Month'}
            </button>
          </div>

          {/* Member Standing Slicer */}
          <div
            className="inline-flex items-center gap-0.5 rounded-lg border alf-border alf-surface-muted p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label={lang === 'om' ? 'Haala Miseensotaa' : 'Member Standing'}
          >
            {(
              [
                { key: 'all' as const, label: lang === 'om' ? 'Hunda' : 'All' },
                { key: 'active' as const, label: lang === 'om' ? 'Sochii' : 'Active' },
                { key: 'pending' as const, label: lang === 'om' ? 'Eegaa' : 'Pending' },
                { key: 'suspended' as const, label: lang === 'om' ? 'Dhorkame' : 'Suspended' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStandingFilter(opt.key)}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  standingFilter === opt.key
                    ? 'alf-btn-primary shadow-xs'
                    : 'alf-text-secondary hover:alf-text-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Member Category Slicer */}
          <select
            aria-label={t.labels.category}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | MemberCategory)}
            className="rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 text-xs font-semibold alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600/40 cursor-pointer"
          >
            <option value="all">
              {lang === 'om' ? `Hojii: Hunda (${members.length})` : `Category: All (${members.length})`}
            </option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {t.memberCategories[cat] || cat} ({memberCategoryCounts.get(cat) || 0})
              </option>
            ))}
          </select>

          {/* Payment Method Slicer */}
          <select
            aria-label={lang === 'om' ? 'Mala Kaffaltii' : 'Payment Method'}
            value={paymentMethodFilter}
            onChange={(e) => setPaymentMethodFilter(e.target.value as 'all' | PaymentMethod)}
            className="rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 text-xs font-semibold alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600/40 cursor-pointer"
          >
            <option value="all">
              {lang === 'om' ? 'Kaffaltii: Hunda' : 'Method: All'}
            </option>
            {availablePaymentMethods.map((pm) => (
              <option key={pm} value={pm}>
                {t.paymentMethods[pm] || pm}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {hasActiveSlicers && (
            <span className="text-[11px] font-mono-tabular alf-text-muted">
              {filteredMembers.length}/{members.length} {lang === 'om' ? 'miseensa' : 'members'}
            </span>
          )}
          {(hasActiveSlicers ||
            selectedMonth !== currentEth.month ||
            selectedYear !== currentEth.year) && (
            <button
              type="button"
              onClick={resetAllSlicers}
              className="inline-flex items-center gap-1 rounded-lg border alf-border alf-surface-muted hover:alf-surface px-2.5 py-1.5 text-[11px] font-semibold alf-text-brand transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>
                {lang === 'om' ? 'Haqaa' : 'Reset'}
                {activeSlicerCount > 0 ? ` (${activeSlicerCount})` : ''}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 4-Column Executive KPI Grid with CSS Keyframe Entrance & Animated Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="group alf-kpi-card-enter alf-kpi-delay-1 alf-kpi-glow alf-kpi-glow-brand alf-surface rounded-xl border p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold alf-text-secondary">
            <span className="leading-snug">{t.kpi.activeMembers}</span>
            <span className="w-8 h-8 rounded-lg alf-badge-brand border flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110">
              <Users className="w-4 h-4 alf-text-brand" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold font-mono-tabular alf-text-brand">
              <AnimatedCounter value={dashboardKPIs.activeMembersCount} />
            </span>
            <span className="text-xs font-mono-tabular alf-text-muted">
              / <AnimatedCounter value={filteredMembers.length} /> {lang === 'om' ? 'waliigalaa' : 'total'}
            </span>
          </div>
          <div className="mt-2 pt-2 border-t alf-border flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
            <span className="alf-text-muted">{t.kpi.totalPledged}</span>
            <span className="font-bold alf-text-primary">
              <AnimatedCounter
                value={dashboardKPIs.totalMonthlyPledged}
                formatter={(v) => formatMoney(v, currency)}
              />
            </span>
          </div>
        </div>

        <div className="group alf-kpi-card-enter alf-kpi-delay-2 alf-kpi-glow alf-kpi-glow-emerald alf-surface rounded-xl border border-emerald-300/80 dark:border-emerald-800/60 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold alf-text-secondary">
            <span className="leading-snug">
              {t.collections.verifiedCollected} ({selectedMonth})
            </span>
            <span className="w-8 h-8 rounded-lg border border-emerald-300/70 dark:border-emerald-800/60 bg-emerald-500/10 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
              <AnimatedCounter
                value={dashboardKPIs.verifiedETB}
                formatter={(v) => formatMoney(v, currency)}
              />
            </span>
            <span className="text-xs font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
              <AnimatedCounter value={dashboardKPIs.collectionRatePct} formatter={(v) => `${v}%`} />
            </span>
          </div>
          <div className="mt-2.5 space-y-1.5">
            <div className="h-1.5 w-full rounded-full alf-surface-muted overflow-hidden">
              <div
                className="alf-kpi-bar-reveal h-full bg-emerald-600 dark:bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, dashboardKPIs.collectionRatePct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular alf-text-muted">
              <span>{t.collections.expectedTotal}</span>
              <span className="font-semibold alf-text-primary">
                <AnimatedCounter
                  value={dashboardKPIs.expectedETB}
                  formatter={(v) => formatMoney(v, currency)}
                />
              </span>
            </div>
          </div>
        </div>

        <div className="group alf-kpi-card-enter alf-kpi-delay-3 alf-kpi-glow alf-kpi-glow-rose alf-surface rounded-xl border border-rose-300/80 dark:border-rose-900/50 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold alf-text-secondary">
            <span className="leading-snug">{t.kpi.outstandingBalance}</span>
            <span className="w-8 h-8 rounded-lg border border-rose-300/70 dark:border-rose-800/60 bg-rose-500/10 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold font-mono-tabular text-rose-600 dark:text-rose-400">
            <AnimatedCounter
              value={dashboardKPIs.unpaidETB}
              formatter={(v) => formatMoney(v, currency)}
            />
          </div>
          <div className="mt-2 pt-2 border-t alf-border flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-tabular alf-text-muted">
              <AnimatedCounter value={monthSummary.unpaidCount + monthSummary.partiallyPaidCount} />{' '}
              {lang === 'om' ? 'hordoffii barbaadu' : 'with balance'}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('collections')}
              className="font-semibold alf-text-brand hover:underline whitespace-nowrap cursor-pointer"
            >
              {lang === 'om' ? 'Sassaabbii →' : 'Collections →'}
            </button>
          </div>
        </div>

        <div className="group alf-kpi-card-enter alf-kpi-delay-4 alf-kpi-glow alf-kpi-glow-amber alf-surface rounded-xl border border-amber-300/80 dark:border-amber-800/50 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold alf-text-secondary">
            <span className="leading-snug">{t.kpi.pendingVerifications}</span>
            <span className="w-8 h-8 rounded-lg border border-amber-300/70 dark:border-amber-800/60 bg-amber-500/10 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110">
              <Clock className="w-4 h-4 alf-text-gold" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-amber-600 dark:text-amber-400">
              <AnimatedCounter value={dashboardKPIs.pendingVerificationsCount} />
            </span>
            <span className="text-xs alf-text-muted">
              {lang === 'om' ? 'galmee eegaa jira' : 'awaiting approval'}
            </span>
          </div>
          <div className="mt-2 pt-2 border-t alf-border flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => onNavigateTab('contributions')}
              className="font-semibold alf-text-brand hover:underline whitespace-nowrap cursor-pointer"
            >
              {lang === 'om' ? 'Galmee ilaali →' : 'Review ledger →'}
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="font-semibold alf-text-secondary hover:underline whitespace-nowrap cursor-pointer"
            >
              {lang === 'om' ? 'Gabaasa →' : 'Reports →'}
            </button>
          </div>
        </div>
      </div>

      {/* Smart Iconic Navigational Boards Hub */}
      <section className="alf-surface rounded-xl border p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg alf-badge-brand border flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 alf-text-brand" />
            </span>
            <div>
              <h3 className="text-sm font-bold alf-text-primary leading-snug">
                {lang === 'om' ? 'Gabateewwan Qajeelfamaa Ijoo' : 'Smart Navigational Boards'}
              </h3>
              <p className="text-[11px] alf-text-muted leading-snug">
                {lang === 'om'
                  ? 'Kutaalee ijoo hundatti kallattiin ce’aa — maqaan guutuun osoo hin muramin mul’ata'
                  : 'Jump directly to any operational workspace with crisp, unwrapped board views'}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              tab: 'members' as const,
              title: t.nav.members,
              subtitle: lang === 'om' ? 'Galmee Fi Odeeffannoo' : 'Directory & Profiles',
              metric: `${members.length}`,
              icon: <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
              iconBoxClass: 'border-sky-300/70 dark:border-sky-800/60 bg-sky-500/10',
              delayClass: 'alf-kpi-delay-1',
            },
            {
              tab: 'pledges' as const,
              title: t.nav.pledges,
              subtitle: lang === 'om' ? 'Hordoffii Waadaa Fi Jijjiirama' : 'Monthly Commitments',
              metric: `${pledges.filter((p) => p.status === 'active').length}`,
              icon: <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
              iconBoxClass: 'border-amber-300/70 dark:border-amber-800/60 bg-amber-500/10',
              delayClass: 'alf-kpi-delay-2',
            },
            {
              tab: 'collections' as const,
              title: t.nav.collections,
              subtitle: lang === 'om' ? `Sassaabbii ${selectedMonth}` : `${selectedMonth} Collection`,
              metric: `${dashboardKPIs.collectionRatePct}%`,
              icon: <CalendarCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
              iconBoxClass: 'border-emerald-300/70 dark:border-emerald-800/60 bg-emerald-500/10',
              delayClass: 'alf-kpi-delay-3',
            },
            {
              tab: 'contributions' as const,
              title: t.nav.contributions,
              subtitle: lang === 'om' ? 'Galmee Fi Mirkaneessa' : 'Receipts & Verification',
              metric: `${contributions.length}`,
              icon: <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
              iconBoxClass: 'border-indigo-300/70 dark:border-indigo-800/60 bg-indigo-500/10',
              delayClass: 'alf-kpi-delay-4',
            },
            {
              tab: 'reports' as const,
              title: t.nav.reports,
              subtitle: lang === 'om' ? 'Gabatee Ji’aa, PDF Fi Excel' : 'Matrix PDF & Excel',
              metric: `${selectedYear} E.C.`,
              icon: <BarChart3 className="w-4 h-4 text-teal-600 dark:text-teal-400" />,
              iconBoxClass: 'border-teal-300/70 dark:border-teal-800/60 bg-teal-500/10',
              delayClass: 'alf-kpi-delay-5',
            },
            {
              tab: 'memberCards' as const,
              title: lang === 'om' ? 'Liinkiilee Fi Kaardii ID' : 'Links & ID Cards',
              subtitle: lang === 'om' ? 'Liinkii Kaffaltii, Galmee Fi CR80' : 'Share Links & CR80 PNG',
              metric: lang === 'om' ? 'Liinkiilee' : 'Links',
              icon: <IdCard className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />,
              iconBoxClass: 'border-cyan-300/70 dark:border-cyan-800/60 bg-cyan-500/10',
              delayClass: 'alf-kpi-delay-6',
            },
            {
              tab: 'notifications' as const,
              title: t.nav.notifications,
              subtitle: lang === 'om' ? 'Telegram, WhatsApp Fi SMS' : 'Member Alerts',
              metric: lang === 'om' ? 'Ergaa' : 'Dispatch',
              icon: <Bell className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
              iconBoxClass: 'border-rose-300/70 dark:border-rose-800/60 bg-rose-500/10',
              delayClass: 'alf-kpi-delay-8',
            },
          ].map((board) => (
            <button
              key={board.tab}
              type="button"
              onClick={() => onNavigateTab(board.tab)}
              className={`alf-board-tile-enter ${board.delayClass} alf-kpi-glow-subtle alf-kpi-glow-brand group rounded-xl border alf-border alf-surface-muted hover:alf-surface px-3.5 py-3 text-left flex items-center justify-between gap-3 cursor-pointer`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${board.iconBoxClass}`}
                >
                  {board.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold alf-text-primary leading-snug whitespace-nowrap">
                    {board.title}
                  </div>
                  <div className="text-[11px] alf-text-muted leading-snug mt-0.5">
                    {board.subtitle}
                  </div>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="rounded-md border alf-border alf-surface px-1.5 py-0.5 text-[10px] font-mono-tabular font-bold alf-text-primary whitespace-nowrap">
                  {board.metric}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 alf-text-muted group-hover:alf-text-brand transition-colors" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Current Month Target Dynamic Progress Gauge + Member Status & Health Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-5 flex flex-col [&>*]:flex-1">
          <MonthlyTargetGaugeCard
            members={filteredMembers}
            pledges={filteredPledges}
            pledgeHistory={filteredPledgeHistory}
            obligations={filteredObligations}
            contributions={filteredContributions}
            centerSettings={centerSettings}
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            activeFilterSummary={activeFilterSummary}
            currency={currency}
            lang={lang}
            onNavigateCollections={() => onNavigateTab('collections')}
          />
        </div>

        <div ref={healthSummaryRef} className="xl:col-span-7 alf-surface rounded-xl border p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg alf-badge-brand border flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4 alf-text-brand" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold alf-text-primary leading-snug">
                  {lang === 'om' ? 'Haala fi Fayyaa Miseensotaa' : 'Member Status & Health Summary'}
                </h3>
                <p className="text-[11px] alf-text-muted font-mono-tabular">
                  <AnimatedCounter value={memberHealth.totalMembers} />{' '}
                  {lang === 'om' ? 'miseensota galmaa’an' : 'registered members'} · {selectedMonth}{' '}
                  {selectedYear} E.C.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PngExportButton
                targetRef={healthSummaryRef}
                filename={`Al-Furqaan-Member-Health-${selectedMonth}-${selectedYear}`}
                lang={lang}
                compact
              />
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  memberHealth.healthLevel === 'healthy'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : memberHealth.healthLevel === 'watch'
                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                {memberHealth.healthLevel === 'healthy' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : memberHealth.healthLevel === 'watch' ? (
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {memberHealth.healthLevel === 'healthy'
                    ? lang === 'om'
                      ? 'Fayyaa Gaarii'
                      : 'Healthy'
                    : memberHealth.healthLevel === 'watch'
                    ? lang === 'om'
                      ? 'Hordoffii Barbaada'
                      : 'Monitor'
                    : lang === 'om'
                    ? 'Xiyyeeffannoo Barbaada'
                    : 'Needs Attention'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab('members')}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Miseensota ilaali →' : 'View directory →'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Active Members Card (Click to slice) */}
            <button
              type="button"
              onClick={() => setStandingFilter((prev) => (prev === 'active' ? 'all' : 'active'))}
              className={`text-left alf-kpi-card-enter alf-kpi-delay-5 alf-kpi-glow alf-kpi-glow-emerald rounded-lg border p-3.5 flex items-center justify-between gap-3 cursor-pointer ${
                standingFilter === 'active'
                  ? 'border-emerald-500 ring-2 ring-emerald-500/25 bg-emerald-50/75 dark:bg-emerald-950/40'
                  : 'border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {lang === 'om' ? 'Sochii Irra' : 'Active'}
                  </span>
                  <span className="alf-text-muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                    <AnimatedCounter value={memberHealth.activeRatePct} formatter={(v) => `${v}%`} />
                  </span>
                </div>
                <div className="text-[11px] alf-text-secondary leading-snug">
                  {lang === 'om'
                    ? 'Waadaa Fi deeggarsa sochii irra jiran'
                    : 'Members with active contribution status'}
                </div>
              </div>
              <div className="text-2xl font-bold font-mono-tabular text-emerald-800 dark:text-emerald-300 shrink-0">
                <AnimatedCounter value={memberHealth.activeCount} />
              </div>
            </button>

            {/* Pending Members Card (Click to slice) */}
            <button
              type="button"
              onClick={() => setStandingFilter((prev) => (prev === 'pending' ? 'all' : 'pending'))}
              className={`text-left alf-kpi-card-enter alf-kpi-delay-6 alf-kpi-glow alf-kpi-glow-amber rounded-lg border p-3.5 flex items-center justify-between gap-3 cursor-pointer ${
                standingFilter === 'pending'
                  ? 'border-amber-500 ring-2 ring-amber-500/25 bg-amber-50/75 dark:bg-amber-950/40'
                  : 'border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300">
                    <Clock className="w-3.5 h-3.5" />
                    {lang === 'om' ? 'Eegaa Jiran' : 'Pending'}
                  </span>
                  <span className="alf-text-muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 dark:text-amber-400">
                    <AnimatedCounter value={memberHealth.pendingRatePct} formatter={(v) => `${v}%`} />
                  </span>
                </div>
                <div className="text-[11px] alf-text-secondary leading-snug">
                  {lang === 'om'
                    ? `${memberHealth.unpaidBalanceMembersCount} haftee · ${memberHealth.pendingVerificationMembersCount} mirkaneessa`
                    : `${memberHealth.unpaidBalanceMembersCount} unpaid · ${memberHealth.pendingVerificationMembersCount} awaiting verify`}
                </div>
              </div>
              <div className="text-2xl font-bold font-mono-tabular text-amber-800 dark:text-amber-300 shrink-0">
                <AnimatedCounter value={memberHealth.pendingCount} />
              </div>
            </button>

            {/* Suspended Members Card (Click to slice) */}
            <button
              type="button"
              onClick={() =>
                setStandingFilter((prev) => (prev === 'suspended' ? 'all' : 'suspended'))
              }
              className={`text-left alf-kpi-card-enter alf-kpi-delay-7 alf-kpi-glow alf-kpi-glow-rose rounded-lg border p-3.5 flex items-center justify-between gap-3 cursor-pointer ${
                standingFilter === 'suspended'
                  ? 'border-rose-500 ring-2 ring-rose-500/25 bg-rose-50/75 dark:bg-rose-950/40'
                  : 'border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold text-rose-800 dark:text-rose-300">
                    <UserX className="w-3.5 h-3.5" />
                    {lang === 'om' ? 'Dhorkame' : 'Suspended'}
                  </span>
                  <span className="alf-text-muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[11px] font-mono-tabular font-semibold text-rose-700 dark:text-rose-400">
                    <AnimatedCounter value={memberHealth.suspendedRatePct} formatter={(v) => `${v}%`} />
                  </span>
                </div>
                <div className="text-[11px] alf-text-secondary leading-snug">
                  {lang === 'om'
                    ? 'Miseensota dhorkaman ykn dhaabbatan'
                    : 'Suspended or inactive zero-pledge members'}
                </div>
              </div>
              <div className="text-2xl font-bold font-mono-tabular text-rose-800 dark:text-rose-300 shrink-0">
                <AnimatedCounter value={memberHealth.suspendedCount} />
              </div>
            </button>
          </div>

          {/* Multi-segment Health Distribution Bar */}
          {memberHealth.totalMembers > 0 && (() => {
            const paidActiveCount = Math.max(0, memberHealth.activeCount - memberHealth.pendingCount);
            const paidActivePct = (paidActiveCount / memberHealth.totalMembers) * 100;
            const pendingPct = (memberHealth.pendingCount / memberHealth.totalMembers) * 100;
            const suspendedPct = (memberHealth.suspendedCount / memberHealth.totalMembers) * 100;
            return (
              <div className="space-y-1.5">
                <div className="alf-kpi-bar-reveal h-2 w-full rounded-full alf-surface-muted overflow-hidden flex">
                  {paidActivePct > 0 && (
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${paidActivePct}%` }}
                      title={`${lang === 'om' ? 'Sochii Irra (Kaffalame)' : 'Active Paid-Up'}: ${paidActiveCount}`}
                    />
                  )}
                  {pendingPct > 0 && (
                    <div
                      className="h-full bg-amber-400"
                      style={{ width: `${pendingPct}%` }}
                      title={`${lang === 'om' ? 'Eegaa Jiran' : 'Pending'}: ${memberHealth.pendingCount}`}
                    />
                  )}
                  {suspendedPct > 0 && (
                    <div
                      className="h-full bg-rose-500"
                      style={{ width: `${suspendedPct}%` }}
                      title={`${lang === 'om' ? 'Dhorkame' : 'Suspended'}: ${memberHealth.suspendedCount}`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] alf-text-muted font-mono-tabular">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      {lang === 'om' ? 'Sochii Irra (Guutuu)' : 'Active & Current'}: {paidActiveCount}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {lang === 'om' ? 'Eegaa Jiran' : 'Pending'}: {memberHealth.pendingCount}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {lang === 'om' ? 'Dhorkame' : 'Suspended'}: {memberHealth.suspendedCount}
                    </span>
                  </div>
                  <span>
                    {memberHealth.activeRatePct}% {lang === 'om' ? 'sochii irra' : 'active ratio'}
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Interactive Monthly Contribution Trend & Income Growth Chart (Recharts) */}
      <MonthlyIncomeGrowthChart
        contributions={filteredContributions}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        currency={currency}
        lang={lang}
        annualTargetETB={addETB(
          ...filteredPledges
            .filter((p) => p.status === 'active')
            .map((p) => (p.monthlyAmountETB || 0) * 12)
        )}
        onSelectMonth={(mo) => setSelectedMonth(mo)}
      />

      {/* Dedicated 12-Month Collection Trends & Member Status Distributions (Recharts) */}
      <CollectionAndStatusTrendsChart
        members={filteredMembers}
        pledges={filteredPledges}
        pledgeHistory={filteredPledgeHistory}
        obligations={filteredObligations}
        contributions={filteredContributions}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        lang={lang}
        onNavigateTab={onNavigateTab}
      />

      {/* Selected Month Status & Channel Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div ref={monthStatusRef} className="alf-surface rounded-xl border p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold alf-text-primary">
              {selectedMonth} {selectedYear} — {t.labels.statusLabel}
            </h3>
            <PngExportButton
              targetRef={monthStatusRef}
              filename={`Al-Furqaan-Status-${selectedMonth}-${selectedYear}`}
              lang={lang}
              compact
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="alf-kpi-card-enter alf-kpi-delay-1 alf-kpi-glow alf-kpi-glow-emerald rounded-lg border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-3">
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                {t.obligationStatus.paid}
              </div>
              <div className="font-bold font-mono-tabular text-base text-emerald-800 dark:text-emerald-300 mt-0.5">
                <AnimatedCounter value={monthSummary.paidFullCount} />
              </div>
            </div>
            <div className="alf-kpi-card-enter alf-kpi-delay-2 alf-kpi-glow alf-kpi-glow-blue rounded-lg border border-blue-200/80 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/30 p-3">
              <div className="text-[11px] text-blue-700 dark:text-blue-400">
                {t.obligationStatus.partially_paid}
              </div>
              <div className="font-bold font-mono-tabular text-base text-blue-800 dark:text-blue-300 mt-0.5">
                <AnimatedCounter value={monthSummary.partiallyPaidCount} />
              </div>
            </div>
            <div className="alf-kpi-card-enter alf-kpi-delay-3 alf-kpi-glow alf-kpi-glow-amber rounded-lg border border-amber-200/80 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3">
              <div className="text-[11px] text-amber-800 dark:text-amber-300">
                {t.obligationStatus.pending_verification}
              </div>
              <div className="font-bold font-mono-tabular text-base text-amber-800 dark:text-amber-300 mt-0.5">
                <AnimatedCounter value={monthSummary.pendingVerificationCount} />
              </div>
            </div>
            <div className="alf-kpi-card-enter alf-kpi-delay-4 alf-kpi-glow alf-kpi-glow-rose rounded-lg border border-rose-200/80 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 p-3">
              <div className="text-[11px] text-rose-700 dark:text-rose-400">
                {t.obligationStatus.unpaid} / {t.obligationStatus.overdue}
              </div>
              <div className="font-bold font-mono-tabular text-base text-rose-800 dark:text-rose-300 mt-0.5">
                <AnimatedCounter value={monthSummary.unpaidCount} />
              </div>
            </div>
          </div>
        </div>

        <div ref={paymentMixRef} className="alf-surface rounded-xl border p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h4 className="text-sm font-bold alf-text-primary">
              {t.labels.paymentMix} ({selectedYear} E.C.)
            </h4>
            <PngExportButton
              targetRef={paymentMixRef}
              filename={`Al-Furqaan-Payment-Mix-${selectedYear}-EC`}
              lang={lang}
              compact
            />
          </div>
          {channelBreakdown.length === 0 ? (
            <div className="py-6 text-center text-xs alf-text-muted">
              {t.labels.emptyContributions}
            </div>
          ) : (
            <div className="space-y-2.5">
              {channelBreakdown.slice(0, 6).map((item) => {
                const isSelected = paymentMethodFilter === item.method;
                return (
                  <button
                    key={item.method}
                    type="button"
                    onClick={() =>
                      setPaymentMethodFilter((prev) => (prev === item.method ? 'all' : item.method))
                    }
                    className={`w-full text-left rounded-lg px-2 py-1.5 -mx-2 transition-colors space-y-1 cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/35 ring-1 ring-emerald-500/40'
                        : 'hover:alf-surface-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={
                          isSelected
                            ? 'font-bold alf-text-brand'
                            : 'alf-text-secondary font-medium'
                        }
                      >
                        {item.label}
                      </span>
                      <span className="font-mono-tabular font-semibold alf-text-primary">
                        {formatMoney(item.amount, currency)} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full alf-surface-muted overflow-hidden">
                      <div
                        className="h-full alf-btn-primary rounded-full transition-all duration-500"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Member Category Distribution Chart (Recharts Donut + Breakdown) */}
      <section ref={categoryChartRef} className="alf-surface rounded-xl border p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b alf-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg alf-badge-brand border flex items-center justify-center shrink-0">
              <PieChartIcon className="w-4 h-4 alf-text-brand" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold alf-text-primary truncate">
                {lang === 'om'
                  ? 'Qoodinsa Miseensotaa Akkaataa Hojiitiin'
                  : 'Member Distribution by Category'}
              </h3>
              <p className="text-[11px] font-mono-tabular alf-text-muted">
                {members.length} {lang === 'om' ? 'miseensota' : 'members'} ·{' '}
                {categoryChartData.length} {lang === 'om' ? 'ramaddii hojii' : 'categories'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PngExportButton
              targetRef={categoryChartRef}
              filename={`Al-Furqaan-Category-Distribution-${selectedYear}-EC`}
              lang={lang}
              compact
            />
            <button
              type="button"
              onClick={() => onNavigateTab('members')}
              className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
            >
              {lang === 'om' ? 'Miseensota ilaali →' : 'View directory →'}
            </button>
          </div>
        </div>

        {categoryChartData.length === 0 ? (
          <div className="py-10 text-center text-xs alf-text-muted">{t.labels.emptyMembers}</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5 relative w-full min-w-0 min-h-[240px]">
              <SafeChartContainer className="w-full" minHeight={240} aspect={1.65} maxHeight={260}>
                <PieChart>
                  <Pie
                    data={categoryChartData}
                    dataKey="count"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={86}
                    paddingAngle={2}
                    strokeWidth={0}
                    labelLine={false}
                    label={({
                      cx,
                      cy,
                      midAngle,
                      innerRadius,
                      outerRadius,
                      payload,
                    }: {
                      cx?: number;
                      cy?: number;
                      midAngle?: number;
                      innerRadius?: number;
                      outerRadius?: number;
                      payload?: { sharePct?: number };
                    }) => {
                      const pct = payload?.sharePct ?? 0;
                      if (
                        pct < 7 ||
                        cx == null ||
                        cy == null ||
                        midAngle == null ||
                        innerRadius == null ||
                        outerRadius == null
                      ) {
                        return null;
                      }
                      const rad = Math.PI / 180;
                      const r = innerRadius + (outerRadius - innerRadius) * 0.52;
                      const x = cx + r * Math.cos(-midAngle * rad);
                      const y = cy + r * Math.sin(-midAngle * rad);
                      return (
                        <text
                          x={x}
                          y={y}
                          fill="#FFFFFF"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={10}
                          fontWeight={800}
                        >
                          {Math.round(pct)}%
                        </text>
                      );
                    }}
                  >
                    {categoryChartData.map((entry) => (
                      <Cell key={entry.category} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(
                      value: unknown,
                      _name: unknown,
                      item: { payload?: (typeof categoryChartData)[number] }
                    ) => {
                      const row = item?.payload;
                      return [
                        `${Number(value || 0)} (${row?.sharePct ?? 0}%) · ${formatMoney(
                          row?.totalMonthlyPledgeETB ?? 0,
                          currency
                        )}`,
                        row?.label || '',
                      ];
                    }}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid var(--alf-border-strong)',
                      backgroundColor: 'var(--alf-surface)',
                      color: 'var(--alf-text-primary)',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </SafeChartContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <div className="text-2xl font-bold font-mono-tabular alf-text-brand leading-none">
                  <AnimatedCounter value={members.length} />
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wider alf-text-muted mt-1">
                  {lang === 'om' ? 'Waliigala' : 'Total'}
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 divide-y alf-border">
              {categoryChartData.map((item) => {
                const isSelected = categoryFilter === item.category;
                return (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() =>
                      setCategoryFilter((prev) => (prev === item.category ? 'all' : item.category))
                    }
                    className={`w-full text-left py-2.5 px-2 -mx-2 rounded-lg transition-colors space-y-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/35 ring-1 ring-emerald-500/40'
                        : 'hover:alf-surface-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            isSelected ? 'font-bold alf-text-brand' : 'font-semibold alf-text-primary'
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="text-[11px] font-mono-tabular alf-text-muted whitespace-nowrap">
                          · {item.activeCount}/{item.count} {lang === 'om' ? 'sochii' : 'active'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono-tabular">
                        <span className="text-[11px] alf-text-muted">
                          {formatMoney(item.totalMonthlyPledgeETB, currency)}
                        </span>
                        <span className="font-bold alf-text-primary min-w-[3.5rem] text-right">
                          {item.count} ({item.sharePct}%)
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full alf-surface-muted overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(item.sharePct, 2)}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Lower 4 Live Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Recent Payments */}
        <div ref={recentContribsRef} className="alf-surface rounded-xl border overflow-hidden">
          <div className="px-5 py-3.5 border-b alf-border flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold alf-text-primary truncate">{t.labels.recentContributions}</h3>
            <div className="flex items-center gap-2 shrink-0">
              <PngExportButton
                targetRef={recentContribsRef}
                filename={`Al-Furqaan-Recent-Payments-${selectedMonth}-${selectedYear}`}
                lang={lang}
                compact
              />
              <button
                type="button"
                onClick={() => onNavigateTab('contributions')}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Hunda ilaali →' : 'View all →'}
              </button>
            </div>
          </div>
          {recentContributions.length === 0 ? (
            <div className="p-6 text-center text-xs alf-text-muted">
              {t.labels.emptyContributions}
            </div>
          ) : (
            <div className="divide-y alf-border text-xs">
              {recentContributions.map((c) => (
                <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold alf-text-primary truncate">{c.memberName}</div>
                    <div className="text-[11px] font-mono-tabular alf-text-muted">
                      {c.receiptNumber} · {c.ethiopianMonth} {c.ethiopianYear}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-tabular font-bold alf-text-primary">
                      {formatMoney(c.amountETB, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void downloadReceiptPDF(c, centerSettings, lang)}
                      className="p-1.5 rounded border alf-border alf-text-brand hover:bg-slate-50 dark:hover:bg-emerald-950/40"
                      title={t.actions.downloadReceipt}
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 2. Members with Outstanding Balances */}
        <div ref={outstandingRef} className="alf-surface rounded-xl border overflow-hidden">
          <div className="px-5 py-3.5 border-b alf-border flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold alf-text-primary truncate">
              {lang === 'om'
                ? `Haftee Ji'aa (${selectedMonth})`
                : `Outstanding Balances (${selectedMonth})`}
            </h3>
            <div className="flex items-center gap-2 shrink-0">
              <PngExportButton
                targetRef={outstandingRef}
                filename={`Al-Furqaan-Outstanding-Balances-${selectedMonth}-${selectedYear}`}
                lang={lang}
                compact
              />
              <button
                type="button"
                onClick={() => onNavigateTab('collections')}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Sassaabbii ilaali →' : 'Open collections →'}
              </button>
            </div>
          </div>
          {outstandingMembers.length === 0 ? (
            <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400">
              {t.labels.allCaughtUp}
            </div>
          ) : (
            <div className="divide-y alf-border text-xs">
              {outstandingMembers.map((row) => (
                <div
                  key={row.obligationKey}
                  className="px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold alf-text-primary truncate">
                      {row.member.fullName}
                    </div>
                    <div className="text-[11px] font-mono-tabular alf-text-muted">
                      {row.member.memberId} · {t.obligationStatus[row.status]}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-tabular font-bold text-rose-600 dark:text-rose-400">
                      {formatMoney(row.remainingAmountETB, currency)}
                    </div>
                    <div className="text-[10px] font-mono-tabular alf-text-muted">
                      / {formatMoney(row.expectedAmountETB, currency)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3. Latest Member Registrations */}
        <div ref={latestMembersRef} className="alf-surface rounded-xl border overflow-hidden">
          <div className="px-5 py-3.5 border-b alf-border flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold alf-text-primary truncate">
              {lang === 'om' ? 'Galmee Miseensota Haaraa' : 'Latest Member Registrations'}
            </h3>
            <div className="flex items-center gap-2 shrink-0">
              <PngExportButton
                targetRef={latestMembersRef}
                filename={`Al-Furqaan-Latest-Members-${selectedYear}-EC`}
                lang={lang}
                compact
              />
              <button
                type="button"
                onClick={() => onNavigateTab('members')}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Miseensota →' : 'Directory →'}
              </button>
            </div>
          </div>
          {latestMembers.length === 0 ? (
            <div className="p-6 text-center text-xs alf-text-muted">{t.labels.emptyMembers}</div>
          ) : (
            <div className="divide-y alf-border text-xs">
              {latestMembers.map((m) => (
                <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold alf-text-primary truncate">{m.fullName}</div>
                    <div className="text-[11px] font-mono-tabular alf-text-muted">
                      {m.memberId} · {m.phoneNumber}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono-tabular font-bold alf-text-primary">
                    {formatMoney(m.monthlyPledgeETB, currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. Recent Pledge Registrations */}
        <div ref={recentPledgesRef} className="alf-surface rounded-xl border overflow-hidden">
          <div className="px-5 py-3.5 border-b alf-border flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold alf-text-primary truncate">
              {lang === 'om' ? "Raawwii Waadaa Ji'aa Dhiyoo" : 'Recent Pledge Registrations'}
            </h3>
            <div className="flex items-center gap-2 shrink-0">
              <PngExportButton
                targetRef={recentPledgesRef}
                filename={`Al-Furqaan-Recent-Pledges-${selectedYear}-EC`}
                lang={lang}
                compact
              />
              <button
                type="button"
                onClick={() => onNavigateTab('pledges')}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Waadaa →' : 'Pledges →'}
              </button>
            </div>
          </div>
          {recentPledges.length === 0 ? (
            <div className="p-6 text-center text-xs alf-text-muted">{t.pledges.emptyTitle}</div>
          ) : (
            <div className="divide-y alf-border text-xs">
              {recentPledges.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold alf-text-primary truncate">{p.memberName}</div>
                    <div className="text-[11px] font-mono-tabular alf-text-muted">
                      {p.pledgeReference} · {p.startMonth} {p.startYear}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-tabular font-bold alf-text-brand">
                      {formatMoney(p.monthlyAmountETB, currency)}
                    </div>
                    <div className="text-[10px] alf-text-muted">{t.pledgeStatus[p.status]}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Daily Qur'an Hifz Session QR Attendance Log (Firestore-synced, staff-only) */}
      {canViewAttendance && (
        <DashboardHifzAttendanceCard
          members={members}
          currentUserUid={currentUserUid}
          currentUserName={currentUserName}
          canRecord={canManageFinance}
          canDelete={canDeleteAttendance}
          lang={lang}
          onInspectToken={onInspectVerifyToken}
        />
      )}
    </div>
  );
};
