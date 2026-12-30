import { Language } from '../i18n';
import { extractBankSmsDetails } from './smsRefExtractor';

export type PaymentAccountChannel = 'cbe' | 'telebirr';

export const CBE_PRIMARY_USSD = '*889#';
export const CBE_PRIMARY_ACCOUNT = '1000642788314';
export const CBE_PRIMARY_ACCOUNT_NAME = 'Markazul Furqan Ye Hifzcenter';
export const CBE_CENTER_PRIMARY_PHONE = '+251991272425';
export const CBE_CENTER_SECONDARY_PHONE = '+251935097339';

export const TELEBIRR_PRIMARY_USSD = '*127#';
export const TELEBIRR_DEFAULT_ACCOUNT = '0991272425';
export const TELEBIRR_DEFAULT_ACCOUNT_NAME = 'Markazul Furqan Hifz Center';

export const CBE_RECEIPT_VERIFY_URL_PREFIX = 'https://apps.cbe.com.et:100/?id=';
export const TELEBIRR_RECEIPT_VERIFY_URL_PREFIX = 'https://transactioninfo.ethiotelecom.et/receipt/';

export const CBE_PENDING_SUBMISSIONS_STORAGE_KEY = 'ALFURQAN_pending_cbe_payments_v1';

export interface CbePaymentLinkParams {
  channel?: PaymentAccountChannel;
  memberId?: string;
  memberName?: string;
  amountETB?: number;
  orderId?: string;
  month?: string;
  year?: number;
}

export interface CbePendingSubmissionRecord {
  id: string;
  channel?: PaymentAccountChannel;
  ftReference: string;
  amountETB: number;
  orderId: string;
  payerName: string;
  phoneNumber: string;
  ethiopianMonth: string;
  ethiopianYear: number;
  rawSms?: string;
  submittedAt: string;
  syncedToLedger?: boolean;
}

export interface CbeFtValidationResult {
  valid: boolean;
  normalized: string;
  errorReason?: 'empty' | 'too_short' | 'invalid_prefix';
}

export interface ParsedPaymentReceiptQr {
  valid: boolean;
  channel: PaymentAccountChannel | 'other';
  referenceId: string;
  amountETB: number | null;
  payerName?: string;
  accountNumber?: string;
  receiptUrl?: string;
  rawText: string;
}

export interface DirectAccountPaymentLinkInfo {
  channel: PaymentAccountChannel;
  label: string;
  accountNumber: string;
  accountName: string;
  ussd: string;
  ussdDialUrl: string;
  websiteUrl: string;
}

