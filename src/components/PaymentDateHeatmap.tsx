import React, { useMemo, useRef, useState } from 'react';
import { CalendarDays, Flame, TrendingDown, X } from 'lucide-react';
import { Contribution, ETHIOPIAN_MONTHS, formatETB } from '../types';
import { Language } from '../i18n';
import { PngExportButton } from './PngExportButton';
import {
  PaymentHeatmapDayCell,
  computePaymentDateHeatmap,
} from '../utils/financeEngine';

interface PaymentDateHeatmapProps {
  contributions: Contribution[];
  availableYears: number[];
  defaultYear: number;
  lang: Language;
  onSelectMonth?: (month: string, year: number) => void;
}

const DAY_COLUMNS = Array.from({ length: 30 }, (_, idx) => idx + 1);

function getIntensityLevel(value: number, maxValue: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || maxValue <= 0) return 0;
  const ratio = value / maxValue;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-slate-100 hover:bg-slate-200 dark:bg-[#1E293B]/65 dark:hover:bg-[#1E293B] border-slate-200/70 dark:border-[#1E293B]',
  1: 'bg-emerald-200 hover:bg-emerald-300 dark:bg-emerald-900/70 dark:hover:bg-emerald-800 border-emerald-300/70 dark:border-emerald-700/60',
  2: 'bg-emerald-400 hover:bg-emerald-500 dark:bg-emerald-700 dark:hover:bg-emerald-600 border-emerald-500/60 dark:border-emerald-600',
  3: 'bg-emerald-500 hover:bg-emerald-600 dark:bg-emerald-500 dark:hover:bg-emerald-400 border-emerald-600/60 dark:border-emerald-400',
  4: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 border-emerald-800/60 dark:border-emerald-300',
};

