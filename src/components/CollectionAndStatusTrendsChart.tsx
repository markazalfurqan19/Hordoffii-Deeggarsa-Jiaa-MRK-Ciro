import React, { useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { formatChartPercent, formatCompactChartValue } from '../utils/chartFormatters';
import { BarChart3, Minus, TrendingDown, TrendingUp, Users } from 'lucide-react';
import {
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  addETB,
  computeMemberHealthSummary,
  computeMonthlyCollectionSummary,
  computeRolling12MonthPerformance,
  computeYear12MonthPerformance,
  subtractETB,
} from '../utils/financeEngine';

interface CollectionAndStatusTrendsChartProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  selectedYear: number;
  selectedMonth: string;
  lang: Language;
  onNavigateTab?: (tab: 'members' | 'collections' | 'contributions') => void;
}

export const CollectionAndStatusTrendsChart: React.FC<
  CollectionAndStatusTrendsChartProps
> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  selectedYear,
  selectedMonth,
  lang,
  onNavigateTab,
}) => {
  const t = TRANSLATIONS[lang];
  const dc = t.dashboardCharts;
  const currentEth = getCurrentEthiopianDate();

  // Default to Ethiopian calendar year order (Fulbaana -> Hagayya) so months appear strictly sequentially
  const [periodMode, setPeriodMode] = useState<'rolling' | 'year'>('year');

  const series = useMemo(
    () =>
      periodMode === 'rolling'
        ? computeRolling12MonthPerformance({
            members,
            pledges,
            pledgeHistory,
            obligations,
            contributions,
            endYear: selectedYear,
            endMonth: selectedMonth,
            nowEth: currentEth,
          })
        : computeYear12MonthPerformance({
            members,
            pledges,
            pledgeHistory,
            obligations,
            contributions,
            ethiopianYear: selectedYear,
            nowEth: currentEth,
          }),
    [
      periodMode,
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

  const selectedMonthSummary = useMemo(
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

  const memberHealth = useMemo(
    () =>
      computeMemberHealthSummary({
        members,
        monthSummary: selectedMonthSummary,
        contributions,
      }),
    [members, selectedMonthSummary, contributions]
  );

  const summaryStats = useMemo(() => {
    const totalExpected = addETB(...series.map((p) => p.expectedETB));
    const totalCollected = addETB(...series.map((p) => p.collectedETB));
    const totalPending = addETB(...series.map((p) => p.pendingETB));
    const overallRatePct =
      totalExpected > 0
        ? Math.min(100, Math.round((totalCollected / totalExpected) * 1000) / 10)
        : 0;
    const varianceETB = subtractETB(totalCollected, totalExpected);

    let recentSlice = series.slice(9, 12);
    let priorSlice = series.slice(6, 9);

    if (periodMode === 'year') {
      const endIdx =
        selectedYear === currentEth.year
          ? Math.max(0, (ETHIOPIAN_MONTHS as readonly string[]).indexOf(currentEth.month))
          : 11;
      if (endIdx >= 3) {
        recentSlice = series.slice(endIdx - 2, endIdx + 1);
        priorSlice = series.slice(Math.max(0, endIdx - 5), endIdx - 2);
      } else if (endIdx >= 1) {
        recentSlice = series.slice(endIdx, endIdx + 1);
        priorSlice = series.slice(endIdx - 1, endIdx);
      } else {
        recentSlice = series.slice(0, 1);
        priorSlice = [];
      }
    }

    const recentExp = addETB(...recentSlice.map((m) => m.expectedETB));
    const recentCol = addETB(...recentSlice.map((m) => m.collectedETB));
    const priorExp = addETB(...priorSlice.map((m) => m.expectedETB));
    const priorCol = addETB(...priorSlice.map((m) => m.collectedETB));
    const recentRate = recentExp > 0 ? (recentCol / recentExp) * 100 : 0;
    const priorRate = priorExp > 0 ? (priorCol / priorExp) * 100 : 0;
    const trendDeltaPct =
      priorSlice.length > 0 && priorExp > 0
        ? Math.round((recentRate - priorRate) * 10) / 10
        : 0;

    const firstPeriod = series[0]?.fullLabel || '';
    const lastPeriod = series[series.length - 1]?.fullLabel || '';

    return {
      totalExpected,
      totalCollected,
      totalPending,
      overallRatePct,
      varianceETB,
      trendDeltaPct,
      spanLabel: firstPeriod && lastPeriod ? `${firstPeriod} – ${lastPeriod}` : '',
    };
  }, [series, periodMode, selectedYear, currentEth.year, currentEth.month]);

  const standingDonutData = useMemo(() => {
    const activePaidUp = Math.max(0, memberHealth.activeCount - memberHealth.pendingCount);
    const total = Math.max(1, memberHealth.totalMembers);
    return [
      {
        key: 'active_paid',
        name: dc.activePaidUp,
        value: activePaidUp,
        pct: Math.round((activePaidUp / total) * 1000) / 10,
        color: '#16865B',
      },
      {
        key: 'pending',
        name: dc.pendingVerify,
        value: memberHealth.pendingCount,
        pct: Math.round((memberHealth.pendingCount / total) * 1000) / 10,
        color: '#D99A27',
      },
      {
        key: 'suspended',
        name: dc.suspendedInactive,
        value: memberHealth.suspendedCount,
        pct: Math.round((memberHealth.suspendedCount / total) * 1000) / 10,
        color: '#D64545',
      },
    ].filter((d) => d.value > 0);
  }, [memberHealth, dc]);

  const sectionRef = useRef<HTMLElement | null>(null);
  const collectionChartRef = useRef<HTMLDivElement | null>(null);
  const statusChartRef = useRef<HTMLDivElement | null>(null);
  const standingChartRef = useRef<HTMLDivElement | null>(null);

  return (
    <section ref={sectionRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-6">
      {/* Component Header + Window Mode Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-[#1E293B]">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#203B5B]/10 dark:bg-[#203B5B] flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4 text-[#203B5B] dark:text-[#E7D5AC]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {dc.title}
            </h3>
            <p className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 mt-0.5">
              {summaryStats.spanLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-100/80 dark:bg-[#0B1120] p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label={dc.title}
          >
            <button
              type="button"
              onClick={() => setPeriodMode('year')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                periodMode === 'year'
                  ? 'bg-[#203B5B] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {selectedYear} E.C.
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('rolling')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                periodMode === 'rolling'
                  ? 'bg-[#203B5B] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {dc.rolling12Btn}
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold font-mono-tabular whitespace-nowrap shrink-0">
            {summaryStats.trendDeltaPct > 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : summaryStats.trendDeltaPct < 0 ? (
              <TrendingDown className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            ) : (
              <Minus className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span
              className={
                summaryStats.trendDeltaPct > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : summaryStats.trendDeltaPct < 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-600 dark:text-slate-300'
              }
            >
              {summaryStats.trendDeltaPct > 0 ? '+' : ''}
              {summaryStats.trendDeltaPct}% {dc.trendDeltaLabel}
            </span>
          </div>
          <PngExportButton
            targetRef={sectionRef}
            filename={`Al-Furqaan-Collection-And-Status-${selectedYear}-EC`}
            lang={lang}
          />
        </div>
      </div>

      {/* Tabular Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="alf-kpi-glow alf-kpi-glow-brand rounded-lg border border-slate-200/80 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 px-3.5 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {dc.expectedLabel}
          </div>
          <div className="mt-0.5 font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
            {formatETB(summaryStats.totalExpected)}
          </div>
        </div>

        <div className="alf-kpi-glow alf-kpi-glow-emerald rounded-lg border border-emerald-200/80 dark:border-emerald-900/40 bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
            {dc.collectedLabel}
          </div>
          <div className="mt-0.5 font-bold font-mono-tabular text-emerald-700 dark:text-emerald-300 truncate">
            {formatETB(summaryStats.totalCollected)}
          </div>
        </div>

        <div className="alf-kpi-glow alf-kpi-glow-amber rounded-lg border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-amber-800 dark:text-amber-300 truncate">
            {dc.pendingLabel}
          </div>
          <div className="mt-0.5 font-bold font-mono-tabular text-amber-700 dark:text-amber-300 truncate">
            {formatETB(summaryStats.totalPending)}
          </div>
        </div>

        <div className="alf-kpi-glow alf-kpi-glow-gold rounded-lg border border-slate-200/80 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="truncate">{dc.avgCollectionRateLabel}</span>
            <span className="font-mono-tabular font-bold text-[#203B5B] dark:text-[#E7D5AC]">
              {summaryStats.overallRatePct}%
            </span>
          </div>
          <div
            className={`mt-0.5 font-bold font-mono-tabular truncate ${
              summaryStats.varianceETB >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {summaryStats.varianceETB > 0 ? '+' : ''}
            {formatETB(summaryStats.varianceETB)}
          </div>
        </div>
      </div>

      {/* Chart 1: 12-Month Collection Trends (ComposedChart) */}
      <div ref={collectionChartRef} className="space-y-2.5 rounded-lg p-1 -m-1">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {dc.collectionTrendsTitle}
          </h4>
          <div className="flex items-center gap-2 shrink-0">
            <PngExportButton
              targetRef={collectionChartRef}
              filename={`Al-Furqaan-Collection-Trends-${selectedYear}-EC`}
              lang={lang}
              compact
            />
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('collections')}
                className="text-[11px] font-semibold text-[#203B5B] dark:text-[#E7D5AC] hover:underline whitespace-nowrap"
              >
                {lang === 'om' ? 'Sassaabbii →' : 'Open collections →'}
              </button>
            )}
          </div>
        </div>

        <SafeChartContainer className="w-full" minHeight={288} aspect={3.0} maxHeight={340}>
            <ComposedChart
              data={series}
              margin={{ top: 8, right: 8, left: 0, bottom: 8 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#94a3b8"
                opacity={0.2}
                vertical={false}
              />
              <XAxis
                dataKey="shortLabel"
                interval={0}
                angle={-25}
                textAnchor="end"
                height={56}
                tick={{ fontSize: 10.5, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="amount"
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                width={58}
              />
              <YAxis
                yAxisId="rate"
                orientation="right"
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 10.5, fill: '#C6A15B' }}
                axisLine={false}
                tickLine={false}
                width={42}
              />
              <Tooltip
                formatter={(value: unknown, name: unknown) => {
                  if (name === 'collectionRatePct') {
                    return [`${Number(value || 0)}%`, dc.rateLabel];
                  }
                  const label =
                    name === 'expectedETB'
                      ? dc.expectedLabel
                      : name === 'collectedETB'
                      ? dc.collectedLabel
                      : dc.pendingLabel;
                  return [formatETB(Number(value || 0)), label];
                }}
                labelFormatter={(_, payload) =>
                  payload?.[0]?.payload?.fullLabel || ''
                }
                contentStyle={{
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12px',
                }}
              />
              <Legend
                formatter={(value) =>
                  value === 'expectedETB'
                    ? dc.expectedLabel
                    : value === 'collectedETB'
                    ? dc.collectedLabel
                    : value === 'pendingETB'
                    ? dc.pendingLabel
                    : dc.rateLabel
                }
              />
              <Bar
                yAxisId="amount"
                dataKey="expectedETB"
                fill="#203B5B"
                radius={[4, 4, 0, 0]}
                barSize={12}
              />
              <Bar
                yAxisId="amount"
                dataKey="collectedETB"
                fill="#16865B"
                radius={[4, 4, 0, 0]}
                barSize={12}
              >
                <LabelList
                  dataKey="collectedETB"
                  position="top"
                  offset={4}
                  formatter={formatCompactChartValue}
                  style={{ fontSize: 9, fontWeight: 700, fill: '#166534' }}
                />
              </Bar>
              <Bar
                yAxisId="amount"
                dataKey="pendingETB"
                fill="#D99A27"
                radius={[4, 4, 0, 0]}
                barSize={10}
              />
              <Line
                yAxisId="rate"
                type="monotone"
                dataKey="collectionRatePct"
                stroke="#C6A15B"
                strokeWidth={2.2}
                dot={{ r: 3, fill: '#C6A15B', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              >
                <LabelList
                  dataKey="collectionRatePct"
                  position="top"
                  offset={7}
                  formatter={formatChartPercent}
                  style={{ fontSize: 9.5, fontWeight: 700, fill: '#92400E' }}
                />
              </Line>
            </ComposedChart>
        </SafeChartContainer>
      </div>

      {/* Divider */}
      <div className="border-t border-slate-100 dark:border-[#1E293B]" />

      {/* Chart 2: 12-Month Member Status Distributions (Stacked Monthly BarChart + Current Standing Donut) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div ref={statusChartRef} className="lg:col-span-8 space-y-2.5 rounded-lg p-1 -m-1">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#203B5B] dark:text-[#C6A15B]" />
              <span>{dc.memberStatusTitle}</span>
            </h4>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                {memberHealth.totalMembers}{' '}
                {lang === 'om' ? 'miseensota' : 'members'}
              </span>
              <PngExportButton
                targetRef={statusChartRef}
                filename={`Al-Furqaan-Member-Status-Chart-${selectedYear}-EC`}
                lang={lang}
                compact
              />
            </div>
          </div>

          {members.length === 0 ? (
            <div className="h-60 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-[#1E293B] text-xs text-slate-500 dark:text-slate-400">
              {t.labels.emptyMembers}
            </div>
          ) : (
            <SafeChartContainer className="w-full" minHeight={256} aspect={2.4} maxHeight={300}>
                <BarChart
                  data={series}
                  margin={{ top: 8, right: 8, left: -12, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    opacity={0.2}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    interval={0}
                    angle={-25}
                    textAnchor="end"
                    height={54}
                    tick={{ fontSize: 10.5, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => {
                      const label =
                        name === 'paidFullCount'
                          ? dc.paidFull
                          : name === 'partiallyPaidCount'
                          ? dc.partialPaid
                          : name === 'pendingVerificationCount'
                          ? dc.pendingVerify
                          : dc.unpaidOverdue;
                      return [
                        `${Number(value || 0)} ${
                          lang === 'om' ? 'miseensa' : 'members'
                        }`,
                        label,
                      ];
                    }}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.fullLabel || ''
                    }
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    formatter={(value) =>
                      value === 'paidFullCount'
                        ? dc.paidFull
                        : value === 'partiallyPaidCount'
                        ? dc.partialPaid
                        : value === 'pendingVerificationCount'
                        ? dc.pendingVerify
                        : dc.unpaidOverdue
                    }
                  />
                  <Bar
                    dataKey="paidFullCount"
                    stackId="memberStatus"
                    fill="#16865B"
                    barSize={18}
                  />
                  <Bar
                    dataKey="partiallyPaidCount"
                    stackId="memberStatus"
                    fill="#3478B9"
                    barSize={18}
                  />
                  <Bar
                    dataKey="pendingVerificationCount"
                    stackId="memberStatus"
                    fill="#D99A27"
                    barSize={18}
                  />
                  <Bar
                    dataKey="unpaidCount"
                    stackId="memberStatus"
                    fill="#D64545"
                    radius={[4, 4, 0, 0]}
                    barSize={18}
                  >
                    <LabelList
                      dataKey="unpaidCount"
                      position="top"
                      offset={3}
                      formatter={(v: unknown) => {
                        const n = Number(v);
                        return Number.isFinite(n) && n > 0 ? String(n) : '';
                      }}
                      style={{ fontSize: 9.5, fontWeight: 700, fill: '#B91C1C' }}
                    />
                  </Bar>
                </BarChart>
            </SafeChartContainer>
          )}
        </div>

        {/* Standing Distribution Donut */}
        <div ref={standingChartRef} className="lg:col-span-4 space-y-3 lg:border-l lg:border-slate-100 lg:dark:border-[#1E293B] lg:pl-6 rounded-lg p-1 -m-1">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {dc.overallStandingTitle}
            </h4>
            <div className="flex items-center gap-2 shrink-0">
              <PngExportButton
                targetRef={standingChartRef}
                filename={`Al-Furqaan-Member-Standing-Donut-${selectedYear}-EC`}
                lang={lang}
                compact
              />
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('members')}
                  className="text-[11px] font-semibold text-[#203B5B] dark:text-[#E7D5AC] hover:underline whitespace-nowrap"
                >
                  {lang === 'om' ? 'Miseensota →' : 'Directory →'}
                </button>
              )}
            </div>
          </div>

          {standingDonutData.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              {t.labels.emptyMembers}
            </div>
          ) : (
            <>
              <div className="relative w-full min-w-0 min-h-[176px]">
                <SafeChartContainer className="w-full" minHeight={176} aspect={1.5} maxHeight={210}>
                  <PieChart>
                    <Pie
                      data={standingDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={68}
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
                        payload?: { pct?: number };
                      }) => {
                        const pct = payload?.pct ?? 0;
                        if (pct < 8 || cx == null || cy == null || midAngle == null || innerRadius == null || outerRadius == null) {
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
                            fontSize={9.5}
                            fontWeight={800}
                          >
                            {Math.round(pct)}%
                          </text>
                        );
                      }}
                    >
                      {standingDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(
                        value: unknown,
                        _name: unknown,
                        item: { payload?: (typeof standingDonutData)[number] }
                      ) => [
                        `${Number(value || 0)} (${item?.payload?.pct ?? 0}%)`,
                        item?.payload?.name || '',
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </SafeChartContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <div className="text-xl font-bold font-mono-tabular text-[#14243A] dark:text-white leading-none">
                    {memberHealth.totalMembers}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                    {lang === 'om' ? 'Waliigala' : 'Total'}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-[#1E293B] text-xs">
                {standingDonutData.map((row) => (
                  <div
                    key={row.key}
                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: row.color }}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {row.name}
                      </span>
                    </div>
                    <span className="font-mono-tabular font-bold text-slate-900 dark:text-white shrink-0">
                      {row.value} ({row.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
