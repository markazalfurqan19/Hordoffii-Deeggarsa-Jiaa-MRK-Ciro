export interface EthiopianCalendarMonthInfo {
  number: number; // 1..13
  oromo: string;
  amharic: string;
  amharicLatin: string;
}

export const ETHIOPIAN_CALENDAR_MONTHS: readonly EthiopianCalendarMonthInfo[] = [
  { number: 1, oromo: 'Fulbaana', amharic: 'መስከረም', amharicLatin: 'Meskerem' },
  { number: 2, oromo: 'Onkololeessa', amharic: 'ጥቅምት', amharicLatin: 'Tikimt' },
  { number: 3, oromo: 'Sadaasa', amharic: 'ኅዳር', amharicLatin: 'Hidar' },
  { number: 4, oromo: 'Muddee', amharic: 'ታኅሣሥ', amharicLatin: 'Tahsas' },
  { number: 5, oromo: 'Amajjii', amharic: 'ጥር', amharicLatin: 'Tir' },
  { number: 6, oromo: 'Guraandhala', amharic: 'የካቲት', amharicLatin: 'Yekatit' },
  { number: 7, oromo: 'Bitootessa', amharic: 'መጋቢት', amharicLatin: 'Megabit' },
  { number: 8, oromo: 'Ebla', amharic: 'ሚያዝያ', amharicLatin: 'Miazia' },
  { number: 9, oromo: 'Caamsaa', amharic: 'ግንቦት', amharicLatin: 'Ginbot' },
  { number: 10, oromo: 'Waxabajjii', amharic: 'ሰኔ', amharicLatin: 'Sene' },
  { number: 11, oromo: 'Adoolessa', amharic: 'ሐምሌ', amharicLatin: 'Hamle' },
  { number: 12, oromo: 'Hagayya', amharic: 'ነሐሴ', amharicLatin: 'Nehase' },
  { number: 13, oromo: 'Qaammee', amharic: 'ጳጉሜን', amharicLatin: 'Pagume' },
] as const;

export interface EthiopianDateParts {
  day: number; // 1..30 (or 1..5/6 for Qaammee)
  month: number; // 1..13
  year: number; // e.g. 2019
  oromoMonth: string;
  amharicMonth: string;
  amharicLatinMonth: string;
}

// Canonical Ethiopian Calendar JDN epoch (Beyene & Kudlek): Meskerem 1, 0001 E.C. = JDN 1724221
const JD_ETH_OFFSET = 1723856;

export function isEthiopianLeapYear(ethYear: number): boolean {
  return (((ethYear % 4) + 4) % 4) === 3;
}

export function getEthiopianMonthDays(ethYear: number, ethMonth: number): number {
  if (ethMonth === 13) {
    return isEthiopianLeapYear(ethYear) ? 6 : 5;
  }
  return 30;
}

export function getEthiopianMonthInfo(ethMonth: number): EthiopianCalendarMonthInfo {
  const idx = Math.min(12, Math.max(0, Math.floor(ethMonth) - 1));
  return ETHIOPIAN_CALENDAR_MONTHS[idx];
}

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const yy = year + 4800 - a;
  const mm = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * mm + 2) / 5) +
    365 * yy +
    Math.floor(yy / 4) -
    Math.floor(yy / 100) +
    Math.floor(yy / 400) -
    32045
  );
}

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

