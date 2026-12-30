import {
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MemberStatus,
  SCHEMA_LIMITS,
  getCurrentEthiopianDate,
} from '../types';
import {
  extractMemberCodeSequence,
  formatMemberCode,
  getHighestMemberCodeSequence,
} from './financeEngine';

export interface ParsedPaidMonth {
  ethiopianMonth: string;
  ethiopianYear: number;
  amountETB: number;
}

export interface ParsedImportMemberRow {
  rowNumber: number;
  memberId: string;
  fullName: string;
  phoneNumber: string;
  category: MemberCategory;
  email: string;
  city: string;
  registrationDate?: string;
  monthlyPledgeETB: number;
  status: MemberStatus;
  paidMonths: ParsedPaidMonth[];
  isUpdate: boolean;
  error?: string;
}

export type NewMemberInput = Omit<
  Member,
  'id' | 'halqa' | 'createdBy' | 'createdByEmail' | 'createdAt' | 'updatedAt'
> & {
  paidMonths?: ParsedPaidMonth[];
};

/**
 * Decodes uploaded CSV bytes cleanly as UTF-8, falling back to Windows-1252
 * when spreadsheet exports contain smart quotes or ellipsis bytes.
 */
export function decodeCSVBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function parseCSVRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      current = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  row.push(current.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeCategory(raw: string | undefined): MemberCategory {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'student' || val === 'barataa') return 'student';
  if (val === 'merchant' || val === 'daldalaa' || val === 'business' || val === 'trader') return 'merchant';
  if (
    val === 'gov_employee' ||
    val === 'gov' ||
    val === 'government' ||
    val.includes('mootummaa') ||
    val.includes('government')
  ) {
    return 'gov_employee';
  }
  if (
    val === 'self_employed' ||
    val === 'self' ||
    val.includes('dhunfaa') ||
    val.includes('private')
  ) {
    return 'self_employed';
  }
  if (val === 'ngo') return 'ngo';
  if (val === 'teacher' || val === 'barsiisaa' || val === 'ustaz' || val === 'ustaaz') return 'teacher';
  if (val === 'supporter' || val === 'deeggaraa') return 'supporter';
  return 'other';
}

function normalizeStatus(raw: string | undefined): MemberStatus {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'semi_annual' || val.includes('6') || val === '6m' || val === 'biannual') {
    return 'semi_annual';
  }
  if (val === 'annual' || val === 'yearly' || val.includes('wagg')) {
    return 'annual';
  }
  if (val === 'inactive' || val === 'dhaabbataa') return 'inactive';
  if (val === 'suspended' || val === 'dhorkame') return 'suspended';
  if (val === 'active' || val === 'sochii irra') return 'active';
  return 'monthly';
}

function cleanPhoneFromCSV(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\uFFFD/g, '');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 9) {
    if (digits.length === 9 && digits.startsWith('9')) {
      return `0${digits}`;
    }
    return trimmed.slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
  }
  return 'N/A';
}

function matchEthiopianMonthColumn(
  rawHeader: string,
  defaultYear: number
): { ethiopianMonth: string; ethiopianYear: number } | null {
  const cleaned = rawHeader.trim().replace(/\s+/g, ' ');
  const lower = cleaned.toLowerCase();
  const matchedMonth = ETHIOPIAN_MONTHS.find((m) => lower.includes(m.toLowerCase()));
  if (!matchedMonth) return null;

  const yearMatch = cleaned.match(/\b(20\d{2})\b/);
  const ethiopianYear = yearMatch ? Number(yearMatch[1]) : defaultYear;
  return { ethiopianMonth: matchedMonth, ethiopianYear };
}

function normalizeRegistrationDate(raw: string | undefined): string | undefined {
  const val = (raw || '').trim();
  if (!val) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const slashMatch = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, '0');
    const month = slashMatch[2].padStart(2, '0');
    const yearRaw = slashMatch[3];
    const year = yearRaw.length === 2 ? `20${yearRaw}` : yearRaw;
    return `${year}-${month}-${day}`;
  }
  return val.slice(0, 64);
}

