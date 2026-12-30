import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Landmark,
  Link2,
  LogIn,
  MessageCircle,
  MessageSquare,
  PhoneCall,
  QrCode,
  Send,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { checkDuplicateReference, extractBankSmsDetails } from '../utils/smsRefExtractor';
import {
  CBE_PRIMARY_ACCOUNT,
  CBE_PRIMARY_ACCOUNT_NAME,
  CBE_PRIMARY_USSD,
  CbePaymentLinkParams,
  CbePendingSubmissionRecord,
  ParsedPaymentReceiptQr,
  PaymentAccountChannel,
  TELEBIRR_PRIMARY_USSD,
  buildCbePaymentLink,
  buildCbeReceiptVerificationUrl,
  buildCbeShareMessage,
  buildDirectPaymentLinks,
  buildFinanceFtNotificationUrls,
  buildTelebirrReceiptVerificationUrl,
  formatCbeUssdRemark,
  loadLocalCbePendingSubmissions,
  normalizeFtReference,
  saveLocalCbePendingSubmission,
  validatePaymentReference,
} from '../utils/paymentLink';
import { buildLinkShareUrls } from '../utils/registrationLink';
import { ReceiptQrScannerModal } from './ReceiptQrScannerModal';
import { LinkVisualPreviewCard } from './LinkVisualPreviewCard';
import {
  MemberLivePassDoc,
  getMonthPaymentStateFromLivePass,
} from '../utils/memberLivePass';

interface CbePaymentCheckoutCardProps {
  lang: Language;
  currency?: DisplayCurrency;
  centerSettings?: CenterSetting;
  initialParams?: Partial<CbePaymentLinkParams> | null;
  existingContributions?: Contribution[];
  queuedRefs?: Array<{
    transactionReference?: string;
    receiptNumber?: string;
    memberName?: string;
  }>;
  members?: Member[];
  livePass?: MemberLivePassDoc | null;
  canSubmitDirectToLedger?: boolean;
  onSubmitDirectContribution?: (payload: {
    channel?: PaymentAccountChannel;
    memberId?: string;
    payerName: string;
    orderId: string;
    phoneNumber: string;
    amountETB: number;
    ftReference: string;
    ethiopianMonth: string;
    ethiopianYear: number;
    rawSms?: string;
  }) => Promise<void>;
  onRequestSignInToSync?: () => void;
}

const QUICK_AMOUNT_PRESETS = [500, 1000, 2000, 5000] as const;

