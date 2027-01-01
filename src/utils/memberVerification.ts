import {
  CenterSetting,
  ETHIOPIAN_MONTHS,
  Member,
  getCurrentEthiopianDate,
} from '../types';
import {
  isElapsedOrCurrentPastDay20Period,
  isPeriodBeforeMemberRegistration,
} from './financeEngine';
import { MemberSummaryReportRow } from './pdfGenerator';

export type MonthCardVisualStatus = 'paid' | 'partial' | 'unpaid_due' | 'upcoming';
export type VerificationMonthCode = 'P' | 'H' | 'U' | 'N';

export interface MemberVerificationPayload {
  version: number;
  memberId: string;
  memberName: string;
  gender: Member['gender'];
  ethiopianYear: number;
  monthlyPledgeETB: number;
  annualPledgeETB: number;
  totalContributedETB: number;
  remainingPledgeETB: number;
  paidMonthsCount: number;
  progressPct: number;
  monthStatuses: MonthCardVisualStatus[];
  monthAmounts: number[];
  issuedDateIso: string;
  centerPhone: string;
  checksum: string;
}

export interface VerificationParseResult {
  validFormat: boolean;
  authentic: boolean;
  reason?: 'empty' | 'malformed' | 'checksum_mismatch' | 'unsupported_version';
  payload?: MemberVerificationPayload;
}

const VERIFICATION_SALT = 'AL-FURQAAN-CIROO-2019-EC-VERIFY';
const DEFAULT_CENTER_PHONE = '+251991272425 / +251935097339';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function statusToChar(status: MonthCardVisualStatus): VerificationMonthCode {
  if (status === 'paid') return 'P';
  if (status === 'partial') return 'H';
  if (status === 'unpaid_due') return 'U';
  return 'N';
}

function charToStatus(ch: string): MonthCardVisualStatus {
  if (ch === 'P') return 'paid';
  if (ch === 'H') return 'partial';
  if (ch === 'U') return 'unpaid_due';
  return 'upcoming';
}

function packMonthStatuses(statuses: MonthCardVisualStatus[]): string {
  let packed = 0;
  for (let i = 0; i < statuses.length; i += 1) {
    const code =
      statuses[i] === 'paid'
        ? 0
        : statuses[i] === 'partial'
        ? 1
        : statuses[i] === 'unpaid_due'
        ? 2
        : 3;
    packed = packed * 4 + code;
  }
  return packed.toString(36);
}

function unpackMonthStatuses(encoded: string, count: number): MonthCardVisualStatus[] | null {
  if (!encoded || !/^[0-9a-z]+$/i.test(encoded)) return null;
  const val = parseInt(encoded, 36);
  const maxVal = Math.pow(4, count);
  if (!Number.isFinite(val) || val < 0 || val >= maxVal) return null;
  const out: MonthCardVisualStatus[] = new Array(count);
  let rem = val;
  for (let i = count - 1; i >= 0; i -= 1) {
    const code = rem % 4;
    rem = Math.floor(rem / 4);
    out[i] = code === 0 ? 'paid' : code === 1 ? 'partial' : code === 2 ? 'unpaid_due' : 'upcoming';
  }
  return out;
}

function encodeCompactDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return `_${escapeField(iso)}`;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 2000 || y > 2199 || m < 1 || m > 12 || d < 1 || d > 31) {
    return `_${escapeField(iso)}`;
  }
  const offset = (y - 2000) * 372 + (m - 1) * 31 + (d - 1);
  return offset.toString(36);
}