function jdnToEthiopianParts(jdn: number): EthiopianDateParts {
  const r = (jdn - JD_ETH_OFFSET) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year =
    4 * Math.floor((jdn - JD_ETH_OFFSET) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  const info = getEthiopianMonthInfo(month);
  return {
    day,
    month,
    year,
    oromoMonth: info.oromo,
    amharicMonth: info.amharic,
    amharicLatinMonth: info.amharicLatin,
  };
}

function ethiopianToJdn(ethYear: number, ethMonth: number, ethDay: number): number {
  return (
    JD_ETH_OFFSET +
    365 +
    365 * (ethYear - 1) +
    Math.floor(ethYear / 4) +
    30 * ethMonth +
    ethDay -
    31
  );
}

export function gregorianToEthiopian(date: Date = new Date()): EthiopianDateParts {
  const jdn = gregorianToJdn(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return jdnToEthiopianParts(jdn);
}

export function ethiopianToGregorian(
  ethYear: number,
  ethMonth: number,
  ethDay: number
): { year: number; month: number; day: number } {
  const maxDay = getEthiopianMonthDays(ethYear, ethMonth);
  const safeMonth = Math.min(13, Math.max(1, Math.floor(ethMonth)));
  const safeDay = Math.min(maxDay, Math.max(1, Math.floor(ethDay)));
  return jdnToGregorian(ethiopianToJdn(ethYear, safeMonth, safeDay));
}

export function ethiopianToIsoDate(ethYear: number, ethMonth: number, ethDay: number): string {
  const g = ethiopianToGregorian(ethYear, ethMonth, ethDay);
  return `${String(g.year).padStart(4, '0')}-${String(g.month).padStart(2, '0')}-${String(
    g.day
  ).padStart(2, '0')}`;
}

export function formatEthiopianPartsDDMMYY(
  parts: Pick<EthiopianDateParts, 'day' | 'month' | 'year'>,
  shortYear = true
): string {
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  const yy = shortYear ? String(parts.year).slice(-2).padStart(2, '0') : String(parts.year);
  return `${dd}/${mm}/${yy}`;
}

export function parseEthiopianDDMMYY(
  raw: string,
  referenceCentury = 2000
): EthiopianDateParts | null {
  const cleaned = raw.trim();
  const match = cleaned.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const rawYear = Number(match[3]);
  const year = match[3].length === 2 ? referenceCentury + rawYear : rawYear;

  if (month < 1 || month > 13) return null;
  const maxDays = getEthiopianMonthDays(year, month);
  if (day < 1 || day > maxDays) return null;

  const info = getEthiopianMonthInfo(month);
  return {
    day,
    month,
    year,
    oromoMonth: info.oromo,
    amharicMonth: info.amharic,
    amharicLatinMonth: info.amharicLatin,
  };
}

export function parseDateToEthiopian(input?: string | Date | null): EthiopianDateParts | null {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return gregorianToEthiopian(input);
  }

  const trimmed = input.trim();
  if (!trimmed) return null;

  // Date-only ISO string (YYYY-MM-DD): parse directly without UTC timezone shift
  const isoDateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const y = Number(isoDateOnly[1]);
    const m = Number(isoDateOnly[2]);
    const d = Number(isoDateOnly[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return jdnToEthiopianParts(gregorianToJdn(y, m, d));
    }
  }

  // Already formatted Ethiopian DD/MM/YY or DD/MM/YYYY
  const ethDirect = parseEthiopianDDMMYY(trimmed);
  if (ethDirect) return ethDirect;

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return gregorianToEthiopian(parsed);
}

export function formatEthiopianDate(
  input?: string | Date | null,
  options?: {
    shortYear?: boolean;
    includeTime?: boolean;
    withMonthName?: boolean;
    asciiSafe?: boolean;
    fallback?: string;
  }
): string {
  const {
    shortYear = true,
    includeTime = false,
    withMonthName = false,
    asciiSafe = false,
    fallback = '—',
  } = options || {};

  const parts = parseDateToEthiopian(input);
  if (!parts) return fallback;

  let formatted = formatEthiopianPartsDDMMYY(parts, shortYear);

  if (withMonthName) {
    const monthLabel = asciiSafe
      ? `${parts.oromoMonth} / ${parts.amharicLatinMonth}`
      : `${parts.oromoMonth} / ${parts.amharicMonth}`;
    formatted = `${formatted} (${monthLabel})`;
  }

  if (includeTime) {
    const dt = input instanceof Date ? input : typeof input === 'string' ? new Date(input) : null;
    if (dt && !Number.isNaN(dt.getTime()) && (input instanceof Date || /T|\d{2}:\d{2}/.test(String(input)))) {
      const hh = String(dt.getHours()).padStart(2, '0');
      const min = String(dt.getMinutes()).padStart(2, '0');
      formatted = `${formatted} ${hh}:${min}`;
    }
  }

  return formatted;
}