export function revalidateParsedImportRows(
  rows: ParsedImportMemberRow[],
  existingMembers: Member[],
  allowUpdateExisting: boolean = true
): ParsedImportMemberRow[] {
  const existingByCode = new Map<string, Member>();
  existingMembers.forEach((m) => existingByCode.set(m.memberId.trim().toUpperCase(), m));
  const seenInCsv = new Set<string>();

  return rows.map((row, idx) => {
    const memberId = row.memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE);
    const upperCode = memberId.toUpperCase();
    const fullName = row.fullName.trim().slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
    const monthlyPledgeETB = Number(row.monthlyPledgeETB);
    const existingMatch = memberId ? existingByCode.get(upperCode) : undefined;
    const isUpdate = Boolean(existingMatch && allowUpdateExisting);

    let error: string | undefined;
    if (!memberId) {
      error = 'Missing MemberID';
    } else if (!fullName) {
      error = 'Missing FullName';
    } else if (Number.isNaN(monthlyPledgeETB) || monthlyPledgeETB < 0) {
      error = 'Invalid MonthlyPledgeETB';
    } else if (existingMatch && !allowUpdateExisting) {
      error = `Duplicate MemberID (${memberId})`;
    } else if (seenInCsv.has(upperCode)) {
      error = `Duplicate in CSV (${memberId})`;
    }

    if (!error) {
      seenInCsv.add(upperCode);
    }

    return {
      ...row,
      rowNumber: row.rowNumber || idx + 2,
      memberId,
      fullName,
      phoneNumber: (row.phoneNumber.trim() || 'N/A').slice(0, SCHEMA_LIMITS.MEMBER_PHONE),
      email: row.email.trim().slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
      city: row.city.trim().slice(0, SCHEMA_LIMITS.MEMBER_CITY),
      monthlyPledgeETB: Number.isNaN(monthlyPledgeETB) ? 0 : monthlyPledgeETB,
      paidMonths: row.paidMonths.filter((pm) => Number.isFinite(pm.amountETB) && pm.amountETB > 0),
      isUpdate,
      error,
    };
  });
}

