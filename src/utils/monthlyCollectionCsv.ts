import { ObligationStatus } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { ComputedMemberObligation, addETB } from './financeEngine';

export interface MonthlyCollectionCsvOptions {
  rows: ComputedMemberObligation[];
  ethiopianMonth: string;
  ethiopianYear: number;
  statusFilter: 'all' | ObligationStatus;
  lang: Language;
  searchQuery?: string;
}

export function escapeMonthlyCsvCell(value: string | number | undefined | null): string {
  const s = String(value ?? '');
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function slugifyFilePart(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function buildMonthlyCollectionCsvFileName(opts: {
  ethiopianMonth: string;
  ethiopianYear: number;
  statusFilter: 'all' | ObligationStatus;
  searchQuery?: string;
}): string {
  const monthPart = slugifyFilePart(opts.ethiopianMonth) || 'month';
  const statusPart = slugifyFilePart(opts.statusFilter) || 'all';
  const searchSlug = opts.searchQuery ? slugifyFilePart(opts.searchQuery).slice(0, 24) : '';
  const base = `Al-Furqaan-Monthly-Collection-${monthPart}-${opts.ethiopianYear}-EC-${statusPart}`;
  return `${searchSlug ? `${base}-${searchSlug}` : base}.csv`;
}

export function buildMonthlyCollectionCSV(opts: MonthlyCollectionCsvOptions): string {
  const t = TRANSLATIONS[opts.lang];
  const headers = [
    '#',
    'MemberID',
    'FullName',
    'PhoneNumber',
    'PledgeReference',
    'EthiopianMonth',
    'EthiopianYear',
    'ExpectedETB',
    'PaidETB',
    'PendingVerificationETB',
    'RemainingBalanceETB',
    'Status',
    'ReceiptNumbers',
  ];

  let totalExpected = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalRemaining = 0;

  const dataRows = opts.rows.map((row, idx) => {
    totalExpected = addETB(totalExpected, row.expectedAmountETB);
    totalPaid = addETB(totalPaid, row.paidAmountETB);
    totalPending = addETB(totalPending, row.pendingAmountETB);
    totalRemaining = addETB(totalRemaining, row.remainingAmountETB);

    const receiptNumbers = row.payments
      .filter((p) => p.status !== 'voided')
      .map((p) => p.receiptNumber)
      .filter(Boolean)
      .join('; ');

    return [
      idx + 1,
      escapeMonthlyCsvCell(row.member.memberId),
      escapeMonthlyCsvCell(row.member.fullName),
      escapeMonthlyCsvCell(row.member.phoneNumber),
      escapeMonthlyCsvCell(row.pledge?.pledgeReference || ''),
      escapeMonthlyCsvCell(opts.ethiopianMonth),
      opts.ethiopianYear,
      row.expectedAmountETB,
      row.paidAmountETB,
      row.pendingAmountETB,
      row.remainingAmountETB,
      escapeMonthlyCsvCell(t.obligationStatus[row.status]),
      escapeMonthlyCsvCell(receiptNumbers),
    ].join(',');
  });

  const totalLabel =
    opts.lang === 'om'
      ? `Waliigala (${opts.rows.length})`
      : `Total (${opts.rows.length})`;

  const totalRow = [
    '',
    'TOTAL',
    escapeMonthlyCsvCell(totalLabel),
    '',
    '',
    escapeMonthlyCsvCell(opts.ethiopianMonth),
    opts.ethiopianYear,
    totalExpected,
    totalPaid,
    totalPending,
    totalRemaining,
    '',
    '',
  ].join(',');

  return `\uFEFF${[headers.join(','), ...dataRows, totalRow].join('\n')}`;
}

export function downloadMonthlyCollectionCSV(opts: MonthlyCollectionCsvOptions): string {
  const csv = buildMonthlyCollectionCSV(opts);
  const fileName = buildMonthlyCollectionCsvFileName({
    ethiopianMonth: opts.ethiopianMonth,
    ethiopianYear: opts.ethiopianYear,
    statusFilter: opts.statusFilter,
    searchQuery: opts.searchQuery,
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}
