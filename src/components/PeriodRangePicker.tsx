import React from 'react';
import { ArrowRight, CalendarRange } from 'lucide-react';
import { ETHIOPIAN_MONTHS, getCurrentEthiopianDate } from '../types';
import { Language } from '../i18n';
import { getEthiopianMonthIndex, toPeriodOrdinal } from '../utils/financeEngine';

export interface PeriodRangeValue {
  startMonth: string;
  startYear: number;
  endMonth: string;
  endYear: number;
}

interface PeriodRangePickerProps {
  value: PeriodRangeValue;
  availableYears: number[];
  monthsCount: number;
  lang: Language;
  onChange: (next: PeriodRangeValue) => void;
}

function shiftPeriodBack(
  endYear: number,
  endMonth: string,
  monthsBack: number
): { year: number; month: string } {
  const endIdx = Math.max(0, getEthiopianMonthIndex(endMonth));
  const ord = endYear * 12 + endIdx - monthsBack;
  const year = Math.floor(ord / 12);
  const monthIdx = ((ord % 12) + 12) % 12;
  return { year, month: ETHIOPIAN_MONTHS[monthIdx] };
}

export const PeriodRangePicker: React.FC<PeriodRangePickerProps> = ({
  value,
  availableYears,
  monthsCount,
  lang,
  onChange,
}) => {
  const currentEth = getCurrentEthiopianDate();

  const yearOptions = Array.from(
    new Set([
      ...availableYears,
      value.startYear,
      value.endYear,
      currentEth.year - 1,
      currentEth.year,
    ])
  ).sort((a, b) => b - a);

  const handleStartChange = (nextStartMonth: string, nextStartYear: number) => {
    const nextStartOrd = toPeriodOrdinal(nextStartYear, nextStartMonth);
    const currentEndOrd = toPeriodOrdinal(value.endYear, value.endMonth);
    if (nextStartOrd > currentEndOrd) {
      onChange({
        startMonth: nextStartMonth,
        startYear: nextStartYear,
        endMonth: nextStartMonth,
        endYear: nextStartYear,
      });
    } else {
      onChange({
        ...value,
        startMonth: nextStartMonth,
        startYear: nextStartYear,
      });
    }
  };

  const handleEndChange = (nextEndMonth: string, nextEndYear: number) => {
    const nextEndOrd = toPeriodOrdinal(nextEndYear, nextEndMonth);
    const currentStartOrd = toPeriodOrdinal(value.startYear, value.startMonth);
    if (nextEndOrd < currentStartOrd) {
      onChange({
        startMonth: nextEndMonth,
        startYear: nextEndYear,
        endMonth: nextEndMonth,
        endYear: nextEndYear,
      });
    } else {
      onChange({
        ...value,
        endMonth: nextEndMonth,
        endYear: nextEndYear,
      });
    }
  };

  const isThisMonth =
    value.startYear === currentEth.year &&
    value.endYear === currentEth.year &&
    value.startMonth === currentEth.month &&
    value.endMonth === currentEth.month;

  const isFullYear =
    value.startYear === value.endYear &&
    value.startMonth === ETHIOPIAN_MONTHS[0] &&
    value.endMonth === ETHIOPIAN_MONTHS[11];

  const last3Start = shiftPeriodBack(currentEth.year, currentEth.month, 2);
  const isLast3 =
    value.startYear === last3Start.year &&
    value.startMonth === last3Start.month &&
    value.endYear === currentEth.year &&
    value.endMonth === currentEth.month;

  const last6Start = shiftPeriodBack(currentEth.year, currentEth.month, 5);
  const isLast6 =
    value.startYear === last6Start.year &&
    value.startMonth === last6Start.month &&
    value.endYear === currentEth.year &&
    value.endMonth === currentEth.month;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Start -> End Ethiopian Month Range Controls */}
      <div className="inline-flex flex-wrap items-center rounded-lg border border-white/20 bg-[#203B5B] px-2.5 py-1.5 gap-1.5 text-xs">
        <CalendarRange className="w-3.5 h-3.5 text-[#C6A15B] shrink-0" />
        <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-300">
          {lang === 'om' ? 'Irraa' : 'From'}
        </span>
        <select
          aria-label={lang === 'om' ? "Ji'a Jalqabaa" : 'Start Month'}
          value={value.startMonth}
          onChange={(e) => handleStartChange(e.target.value, value.startYear)}
          className="bg-transparent font-semibold text-white focus:outline-none cursor-pointer"
        >
          {ETHIOPIAN_MONTHS.map((m) => (
            <option key={`start-${m}`} value={m} className="text-slate-900">
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label={lang === 'om' ? 'Bara Jalqabaa' : 'Start Year'}
          value={value.startYear}
          onChange={(e) => handleStartChange(value.startMonth, Number(e.target.value))}
          className="bg-transparent font-mono-tabular font-semibold text-white focus:outline-none cursor-pointer"
        >
          {yearOptions.map((yr) => (
            <option key={`start-yr-${yr}`} value={yr} className="text-slate-900">
              {yr}
            </option>
          ))}
        </select>

        <ArrowRight className="w-3.5 h-3.5 text-[#C6A15B] mx-0.5 shrink-0" />

        <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-300">
          {lang === 'om' ? 'Hanga' : 'To'}
        </span>
        <select
          aria-label={lang === 'om' ? "Ji'a Xumuraa" : 'End Month'}
          value={value.endMonth}
          onChange={(e) => handleEndChange(e.target.value, value.endYear)}
          className="bg-transparent font-semibold text-white focus:outline-none cursor-pointer"
        >
          {ETHIOPIAN_MONTHS.map((m) => (
            <option key={`end-${m}`} value={m} className="text-slate-900">
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label={lang === 'om' ? 'Bara Xumuraa' : 'End Year'}
          value={value.endYear}
          onChange={(e) => handleEndChange(value.endMonth, Number(e.target.value))}
          className="bg-transparent font-mono-tabular font-semibold text-white focus:outline-none cursor-pointer"
        >
          {yearOptions.map((yr) => (
            <option key={`end-yr-${yr}`} value={yr} className="text-slate-900">
              {yr}
            </option>
          ))}
        </select>

        <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold text-[#E7D5AC] whitespace-nowrap">
          {monthsCount} {lang === 'om' ? "ji'a" : 'mo'}
        </span>
      </div>

      {/* Quick Range Presets */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/15 bg-white/5 p-0.5 text-[11px]">
        <button
          type="button"
          onClick={() =>
            onChange({
              startMonth: currentEth.month,
              startYear: currentEth.year,
              endMonth: currentEth.month,
              endYear: currentEth.year,
            })
          }
          className={`px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
            isThisMonth
              ? 'bg-[#C6A15B] text-[#14243A]'
              : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          {lang === 'om' ? "Ji'a Kana" : 'This Mo'}
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              startMonth: last3Start.month,
              startYear: last3Start.year,
              endMonth: currentEth.month,
              endYear: currentEth.year,
            })
          }
          className={`px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
            isLast3
              ? 'bg-[#C6A15B] text-[#14243A]'
              : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          {lang === 'om' ? "Ji'a 3" : '3 Mo'}
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              startMonth: last6Start.month,
              startYear: last6Start.year,
              endMonth: currentEth.month,
              endYear: currentEth.year,
            })
          }
          className={`px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
            isLast6
              ? 'bg-[#C6A15B] text-[#14243A]'
              : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          {lang === 'om' ? "Ji'a 6" : '6 Mo'}
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              startMonth: ETHIOPIAN_MONTHS[0],
              startYear: value.endYear,
              endMonth: ETHIOPIAN_MONTHS[11],
              endYear: value.endYear,
            })
          }
          className={`px-2 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
            isFullYear
              ? 'bg-[#C6A15B] text-[#14243A]'
              : 'text-slate-200 hover:bg-white/10'
          }`}
        >
          {lang === 'om' ? `Waggaa ${value.endYear}` : `Full ${value.endYear}`}
        </button>
      </div>
    </div>
  );
};