export function parseMembersCSV(
  csvText: string,
  existingMembers: Member[],
  allowUpdateExisting: boolean = true,
  sharedSequence: number = 0
): ParsedImportMemberRow[] {
  const rawRows = parseCSVRows(csvText);
  if (rawRows.length < 2) return [];

  const defaultEthYear = getCurrentEthiopianDate().year;
  const rawHeaders = rawRows[0];
  const headers = rawHeaders.map(normalizeHeaderKey);
  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const idxMemberId = findCol(['memberid', 'membercode', 'code', 'id', 'koodiimiseensaa']);
  const idxFullName = findCol(['fullname', 'name', 'membername', 'maqaaguutuu', 'maqaa']);
  const idxPhone = findCol(['phonenumber', 'phone', 'mobile', 'tel', 'bilbila']);
  const idxCategory = findCol(['category', 'occupation', 'type', 'gosamiseensaa', 'hojiimiseensaa', 'hojii', 'gosa']);
  const idxEmail = findCol(['email', 'imeelii', 'mail']);
  const idxCity = findCol(['city', 'address', 'location', 'magaalaa', 'teessoo']);
  const idxRegDate = findCol(['registrationdate', 'regdate', 'guyyaagalmee', 'joineddate']);
  const idxPledge = findCol(['monthlypledgeetb', 'monthlypledge', 'pledge', 'amount', 'amountetb', 'waadaa']);
  const idxStatus = findCol(['status', 'schedule', 'frequency', 'haala', 'haalahirmaannaa']);

  const monthColumns: { index: number; ethiopianMonth: string; ethiopianYear: number }[] = [];
  rawHeaders.forEach((hdr, index) => {
    const matched = matchEthiopianMonthColumn(hdr, defaultEthYear);
    if (matched) {
      monthColumns.push({ index, ...matched });
    }
  });

  const existingByCode = new Map<string, Member>();
  existingMembers.forEach((m) => existingByCode.set(m.memberId.trim().toUpperCase(), m));

  const dataRows = rawRows.slice(1);
  let maxExplicitImportedSeq = 0;
  const explicitCodesInCsv = new Set<string>();
  if (idxMemberId >= 0) {
    for (const cells of dataRows) {
      const rawCode = (cells[idxMemberId] || '').trim();
      if (rawCode) {
        explicitCodesInCsv.add(rawCode.toUpperCase());
        const seq = extractMemberCodeSequence(rawCode);
        if (seq !== null && seq > maxExplicitImportedSeq) {
          maxExplicitImportedSeq = seq;
        }
      }
    }
  }

  const seenAutoCodes = new Set<string>();
  const safeShared = Number.isFinite(sharedSequence) ? Math.max(0, Math.floor(sharedSequence)) : 0;
  let autoSeq =
    Math.max(getHighestMemberCodeSequence(existingMembers), maxExplicitImportedSeq, safeShared) + 1;

  const nextAutoCode = (): string => {
    let candidate = formatMemberCode(autoSeq);
    while (
      existingByCode.has(candidate.toUpperCase()) ||
      explicitCodesInCsv.has(candidate.toUpperCase()) ||
      seenAutoCodes.has(candidate.toUpperCase())
    ) {
      autoSeq += 1;
      candidate = formatMemberCode(autoSeq);
    }
    autoSeq += 1;
    seenAutoCodes.add(candidate.toUpperCase());
    return candidate;
  };

  const rawParsed: ParsedImportMemberRow[] = dataRows.map((cells, index) => {
    const rowNumber = index + 2;
    const rawMemberId = idxMemberId >= 0 ? (cells[idxMemberId] || '').trim() : '';
    const memberId = (rawMemberId || nextAutoCode()).slice(0, SCHEMA_LIMITS.MEMBER_CODE);
    const existingMatch = existingByCode.get(memberId.toUpperCase());

    const fullName = (idxFullName >= 0 ? cells[idxFullName] || '' : '')
      .replace(/\uFFFD/g, "'")
      .trim()
      .slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);

    const rawPhone = idxPhone >= 0 ? cells[idxPhone] : '';
    let phoneNumber = cleanPhoneFromCSV(rawPhone);
    if (phoneNumber === 'N/A' && existingMatch?.phoneNumber && existingMatch.phoneNumber !== 'N/A') {
      phoneNumber = existingMatch.phoneNumber;
    }

    const category = normalizeCategory(idxCategory >= 0 ? cells[idxCategory] : undefined);
    const email = (idxEmail >= 0 ? cells[idxEmail] || '' : '')
      .trim()
      .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL);
    const city = (idxCity >= 0 ? cells[idxCity] || '' : '')
      .trim()
      .slice(0, SCHEMA_LIMITS.MEMBER_CITY);
    const registrationDate = normalizeRegistrationDate(
      idxRegDate >= 0 ? cells[idxRegDate] : undefined
    );
    const rawPledge = idxPledge >= 0 ? (cells[idxPledge] || '').replace(/[^\d.]/g, '') : '';
    const monthlyPledgeETB = rawPledge ? Number(rawPledge) : 0;
    const status = normalizeStatus(idxStatus >= 0 ? cells[idxStatus] : undefined);

    const paidMonths: ParsedPaidMonth[] = [];
    for (const mc of monthColumns) {
      const rawCell = mc.index < cells.length ? (cells[mc.index] || '').replace(/[^\d.]/g, '') : '';
      const val = rawCell ? Number(rawCell) : 0;
      if (Number.isFinite(val) && val > 0) {
        paidMonths.push({
          ethiopianMonth: mc.ethiopianMonth,
          ethiopianYear: mc.ethiopianYear,
          amountETB: val,
        });
      }
    }

    return {
      rowNumber,
      memberId,
      fullName,
      phoneNumber,
      category,
      email,
      city,
      registrationDate,
      monthlyPledgeETB: Number.isNaN(monthlyPledgeETB) ? 0 : monthlyPledgeETB,
      status,
      paidMonths,
      isUpdate: false,
    };
  });

  return revalidateParsedImportRows(rawParsed, existingMembers, allowUpdateExisting);
}

export function downloadMembersImportTemplate() {
  const headers = [
    'MemberID',
    'FullName',
    'PhoneNumber',
    'Category',
    'Email',
    'Address',
    'MonthlyPledgeETB',
    'Status',
    ...ETHIOPIAN_MONTHS.map((m) => `${m} ${getCurrentEthiopianDate().year}`),
  ];
  const sampleRows = [
    ['ALF-M-101', 'Ahmad Muhammad', '+251911223344', 'merchant', 'ahmad@example.com', 'Finfinnee', '500', 'monthly', '500', '500', ...Array(10).fill('')],
    ['ALF-M-102', 'Faaxumaa Aliyyii', '+251922334455', 'student', '', 'Adaamaa', '300', 'semi_annual', '300', '', ...Array(10).fill('')],
    ['ALF-M-103', 'Ibraahim Abdallaa', '+251933445566', 'gov_employee', 'ibrahim@example.com', 'Jimma', '1000', 'annual', '1000', '1000', ...Array(10).fill('')],
  ];
  const csv = [headers.join(','), ...sampleRows.map((r) => r.join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'al-furqaan-members-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}
