import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Globe,
  IdCard,
  Landmark,
  MapPin,
  Phone,
  Printer,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  AL_FURQAAN_BANK_ACCOUNTS,
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { MemberSummaryReportRow } from '../utils/pdfGenerator';
import { downloadMemberIdCardReportPng } from '../utils/memberIdReportExporter';
import { printSheetElement } from '../utils/printHelper';
import { checkDuplicateReference, extractBankSmsDetails } from '../utils/smsRefExtractor';
import {
  MemberVerificationPayload,
  MonthCardVisualStatus,
  buildMemberVerificationToken,
  buildMemberVerificationUrl,
  extractVerificationTokenFromScan,
  parseMemberVerificationToken,
} from '../utils/memberVerification';
import { QrBadgeScannerModal } from './QrBadgeScannerModal';
import { ReceiptQrScannerModal } from './ReceiptQrScannerModal';
import { AppTheme, ThemeSwitcher } from './ThemeSwitcher';
import { AppRefreshButton } from './AppRefreshButton';
import { CbePaymentCheckoutCard } from './CbePaymentCheckoutCard';
import {
  CbePaymentLinkParams,
  ParsedPaymentReceiptQr,
  PaymentAccountChannel,
  buildCbeReceiptVerificationUrl,
  buildTelebirrReceiptVerificationUrl,
} from '../utils/paymentLink';
import { ParsedReceiptQrParam, parseReceiptQrParam } from '../utils/receiptPdfHelpers';
import { applyDynamicLinkPreviewMeta } from '../utils/linkPreviewMeta';
import { AlFurqaanRedStamp } from './AlFurqaanStamp';
import {
  MemberLivePassDoc,
  applyLivePassToVerificationPayload,
  buildLivePassKey,
  resolveLivePassRefFromVerifyParam,
  subscribeMemberLivePass,
} from '../utils/memberLivePass';

const VERIFIED_PASSES_STORAGE_KEY = 'ALFURQAN_verified_passes_v1';
const PORTAL_SMS_REFS_STORAGE_KEY = 'ALFURQAN_portal_sms_refs_v1';

interface SavedSupporterPass {
  memberId: string;
  memberName: string;
  ethiopianYear: number;
  token: string;
  savedAt: string;
}

interface PublicVerificationViewProps {
  token: string;
  initialTab?: 'pass' | 'sms' | 'pay';
  payLinkParams?: CbePaymentLinkParams | null;
  lang: Language;
  currency?: DisplayCurrency;
  theme?: AppTheme;
  onChangeTheme?: (next: AppTheme) => void;
  centerSettings?: CenterSetting;
  existingContributions?: Contribution[];
  members?: Member[];
  canSubmitDirectToLedger?: boolean;
  onSubmitCbePayment?: (payload: {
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
  onToggleLang: () => void;
  onToggleCurrency?: () => void;
  onReturnToPortal: () => void;
  onOpenSelfRegister?: () => void;
  onSelectToken?: (nextToken: string) => void;
}

const StatusChip: React.FC<{ status: MonthCardVisualStatus; lang: Language }> = ({
  status,
  lang,
}) => {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{lang === 'om' ? 'KAFFALAME' : 'PAID'}</span>
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{lang === 'om' ? 'GAR-TOKKOO' : 'PARTIAL'}</span>
      </span>
    );
  }
  if (status === 'unpaid_due') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 dark:text-rose-400">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{lang === 'om' ? 'HIN KAFFALAMNE' : 'UNPAID'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-400">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>{lang === 'om' ? 'YEROON HIN GEENYE' : 'UPCOMING'}</span>
    </span>
  );
};

function payloadToReportRow(payload: MemberVerificationPayload): MemberSummaryReportRow {
  const monthAmounts: Record<string, number> = {};
  const paidMonths: string[] = [];
  ETHIOPIAN_MONTHS.forEach((m, idx) => {
    const amt = payload.monthAmounts[idx] || 0;
    monthAmounts[m] = amt;
    if (amt > 0) paidMonths.push(m);
  });

  const missedCount = payload.monthStatuses.filter((s) => s === 'unpaid_due').length;
  const elapsedCount = payload.monthStatuses.filter((s) => s !== 'upcoming').length;

  return {
    member: {
      id: payload.memberId,
      memberId: payload.memberId,
      fullName: payload.memberName,
      gender: payload.gender,
      phoneNumber: '',
      monthlyPledgeETB: payload.monthlyPledgeETB,
      status: 'monthly',
      registrationDate: payload.issuedDateIso,
      createdBy: 'public-portal',
      createdAt: payload.issuedDateIso,
      updatedAt: payload.issuedDateIso,
    },
    memberName: payload.memberName,
    memberId: payload.memberId,
    phoneNumber: '',
    monthlyPledgeETB: payload.monthlyPledgeETB,
    annualPledgeETB: payload.annualPledgeETB,
    monthsParticipated: payload.paidMonthsCount,
    paidMonths,
    monthAmounts,
    totalContributedETB: payload.totalContributedETB,
    remainingPledgeETB: payload.remainingPledgeETB,
    pastElapsedMonthsCount: elapsedCount,
    missedPastMonthsCount: missedCount,
    missedPastPledgeTotalETB: missedCount * payload.monthlyPledgeETB,
  };
}

