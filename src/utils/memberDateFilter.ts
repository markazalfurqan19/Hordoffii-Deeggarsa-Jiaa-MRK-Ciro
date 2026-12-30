import { Member } from '../types';
import { Language } from '../i18n';
import {
  ethiopianToIsoDate,
  gregorianToEthiopian,
  parseDateToEthiopian,
  parseEthiopianDDMMYY,
} from './ethiopianCalendar';

export type MemberDateRangePreset =
  | 'all'
  | 'this_month'
  | 'this_year'
  | 'last_30_days'
  | 'custom';

export interface MemberDateRangeFilter {
  preset: MemberDateRangePreset;
  startDate: string; // YYYY-MM-DD or ''
  endDate: string; // YYYY-MM-DD or ''
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeRecordDateToIso(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Date-only ISO string (YYYY-MM-DD)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // ISO timestamp starting with YYYY-MM-DD
  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s]/);
  if (isoPrefix) {
    return isoPrefix[1];
  }

  // Ethiopian DD/MM/YY or DD/MM/YYYY
  const eth = parseEthiopianDDMMYY(trimmed);
  if (eth) {
    return ethiopianToIsoDate(eth.year, eth.month, eth.day);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalIsoDate(parsed);
}

export function normalizeCustomBounds(
  startDate: string,
  endDate: string
): { start: string; end: string } {
  const s = (startDate || '').trim();
  const e = (endDate || '').trim();
  if (s && e && s > e) {
    return { start: e, end: s };
  }
  return { start: s, end: e };
}

export function isMemberInDateRange(
  member: Pick<Member, 'registrationDate' | 'createdAt'>,
  filter: MemberDateRangeFilter,
  nowDate: Date = new Date()
): boolean {
  if (filter.preset === 'all') {
    return true;
  }

  const regRaw = member.registrationDate || member.createdAt || '';

  if (filter.preset === 'this_month' || filter.preset === 'this_year') {
    const eth = regRaw ? parseDateToEthiopian(regRaw) : null;
    if (!eth) return false;
    const currentEth = gregorianToEthiopian(nowDate);
    if (eth.year !== currentEth.year) return false;
    if (filter.preset === 'this_month' && eth.month !== currentEth.month) return false;
    return true;
  }

  const isoDate = normalizeRecordDateToIso(regRaw);
  if (!isoDate) return false;

  if (filter.preset === 'last_30_days') {
    const endIso = toLocalIsoDate(nowDate);
    const startDt = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 29);
    const startIso = toLocalIsoDate(startDt);
    return isoDate >= startIso && isoDate <= endIso;
  }

  // Custom inclusive [start, end] range
  const { start, end } = normalizeCustomBounds(filter.startDate, filter.endDate);
  if (!start && !end) return true;
  if (start && isoDate < start) return false;
  if (end && isoDate > end) return false;
  return true;
}

export function formatMemberDateRangeLabel(
  filter: MemberDateRangeFilter,
  lang: Language,
  nowDate: Date = new Date()
): string {
  const currentEth = gregorianToEthiopian(nowDate);
  if (filter.preset === 'this_month') {
    return `${currentEth.oromoMonth} ${currentEth.year} E.C.`;
  }
  if (filter.preset === 'this_year') {
    return `${currentEth.year} E.C.`;
  }
  if (filter.preset === 'last_30_days') {
    return lang === 'om' ? 'Guyyaa 30 Darban' : 'Last 30 Days';
  }
  if (filter.preset === 'custom') {
    const { start, end } = normalizeCustomBounds(filter.startDate, filter.endDate);
    if (start && end) return `${start} → ${end}`;
    if (start) return lang === 'om' ? `${start} irraa` : `From ${start}`;
    if (end) return lang === 'om' ? `Hanga ${end}` : `Until ${end}`;
    return lang === 'om' ? 'Guyyaa Filatame' : 'Custom Range';
  }
  return lang === 'om' ? 'Yeroo Hunda' : 'All Time';
}

export function buildMemberDirectoryCsvFileName(
  filter: MemberDateRangeFilter,
  filteredCount: number,
  totalCount: number,
  nowDate: Date = new Date()
): string {
  const todayIso = toLocalIsoDate(nowDate);
  const currentEth = gregorianToEthiopian(nowDate);

  if (filter.preset === 'custom') {
    const { start, end } = normalizeCustomBounds(filter.startDate, filter.endDate);
    if (start || end) {
      const fromPart = start || 'start';
      const toPart = end || todayIso;
      return `al-furqaan-member-directory-${fromPart}_to_${toPart}.csv`;
    }
  }
  if (filter.preset === 'this_month') {
    return `al-furqaan-member-directory-${currentEth.oromoMonth.toLowerCase()}-${currentEth.year}ec.csv`;
  }
  if (filter.preset === 'this_year') {
    return `al-furqaan-member-directory-year-${currentEth.year}ec.csv`;
  }
  if (filter.preset === 'last_30_days') {
    return `al-furqaan-member-directory-last-30-days-${todayIso}.csv`;
  }

  return filteredCount < totalCount
    ? `al-furqaan-member-directory-filtered-${todayIso}.csv`
    : `al-furqaan-member-directory-${todayIso}.csv`;
}