export function normalizeFtReference(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function validateCbeFtReference(raw: string): CbeFtValidationResult {
  const normalized = normalizeFtReference(raw);
  if (!normalized) {
    return { valid: false, normalized, errorReason: 'empty' };
  }
  if (normalized.length < 6) {
    return { valid: false, normalized, errorReason: 'too_short' };
  }
  // Standard CBE confirmation SMS references start with FT followed by alphanumeric code (e.g. FT24312K9X8B)
  if (!/^FT[A-Z0-9-]{4,24}$/i.test(normalized)) {
    return { valid: false, normalized, errorReason: 'invalid_prefix' };
  }
  return { valid: true, normalized };
}

export function validatePaymentReference(
  raw: string,
  channel: PaymentAccountChannel = 'cbe'
): CbeFtValidationResult {
  if (channel === 'cbe') {
    return validateCbeFtReference(raw);
  }
  const normalized = normalizeFtReference(raw);
  if (!normalized) {
    return { valid: false, normalized, errorReason: 'empty' };
  }
  if (normalized.length < 6) {
    return { valid: false, normalized, errorReason: 'too_short' };
  }
  if (!/^[A-Z0-9-]{6,28}$/i.test(normalized)) {
    return { valid: false, normalized, errorReason: 'invalid_prefix' };
  }
  return { valid: true, normalized };
}

export function resolveTelebirrAccount(centerSettings?: {
  phone?: string;
  bankAccountDetails?: string;
  centerName?: string;
}): { accountNumber: string; accountName: string } {
  const bankDetails = centerSettings?.bankAccountDetails || '';
  const telebirrMatch = bankDetails.match(/telebirr[^0-9+]{0,18}([+0-9][0-9\s-]{6,16})/i);
  let rawNumber = telebirrMatch?.[1] || centerSettings?.phone || CBE_CENTER_PRIMARY_PHONE;
  rawNumber = rawNumber.split('/')[0].replace(/[^\d+]/g, '').trim();
  if (rawNumber.startsWith('+2519') && rawNumber.length === 13) {
    rawNumber = `0${rawNumber.slice(4)}`;
  } else if (rawNumber.startsWith('2519') && rawNumber.length === 12) {
    rawNumber = `0${rawNumber.slice(3)}`;
  }
  return {
    accountNumber: rawNumber || TELEBIRR_DEFAULT_ACCOUNT,
    accountName: centerSettings?.centerName?.trim() || TELEBIRR_DEFAULT_ACCOUNT_NAME,
  };
}

export function buildCbeReceiptVerificationUrl(ftRef: string): string {
  const normalized = normalizeFtReference(ftRef);
  return `${CBE_RECEIPT_VERIFY_URL_PREFIX}${encodeURIComponent(normalized)}`;
}

export function buildTelebirrReceiptVerificationUrl(refId: string): string {
  const normalized = normalizeFtReference(refId);
  return `${TELEBIRR_RECEIPT_VERIFY_URL_PREFIX}${encodeURIComponent(normalized)}`;
}

export function parseCbeReceiptQrPayload(rawText: string): ParsedPaymentReceiptQr {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      channel: 'other',
      referenceId: '',
      amountETB: null,
      rawText: trimmed,
    };
  }

  // 1. JSON encoded receipt QR payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const candidateRef = normalizeFtReference(
        String(
          obj.ftReference ||
            obj.reference ||
            obj.referenceId ||
            obj.ft ||
            obj.transactionId ||
            obj.txId ||
            obj.id ||
            ''
        )
      );
      const amountVal = Number(obj.amountETB ?? obj.amount ?? 0);
      const payerName = typeof obj.payerName === 'string' ? obj.payerName.trim() : typeof obj.payer === 'string' ? obj.payer.trim() : undefined;
      const accountNumber = typeof obj.accountNumber === 'string' ? obj.accountNumber.trim() : typeof obj.account === 'string' ? obj.account.trim() : undefined;
      const isTelebirrJson = String(obj.channel || obj.bank || '').toLowerCase().includes('telebirr');
      const channel: PaymentAccountChannel | 'other' = isTelebirrJson
        ? 'telebirr'
        : candidateRef.startsWith('FT')
        ? 'cbe'
        : 'other';

      if (candidateRef.length >= 6) {
        return {
          valid: true,
          channel,
          referenceId: candidateRef,
          amountETB: Number.isFinite(amountVal) && amountVal > 0 ? amountVal : null,
          payerName: payerName || undefined,
          accountNumber: accountNumber || undefined,
          receiptUrl:
            channel === 'cbe'
              ? buildCbeReceiptVerificationUrl(candidateRef)
              : channel === 'telebirr'
              ? buildTelebirrReceiptVerificationUrl(candidateRef)
              : undefined,
          rawText: trimmed,
        };
      }
    } catch {
      // fall through to URL / text parsing
    }
  }

  // 2. URL encoded receipt QR payload (e.g. https://apps.cbe.com.et:100/?id=FT25112K9X8B... or https://transactioninfo.ethiotelecom.et/receipt/BHG45K92PL)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const host = parsedUrl.hostname.toLowerCase();
      const params = parsedUrl.searchParams;
      const rawParamRef =
        params.get('id') ||
        params.get('ft') ||
        params.get('ref') ||
        params.get('reference') ||
        params.get('tx') ||
        params.get('txn') ||
        '';

      // Extract CBE FT code (supports standard 12-char FT codes and longer CBE ?id=FT... account suffixes)
      const ftInlineMatch =
        rawParamRef.match(/(FT[0-9A-Z]{6,28})/i) || trimmed.match(/(FT[0-9A-Z]{6,28})/i);
      const amountRaw = Number(params.get('amount') || params.get('amt') || '');
      const payerName = (params.get('payer') || params.get('name') || '').trim() || undefined;
      const accountNumber = (params.get('account') || params.get('acc') || '').trim() || undefined;

      if (host.includes('ethiotelecom') || parsedUrl.pathname.toLowerCase().includes('/receipt/')) {
        const pathParts = parsedUrl.pathname.split('/').filter(Boolean);
        const lastPart = pathParts[pathParts.length - 1] || '';
        const teleRef = normalizeFtReference(rawParamRef || lastPart);
        if (teleRef.length >= 6) {
          return {
            valid: true,
            channel: 'telebirr',
            referenceId: teleRef,
            amountETB: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : null,
            payerName,
            accountNumber,
            receiptUrl: trimmed,
            rawText: trimmed,
          };
        }
      }

      if (ftInlineMatch && ftInlineMatch[1]) {
        const ftCode = normalizeFtReference(ftInlineMatch[1]);
        return {
          valid: true,
          channel: 'cbe',
          referenceId: ftCode,
          amountETB: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : null,
          payerName,
          accountNumber,
          receiptUrl: trimmed,
          rawText: trimmed,
        };
      }

      if (rawParamRef.trim().length >= 6 && (host.includes('cbe') || host.includes('bank'))) {
        const cleanRef = normalizeFtReference(rawParamRef);
        return {
          valid: true,
          channel: 'cbe',
          referenceId: cleanRef,
          amountETB: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : null,
          payerName,
          accountNumber,
          receiptUrl: trimmed,
          rawText: trimmed,
        };
      }
    } catch {
      // fall through to text extractor
    }
  }

  // 3. Bare FT reference code or raw CBE/Telebirr receipt text
  const bareFtMatch = trimmed.match(/^(FT[0-9A-Z-]{4,24})$/i);
  if (bareFtMatch) {
    const normalized = normalizeFtReference(bareFtMatch[1]);
    return {
      valid: true,
      channel: 'cbe',
      referenceId: normalized,
      amountETB: null,
      receiptUrl: buildCbeReceiptVerificationUrl(normalized),
      rawText: trimmed,
    };
  }

  const smsExtracted = extractBankSmsDetails(trimmed);
  if (smsExtracted.referenceId) {
    const normRef = normalizeFtReference(smsExtracted.referenceId);
    const channel: PaymentAccountChannel | 'other' =
      smsExtracted.paymentMethod === 'telebirr'
        ? 'telebirr'
        : normRef.startsWith('FT') || smsExtracted.bankName.toLowerCase().includes('cbe')
        ? 'cbe'
        : 'other';

    const accMatch = trimmed.match(/\b(1000\d{9})\b/);
    return {
      valid: true,
      channel,
      referenceId: normRef,
      amountETB: smsExtracted.amountETB,
      accountNumber: accMatch?.[1],
      receiptUrl:
        channel === 'cbe' && normRef.startsWith('FT')
          ? buildCbeReceiptVerificationUrl(normRef)
          : channel === 'telebirr'
          ? buildTelebirrReceiptVerificationUrl(normRef)
          : undefined,
      rawText: trimmed,
    };
  }

  return {
    valid: false,
    channel: 'other',
    referenceId: '',
    amountETB: null,
    rawText: trimmed,
  };
}

