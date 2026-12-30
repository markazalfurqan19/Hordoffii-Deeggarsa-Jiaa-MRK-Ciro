import { Contribution } from '../types';

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function convertBelowThousand(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) {
    const ten = Math.floor(n / 10);
    const rem = n % 10;
    return rem ? `${TENS[ten]} ${ONES[rem]}` : TENS[ten];
  }
  const hundred = Math.floor(n / 100);
  const rem = n % 100;
  return rem ? `${ONES[hundred]} Hundred ${convertBelowThousand(rem)}` : `${ONES[hundred]} Hundred`;
}

function integerToEnglishWords(value: number): string {
  if (value === 0) return 'Zero';
  const scales = ['', 'Thousand', 'Million', 'Billion'];
  let n = Math.floor(Math.abs(value));
  const parts: string[] = [];
  let scaleIdx = 0;

  while (n > 0 && scaleIdx < scales.length) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const words = convertBelowThousand(chunk);
      parts.unshift(scales[scaleIdx] ? `${words} ${scales[scaleIdx]}` : words);
    }
    n = Math.floor(n / 1000);
    scaleIdx += 1;
  }

  return parts.join(' ');
}

export function formatAmountInWordsETB(amount: number): string {
  const safe = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  const roundedCents = Math.round(safe * 100);
  const birr = Math.floor(roundedCents / 100);
  const cents = roundedCents % 100;

  const birrWords = integerToEnglishWords(birr);
  if (cents === 0) {
    return `${birrWords} Ethiopian Birr Only`;
  }
  const centWords = integerToEnglishWords(cents);
  return `${birrWords} Ethiopian Birr and ${centWords} Cents Only`;
}

export function buildReceiptFileName(receiptNumber: string): string {
  const safe = (receiptNumber || 'Al-Furqaan-Receipt')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${safe || 'Al-Furqaan-Receipt'}.pdf`;
}

export function buildReceiptQrPayload(
  contribution: Pick<
    Contribution,
    | 'receiptNumber'
    | 'memberId'
    | 'amountETB'
    | 'ethiopianMonth'
    | 'ethiopianYear'
    | 'status'
    | 'transactionReference'
  >,
  portalOrigin?: string
): string {
  const base = (
    portalOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ais-pre-3udpm6akbqg5z4ir5tkvhc-631843664803.europe-west3.run.app')
  ).replace(/\/+$/, '');
  const ref = contribution.transactionReference ? `|REF:${contribution.transactionReference}` : '';
  return `${base}/?verify=portal&rcpt=${encodeURIComponent(
    `${contribution.receiptNumber}|${contribution.memberId}|${contribution.amountETB}|${contribution.ethiopianMonth}-${contribution.ethiopianYear}|${contribution.status}${ref}`
  )}`;
}

export interface ParsedReceiptQrParam {
  receiptNumber: string;
  memberId: string;
  amountETB: number;
  period: string;
  status: string;
  transactionReference?: string;
}

/**
 * Decodes the `rcpt` query parameter embedded in PDF receipt QR codes
 * (`/?verify=portal&rcpt=RCPT|MEMBER_ID|AMOUNT|MONTH-YEAR|STATUS[|REF:...]`).
 */
export function parseReceiptQrParam(rawSearchOrValue: string | null | undefined): ParsedReceiptQrParam | null {
  if (!rawSearchOrValue || typeof rawSearchOrValue !== 'string') return null;

  let encoded = rawSearchOrValue.trim();
  if (!encoded) return null;

  if (encoded.includes('rcpt=')) {
    try {
      const qs = encoded.startsWith('?')
        ? encoded
        : encoded.includes('?')
        ? encoded.slice(encoded.indexOf('?'))
        : `?${encoded}`;
      const params = new URLSearchParams(qs);
      const fromParam = params.get('rcpt');
      if (!fromParam) return null;
      encoded = fromParam.trim();
    } catch {
      return null;
    }
  } else {
    try {
      encoded = decodeURIComponent(encoded);
    } catch {
      // keep raw value if not percent-encoded
    }
  }

  const parts = encoded.split('|').map((p) => p.trim());
  if (parts.length < 5) return null;

  const [receiptNumber, memberId, amountRaw, period, status, ...rest] = parts;
  if (!receiptNumber || !memberId || !period || !status) return null;

  const amountETB = Number(amountRaw);
  if (!Number.isFinite(amountETB) || amountETB < 0) return null;

  let transactionReference: string | undefined;
  for (const extra of rest) {
    if (extra.toUpperCase().startsWith('REF:')) {
      const refVal = extra.slice(4).trim();
      if (refVal) transactionReference = refVal;
    }
  }

  return {
    receiptNumber,
    memberId,
    amountETB,
    period,
    status,
    ...(transactionReference ? { transactionReference } : {}),
  };
}

export function getReceiptStatusPalette(status: Contribution['status']): {
  bg: [number, number, number];
  fg: [number, number, number];
  border: [number, number, number];
} {
  if (status === 'completed' || status === 'verified') {
    return {
      bg: [236, 253, 245],
      fg: [4, 120, 87],
      border: [16, 185, 129],
    };
  }
  if (status === 'voided') {
    return {
      bg: [255, 241, 242],
      fg: [190, 18, 60],
      border: [244, 63, 94],
    };
  }
  return {
    bg: [255, 251, 235],
    fg: [180, 83, 9],
    border: [245, 158, 11],
  };
}