function decodeCompactDate(raw: string): string | null {
  if (!raw) return '';
  if (raw.startsWith('_')) return unescapeField(raw.slice(1));
  if (!/^[0-9a-z]+$/i.test(raw)) return null;
  const offset = parseInt(raw, 36);
  if (!Number.isFinite(offset) || offset < 0) return null;
  const y = 2000 + Math.floor(offset / 372);
  const rem = offset % 372;
  const m = Math.floor(rem / 31) + 1;
  const d = (rem % 31) + 1;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function genderToCode(gender: Member['gender']): string {
  if (gender === 'male') return 'm';
  if (gender === 'female') return 'f';
  return 'u';
}

function codeToGender(code: string): Member['gender'] {
  if (code === 'm') return 'male';
  if (code === 'f') return 'female';
  return 'unspecified';
}

function escapeField(value: string): string {
  return value.replace(/%/g, '%25').replace(/\|/g, '%7C');
}

function unescapeField(value: string): string {
  return value.replace(/%7C/gi, '|').replace(/%25/g, '%');
}

/**
 * Deterministic dual-lane FNV-1a digest formatted as `ALF-CHK-XXXXXXXX`.
 * Detects any modification to member ID, name, amounts, year, or month matrix.
 */
export function computeVerificationChecksum(canonicalBody: string): string {
  const input = `${VERIFICATION_SALT}|${canonicalBody}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i * 31) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  const hex2 = (h2 >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `ALF-CHK-${hex1}${hex2}`;
}

export function buildMemberVerificationPayload(params: {
  row: MemberSummaryReportRow;
  ethiopianYear: number;
  center?: CenterSetting;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  issuedDateIso?: string;
}): MemberVerificationPayload {
  const {
    row,
    ethiopianYear,
    center,
    nowEth = getCurrentEthiopianDate(),
    issuedDateIso = new Date().toISOString().slice(0, 10),
  } = params;

  const monthlyPledge = Math.max(0, Number(row.monthlyPledgeETB) || 0);
  let paidMonthsCount = 0;

  const monthAmounts: number[] = [];
  const monthStatuses: MonthCardVisualStatus[] = ETHIOPIAN_MONTHS.map((month) => {
    const amountETB = Math.max(0, Number(row.monthAmounts[month]) || 0);
    monthAmounts.push(Math.round(amountETB));
    const isElapsedOrPastDay20 = isElapsedOrCurrentPastDay20Period(
      ethiopianYear,
      month,
      nowEth
    );

    if (amountETB > 0) {
      paidMonthsCount += 1;
      return monthlyPledge > 0 && amountETB < monthlyPledge ? 'partial' : 'paid';
    }
    if (isPeriodBeforeMemberRegistration(row.member, ethiopianYear, month)) {
      return 'upcoming';
    }
    if (monthlyPledge > 0 && isElapsedOrPastDay20) {
      return 'unpaid_due';
    }
    return 'upcoming';
  });

  const eligibleMonthsCount = ETHIOPIAN_MONTHS.filter(
    (month, idx) =>
      monthAmounts[idx] > 0 || !isPeriodBeforeMemberRegistration(row.member, ethiopianYear, month)
  ).length;
  const progressPct =
    eligibleMonthsCount > 0
      ? Math.round((paidMonthsCount / eligibleMonthsCount) * 1000) / 10
      : 0;
  const centerPhone = (center?.phone || DEFAULT_CENTER_PHONE).trim();

  const normalizedGender: NonNullable<Member['gender']> =
    row.member.gender === 'male' || row.member.gender === 'female'
      ? row.member.gender
      : 'unspecified';

  const body = buildCanonicalBodyV2({
    memberId: row.memberId,
    memberName: row.memberName,
    gender: normalizedGender,
    ethiopianYear,
    monthlyPledgeETB: Math.round(row.monthlyPledgeETB),
    annualPledgeETB: Math.round(row.annualPledgeETB),
    totalContributedETB: Math.round(row.totalContributedETB),
    remainingPledgeETB: Math.round(row.remainingPledgeETB),
    monthStatuses,
    monthAmounts,
    issuedDateIso,
    centerPhone,
  });

  return {
    version: 2,
    memberId: row.memberId,
    memberName: row.memberName,
    gender: normalizedGender,
    ethiopianYear,
    monthlyPledgeETB: Math.round(row.monthlyPledgeETB),
    annualPledgeETB: Math.round(row.annualPledgeETB),
    totalContributedETB: Math.round(row.totalContributedETB),
    remainingPledgeETB: Math.round(row.remainingPledgeETB),
    paidMonthsCount,
    progressPct,
    monthStatuses,
    monthAmounts,
    issuedDateIso,
    centerPhone,
    checksum: computeVerificationChecksum(body),
  };
}

function buildCanonicalBodyV2(fields: {
  memberId: string;
  memberName: string;
  gender: Member['gender'];
  ethiopianYear: number;
  monthlyPledgeETB: number;
  annualPledgeETB: number;
  totalContributedETB: number;
  remainingPledgeETB: number;
  monthStatuses: MonthCardVisualStatus[];
  monthAmounts: number[];
  issuedDateIso: string;
  centerPhone: string;
}): string {
  const mp = Math.max(0, Math.round(fields.monthlyPledgeETB));
  const ap = Math.max(0, Math.round(fields.annualPledgeETB));
  const tc = Math.max(0, Math.round(fields.totalContributedETB));
  const rm = Math.max(0, Math.round(fields.remainingPledgeETB));
  const packedStatuses = packMonthStatuses(fields.monthStatuses);

  const amountChunks = fields.monthAmounts.map((rawAmt, idx) => {
    const amt = Math.max(0, Math.round(rawAmt));
    const st = fields.monthStatuses[idx];
    if (st === 'paid' && amt === mp) return '';
    if ((st === 'unpaid_due' || st === 'upcoming') && amt === 0) return '';
    return amt.toString(36);
  });
  const encodedAmounts = amountChunks.every((c) => c === '') ? '' : amountChunks.join(',');

  const annualStr = ap === mp * 12 ? '' : ap.toString(36);
  const remStr = rm === Math.max(0, ap - tc) ? '' : rm.toString(36);
  const phoneStr = fields.centerPhone.trim() === DEFAULT_CENTER_PHONE ? '' : escapeField(fields.centerPhone.trim());

  return [
    '2',
    escapeField(fields.memberId),
    escapeField(fields.memberName),
    genderToCode(fields.gender),
    Math.max(0, Math.round(fields.ethiopianYear)).toString(36),
    mp.toString(36),
    annualStr,
    tc.toString(36),
    remStr,
    packedStatuses,
    encodedAmounts,
    encodeCompactDate(fields.issuedDateIso),
    phoneStr,
  ].join('|');
}

export function buildMemberVerificationToken(params: {
  row: MemberSummaryReportRow;
  ethiopianYear: number;
  center?: CenterSetting;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  issuedDateIso?: string;
}): string {
  const payload = buildMemberVerificationPayload(params);
  const body = buildCanonicalBodyV2(payload);
  const hex8 = payload.checksum.replace(/^ALF-CHK-/, '');
  const signed = `${body}|${hex8}`;
  return toBase64Url(encodeUtf8(signed));
}

export function buildMemberVerificationUrl(params: {
  row: MemberSummaryReportRow;
  ethiopianYear: number;
  center?: CenterSetting;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  issuedDateIso?: string;
  origin?: string;
}): string {
  const token = buildMemberVerificationToken(params);
  const baseOrigin =
    params.origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://hordoffii-deeggarsa-ji-aa-markaz-al-furqaan.ai.studio/');
  const separator = baseOrigin.includes('?') ? '&' : '?';
  return `${baseOrigin}${separator}verify=${token}`;
}

export function parseMemberVerificationToken(rawToken: string): VerificationParseResult {
  const token = (rawToken || '').trim();
  if (!token) {
    return { validFormat: false, authentic: false, reason: 'empty' };
  }

  let decoded: string;
  try {
    decoded = decodeUtf8(fromBase64Url(token));
  } catch {
    return { validFormat: false, authentic: false, reason: 'malformed' };
  }

  const parts = decoded.split('|');

  if (parts[0] === '2') {
    if (parts.length !== 14) {
      return { validFormat: false, authentic: false, reason: 'malformed' };
    }
    const [
      ,
      rawId,
      rawName,
      genderCode,
      yearB36,
      mpB36,
      apB36,
      tcB36,
      rmB36,
      packedStatuses,
      encodedAmounts,
      compactDate,
      rawPhone,
      hex8,
    ] = parts;

    const ethiopianYear = parseInt(yearB36, 36);
    const monthlyPledgeETB = parseInt(mpB36, 36);
    const totalContributedETB = parseInt(tcB36, 36);
    const annualPledgeETB = apB36 === '' ? monthlyPledgeETB * 12 : parseInt(apB36, 36);
    const remainingPledgeETB =
      rmB36 === '' ? Math.max(0, annualPledgeETB - totalContributedETB) : parseInt(rmB36, 36);
    const monthStatuses = unpackMonthStatuses(packedStatuses, ETHIOPIAN_MONTHS.length);
    const issuedDateIso = decodeCompactDate(compactDate);

    if (
      !Number.isFinite(ethiopianYear) ||
      !Number.isFinite(monthlyPledgeETB) ||
      !Number.isFinite(annualPledgeETB) ||
      !Number.isFinite(totalContributedETB) ||
      !Number.isFinite(remainingPledgeETB) ||
      !monthStatuses ||
      issuedDateIso === null ||
      !/^[0-9A-F]{8}$/i.test(hex8)
    ) {
      return { validFormat: false, authentic: false, reason: 'malformed' };
    }

    const amountChunks =
      encodedAmounts === ''
        ? new Array<string>(ETHIOPIAN_MONTHS.length).fill('')
        : encodedAmounts.split(',');
    if (amountChunks.length !== ETHIOPIAN_MONTHS.length) {
      return { validFormat: false, authentic: false, reason: 'malformed' };
    }

    const monthAmounts = amountChunks.map((chunk, idx) => {
      if (chunk === '') {
        return monthStatuses[idx] === 'paid' ? monthlyPledgeETB : 0;
      }
      return parseInt(chunk, 36);
    });
    if (monthAmounts.some((n) => !Number.isFinite(n) || n < 0)) {
      return { validFormat: false, authentic: false, reason: 'malformed' };
    }

    const paidMonthsCount = monthStatuses.filter((s) => s === 'paid' || s === 'partial').length;
    const canonicalBody = parts.slice(0, 13).join('|');
    const expectedChecksum = computeVerificationChecksum(canonicalBody);
    const providedChecksum = `ALF-CHK-${hex8.toUpperCase()}`;
    const authentic = providedChecksum === expectedChecksum;

    return {
      validFormat: true,
      authentic,
      reason: authentic ? undefined : 'checksum_mismatch',
      payload: {
        version: 2,
        memberId: unescapeField(rawId),
        memberName: unescapeField(rawName),
        gender: codeToGender(genderCode),
        ethiopianYear,
        monthlyPledgeETB,
        annualPledgeETB,
        totalContributedETB,
        remainingPledgeETB,
        paidMonthsCount,
        progressPct: Math.round((paidMonthsCount / 12) * 1000) / 10,
        monthStatuses,
        monthAmounts,
        issuedDateIso,
        centerPhone: rawPhone === '' ? DEFAULT_CENTER_PHONE : unescapeField(rawPhone),
        checksum: providedChecksum,
      },
    };
  }

  // Legacy v1 format support (15 pipe-delimited fields)
  if (parts.length !== 15) {
    return { validFormat: false, authentic: false, reason: 'malformed' };
  }

  const [
    verStr,
    rawId,
    rawName,
    genderCode,
    yearStr,
    mpStr,
    apStr,
    tcStr,
    rmStr,
    pmStr,
    statusStr,
    amountsStr,
    rawIssued,
    rawPhone,
    providedChecksum,
  ] = parts;

  const version = Number(verStr);
  if (version !== 1) {
    return { validFormat: false, authentic: false, reason: 'unsupported_version' };
  }

  const ethiopianYear = Number(yearStr);
  const monthlyPledgeETB = Number(mpStr);
  const annualPledgeETB = Number(apStr);
  const totalContributedETB = Number(tcStr);
  const remainingPledgeETB = Number(rmStr);
  const paidMonthsCount = Number(pmStr);

  if (
    !Number.isFinite(ethiopianYear) ||
    !Number.isFinite(monthlyPledgeETB) ||
    !Number.isFinite(annualPledgeETB) ||
    !Number.isFinite(totalContributedETB) ||
    !Number.isFinite(remainingPledgeETB) ||
    !Number.isFinite(paidMonthsCount) ||
    statusStr.length !== ETHIOPIAN_MONTHS.length
  ) {
    return { validFormat: false, authentic: false, reason: 'malformed' };
  }

  const monthAmountsRaw = amountsStr.split(',');
  if (monthAmountsRaw.length !== ETHIOPIAN_MONTHS.length) {
    return { validFormat: false, authentic: false, reason: 'malformed' };
  }

  const monthAmounts = monthAmountsRaw.map((chunk) => parseInt(chunk || '0', 36));
  if (monthAmounts.some((n) => !Number.isFinite(n) || n < 0)) {
    return { validFormat: false, authentic: false, reason: 'malformed' };
  }

  const monthStatuses = Array.from(statusStr).map(charToStatus);
  const canonicalBody = parts.slice(0, 14).join('|');
  const expectedChecksum = computeVerificationChecksum(canonicalBody);
  const authentic = providedChecksum === expectedChecksum;

  const payload: MemberVerificationPayload = {
    version,
    memberId: unescapeField(rawId),
    memberName: unescapeField(rawName),
    gender: codeToGender(genderCode),
    ethiopianYear,
    monthlyPledgeETB,
    annualPledgeETB,
    totalContributedETB,
    remainingPledgeETB,
    paidMonthsCount,
    progressPct: Math.round((paidMonthsCount / 12) * 1000) / 10,
    monthStatuses,
    monthAmounts,
    issuedDateIso: unescapeField(rawIssued),
    centerPhone: unescapeField(rawPhone),
    checksum: providedChecksum,
  };

  return {
    validFormat: true,
    authentic,
    reason: authentic ? undefined : 'checksum_mismatch',
    payload,
  };
}

/**
 * Extracts a member verification token from a scanned QR URL (e.g. `https://.../?verify=...`),
 * query string (`?verify=...`), or raw base64url verification token string.
 */
export function extractVerificationTokenFromScan(rawScanText: string): string | null {
  const trimmed = (rawScanText || '').trim();
  if (!trimmed) return null;

  // Try parsing full URL or relative query string with a `verify` parameter
  if (trimmed.includes('verify=')) {
    try {
      const url = trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? new URL(trimmed)
        : new URL(trimmed.startsWith('?') ? `https://verify.local/${trimmed}` : `https://verify.local/?${trimmed.split('?')[1] || trimmed}`);
      const token = url.searchParams.get('verify')?.trim();
      if (token) return token;
    } catch {
      const match = /[?&]verify=([^&#\s]+)/i.exec(trimmed);
      if (match?.[1]) {
        try {
          return decodeURIComponent(match[1]).trim();
        } catch {
          return match[1].trim();
        }
      }
    }
  }

  // Fallback: check if the scanned text itself is a raw valid verification token
  if (/^[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
    const parsed = parseMemberVerificationToken(trimmed);
    if (parsed.validFormat) {
      return trimmed;
    }
  }

  return null;
}