export function formatCbeUssdRemark(params: {
  orderId?: string;
  memberId?: string;
  memberName?: string;
}): string {
  const cleanOrder = (params.orderId || '').trim();
  const cleanMemberId = (params.memberId || '').trim();
  const cleanName = (params.memberName || '').trim();

  const parts: string[] = [];
  if (cleanOrder) {
    parts.push(cleanOrder);
  } else if (cleanMemberId) {
    parts.push(cleanMemberId);
  }
  if (cleanName && !parts.includes(cleanName)) {
    parts.push(cleanName);
  }
  if (parts.length === 0) {
    return 'Order ID / Full Name';
  }
  return parts.join(' - ').slice(0, 40);
}

export function buildCbePaymentLink(options: {
  origin?: string;
  channel?: PaymentAccountChannel;
  memberId?: string;
  memberName?: string;
  amountETB?: number;
  orderId?: string;
  month?: string;
  year?: number;
}): string {
  const baseOrigin =
    options.origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://alfurqan-center.web.app/');

  const url = new URL(baseOrigin);
  url.searchParams.set('pay', '1');
  if (options.channel) {
    url.searchParams.set('channel', options.channel);
  }

  if (options.orderId?.trim()) {
    url.searchParams.set('orderId', options.orderId.trim());
  }
  if (options.memberId?.trim()) {
    url.searchParams.set('memberId', options.memberId.trim());
  }
  if (options.memberName?.trim()) {
    url.searchParams.set('name', options.memberName.trim());
  }
  if (
    typeof options.amountETB === 'number' &&
    Number.isFinite(options.amountETB) &&
    options.amountETB > 0
  ) {
    url.searchParams.set('amount', String(Math.round(options.amountETB)));
  }
  if (options.month?.trim()) {
    url.searchParams.set('month', options.month.trim());
  }
  if (typeof options.year === 'number' && Number.isFinite(options.year) && options.year > 2000) {
    url.searchParams.set('year', String(Math.round(options.year)));
  }

  return url.toString();
}