export const PaymentDateHeatmap: React.FC<PaymentDateHeatmapProps> = ({
  contributions,
  availableYears,
  defaultYear,
  lang,
  onSelectMonth,
}) => {
  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [metric, setMetric] = useState<'count' | 'amount'>('count');
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const heatmap = useMemo(
    () =>
      computePaymentDateHeatmap({
        contributions,
        ethiopianYear: selectedYear,
      }),
    [contributions, selectedYear]
  );

  const selectedDay: PaymentHeatmapDayCell | null = useMemo(() => {
    if (!selectedDayKey) return null;
    for (const m of heatmap.months) {
      const found = m.days.find((d) => d.key === selectedDayKey);
      if (found) return found;
    }
    return null;
  }, [heatmap.months, selectedDayKey]);

  const maxMetric = metric === 'count' ? heatmap.maxDayCount : heatmap.maxDayAmountETB;

  return (
    <div ref={cardRef} className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#C6A15B] shrink-0" />
            <span>
              {lang === 'om'
                ? `Kaartaa Yeroo Kaffaltii (Heat Map) · ${selectedYear} E.C.`
                : `Payment Date Density Heat Map · ${selectedYear} E.C.`}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'om'
              ? "Raawwii guyyaa kaffaltii ji'oota waggaa keessatti agarsiisa — yeroo sochiin xiqqaa ta'e adda baasuuf"
              : 'Daily density of contribution payment dates across the Ethiopian year to pinpoint peak and lowest-activity periods'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
            <button
              type="button"
              onClick={() => setMetric('count')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                metric === 'count'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'om' ? 'Lakkoofsa Kaffaltii' : 'Payments'}
            </button>
            <button
              type="button"
              onClick={() => setMetric('amount')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                metric === 'amount'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'om' ? 'Hanga (ETB)' : 'Amount (ETB)'}
            </button>
          </div>

          <select
            aria-label={lang === 'om' ? 'Bara (E.C.)' : 'Year (E.C.)'}
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(Number(e.target.value));
              setSelectedDayKey(null);
            }}
            className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-tabular font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr} E.C.
              </option>
            ))}
          </select>
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Payment-Heatmap-${selectedYear}-EC`}
            lang={lang}
            compact
          />
        </div>
      </div>

      {/* Activity Highlights: Active Days / Peak Period / Lowest Activity Periods */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] px-3.5 py-2.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Guyyoota Kaffaltii Qaban' : 'Active Payment Dates'}
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono-tabular">
            <span className="text-base font-bold text-slate-900 dark:text-white">
              {heatmap.activeDaysCount}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              / {heatmap.totalDaysInYear} {lang === 'om' ? 'guyyaa' : 'days'} ({heatmap.totalPayments}{' '}
              {lang === 'om' ? 'galmee' : 'tx'})
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
            <Flame className="w-3 h-3 shrink-0" />
            <span>{lang === 'om' ? 'Ji’a Sochii Ol’aanaa' : 'Peak Activity Period'}</span>
          </div>
          <div className="mt-1 font-mono-tabular text-xs font-bold text-emerald-800 dark:text-emerald-300 truncate">
            {heatmap.busiestMonth
              ? `${heatmap.busiestMonth.monthName} · ${heatmap.busiestMonth.totalPayments} (${formatETB(
                  heatmap.busiestMonth.totalAmountETB
                )})`
              : lang === 'om'
              ? 'Galmeen hin jiru'
              : 'No payments in year'}
          </div>
        </div>

        <div className="rounded-lg border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 px-3.5 py-2.5">
          <div className="text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1">
            <TrendingDown className="w-3 h-3 shrink-0" />
            <span>{lang === 'om' ? 'Ji’oota Sochii Xiqqaa' : 'Lowest Activity Periods'}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular font-semibold text-amber-900 dark:text-amber-200">
            {heatmap.lowestActivityMonths.map((m, idx) => (
              <React.Fragment key={m.monthNumber}>
                {idx > 0 && <span className="text-amber-400" aria-hidden="true">·</span>}
                <span>
                  {m.monthName} ({m.totalPayments})
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>

      {/* Ethiopian Calendar Heat Map Matrix (13 Months x 30 Days) */}
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[760px] space-y-1.5">
          {/* Day Numbers Axis Header */}
          <div className="grid grid-cols-[130px_1fr_92px] items-center gap-2 text-[10px] font-mono-tabular text-slate-400 dark:text-slate-500">
            <span className="pl-1 font-sans font-semibold text-slate-500 dark:text-slate-400">
              {lang === 'om' ? "Ji'a Itoophiyaa" : 'Ethiopian Month'}
            </span>
            <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1 text-center">
              {DAY_COLUMNS.map((d) => (
                <span key={d} className={d === 1 || d % 5 === 0 ? 'opacity-100' : 'opacity-40'}>
                  {d === 1 || d % 5 === 0 ? d : '·'}
                </span>
              ))}
            </div>
            <span className="text-right pr-1 font-sans font-semibold text-slate-500 dark:text-slate-400">
              {lang === 'om' ? 'Waliigala' : 'Total'}
            </span>
          </div>

          {/* 13 Ethiopian Months Rows */}
          {heatmap.months.map((monthRow) => {
            const isBillingMonth = (ETHIOPIAN_MONTHS as readonly string[]).includes(
              monthRow.monthName
            );
            const isLowMonth =
              isBillingMonth &&
              heatmap.lowestActivityMonths.some(
                (low) => low.monthNumber === monthRow.monthNumber
              );

            return (
              <div
                key={monthRow.monthNumber}
                className="grid grid-cols-[130px_1fr_92px] items-center gap-2"
              >
                <button
                  type="button"
                  disabled={!onSelectMonth || !isBillingMonth}
                  onClick={() => {
                    if (onSelectMonth && isBillingMonth) {
                      onSelectMonth(monthRow.monthName, selectedYear);
                    }
                  }}
                  title={
                    isBillingMonth
                      ? lang === 'om'
                        ? `Galmee ${monthRow.monthName} ${selectedYear} calali`
                        : `Filter ledger to ${monthRow.monthName} ${selectedYear}`
                      : monthRow.monthName
                  }
                  className={`text-left pl-1 text-xs font-medium truncate flex items-center gap-1.5 ${
                    onSelectMonth && isBillingMonth
                      ? 'hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer'
                      : 'cursor-default'
                  } ${
                    isLowMonth
                      ? 'text-amber-700 dark:text-amber-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="truncate">{monthRow.monthName}</span>
                </button>

                <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1">
                  {DAY_COLUMNS.map((dayNum) => {
                    const cell = monthRow.days[dayNum - 1];
                    if (!cell) {
                      return <div key={dayNum} className="h-4 w-full" aria-hidden="true" />;
                    }
                    const val = metric === 'count' ? cell.count : cell.amountETB;
                    const level = getIntensityLevel(val, maxMetric);
                    const isSelected = selectedDayKey === cell.key;

                    return (
                      <button
                        key={cell.key}
                        type="button"
                        onClick={() =>
                          setSelectedDayKey((prev) => (prev === cell.key ? null : cell.key))
                        }
                        title={`${cell.formattedDate} (${cell.ethiopianMonthName}): ${cell.count} ${
                          lang === 'om' ? 'kaffaltii' : 'payment(s)'
                        } · ${formatETB(cell.amountETB)}`}
                        aria-label={`${cell.formattedDate} ${cell.ethiopianMonthName}: ${cell.count} payments, ${formatETB(
                          cell.amountETB
                        )}`}
                        className={`h-4 w-full rounded-[3px] border transition-transform ${LEVEL_CLASSES[level]} ${
                          isSelected
                            ? 'ring-2 ring-[#14243A] dark:ring-[#C6A15B] scale-110 z-10'
                            : 'hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="text-right pr-1 text-[11px] font-mono-tabular whitespace-nowrap">
                  <span
                    className={
                      monthRow.totalPayments > 0
                        ? 'font-semibold text-slate-900 dark:text-white'
                        : 'text-slate-400 dark:text-slate-600'
                    }
                  >
                    {monthRow.totalPayments}
                  </span>
                  <span className="text-slate-400 dark:text-slate-500 ml-1">
                    {monthRow.totalAmountETB > 0
                      ? `(${monthRow.totalAmountETB >= 1000
                          ? `${(monthRow.totalAmountETB / 1000).toFixed(1)}k`
                          : monthRow.totalAmountETB})`
                      : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Color Scale Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1E293B] text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          {lang === 'om'
            ? 'Guyyaa kamirrattu cuqaasaa nagaheewwan guyyaa sanaa ilaaluuf'
            : 'Click any date cell to inspect receipts recorded on that date'}
        </span>
        <div className="flex items-center gap-1.5">
          <span>{lang === 'om' ? 'Xiqqaa' : 'Less'}</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`inline-block w-3.5 h-3.5 rounded-[3px] border ${LEVEL_CLASSES[lvl]}`}
              aria-hidden="true"
            />
          ))}
          <span>{lang === 'om' ? 'Guddaa' : 'More'}</span>
        </div>
      </div>

      {/* Selected Day Drill-Down */}
      {selectedDay && (
        <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-900 dark:text-white font-mono-tabular">
              {selectedDay.formattedDate} · {selectedDay.ethiopianMonthName}{' '}
              {selectedDay.ethiopianYear} E.C.
              <span className="mx-2 text-slate-400" aria-hidden="true">·</span>
              <span className="text-emerald-700 dark:text-emerald-400">
                {selectedDay.count} {lang === 'om' ? 'kaffaltii' : 'payment(s)'} (
                {formatETB(selectedDay.amountETB)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onSelectMonth &&
                (ETHIOPIAN_MONTHS as readonly string[]).includes(selectedDay.ethiopianMonthName) && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectMonth(selectedDay.ethiopianMonthName, selectedDay.ethiopianYear)
                    }
                    className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    {lang === 'om'
                      ? `Galmee ${selectedDay.ethiopianMonthName} Bani →`
                      : `Filter ${selectedDay.ethiopianMonthName} →`}
                  </button>
                )}
              <button
                type="button"
                aria-label={lang === 'om' ? 'Cufi' : 'Close'}
                onClick={() => setSelectedDayKey(null)}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#1E293B] text-slate-500"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {selectedDay.entries.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'om'
                ? 'Guyyaa kana kaffaltiin galmaa’e hin jiru.'
                : 'No contributions recorded on this date.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#1E293B] text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 pr-3">{lang === 'om' ? 'Lakk. Nagahee' : 'Receipt #'}</th>
                    <th className="py-1.5 px-3">{lang === 'om' ? 'Miseensa' : 'Member'}</th>
                    <th className="py-1.5 px-3">{lang === 'om' ? "Ji'a Waadaa" : 'Billing Period'}</th>
                    <th className="py-1.5 pl-3 text-right">{lang === 'om' ? 'Hanga' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-[#1E293B]">
                  {selectedDay.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-1.5 pr-3 font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {entry.receiptNumber}
                      </td>
                      <td className="py-1.5 px-3 text-slate-900 dark:text-white whitespace-nowrap">
                        {entry.memberName}{' '}
                        <span className="text-[11px] font-mono-tabular text-slate-500">
                          ({entry.memberId})
                        </span>
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {entry.billingPeriod}
                      </td>
                      <td className="py-1.5 pl-3 text-right font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatETB(entry.amountETB)}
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