export const CbePaymentCheckoutCard: React.FC<CbePaymentCheckoutCardProps> = ({
  lang,
  currency = 'ETB',
  centerSettings,
  initialParams,
  existingContributions = [],
  queuedRefs = [],
  members = [],
  livePass = null,
  canSubmitDirectToLedger = false,
  onSubmitDirectContribution,
  onRequestSignInToSync,
}) => {
  const t = TRANSLATIONS[lang];
  const cp = t.cbePay;
  const nowEth = getCurrentEthiopianDate();
  const centerName = centerSettings?.centerName || t.centerDefaultName;

  const [channel, setChannel] = useState<PaymentAccountChannel>(() =>
    initialParams?.channel === 'telebirr' ? 'telebirr' : 'cbe'
  );
  const [rawSmsText, setRawSmsText] = useState('');
  const [ftReference, setFtReference] = useState('');
  const [amountInput, setAmountInput] = useState(() =>
    initialParams?.amountETB && initialParams.amountETB > 0 ? String(initialParams.amountETB) : ''
  );
  const [orderId, setOrderId] = useState(
    () => initialParams?.orderId || initialParams?.memberId || ''
  );
  const [payerName, setPayerName] = useState(() => initialParams?.memberName || '');
  const [payerPhone, setPayerPhone] = useState('');
  const [selectedMonth, setSelectedMonth] = useState<string>(
    () => initialParams?.month || nowEth.month
  );
  const [selectedYear, setSelectedYear] = useState<number>(
    () => initialParams?.year || nowEth.year
  );

  const [showOptionalDetails, setShowOptionalDetails] = useState<boolean>(() =>
    Boolean(initialParams?.memberId || initialParams?.orderId || initialParams?.month)
  );
  const [showShareLinks, setShowShareLinks] = useState<boolean>(() => canSubmitDirectToLedger);

  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [parsedReceiptBanner, setParsedReceiptBanner] = useState<ParsedPaymentReceiptQr | null>(
    null
  );

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [localSubmissions, setLocalSubmissions] = useState<CbePendingSubmissionRecord[]>(() =>
    loadLocalCbePendingSubmissions()
  );
  const [lastSubmitted, setLastSubmitted] = useState<CbePendingSubmissionRecord | null>(null);

  useEffect(() => {
    if (!initialParams) return;
    if (initialParams.channel === 'cbe' || initialParams.channel === 'telebirr') {
      setChannel(initialParams.channel);
    }
    if (initialParams.amountETB && initialParams.amountETB > 0) {
      setAmountInput(String(initialParams.amountETB));
    }
    if (initialParams.orderId || initialParams.memberId) {
      setOrderId(initialParams.orderId || initialParams.memberId || '');
      setShowOptionalDetails(true);
    }
    if (initialParams.memberName) {
      setPayerName(initialParams.memberName);
    }
    if (initialParams.month) {
      setSelectedMonth(initialParams.month);
      setShowOptionalDetails(true);
    }
    if (initialParams.year) {
      setSelectedYear(initialParams.year);
    }
  }, [initialParams]);

  const numericAmount = Number(amountInput) || 0;

  const directLinks = useMemo(
    () =>
      buildDirectPaymentLinks({
        centerSettings,
        memberId: initialParams?.memberId,
        memberName: payerName.trim() || initialParams?.memberName,
        amountETB: numericAmount > 0 ? numericAmount : undefined,
        orderId: orderId.trim() || undefined,
        month: selectedMonth,
        year: selectedYear,
      }),
    [
      centerSettings,
      initialParams?.memberId,
      initialParams?.memberName,
      payerName,
      numericAmount,
      orderId,
      selectedMonth,
      selectedYear,
    ]
  );

  const activeAccount = channel === 'telebirr' ? directLinks.telebirr : directLinks.cbe;

  const remarkString = useMemo(
    () =>
      formatCbeUssdRemark({
        orderId,
        memberId: initialParams?.memberId,
        memberName: payerName,
      }),
    [orderId, initialParams?.memberId, payerName]
  );

  const shareablePaymentUrl = useMemo(
    () =>
      buildCbePaymentLink({
        channel,
        memberId: initialParams?.memberId,
        memberName: payerName.trim() || initialParams?.memberName,
        amountETB: numericAmount > 0 ? numericAmount : undefined,
        orderId: orderId.trim() || undefined,
        month: selectedMonth,
        year: selectedYear,
      }),
    [
      channel,
      initialParams?.memberId,
      initialParams?.memberName,
      payerName,
      numericAmount,
      orderId,
      selectedMonth,
      selectedYear,
    ]
  );

  const parsedSms = useMemo(() => extractBankSmsDetails(rawSmsText), [rawSmsText]);

  const combinedQueuedRefs = useMemo(
    () => [
      ...queuedRefs,
      ...localSubmissions.map((s) => ({
        transactionReference: s.ftReference,
        receiptNumber: s.orderId,
        memberName: s.payerName,
      })),
    ],
    [queuedRefs, localSubmissions]
  );

  const duplicateCheck = useMemo(
    () =>
      checkDuplicateReference(ftReference, existingContributions, combinedQueuedRefs),
    [ftReference, existingContributions, combinedQueuedRefs]
  );

  const markCopied = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSelectChannel = (nextChannel: PaymentAccountChannel) => {
    setChannel(nextChannel);
    if (typeof window !== 'undefined') {
      const targetUrl =
        nextChannel === 'telebirr' ? directLinks.telebirr.websiteUrl : directLinks.cbe.websiteUrl;
      window.history.replaceState({}, '', targetUrl);
    }
  };

  const handleSmsInput = (value: string) => {
    setRawSmsText(value);
    const extracted = extractBankSmsDetails(value);
    if (extracted.paymentMethod === 'telebirr') {
      setChannel('telebirr');
    } else if (extracted.referenceId.startsWith('FT')) {
      setChannel('cbe');
    }
    if (extracted.referenceId) {
      setFtReference(normalizeFtReference(extracted.referenceId));
    }
    if (extracted.amountETB && extracted.amountETB > 0) {
      setAmountInput(String(extracted.amountETB));
    }
    setFormError(null);
  };

  const handleQrReceiptParsed = (parsed: ParsedPaymentReceiptQr) => {
    setParsedReceiptBanner(parsed);
    if (parsed.channel === 'telebirr' || parsed.channel === 'cbe') {
      setChannel(parsed.channel);
    }
    if (parsed.referenceId) {
      setFtReference(parsed.referenceId);
    }
    if (parsed.amountETB && parsed.amountETB > 0) {
      setAmountInput(String(parsed.amountETB));
    }
    if (parsed.payerName && !payerName.trim()) {
      setPayerName(parsed.payerName);
    }
    setRawSmsText(parsed.rawText);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const refCheck = validatePaymentReference(ftReference, channel);
    if (!refCheck.valid) {
      setFormError(
        channel === 'cbe'
          ? cp.invalidFtError
          : lang === 'om'
          ? 'Maaloo koodii Ref / FT... sirrii (yoo xiqqaate qubee 6) galchaa.'
          : 'Please enter a valid confirmation Reference ID (at least 6 characters).'
      );
      return;
    }

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError(cp.invalidAmountError);
      return;
    }

    const cleanName = payerName.trim();
    const cleanOrder = orderId.trim();
    if (!cleanName && !cleanOrder) {
      setFormError(cp.missingNameError);
      return;
    }

    if (duplicateCheck.isDuplicate) {
      setFormError(cp.duplicateError);
      return;
    }

    setSubmitting(true);
    try {
      let synced = false;
      if (canSubmitDirectToLedger && onSubmitDirectContribution) {
        const matchedMember = members.find(
          (m) =>
            m.memberId.toLowerCase() === cleanOrder.toLowerCase() ||
            m.memberId.toLowerCase() === (initialParams?.memberId || '').toLowerCase()
        );
        await onSubmitDirectContribution({
          channel,
          memberId: matchedMember?.memberId || initialParams?.memberId || cleanOrder || undefined,
          payerName: cleanName || matchedMember?.fullName || cleanOrder,
          orderId: cleanOrder || matchedMember?.memberId || '',
          phoneNumber: payerPhone.trim(),
          amountETB: numericAmount,
          ftReference: refCheck.normalized,
          ethiopianMonth: selectedMonth,
          ethiopianYear: selectedYear,
          rawSms: rawSmsText.trim() || undefined,
        });
        synced = true;
      }

      const record: CbePendingSubmissionRecord = {
        id: `${channel}-${Date.now().toString(36)}`,
        channel,
        ftReference: refCheck.normalized,
        amountETB: numericAmount,
        orderId: cleanOrder || initialParams?.memberId || '',
        payerName: cleanName || cleanOrder,
        phoneNumber: payerPhone.trim(),
        ethiopianMonth: selectedMonth,
        ethiopianYear: selectedYear,
        rawSms: rawSmsText.trim() || undefined,
        submittedAt: new Date().toISOString(),
        syncedToLedger: synced,
      };

      const updatedList = saveLocalCbePendingSubmission(record);
      setLocalSubmissions(updatedList);
      setLastSubmitted(record);
      setRawSmsText('');
      setFtReference('');
      setParsedReceiptBanner(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : cp.duplicateError);
    } finally {
      setSubmitting(false);
    }
  };

  const shareText = useMemo(
    () =>
      buildCbeShareMessage({
        lang,
        channel,
        centerName,
        url: shareablePaymentUrl,
        amountETB: numericAmount > 0 ? numericAmount : undefined,
        orderId: orderId.trim() || undefined,
        memberName: payerName.trim() || undefined,
      }),
    [lang, channel, centerName, shareablePaymentUrl, numericAmount, orderId, payerName]
  );

  const shareUrls = useMemo(() => buildLinkShareUrls('', shareText), [shareText]);

  const financeNotificationUrls = useMemo(() => {
    if (!lastSubmitted) return null;
    return buildFinanceFtNotificationUrls({
      lang,
      centerName,
      centerPhone: centerSettings?.phone,
      record: lastSubmitted,
    });
  }, [lastSubmitted, lang, centerName, centerSettings?.phone]);

  const liveReceiptVerifyUrl =
    parsedReceiptBanner?.receiptUrl ||
    (normalizeFtReference(ftReference).startsWith('FT') && normalizeFtReference(ftReference).length >= 6
      ? buildCbeReceiptVerificationUrl(ftReference)
      : channel === 'telebirr' && normalizeFtReference(ftReference).length >= 6
      ? buildTelebirrReceiptVerificationUrl(ftReference)
      : '');

  const compactSteps =
    channel === 'telebirr'
      ? lang === 'om'
        ? [
            'Bilbilaan *127# bilbilaa (ykn telebirr SuperApp banaa).',
            'Send Money → Transfer to Bank filadhaa.',
            'Commercial Bank of Ethiopia (CBE) filadhaa.',
            `1000642788314 galchaa, hanga barreessaa, maqaa "${CBE_PRIMARY_ACCOUNT_NAME}" mirkaneessaa, telebirr PIN keessaniin mirkaneessaa.`,
          ]
        : [
            'Dial *127# (or open the telebirr SuperApp).',
            'Select Send Money → Transfer to Bank.',
            'Choose Commercial Bank of Ethiopia (CBE).',
            `Enter 1000642788314, type the amount, verify "${CBE_PRIMARY_ACCOUNT_NAME}", and confirm with your telebirr PIN.`,
          ]
      : lang === 'om'
      ? [
          'Bilbila CBE keessaniin *889# bilbilaa Fi PIN galchaa.',
          'Transfer → Transfer to Other CBE Account filadhaa.',
          `Herreega 1000642788314, hanga Fi Sababa (${remarkString}) galchaa.`,
          `Maqaa "${CBE_PRIMARY_ACCOUNT_NAME}" mirkaneessaa, ergasii 1 deebisaa.`,
        ]
      : [
          'Dial *889# from your CBE-registered phone & enter your 4-digit PIN.',
          'Select Transfer → Transfer to Other CBE Account.',
          `Enter 1000642788314, amount & Remark (${remarkString}).`,
          `Confirm "${CBE_PRIMARY_ACCOUNT_NAME}" appears, then reply 1 to send.`,
        ];

  return (
    <div className="space-y-4">
      {/* Main Easy 2-Step Checkout Card */}
      <section className="rounded-2xl border-2 alf-border-strong alf-surface overflow-hidden shadow-xs">
        {/* Friendly Welcome Banner + 2-Button App Switcher */}
        <div className="alf-geometric-banner px-5 py-4 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              {channel === 'telebirr' ? (
                <Smartphone className="w-5 h-5 text-amber-300" />
              ) : (
                <Landmark className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                {cp.badgeTitle}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-white leading-snug">
                {cp.title}
              </h2>
              <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">{cp.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/20 p-1 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectChannel('cbe')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                channel === 'cbe' ? 'alf-btn-accent shadow-xs' : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <Landmark className="w-3.5 h-3.5 shrink-0" />
              <span>{cp.cbeChannelTab}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectChannel('telebirr')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                channel === 'telebirr'
                  ? 'alf-btn-accent shadow-xs'
                  : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>{cp.telebirrChannelTab}</span>
            </button>
          </div>
        </div>

        {/* Live Payment Status Banner — updates the exact same sent payment link automatically */}
        {livePass && (() => {
          const monthState = getMonthPaymentStateFromLivePass(livePass, selectedMonth);
          if (!monthState.found || (!monthState.isPaid && !monthState.isPartial)) return null;
          return (
            <div
              role="status"
              className={`mx-4 sm:mx-6 mt-4 rounded-xl border-2 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 ${
                monthState.isPaid
                  ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                  : 'border-amber-400 bg-amber-50 dark:bg-amber-950/35 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <CheckCircle2
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    monthState.isPaid ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <div className="min-w-0 text-xs space-y-0.5">
                  <div className="font-extrabold text-sm">
                    {monthState.isPaid
                      ? lang === 'om'
                        ? `KAFFALAMEERA · MIRKANAA’E (${selectedMonth} ${selectedYear} E.C.)`
                        : `PAID & VERIFIED (${selectedMonth} ${selectedYear} E.C.)`
                      : lang === 'om'
                        ? `GAR-TOKKOON KAFFALAME (${selectedMonth} ${selectedYear} E.C.)`
                        : `PARTIALLY PAID (${selectedMonth} ${selectedYear} E.C.)`}
                  </div>
                  <p className="opacity-90">
                    {livePass.memberName} ({livePass.memberId}) ·{' '}
                    <strong className="font-mono-tabular">
                      {formatMoney(monthState.amountETB, currency)}
                    </strong>
                    {livePass.latestReceiptNumber ? ` · ${livePass.latestReceiptNumber}` : ''}
                    {monthState.isPaid
                      ? lang === 'om'
                        ? ' — Irra deebi’anii kaffaluun hin barbaachisu.'
                        : ' — No need to pay again for this month.'
                      : lang === 'om'
                        ? ' — Hanga hafe qofa guutuu dandeessu.'
                        : ' — You may complete only the remaining balance.'}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md bg-white/80 dark:bg-black/25 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>{lang === 'om' ? 'Live' : 'Live Status'}</span>
              </span>
            </div>
          );
        })()}

        {/* Two Simple Side-by-Side Steps */}
        <div className="p-4 sm:p-6 grid lg:grid-cols-12 gap-5">
          {/* STEP 1: Send Money */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full alf-btn-primary text-xs font-extrabold font-mono-tabular flex items-center justify-center shrink-0">
                1
              </span>
              <h3 className="text-sm font-extrabold alf-text-primary">
                {lang === 'om'
                  ? channel === 'telebirr'
                    ? 'telebirr (*127# / SuperApp) irraa Ergi'
                    : 'CBE (*889#) irraa Ergi'
                  : channel === 'telebirr'
                  ? 'Send via telebirr → CBE (*127# / SuperApp)'
                  : 'Send via CBE (*889#)'}
              </h3>
            </div>

            {/* Destination CBE Account Highlight Box */}
            <div className="rounded-xl border-2 alf-border-strong alf-surface-muted p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold alf-text-muted">
                    {cp.destinationAccountLabel}
                  </div>
                  <div className="text-xl font-extrabold font-mono-tabular alf-text-brand tracking-wider mt-0.5">
                    {CBE_PRIMARY_ACCOUNT}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void markCopied('account', CBE_PRIMARY_ACCOUNT)}
                  className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-2 text-xs font-bold alf-text-primary hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'account' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'account' ? cp.copiedLabel : cp.copyAccountBtn}</span>
                </button>
              </div>

              <div className="pt-2 border-t alf-border flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-bold alf-text-primary min-w-0">
                  <Building2 className="w-4 h-4 alf-text-gold shrink-0" />
                  <span className="truncate">{CBE_PRIMARY_ACCOUNT_NAME}</span>
                </div>
                <span className="text-[11px] font-semibold alf-text-muted shrink-0">CBE</span>
              </div>

              {/* Quick Amount Chips */}
              <div className="pt-2 border-t alf-border space-y-1.5">
                <div className="text-[11px] font-semibold alf-text-muted">
                  {lang === 'om' ? 'Hanga Saffisaan Filadhu (ETB):' : 'Quick Amount (ETB):'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_AMOUNT_PRESETS.map((preset) => {
                    const active = numericAmount === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(String(preset))}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold font-mono-tabular whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          active
                            ? 'alf-btn-primary border-transparent'
                            : 'alf-border alf-surface alf-text-primary hover:opacity-85'
                        }`}
                      >
                        {preset.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 1-Tap USSD Dial CTA */}
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <a
                  href={activeAccount.ussdDialUrl}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl alf-btn-accent px-4 py-2.5 text-xs font-extrabold whitespace-nowrap shadow-xs"
                >
                  <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                  <span>{channel === 'telebirr' ? cp.dial127Btn : cp.dial889Btn}</span>
                </a>
                <button
                  type="button"
                  onClick={() => void markCopied('ussd', activeAccount.ussd)}
                  className="inline-flex items-center gap-1.5 rounded-xl border alf-border alf-surface px-3 py-2.5 text-xs font-bold alf-text-primary hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'ussd' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'ussd' ? cp.copiedLabel : activeAccount.ussd}</span>
                </button>
              </div>
            </div>

            {/* Short Clear Numbered Steps */}
            <ol className="rounded-xl border alf-border alf-surface p-3.5 space-y-2">
              {compactSteps.map((stepText, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs alf-text-secondary">
                  <span className="w-5 h-5 rounded-full alf-surface-muted border alf-border font-mono-tabular text-[11px] font-bold alf-text-brand flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span className="leading-snug">{stepText}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* STEP 2: Easy Confirmation */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full alf-btn-accent text-xs font-extrabold font-mono-tabular flex items-center justify-center shrink-0">
                  2
                </span>
                <h3 className="text-sm font-extrabold alf-text-primary">
                  {lang === 'om'
                    ? 'Kaffaltii Keessan Mirkaneessaa'
                    : 'Confirm Your Payment (QR, SMS, or Ref)'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setQrScannerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl alf-btn-accent px-3.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>{cp.scanReceiptQrBtn}</span>
              </button>
            </div>

            <div className="rounded-xl border alf-border alf-surface p-4 sm:p-5 space-y-3.5 shadow-xs">
              {parsedReceiptBanner && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{cp.qrParsedBannerTitle}</span>
                    </div>
                    <div className="font-mono-tabular text-[11px] alf-text-primary flex flex-wrap items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded alf-badge-brand font-bold uppercase">
                        {parsedReceiptBanner.channel}
                      </span>
                      <span className="font-bold">{parsedReceiptBanner.referenceId}</span>
                      {parsedReceiptBanner.amountETB && (
                        <span className="alf-text-gold font-bold">
                          {formatMoney(parsedReceiptBanner.amountETB, currency)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {parsedReceiptBanner.receiptUrl && (
                      <a
                        href={parsedReceiptBanner.receiptUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border alf-border alf-surface px-2.5 py-1 text-[11px] font-bold alf-text-brand hover:opacity-85 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{cp.openOfficialReceiptBtn}</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setParsedReceiptBanner(null)}
                      aria-label={t.labels.closePanel}
                      className="p-1 rounded-md alf-text-muted hover:opacity-80"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {lastSubmitted && (
                <div
                  role="status"
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                        {cp.submittedTitle}
                      </div>
                      <p className="text-[11px] alf-text-secondary leading-relaxed">
                        {lastSubmitted.syncedToLedger ? cp.submittedLedgerDesc : cp.submittedPublicDesc}
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                        <span className="px-2 py-0.5 rounded border border-emerald-500/40 alf-surface font-bold alf-text-primary">
                          {lastSubmitted.ftReference}
                        </span>
                        <span className="px-2 py-0.5 rounded border alf-border alf-surface font-bold alf-text-gold">
                          {formatMoney(lastSubmitted.amountETB, currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {financeNotificationUrls && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href={financeNotificationUrls.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{cp.sendWhatsappFinance}</span>
                      </a>
                      <a
                        href={financeNotificationUrls.smsUrl}
                        className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{cp.sendSmsFinance}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void markCopied('receipt', financeNotificationUrls.summaryText)}
                        className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-semibold alf-text-primary hover:opacity-85 whitespace-nowrap cursor-pointer"
                      >
                        {copiedKey === 'receipt' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'receipt' ? cp.copiedLabel : cp.copyReceiptBtn}</span>
                      </button>
                      {!lastSubmitted.syncedToLedger && onRequestSignInToSync && (
                        <button
                          type="button"
                          onClick={onRequestSignInToSync}
                          className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-semibold alf-text-brand hover:opacity-85 whitespace-nowrap cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>{cp.signInSyncBtn}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-400/50 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                {/* 1-Step SMS Paste Auto-Fill */}
                <div className="rounded-xl border alf-border alf-surface-muted p-3 space-y-1.5">
                  <label
                    htmlFor="cbe-sms-paste"
                    className="flex items-center gap-1.5 text-[11px] font-bold alf-text-brand"
                  >
                    <Sparkles className="w-3.5 h-3.5 alf-text-gold shrink-0" />
                    <span>{cp.pasteSmsLabel}</span>
                  </label>
                  <textarea
                    id="cbe-sms-paste"
                    rows={2}
                    value={rawSmsText}
                    onChange={(e) => handleSmsInput(e.target.value)}
                    placeholder={cp.pasteSmsPlaceholder}
                    className="w-full rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  {rawSmsText.trim() && parsedSms.referenceId && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                      <span className="px-2 py-0.5 rounded alf-badge-brand font-bold">
                        {parsedSms.bankName || (channel === 'telebirr' ? 'telebirr' : 'CBE')}
                      </span>
                      <span className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold">
                        {parsedSms.referenceId}
                      </span>
                      {parsedSms.amountETB && (
                        <span className="px-2 py-0.5 rounded alf-badge-gold font-bold">
                          {formatMoney(parsedSms.amountETB, currency)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Essential 4 Fields */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="cbe-ft-ref"
                      className="block text-xs font-semibold alf-text-secondary mb-1"
                    >
                      {channel === 'telebirr' ? cp.telebirrRefLabel : cp.ftRefLabel}
                    </label>
                    <input
                      id="cbe-ft-ref"
                      type="text"
                      required
                      maxLength={36}
                      value={ftReference}
                      onChange={(e) => {
                        setFtReference(e.target.value.toUpperCase());
                        setFormError(null);
                      }}
                      placeholder={
                        channel === 'telebirr' ? cp.telebirrRefPlaceholder : cp.ftRefPlaceholder
                      }
                      className={`w-full rounded-lg border px-3 py-2 text-xs font-mono-tabular alf-surface alf-text-primary focus:outline-none focus:ring-2 ${
                        duplicateCheck.isDuplicate
                          ? 'border-rose-500 focus:ring-rose-500'
                          : 'alf-border focus:ring-emerald-600'
                      }`}
                    />
                    {liveReceiptVerifyUrl && (
                      <a
                        href={liveReceiptVerifyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold alf-text-brand hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{cp.openOfficialReceiptBtn}</span>
                      </a>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="cbe-amount-etb"
                      className="block text-xs font-semibold alf-text-secondary mb-1"
                    >
                      {cp.amountLabel}
                    </label>
                    <input
                      id="cbe-amount-etb"
                      type="number"
                      required
                      min={1}
                      step="any"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="1000"
                      className="w-full rounded-lg border alf-border alf-surface px-3 py-2 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="cbe-payer-name"
                      className="block text-xs font-semibold alf-text-secondary mb-1"
                    >
                      {cp.payerNameLabel}
                    </label>
                    <input
                      id="cbe-payer-name"
                      type="text"
                      required
                      maxLength={100}
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder={lang === 'om' ? 'Maqaa guutuu...' : 'Full Name...'}
                      className="w-full rounded-lg border alf-border alf-surface px-3 py-2 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="cbe-payer-phone"
                      className="block text-xs font-semibold alf-text-secondary mb-1"
                    >
                      {cp.payerPhoneLabel}
                    </label>
                    <input
                      id="cbe-payer-phone"
                      type="tel"
                      required
                      maxLength={30}
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(e.target.value)}
                      placeholder="+2519..."
                      className="w-full rounded-lg border alf-border alf-surface px-3 py-2 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                {/* Collapsible Optional Member ID & Ethiopian Month */}
                <div className="rounded-lg border alf-border alf-surface-muted px-3 py-2 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowOptionalDetails((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-2 text-[11px] font-semibold alf-text-secondary cursor-pointer"
                  >
                    <span>
                      {lang === 'om'
                        ? `Lakk. Miseensaa / Ji'a: ${orderId || '—'} · ${selectedMonth} ${selectedYear} E.C.`
                        : `Member / Order ID & Period: ${orderId || 'Optional'} · ${selectedMonth} ${selectedYear} E.C.`}
                    </span>
                    {showOptionalDetails ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>

                  {showOptionalDetails && (
                    <div className="grid sm:grid-cols-3 gap-2.5 pt-1 border-t alf-border">
                      <div>
                        <label
                          htmlFor="cbe-order-id"
                          className="block text-[11px] font-semibold alf-text-secondary mb-1"
                        >
                          {cp.orderIdLabel}
                        </label>
                        <input
                          id="cbe-order-id"
                          type="text"
                          maxLength={50}
                          value={orderId}
                          onChange={(e) => setOrderId(e.target.value)}
                          placeholder={cp.orderIdPlaceholder}
                          className="w-full rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="cbe-eth-month"
                          className="block text-[11px] font-semibold alf-text-secondary mb-1"
                        >
                          {t.labels.ethiopianMonth}
                        </label>
                        <select
                          id="cbe-eth-month"
                          value={selectedMonth}
                          onChange={(e) => setSelectedMonth(e.target.value)}
                          className="w-full rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                          {ETHIOPIAN_MONTHS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="cbe-eth-year"
                          className="block text-[11px] font-semibold alf-text-secondary mb-1"
                        >
                          {t.labels.ethiopianYear}
                        </label>
                        <input
                          id="cbe-eth-year"
                          type="number"
                          min={2010}
                          max={2050}
                          value={selectedYear}
                          onChange={(e) => setSelectedYear(Number(e.target.value) || nowEth.year)}
                          className="w-full rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {duplicateCheck.isDuplicate && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-400/50 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{cp.duplicateError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || duplicateCheck.isDuplicate}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl alf-btn-primary px-4 py-3 text-xs sm:text-sm font-extrabold disabled:opacity-60 cursor-pointer transition-opacity shadow-xs"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>
                    {submitting
                      ? '...'
                      : canSubmitDirectToLedger
                      ? cp.submitToLedgerBtn
                      : cp.submitFtBtn}
                  </span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Collapsible Share Payment Links Drawer (CBE & telebirr) */}
      <section className="rounded-2xl border alf-border alf-surface overflow-hidden">
        <button
          type="button"
          onClick={() => setShowShareLinks((prev) => !prev)}
          className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-2 text-left hover:opacity-90 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-4 h-4 alf-text-brand shrink-0" />
            <span className="text-xs sm:text-sm font-bold alf-text-primary truncate">
              {cp.directLinksTitle}
            </span>
          </div>
          {showShareLinks ? (
            <ChevronUp className="w-4 h-4 alf-text-muted shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 alf-text-muted shrink-0" />
          )}
        </button>

        {showShareLinks && (
          <div className="px-4 sm:px-5 pb-4 pt-2 border-t alf-border space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  {
                    key: 'cbe' as const,
                    label: cp.cbeDirectLinkLabel,
                    info: directLinks.cbe,
                  },
                  {
                    key: 'telebirr' as const,
                    label: cp.telebirrDirectLinkLabel,
                    info: directLinks.telebirr,
                  },
                ] as const
              ).map((item) => {
                const isSelected = channel === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectChannel(item.key)}
                    className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'alf-btn-primary border-transparent'
                        : 'alf-border alf-surface alf-text-secondary hover:opacity-90'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <LinkVisualPreviewCard
              kind="payment"
              url={channel === 'telebirr' ? directLinks.telebirr.websiteUrl : directLinks.cbe.websiteUrl}
              lang={lang}
              shareText={shareText}
              customTitle={`${
                channel === 'telebirr' ? cp.telebirrDirectLinkLabel : cp.cbeDirectLinkLabel
              } · Markazul Furqan`}
              openUrl={
                channel === 'telebirr' ? directLinks.telebirr.websiteUrl : directLinks.cbe.websiteUrl
              }
              onOpen={() => handleSelectChannel(channel)}
              openLabel={t.shareLinks.openLinkBtn}
              compact
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] alf-text-muted">{cp.payLinkCardSubtitle}</span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={shareUrls.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{cp.shareWhatsappLinkBtn}</span>
                </a>
                <a
                  href={shareUrls.smsUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{cp.shareSmsLinkBtn}</span>
                </a>
              </div>
            </div>

            {localSubmissions.length > 0 && (
              <div className="pt-2 border-t alf-border space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider alf-text-muted">
                  {cp.recentLocalTitle} ({localSubmissions.length})
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {localSubmissions.slice(0, 6).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border alf-border alf-surface-muted px-3 py-2 text-[11px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-tabular font-bold alf-text-brand truncate">
                          {item.ftReference}
                        </div>
                        <div className="alf-text-secondary truncate">
                          {item.payerName || item.orderId || '—'} · {item.ethiopianMonth}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono-tabular">
                        <div className="font-bold alf-text-primary">
                          {formatMoney(item.amountETB, currency)}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            item.syncedToLedger
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'alf-text-gold'
                          }`}
                        >
                          {item.syncedToLedger
                            ? lang === 'om'
                              ? 'Pending Ledger'
                              : 'In Ledger'
                            : lang === 'om'
                            ? 'Qabameera'
                            : 'Saved'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <ReceiptQrScannerModal
        isOpen={qrScannerOpen}
        lang={lang}
        onClose={() => setQrScannerOpen(false)}
        onReceiptParsed={handleQrReceiptParsed}
      />
    </div>
  );
};