export function buildDirectPaymentLinks(options: {
  origin?: string;
  centerSettings?: {
    phone?: string;
    bankAccountDetails?: string;
    centerName?: string;
  };
  memberId?: string;
  memberName?: string;
  amountETB?: number;
  orderId?: string;
  month?: string;
  year?: number;
}): {
  cbe: DirectAccountPaymentLinkInfo;
  telebirr: DirectAccountPaymentLinkInfo;
} {
  return {
    cbe: {
      channel: 'cbe',
      label: 'CBE (*889#)',
      accountNumber: CBE_PRIMARY_ACCOUNT,
      accountName: CBE_PRIMARY_ACCOUNT_NAME,
      ussd: CBE_PRIMARY_USSD,
      ussdDialUrl: 'tel:*889%23',
      websiteUrl: buildCbePaymentLink({ ...options, channel: 'cbe' }),
    },
    telebirr: {
      channel: 'telebirr',
      label: 'telebirr → CBE (*127# / SuperApp)',
      accountNumber: CBE_PRIMARY_ACCOUNT,
      accountName: CBE_PRIMARY_ACCOUNT_NAME,
      ussd: TELEBIRR_PRIMARY_USSD,
      ussdDialUrl: 'tel:*127%23',
      websiteUrl: buildCbePaymentLink({ ...options, channel: 'telebirr' }),
    },
  };
}

export function parseCbePaymentLinkParams(search: string): CbePaymentLinkParams | null {
  if (!search) return null;
  const normalizedSearch = search.startsWith('?') ? search : `?${search}`;
  const params = new URLSearchParams(normalizedSearch);
  const payFlag = params.get('pay');
  if (!payFlag || payFlag === '0' || payFlag === 'false') {
    return null;
  }

  const rawChannel = (params.get('channel') || '').toLowerCase();
  const channel: PaymentAccountChannel | undefined =
    rawChannel === 'telebirr' || payFlag.toLowerCase() === 'telebirr'
      ? 'telebirr'
      : rawChannel === 'cbe' || payFlag.toLowerCase() === 'cbe'
      ? 'cbe'
      : undefined;

  const amountRaw = Number(params.get('amount') || '');
  const yearRaw = Number(params.get('year') || '');
  const orderIdFromPay =
    payFlag !== '1' &&
    payFlag !== 'true' &&
    payFlag.toLowerCase() !== 'cbe' &&
    payFlag.toLowerCase() !== 'telebirr' &&
    payFlag !== '889'
      ? payFlag.trim()
      : '';

  return {
    channel,
    orderId: (params.get('orderId') || orderIdFromPay || '').trim() || undefined,
    memberId: params.get('memberId')?.trim() || undefined,
    memberName: params.get('name')?.trim() || undefined,
    amountETB: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : undefined,
    month: params.get('month')?.trim() || undefined,
    year: Number.isFinite(yearRaw) && yearRaw > 2000 ? yearRaw : undefined,
  };
}

