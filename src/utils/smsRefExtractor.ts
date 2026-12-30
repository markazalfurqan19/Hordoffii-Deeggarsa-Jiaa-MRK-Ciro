import { Contribution, PaymentMethod } from '../types';

export interface ParsedBankSmsResult {
  referenceId: string;
  amountETB: number | null;
  bankName: string;
  paymentMethod: PaymentMethod | null;
  confidence: 'high' | 'medium' | 'none';
}

export interface DuplicateRefCheckResult {
  isDuplicate: boolean;
  source: 'ledger' | 'offline_queue' | null;
  matchedReceiptNumber?: string;
  matchedMemberName?: string;
}

const REFERENCE_PATTERNS: Array<{ regex: RegExp; bankHint?: string; method?: PaymentMethod }> = [
  // Commercial Bank of Ethiopia (CBE) / CBE Birr
  {
    regex: /\b(FT[0-9A-Z]{8,16})\b/i,
    bankHint: 'Commercial Bank of Ethiopia (CBE)',
    method: 'bank_transfer',
  },
  // Telebirr transaction IDs (e.g. BHG45K92PL or Ref No: ... or Txn ID)
  {
    regex: /(?:telebirr[^\n]{0,40}?(?:transaction\s*(?:id|no|number|#)|ref(?:erence)?\s*(?:id|no|number|#)?)[\s:.-]*([A-Z0-9-]{6,22}))/i,
    bankHint: 'Telebirr',
    method: 'telebirr',
  },
  // Explicit Transaction / Reference labels across Hijra, Awash, CBO, Siinqee, Rammis, E-Birr
  {
    regex: /(?:transaction\s*(?:id|no|number|ref|#)|tx(?:n)?\s*(?:id|ref|no|#)|ref(?:erence)?\s*(?:id|no|number|#)?|receipt\s*(?:no|number|#)|id=)[\s:=#-]*([A-Z0-9][A-Z0-9_-]{4,24})/i,
  },
  // Generic alphanumeric transaction code with mixed letters and digits >= 8 chars
  {
    regex: /\b((?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{8,18})\b/i,
  },
];

const BANK_KEYWORDS: Array<{ test: RegExp; bankName: string; method: PaymentMethod }> = [
  { test: /\btelebirr\b/i, bankName: 'Telebirr', method: 'telebirr' },
  { test: /\b(?:e-?birr|ebirr|kaafi)\b/i, bankName: 'E-Birr', method: 'ebirr' },
  { test: /\bhijra\b/i, bankName: 'Hijra Bank', method: 'bank_transfer' },
  { test: /\bawash\b/i, bankName: 'Awash Bank', method: 'bank_transfer' },
  { test: /\b(?:coop|cbo|cooperative\s+bank)\b/i, bankName: 'Cooperative Bank of Oromia (CBO)', method: 'bank_transfer' },
  { test: /\bsiinqee\b/i, bankName: 'Siinqee Bank', method: 'bank_transfer' },
  { test: /\brammis\b/i, bankName: 'Rammis Bank', method: 'bank_transfer' },
  { test: /\bcbe\s*birr\b/i, bankName: 'CBE Birr', method: 'bank_transfer' },
  { test: /\b(?:cbe|commercial\s+bank)\b/i, bankName: 'Commercial Bank of Ethiopia (CBE)', method: 'bank_transfer' },
];

export function extractBankSmsDetails(rawText: string): ParsedBankSmsResult {
  const text = (rawText || '').trim();
  if (!text) {
    return {
      referenceId: '',
      amountETB: null,
      bankName: '',
      paymentMethod: null,
      confidence: 'none',
    };
  }

  let detectedBank = '';
  let detectedMethod: PaymentMethod | null = null;
  for (const entry of BANK_KEYWORDS) {
    if (entry.test.test(text)) {
      detectedBank = entry.bankName;
      detectedMethod = entry.method;
      break;
    }
  }

  let referenceId = '';
  let confidence: ParsedBankSmsResult['confidence'] = 'none';
  for (let i = 0; i < REFERENCE_PATTERNS.length; i += 1) {
    const pattern = REFERENCE_PATTERNS[i];
    const match = text.match(pattern.regex);
    if (match && match[1]) {
      const candidate = match[1].trim().toUpperCase();
      // Reject pure dates/years or phone numbers
      if (!/^(?:20\d{2}|09\d{8}|251\d{9})$/.test(candidate)) {
        referenceId = candidate;
        if (!detectedBank && pattern.bankHint) detectedBank = pattern.bankHint;
        if (!detectedMethod && pattern.method) detectedMethod = pattern.method;
        confidence = i <= 2 ? 'high' : 'medium';
        break;
      }
    }
  }

  // Extract ETB amount if present (e.g. "ETB 1,500.00", "1500 ETB", "Birr 500", "500.00 Birr")
  let amountETB: number | null = null;
  const amountRegexes = [
    /(?:ETB|Birr)\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i,
    /([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:ETB|Birr)/i,
  ];
  for (const rx of amountRegexes) {
    const m = text.match(rx);
    if (m && m[1]) {
      const parsed = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amountETB = Math.round(parsed * 100) / 100;
        break;
      }
    }
  }

  return {
    referenceId,
    amountETB,
    bankName: detectedBank,
    paymentMethod: detectedMethod,
    confidence,
  };
}

export function normalizeTxRef(value: string): string {
  return (value || '').trim().toUpperCase();
}

export function checkDuplicateReference(
  referenceId: string,
  contributions: Contribution[],
  queuedRefs: Array<{ transactionReference?: string; receiptNumber?: string; memberName?: string }> = [],
  editingContributionId?: string
): DuplicateRefCheckResult {
  const normalized = normalizeTxRef(referenceId);
  if (!normalized) {
    return { isDuplicate: false, source: null };
  }

  const matchedLedger = contributions.find(
    (c) =>
      c.id !== editingContributionId &&
      c.status !== 'voided' &&
      normalizeTxRef(c.transactionReference || '') === normalized
  );
  if (matchedLedger) {
    return {
      isDuplicate: true,
      source: 'ledger',
      matchedReceiptNumber: matchedLedger.receiptNumber,
      matchedMemberName: matchedLedger.memberName,
    };
  }

  const matchedQueue = queuedRefs.find(
    (q) => normalizeTxRef(q.transactionReference || '') === normalized
  );
  if (matchedQueue) {
    return {
      isDuplicate: true,
      source: 'offline_queue',
      matchedReceiptNumber: matchedQueue.receiptNumber,
      matchedMemberName: matchedQueue.memberName,
    };
  }

  return { isDuplicate: false, source: null };
}