function buildSampleDemoToken(): string {
  const nowEth = getCurrentEthiopianDate();
  const sampleRow: MemberSummaryReportRow = {
    member: {
      id: 'sample-alf-001',
      memberId: 'ALF-M-001',
      fullName: 'Abdurrahman Ahmad',
      gender: 'male',
      phoneNumber: '+251911002233',
      monthlyPledgeETB: 1000,
      status: 'monthly',
      registrationDate: new Date().toISOString().slice(0, 10),
      createdBy: 'public-portal',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    memberName: 'Abdurrahman Ahmad',
    memberId: 'ALF-M-001',
    phoneNumber: '+251911002233',
    monthlyPledgeETB: 1000,
    annualPledgeETB: 12000,
    monthsParticipated: 6,
    paidMonths: ['Fulbaana', 'Onkololeessa', 'Sadaasa', 'Mudde', 'Amajjii', 'Guraandhala'],
    monthAmounts: {
      Fulbaana: 1000,
      Onkololeessa: 1000,
      Sadaasa: 1000,
      Mudde: 1000,
      Amajjii: 1000,
      Guraandhala: 1000,
    },
    totalContributedETB: 6000,
    remainingPledgeETB: 6000,
    pastElapsedMonthsCount: 7,
    missedPastMonthsCount: 1,
    missedPastPledgeTotalETB: 1000,
  };

  return buildMemberVerificationToken({
    row: sampleRow,
    ethiopianYear: nowEth.year,
    nowEth,
  });
}

function loadSavedPasses(): SavedSupporterPass[] {
  try {
    const raw = localStorage.getItem(VERIFIED_PASSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadPortalSmsRefs(): Array<{ transactionReference: string; memberName?: string }> {
  try {
    const raw = localStorage.getItem(PORTAL_SMS_REFS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const PublicVerificationView: React.FC<PublicVerificationViewProps> = ({
  token,
  initialTab,
  payLinkParams = null,
  lang,
  currency = 'ETB',
  theme = 'light',
  onChangeTheme,
  centerSettings,
  existingContributions = [],
  members = [],
  canSubmitDirectToLedger = false,
  onSubmitCbePayment,
  onToggleLang,
  onToggleCurrency,
  onReturnToPortal,
  onOpenSelfRegister,
  onSelectToken,
}) => {
  const t = TRANSLATIONS[lang];
  const cr80CardRef = useRef<HTMLDivElement | null>(null);

  const [activeToken, setActiveToken] = useState<string>(token);
  const [savedPasses, setSavedPasses] = useState<SavedSupporterPass[]>(() => loadSavedPasses());
  const [portalTab, setPortalTab] = useState<'pass' | 'sms' | 'pay'>(() =>
    token === 'pay' || initialTab === 'pay' ? 'pay' : initialTab || 'pass'
  );
  const [payPrefillOverride, setPayPrefillOverride] = useState<Partial<CbePaymentLinkParams> | null>(
    null
  );
  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [scannerOpen, setScannerOpen] = useState<boolean>(
    token === 'scan' || token === '__scan__'
  );

  // Smart Bank SMS & Receipt QR Extractor state inside Public Portal
  const [smsText, setSmsText] = useState('');
  const [receiptQrScannerOpen, setReceiptQrScannerOpen] = useState(false);
  const [scannedReceiptMeta, setScannedReceiptMeta] = useState<ParsedPaymentReceiptQr | null>(null);
  const [rcptQrParam, setRcptQrParam] = useState<ParsedReceiptQrParam | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseReceiptQrParam(window.location.search);
  });
  const [portalSmsRefs, setPortalSmsRefs] = useState<
    Array<{ transactionReference: string; memberName?: string }>
  >(() => loadPortalSmsRefs());

  useEffect(() => {
    setActiveToken(token);
    if (token === 'scan' || token === '__scan__') {
      setScannerOpen(true);
    }
    if (token === 'pay' || initialTab === 'pay') {
      setPortalTab('pay');
    }
    if (typeof window !== 'undefined') {
      setRcptQrParam(parseReceiptQrParam(window.location.search));
    }
  }, [token, initialTab]);

  const matchedLedgerReceipt = useMemo(() => {
    if (!rcptQrParam) return null;
    return (
      existingContributions.find(
        (c) =>
          c.receiptNumber.trim().toLowerCase() === rcptQrParam.receiptNumber.trim().toLowerCase()
      ) || null
    );
  }, [rcptQrParam, existingContributions]);

  const isPortalLanding =
    activeToken === 'portal' ||
    activeToken === 'pay' ||
    activeToken === 'scan' ||
    activeToken === '__scan__';
  const effectiveToken = isPortalLanding ? '' : activeToken;
  const result = parseMemberVerificationToken(effectiveToken);
  const livePassRef = useMemo(
    () => (effectiveToken ? resolveLivePassRefFromVerifyParam(effectiveToken) : null),
    [effectiveToken]
  );
  const payTargetPassKey = useMemo(() => {
    const targetMemberId = payPrefillOverride?.memberId || payLinkParams?.memberId || '';
    if (!targetMemberId) return '';
    const targetYear =
      payPrefillOverride?.year || payLinkParams?.year || getCurrentEthiopianDate().year;
    return buildLivePassKey(targetMemberId, targetYear);
  }, [payPrefillOverride?.memberId, payPrefillOverride?.year, payLinkParams?.memberId, payLinkParams?.year]);

  const [livePass, setLivePass] = useState<MemberLivePassDoc | null>(null);
  const [livePassPayDoc, setLivePassPayDoc] = useState<MemberLivePassDoc | null>(null);
  const [liveSyncStatus, setLiveSyncStatus] = useState<'idle' | 'connecting' | 'live' | 'snapshot'>('idle');

  // Subscribe in real time to /member_live_passes/{passKey} so ANY sent verification link
  // (existing base64url token OR short ALF-M-001_2019 link) auto-updates as payments change.
  useEffect(() => {
    const key = livePassRef?.passKey || '';
    if (!key) {
      setLivePass(null);
      setLiveSyncStatus('idle');
      return;
    }
    setLiveSyncStatus('connecting');
    const unsub = subscribeMemberLivePass(
      key,
      (docData) => {
        if (docData && docData.passKey === key) {
          setLivePass(docData);
          setLiveSyncStatus('live');
        } else {
          setLivePass(null);
          setLiveSyncStatus('snapshot');
        }
      },
      () => {
        setLivePass(null);
        setLiveSyncStatus('snapshot');
      }
    );
    return () => unsub();
  }, [livePassRef?.passKey]);

  // Also subscribe live for sent payment links (?pay=1&memberId=...&month=...&year=...)
  useEffect(() => {
    if (!payTargetPassKey) {
      setLivePassPayDoc(null);
      return;
    }
    const unsub = subscribeMemberLivePass(
      payTargetPassKey,
      (docData) => setLivePassPayDoc(docData && docData.passKey === payTargetPassKey ? docData : null),
      () => setLivePassPayDoc(null)
    );
    return () => unsub();
  }, [payTargetPassKey]);

  const hasValidLivePass = Boolean(livePass && livePassRef && livePass.passKey === livePassRef.passKey);
  const isEffectiveValid = result.validFormat || hasValidLivePass;
  const isEffectiveAuthentic = result.authentic || hasValidLivePass;
  const payload = useMemo(() => {
    if (livePass && livePassRef && livePass.passKey === livePassRef.passKey) {
      return applyLivePassToVerificationPayload(result.payload, livePass);
    }
    return result.payload;
  }, [livePass, livePassRef, result.payload]);

  useEffect(() => {
    if (rcptQrParam) {
      const rNo = matchedLedgerReceipt?.receiptNumber || rcptQrParam.receiptNumber;
      const mId = matchedLedgerReceipt?.memberId || rcptQrParam.memberId;
      const amt = matchedLedgerReceipt?.amountETB ?? rcptQrParam.amountETB;
      const period = matchedLedgerReceipt
        ? `${matchedLedgerReceipt.ethiopianMonth}-${matchedLedgerReceipt.ethiopianYear}`
        : rcptQrParam.period;
      applyDynamicLinkPreviewMeta(
        'receipt',
        lang,
        lang === 'om' ? `Nagahee ${rNo} · Al-Furqaan` : `Receipt ${rNo} · Al-Furqaan`,
        lang === 'om'
          ? `Mirkaneessa nagahee miseensa ${mId} (${amt.toLocaleString('en-US')} ETB · ${period}) Giddu-gala Hifzii Qur'aanaa Al-Furqaan.`
          : `Verified receipt for member ${mId} (${amt.toLocaleString('en-US')} ETB · ${period}) at Al-Furqaan Center.`
      );
      return;
    }
    if (payload) {
      applyDynamicLinkPreviewMeta(
        'id_report',
        lang,
        `${payload.memberName} (${payload.memberId}) · ${payload.ethiopianYear} E.C.`,
        lang === 'om'
          ? `Gabaasa miseensaa (${payload.paidMonthsCount}/12 ji'a kaffalame · ${payload.totalContributedETB.toLocaleString('en-US')} ETB) Al-Furqaan.`
          : `Verified CR80 Member ID Card (${payload.paidMonthsCount}/12 months paid · ${payload.totalContributedETB.toLocaleString('en-US')} ETB) at Al-Furqaan.`
      );
    }
  }, [rcptQrParam, matchedLedgerReceipt, payload, lang]);

  // Save valid verified passes locally for supporter pass switching
  useEffect(() => {
    if (!effectiveToken || !result.validFormat || !payload) return;
    setSavedPasses((prev) => {
      const filtered = prev.filter(
        (p) => !(p.memberId === payload.memberId && p.ethiopianYear === payload.ethiopianYear)
      );
      const next: SavedSupporterPass[] = [
        {
          memberId: payload.memberId,
          memberName: payload.memberName,
          ethiopianYear: payload.ethiopianYear,
          token: effectiveToken,
          savedAt: new Date().toISOString(),
        },
        ...filtered,
      ].slice(0, 12);
      try {
        localStorage.setItem(VERIFIED_PASSES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, [effectiveToken, result.validFormat, payload]);

  // Generate crisp QR Code for CR80 Pass preview
  useEffect(() => {
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    const verifyUrl = buildMemberVerificationUrl({
      row: payloadToReportRow(payload),
      ethiopianYear: payload.ethiopianYear,
    });
    let mounted = true;
    QRCode.toDataURL(verifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
    })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {
        if (mounted) setQrDataUrl('');
      });
    return () => {
      mounted = false;
    };
  }, [payload]);

  const handleScannedToken = (nextToken: string) => {
    setActiveToken(nextToken);
    setScannerOpen(false);
    setManualError(null);
    if (onSelectToken) {
      onSelectToken(nextToken);
    }
  };

  const handleVerifyPastedToken = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const extracted = extractVerificationTokenFromScan(manualInput) || manualInput.trim();
    const check = parseMemberVerificationToken(extracted);
    if (!check.validFormat) {
      setManualError(
        lang === 'om'
          ? 'Koodiin mirkaneessaa sirrii miti. Liinkii QR guutuu galchaa.'
          : 'Invalid verification link or token. Please paste a valid QR verification URL.'
      );
      return;
    }
    setManualInput('');
    handleScannedToken(extracted);
  };

  const handleDownloadCr80Png = async () => {
    if (!payload) return;
    setDownloadingPng(true);
    try {
      const center: CenterSetting = centerSettings || {
        centerName: t.centerDefaultName,
        phone: payload.centerPhone,
        email: 'markazalfurqan19@gmail.com',
        bankAccountDetails: '',
        monthlyTargetETB: 50000,
        defaultCurrency: 'ETB',
        financialYear: payload.ethiopianYear,
        calendarSystem: 'ethiopian',
        memberIdFormat: 'ALF-M-###',
        pledgeRefFormat: 'ALF-PLG-####',
        receiptFormat: 'ALF-REC-{YYYY}-####',
        reminderDayOfMonth: 20,
        enabledChannels: ['website', 'whatsapp', 'telegram', 'email'],
      };
      await downloadMemberIdCardReportPng({
        row: payloadToReportRow(payload),
        center,
        ethiopianYear: payload.ethiopianYear,
        lang,
      });
    } finally {
      setDownloadingPng(false);
    }
  };

  const smsParsed = useMemo(() => extractBankSmsDetails(smsText), [smsText]);
  const effectiveCheckRefId = scannedReceiptMeta?.referenceId || smsParsed.referenceId;
  const effectiveCheckAmountETB = scannedReceiptMeta?.amountETB ?? smsParsed.amountETB;
  const effectiveCheckBank =
    scannedReceiptMeta && scannedReceiptMeta.channel !== 'other'
      ? scannedReceiptMeta.channel === 'telebirr'
        ? 'Telebirr'
        : 'Commercial Bank of Ethiopia (CBE)'
      : smsParsed.bankName;
  const effectiveReceiptVerifyUrl =
    scannedReceiptMeta?.receiptUrl ||
    (effectiveCheckRefId.startsWith('FT')
      ? buildCbeReceiptVerificationUrl(effectiveCheckRefId)
      : smsParsed.paymentMethod === 'telebirr' && effectiveCheckRefId
      ? buildTelebirrReceiptVerificationUrl(effectiveCheckRefId)
      : '');

  const smsDupCheck = useMemo(
    () =>
      checkDuplicateReference(
        effectiveCheckRefId,
        existingContributions,
        portalSmsRefs.map((r) => ({
          transactionReference: r.transactionReference,
          memberName: r.memberName,
        }))
      ),
    [effectiveCheckRefId, existingContributions, portalSmsRefs]
  );

  const handleReceiptQrParsed = (parsed: ParsedPaymentReceiptQr) => {
    setScannedReceiptMeta(parsed);
    setSmsText(parsed.rawText || parsed.receiptUrl || parsed.referenceId);
  };

  const handleRegisterPortalSmsRef = () => {
    if (!effectiveCheckRefId || smsDupCheck.isDuplicate) return;
    const next = [
      {
        transactionReference: effectiveCheckRefId,
        memberName: payload?.memberName || scannedReceiptMeta?.payerName || 'Supporter',
      },
      ...portalSmsRefs,
    ].slice(0, 50);
    setPortalSmsRefs(next);
    try {
      localStorage.setItem(PORTAL_SMS_REFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const sexLabel =
    payload?.gender === 'male'
      ? lang === 'om'
        ? 'Dhiira (Male)'
        : 'Male (Dhiira)'
      : payload?.gender === 'female'
      ? lang === 'om'
        ? 'Dubartii (Female)'
        : 'Female (Dubartii)'
      : '—';

  return (
    <div className="min-h-screen alf-canvas flex flex-col">
      {/* Top Institutional Verification Bar */}
      <header className="no-print alf-geometric-banner border-b-2 border-amber-500/70 text-white px-4 sm:px-6 py-3.5">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/loog_6003b99d.jpg"
              alt="Al-Furqaan Logo"
              className="w-11 h-11 rounded-full object-cover bg-white border-2 border-amber-400 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-amber-300 tracking-wide truncate">
                GIDDU-GALA HIFZII QUR&apos;AANAA AL-FURQAAN
              </div>
              <h1 className="text-sm sm:text-base font-bold text-white truncate">
                {t.publicPortal.portalTitle}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onChangeTheme && (
              <ThemeSwitcher
                theme={theme}
                onChange={onChangeTheme}
                lang={lang}
                variant="header"
              />
            )}

            <AppRefreshButton
              label={t.actions.refreshApp}
              refreshingLabel={t.actions.refreshingApp}
              variant="header-dark"
            />

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'QR Iskaani' : 'Scan QR Badge'}</span>
            </button>

            {onToggleCurrency && (
              <button
                type="button"
                onClick={onToggleCurrency}
                title={t.fx.rateTooltip}
                className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-bold text-amber-300 transition-colors whitespace-nowrap"
              >
                <span>{currency}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-amber-300" />
              <span>{lang === 'om' ? 'EN' : 'OM'}</span>
            </button>

            {onOpenSelfRegister && (
              <button
                type="button"
                onClick={onOpenSelfRegister}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-700/80 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{t.publicPortal.selfRegisterCta}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onReturnToPortal}
              className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Gara Sirnaatti Deebi’i' : 'Staff Sign In'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-6 sm:py-8">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* Official PDF Receipt QR Verification Card */}
          {rcptQrParam && (
            <section
              aria-label={lang === 'om' ? 'Mirkaneessa Nagahee PDF' : 'PDF Receipt Verification'}
              className={`rounded-2xl border-2 p-5 space-y-4 shadow-sm ${
                (matchedLedgerReceipt?.status || rcptQrParam.status) === 'voided'
                  ? 'border-rose-400 bg-rose-50/90 dark:bg-rose-950/35'
                  : 'border-emerald-400/80 bg-emerald-50/90 dark:bg-emerald-950/30'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white ${
                      (matchedLedgerReceipt?.status || rcptQrParam.status) === 'voided'
                        ? 'bg-rose-600'
                        : 'bg-emerald-600'
                    }`}
                  >
                    {(matchedLedgerReceipt?.status || rcptQrParam.status) === 'voided' ? (
                      <ShieldAlert className="w-6 h-6" />
                    ) : (
                      <ShieldCheck className="w-6 h-6" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <h2 className="text-sm sm:text-base font-extrabold alf-text-primary">
                      {(matchedLedgerReceipt?.status || rcptQrParam.status) === 'voided'
                        ? lang === 'om'
                          ? 'Nagaheen Kun Haqameera (VOIDED)'
                          : 'This Receipt Has Been Voided'
                        : matchedLedgerReceipt
                        ? lang === 'om'
                          ? 'Nagaheen Seera-qabeessi Galmee Keessatti Mirkanaa’eera'
                          : 'Official Receipt Verified Against Live Ledger'
                        : lang === 'om'
                        ? 'Odeeffannoo Nagahee QR Mirkaneessaa'
                        : 'Scanned Receipt QR Verification'}
                    </h2>
                    <p className="text-xs alf-text-secondary">
                      {matchedLedgerReceipt
                        ? lang === 'om'
                          ? 'Lakkoofsi nagahee kun galmee Al-Furqaan keessatti argameera.'
                          : 'Receipt record matched with Al-Furqaan contribution records.'
                        : lang === 'om'
                        ? 'Ragaa nagahee PDF irraa QR koodiin dubbifame.'
                        : 'Decoded directly from the Al-Furqaan official PDF receipt QR code.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRcptQrParam(null);
                    if (typeof window !== 'undefined') {
                      const url = new URL(window.location.href);
                      url.searchParams.delete('rcpt');
                      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
                    }
                  }}
                  aria-label={lang === 'om' ? 'Cufi' : 'Dismiss'}
                  className="p-1.5 rounded-lg border alf-border alf-surface alf-text-secondary hover:opacity-80 shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs font-mono-tabular">
                <div className="rounded-lg border alf-border alf-surface p-3">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wide alf-text-muted">
                    {lang === 'om' ? 'Lakk. Nagahee' : 'Receipt No.'}
                  </div>
                  <div className="font-bold alf-text-brand mt-1 truncate">
                    {matchedLedgerReceipt?.receiptNumber || rcptQrParam.receiptNumber}
                  </div>
                </div>
                <div className="rounded-lg border alf-border alf-surface p-3">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wide alf-text-muted">
                    {lang === 'om' ? 'Koodii Miseensaa' : 'Member ID'}
                  </div>
                  <div className="font-bold alf-text-primary mt-1 truncate">
                    {matchedLedgerReceipt?.memberId || rcptQrParam.memberId}
                  </div>
                </div>
                <div className="rounded-lg border alf-border alf-surface p-3">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wide alf-text-muted">
                    {lang === 'om' ? 'Hanga' : 'Amount'}
                  </div>
                  <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                    {formatMoney(matchedLedgerReceipt?.amountETB ?? rcptQrParam.amountETB, currency)}
                  </div>
                </div>
                <div className="rounded-lg border alf-border alf-surface p-3">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wide alf-text-muted">
                    {lang === 'om' ? 'Yeroo' : 'Period'}
                  </div>
                  <div className="font-bold alf-text-primary mt-1 truncate">
                    {matchedLedgerReceipt
                      ? `${matchedLedgerReceipt.ethiopianMonth}-${matchedLedgerReceipt.ethiopianYear}`
                      : rcptQrParam.period}
                  </div>
                </div>
                <div className="rounded-lg border alf-border alf-surface p-3">
                  <div className="text-[10px] font-sans font-semibold uppercase tracking-wide alf-text-muted">
                    {lang === 'om' ? 'Haala' : 'Status'}
                  </div>
                  <div className="font-bold uppercase mt-1 alf-text-primary">
                    {matchedLedgerReceipt?.status || rcptQrParam.status}
                  </div>
                </div>
              </div>

              {(matchedLedgerReceipt?.transactionReference || rcptQrParam.transactionReference) && (
                <div className="text-xs alf-text-secondary flex flex-wrap items-center gap-2 pt-1">
                  <span className="font-semibold">
                    {lang === 'om' ? 'Lakk. Mirkaneessaa Baankii:' : 'Bank Reference:'}
                  </span>
                  <span className="font-mono-tabular font-bold alf-text-brand">
                    {matchedLedgerReceipt?.transactionReference || rcptQrParam.transactionReference}
                  </span>
                </div>
              )}
            </section>
          )}

          {/* Supporter Pass Switcher & Portal Navigation Bar */}
          <section className="no-print rounded-xl border alf-border alf-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg alf-surface-muted p-1 border alf-border">
                <button
                  type="button"
                  onClick={() => setPortalTab('pay')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    portalTab === 'pay' ? 'alf-btn-accent' : 'alf-text-secondary hover:opacity-85'
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>{t.publicPortal.tabPay}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPortalTab('pass')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    portalTab === 'pass' ? 'alf-btn-primary' : 'alf-text-secondary hover:opacity-85'
                  }`}
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>{t.publicPortal.tabPass}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPortalTab('sms')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    portalTab === 'sms' ? 'alf-btn-primary' : 'alf-text-secondary hover:opacity-85'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.publicPortal.tabSmsCheck}</span>
                </button>
              </div>

              {portalTab === 'pass' && (
                <div className="flex flex-wrap items-center gap-2">
                  {savedPasses.length > 0 && (
                    <select
                      aria-label={t.publicPortal.switchPassLabel}
                      value={effectiveToken}
                      onChange={(e) => {
                        if (e.target.value) handleScannedToken(e.target.value);
                      }}
                      className="rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-semibold alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      <option value="">{t.publicPortal.switchPassLabel}...</option>
                      {savedPasses.map((pass) => (
                        <option key={`${pass.memberId}-${pass.ethiopianYear}`} value={pass.token}>
                          {pass.memberName} ({pass.memberId}) · {pass.ethiopianYear} E.C.
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => handleScannedToken(buildSampleDemoToken())}
                    className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted px-3 py-1.5 text-xs font-semibold alf-text-brand hover:opacity-85 whitespace-nowrap"
                  >
                    <IdCard className="w-3.5 h-3.5 alf-text-gold" />
                    <span>{t.publicPortal.samplePassBtn}</span>
                  </button>
                </div>
              )}
            </div>

            {portalTab === 'pass' && (
              <>
                <form
                  onSubmit={handleVerifyPastedToken}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder={t.publicPortal.pasteTokenPlaceholder}
                    className="flex-1 rounded-lg border alf-border alf-surface-muted px-3 py-2 text-xs font-mono-tabular alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t.publicPortal.verifyTokenBtn}</span>
                  </button>
                </form>
                {manualError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{manualError}</p>
                )}
              </>
            )}
          </section>

          {portalTab === 'pay' ? (
            <CbePaymentCheckoutCard
              lang={lang}
              currency={currency}
              centerSettings={centerSettings}
              initialParams={payPrefillOverride || payLinkParams}
              existingContributions={existingContributions}
              queuedRefs={portalSmsRefs}
              members={members}
              livePass={livePassPayDoc}
              canSubmitDirectToLedger={canSubmitDirectToLedger}
              onSubmitDirectContribution={onSubmitCbePayment}
              onRequestSignInToSync={onReturnToPortal}
            />
          ) : portalTab === 'sms' ? (
            /* Smart Bank SMS & Receipt QR Reference Auto-Extractor & Duplicate Blocker Panel */
            <section className="rounded-xl border alf-border alf-surface p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold alf-text-brand">
                    <Sparkles className="w-4 h-4 alf-text-gold" />
                    <span>{t.smsExtractor.title}</span>
                  </div>
                  <p className="text-xs alf-text-muted">{t.smsExtractor.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptQrScannerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.cbePay.scanReceiptQrBtn}</span>
                </button>
              </div>

              <textarea
                rows={4}
                value={smsText}
                onChange={(e) => {
                  setSmsText(e.target.value);
                  setScannedReceiptMeta(null);
                }}
                placeholder={t.smsExtractor.placeholder}
                className="w-full rounded-xl border alf-border alf-surface-muted px-3.5 py-2.5 text-xs alf-text-primary placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />

              {(smsText.trim() || scannedReceiptMeta) && (
                <div className="rounded-xl border alf-border alf-surface-muted p-4 space-y-3">
                  <div className="grid sm:grid-cols-3 gap-3 font-mono-tabular text-xs">
                    <div>
                      <div className="text-[11px] font-sans alf-text-muted">Bank / Channel</div>
                      <div className="font-bold alf-text-primary mt-0.5">
                        {effectiveCheckBank || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans alf-text-muted">
                        Extracted Reference ID
                      </div>
                      <div className="font-bold alf-text-brand mt-0.5">
                        {effectiveCheckRefId || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-sans alf-text-muted">Detected Amount</div>
                      <div className="font-bold alf-text-gold mt-0.5">
                        {effectiveCheckAmountETB
                          ? formatMoney(effectiveCheckAmountETB, currency)
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {effectiveReceiptVerifyUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <a
                        href={effectiveReceiptVerifyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-1.5 text-xs font-bold alf-text-brand hover:opacity-85 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t.cbePay.openOfficialReceiptBtn}</span>
                      </a>
                      {scannedReceiptMeta && (
                        <button
                          type="button"
                          onClick={() => {
                            setScannedReceiptMeta(null);
                            setSmsText('');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold alf-text-muted hover:opacity-85"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{t.smsExtractor.clearBtn}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {smsDupCheck.isDuplicate ? (
                    <div
                      role="alert"
                      className="rounded-lg border border-rose-400/50 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {t.smsExtractor.duplicateTitle}{' '}
                        {smsDupCheck.source === 'offline_queue'
                          ? t.smsExtractor.duplicateQueue
                          : t.smsExtractor.duplicateLedger}
                      </span>
                    </div>
                  ) : effectiveCheckRefId ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {lang === 'om'
                            ? 'Koodiin Ref qulqulluu dha — irra deebii hin qabu.'
                            : 'Unique Bank Reference ID — Ready for submission.'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleRegisterPortalSmsRef}
                        className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3.5 py-1.5 text-xs font-bold whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'om' ? 'Koodii Mirkaneessaa Qabadhu' : 'Save Checked Ref'}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      {t.smsExtractor.noMatch}
                    </p>
                  )}
                </div>
              )}
            </section>
          ) : isPortalLanding ? (
            <section className="rounded-xl border alf-border alf-surface p-7 text-center space-y-4">
              <div className="w-14 h-14 rounded-full alf-badge-brand border flex items-center justify-center mx-auto">
                <IdCard className="w-7 h-7" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h2 className="text-lg font-bold alf-text-primary">{t.publicPortal.portalTitle}</h2>
                <p className="text-xs alf-text-muted leading-relaxed">
                  {t.publicPortal.portalSubtitle}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Kaameraan QR Iskaani' : 'Scan Badge with Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleScannedToken(buildSampleDemoToken())}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-semibold transition-colors"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>{t.publicPortal.samplePassBtn}</span>
                </button>
                {onOpenSelfRegister && (
                  <button
                    type="button"
                    onClick={onOpenSelfRegister}
                    className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-4 py-2 text-xs font-bold transition-colors"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{t.publicPortal.selfRegisterCta}</span>
                  </button>
                )}
              </div>
            </section>
          ) : !isEffectiveValid || !payload ? (
            /* Invalid / Malformed Token Fallback */
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/50 alf-surface p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-7 h-7" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="text-lg font-bold alf-text-primary">
                  {lang === 'om'
                    ? 'Koodiin Mirkaneessaa Sirrii Miti'
                    : 'Invalid Verification Credential'}
                </h2>
                <p className="text-xs alf-text-muted leading-relaxed">
                  {lang === 'om'
                    ? 'QR koodiin ykn hidhoon kun ragaa Kaardii Gabaasaa Al-Furqaan sirrii hin qabu. Maaloo kaardii haarawa irra deebi’aa iskaan godhaa.'
                    : 'This QR code or verification link is incomplete or corrupted. Please scan a valid Al-Furqaan Member Donation Card.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Kaameraan QR Iskaani' : 'Scan Badge with Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleScannedToken(buildSampleDemoToken())}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-semibold transition-colors"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>{t.publicPortal.samplePassBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Authenticity Status Banner */}
              <div
                className={`no-print relative overflow-hidden rounded-xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 ${
                  isEffectiveAuthentic
                    ? 'border-emerald-300 dark:border-emerald-800/60 bg-emerald-50/90 dark:bg-emerald-950/30'
                    : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35'
                }`}
              >
                {isEffectiveAuthentic && (
                  <div className="absolute -bottom-3 right-36 z-0 pointer-events-none select-none hidden sm:block">
                    <AlFurqaanRedStamp
                      size={74}
                      opacity={0.14}
                      tilted={true}
                      label={lang === 'om' ? 'MIRKANAA’E' : 'APPROVED'}
                    />
                  </div>
                )}
                <div className="relative z-10 flex items-start gap-3.5 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      isEffectiveAuthentic ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                    }`}
                  >
                    {isEffectiveAuthentic ? (
                      <ShieldCheck className="w-6 h-6" />
                    ) : (
                      <ShieldAlert className="w-6 h-6" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div
                      className={`flex flex-wrap items-center gap-2 text-sm sm:text-base font-extrabold ${
                        isEffectiveAuthentic
                          ? 'text-emerald-900 dark:text-emerald-200'
                          : 'text-rose-900 dark:text-rose-200'
                      }`}
                    >
                      <span>
                        {isEffectiveAuthentic
                          ? lang === 'om'
                            ? 'RAGAA MIRKANAA’AA · Kaardii Sirrii Al-Furqaan'
                            : 'AUTHENTIC CREDENTIAL · Verified Al-Furqaan Member Card'
                          : lang === 'om'
                            ? 'AKEEKACHISA: Ragaan kun jijjiirameera (Checksum Hin Simne)'
                            : 'WARNING: Credential Integrity Mismatch'}
                      </span>
                      {liveSyncStatus === 'live' && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/70 bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wide">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-pulse" />
                          <span>{lang === 'om' ? 'Haala Yeroo Ammaa (Live)' : 'Live Updated'}</span>
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs ${
                        isEffectiveAuthentic
                          ? 'text-emerald-800/90 dark:text-emerald-300/90'
                          : 'text-rose-800 dark:text-rose-300'
                      }`}
                    >
                      {isEffectiveAuthentic
                        ? liveSyncStatus === 'live' && livePass
                          ? lang === 'om'
                            ? `Liinkiin kun kaffaltii haarawa waliin ofumaan haaromfameera (Bara ${payload.ethiopianYear} E.C.${livePass.latestReceiptNumber ? ` · Nagahee: ${livePass.latestReceiptNumber}` : ''}).`
                            : `Auto-updated with live payment records for ${payload.ethiopianYear} E.C.${livePass.latestReceiptNumber ? ` · Latest receipt: ${livePass.latestReceiptNumber}` : ''}.`
                          : lang === 'om'
                            ? `Kaardiin gabaasa deeggarsa miseensaa kun bara ${payload.ethiopianYear} E.C. keessatti sirrummaan isaa mirkanaa'eera.`
                            : `Issued for Ethiopian Year ${payload.ethiopianYear} E.C. and verified against institutional integrity digest.`
                        : lang === 'om'
                          ? 'Odeeffannoon URL kana keessa jiru chaappaa dijitaalaa isaa waliin hin walsimne.'
                          : 'The data in this link does not match its embedded cryptographic verification digest.'}
                    </p>
                  </div>
                </div>

                <div className="relative z-10 flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingPng}
                    onClick={() => void handleDownloadCr80Png()}
                    className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3.5 py-2 text-xs font-bold whitespace-nowrap disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingPng ? '...' : t.publicPortal.downloadPassPng}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      printSheetElement(
                        cr80CardRef.current,
                        `CR80-${payload.memberId}-${payload.ethiopianYear}`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3.5 py-2 text-xs font-bold alf-text-primary hover:opacity-85 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t.publicPortal.printPassId}</span>
                  </button>
                </div>
              </div>

              {/* Printable CR80 Digital ID Pass */}
              <div
                ref={cr80CardRef}
                className="print-receipt-sheet rounded-2xl border-2 border-amber-500/60 alf-surface overflow-hidden shadow-md space-y-0"
              >
                {/* CR80 Header with Live QR */}
                <div className="alf-geometric-banner px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-white border-b-2 border-amber-500/70">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <img
                      src="/assets/aistudio/loog_6003b99d.jpg"
                      alt="Al-Furqaan Logo"
                      className="w-12 h-12 rounded-full object-cover border-2 border-amber-400 bg-white shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold tracking-wider uppercase text-amber-300">
                        {t.centerDefaultName}
                      </div>
                      <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
                        CR80 DIGITAL ID PASS · {payload.ethiopianYear} E.C.
                      </h2>
                      <div className="text-[11px] font-mono-tabular text-slate-200">
                        {payload.checksum} · {payload.issuedDateIso}
                      </div>
                    </div>
                  </div>

                  {qrDataUrl && (
                    <div className="rounded-lg bg-white p-1.5 border border-amber-400 shrink-0">
                      <img
                        src={qrDataUrl}
                        alt={`QR Code ${payload.memberId}`}
                        className="w-16 h-16 object-contain"
                      />
                    </div>
                  )}
                </div>

                {/* Member Identity & Financial Summary */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b alf-border">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-full alf-btn-primary flex items-center justify-center shrink-0">
                        <UserIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs alf-text-muted">
                          {lang === 'om' ? 'Maqaa Miseensaa' : 'Member Full Name'}
                        </div>
                        <h3 className="text-lg font-extrabold alf-text-primary truncate">
                          {payload.memberName}
                        </h3>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
                      <div>
                        <div className="alf-text-muted">
                          {lang === 'om' ? 'Lakk. Miseensaa' : 'Member ID'}
                        </div>
                        <div className="font-bold text-sm alf-text-brand">{payload.memberId}</div>
                      </div>
                      <div className="h-8 w-px alf-border border-l" aria-hidden="true" />
                      <div>
                        <div className="alf-text-muted">{lang === 'om' ? 'Saala' : 'Sex'}</div>
                        <div className="font-semibold alf-text-primary">{sexLabel}</div>
                      </div>
                      <div className="h-8 w-px alf-border border-l" aria-hidden="true" />
                      <div>
                        <div className="alf-text-muted">{lang === 'om' ? 'Bara' : 'Year'}</div>
                        <div className="font-bold alf-text-primary">{payload.ethiopianYear} E.C.</div>
                      </div>
                    </div>
                  </div>

                  {/* 3 Key Compliance Cards (Omitting Waadaa Waggaa & using Ji'oota Hin Hirmaatamin(Kuufama) per spec) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono-tabular">
                    <div className="rounded-lg border alf-border alf-surface-muted p-3.5">
                      <div className="text-[11px] font-sans font-semibold alf-text-muted">
                        {lang === 'om' ? "Raawwii Waadaa Ji'aa" : 'Monthly Pledge'}
                      </div>
                      <div className="text-base font-extrabold alf-text-primary mt-1">
                        {formatMoney(payload.monthlyPledgeETB, currency)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                      <div className="text-[11px] font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                        {lang === 'om' ? 'Hirmaannaa Walii-galaa' : 'Total Paid'}
                      </div>
                      <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                        {formatMoney(payload.totalContributedETB, currency)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5">
                      <div className="text-[11px] font-sans font-semibold text-amber-800 dark:text-amber-300">
                        {lang === 'om'
                          ? "Ji'oota Hin Hirmaatamin(Kuufama)"
                          : 'Unpaid / Backlog Months Balance'}
                      </div>
                      <div className="text-base font-extrabold text-amber-800 dark:text-amber-300 mt-1">
                        {formatMoney(payload.remainingPledgeETB, currency)}
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold alf-text-secondary">
                        {t.publicPortal.monthsLegend} — {payload.paidMonthsCount}/12
                      </span>
                      <span className="font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                        {payload.progressPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full alf-surface-muted overflow-hidden border alf-border">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, payload.progressPct))}%` }}
                      />
                    </div>
                  </div>

                  {/* 12-Month Payment Breakdown Table (Fulbaana - Hagayya) */}
                  <div className="rounded-xl border alf-border overflow-hidden">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-slate-200 dark:bg-slate-800">
                      {ETHIOPIAN_MONTHS.map((month, idx) => {
                        const status = payload.monthStatuses[idx] || 'upcoming';
                        const amount = payload.monthAmounts[idx] || 0;
                        return (
                          <div
                            key={month}
                            className="alf-surface px-3.5 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold alf-text-primary">
                                {idx + 1}. {month}
                              </div>
                              <StatusChip status={status} lang={lang} />
                            </div>
                            <div className="text-right font-mono-tabular text-xs font-bold alf-text-primary shrink-0">
                              {amount > 0 ? formatMoney(amount, currency) : '—'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Center Bank Accounts Strip + Direct *889# Checkout Button */}
                  <div className="rounded-xl border alf-border alf-surface-muted p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider alf-text-brand">
                        {t.memberReport.bankAccountsTitle}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPayPrefillOverride({
                            memberId: payload.memberId,
                            memberName: payload.memberName,
                            amountETB: payload.monthlyPledgeETB,
                            orderId: payload.memberId,
                            year: payload.ethiopianYear,
                          });
                          setPortalTab('pay');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3 py-1 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                      >
                        <Landmark className="w-3.5 h-3.5" />
                        <span>{t.cbePay.openPayPortalBtn}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                      {AL_FURQAAN_BANK_ACCOUNTS.map((acct) => (
                        <div
                          key={acct.accountNumber}
                          className="rounded-lg border alf-border alf-surface px-2.5 py-1.5 flex items-center justify-between gap-2"
                        >
                          <span className="font-semibold alf-text-secondary truncate">
                            {acct.bankShortName}
                          </span>
                          <span className="font-mono-tabular font-bold alf-text-primary shrink-0">
                            {acct.accountNumber}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Quranic Sadaqah Ayah & Official Contacts */}
                  <footer className="rounded-xl border alf-badge-gold p-4 space-y-2 text-center">
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-certificate-arabic text-base sm:text-lg font-bold alf-text-primary"
                    >
                      «وَمَا أَنفَقْتُم مِّن شَيْءٍ فَهُوَ يُخْلِفُهُ ۖ وَهُوَ خَيْرُ الرَّازِقِينَ»
                    </p>
                    <p className="text-xs italic alf-text-secondary">
                      &ldquo;Waan isin sadaqaa kennitan hunda Rabbiin bakka isiniif buusa; Innis irra
                      caalaa kennitootaati.&rdquo; &mdash; Qur&apos;aana 34:39
                    </p>
                    <div className="pt-2 border-t alf-border flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 text-xs alf-text-secondary">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 alf-text-gold" />
                        <span>Giddu-gala Hifzii Qur&apos;aanaa Al-Furqaan · Ciroo, Bahaa Oromiyaa</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono-tabular font-bold alf-text-brand">
                        <Phone className="w-3.5 h-3.5" />
                        <span>{payload.centerPhone || '+251991272425 / +251935097339'}</span>
                      </span>
                    </div>
                  </footer>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      <QrBadgeScannerModal
        isOpen={scannerOpen}
        lang={lang}
        onClose={() => setScannerOpen(false)}
        onScannedToken={handleScannedToken}
      />

      <ReceiptQrScannerModal
        isOpen={receiptQrScannerOpen}
        lang={lang}
        onClose={() => setReceiptQrScannerOpen(false)}
        onReceiptParsed={handleReceiptQrParsed}
      />
    </div>
  );
};