export function buildCbeShareMessage(params: {
  lang: Language;
  channel?: PaymentAccountChannel;
  centerName: string;
  url: string;
  telebirrAccount?: string;
  amountETB?: number;
  orderId?: string;
  memberName?: string;
}): string {
  const remark = formatCbeUssdRemark({
    orderId: params.orderId,
    memberName: params.memberName,
  });
  const amountLine =
    params.amountETB && params.amountETB > 0 ? `${params.amountETB} ETB` : '';

  if (params.channel === 'telebirr') {
    if (params.lang === 'om') {
      return [
        `Assalaamu Alaikum — ${params.centerName}`,
        `telebirr → CBE (${CBE_PRIMARY_ACCOUNT}) karaa ${TELEBIRR_PRIMARY_USSD} ykn telebirr SuperApp:`,
        `1. ${TELEBIRR_PRIMARY_USSD} bilbilaa (ykn telebirr SuperApp banaa)`,
        `2. Send Money → Transfer to Bank filadhaa`,
        `3. Commercial Bank of Ethiopia (CBE) filadhaa`,
        `4. ${CBE_PRIMARY_ACCOUNT} galchaa, hanga${amountLine ? ` (${amountLine})` : ''} barreessaa, maqaa "${CBE_PRIMARY_ACCOUNT_NAME}" mirkaneessaa (${remark}), PIN telebirr keessaniin mirkaneessaa`,
        `5. Koodii Ref / FT... SMS ykn QR nagahee asitti galchaa: ${params.url}`,
      ].join('\n');
    }
    return [
      `Assalamu Alaikum — ${params.centerName}`,
      `telebirr → CBE (${CBE_PRIMARY_ACCOUNT}) (via ${TELEBIRR_PRIMARY_USSD} or telebirr SuperApp):`,
      `1. Dial ${TELEBIRR_PRIMARY_USSD} (or open the telebirr SuperApp)`,
      `2. Select Send Money → Transfer to Bank`,
      `3. Choose Commercial Bank of Ethiopia (CBE)`,
      `4. Enter ${CBE_PRIMARY_ACCOUNT}, type the amount${amountLine ? ` (${amountLine})` : ''}, verify "${CBE_PRIMARY_ACCOUNT_NAME}" (${remark}), and confirm with your telebirr PIN`,
      `5. Submit your Ref / FT... confirmation or scan receipt QR here: ${params.url}`,
    ].join('\n');
  }

  if (params.lang === 'om') {
    return [
      `Assalaamu Alaikum — ${params.centerName}`,
      `Kaffaltii CBE (${CBE_PRIMARY_USSD}) gara Lakkoofsa Herreegaa ${CBE_PRIMARY_ACCOUNT} (${CBE_PRIMARY_ACCOUNT_NAME}):`,
      `1. Bilbila CBE keessaniin ${CBE_PRIMARY_USSD} bilbilaa & PIN galchaa`,
      `2. Transfer → Transfer to Other CBE Account filadhaa`,
      `3. Herreega: ${CBE_PRIMARY_ACCOUNT}${amountLine ? ` | Hanga: ${amountLine}` : ''}`,
      `4. Sababa (Reason/Remark): ${remark}`,
      `5. Maqaa "${CBE_PRIMARY_ACCOUNT_NAME}" mirkaneessaa, 1 deebisaa`,
      `6. Koodii FT... SMS CBE irraa asitti galchaa: ${params.url}`,
    ].join('\n');
  }

  return [
    `Assalamu Alaikum — ${params.centerName}`,
    `Pay via CBE ${CBE_PRIMARY_USSD} to Account ${CBE_PRIMARY_ACCOUNT} (${CBE_PRIMARY_ACCOUNT_NAME}):`,
    `1. Dial ${CBE_PRIMARY_USSD} from your CBE-registered phone & enter your 4-digit PIN`,
    `2. Select Transfer → Transfer to Other CBE Account`,
    `3. Destination account: ${CBE_PRIMARY_ACCOUNT}${amountLine ? ` | Amount: ${amountLine}` : ''}`,
    `4. Reason/Remark: ${remark}`,
    `5. Confirm "${CBE_PRIMARY_ACCOUNT_NAME}" appears, then reply 1 to send`,
    `6. Submit your FT... SMS reference here: ${params.url}`,
  ].join('\n');
}

