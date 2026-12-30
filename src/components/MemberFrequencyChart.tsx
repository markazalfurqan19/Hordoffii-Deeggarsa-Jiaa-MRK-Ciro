import React, { useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { BarChart2, Users } from 'lucide-react';
import {
  Contribution,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatETB,
} from '../types';
import { Language } from '../i18n';
import {
  MemberFrequencyTier,
  computeMemberContributionFrequencyDistribution,
} from '../utils/financeEngine';

interface MemberFrequencyChartProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  startYear?: number;
  startMonth?: string;
  endYear: number;
  endMonth: string;
  lang: Language;
}

const TIER_COLORS: Record<MemberFrequencyTier, string> = {
  consistent: '#059669',
  regular: '#2563EB',
  irregular: '#D97706',
  rare: '#E11D48',
};

function colorForMonthBin(monthsPaid: number, maxMonths: number): string {
  const ratio = maxMonths > 0 ? monthsPaid / maxMonths : 0;
  if (ratio >= 0.75) return '#059669';
  if (ratio >= 0.5) return '#2563EB';
  if (ratio >= 0.25) return '#D97706';
  return '#E11D48';
}

export const MemberFrequencyChart: React.FC<MemberFrequencyChartProps> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  startYear,
  startMonth,
  endYear,
  endMonth,
  lang,
}) => {
  const [chartMode, setChartMode] = useState<'tiers' | 'months'>('tiers');
  const [selectedTier, setSelectedTier] = useState<'all' | MemberFrequencyTier>('all');
  const [showAllRows, setShowAllRows] = useState(false);

  const distribution = useMemo(
    () =>
      computeMemberContributionFrequencyDistribution({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        startYear,
        startMonth,
        endYear,
        endMonth,
      }),
    [members, pledges, pledgeHistory, obligations, contributions, startYear, startMonth, endYear, endMonth]
  );

  const periodMonthsCount = Math.max(1, distribution.monthBins.length - 1);
  const isCustomRange = startYear !== undefined && startMonth !== undefined;

  const tierChartData = useMemo(
    () =>
      distribution.tierBuckets.map((b) => ({
        tier: b.tier,
        name: lang === 'om' ? b.labelOm : b.labelEn,
        rangeLabel: b.rangeLabel,
        memberCount: b.memberCount,
        sharePct: b.sharePct,
      })),
    [distribution.tierBuckets, lang]
  );

  const tierSummaryCounts = useMemo(() => {
    const map = new Map<MemberFrequencyTier, number>();
    distribution.tierBuckets.forEach((b) => map.set(b.tier, b.memberCount));
    const consistent = map.get('consistent') || 0;
    const regular = map.get('regular') || 0;
    const irregular = (map.get('irregular') || 0) + (map.get('rare') || 0);
    return { consistent, regular, irregular };
  }, [distribution.tierBuckets]);

  const filteredMemberRows = useMemo(() => {
    if (selectedTier === 'all') return distribution.memberRows;
    return distribution.memberRows.filter((r) => r.tier === selectedTier);
  }, [distribution.memberRows, selectedTier]);

  const visibleMemberRows = showAllRows
    ? filteredMemberRows
    : filteredMemberRows.slice(0, 8);

  const tierLabel = (tier: MemberFrequencyTier) => {
    const found = distribution.tierBuckets.find((b) => b.tier === tier);
    if (!found) return tier;
    return lang === 'om' ? found.labelOm : found.labelEn;
  };

  const cardRef = useRef<HTMLDivElement | null>(null);

  return (
    <div ref={cardRef} className="reports-chart-card rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-[#C6A15B] shrink-0" />
            <span>
              {isCustomRange
                ? lang === 'om'
                  ? `Qoodinsa Yeroo Buusii Miseensotaa (${periodMonthsCount} Ji'a)`
                  : `Member Contribution Frequency Distribution (${periodMonthsCount} Mo Range)`
                : lang === 'om'
                ? "Qoodinsa Yeroo Buusii Miseensotaa (Ji'oota 12 Darban)"
                : 'Member Contribution Frequency Distribution (Last 12 Months)'}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {distribution.windowStartLabel} – {distribution.windowEndLabel}
            <span className="mx-2" aria-hidden="true">·</span>
            {lang === 'om'
              ? 'Miseensota yeroo eeggatanii kaffalan vs addaan kutan adda baasuuf'
              : 'Distinguishes consistently on-time contributors from irregular or overdue members'}
          </p>
        </div>

        {/* Chart View Mode Switch + PNG Export */}
        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
            <button
              type="button"
              onClick={() => setChartMode('tiers')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'tiers'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'om' ? 'Sadarkaa Yeroo' : 'Consistency Tiers'}
            </button>
            <button
              type="button"
              onClick={() => setChartMode('months')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'months'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'om'
                ? `Baay'ina Ji'ootaa (0–${periodMonthsCount})`
                : `Months Paid (0–${periodMonthsCount})`}
            </button>
          </div>
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Member-Frequency-${chartMode}`}
            lang={lang}
            compact
          />
        </div>
      </div>

      {/* Summary Figures Strip */}
      <div className="reports-kpi-grid grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] px-3.5 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Miseensota Qorataman' : 'Evaluated Members'}
          </div>
          <div className="mt-1 text-base font-bold font-mono-tabular text-slate-900 dark:text-white">
            {distribution.totalEvaluatedMembers}
          </div>
        </div>
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
            {lang === 'om' ? 'Yeroo Eegatee (>=75%)' : 'Consistent (>=75%)'}
          </div>
          <div className="mt-1 text-base font-bold font-mono-tabular text-emerald-700 dark:text-emerald-300">
            {tierSummaryCounts.consistent}
          </div>
        </div>
        <div className="rounded-lg border border-blue-200 dark:border-blue-900/40 bg-blue-50/40 dark:bg-blue-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-blue-700 dark:text-blue-400">
            {lang === 'om' ? 'Giddu-galeessa (50–74%)' : 'Moderate (50–74%)'}
          </div>
          <div className="mt-1 text-base font-bold font-mono-tabular text-blue-700 dark:text-blue-300">
            {tierSummaryCounts.regular}
          </div>
        </div>
        <div className="rounded-lg border border-rose-200 dark:border-rose-900/40 bg-rose-50/40 dark:bg-rose-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-rose-700 dark:text-rose-400">
            {lang === 'om' ? 'Addaan Citaa / Xiqqaa (<50%)' : 'Irregular / At-Risk (<50%)'}
          </div>
          <div className="mt-1 text-base font-bold font-mono-tabular text-rose-700 dark:text-rose-300">
            {tierSummaryCounts.irregular}
          </div>
        </div>
      </div>

      {distribution.totalEvaluatedMembers === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-[#1E293B] rounded-lg">
          <Users className="w-6 h-6 mx-auto mb-2 opacity-40" />
          <p>
            {lang === 'om'
              ? "Daataan miseensotaa ykn waadaa yeroo filatame kanaa hin argamne."
              : 'No member obligation or contribution activity found in the selected period range.'}
          </p>
        </div>
      ) : (
        <>
          {/* Recharts BarChart */}
          <SafeChartContainer className="w-full" minHeight={256} aspect={2.8} maxHeight={320}>
              {chartMode === 'tiers' ? (
                <BarChart
                  data={tierChartData}
                  margin={{ top: 22, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    opacity={0.22}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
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
                    formatter={(value: unknown, _name: unknown, props: { payload?: { sharePct?: number; rangeLabel?: string } }) => [
                      `${Number(value || 0)} ${lang === 'om' ? 'miseensota' : 'members'} (${props?.payload?.sharePct ?? 0}%)`,
                      props?.payload?.rangeLabel || '',
                    ]}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="memberCount"
                    name={lang === 'om' ? 'Miseensota' : 'Members'}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={68}
                    cursor="pointer"
                    onClick={(entry) => {
                      const tier = (entry as unknown as { tier?: MemberFrequencyTier })?.tier;
                      if (tier) {
                        setSelectedTier((prev) => (prev === tier ? 'all' : tier));
                      }
                    }}
                  >
                    {tierChartData.map((entry) => (
                      <Cell
                        key={entry.tier}
                        fill={TIER_COLORS[entry.tier]}
                        fillOpacity={
                          selectedTier === 'all' || selectedTier === entry.tier ? 0.92 : 0.35
                        }
                      />
                    ))}
                    <LabelList
                      dataKey="sharePct"
                      position="top"
                      offset={5}
                      formatter={(v: unknown) => {
                        const n = Number(v);
                        return Number.isFinite(n) && n > 0 ? `${Math.round(n)}%` : '';
                      }}
                      style={{ fontSize: 10.5, fontWeight: 700, fill: '#334155' }}
                    />
                  </Bar>
                </BarChart>
              ) : (
                <BarChart
                  data={distribution.monthBins}
                  margin={{ top: 22, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#94a3b8"
                    opacity={0.22}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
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
                    formatter={(value: unknown) => [
                      `${Number(value || 0)} ${lang === 'om' ? 'miseensota' : 'members'}`,
                      lang === 'om' ? "Ji'oota Kaffalaman" : 'Paid Months in Window',
                    ]}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="memberCount"
                    name={lang === 'om' ? 'Miseensota' : 'Members'}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={40}
                  >
                    {distribution.monthBins.map((bin) => (
                      <Cell
                        key={bin.monthsPaid}
                        fill={colorForMonthBin(bin.monthsPaid, periodMonthsCount)}
                      />
                    ))}
                    <LabelList
                      dataKey="memberCount"
                      position="top"
                      offset={4}
                      formatter={(v: unknown) => {
                        const n = Number(v);
                        if (!Number.isFinite(n) || n <= 0) return '';
                        const total = distribution.totalEvaluatedMembers || 1;
                        return `${Math.round((n / total) * 100)}%`;
                      }}
                      style={{ fontSize: 9.5, fontWeight: 700, fill: '#334155' }}
                    />
                  </Bar>
                </BarChart>
              )}
          </SafeChartContainer>

          {/* Drill-Down Filter & Member Consistency List */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B] space-y-3">
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
                <button
                  type="button"
                  onClick={() => setSelectedTier('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedTier === 'all'
                      ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {lang === 'om' ? 'Hunda' : 'All'} ({distribution.totalEvaluatedMembers})
                </button>
                {distribution.tierBuckets.map((b) => (
                  <button
                    key={b.tier}
                    type="button"
                    onClick={() =>
                      setSelectedTier((prev) => (prev === b.tier ? 'all' : b.tier))
                    }
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedTier === b.tier
                        ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {lang === 'om' ? b.labelOm : b.labelEn} ({b.memberCount})
                  </button>
                ))}
              </div>

              {filteredMemberRows.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  className="text-xs font-semibold text-[#203B5B] dark:text-[#E7D5AC] hover:underline whitespace-nowrap shrink-0"
                >
                  {showAllRows
                    ? lang === 'om'
                      ? 'Gabaabsi (8)'
                      : 'Show Top 8'
                    : lang === 'om'
                    ? `Hunda Mul'isi (${filteredMemberRows.length})`
                    : `Show All (${filteredMemberRows.length})`}
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3">{lang === 'om' ? 'Miseensa' : 'Member'}</th>
                    <th className="py-2 px-3 text-right">
                      {lang === 'om' ? "Ji'oota Kaffalaman" : 'Paid / Expected'}
                    </th>
                    <th className="py-2 px-3 text-right">
                      {lang === 'om' ? 'Raawwii %' : 'Consistency'}
                    </th>
                    <th className="py-2 px-3 text-right">
                      {lang === 'om' ? `Ida'ama (${periodMonthsCount} mo)` : `Period Paid / Expected`}
                    </th>
                    <th className="py-2 px-3">
                      {lang === 'om' ? 'Kaffaltii Dhumaa' : 'Last Paid'}
                    </th>
                    <th className="py-2 px-3">
                      {lang === 'om' ? 'Sadarkaa' : 'Pattern'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {visibleMemberRows.map((row) => {
                    const tierTextClass =
                      row.tier === 'consistent'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.tier === 'regular'
                        ? 'text-blue-700 dark:text-blue-400'
                        : row.tier === 'irregular'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-700 dark:text-rose-400';

                    return (
                      <tr
                        key={row.member.id}
                        className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/40"
                      >
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {row.member.fullName}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-500">
                            {row.member.memberId}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular whitespace-nowrap">
                          <strong className="text-slate-900 dark:text-white">
                            {row.paidMonthsCount}
                          </strong>
                          <span className="text-slate-400"> / {row.expectedMonthsCount} mo</span>
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono-tabular font-bold ${tierTextClass}`}
                        >
                          {row.consistencyPct}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono-tabular whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {formatETB(row.totalPaid12ETB)}
                          <span className="text-slate-400">
                            {' '}
                            / {formatETB(row.totalExpected12ETB)}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.lastPaidPeriod || '—'}
                        </td>
                        <td className={`py-2 px-3 font-semibold whitespace-nowrap ${tierTextClass}`}>
                          {tierLabel(row.tier)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
