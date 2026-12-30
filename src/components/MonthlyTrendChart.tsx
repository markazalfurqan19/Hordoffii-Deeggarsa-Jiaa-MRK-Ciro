import React, { useMemo, useRef } from 'react';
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
import { formatETB } from '../types';
import { Language } from '../i18n';
import { MonthlyCollectionSummary, addETB } from '../utils/financeEngine';

interface MonthlyTrendChartProps {
  periodRows: MonthlyCollectionSummary[];
  rangeLabel: string;
  lang: Language;
}

export const MonthlyTrendChart: React.FC<MonthlyTrendChartProps> = ({
  periodRows,
  rangeLabel,
  lang,
}) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pledgesLabel =
    lang === 'om' ? "Raawwii Waadaa Ji'aa Waliigalaa" : 'Total Monthly Pledges';
  const collectedLabel =
    lang === 'om' ? 'Buusii Qabatamaan Sassaabame' : 'Actual Collected Contributions';

  const { chartData, totalPledgesRange, totalCollectedRange, peakMonth } = useMemo(() => {
    const distinctYears = new Set(periodRows.map((r) => r.ethiopianYear));
    const multiYear = distinctYears.size > 1;

    const data = periodRows.map((row) => {
      const expected = row.totalExpectedETB ?? 0;
      const collected = row.totalVerifiedCollectedETB ?? 0;
      const ratePct = expected > 0 ? Math.round((collected / expected) * 100) : 0;
      return {
        month: multiYear
          ? `${row.ethiopianMonth.slice(0, 3)} '${String(row.ethiopianYear).slice(-2)}`
          : row.ethiopianMonth.slice(0, 4),
        fullMonth: `${row.ethiopianMonth} ${row.ethiopianYear} E.C.`,
        totalMonthlyPledges: expected,
        actualCollected: collected,
        ratePct,
      };
    });

    const pledgesSum = addETB(...data.map((d) => d.totalMonthlyPledges));
    const collectedSum = addETB(...data.map((d) => d.actualCollected));
    const peak = data.reduce<{ fullMonth: string; amount: number } | null>((best, item) => {
      if (item.actualCollected <= 0) return best;
      if (!best || item.actualCollected > best.amount) {
        return { fullMonth: item.fullMonth, amount: item.actualCollected };
      }
      return best;
    }, null);

    return {
      chartData: data,
      totalPledgesRange: pledgesSum,
      totalCollectedRange: collectedSum,
      peakMonth: peak,
    };
  }, [periodRows]);

  return (
    <div ref={cardRef} className="reports-chart-card rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {lang === 'om'
              ? `Madaallii Raawwii Waadaa Ji'aa fi Buusii Sassaabamee · ${rangeLabel}`
              : `Total Monthly Pledges vs Actual Collected Contributions · ${rangeLabel}`}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'om'
              ? `Garaagarummaa waadaa eegamuu fi buusii qabatamaan sassaabamee (${periodRows.length} ji'oota filataman)`
              : `Period comparison of expected pledged commitments against verified collected contributions across ${periodRows.length} selected month(s)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular">
          <span className="text-slate-600 dark:text-slate-300">
            {pledgesLabel}:{' '}
            <strong className="text-[#203B5B] dark:text-[#E7D5AC]">
              {formatETB(totalPledgesRange)}
            </strong>
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span className="text-slate-600 dark:text-slate-300">
            {collectedLabel}:{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">
              {formatETB(totalCollectedRange)}
            </strong>
          </span>
          {peakMonth && (
            <>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <span className="text-slate-500 dark:text-slate-400">
                {lang === 'om' ? 'Olka’aa' : 'Peak'}: {peakMonth.fullMonth} (
                {formatETB(peakMonth.amount)})
              </span>
            </>
          )}
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Pledges-vs-Collected-${rangeLabel}`}
            lang={lang}
            compact
          />
        </div>
      </div>

      <SafeChartContainer className="w-full" minHeight={288} aspect={2.8} maxHeight={340}>
          <LineChart data={chartData} margin={{ top: 22, right: 16, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.22} vertical={false} />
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
              labelFormatter={(_, payload) => payload?.[0]?.payload?.fullMonth || ''}
              contentStyle={{
                borderRadius: '10px',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
            <Line
              type="monotone"
              dataKey="totalMonthlyPledges"
              name={pledgesLabel}
              stroke="#C6A15B"
              strokeWidth={2.5}
              strokeDasharray="6 3"
              dot={{ r: 3.5, fill: '#C6A15B', strokeWidth: 2, stroke: '#ffffff' }}
              activeDot={{ r: 5.5, fill: '#203B5B', stroke: '#C6A15B', strokeWidth: 2 }}
            />
            <Line
              type="monotone"
              dataKey="actualCollected"
              name={collectedLabel}
              stroke="#059669"
              strokeWidth={2.75}
              dot={{ r: 4, fill: '#059669', strokeWidth: 2, stroke: '#ffffff' }}
              activeDot={{ r: 6, fill: '#047857', stroke: '#A7F3D0', strokeWidth: 2 }}
            >
              <LabelList
                dataKey="ratePct"
                position="top"
                offset={8}
                formatter={formatChartPercent}
                style={{ fontSize: 10, fontWeight: 700, fill: '#047857' }}
              />
            </Line>
          </LineChart>
      </SafeChartContainer>
    </div>
  );
};

