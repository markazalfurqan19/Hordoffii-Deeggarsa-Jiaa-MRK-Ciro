import React, { useMemo, useRef } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { formatChartPercent, formatCompactChartValue } from '../utils/chartFormatters';
import { Target } from 'lucide-react';
import { formatETB } from '../types';
import { Language } from '../i18n';
import { MonthlyCollectionSummary, addETB, subtractETB } from '../utils/financeEngine';

interface MonthlyTargetProgressChartProps {
  periodRows: MonthlyCollectionSummary[];
  rangeLabel: string;
  lang: Language;
}

export const MonthlyTargetProgressChart: React.FC<MonthlyTargetProgressChartProps> = ({
  periodRows,
  rangeLabel,
  lang,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const targetLabel = lang === 'om' ? "Galma Ji'aa (Target)" : 'Monthly Target';
  const actualLabel = lang === 'om' ? 'Buusii Sassaabame (Actual)' : 'Actual Contributions';
  const rateLabel = lang === 'om' ? 'Raawwii (%)' : 'Achievement (%)';

  const { chartData, totalTarget, totalActual, overallPct, totalGap } = useMemo(() => {
    const multiYear = new Set(periodRows.map((r) => r.ethiopianYear)).size > 1;
    const rows = periodRows.map((row) => {
      const target = row.totalExpectedETB ?? 0;
      const actual = row.totalVerifiedCollectedETB ?? 0;
      const pct = target > 0 ? Math.min(100, Math.round((actual / target) * 1000) / 10) : 0;
      const rawPct = target > 0 ? Math.round((actual / target) * 1000) / 10 : 0;
      const gap = Math.max(0, subtractETB(target, actual));
      return {
        key: `${row.ethiopianYear}-${row.ethiopianMonth}`,
        label: multiYear
          ? `${row.ethiopianMonth.slice(0, 3)} '${String(row.ethiopianYear).slice(-2)}`
          : row.ethiopianMonth.slice(0, 4),
        fullLabel: `${row.ethiopianMonth} ${row.ethiopianYear} E.C.`,
        target,
        actual,
        gap,
        pct,
        rawPct,
      };
    });

    const sumTarget = addETB(...rows.map((r) => r.target));
    const sumActual = addETB(...rows.map((r) => r.actual));
    const pct = sumTarget > 0 ? Math.min(100, Math.round((sumActual / sumTarget) * 1000) / 10) : 0;
    const gap = Math.max(0, subtractETB(sumTarget, sumActual));

    return {
      chartData: rows,
      totalTarget: sumTarget,
      totalActual: sumActual,
      overallPct: pct,
      totalGap: gap,
    };
  }, [periodRows]);

  const progressTone = (pct: number) =>
    pct >= 90
      ? 'bg-emerald-600 dark:bg-emerald-500'
      : pct >= 60
      ? 'bg-[#C6A15B]'
      : pct >= 30
      ? 'bg-blue-600 dark:bg-blue-500'
      : 'bg-rose-500';

  return (
    <div ref={cardRef} className="reports-chart-card rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Target className="w-4 h-4 text-[#C6A15B] shrink-0" />
            <span>
              {lang === 'om'
                ? `Chaartii Guddina Galma Ji'aa Fi Buusii Qabatamaa · ${rangeLabel}`
                : `Monthly Collection Target vs Actual Progress · ${rangeLabel}`}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'om'
              ? `Madaallii galma eegamuu fi buusii mirkanaa'e ji'a ji'aan (% raawwii wajjin)`
              : `Side-by-side comparison of expected monthly targets, verified contributions, and achievement percentage`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular shrink-0">
          <span className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-slate-700 dark:text-slate-300">
            {lang === 'om' ? 'Galma' : 'Target'}:{' '}
            <strong className="text-slate-900 dark:text-white">{formatETB(totalTarget)}</strong>
          </span>
          <span className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1 text-emerald-800 dark:text-emerald-300">
            {lang === 'om' ? 'Sassaabame' : 'Actual'}:{' '}
            <strong>{formatETB(totalActual)}</strong>
          </span>
          <span className="rounded-lg border border-[#C6A15B]/50 bg-[#FAF6EC] dark:bg-[#1E293B] px-2.5 py-1 text-[#14243A] dark:text-[#E7D5AC] font-bold">
            {overallPct.toFixed(1)}%
          </span>
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Target-Progress-${rangeLabel}`}
            lang={lang}
            compact
          />
        </div>
      </div>

      {/* Overall Target Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-600 dark:text-slate-400">
          <span>
            {lang === 'om' ? 'Guddina Waliigalaa Galmaa' : 'Overall Target Progress'}
          </span>
          <span>
            {totalGap > 0
              ? `${lang === 'om' ? 'Haftee' : 'Remaining Gap'}: ${formatETB(totalGap)}`
              : lang === 'om'
              ? 'Galmi guutummaatti milkaa’eera'
              : 'Target achieved'}
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-[#1E293B] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${progressTone(overallPct)}`}
            style={{ width: `${Math.max(0, Math.min(100, overallPct))}%` }}
          />
        </div>
      </div>

      {/* Grouped Bar + Achievement % Line Chart */}
      <SafeChartContainer className="w-full" minHeight={288} aspect={2.8} maxHeight={340}>
          <ComposedChart data={chartData} margin={{ top: 22, right: 16, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="amount"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
              width={64}
            />
            <YAxis
              yAxisId="pct"
              orientation="right"
              domain={[0, 100]}
              tickFormatter={(v) => `${v}%`}
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
              width={42}
            />
            <Tooltip
              formatter={(value, name, item) => {
                if (item?.dataKey === 'pct') {
                  return [`${Number(value || 0).toFixed(1)}%`, String(name || '')];
                }
                return [formatETB(Number(value || 0)), String(name || '')];
              }}
              labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel || ''}
              contentStyle={{
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
            <Bar
              yAxisId="amount"
              dataKey="target"
              name={targetLabel}
              fill="#CBD5E1"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
            <Bar
              yAxisId="amount"
              dataKey="actual"
              name={actualLabel}
              fill="#059669"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            >
              <LabelList
                dataKey="actual"
                position="top"
                offset={4}
                formatter={formatCompactChartValue}
                style={{ fontSize: 9.5, fontWeight: 700, fill: '#065F46' }}
              />
            </Bar>
            <Line
              yAxisId="pct"
              type="monotone"
              dataKey="pct"
              name={rateLabel}
              stroke="#C6A15B"
              strokeWidth={2.5}
              dot={{ r: 3.5, fill: '#14243A', stroke: '#C6A15B', strokeWidth: 2 }}
              activeDot={{ r: 5.5, fill: '#C6A15B', stroke: '#14243A', strokeWidth: 2 }}
            >
              <LabelList
                dataKey="pct"
                position="top"
                offset={8}
                formatter={formatChartPercent}
                style={{ fontSize: 10, fontWeight: 800, fill: '#92400E' }}
              />
            </Line>
          </ComposedChart>
      </SafeChartContainer>

      {/* Compact Per-Month Progress Bars */}
      {chartData.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
          {chartData.map((item) => (
            <div
              key={item.key}
              className="rounded-lg border border-slate-100 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] px-3 py-2 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {item.fullLabel}
                </span>
                <span className="font-mono-tabular font-bold text-[#14243A] dark:text-[#E7D5AC] shrink-0">
                  {item.rawPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
                <div
                  className={`h-full rounded-full ${progressTone(item.pct)}`}
                  style={{ width: `${Math.max(0, Math.min(100, item.pct))}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {formatETB(item.actual)}
                </span>
                <span>/ {formatETB(item.target)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
