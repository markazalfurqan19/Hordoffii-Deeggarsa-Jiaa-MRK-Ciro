import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ExternalLink,
  FileText,
  Info,
  MessageCircle,
  MessageSquare,
  Printer,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  CenterSetting,
  Contribution,
  ContributionStatus,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PaymentMethod,
  PledgeHistoryEntry,
  SCHEMA_LIMITS,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { checkDuplicateReference, extractBankSmsDetails } from '../utils/smsRefExtractor';
import {
  PrintableReceiptData,
  downloadReceiptPDF,
  formatPrintableReceipt,
} from '../utils/pdfGenerator';
import { compressProofFile } from '../utils/bankImageUtils';
import { printSheetElement } from '../utils/printHelper';
import {
  buildMemberNotificationDispatchTargets,
  computeMemberPeriodObligation,
  formatMemberReceiptShareMessage,
  validateContributionPayment,
} from '../utils/financeEngine';
import { EthiopianDateInput } from './EthiopianDateInput';
import { ReceiptQrScannerModal } from './ReceiptQrScannerModal';
import {
  ParsedPaymentReceiptQr,
  buildCbeReceiptVerificationUrl,
  buildTelebirrReceiptVerificationUrl,
} from '../utils/paymentLink';

interface ContributionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    data: Omit<Contribution, 'id' | 'recordedBy' | 'createdAt' | 'updatedAt'> & {
      ethiopianMonths?: string[];
    }
  ) => Promise<void>;
  members: Member[];
  contributions: Contribution[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  centerSettings: CenterSetting;
  editingContribution: Contribution | null;
  preselectedMember: Member | null;
  preselectedPeriod?: { month: string; year: number; amountETB?: number } | null;
  suggestedReceiptNo: string;
  canVerify?: boolean;
  isFinanceOfficer?: boolean;
  canEditReceiptNumber?: boolean;
  isOnline?: boolean;
  queuedRefs?: Array<{
    transactionReference?: string;
    receiptNumber?: string;
    memberName?: string;
  }>;
  currency?: DisplayCurrency;
  lang: Language;
}

