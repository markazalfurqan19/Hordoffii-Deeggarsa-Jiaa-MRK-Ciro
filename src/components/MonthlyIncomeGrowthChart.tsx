import React, { useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, Minus, TrendingUp } from 'lucide-react';
import {
  Contribution,
  ETHIOPIAN_MONTHS,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { addETB } from '../utils/financeEngine';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { formatCompactChartValue } from '../utils/chartFormatters';

type GrowthChartMode = 'combined' | 'monthly' | 'cumulative';

interface MonthlyIncomeGrowthPoint {
  month: string;
  shortMonth: string;
  fullMonth: string;
  verifiedIncome: number;
  pendingIncome: number;
  totalIncome: number;
  cumulativeVerified: number;
  momDeltaPct: number | null;
  txCount: number;
  isSelected: boolean;
  isDeadlinePending: boolean;
}

interface MonthlyIncomeGrowthChartProps {
  contributions: Contribution[];
  selectedYear: number;
  selectedMonth: string;
  currency: DisplayCurrency;
  lang: Language;
  annualTargetETB?: number;
  onSelectMonth?: (month: string) => void;
}

export const MonthlyIncomeGrowthChart: React.FC<MonthlyIncomeGrowthChartProps> = ({
  contributions,
  selectedYear,
  selectedMonth,
  currency,
  lang,
  annualTargetETB = 0,
  onSelectMonth,
}) => {
  const [mode, setMode] = useState<GrowthChartMode>('combined');
  const cardRef = useRef<HTMLElement | null>(null);

  const {
    points,
    annualVerifiedETB,
    annualPendingETB,
    activeMonthsCount,
    avgMonthlyETB,
    peakPoint,
    latestMomPct,
    momMonthLabel,
    momPrevMonthLabel,
  } = useMemo(() => {
    const nowEth = getCurrentEthiopianDate();
    const currentEthIdx = Math.max(0, nowEth.monthNumber - 1);
    const selectedIdxRaw = (ETHIOPIAN_MONTHS as readonly string[]).indexOf(selectedMonth);
    const selectedIdx = selectedIdxRaw >= 0 ? selectedIdxRaw : currentEthIdx;
    const isCurrentMonthOpen = nowEth.day <= 20;

    // Compare the latest closed month (whose deadline has passed) instead of an ongoing month
    // whose deadline is still pending — e.g. while in Muddee, compare Sadaasa vs Onkololeessa.
    const shouldStepBackFromOpenMonth =
      selectedYear === nowEth.year &&
      selectedIdx >= currentEthIdx &&
      isCurrentMonthOpen &&
      currentEthIdx > 0;
    const comparisonIdx = shouldStepBackFromOpenMonth
      ? currentEthIdx - 1
      : selectedIdx;
    const comparisonMonth = ETHIOPIAN_MONTHS[comparisonIdx];
    const comparisonPrevMonth =
      comparisonIdx > 0 ? ETHIOPIAN_MONTHS[comparisonIdx - 1] : null;
    const yearContribs = contributions.filter(
      (c) => c.ethiopianYear === selectedYear && c.status !== 'voided'
    );

    const monthBuckets = new Map<
      string,
      { verified: number; pending: number; txCount: number }
    >();
    ETHIOPIAN_MONTHS.forEach((m) => {
      monthBuckets.set(m, { verified: 0, pending: 0, txCount: 0 });
    });

    yearContribs.forEach((c) => {
      const key = monthBuckets.has(c.ethiopianMonth)
        ? c.ethiopianMonth
        : c.ethiopianMonth;
      const current = monthBuckets.get(key) || {
        verified: 0,
        pending: 0,
        txCount: 0,
      };
      if (c.status === 'verified' || c.status === 'completed') {
        current.verified = addETB(current.verified, c.amountETB);
      } else if (c.status === 'pending') {
        current.pending = addETB(current.pending, c.amountETB);
      }
      current.txCount += 1;
      monthBuckets.set(key, current);
    });

    let runningCumulative = 0;
    let prevVerified = 0;
    let totalVerified = 0;
    let totalPending = 0;
    let nonZeroMonths = 0;
    let best: MonthlyIncomeGrowthPoint | null = null;

    const list: MonthlyIncomeGrowthPoint[] = ETHIOPIAN_MONTHS.map((m, idx) => {
      const bucket = monthBuckets.get(m) || { verified: 0, pending: 0, txCount: 0 };
      runningCumulative = addETB(runningCumulative, bucket.verified);
      totalVerified = addETB(totalVerified, bucket.verified);
      totalPending = addETB(totalPending, bucket.pending);

      if (bucket.verified > 0) nonZeroMonths += 1;

      const momDeltaPct =
        idx > 0 && prevVerified > 0
          ? Math.round(((bucket.verified - prevVerified) / prevVerified) * 1000) / 10
          : null;
      prevVerified = bucket.verified;

      const pt: MonthlyIncomeGrowthPoint = {
        month: m,
        shortMonth: m.slice(0, 4),
        fullMonth: `${m} ${selectedYear} E.C.`,
        verifiedIncome: bucket.verified,
        pendingIncome: bucket.pending,
        totalIncome: addETB(bucket.verified, bucket.pending),
        cumulativeVerified: runningCumulative,
        momDeltaPct,
        txCount: bucket.txCount,
        isSelected: m === selectedMonth,
        isDeadlinePending:
          selectedYear === nowEth.year &&
          idx === currentEthIdx &&
          isCurrentMonthOpen,
      };

      if (bucket.verified > 0 && (!best || bucket.verified > best.verifiedIncome)) {
        best = pt;
      }

      return pt;
    });

    const comparisonPoint = list[comparisonIdx];
    const momPct = comparisonPoint?.momDeltaPct ?? null;

    return {
      points: list,
      annualVerifiedETB: totalVerified,
      annualPendingETB: totalPending,
      activeMonthsCount: nonZeroMonths,
      avgMonthlyETB: nonZeroMonths > 0 ? totalVerified / nonZeroMonths : 0,
      peakPoint: best as MonthlyIncomeGrowthPoint | null,
      latestMomPct: momPct,
      momMonthLabel: comparisonMonth,
      momPrevMonthLabel: comparisonPrevMonth,
    };
  }, [contributions, selectedYear, selectedMonth]);

  const verifiedLabel =
    lang === 'om' ? "Galii Mirkanaa'e" : 'Verified Income';
  const pendingLabel =
    lang === 'om' ? 'Mirkaneessa Eega' : 'Pending Review';
  const cumulativeLabel =
    lang === 'om' ? 'Guddina Walii-galaa' : 'Cumulative Growth';

  const modeButtons: Array<{ id: GrowthChartMode; label: string }> = [
    { id: 'combined', label: lang === 'om' ? 'Lamaanuu' : 'Combined' },
    { id: 'monthly', label: lang === 'om' ? "Ji'aan" : 'Monthly' },
    { id: 'cumulative', label: lang === 'om' ? 'Waliigala' : 'Cumulative' },
  ];

  const renderTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: MonthlyIncomeGrowthPoint }>;
  }) => {
    if (!active || !payload?.length || !payload[0]?.payload) return null;
    const pt = payload[0].payload;
    return (
      <div
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-lg px-3.5 py-2.5 text-xs space-y-1.5 min-w-[205px]"
      >
        <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100 dark:border-slate-800">
          <span className="font-extrabold text-[#071B3D] dark:text-white">
            {pt.fullMonth}
            {pt.isDeadlinePending && (
              <span className="ml-1.5 text-[9.5px] font-semibold text-amber-700 dark:text-amber-400">
                ({lang === 'om' ? 'yeroon hin geenye' : 'in progress'})
              </span>
            )}
          </span>
          <span className="font-mono-tabular text-[10.5px] font-semibold text-slate-500">
            {pt.txCount} {lang === 'om' ? 'kaffaltii' : 'tx'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
            {verifiedLabel}
          </span>
          <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
            {formatMoney(pt.verifiedIncome, currency)}
          </span>
        </div>
        {pt.pendingIncome > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
              {pendingLabel}
            </span>
            <span className="font-mono-tabular font-semibold text-amber-700 dark:text-amber-400">
              {formatMoney(pt.pendingIncome, currency)}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#C6A15B] inline-block" />
            {cumulativeLabel}
          </span>
          <span className="font-mono-tabular font-extrabold text-[#071B3D] dark:text-[#FACC15]">
            {formatMoney(pt.cumulativeVerified, currency)}
          </span>
        </div>
        {pt.momDeltaPct !== null && (
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="text-slate-500">
              {lang === 'om' ? "Garaagarummaa Ji'aa" : 'MoM Change'}
            </span>
            <span
              className={`font-mono-tabular font-bold ${
                pt.momDeltaPct > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : pt.momDeltaPct < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500'
              }`}
            >
              {pt.momDeltaPct > 0 ? '+' : ''}
              {pt.momDeltaPct}%
            </span>
          </div>
        )}
      </div>
    );
  };

  const handleBarOrPointClick = (monthName?: string) => {
    if (monthName && onSelectMonth) {
      onSelectMonth(monthName);
    }
  };

  return (
    <section ref={cardRef} className="alf-surface rounded-xl border p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b alf-border">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg alf-badge-brand border flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4 alf-text-brand" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold alf-text-primary truncate">
              {lang === 'om'
                ? `Guddina Galii Buusii Ji'aa · Bara ${selectedYear} E.C.`
                : `Monthly Contribution Income Growth · ${selectedYear} E.C.`}
            </h3>
            <p className="text-[11px] alf-text-muted truncate">
              {lang === 'om'
                ? "Buusii ji'a ji'aan sassaabame fi guddina walii-galaa waggaa — ji'a filachuuf cuqaasi"
                : 'Track monthly verified income and cumulative growth across the Ethiopian year — click any month to focus'}
            </p>
          </div>
        </div>

        {/* Interactive Mode Switcher + PNG Export */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-lg border alf-border alf-surface-muted p-0.5 shrink-0">
            {modeButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setMode(btn.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === btn.id
                    ? 'bg-[#071B3D] text-[#FACC15] shadow-xs'
                    : 'alf-text-secondary hover:alf-text-primary'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Guddina-Galii-${selectedYear}-EC`}
            lang={lang}
          />
        </div>
      </div>

      {/* Compact Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border alf-border alf-surface-muted px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold alf-text-muted">
            {lang === 'om' ? `Galii Waggaa (${selectedYear})` : `YTD Income (${selectedYear})`}
          </div>
          <div className="mt-0.5 text-sm font-black font-mono-tabular text-emerald-700 dark:text-emerald-400">
            {formatMoney(annualVerifiedETB, currency)}
          </div>
          {annualPendingETB > 0 && (
            <div className="text-[10px] font-mono-tabular text-amber-700 dark:text-amber-400">
              +{formatMoney(annualPendingETB, currency)} {lang === 'om' ? 'eegaa jira' : 'pending'}
            </div>
          )}
        </div>

        <div className="rounded-lg border alf-border alf-surface-muted px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold alf-text-muted">
            {lang === 'om' ? "Giddu-galeessa Ji'aa" : 'Monthly Average'}
          </div>
          <div className="mt-0.5 text-sm font-black font-mono-tabular alf-text-primary">
            {formatMoney(avgMonthlyETB, currency)}
          </div>
          <div className="text-[10px] font-mono-tabular alf-text-muted">
            {activeMonthsCount} / 12 {lang === 'om' ? "ji'oota socho'an" : 'active months'}
          </div>
        </div>

        <div className="rounded-lg border alf-border alf-surface-muted px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold alf-text-muted">
            {lang === 'om' ? "Ji'a Ol-ka'aa" : 'Peak Month'}
          </div>
          <div className="mt-0.5 text-sm font-black font-mono-tabular text-[#071B3D] dark:text-[#FACC15] truncate">
            {peakPoint ? formatMoney(peakPoint.verifiedIncome, currency) : '—'}
          </div>
          <div className="text-[10px] alf-text-muted truncate">
            {peakPoint ? peakPoint.month : lang === 'om' ? 'Hin galmoofne' : 'No data yet'}
          </div>
        </div>

        <div className="rounded-lg border alf-border alf-surface-muted px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold alf-text-muted">
            {lang === 'om' ? `Guddina (${momMonthLabel})` : `MoM (${momMonthLabel})`}
          </div>
          <div
            className={`mt-0.5 text-sm font-black font-mono-tabular inline-flex items-center gap-1 ${
              latestMomPct === null || latestMomPct === 0
                ? 'alf-text-muted'
                : latestMomPct > 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {latestMomPct !== null && latestMomPct > 0 ? (
              <ArrowUpRight className="w-4 h-4" />
            ) : latestMomPct !== null && latestMomPct < 0 ? (
              <ArrowDownRight className="w-4 h-4" />
            ) : (
              <Minus className="w-3.5 h-3.5" />
            )}
            <span>
              {latestMomPct === null
                ? '—'
                : `${latestMomPct > 0 ? '+' : ''}${latestMomPct}%`}
            </span>
          </div>
          <div className="text-[10px] alf-text-muted">
            {momPrevMonthLabel
              ? lang === 'om'
                ? `${momPrevMonthLabel} waliin`
                : `vs ${momPrevMonthLabel}`
              : lang === 'om'
                ? "ji'a duraa waliin"
                : 'vs previous month'}
          </div>
        </div>
      </div>

      {/* Interactive Recharts Chart */}
      <SafeChartContainer className="w-full" minHeight={288} aspect={3.0} maxHeight={340}>
        {mode === 'cumulative' ? (
          <AreaChart
            data={points}
            margin={{ top: 22, right: 16, left: 4, bottom: 4 }}
            onClick={(state) => {
              const label = state?.activeLabel;
              const match = points.find((p) => p.shortMonth === label);
              if (match) handleBarOrPointClick(match.month);
            }}
          >
            <defs>
              <linearGradient id="alfCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#059669" stopOpacity={0.34} />
                <stop offset="95%" stopColor="#059669" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.22} vertical={false} />
            <XAxis
              dataKey="shortMonth"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
              width={62}
            />
            <Tooltip content={renderTooltip} />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
            {annualTargetETB > 0 && (
              <ReferenceLine
                y={annualTargetETB}
                stroke="#C6A15B"
                strokeDasharray="6 4"
                strokeWidth={1.8}
                label={{
                  value: lang === 'om' ? 'Galma Waggaa' : 'Annual Target',
                  position: 'insideTopRight',
                  fill: '#92400E',
                  fontSize: 10,
                }}
              />
            )}
            <Area
              type="monotone"
              dataKey="cumulativeVerified"
              name={cumulativeLabel}
              stroke="#059669"
              strokeWidth={2.75}
              fill="url(#alfCumulativeFill)"
              dot={{ r: 3.5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: '#071B3D', stroke: '#D4AF37', strokeWidth: 2 }}
            >
              <LabelList
                dataKey="cumulativeVerified"
                position="top"
                offset={8}
                formatter={(v: unknown) => {
                  const num = Number(v);
                  if (!Number.isFinite(num) || num <= 0) return '';
                  if (annualTargetETB > 0) {
                    return `${Math.round((num / annualTargetETB) * 100)}%`;
                  }
                  return formatCompactChartValue(num);
                }}
                style={{ fontSize: 10, fontWeight: 700, fill: '#047857' }}
              />
            </Area>
          </AreaChart>
        ) : (
          <ComposedChart
            data={points}
            margin={{ top: 22, right: 16, left: 4, bottom: 4 }}
            onClick={(state) => {
              const label = state?.activeLabel;
              const match = points.find((p) => p.shortMonth === label);
              if (match) handleBarOrPointClick(match.month);
            }}
          >
            <defs>
              <linearGradient id="alfGrowthArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#C6A15B" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#C6A15B" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.22} vertical={false} />
            <XAxis
              dataKey="shortMonth"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="monthly"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
              width={62}
            />
            {mode === 'combined' && (
              <YAxis
                yAxisId="cumulative"
                orientation="right"
                tick={{ fontSize: 10.5, fill: '#92400E' }}
                axisLine={false}
                tickLine={false}
                width={62}
              />
            )}
            <Tooltip content={renderTooltip} />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
            <Bar
              yAxisId="monthly"
              dataKey="verifiedIncome"
              name={verifiedLabel}
              radius={[5, 5, 0, 0]}
              maxBarSize={28}
              cursor={onSelectMonth ? 'pointer' : 'default'}
            >
              {points.map((pt) => (
                <Cell
                  key={pt.month}
                  fill={pt.isSelected ? '#071B3D' : '#059669'}
                  fillOpacity={pt.isSelected ? 0.96 : 0.85}
                />
              ))}
              <LabelList
                dataKey="verifiedIncome"
                position="top"
                offset={5}
                formatter={formatCompactChartValue}
                style={{ fontSize: 9.5, fontWeight: 700, fill: '#065F46' }}
              />
            </Bar>
            <Bar
              yAxisId="monthly"
              dataKey="pendingIncome"
              name={pendingLabel}
              fill="#D99A27"
              radius={[4, 4, 0, 0]}
              maxBarSize={18}
            />
            {mode === 'combined' ? (
              <Area
                yAxisId="cumulative"
                type="monotone"
                dataKey="cumulativeVerified"
                name={cumulativeLabel}
                stroke="#C6A15B"
                strokeWidth={2.5}
                fill="url(#alfGrowthArea)"
                dot={{ r: 3.5, fill: '#C6A15B', stroke: '#ffffff', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#071B3D', stroke: '#FACC15', strokeWidth: 2 }}
              >
                <LabelList
                  dataKey="cumulativeVerified"
                  position="top"
                  offset={8}
                  formatter={(v: unknown) => {
                    const num = Number(v);
                    if (!Number.isFinite(num) || num <= 0) return '';
                    return annualTargetETB > 0
                      ? `${Math.round((num / annualTargetETB) * 100)}%`
                      : formatCompactChartValue(num);
                  }}
                  style={{ fontSize: 9.5, fontWeight: 700, fill: '#92400E' }}
                />
              </Area>
            ) : (
              <Line
                yAxisId="monthly"
                type="monotone"
                dataKey="verifiedIncome"
                name={lang === 'om' ? 'Sarara Guddinaa' : 'Trend Line'}
                stroke="#071B3D"
                strokeWidth={2.2}
                dot={{ r: 3, fill: '#071B3D', stroke: '#FACC15', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#C6A15B', stroke: '#071B3D', strokeWidth: 2 }}
              />
            )}
          </ComposedChart>
        )}
      </SafeChartContainer>
    </section>
  );
};