export function buildFinanceFtNotificationUrls(params: {
  lang: Language;
  centerName: string;
  centerPhone?: string;
  record: CbePendingSubmissionRecord;
}): { whatsappUrl: string; smsUrl: string; summaryText: string } {
  const cleanPhone = (params.centerPhone || CBE_CENTER_PRIMARY_PHONE).replace(/[^\d+]/g, '');
  const waPhone = cleanPhone.replace(/^\+/, '');
  const r = params.record;
  const isTelebirr = r.channel === 'telebirr';

  const summaryText =
    params.lang === 'om'
      ? [
          `Mirkaneessa Kaffaltii ${isTelebirr ? 'telebirr → CBE (*127# / SuperApp)' : 'CBE (*889#)'} — ${params.centerName}`,
          `Ref ID: ${r.ftReference}`,
          `Hanga: ${r.amountETB} ETB`,
          `Maqaa: ${r.payerName || '—'}`,
          `Order / ID: ${r.orderId || '—'}`,
          `Bilbila: ${r.phoneNumber || '—'}`,
          `Ji'a: ${r.ethiopianMonth} ${r.ethiopianYear} E.C.`,
          `Herreega CBE: ${CBE_PRIMARY_ACCOUNT} (${CBE_PRIMARY_ACCOUNT_NAME})`,
        ].join('\n')
      : [
          `${isTelebirr ? 'telebirr → CBE (*127# / SuperApp)' : 'CBE *889#'} Deposit Verification — ${params.centerName}`,
          `Reference: ${r.ftReference}`,
          `Amount: ${r.amountETB} ETB`,
          `Payer Name: ${r.payerName || '—'}`,
          `Order / Member ID: ${r.orderId || '—'}`,
          `Phone: ${r.phoneNumber || '—'}`,
          `Period: ${r.ethiopianMonth} ${r.ethiopianYear} E.C.`,
          `CBE Account: ${CBE_PRIMARY_ACCOUNT} (${CBE_PRIMARY_ACCOUNT_NAME})`,
        ].join('\n');

  const encoded = encodeURIComponent(summaryText);
  return {
    whatsappUrl: waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`,
    smsUrl: cleanPhone ? `sms:${cleanPhone}?body=${encoded}` : `sms:?body=${encoded}`,
    summaryText,
  };
}

export function loadLocalCbePendingSubmissions(): CbePendingSubmissionRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CBE_PENDING_SUBMISSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CbePendingSubmissionRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalCbePendingSubmission(
  record: CbePendingSubmissionRecord
): CbePendingSubmissionRecord[] {
  const existing = loadLocalCbePendingSubmissions();
  const norm = normalizeFtReference(record.ftReference);
  const filtered = existing.filter((item) => normalizeFtReference(item.ftReference) !== norm);
  const next = [record, ...filtered].slice(0, 40);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CBE_PENDING_SUBMISSIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota failures
    }
  }
  return next;
}