export const ContributionModal: React.FC<ContributionModalProps> = ({
  isOpen,
  onClose,
  onSave,
  members,
  contributions,
  pledges,
  pledgeHistory,
  obligations,
  centerSettings,
  editingContribution,
  preselectedMember,
  preselectedPeriod,
  suggestedReceiptNo,
  canVerify = true,
  isFinanceOfficer = false,
  canEditReceiptNumber = false,
  isOnline = true,
  queuedRefs = [],
  currency = 'ETB',
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const receiptSheetRef = useRef<HTMLDivElement | null>(null);

  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [amountETB, setAmountETB] = useState('500');
  const [ethiopianMonth, setEthiopianMonth] = useState<string>(currentEth.month);
  const [selectedMonths, setSelectedMonths] = useState<string[]>([currentEth.month]);
  const [ethiopianYear, setEthiopianYear] = useState(String(currentEth.year));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transactionReference, setTransactionReference] = useState('');
  const [smsRawText, setSmsRawText] = useState('');
  const [smsDetectedInfo, setSmsDetectedInfo] = useState<{
    bankName: string;
    referenceId: string;
    amountETB: number | null;
    noMatch?: boolean;
  } | null>(null);
  const [isAdvancePayment, setIsAdvancePayment] = useState(false);
  const [proofFileUrl, setProofFileUrl] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [processingFile, setProcessingFile] = useState(false);
  const [status, setStatus] = useState<ContributionStatus>('completed');
  const [notes, setNotes] = useState('');
  const [verificationNotes, setVerificationNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptQrOpen, setReceiptQrOpen] = useState(false);
  const [scannedReceiptUrl, setScannedReceiptUrl] = useState('');
  const [printableReceipt, setPrintableReceipt] = useState<PrintableReceiptData | null>(null);
  const [receiptSnapshot, setReceiptSnapshot] = useState<Contribution | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (editingContribution) {
        setSelectedMemberId(editingContribution.memberId);
        setReceiptNumber(editingContribution.receiptNumber);
        setAmountETB(String(editingContribution.amountETB));
        setEthiopianMonth(editingContribution.ethiopianMonth);
        setSelectedMonths([editingContribution.ethiopianMonth]);
        setEthiopianYear(String(editingContribution.ethiopianYear));
        setPaymentMethod(editingContribution.paymentMethod);
        setPaymentDate(
          (
            editingContribution.paymentDate ||
            editingContribution.createdAt ||
            new Date().toISOString()
          ).slice(0, 10)
        );
        setTransactionReference(editingContribution.transactionReference || '');
        setIsAdvancePayment(Boolean(editingContribution.isAdvancePayment));
        setProofFileUrl(editingContribution.proofFileUrl || '');
        setProofFileName(
          editingContribution.proofFileName || editingContribution.transactionReference || ''
        );
        setStatus(
          editingContribution.status === 'verified' ? 'completed' : editingContribution.status
        );
        setNotes(editingContribution.notes || '');
        setVerificationNotes(editingContribution.verificationNotes || '');
      } else {
        const targetMember = preselectedMember || members[0] || null;
        const targetMonth = preselectedPeriod?.month || currentEth.month;
        const targetYear = preselectedPeriod?.year || currentEth.year;
        const initialAmount =
          preselectedPeriod?.amountETB && preselectedPeriod.amountETB > 0
            ? preselectedPeriod.amountETB
            : targetMember?.monthlyPledgeETB || 500;

        setSelectedMemberId(targetMember ? targetMember.memberId : '');
        setReceiptNumber(suggestedReceiptNo);
        setAmountETB(String(initialAmount));
        setEthiopianMonth(targetMonth);
        setSelectedMonths([targetMonth]);
        setEthiopianYear(String(targetYear));
        setPaymentMethod('bank_transfer');
        setPaymentDate(new Date().toISOString().slice(0, 10));
        setTransactionReference('');
        setIsAdvancePayment(false);
        setProofFileUrl('');
        setProofFileName('');
        setStatus(centerSettings.requirePaymentVerification ? 'pending' : 'completed');
        setNotes('');
        setVerificationNotes('');
      }
      setSmsRawText('');
      setSmsDetectedInfo(null);
      setScannedReceiptUrl('');
      setReceiptQrOpen(false);
      setError(null);
      setPrintableReceipt(null);
      setReceiptSnapshot(null);
    }
  }, [
    isOpen,
    editingContribution,
    preselectedMember,
    preselectedPeriod,
    members,
    suggestedReceiptNo,
    centerSettings.requirePaymentVerification,
  ]);

  const primaryMonth = editingContribution
    ? ethiopianMonth
    : selectedMonths[0] || currentEth.month;
  const parsedYear = Number(ethiopianYear) || currentEth.year;

  const liveObligation = useMemo(() => {
    const member = members.find((m) => m.memberId === selectedMemberId);
    if (!member) return null;
    const pledge =
      pledges.find((p) => p.memberId === member.memberId && p.status === 'active') ||
      pledges.find((p) => p.memberId === member.memberId) ||
      null;
    const existingOb =
      obligations.find(
        (ob) =>
          ob.memberId === member.memberId &&
          ob.ethiopianYear === parsedYear &&
          ob.ethiopianMonth === primaryMonth
      ) || null;
    const filteredContribs = editingContribution
      ? contributions.filter((c) => c.id !== editingContribution.id)
      : contributions;

    return computeMemberPeriodObligation({
      member,
      pledge,
      pledgeHistory,
      existingObligation: existingOb,
      contributions: filteredContribs,
      ethiopianYear: parsedYear,
      ethiopianMonth: primaryMonth,
      nowEth: currentEth,
    });
  }, [
    members,
    selectedMemberId,
    pledges,
    obligations,
    parsedYear,
    primaryMonth,
    editingContribution,
    contributions,
    pledgeHistory,
    currentEth,
  ]);

  const liveDuplicateTxRef = useMemo(
    () =>
      checkDuplicateReference(
        transactionReference,
        contributions,
        queuedRefs,
        editingContribution?.id
      ),
    [transactionReference, contributions, queuedRefs, editingContribution?.id]
  );

  const liveDuplicateQueuedReceipt = useMemo(() => {
    if (editingContribution) return false;
    const clean = receiptNumber.trim().toUpperCase();
    if (!clean) return false;
    return queuedRefs.some((q) => (q.receiptNumber || '').trim().toUpperCase() === clean);
  }, [editingContribution, receiptNumber, queuedRefs]);

  if (!isOpen) return null;

  const handleMemberChange = (code: string) => {
    setSelectedMemberId(code);
    const found = members.find((m) => m.memberId === code);
    if (found && !editingContribution) {
      const pledge = pledges.find((p) => p.memberId === found.memberId && p.status === 'active');
      setAmountETB(String(pledge?.monthlyAmountETB || found.monthlyPledgeETB || 500));
    }
  };

  const toggleMonth = (month: string) => {
    setSelectedMonths((prev) => {
      if (prev.includes(month)) {
        return prev.filter((m) => m !== month);
      }
      return ETHIOPIAN_MONTHS.filter((m) => prev.includes(m) || m === month);
    });
  };

  const handleExtractSms = (textInput?: string) => {
    const raw = textInput !== undefined ? textInput : smsRawText;
    if (!raw.trim()) {
      setSmsDetectedInfo(null);
      return;
    }
    const extracted = extractBankSmsDetails(raw);
    if (!extracted.referenceId && !extracted.amountETB) {
      setSmsDetectedInfo({
        bankName: extracted.bankName,
        referenceId: '',
        amountETB: null,
        noMatch: true,
      });
      return;
    }
    if (extracted.referenceId) {
      setTransactionReference(extracted.referenceId.slice(0, SCHEMA_LIMITS.CONTRIBUTION_TX_REF));
    }
    if (extracted.amountETB && extracted.amountETB > 0) {
      setAmountETB(String(extracted.amountETB));
    }
    if (extracted.paymentMethod) {
      setPaymentMethod(extracted.paymentMethod);
    }
    setSmsDetectedInfo({
      bankName: extracted.bankName,
      referenceId: extracted.referenceId,
      amountETB: extracted.amountETB,
      noMatch: false,
    });
  };

  const handleQrReceiptParsed = (parsed: ParsedPaymentReceiptQr) => {
    setSmsRawText(parsed.rawText || parsed.receiptUrl || parsed.referenceId);
    if (parsed.referenceId) {
      setTransactionReference(parsed.referenceId.slice(0, SCHEMA_LIMITS.CONTRIBUTION_TX_REF));
    }
    if (parsed.amountETB && parsed.amountETB > 0) {
      setAmountETB(String(parsed.amountETB));
    }
    if (parsed.channel === 'telebirr') {
      setPaymentMethod('telebirr');
    } else if (parsed.channel === 'cbe') {
      setPaymentMethod('bank_transfer');
    }
    setScannedReceiptUrl(parsed.receiptUrl || '');
    setSmsDetectedInfo({
      bankName:
        parsed.channel === 'telebirr'
          ? 'Telebirr'
          : parsed.channel === 'cbe'
          ? 'Commercial Bank of Ethiopia (CBE)'
          : 'Bank Receipt',
      referenceId: parsed.referenceId,
      amountETB: parsed.amountETB,
      noMatch: false,
    });
    setError(null);
  };

  const handleSelectProofFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingFile(true);
    setError(null);
    try {
      const processed = await compressProofFile(
        file,
        t.labels.invalidImageFile,
        t.labels.proofTooLarge
      );
      setProofFileUrl(processed.dataUrl);
      setProofFileName(processed.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.labels.invalidImageFile);
    } finally {
      setProcessingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedMember = members.find((m) => m.memberId === selectedMemberId);
    const cleanMemberName = (
      matchedMember?.fullName ||
      editingContribution?.memberName ||
      ''
    )
      .trim()
      .slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_NAME);
    const cleanMemberId = selectedMemberId.trim().slice(0, SCHEMA_LIMITS.CONTRIBUTION_MEMBER_ID);
    const cleanReceipt = receiptNumber.trim().slice(0, SCHEMA_LIMITS.CONTRIBUTION_RECEIPT);
    const cleanTxRef = transactionReference.trim().slice(0, SCHEMA_LIMITS.CONTRIBUTION_TX_REF);
    const amount = Number(amountETB);
    const year = Number(ethiopianYear);

    if (!cleanMemberId || !cleanMemberName || !cleanReceipt) {
      setError(
        lang === 'om'
          ? 'Maaloo miseensa fi lakkoofsa nagahee filadhaa.'
          : 'Please select a member and valid receipt number.'
      );
      return;
    }
    if (!editingContribution && selectedMonths.length === 0) {
      setError(
        lang === 'om'
          ? "Maaloo yoo xiqqaate ji'a Itoophiyaa tokko filadhaa."
          : 'Please select at least one Ethiopian month.'
      );
      return;
    }
    if (Number.isNaN(year) || year < 2000 || year > 2100) {
      setError(lang === 'om' ? 'Bara Itoophiyaa sirrii galchaa.' : 'Enter a valid Ethiopian year.');
      return;
    }

    if (liveDuplicateTxRef.isDuplicate) {
      setError(
        liveDuplicateTxRef.source === 'offline_queue'
          ? t.smsExtractor.duplicateQueue
          : t.smsExtractor.duplicateLedger
      );
      return;
    }
    if (liveDuplicateQueuedReceipt) {
      setError(
        lang === 'om'
          ? `Lakkoofsi nagahee "${cleanReceipt}" toora offline keessa jira.`
          : `Receipt number "${cleanReceipt}" is already in the offline sync queue.`
      );
      return;
    }

    const allowAdvance = centerSettings.allowAdvancePayments !== false;
    const isMultiMonth = !editingContribution && selectedMonths.length > 1;
    const validation = validateContributionPayment({
      amountETB: amount,
      receiptNumber: cleanReceipt,
      transactionReference: cleanTxRef,
      memberId: cleanMemberId,
      ethiopianYear: year,
      ethiopianMonth: primaryMonth,
      expectedAmountETB: liveObligation?.expectedAmountETB ?? 0,
      alreadyPaidOrPendingETB:
        (liveObligation?.paidAmountETB ?? 0) + (liveObligation?.pendingAmountETB ?? 0),
      existingContributions: contributions,
      editingContributionId: editingContribution?.id,
      allowAdvanceOrOverpayment: allowAdvance && (isAdvancePayment || isMultiMonth),
    });

    if (!validation.valid) {
      if (validation.errorCode === 'invalid_amount') {
        setError(
          lang === 'om'
            ? 'Hangi maallaqaa 0 ol ta’uu qaba.'
            : 'Contribution amount must be greater than 0.'
        );
      } else if (validation.errorCode === 'duplicate_receipt') {
        setError(
          lang === 'om'
            ? `Lakkoofsi nagahee "${cleanReceipt}" duraanuu galmaa’eera.`
            : `Receipt number "${cleanReceipt}" already exists.`
        );
      } else if (validation.errorCode === 'duplicate_tx_ref') {
        setError(
          lang === 'om'
            ? `Koodiin baankii / Ref "${cleanTxRef}" duraanuu itti fayyadamameera.`
            : `Transaction reference "${cleanTxRef}" is already used by another payment.`
        );
      } else if (validation.errorCode === 'exceeds_outstanding') {
        setError(
          lang === 'om'
            ? `Hangi galchitan haftee ji'a kanaa (${formatETB(validation.remainingBeforePaymentETB)}) caala. Kaffaltii dursaa yoo ta'e "Advance Payment" filadhaa.`
            : `Amount exceeds remaining balance (${formatETB(validation.remainingBeforePaymentETB)}). Enable Advance Payment if paying ahead.`
        );
      }
      return;
    }

    const activePledge =
      pledges.find((p) => p.memberId === cleanMemberId && p.status === 'active') || null;
    const targetStatus: ContributionStatus =
      !canVerify && !editingContribution ? 'pending' : status;

    setSubmitting(true);
    setError(null);
    try {
      const targetMonth = editingContribution ? ethiopianMonth : selectedMonths[0];
      await onSave({
        memberId: cleanMemberId,
        memberName: cleanMemberName,
        receiptNumber: cleanReceipt,
        amountETB: amount,
        ethiopianMonth: targetMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianMonths: editingContribution ? [ethiopianMonth] : selectedMonths,
        ethiopianYear: year,
        paymentMethod,
        paymentDate: paymentDate || new Date().toISOString().slice(0, 10),
        transactionReference: cleanTxRef,
        isAdvancePayment: isAdvancePayment || isMultiMonth,
        pledgeId: editingContribution?.pledgeId || activePledge?.id || '',
        obligationId: editingContribution?.obligationId || liveObligation?.obligationKey || '',
        proofFileUrl: proofFileUrl.slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_URL),
        proofFileName: proofFileName.slice(0, SCHEMA_LIMITS.CONTRIBUTION_PROOF_NAME),
        notes: notes.trim().slice(0, SCHEMA_LIMITS.CONTRIBUTION_NOTES),
        ...(isFinanceOfficer
          ? {
              verificationNotes: verificationNotes
                .trim()
                .slice(0, SCHEMA_LIMITS.CONTRIBUTION_VERIFICATION_NOTES),
            }
          : {}),
        status: targetStatus,
      });

      if (
        isOnline &&
        !editingContribution &&
        (targetStatus === 'completed' || targetStatus === 'verified')
      ) {
        void confetti({
          particleCount: 55,
          spread: 60,
          origin: { y: 0.7 },
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReceipt = () => {
    const matchedMember = members.find((m) => m.memberId === selectedMemberId);
    const recipientEmail = matchedMember?.email?.trim() || '';
    if (!recipientEmail) {
      setError(t.labels.noMemberEmail);
      return;
    }

    const amount = Number(amountETB);
    const year = Number(ethiopianYear);
    if (!selectedMemberId || !receiptNumber.trim() || Number.isNaN(amount) || amount <= 0) {
      setError(
        lang === 'om'
          ? 'Maaloo odeeffannoo nagahee sirrii guutaa.'
          : 'Please ensure member, receipt number, and valid amount are filled.'
      );
      return;
    }

    const periodLabel = editingContribution
      ? ethiopianMonth
      : selectedMonths.length > 0
      ? selectedMonths.join(', ')
      : ethiopianMonth;

    const totalForPreview = editingContribution
      ? amount
      : amount * Math.max(1, selectedMonths.length);

    setError(null);
    const snapshot: Contribution = {
      id: editingContribution?.id || 'preview',
      memberId: selectedMemberId.trim(),
      memberName:
        matchedMember?.fullName || editingContribution?.memberName || selectedMemberId.trim(),
      receiptNumber: receiptNumber.trim(),
      amountETB: totalForPreview,
      ethiopianMonth: periodLabel,
      ethiopianYear: Number.isNaN(year) ? currentEth.year : year,
      paymentMethod,
      paymentDate,
      proofFileUrl,
      proofFileName,
      transactionReference: transactionReference.trim() || proofFileName || '',
      notes: notes.trim(),
      recordedBy: editingContribution?.recordedBy || '',
      status,
      createdAt: editingContribution?.createdAt || new Date().toISOString(),
    };

    const formatted = formatPrintableReceipt(snapshot, recipientEmail, centerSettings, lang);
    setReceiptSnapshot(snapshot);
    setPrintableReceipt(formatted);
  };

  const numericAmount = Number(amountETB) || 0;
  const multiMonthCount = editingContribution ? 1 : selectedMonths.length;
  const totalCalculatedETB = numericAmount * multiMonthCount;
  const isPdfProof =
    proofFileUrl.startsWith('data:application/pdf') ||
    proofFileName.toLowerCase().endsWith('.pdf');
  const blockedDuplicate = liveDuplicateTxRef.isDuplicate || liveDuplicateQueuedReceipt;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center alf-backdrop p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border alf-border alf-surface shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b alf-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/loog_6003b99d.jpg"
              alt="Al-Furqaan Logo"
              className="w-9 h-9 rounded-full object-cover border alf-border bg-white shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold alf-text-muted truncate">{t.appName}</div>
              <h2 className="text-base font-bold alf-text-primary truncate">
                {editingContribution ? t.actions.edit : t.actions.recordPayment}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg alf-text-muted hover:opacity-80 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {printableReceipt && receiptSnapshot ? (
          <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="no-print rounded-lg border alf-badge-brand px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                {t.labels.receiptPreparedFor}{' '}
                <strong className="font-semibold">{printableReceipt.recipientEmail}</strong>
              </span>
              <span className="font-mono-tabular text-[11px] opacity-80">
                {new Date(printableReceipt.loggedAt).toLocaleTimeString()}
              </span>
            </div>

            <div
              ref={receiptSheetRef}
              className="print-receipt-sheet rounded-xl border alf-border bg-white text-slate-900 overflow-hidden shadow-xs"
            >
              <div className="alf-geometric-banner px-5 py-4 flex items-center gap-3.5 text-white">
                <img
                  src={printableReceipt.logoUrl}
                  alt="Al-Furqaan Logo"
                  className="w-12 h-12 rounded-full object-cover border border-amber-300/40 bg-white shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-amber-300 truncate">
                    {printableReceipt.centerName}
                  </div>
                  <div className="text-[11px] text-slate-200 tracking-wide">
                    NAGAHEE KAFFALTII DIJITAALAA / OFFICIAL RECEIPT
                  </div>
                  {printableReceipt.centerContact && (
                    <div className="text-[10px] text-slate-300 mt-0.5 font-mono-tabular">
                      {printableReceipt.centerContact}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                  <div>
                    <div className="text-[11px] text-slate-500">{t.labels.receiptNo}</div>
                    <div className="text-sm font-bold font-mono-tabular text-slate-900">
                      {printableReceipt.receiptNumber}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">
                      {t.labels.date}:{' '}
                      <span className="font-mono-tabular">{printableReceipt.formattedDate}</span>
                    </div>
                    <div className="font-semibold text-emerald-700">
                      {printableReceipt.statusLabel}
                    </div>
                  </div>
                </div>

                <table className="w-full text-left border-collapse border border-slate-200">
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700 w-40">
                        {t.labels.fullName}
                      </th>
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {printableReceipt.memberName}
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700">
                        {t.labels.memberCode}
                      </th>
                      <td className="py-2 px-3 font-mono-tabular text-slate-800">
                        {printableReceipt.memberId}
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700">
                        {t.labels.ethiopianMonth}
                      </th>
                      <td className="py-2 px-3 text-slate-800">
                        {printableReceipt.ethiopianPeriod}
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700">
                        {t.labels.paymentMethod}
                      </th>
                      <td className="py-2 px-3 text-slate-800">
                        {printableReceipt.paymentMethodLabel}
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700">
                        {t.labels.proofColumn}
                      </th>
                      <td className="py-2 px-3 font-mono-tabular text-slate-800">
                        {printableReceipt.transactionReference}
                      </td>
                    </tr>
                    <tr>
                      <th className="py-2 px-3 bg-slate-50 font-semibold text-slate-700">
                        {t.labels.notes}
                      </th>
                      <td className="py-2 px-3 text-slate-700">{printableReceipt.notes}</td>
                    </tr>
                  </tbody>
                </table>

                <div className="rounded-lg border border-emerald-700/25 bg-emerald-50 px-4 py-3 flex items-center justify-between">
                  <span className="font-bold text-emerald-950">
                    {lang === 'om' ? 'Waliigala Kaffalame' : 'Total Paid'}
                  </span>
                  <span className="text-base font-bold font-mono-tabular text-emerald-950">
                    {printableReceipt.formattedAmount}
                  </span>
                </div>

                {printableReceipt.bankAccountDetails && (
                  <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-2">
                    {printableReceipt.bankAccountDetails}
                  </div>
                )}

                <div className="text-[10px] text-slate-400 pt-1">
                  Jazaakumullaahu Khayran — {printableReceipt.centerName} ·{' '}
                  {printableReceipt.recipientEmail}
                </div>
              </div>
            </div>

            <div className="no-print pt-3 flex flex-wrap items-center justify-between gap-2 border-t alf-border">
              <button
                type="button"
                onClick={() => setPrintableReceipt(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border alf-border text-xs font-semibold alf-text-secondary hover:opacity-80 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'Deebi’i' : 'Back'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const receiptMember = members.find((m) => m.memberId === receiptSnapshot.memberId);
                  const receiptMsg = formatMemberReceiptShareMessage({
                    lang,
                    centerName: printableReceipt.centerName,
                    receiptNumber: receiptSnapshot.receiptNumber,
                    memberName: receiptSnapshot.memberName,
                    memberId: receiptSnapshot.memberId,
                    ethiopianMonth: receiptSnapshot.ethiopianMonth,
                    ethiopianYear: receiptSnapshot.ethiopianYear,
                    amountETBFormatted: formatETB(receiptSnapshot.amountETB),
                    paymentMethodLabel:
                      t.paymentMethods[receiptSnapshot.paymentMethod] ||
                      receiptSnapshot.paymentMethod,
                    statusLabel: t.status[receiptSnapshot.status] || receiptSnapshot.status,
                    reference:
                      receiptSnapshot.transactionReference || receiptSnapshot.proofFileName,
                  });
                  const targets = buildMemberNotificationDispatchTargets(
                    receiptMember,
                    receiptMsg,
                    printableReceipt.centerName
                  );
                  return (
                    <>
                      {targets.hasWhatsApp && (
                        <a
                          href={targets.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`WhatsApp: ${targets.whatsappPhone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      {targets.hasPhone && (
                        <a
                          href={targets.smsUrl}
                          title={`SMS: ${targets.registeredPhone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#203B5B] hover:bg-[#14243A] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#FACC15]" />
                          <span>SMS</span>
                        </a>
                      )}
                    </>
                  );
                })()}
                <button
                  type="button"
                  onClick={() =>
                    printSheetElement(
                      receiptSheetRef.current,
                      printableReceipt.receiptNumber
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border alf-border text-xs font-semibold alf-text-primary hover:opacity-80 whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.actions.printReceipt}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void downloadReceiptPDF(receiptSnapshot, centerSettings, lang)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg alf-btn-primary text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t.actions.downloadReceipt}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="p-6 space-y-4 max-h-[82vh] overflow-y-auto"
          >
            {!isOnline && !editingContribution && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>{t.offlineQueue.modalHint}</span>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* Smart Bank SMS Reference ID Auto-Extractor */}
            {!editingContribution && (
              <div className="rounded-xl border alf-border alf-surface-muted p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold alf-text-brand">
                    <Sparkles className="w-3.5 h-3.5 alf-text-gold shrink-0" />
                    <span>{t.smsExtractor.title}</span>
                  </div>
                  {smsRawText && (
                    <button
                      type="button"
                      onClick={() => {
                        setSmsRawText('');
                        setSmsDetectedInfo(null);
                      }}
                      className="text-[11px] font-semibold alf-text-muted hover:underline"
                    >
                      {t.smsExtractor.clearBtn}
                    </button>
                  )}
                </div>
                <p className="text-[11px] alf-text-muted">{t.smsExtractor.subtitle}</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={2}
                    value={smsRawText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSmsRawText(val);
                      if (val.trim().length > 10) {
                        handleExtractSms(val);
                      } else {
                        setSmsDetectedInfo(null);
                      }
                    }}
                    placeholder={t.smsExtractor.placeholder}
                    className="flex-1 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleExtractSms()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg alf-btn-accent px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.smsExtractor.extractBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptQrOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.cbePay.scanReceiptQrBtn}</span>
                    </button>
                  </div>
                </div>
                {smsDetectedInfo && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {smsDetectedInfo.noMatch ? (
                      <span className="text-amber-700 dark:text-amber-300 font-medium">
                        {t.smsExtractor.noMatch}
                      </span>
                    ) : (
                      <>
                        {smsDetectedInfo.bankName && (
                          <span className="px-2 py-0.5 rounded-md border alf-badge-brand font-semibold">
                            {smsDetectedInfo.bankName}
                          </span>
                        )}
                        {smsDetectedInfo.referenceId && (
                          <span className="px-2 py-0.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono-tabular font-bold">
                            {t.smsExtractor.extractedBadge}: {smsDetectedInfo.referenceId}
                          </span>
                        )}
                        {smsDetectedInfo.amountETB && (
                          <span className="px-2 py-0.5 rounded-md border alf-badge-gold font-mono-tabular font-bold">
                            {formatMoney(smsDetectedInfo.amountETB, currency)}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live Period Obligation Banner */}
            {liveObligation && (
              <div className="rounded-xl border alf-border alf-surface-muted p-3 text-xs">
                <div className="flex items-center gap-1.5 font-bold alf-text-brand mb-1.5">
                  <Info className="w-3.5 h-3.5 alf-text-gold" />
                  <span>
                    {primaryMonth} {parsedYear} E.C. · {t.obligationStatus[liveObligation.status]}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[11px]">
                  <div>
                    <span className="alf-text-muted block">{t.labels.expectedAmount}</span>
                    <strong className="alf-text-primary">
                      {formatMoney(liveObligation.expectedAmountETB, currency)}
                    </strong>
                  </div>
                  <div>
                    <span className="alf-text-muted block">{t.labels.alreadyPaid}</span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {formatMoney(liveObligation.paidAmountETB, currency)}
                      {liveObligation.pendingAmountETB > 0
                        ? ` (+${formatMoney(liveObligation.pendingAmountETB, currency)} pending)`
                        : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="alf-text-muted block">{t.labels.remainingBalance}</span>
                    <strong className="text-amber-700 dark:text-amber-300">
                      {formatMoney(liveObligation.remainingAmountETB, currency)}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.fullName} *
                </label>
                {members.length > 0 && !editingContribution ? (
                  <select
                    required
                    value={selectedMemberId}
                    onChange={(e) => handleMemberChange(e.target.value)}
                    className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.memberId}>
                        {m.fullName} ({m.memberId}) — {formatMoney(m.monthlyPledgeETB, currency)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    disabled
                    value={
                      editingContribution
                        ? `${editingContribution.memberName} (${editingContribution.memberId})`
                        : lang === 'om'
                        ? 'Dursa miseensa galmeessaa'
                        : 'Register a member first'
                    }
                    className="w-full rounded-lg border alf-border alf-surface-muted px-3.5 py-2 text-sm alf-text-muted"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.receiptNo} *
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingContribution) && !canEditReceiptNumber}
                  maxLength={SCHEMA_LIMITS.CONTRIBUTION_RECEIPT}
                  value={receiptNumber}
                  onChange={(e) => setReceiptNumber(e.target.value)}
                  className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm font-mono-tabular alf-text-primary disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {editingContribution?.status === 'pending' &&
                  (status === 'completed' || status === 'verified') &&
                  receiptNumber.trim() === editingContribution.receiptNumber.trim() && (
                    <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {lang === 'om'
                        ? 'Yeroo mirkanaa’u lakkoofsi nagahee haaraan (ALF-REC-...) ofumaan ni uumama.'
                        : 'A new official receipt number (ALF-REC-...) will be generated automatically upon verification.'}
                    </p>
                  )}
              </div>

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {!editingContribution && multiMonthCount > 1
                    ? t.labels.amountPerMonth
                    : t.labels.amountETB}{' '}
                  *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  step="any"
                  value={amountETB}
                  onChange={(e) => setAmountETB(e.target.value)}
                  className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {currency === 'USD' && numericAmount > 0 && (
                  <p className="mt-1 text-[11px] font-mono-tabular alf-text-gold">
                    ≈ {formatMoney(numericAmount, 'USD', { includeRate: true })}
                  </p>
                )}
              </div>

              {/* Ethiopian Month(s) Selection */}
              {editingContribution ? (
                <div>
                  <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                    {t.labels.ethiopianMonth} *
                  </label>
                  <select
                    value={ethiopianMonth}
                    onChange={(e) => setEthiopianMonth(e.target.value)}
                    className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    {ETHIOPIAN_MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="sm:col-span-2 rounded-xl border alf-border alf-surface-muted p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold alf-text-primary">
                      {t.labels.ethiopianMonth} *{' '}
                      <span className="font-normal text-[11px] alf-text-muted">
                        ({t.labels.selectMonthsHint})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSelectedMonths([...ETHIOPIAN_MONTHS])}
                        className="font-semibold alf-text-brand hover:underline"
                      >
                        {t.labels.selectAll}
                      </button>
                      <span className="alf-text-muted">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedMonths([currentEth.month])}
                        className="font-semibold alf-text-muted hover:underline"
                      >
                        {t.labels.resetSelection}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                    {ETHIOPIAN_MONTHS.map((month) => {
                      const checked = selectedMonths.includes(month);
                      return (
                        <button
                          key={month}
                          type="button"
                          onClick={() => toggleMonth(month)}
                          aria-pressed={checked}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors text-left ${
                            checked
                              ? 'alf-btn-primary border-transparent'
                              : 'alf-border alf-surface alf-text-secondary hover:opacity-85'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border ${
                              checked
                                ? 'border-white/50 bg-white/20'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <span className="truncate">{month}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] alf-text-secondary">
                    <span>
                      <strong className="font-mono-tabular alf-text-brand">
                        {selectedMonths.length}
                      </strong>{' '}
                      {t.labels.monthsSelected}
                    </span>
                    {selectedMonths.length > 1 && (
                      <span className="font-mono-tabular font-bold alf-text-brand">
                        {t.labels.totalMultiMonth}: {formatMoney(totalCalculatedETB, currency)}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.ethiopianYear} *
                </label>
                <input
                  type="number"
                  required
                  min={2010}
                  max={2050}
                  value={ethiopianYear}
                  onChange={(e) => setEthiopianYear(e.target.value)}
                  className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.paymentMethod} *
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {(
                    ['bank_transfer', 'telebirr', 'ebirr', 'cash', 'other'] as PaymentMethod[]
                  ).map((method) => (
                    <option key={method} value={method}>
                      {t.paymentMethods[method]}
                    </option>
                  ))}
                  {(paymentMethod === 'cbe' ||
                    paymentMethod === 'awash' ||
                    paymentMethod === 'cbe_birr') && (
                    <option value={paymentMethod}>{t.paymentMethods[paymentMethod]}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.paymentDate}
                </label>
                <EthiopianDateInput
                  value={paymentDate}
                  onChange={setPaymentDate}
                  lang={lang}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.txReference}
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.CONTRIBUTION_TX_REF}
                  value={transactionReference}
                  onChange={(e) => setTransactionReference(e.target.value)}
                  placeholder="TXN- / FT..."
                  className={`w-full rounded-lg border px-3.5 py-2 text-sm font-mono-tabular alf-surface alf-text-primary focus:outline-none focus:ring-2 ${
                    liveDuplicateTxRef.isDuplicate
                      ? 'border-rose-500 focus:ring-rose-500'
                      : 'alf-border focus:ring-emerald-600'
                  }`}
                />
                {!editingContribution &&
                  (paymentMethod === 'bank_transfer' || paymentMethod === 'cbe') && (
                    <p className="mt-1.5 text-[11px] alf-text-muted leading-snug">
                      CBE <strong className="alf-text-brand font-mono-tabular">*889#</strong> → Transfer to Other CBE Account →{' '}
                      <strong className="font-mono-tabular alf-text-primary">1000642788314</strong>{' '}
                      (Markazul Furqan Ye Hifzcenter) → Reply <strong className="alf-text-primary">1</strong> →{' '}
                      <span className="alf-text-gold font-semibold">FT...</span>
                    </p>
                  )}
                {!editingContribution && paymentMethod === 'telebirr' && (
                  <p className="mt-1.5 text-[11px] alf-text-muted leading-snug">
                    telebirr <strong className="alf-text-brand font-mono-tabular">*127#</strong> / SuperApp → Send Money → Transfer to Bank → Commercial Bank of Ethiopia (CBE) →{' '}
                    <strong className="font-mono-tabular alf-text-primary">1000642788314</strong>{' '}
                    (Markazul Furqan Ye Hifzcenter) → telebirr PIN
                  </p>
                )}
                {(scannedReceiptUrl ||
                  /^FT[0-9A-Z]{4,28}$/i.test(transactionReference.trim()) ||
                  (paymentMethod === 'telebirr' && transactionReference.trim().length >= 6)) && (
                  <a
                    href={
                      scannedReceiptUrl ||
                      (/^FT[0-9A-Z]{4,28}$/i.test(transactionReference.trim())
                        ? buildCbeReceiptVerificationUrl(transactionReference)
                        : buildTelebirrReceiptVerificationUrl(transactionReference))
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold alf-text-brand hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{t.cbePay.openOfficialReceiptBtn}</span>
                  </a>
                )}
                {liveDuplicateTxRef.isDuplicate && (
                  <div
                    role="alert"
                    className="mt-1.5 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {t.smsExtractor.duplicateTitle}{' '}
                      {liveDuplicateTxRef.source === 'offline_queue'
                        ? t.smsExtractor.duplicateQueue
                        : t.smsExtractor.duplicateLedger}
                      {liveDuplicateTxRef.matchedReceiptNumber
                        ? ` (${liveDuplicateTxRef.matchedReceiptNumber})`
                        : ''}
                      .
                    </span>
                  </div>
                )}
              </div>

              {canVerify && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                    {t.labels.statusLabel} *
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ContributionStatus)}
                    className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="completed">{t.status.completed}</option>
                    <option value="pending">{t.status.pending}</option>
                    <option value="voided">{t.status.voided}</option>
                  </select>
                </div>
              )}

              {isFinanceOfficer && (
                <div className="sm:col-span-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="contrib-verification-notes"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        {lang === 'om'
                          ? 'Yaada Mirkaneessaa (Verification Notes)'
                          : 'Verification Notes'}
                      </span>
                    </label>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      {lang === 'om' ? 'Ogeessa Faayinaansii Qofa' : 'Finance Officer Internal'}
                    </span>
                  </div>
                  <textarea
                    id="contrib-verification-notes"
                    rows={2}
                    maxLength={SCHEMA_LIMITS.CONTRIBUTION_VERIFICATION_NOTES}
                    value={verificationNotes}
                    onChange={(e) => setVerificationNotes(e.target.value)}
                    placeholder={
                      editingContribution?.status === 'pending'
                        ? lang === 'om'
                          ? 'Yaada keessoo yeroo kaffaltii mirkaneessitan barreessaa...'
                          : 'Attach internal verification remarks before confirming this pending payment...'
                        : lang === 'om'
                        ? 'Yaada keessoo mirkaneessa baankii / maallaqaa...'
                        : 'Optional internal remarks attached by the verifying finance officer...'
                    }
                    className="w-full rounded-lg border border-emerald-500/30 alf-surface px-3 py-2 text-xs alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              )}

              {centerSettings.allowAdvancePayments !== false && (
                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium alf-text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isAdvancePayment}
                      onChange={(e) => setIsAdvancePayment(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>{t.labels.advancePaymentToggle}</span>
                  </label>
                </div>
              )}

              {/* Upload File / Image */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.paymentProofUpload}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => void handleSelectProofFile(e)}
                  className="hidden"
                />

                <div className="rounded-xl border border-dashed alf-border alf-surface-muted p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs alf-text-secondary truncate max-w-[260px]">
                      {proofFileName
                        ? proofFileName
                        : lang === 'om'
                        ? 'Suuraa nagahee baankii ykn faayila PDF filadhaa'
                        : 'Attach bank slip photo or PDF receipt'}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={processingFile}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-semibold alf-text-brand hover:opacity-85 disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{processingFile ? '...' : t.labels.uploadProofBtn}</span>
                      </button>
                      {(proofFileUrl || proofFileName) && (
                        <button
                          type="button"
                          onClick={() => {
                            setProofFileUrl('');
                            setProofFileName('');
                          }}
                          title={t.labels.removeBankImage}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {proofFileUrl && (
                    <div className="rounded-lg border alf-border alf-surface p-2 flex items-center justify-center">
                      {isPdfProof ? (
                        <div className="flex items-center gap-2 py-2 text-xs font-semibold alf-text-brand">
                          <FileText className="w-4 h-4" />
                          <span>{proofFileName || 'receipt-proof.pdf'}</span>
                        </div>
                      ) : (
                        <img
                          src={proofFileUrl}
                          alt={proofFileName || 'Payment proof'}
                          className="max-h-36 w-auto rounded object-contain"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold alf-text-secondary mb-1.5">
                  {t.labels.notes}
                </label>
                <textarea
                  rows={2}
                  maxLength={SCHEMA_LIMITS.CONTRIBUTION_NOTES}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border alf-border alf-surface px-3.5 py-2 text-sm alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-between gap-2 border-t alf-border">
              <button
                type="button"
                onClick={handleSendReceipt}
                disabled={!selectedMemberId}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border alf-badge-brand text-xs font-semibold hover:opacity-85 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t.actions.sendReceipt}</span>
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border alf-border text-xs font-semibold alf-text-secondary hover:opacity-80 whitespace-nowrap shrink-0"
                >
                  {t.actions.cancel}
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    processingFile ||
                    blockedDuplicate ||
                    (!editingContribution && members.length === 0)
                  }
                  className="px-4 py-2 rounded-lg alf-btn-primary text-xs font-semibold disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {submitting
                    ? '...'
                    : !isOnline && !editingContribution
                    ? t.offlineQueue.queueOfflineBtn
                    : !editingContribution && selectedMonths.length > 1
                    ? `${t.actions.save} (${selectedMonths.length})`
                    : t.actions.save}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      <ReceiptQrScannerModal
        isOpen={receiptQrOpen}
        lang={lang}
        onClose={() => setReceiptQrOpen(false)}
        onReceiptParsed={handleQrReceiptParsed}
      />
    </div>
  );
};
