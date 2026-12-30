import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { Language } from '../i18n';
import {
  ETHIOPIAN_CALENDAR_MONTHS,
  ethiopianToIsoDate,
  formatEthiopianPartsDDMMYY,
  getEthiopianMonthDays,
  gregorianToEthiopian,
  parseDateToEthiopian,
  parseEthiopianDDMMYY,
} from '../utils/ethiopianCalendar';

interface EthiopianDateInputProps {
  value: string; // Stored internally as Gregorian YYYY-MM-DD for Firestore compatibility
  onChange: (isoDate: string) => void;
  lang: Language;
  required?: boolean;
  className?: string;
}

export const EthiopianDateInput: React.FC<EthiopianDateInputProps> = ({
  value,
  onChange,
  lang,
  required = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const todayEth = gregorianToEthiopian(new Date());
  const selectedEth = parseDateToEthiopian(value) || todayEth;

  const [textValue, setTextValue] = useState<string>(() =>
    formatEthiopianPartsDDMMYY(selectedEth)
  );
  const [viewYear, setViewYear] = useState<number>(selectedEth.year);
  const [viewMonth, setViewMonth] = useState<number>(selectedEth.month);

  useEffect(() => {
    const parsed = parseDateToEthiopian(value);
    if (parsed) {
      setTextValue(formatEthiopianPartsDDMMYY(parsed));
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleTextChange = (raw: string) => {
    setTextValue(raw);
    const parsed = parseEthiopianDDMMYY(raw);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      onChange(ethiopianToIsoDate(parsed.year, parsed.month, parsed.day));
    }
  };

  const handleBlur = () => {
    const parsed = parseEthiopianDDMMYY(textValue);
    if (parsed) {
      setTextValue(formatEthiopianPartsDDMMYY(parsed));
      onChange(ethiopianToIsoDate(parsed.year, parsed.month, parsed.day));
    } else {
      setTextValue(formatEthiopianPartsDDMMYY(selectedEth));
    }
  };

  const daysInViewMonth = getEthiopianMonthDays(viewYear, viewMonth);
  const yearOptions: number[] = [];
  for (let yr = todayEth.year + 2; yr >= 2010; yr -= 1) {
    yearOptions.push(yr);
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex items-center rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] focus-within:ring-2 focus-within:ring-[#203B5B]">
        <input
          type="text"
          required={required}
          inputMode="numeric"
          maxLength={10}
          value={textValue}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          placeholder="DD/MM/YY"
          aria-label="Ethiopian Date (DD/MM/YY)"
          className="w-full bg-transparent px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none"
        />
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap pr-2 hidden sm:inline">
          {selectedEth.oromoMonth} / {selectedEth.amharicMonth}
        </span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={lang === 'om' ? 'Kalandara Itoophiyaa bani' : 'Open Ethiopian Calendar'}
          className="px-2.5 py-2 border-l border-slate-200 dark:border-[#1E293B] text-slate-500 hover:text-[#14243A] dark:text-slate-400 dark:hover:text-white shrink-0"
        >
          <Calendar className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 font-mono-tabular">
        {formatEthiopianPartsDDMMYY(selectedEth)} E.C. · {selectedEth.oromoMonth} /{' '}
        {selectedEth.amharicMonth} {selectedEth.year}
      </div>

      {open && (
        <div className="absolute z-50 left-0 mt-1.5 w-72 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-xl p-3 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Ethiopian Month"
              value={viewMonth}
              onChange={(e) => setViewMonth(Number(e.target.value))}
              className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
            >
              {ETHIOPIAN_CALENDAR_MONTHS.map((m) => (
                <option key={m.number} value={m.number}>
                  {String(m.number).padStart(2, '0')} · {m.oromo} / {m.amharic}
                </option>
              ))}
            </select>
            <select
              aria-label="Ethiopian Year"
              value={viewYear}
              onChange={(e) => setViewYear(Number(e.target.value))}
              className="w-20 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 text-xs font-mono-tabular font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-6 gap-1">
            {Array.from({ length: daysInViewMonth }, (_, i) => i + 1).map((d) => {
              const isSelected =
                selectedEth.year === viewYear &&
                selectedEth.month === viewMonth &&
                selectedEth.day === d;
              const isToday =
                todayEth.year === viewYear &&
                todayEth.month === viewMonth &&
                todayEth.day === d;

              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    onChange(ethiopianToIsoDate(viewYear, viewMonth, d));
                    setOpen(false);
                  }}
                  className={`py-1.5 rounded-md text-xs font-mono-tabular font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#0B1F3A] text-white dark:bg-[#C6A15B] dark:text-[#0B1120]'
                      : isToday
                      ? 'border border-[#C6A15B] text-[#0B1F3A] dark:text-[#E7D5AC] bg-amber-50/70 dark:bg-amber-950/30'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B]'
                  }`}
                >
                  {String(d).padStart(2, '0')}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-[#1E293B]">
            <button
              type="button"
              onClick={() => {
                onChange(ethiopianToIsoDate(todayEth.year, todayEth.month, todayEth.day));
                setViewYear(todayEth.year);
                setViewMonth(todayEth.month);
                setOpen(false);
              }}
              className="text-[11px] font-semibold text-[#1E3A8A] dark:text-[#E7D5AC] hover:underline"
            >
              {lang === 'om' ? "Har'a / ዛሬ" : 'Today (E.C.)'} ({formatEthiopianPartsDDMMYY(todayEth)})
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              {lang === 'om' ? 'Cufi' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
