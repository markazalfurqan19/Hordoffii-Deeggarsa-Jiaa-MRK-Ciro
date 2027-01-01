import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  IdCard,
  Image as ImageIcon,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Square,
  TrendingUp,
  User as UserIcon,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { LinkVisualPreviewCard } from './LinkVisualPreviewCard';
import { copyRichLinkWithVisualImage } from '../utils/linkPreviewMeta';
import {
  CenterSetting,
  Contribution,
  Member,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  MemberSummaryReportRow,
  computeMemberSummaryRows,
} from '../utils/pdfGenerator';
import {
  MemberIdCardShareBundle,
  MonthCardVisualStatus,
  buildMemberIdCardShareBundle,
  downloadBatchMemberIdCardReportPngs,
  downloadMemberIdCardReportPdf,
  downloadMemberIdCardReportPng,
  evaluateMemberYearMonthCards,
  shareOrDownloadMemberIdCardReportPng,
} from '../utils/memberIdReportExporter';
import {
  buildMemberVerificationPayload,
  buildMemberVerificationToken,
} from '../utils/memberVerification';
import { auth } from '../firebase';
import { buildMemberLivePassDoc, syncMemberLivePass } from '../utils/memberLivePass';
import {
  MemberQrDownloadFormat,
  MemberQrErrorCorrection,
  MemberQrPixelSize,
  downloadMemberVerificationQrFile,
  generateMemberVerificationQrDataUrl,
} from '../utils/memberCardQr';
import {
  buildLinkShareUrls,
  buildMemberRegistrationUrl,
  buildNewMemberRegistrationShareMessage,
  generateRegistrationInviteId,
} from '../utils/registrationLink';
import {
  getConfiguredTelegramBotUsername,
  saveConfiguredTelegramBotUsername,
} from '../utils/telegramAuth';
import { QrBadgeScannerModal } from './QrBadgeScannerModal';
import { IdCardPrintPreviewModal } from './IdCardPrintPreviewModal';
import { AlFurqaanStamp } from './AlFurqaanStamp';
import { MemberCardQrScannerPanel } from './MemberCardQrScannerPanel';
import { Cr80CardPdfModal } from './Cr80CardPdfModal';

interface MemberIdCardReportViewProps {
  members: Member[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  loading: boolean;
  lang: Language;
  onOpenVerification?: (token: string) => void;
}

const MonthStatusBadgeIcon: React.FC<{ status: MonthCardVisualStatus; size?: number }> = ({
  status,
  size = 15,
}) => {
  if (status === 'paid') {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full bg-emerald-600 text-white shrink-0"
        style={{ width: size, height: size }}
      >
        <Check className="w-2.5 h-2.5 stroke-[3]" />
      </span>
    );
  }
  if (status === 'unpaid_due') {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full bg-rose-600 text-white shrink-0"
        style={{ width: size, height: size }}
      >
        <XCircle className="w-3 h-3" />
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full bg-amber-600 text-white text-[10px] font-black leading-none shrink-0"
        style={{ width: size, height: size }}
      >
        !
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-blue-100 text-blue-700 border border-blue-600 shrink-0"
      style={{ width: size, height: size }}
    >
      <Clock className="w-2.5 h-2.5" />
    </span>
  );
};

export const MemberIdCardReportView: React.FC<MemberIdCardReportViewProps> = ({
  members,
  contributions,
  centerSettings,
  loading,
  lang,
  onOpenVerification,
}) => {
  const t = TRANSLATIONS[lang];
  const mc = t.memberCards;
  const sl = t.shareLinks;
  const currentEth = getCurrentEthiopianDate();
  const centerName = centerSettings.centerName || t.centerDefaultName;

  const [selectedYear, setSelectedYear] = useState<number>(currentEth.year);
  const [search, setSearch] = useState('');
  const [activeMemberId, setActiveMemberId] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<'png' | 'pdf' | 'share' | 'batch' | 'batchPng' | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrErrorLevel, setQrErrorLevel] = useState<MemberQrErrorCorrection>('M');
  const [qrDownloadSize, setQrDownloadSize] = useState<MemberQrPixelSize>(512);
  const [qrBusyFormat, setQrBusyFormat] = useState<MemberQrDownloadFormat | null>(null);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showInlineScanner, setShowInlineScanner] = useState(false);
  const [showCr80PdfModal, setShowCr80PdfModal] = useState(false);
  const [cr80PdfInitialScope, setCr80PdfInitialScope] = useState<'single' | 'batch'>('single');
  const [showBatchDispatchModal, setShowBatchDispatchModal] = useState(false);
  const [showPrintPreviewModal, setShowPrintPreviewModal] = useState(false);
  const [copiedBatchAll, setCopiedBatchAll] = useState(false);

  // Link 1: Independent Liinkii Gabaasa ID (Directly linked to Member SMS & WhatsApp numbers)
  const [idIssuedDateIso, setIdIssuedDateIso] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [idSmsPhone, setIdSmsPhone] = useState<string>('');
  const [idWhatsappPhone, setIdWhatsappPhone] = useState<string>('');
  const [idCustomMessage, setIdCustomMessage] = useState<string>('');
  const [copiedIdLink, setCopiedIdLink] = useState(false);

  // Link 2: Independent Liinkii Galmee Miseensa Haaraa
  const [regInviteId, setRegInviteId] = useState<string>(() => generateRegistrationInviteId());
  const [regDefaultPledge, setRegDefaultPledge] = useState<string>('500');
  const [regBotUsername, setRegBotUsername] = useState<string>(() =>
    getConfiguredTelegramBotUsername()
  );
  const [regRecipientPhone, setRegRecipientPhone] = useState<string>('');
  const [regCustomMessage, setRegCustomMessage] = useState<string>('');

  const cardSheetRef = useRef<HTMLDivElement | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [cardHeightPx, setCardHeightPx] = useState(648);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year]);

  const summaryRows = useMemo(
    () => computeMemberSummaryRows(members, contributions, selectedYear, currentEth),
    [members, contributions, selectedYear, currentEth]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    if (!q) return summaryRows;

    return summaryRows.filter((r) => {
      const m = r.member;
      const hay = `${r.memberName} ${r.memberId} ${r.phoneNumber} ${m.altPhoneNumber || ''} ${m.city || ''}`.toLowerCase();
      if (hay.includes(q)) return true;
      if (qDigits.length >= 2) {
        const phoneDigits = `${r.phoneNumber}${m.altPhoneNumber || ''}`.replace(/\D/g, '');
        if (phoneDigits.includes(qDigits)) return true;
      }
      return false;
    });
  }, [summaryRows, search]);

  useEffect(() => {
    if (filteredRows.length === 0) {
      setActiveMemberId('');
      return;
    }
    const stillVisible = filteredRows.some((r) => r.memberId === activeMemberId);
    if (!stillVisible) {
      setActiveMemberId(filteredRows[0].memberId);
    }
  }, [filteredRows, activeMemberId]);

  const activeRow: MemberSummaryReportRow | null = useMemo(
    () =>
      filteredRows.find((r) => r.memberId === activeMemberId) ||
      summaryRows.find((r) => r.memberId === activeMemberId) ||
      filteredRows[0] ||
      null,
    [filteredRows, summaryRows, activeMemberId]
  );

  const activeCardModel = useMemo(
    () =>
      activeRow
        ? evaluateMemberYearMonthCards({
            row: activeRow,
            ethiopianYear: selectedYear,
            nowEth: currentEth,
          })
        : null,
    [activeRow, selectedYear, currentEth]
  );

  const selectedRows = useMemo(
    () => filteredRows.filter((r) => selectedIds.has(r.memberId)),
    [filteredRows, selectedIds]
  );

  const monthGroups = useMemo(() => {
    if (!activeCardModel) return [];
    return [
      activeCardModel.monthCells.slice(0, 3),
      activeCardModel.monthCells.slice(3, 6),
      activeCardModel.monthCells.slice(6, 9),
      activeCardModel.monthCells.slice(9, 12),
    ];
  }, [activeCardModel]);

  const activeShareBundle: MemberIdCardShareBundle | null = useMemo(() => {
    if (!activeRow) return null;
    return buildMemberIdCardShareBundle({
      row: activeRow,
      center: centerSettings,
      ethiopianYear: selectedYear,
      nowEth: currentEth,
      lang,
      issuedDateIso: idIssuedDateIso,
      smsPhone: idSmsPhone,
      whatsappPhone: idWhatsappPhone,
      customMessage: idCustomMessage,
    });
  }, [
    activeRow,
    centerSettings,
    selectedYear,
    currentEth,
    lang,
    idIssuedDateIso,
    idSmsPhone,
    idWhatsappPhone,
    idCustomMessage,
  ]);

  const verificationMeta = useMemo(() => {
    if (!activeRow || !activeShareBundle) return null;
    const payload = buildMemberVerificationPayload({
      row: activeRow,
      center: centerSettings,
      ethiopianYear: selectedYear,
      nowEth: currentEth,
      issuedDateIso: idIssuedDateIso,
    });
    return {
      token: activeShareBundle.verificationToken,
      url: activeShareBundle.verificationUrl,
      payload,
    };
  }, [activeRow, activeShareBundle, centerSettings, selectedYear, currentEth, idIssuedDateIso]);

  useEffect(() => {
    const primaryPhone =
      activeRow?.phoneNumber || activeRow?.member.altPhoneNumber || activeRow?.member.whatsappPhone || '';
    const waPhone =
      activeRow?.member.whatsappPhone || activeRow?.phoneNumber || activeRow?.member.altPhoneNumber || '';
    setIdSmsPhone(primaryPhone);
    setIdWhatsappPhone(waPhone);
    setIdCustomMessage('');
    setCopiedIdLink(false);
  }, [
    activeRow?.memberId,
    activeRow?.phoneNumber,
    activeRow?.member.altPhoneNumber,
    activeRow?.member.whatsappPhone,
    selectedYear,
    lang,
  ]);

  const idShareMessage = activeShareBundle?.message || '';
  const idShareUrls = useMemo(
    () =>
      activeShareBundle
        ? {
            whatsappUrl: activeShareBundle.whatsappUrl,
            telegramUrl: activeShareBundle.telegramUrl,
            smsUrl: activeShareBundle.smsUrl,
          }
        : {
            whatsappUrl: buildLinkShareUrls(idWhatsappPhone, idShareMessage).whatsappUrl,
            telegramUrl: buildLinkShareUrls(idWhatsappPhone, idShareMessage).telegramUrl,
            smsUrl: buildLinkShareUrls(idSmsPhone, idShareMessage).smsUrl,
          },
    [activeShareBundle, idWhatsappPhone, idSmsPhone, idShareMessage]
  );

  const batchTargetRows = useMemo(
    () => (selectedRows.length > 0 ? selectedRows : filteredRows),
    [selectedRows, filteredRows]
  );

  const batchShareEntries = useMemo(() => {
    if (!showBatchDispatchModal) return [];
    return batchTargetRows.map((row) => ({
      row,
      bundle: buildMemberIdCardShareBundle({
        row,
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
        issuedDateIso: idIssuedDateIso,
      }),
    }));
  }, [
    showBatchDispatchModal,
    batchTargetRows,
    centerSettings,
    selectedYear,
    currentEth,
    lang,
    idIssuedDateIso,
  ]);

  const registrationUrl = useMemo(() => {
    const pledgeNum = Number(regDefaultPledge);
    return buildMemberRegistrationUrl({
      centerName,
      inviteId: regInviteId,
      defaultPledgeETB: Number.isFinite(pledgeNum) && pledgeNum > 0 ? pledgeNum : undefined,
      telegramBotUsername: regBotUsername || undefined,
    });
  }, [centerName, regInviteId, regDefaultPledge, regBotUsername]);

  const regDefaultMessage = useMemo(
    () =>
      buildNewMemberRegistrationShareMessage({
        lang,
        centerName,
        url: registrationUrl,
      }),
    [lang, centerName, registrationUrl]
  );

  const regShareMessage = regCustomMessage.trim() ? regCustomMessage : regDefaultMessage;
  const regShareUrls = useMemo(
    () => buildLinkShareUrls(regRecipientPhone, regShareMessage),
    [regRecipientPhone, regShareMessage]
  );

  useEffect(() => {
    setIsCardFlipped(false);
  }, [activeMemberId, selectedYear]);

  useEffect(() => {
    let cancelled = false;
    if (!verificationMeta?.url) {
      setQrDataUrl('');
      return;
    }
    void generateMemberVerificationQrDataUrl(verificationMeta.url, {
      margin: 2,
      errorCorrectionLevel: qrErrorLevel,
      darkColor: '#000000',
      lightColor: '#FFFFFF',
      fallbackSize: 512,
    }).then((dataUrl) => {
      if (!cancelled) setQrDataUrl(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [verificationMeta?.url, qrErrorLevel]);

  useEffect(() => {
    const viewport = previewViewportRef.current;
    const sheet = cardSheetRef.current;
    if (!viewport) return;

    const updateMetrics = () => {
      const style = window.getComputedStyle(viewport);
      const padX =
        (parseFloat(style.paddingLeft || '0') || 0) +
        (parseFloat(style.paddingRight || '0') || 0);
      const availW = Math.max(320, viewport.clientWidth - padX);
      const nextScale = Math.min(1, availW / 1028);
      setPreviewScale(nextScale);
      if (sheet) {
        const measuredH = Math.max(648, sheet.offsetHeight);
        setCardHeightPx(measuredH);
      }
    };

    updateMetrics();
    const ro = new ResizeObserver(updateMetrics);
    ro.observe(viewport);
    if (sheet) ro.observe(sheet);
    return () => ro.disconnect();
  }, [activeRow?.memberId, selectedYear, qrDataUrl]);

  const memberAllContributions = useMemo(() => {
    if (!activeRow) return [];
    return contributions
      .filter((c) => c.memberId === activeRow.memberId && c.status !== 'voided')
      .sort((a, b) => (b.paymentDate || b.createdAt || '').localeCompare(a.paymentDate || a.createdAt || ''));
  }, [activeRow, contributions]);

  const recentMemberContributions = useMemo(
    () => memberAllContributions.slice(0, 5),
    [memberAllContributions]
  );

  const reverseCardContributions = useMemo(
    () => memberAllContributions.slice(0, 7),
    [memberAllContributions]
  );

  const handleDownloadQrFile = async (format: MemberQrDownloadFormat) => {
    if (!activeRow || !verificationMeta?.url || qrBusyFormat) return;
    setQrBusyFormat(format);
    setActionNotice(null);
    try {
      const filename = await downloadMemberVerificationQrFile({
        format,
        qrUrl: verificationMeta.url,
        memberId: activeRow.memberId,
        memberName: activeRow.memberName,
        ethiopianYear: selectedYear,
        centerName,
        checksum: verificationMeta.payload.checksum,
        paidMonthsLabel: activeCardModel ? `${activeCardModel.paidMonthsCount}/12 months paid` : undefined,
        totalPaidLabel: formatETB(activeRow.totalContributedETB),
        size: qrDownloadSize,
        errorCorrectionLevel: qrErrorLevel,
      });
      setActionNotice(
        lang === 'om'
          ? `QR koodiin mirkaneessaa buufameera (${filename}).`
          : `Verification QR downloaded (${filename}).`
      );
    } finally {
      setQrBusyFormat(null);
    }
  };

  const handleGenerateIdLink = () => {
    setIdIssuedDateIso(new Date().toISOString().slice(0, 10));
    setIdCustomMessage('');
    setCopiedIdLink(false);
    setActionNotice(sl.idGeneratedNotice);
  };

  const syncRowLivePassQuietly = (row: MemberSummaryReportRow) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const liveDoc = buildMemberLivePassDoc({
        row,
        contributions,
        ethiopianYear: selectedYear,
        updatedBy: uid,
        nowEth: currentEth,
        issuedDateIso: idIssuedDateIso,
      });
      void syncMemberLivePass(liveDoc).catch(() => undefined);
    } catch {
      // non-blocking background sync
    }
  };

  const handleCopyIdLink = async () => {
    if (!verificationMeta?.url || !activeRow) return;
    syncRowLivePassQuietly(activeRow);
    try {
      await copyRichLinkWithVisualImage({
        kind: 'id_report',
        lang,
        url: verificationMeta.url,
        messageText: idShareMessage,
        customTitle: `${activeRow.memberName} (${activeRow.memberId}) · ${selectedYear} E.C.`,
      });
      setCopiedIdLink(true);
      setActionNotice(
        lang === 'om'
          ? 'Liinkiin Live Gabaasaa copy ta’eera — yeroo kaffaltiin jijjiiramu ofumaan haaromfama.'
          : 'Live Member ID link copied — updates automatically when payment status changes.'
      );
      window.setTimeout(() => setCopiedIdLink(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleGenerateRegistrationLink = () => {
    setRegInviteId(generateRegistrationInviteId());
    setRegCustomMessage('');
    setActionNotice(sl.regGeneratedNotice);
  };

  const toggleSelectMember = (memberId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds(new Set(filteredRows.map((r) => r.memberId)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleDownloadPng = async () => {
    if (!activeRow || busyAction) return;
    setBusyAction('png');
    setActionNotice(null);
    try {
      const fileName = await downloadMemberIdCardReportPng({
        row: activeRow,
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
      });
      setActionNotice(`${mc.pngSavedNotice} (${fileName})`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeRow || busyAction) return;
    setBusyAction('pdf');
    setActionNotice(null);
    try {
      const fileName = await downloadMemberIdCardReportPdf({
        rows: [activeRow],
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
      });
      setActionNotice(`${mc.pdfSavedNotice} (${fileName})`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchPdf = async () => {
    if (selectedRows.length === 0 || busyAction) return;
    setBusyAction('batch');
    setActionNotice(null);
    try {
      const fileName = await downloadMemberIdCardReportPdf({
        rows: selectedRows,
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
      });
      setActionNotice(`${mc.pdfSavedNotice} (${fileName})`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePng = async (targetRow: MemberSummaryReportRow | null = activeRow) => {
    if (!targetRow || busyAction) return;
    setBusyAction('share');
    setActionNotice(null);
    try {
      const res = await shareOrDownloadMemberIdCardReportPng({
        row: targetRow,
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
        issuedDateIso: idIssuedDateIso,
      });
      if (res.sharedNatively) {
        setActionNotice(mc.sharedNotice);
      } else {
        setActionNotice(`${mc.pngSavedNotice} (${res.fileName})`);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleBatchPngDownload = async () => {
    if (batchTargetRows.length === 0 || busyAction) return;
    setBusyAction('batchPng');
    setActionNotice(null);
    try {
      const fileNames = await downloadBatchMemberIdCardReportPngs({
        rows: batchTargetRows,
        center: centerSettings,
        ethiopianYear: selectedYear,
        nowEth: currentEth,
        lang,
      });
      setActionNotice(
        lang === 'om'
          ? `Kaardiiwwan PNG (ID Size) ${fileNames.length} miseensotaaf buufamaniiru.`
          : `Downloaded ${fileNames.length} CR80 PNG member report card(s).`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyAllBatchBundles = async () => {
    if (batchShareEntries.length === 0) return;
    const text = batchShareEntries
      .map(
        ({ row, bundle }, idx) =>
          `${idx + 1}. ${row.memberName} (${row.memberId})\n${bundle.message}`
      )
      .join('\n\n---\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBatchAll(true);
      window.setTimeout(() => setCopiedBatchAll(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrintCard = () => {
    if (!activeRow || !cardSheetRef.current) return;
    setShowPrintPreviewModal(true);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 h-96 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse" />
          <div className="lg:col-span-8 h-96 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Workspace Header & Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-[#0B1F3A] text-[#FACC15] flex items-center justify-center shrink-0">
              <IdCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {mc.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{mc.subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular">
            <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] px-3 py-1.5 bg-slate-50 dark:bg-[#0B1120]">
              <span className="text-slate-500 dark:text-slate-400">{mc.membersCount}: </span>
              <strong className="text-slate-900 dark:text-white">{filteredRows.length}</strong>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] px-3 py-1.5 bg-slate-50 dark:bg-[#0B1120]">
              <span className="text-slate-500 dark:text-slate-400">{mc.selectedCount}: </span>
              <strong className="text-emerald-700 dark:text-emerald-400">
                {selectedRows.length}
              </strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-[#1E293B]">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.labels.searchMembers}
                aria-label={t.labels.searchMembers}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <select
              aria-label={t.labels.ethiopianYear}
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-800 dark:text-slate-200"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} E.C.
                </option>
              ))}
            </select>
          </div>

          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            ID Report Card · 85.67 × 54.00 mm (CR80 ID Size · PNG &amp; PDF)
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Directory */}
        <div className="lg:col-span-4 xl:col-span-3 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-white">
              {t.nav.members} ({filteredRows.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={handleSelectAllFiltered}
                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-40 whitespace-nowrap"
              >
                {t.labels.selectAll}
              </button>
              {selectedIds.size > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white whitespace-nowrap"
                  >
                    {t.labels.resetSelection}
                  </button>
                </>
              )}
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <IdCard className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-slate-800 dark:text-white">
                {t.memberReport.noDataTitle}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.memberReport.noDataHint}
              </p>
            </div>
          ) : (
            <div className="p-2 space-y-1.5 max-h-[680px] overflow-y-auto">
              {filteredRows.map((row) => {
                const isSelected = selectedIds.has(row.memberId);
                const isActive = activeRow?.memberId === row.memberId;
                const paidMonths = row.monthsParticipated;
                const badgeTone =
                  paidMonths >= 12
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : paidMonths > 0
                      ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-700/60 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-300';
                return (
                  <div
                    key={row.member.id}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border transition-all duration-200 ease-out hover:scale-[1.01] hover:shadow-sm ${
                      isActive
                        ? 'border-blue-300 dark:border-blue-700/60 bg-blue-50/80 dark:bg-blue-950/35 shadow-xs'
                        : 'border-transparent hover:border-slate-200 dark:hover:border-[#1E293B] hover:bg-slate-50 dark:hover:bg-[#1E293B]/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSelectMember(row.memberId)}
                      aria-label={`Select ${row.memberName}`}
                      className="p-1 rounded text-slate-400 hover:text-emerald-600 shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveMemberId(row.memberId)}
                      className="flex-1 min-w-0 text-left flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {row.memberName}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span>{row.memberId}</span>
                          {row.phoneNumber && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{row.phoneNumber}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono-tabular flex flex-col items-end gap-0.5">
                        <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {formatETB(row.totalContributedETB)}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${badgeTone}`}
                          title={
                            lang === 'om'
                              ? `Ji'oota ${paidMonths}/12 bara ${selectedYear} E.C. kaffalame`
                              : `${paidMonths} of 12 active months paid in ${selectedYear} E.C.`
                          }
                        >
                          <span>{paidMonths}/12</span>
                          <span>{lang === 'om' ? "Ji'a" : 'mo'}</span>
                        </span>
                      </div>
                    </button>

                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMemberId(row.memberId);
                          syncRowLivePassQuietly(row);
                          setShowQrModal(true);
                        }}
                        title={lang === 'om' ? 'QR Kaardii Mul’isi' : 'Quick QR code'}
                        aria-label={`QR ${row.memberName}`}
                        className="p-1 rounded-md border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                      {onOpenVerification && (
                        <button
                          type="button"
                          onClick={() => {
                            syncRowLivePassQuietly(row);
                            const rowToken = buildMemberVerificationToken({
                              row,
                              center: centerSettings,
                              ethiopianYear: selectedYear,
                              nowEth: currentEth,
                              issuedDateIso: idIssuedDateIso,
                            });
                            onOpenVerification(rowToken);
                          }}
                          title={lang === 'om' ? 'Mirkaneessa Live Bani' : 'Verify live status now'}
                          aria-label={`Verify ${row.memberName}`}
                          className="p-1 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredRows.length > 0 && (
            <div className="p-3 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] space-y-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setShowBatchDispatchModal(true)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5 text-[#FDE047]" />
                <span>
                  {lang === 'om'
                    ? selectedRows.length > 0
                      ? `Liinkii Gabaasaa Ergi (${selectedRows.length})`
                      : `Liinkii Gabaasaa Hundaa (${filteredRows.length})`
                    : selectedRows.length > 0
                      ? `Send ID Report Links (${selectedRows.length})`
                      : `All ID Report Links (${filteredRows.length})`}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || batchTargetRows.length === 0}
                onClick={() => void handleBatchPngDownload()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {busyAction === 'batchPng'
                    ? '...'
                    : lang === 'om'
                      ? `PNG Hunda Buusi (${batchTargetRows.length})`
                      : `Download All PNGs (${batchTargetRows.length})`}
                </span>
              </button>

              {selectedRows.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => {
                    setCr80PdfInitialScope('batch');
                    setShowCr80PdfModal(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#1E3A8A] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#FACC15]" />
                  <span>
                    {busyAction === 'batch'
                      ? '...'
                      : `${mc.batchPdfBtn} (${selectedRows.length})`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right: Kaardii Gabaasaa Visual Preview & Export Actions */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-3">
          {activeRow && activeCardModel ? (
            <>
              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {activeRow.memberName}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                    <span>{activeRow.memberId}</span>
                    {activeCardModel.phoneLabel !== '—' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeCardModel.phoneLabel}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeCardModel.paidMonthsCount}/12 {t.memberReport.monthsUnit} (
                      {activeCardModel.progressPct.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {verificationMeta && (
                    <button
                      type="button"
                      onClick={() => setShowQrModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-xs font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-950/50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{lang === 'om' ? 'QR Uumi' : 'Generate QR'}</span>
                    </button>
                  )}

                  {verificationMeta && (
                    <button
                      type="button"
                      onClick={() => {
                        syncRowLivePassQuietly(activeRow);
                        if (onOpenVerification) {
                          onOpenVerification(verificationMeta.token);
                        } else {
                          void handleCopyIdLink();
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{lang === 'om' ? 'Mirkaneessa Live' : 'Verify Live'}</span>
                    </button>
                  )}

                  {verificationMeta && (
                    <button
                      type="button"
                      onClick={() => void handleCopyIdLink()}
                      title={
                        lang === 'om'
                          ? 'Liinkii Live (kaffaltiin yoo jijjiiramu ofumaan haaromfamu) copy godhi'
                          : 'Copy live link that auto-updates with payment status'
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/55 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedIdLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>
                        {copiedIdLink
                          ? lang === 'om'
                            ? 'Copy ta’e!'
                            : 'Copied!'
                          : lang === 'om'
                            ? 'Liinkii Live'
                            : 'Live Link'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-pressed={showInlineScanner}
                    onClick={() => setShowInlineScanner((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      showInlineScanner
                        ? 'border-[#071B3D] bg-[#071B3D] text-[#FACC15]'
                        : 'border-[#D4AF37]/60 bg-[#FAF7EC] dark:bg-[#1E293B] text-[#071B3D] dark:text-[#FACC15] hover:bg-[#F3EBD2] dark:hover:bg-[#27354D]'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>
                      {showInlineScanner
                        ? lang === 'om'
                          ? 'Iskaanaara Cufi'
                          : 'Hide Scanner'
                        : lang === 'om'
                          ? 'QR Iskaani'
                          : 'Scan QR'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCardFlipped((prev) => !prev)}
                    aria-pressed={isCardFlipped}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isCardFlipped
                        ? 'border-[#C6A15B] bg-[#C6A15B]/20 text-[#14243A] dark:text-[#FACC15]'
                        : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <RotateCw className={`w-3.5 h-3.5 transition-transform duration-300 ${isCardFlipped ? 'rotate-180' : ''}`} />
                    <span>
                      {isCardFlipped
                        ? lang === 'om'
                          ? 'Fuula Duraa'
                          : 'Show Front'
                        : lang === 'om'
                          ? 'Seenaa Kaffaltii (Flip)'
                          : 'Flip Card'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleDownloadPng()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>{busyAction === 'png' ? '...' : mc.downloadPngBtn}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setCr80PdfInitialScope('single');
                      setShowCr80PdfModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'CR80 PDF (Unka 7)' : 'CR80 PDF (7 Templates)'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSharePng()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{busyAction === 'share' ? '...' : mc.sharePngBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintCard}
                    title={
                      lang === 'om'
                        ? 'Ilaalcha duraa maxxansa kaardii ID bani'
                        : 'Open print preview before printing this ID card'
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'Ilaalcha Fi Maxxansi' : 'Print Preview'}</span>
                  </button>
                </div>
              </div>

              {actionNotice && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{actionNotice}</span>
                </div>
              )}

              <MemberCardQrScannerPanel
                isOpen={showInlineScanner}
                lang={lang}
                summaryRows={summaryRows}
                onClose={() => setShowInlineScanner(false)}
                onSelectMember={(memberId, year) => {
                  if (year && availableYears.includes(year)) {
                    setSelectedYear(year);
                  }
                  setSearch('');
                  setActiveMemberId(memberId);
                  setIsCardFlipped(false);
                  setActionNotice(
                    lang === 'om'
                      ? `Kaardiin miseensaa (${memberId}) mirkanaa’ee banameera.`
                      : `Verified and loaded member card (${memberId}).`
                  );
                }}
                onOpenVerification={onOpenVerification}
              />

              {/* Interactive 3D Flip Kaardii Gabaasaa Preview (Standard CR80 ID Size 85.67 x 54.00 mm) */}
              <div
                ref={previewViewportRef}
                className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-100/80 dark:bg-[#0B1120] p-4 sm:p-6 flex flex-col items-center gap-3 overflow-hidden"
              >
                <div
                  className="cr80-flip-perspective relative shrink-0"
                  style={{
                    width: Math.round(1028 * previewScale),
                    height: Math.round(cardHeightPx * previewScale),
                  }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={
                      isCardFlipped
                        ? lang === 'om'
                          ? 'Kaardii fuula duraatti deebisi'
                          : 'Click to flip card back to front'
                        : lang === 'om'
                          ? 'Seenaa kaffaltii ilaaluuf kaardii irratti cuqaasi'
                          : 'Click card to flip and view contribution history'
                    }
                    onClick={() => setIsCardFlipped((prev) => !prev)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setIsCardFlipped((prev) => !prev);
                      }
                    }}
                    style={{
                      width: 1028,
                      height: cardHeightPx,
                      transform: `scale(${previewScale})`,
                      transformOrigin: 'top left',
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <div className={`cr80-flip-inner w-[1028px] h-full ${isCardFlipped ? 'is-flipped' : ''}`}>
                      <div
                        ref={cardSheetRef}
                        className="cr80-flip-face print-receipt-sheet print-id-card-sheet relative w-[1028px] min-h-[648px] flex flex-col justify-between bg-[#FAF7EC] text-slate-900 rounded-xl overflow-hidden border-[2.5px] border-[#071B3D] ring-1 ring-inset ring-[#D4AF37]/75 shadow-lg hover:shadow-2xl transition-shadow duration-300 select-none"
                      >
                      {/* Subtle Inner Gold Frame Accent */}
                      <div
                        className="pointer-events-none absolute inset-[4px] rounded-[9px] border border-[#D4AF37]/45 z-30"
                        aria-hidden="true"
                      />

                      {/* Top Straight Navy & Gold Header Banner */}
                      <div className="relative bg-gradient-to-br from-[#04112B] via-[#0A275C] to-[#133D82] text-white px-5 pt-2 pb-5 overflow-visible shrink-0">
                        {/* Top Gold Crown Hairline */}
                        <div className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-[#B48811] via-[#FEF08A] to-[#B48811]" />

                        {/* Subtle Islamic Geometric Star Watermark Inside Header */}
                        <svg
                          viewBox="0 0 120 120"
                          className="pointer-events-none absolute left-28 top-1 w-24 h-24 opacity-[0.07]"
                          aria-hidden="true"
                        >
                          <polygon
                            points="60,6 74,40 110,40 81,62 92,98 60,76 28,98 39,62 10,40 46,40"
                            fill="none"
                            stroke="#FACC15"
                            strokeWidth="2.5"
                          />
                          <circle cx="60" cy="58" r="24" fill="none" stroke="#FACC15" strokeWidth="1.5" />
                        </svg>
                        <svg
                          viewBox="0 0 120 120"
                          className="pointer-events-none absolute right-28 top-1 w-24 h-24 opacity-[0.07]"
                          aria-hidden="true"
                        >
                          <polygon
                            points="60,6 74,40 110,40 81,62 92,98 60,76 28,98 39,62 10,40 46,40"
                            fill="none"
                            stroke="#FACC15"
                            strokeWidth="2.5"
                          />
                          <circle cx="60" cy="58" r="24" fill="none" stroke="#FACC15" strokeWidth="1.5" />
                        </svg>

                        <div className="relative z-10 flex items-center justify-between gap-3">
                          {/* Larger Clean Circular Official Logo with Gold Halo Ring */}
                          <div className="w-[88px] h-[88px] rounded-full bg-white shrink-0 overflow-hidden border-2 border-[#FDE047] ring-2 ring-[#D4AF37]/40 shadow-sm">
                            <img
                              src="/assets/aistudio/loog_6003b99d.jpg"
                              alt="Al-Furqaan Logo"
                              className="w-full h-full object-cover rounded-full"
                            />
                          </div>

                          <div className="flex-1 text-center min-w-0 px-2 space-y-1">
                            {/* Islamic Greeting Crown Pill */}
                            <div className="flex justify-center">
                              <div className="inline-flex items-center gap-2 rounded-full border border-[#FACC15]/50 bg-[#04112B]/70 px-4 py-0.5 shadow-xs max-w-full">
                                <span
                                  dir="rtl"
                                  lang="ar"
                                  className="font-certificate-arabic text-[12px] font-bold text-[#FEF08A] leading-none"
                                >
                                  السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ
                                </span>
                                <span className="text-[#FACC15]/60 text-[10px]" aria-hidden="true">
                                  •
                                </span>
                                <span className="text-[9.8px] font-extrabold tracking-wide text-[#FDE68A] whitespace-nowrap">
                                  ASSALAAMU ALAYKUM WARAHMATULLAAHI WABARAKAATUH
                                </span>
                              </div>
                            </div>

                            <div className="whitespace-nowrap leading-none pt-0.5">
                              <span className="font-display text-[20px] font-black tracking-wide text-white">
                                GIDDU-GALA HIFZII QUR&apos;AANAA{' '}
                              </span>
                              <span className="font-display text-[29px] font-black tracking-wide text-[#FACC15]">
                                AL-FURQAAN
                              </span>
                            </div>
                            <div className="text-[12px] font-extrabold tracking-normal text-slate-100 whitespace-nowrap">
                              GABAASA HIRMAANNAA MISEENSOOTA DEEGGARSA JI&apos;AA AL-FURQAAN
                            </div>
                          </div>

                          {/* Single Crisp Scannable QR Code Badge (Top-Right Header Replacement for Mosque Image) */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowQrModal(true);
                            }}
                            title={
                              lang === 'om'
                                ? 'QR Code guddisuun iskaan godhi'
                                : 'Click to enlarge QR code for scanning'
                            }
                            className="w-[96px] shrink-0 rounded-md border-[1.5px] border-[#D4AF37] bg-white p-1 flex flex-col items-center justify-center shadow-sm hover:ring-2 hover:ring-[#FACC15] transition-all cursor-pointer"
                          >
                            {qrDataUrl ? (
                              <img
                                src={qrDataUrl}
                                alt={`Verification QR for ${activeRow.memberId}`}
                                className="w-[84px] h-[84px] object-contain"
                                style={{ imageRendering: 'crisp-edges' }}
                              />
                            ) : (
                              <div className="w-[84px] h-[84px] bg-slate-100 flex items-center justify-center">
                                <QrCode className="w-6 h-6 text-slate-400" />
                              </div>
                            )}
                            <span className="text-[7px] font-extrabold tracking-tight text-[#071B3D] leading-none mt-0.5 whitespace-nowrap">
                              MIRKANEESSI · QR
                            </span>
                          </button>
                        </div>

                        {/* Straight Horizontal Gold Header Divider */}
                        <div className="absolute bottom-0 left-0 right-0 h-[5px] bg-gradient-to-r from-[#B48811] via-[#FDE047] to-[#B48811]" />

                        {/* Stacked Dual-Ribbon Straddling Straight Gold Header Divider */}
                        <div className="relative z-20 -mb-8 mt-1.5 flex flex-col items-center">
                          <div className="relative inline-flex items-center rounded-full border border-[#9A742B] bg-gradient-to-r from-[#D4AF37] via-[#FDE047] to-[#D4AF37] px-10 py-0.5 text-[14.5px] font-black font-mono-tabular text-[#071B3D] whitespace-nowrap shadow-xs">
                            Bara {selectedYear} E.C. — CIROO
                          </div>
                          <div className="-mt-0.5 inline-flex items-center rounded-full border border-[#D4AF37] bg-gradient-to-r from-[#071B3D] via-[#0F346B] to-[#071B3D] px-9 py-0.5 text-[11.5px] font-extrabold tracking-wider text-white whitespace-nowrap shadow-xs">
                            ODEEFFANNOO MISEENSAA
                          </div>
                        </div>
                      </div>

                      {/* Body Content */}
                      <div className="relative z-10 flex-1 flex flex-col justify-between px-[22px] pt-[18px] pb-[7px] gap-[7px]">
                        {/* Single-Row Inline 4-Column Member Info Strip (Maqaa | Saala | Bilbila | Lakk Mis-) */}
                        <div className="grid grid-cols-[1.5fr_0.72fr_1.08fr_1.12fr] items-center rounded-lg border-[1.6px] border-[#D4AF37] bg-white px-3 py-1.5 shadow-2xs">
                          <div className="flex items-center gap-2 min-w-0 pr-2.5 border-r-[1.6px] border-[#D4AF37]">
                            <div className="w-6 h-6 rounded-full bg-[#0B356B]/10 text-[#0B356B] flex items-center justify-center shrink-0">
                              <UserIcon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="text-[12.5px] font-bold text-slate-600 shrink-0">
                                Maqaa:
                              </span>
                              <span className="text-[14.5px] font-extrabold text-[#071B3D] truncate">
                                {activeRow.memberName}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 min-w-0 px-2.5 border-r-[1.6px] border-[#D4AF37]">
                            <div className="w-6 h-6 rounded-full bg-[#0B356B]/10 text-[#0B356B] flex items-center justify-center shrink-0">
                              <UserIcon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex items-baseline gap-1 min-w-0">
                              <span className="text-[12.5px] font-bold text-slate-600 shrink-0">
                                Saala:
                              </span>
                              <span className="text-[14px] font-extrabold text-[#071B3D] truncate">
                                {activeCardModel.sexOromoLabel}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 min-w-0 px-2.5 border-r-[1.6px] border-[#D4AF37]">
                            <div className="w-6 h-6 rounded-full bg-[#0B356B]/10 text-[#0B356B] flex items-center justify-center shrink-0">
                              <Phone className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex items-baseline gap-1 min-w-0">
                              <span className="text-[12.5px] font-bold text-slate-600 shrink-0">
                                Bilbila:
                              </span>
                              <span className="text-[14px] font-extrabold font-mono-tabular text-[#071B3D] truncate">
                                {activeCardModel.phoneLabel}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 min-w-0 pl-2.5">
                            <div className="flex gap-0.5 h-5.5 px-1.5 py-1 border border-slate-400 bg-white rounded-xs items-center shrink-0">
                              <span className="w-0.5 h-full bg-slate-900" />
                              <span className="w-1 h-full bg-slate-900" />
                              <span className="w-0.5 h-full bg-slate-900" />
                              <span className="w-1 h-full bg-slate-900" />
                              <span className="w-0.5 h-full bg-slate-900" />
                              <span className="w-1 h-full bg-slate-900" />
                            </div>
                            <div className="flex items-baseline gap-1 min-w-0">
                              <span className="text-[12px] font-bold text-slate-600 shrink-0">
                                Lakk Mis-:
                              </span>
                              <span className="text-[14.5px] font-extrabold font-mono-tabular text-[#071B3D] truncate">
                                {activeRow.memberId}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Middle Split Row: CUUNFAA HIRMAANNAA & GABAASA RAAWWII KAFFALTII */}
                        <div className="grid grid-cols-12 gap-3.5">
                          <div className="col-span-6 rounded-lg border-[1.6px] border-[#0A3161] bg-white overflow-hidden flex flex-col shadow-2xs">
                            <div className="bg-gradient-to-r from-[#071B3D] via-[#0A3161] to-[#123D78] px-3 py-1.5 flex items-center justify-center gap-2 text-[12.5px] font-extrabold tracking-wide text-white">
                              <Coins className="w-4 h-4 text-[#FACC15] shrink-0" />
                              <span>CUUNFAA HIRMAANNAA</span>
                            </div>
                            <div className="divide-y divide-slate-200 text-[12px] flex-1 grid grid-rows-3">
                              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white">
                                <span className="font-bold text-slate-800 whitespace-nowrap">
                                  Waadaa Ji&apos;aa
                                </span>
                                <span className="font-extrabold font-mono-tabular text-[13px] text-slate-950 whitespace-nowrap">
                                  {formatETB(activeRow.monthlyPledgeETB)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#EBF3FA]">
                                <span className="font-bold text-slate-800 whitespace-nowrap">
                                  Hirmaannaa Walii-galaa
                                </span>
                                <span className="font-extrabold font-mono-tabular text-[13px] text-emerald-800 whitespace-nowrap">
                                  {formatETB(activeRow.totalContributedETB)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white">
                                <span className="font-bold text-slate-800 truncate">
                                  Ji&apos;oota Hin Hirmaatamin(Kuufama)
                                </span>
                                <span
                                  className={`font-extrabold font-mono-tabular text-[13px] whitespace-nowrap ${
                                    activeRow.missedPastMonthsCount > 0
                                      ? 'text-rose-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {activeRow.missedPastMonthsCount} Ji&apos;a ·{' '}
                                  {formatETB(activeRow.missedPastPledgeTotalETB)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="col-span-6 rounded-lg border-[1.6px] border-[#0B5E34] bg-white overflow-hidden flex flex-col shadow-2xs">
                            <div className="bg-gradient-to-r from-[#084A29] via-[#0B5E34] to-[#0F7643] px-3 py-1.5 flex items-center justify-center gap-2 text-[12.5px] font-extrabold tracking-wide text-white">
                              <TrendingUp className="w-4 h-4 text-emerald-300 shrink-0" />
                              <span>GABAASA RAAWWII KAFFALTII</span>
                            </div>
                            <div className="flex-1 px-5 py-2 flex flex-col items-center justify-center gap-1.5">
                              <div className="text-[13.5px] font-extrabold text-slate-950 text-center">
                                Ji&apos;oota 12 keessaa ji&apos;a {activeCardModel.paidMonthsCount}{' '}
                                kaffalame
                              </div>
                              <div className="relative w-full h-6 rounded-full border-[1.5px] border-slate-700 bg-slate-200 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-700 transition-all"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, activeCardModel.progressPct))}%`,
                                  }}
                                />
                                <span
                                  className={`absolute inset-0 flex items-center justify-center text-[13px] font-extrabold font-mono-tabular ${
                                    activeCardModel.progressPct >= 54
                                      ? 'text-white'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {activeCardModel.progressPct.toFixed(1)}%
                                </span>
                              </div>
                              <div className="text-[13px] font-extrabold font-mono-tabular text-slate-950">
                                {activeCardModel.progressPct.toFixed(1)}% kaffaltii raawwatame
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 12-Month 4-Group Multi-Column Payment Matrix */}
                        <div className="rounded-lg border-[1.6px] border-[#071B3D] bg-white overflow-hidden">
                          <div className="bg-gradient-to-r from-[#071B3D] via-[#0F346B] to-[#071B3D] px-3 py-1 flex items-center justify-center gap-2 text-[12.5px] font-extrabold tracking-wide text-white font-mono-tabular">
                            <Users className="w-4 h-4 text-[#FACC15] shrink-0" />
                            <span>HAALA KAFFALTII JI&apos;AA — BARA {selectedYear} E.C.</span>
                          </div>
                          <div className="grid grid-cols-4 divide-x-2 divide-[#1E3A8A]">
                            {monthGroups.map((group, gIdx) => (
                              <div key={gIdx} className="min-w-0">
                                <div className="grid grid-cols-12 bg-[#BCE39B] border-b border-slate-500 text-[10.5px] font-extrabold text-slate-900">
                                  <div className="col-span-5 px-1.5 py-0.5 border-r border-slate-500 text-center">
                                    Ji&apos;a
                                  </div>
                                  <div className="col-span-7 px-1 py-0.5 text-center">
                                    Haala Kaffaltii
                                  </div>
                                </div>
                                <div className="divide-y divide-slate-200">
                                  {group.map((cell, rIdx) => {
                                    const textColor =
                                      cell.status === 'paid'
                                        ? 'text-emerald-900'
                                        : cell.status === 'partial'
                                          ? 'text-amber-900'
                                          : cell.status === 'unpaid_due'
                                            ? 'text-rose-900'
                                            : 'text-blue-900';
                                    return (
                                      <div
                                        key={cell.month}
                                        className={`grid grid-cols-12 items-center text-[10.2px] ${
                                          rIdx % 2 === 0 ? 'bg-white' : 'bg-[#F0F7EC]'
                                        }`}
                                      >
                                        <div className="col-span-5 px-1.5 py-1 font-bold text-slate-900 border-r border-slate-300 truncate">
                                          {cell.month}
                                        </div>
                                        <div
                                          className={`col-span-7 px-1 py-1 flex items-center gap-1 font-extrabold ${textColor} min-w-0`}
                                        >
                                          {!cell.isBeforeRegistration && (
                                            <>
                                              <MonthStatusBadgeIcon status={cell.status} size={14} />
                                              <span className="truncate">{cell.oromoStatusText}</span>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Full-Width Aligned Legend Box */}
                        <div className="rounded-lg border-[1.5px] border-[#D4AF37] bg-[#FFFDF5] overflow-hidden">
                          <div className="bg-[#0A3161] px-3 py-0.5 flex items-center justify-center gap-2 text-[11px] font-extrabold tracking-wide text-white">
                            <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-full bg-[#FACC15] text-[#071B3D]">
                              <Check className="w-2.5 h-2.5 stroke-[3.5]" />
                            </span>
                            <span>IBSA MALLATTOO HAALA KAFFALTII</span>
                          </div>
                          <div className="grid grid-cols-3 divide-x divide-[#D4AF37] px-2 py-1.5">
                            <div className="flex items-start gap-2 px-2.5">
                              <MonthStatusBadgeIcon status="paid" size={20} />
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-slate-950 leading-tight">
                                  KAFFALAME
                                </div>
                                <div className="text-[9.8px] font-semibold text-slate-700 leading-tight">
                                  Kaffaltiin ji&apos;aa guutumatti raawwatame.
                                </div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2 px-3">
                              <MonthStatusBadgeIcon status="unpaid_due" size={20} />
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-slate-950 leading-tight">
                                  HIN KAFFALE
                                </div>
                                <div className="text-[9.8px] font-semibold text-slate-700 leading-tight">
                                  Yeroon kaffaltii darbe, garuu kaffaltiin hin raawwatamne.
                                </div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2 px-3">
                              <MonthStatusBadgeIcon status="upcoming" size={20} />
                              <div className="min-w-0">
                                <div className="text-[11px] font-extrabold text-slate-950 leading-tight">
                                  YEROON HIN GEENYE
                                </div>
                                <div className="text-[9.8px] font-semibold text-slate-700 leading-tight">
                                  Ji&apos;a Yeroon kaffaltii isaa hin ga&apos;in.
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Quranic Sadaqah Ayah Plaque Framed Symmetrically Between Corner Triangles */}
                        <div className="mx-[44px] rounded-lg border-[1.5px] border-[#D4AF37] bg-gradient-to-b from-[#FFFDF7] to-[#FAF0D1] px-4 py-1 text-center">
                          <div
                            dir="rtl"
                            lang="ar"
                            className="font-certificate-arabic text-[16.5px] font-bold text-[#071B3D] leading-snug"
                          >
                            «وَمَا أَنفَقْتُم مِّن شَيْءٍ فَهُوَ يُخْلِفُهُ ۖ وَهُوَ خَيْرُ الرَّازِقِينَ»
                          </div>
                          <div className="text-[10px] italic font-semibold text-slate-700 leading-tight">
                            &ldquo;Waan isin sadaqaa kennitan hunda Rabbiin bakka isiniif buusa; Innis irra
                            caalaa kennitootaati.&rdquo; &mdash; Qur&apos;aana 34:39
                          </div>
                        </div>
                      </div>

                      {/* Straight Navy + Gold Bottom Footer with Flush Corner Islamic Lattice Triangles */}
                      <div className="relative bg-gradient-to-r from-[#061738] via-[#0B285B] to-[#061738] border-t-4 border-[#D4AF37] text-white px-5 py-2 flex items-center justify-between gap-3 shrink-0">
                        {/* Corner Islamic Lattice Triangles Anchored Flush to Footer Top Edge */}
                        <svg
                          viewBox="0 0 60 60"
                          className="absolute -top-[52px] left-0 w-12 h-12 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon points="0,0 60,60 0,60" fill="#071B3D" />
                          <line x1="0" y1="0" x2="60" y2="60" stroke="#D4AF37" strokeWidth="3" />
                          <circle
                            cx="15"
                            cy="43"
                            r="8"
                            fill="none"
                            stroke="rgba(212,175,55,0.55)"
                            strokeWidth="1.2"
                          />
                        </svg>
                        <svg
                          viewBox="0 0 60 60"
                          className="absolute -top-[52px] right-0 w-12 h-12 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon points="60,0 60,60 0,60" fill="#071B3D" />
                          <line x1="60" y1="0" x2="0" y2="60" stroke="#D4AF37" strokeWidth="3" />
                          <circle
                            cx="45"
                            cy="43"
                            r="8"
                            fill="none"
                            stroke="rgba(212,175,55,0.55)"
                            strokeWidth="1.2"
                          />
                        </svg>

                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-start gap-2">
                            <MapPin className="w-4 h-4 text-[#FACC15] shrink-0 mt-0.5" />
                            <div className="text-[11px] leading-tight">
                              <div className="font-extrabold text-white">
                                Giddu-gala Hifzii Qur&apos;aanaa Al-Furqaan
                              </div>
                              <div className="text-slate-200 font-semibold">
                                Ciroo, Bahaa Oromiyaa, Itoophiyaa
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-extrabold font-mono-tabular text-[#FACC15] leading-tight">
                            <Phone className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
                            <span>+251991272425 / +251935097339</span>
                          </div>
                        </div>

                        <div className="relative flex flex-col items-center justify-center shrink-0">
                          <svg viewBox="0 0 150 48" className="w-40 h-12" aria-hidden="true">
                            <path
                              d="M6 42 Q44 46 75 34 Q106 46 144 42 Q106 41 75 29 Q44 41 6 42 Z"
                              fill="#FACC15"
                            />
                            <line
                              x1="61"
                              y1="37"
                              x2="81"
                              y2="20"
                              stroke="#92400E"
                              strokeWidth="3.5"
                              strokeLinecap="round"
                            />
                            <line
                              x1="89"
                              y1="37"
                              x2="69"
                              y2="20"
                              stroke="#92400E"
                              strokeWidth="3.5"
                              strokeLinecap="round"
                            />
                            <path
                              d="M75 16 Q64 7 52 10 L56 24 Q65 20 75 26 Q85 20 94 24 L98 10 Q86 7 75 16 Z"
                              fill="#FFFBEB"
                              stroke="#D97706"
                              strokeWidth="1.4"
                            />
                          </svg>
                        </div>

                        <div className="text-center text-[11px] leading-tight shrink-0">
                          <div className="font-serif italic font-bold text-slate-100">
                            Waliin Taanee Dhaloota Qur&apos;aana Baratu,
                          </div>
                          <div className="font-serif italic font-bold text-slate-100">
                            Beekuu Fi Itti Hojjatu Haa Oomishnu
                          </div>
                          <div className="font-extrabold text-[#FACC15] mt-0.5">
                            | Jazaakumullaahu Kheeyran |
                          </div>
                        </div>
                      </div>
                    </div>

                      {/* Reverse Face of Digital CR80 Card: Contribution History */}
                      <div className="cr80-flip-face cr80-flip-back w-[1028px] h-full min-h-[648px] flex flex-col justify-between bg-[#FAF7EC] text-slate-900 rounded-xl overflow-hidden border-[2.5px] border-[#071B3D] ring-1 ring-inset ring-[#D4AF37]/75 shadow-xl select-none">
                        <div className="pointer-events-none absolute inset-[4px] rounded-[9px] border border-[#D4AF37]/45 z-30" aria-hidden="true" />

                        {/* Reverse Header */}
                        <div className="relative bg-gradient-to-br from-[#04112B] via-[#0A275C] to-[#133D82] text-white px-6 py-4 flex items-center justify-between gap-4 border-b-4 border-[#D4AF37] shrink-0">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-12 h-12 rounded-full bg-white border-2 border-[#FDE047] overflow-hidden shrink-0">
                              <img
                                src="/assets/aistudio/loog_6003b99d.jpg"
                                alt="Al-Furqaan Logo"
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#FACC15]">
                                {lang === 'om'
                                  ? 'SEENAA KAFFALTII MISEENSAA · FUULA DUUBAA'
                                  : 'CONTRIBUTION HISTORY · REVERSE SIDE'}
                              </div>
                              <div className="text-xl font-black text-white truncate">
                                {activeRow.memberName}
                              </div>
                              <div className="text-xs font-mono-tabular text-slate-200">
                                {activeRow.memberId} · Bara {selectedYear} E.C. ·{' '}
                                {formatETB(activeRow.monthlyPledgeETB)}/ji&apos;a
                              </div>
                            </div>
                          </div>

                          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#FACC15]/60 bg-[#04112B]/70 px-3.5 py-1.5 text-[11px] font-bold text-[#FEF08A] shrink-0">
                            <RotateCw className="w-3.5 h-3.5" />
                            <span>{lang === 'om' ? 'Cuqaasi Deebi’i' : 'Click to Flip Front'}</span>
                          </div>
                        </div>

                        {/* Reverse Body */}
                        <div className="relative flex-1 px-6 py-4 flex flex-col gap-3.5 overflow-hidden">
                          {memberAllContributions.some((c) => c.status === 'verified') && (
                            <div className="absolute bottom-2 right-6 z-0 pointer-events-none select-none">
                              <AlFurqaanStamp
                                size={90}
                                opacity={0.14}
                                tilted={true}
                              />
                            </div>
                          )}

                          {/* 3 Compact Summary Pills */}
                          <div className="relative z-10 grid grid-cols-3 gap-3">
                            <div className="rounded-lg border border-[#0A3161]/30 bg-white px-4 py-2.5 flex items-center justify-between">
                              <span className="text-[11px] font-bold text-slate-600">
                                {lang === 'om' ? 'Hirmaannaa Walii-galaa' : 'Total Contributed'}
                              </span>
                              <span className="text-base font-black font-mono-tabular text-emerald-700">
                                {formatETB(activeRow.totalContributedETB)}
                              </span>
                            </div>
                            <div className="rounded-lg border border-[#D4AF37]/60 bg-white px-4 py-2.5 flex items-center justify-between">
                              <span className="text-[11px] font-bold text-slate-600">
                                {lang === 'om' ? 'Baay’ina Nagahee' : 'Total Receipts'}
                              </span>
                              <span className="text-base font-black font-mono-tabular text-[#071B3D]">
                                {memberAllContributions.length}
                              </span>
                            </div>
                            <div className="rounded-lg border border-emerald-600/35 bg-white px-4 py-2.5 flex items-center justify-between">
                              <span className="text-[11px] font-bold text-slate-600">
                                {lang === 'om' ? 'Ji’oota Kaffalame' : 'Paid Months'}
                              </span>
                              <span className="text-base font-black font-mono-tabular text-emerald-700">
                                {activeCardModel.paidMonthsCount} / 12
                              </span>
                            </div>
                          </div>

                          {/* Contribution History Table Classified by HAALA KAFFALTII JI'AA Rule */}
                          <div className="relative z-10 flex-1 rounded-xl border-[1.6px] border-[#071B3D] bg-white overflow-hidden flex flex-col">
                            <div className="bg-gradient-to-r from-[#084A29] via-[#0B5E34] to-[#0F7643] px-4 py-1.5 flex items-center justify-between text-[11px] font-extrabold text-white">
                              <span className="flex items-center gap-2">
                                <Receipt className="w-3.5 h-3.5 text-[#FACC15]" />
                                <span>
                                  {lang === 'om'
                                    ? 'TARREEFFAMA KAFFALTIIWWAN DHIYOO'
                                    : 'RECENT CONTRIBUTION TRANSACTIONS'}
                                </span>
                              </span>
                              <span className="font-mono-tabular text-[#FEF08A]">
                                {memberAllContributions.length > 7
                                  ? `${lang === 'om' ? 'Agarsiifame' : 'Showing'} 7 / ${memberAllContributions.length}`
                                  : `${memberAllContributions.length} ${lang === 'om' ? 'galmee' : 'records'}`}
                              </span>
                            </div>

                            {reverseCardContributions.length === 0 ? (
                              <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-slate-500">
                                <Receipt className="w-7 h-7 text-slate-300 mb-1.5" />
                                <div className="text-xs font-bold text-slate-700">
                                  {lang === 'om'
                                    ? 'Kaffaltiin galmaa’e hin jiru.'
                                    : 'No contribution receipts recorded yet.'}
                                </div>
                              </div>
                            ) : (
                              <table className="w-full text-left border-collapse text-[11.2px]">
                                <thead className="bg-[#EBF3FA] border-b border-slate-300 text-[9.8px] font-extrabold uppercase tracking-wider text-[#071B3D]">
                                  <tr>
                                    <th className="py-1.5 px-3">{lang === 'om' ? 'Guyyaa (E.C.)' : 'Date (E.C.)'}</th>
                                    <th className="py-1.5 px-3">{lang === 'om' ? 'Ji’a Fi Bara' : 'Period'}</th>
                                    <th className="py-1.5 px-3">{lang === 'om' ? 'Lakk. Nagahee' : 'Receipt #'}</th>
                                    <th className="py-1.5 px-3">{lang === 'om' ? 'Haala Kaffaltii Ji’aa' : 'Monthly Rule Status'}</th>
                                    <th className="py-1.5 px-3 text-center">{lang === 'om' ? 'Mirkana' : 'Verify'}</th>
                                    <th className="py-1.5 px-3 text-right">{lang === 'om' ? 'Hanga (ETB)' : 'Amount'}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                  {reverseCardContributions.map((c, idx) => {
                                    const matchedCell =
                                      c.ethiopianYear === selectedYear
                                        ? activeCardModel.monthCells.find((mcItem) => mcItem.month === c.ethiopianMonth)
                                        : undefined;
                                    const ruleStatus: MonthCardVisualStatus = matchedCell
                                      ? matchedCell.status
                                      : c.amountETB > 0 && activeRow.monthlyPledgeETB > 0 && c.amountETB < activeRow.monthlyPledgeETB
                                        ? 'partial'
                                        : 'paid';
                                    const ruleText = matchedCell
                                      ? matchedCell.oromoStatusText
                                      : ruleStatus === 'partial'
                                        ? 'GAR-TOKKOO'
                                        : 'KAFFALAME';
                                    const ruleTextTone =
                                      ruleStatus === 'paid'
                                        ? 'text-emerald-900'
                                        : ruleStatus === 'partial'
                                          ? 'text-amber-900'
                                          : ruleStatus === 'unpaid_due'
                                            ? 'text-rose-900'
                                            : 'text-blue-900';

                                    const isKaffalame =
                                      ruleStatus === 'paid' ||
                                      ruleText.toUpperCase().includes('KAFFALAME');
                                    const isMirkanaVerified =
                                      c.status === 'verified' || isKaffalame;

                                    return (
                                      <tr
                                        key={c.id}
                                        className={idx % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFC]'}
                                      >
                                        <td className="py-2 px-3 font-mono-tabular font-semibold text-slate-700 whitespace-nowrap">
                                          {formatEthiopianDate(c.paymentDate || c.createdAt || '')}
                                        </td>
                                        <td className="py-2 px-3 font-bold text-[#071B3D] whitespace-nowrap">
                                          {c.ethiopianMonth} {c.ethiopianYear}
                                        </td>
                                        <td className="py-2 px-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                                          {c.receiptNumber}
                                        </td>
                                        <td className="py-2 px-3 whitespace-nowrap">
                                          <span className={`inline-flex items-center gap-1.5 font-extrabold text-[10.5px] ${ruleTextTone}`}>
                                            <MonthStatusBadgeIcon status={ruleStatus} size={13} />
                                            <span>{ruleText}</span>
                                          </span>
                                        </td>
                                        <td className="py-2 px-3 text-center whitespace-nowrap">
                                          <span
                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase ${
                                              isMirkanaVerified
                                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                                            }`}
                                          >
                                            {isMirkanaVerified
                                              ? lang === 'om'
                                                ? 'MIRKANAA’E'
                                                : 'VERIFIED'
                                              : lang === 'om'
                                                ? 'EEGAA JIRA'
                                                : 'PENDING'}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-mono-tabular font-black text-emerald-800 whitespace-nowrap">
                                          {formatETB(c.amountETB)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </div>

                        {/* Reverse Footer with Compact Verification QR */}
                        <div className="bg-gradient-to-r from-[#061738] via-[#0B285B] to-[#061738] border-t-4 border-[#D4AF37] text-white px-6 py-2.5 flex items-center justify-between gap-4 shrink-0">
                          <div className="text-[11px] leading-snug">
                            <div className="font-extrabold text-[#FACC15]">
                              {centerName} · Chiro, Baha Oromiyaa
                            </div>
                            <div className="font-mono-tabular text-slate-200 text-[10.5px]">
                              {verificationMeta
                                ? `Integrity Digest: ${verificationMeta.payload.checksum} · Scan QR for live verification`
                                : '+251991272425 / +251935097339'}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowQrModal(true);
                              }}
                              className="inline-flex items-center gap-2 rounded-lg border border-[#D4AF37] bg-white px-2.5 py-1 text-[#071B3D] text-[10.5px] font-extrabold hover:bg-[#FAF7EC] cursor-pointer"
                            >
                              {qrDataUrl ? (
                                <img
                                  src={qrDataUrl}
                                  alt="Verification QR"
                                  className="w-8 h-8 object-contain"
                                  style={{ imageRendering: 'crisp-edges' }}
                                />
                              ) : (
                                <QrCode className="w-5 h-5" />
                              )}
                              <span>{lang === 'om' ? 'QR Guddisi / Buusi' : 'QR Utility'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Subtle Interactive Flip Hint */}
                <button
                  type="button"
                  onClick={() => setIsCardFlipped((prev) => !prev)}
                  className="no-print inline-flex items-center gap-1.5 rounded-full border border-slate-300/80 dark:border-[#1E293B] bg-white/90 dark:bg-[#0F172A] px-3.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-[#C6A15B] hover:text-[#071B3D] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                >
                  <RotateCw className={`w-3 h-3 transition-transform duration-300 ${isCardFlipped ? 'rotate-180' : ''}`} />
                  <span>
                    {isCardFlipped
                      ? lang === 'om'
                        ? 'Fuula duraatti deebi’uuf kaardii irratti cuqaasi'
                        : 'Click the card to flip back to front summary'
                      : lang === 'om'
                        ? 'Seenaa kaffaltii ilaaluuf kaardii irratti cuqaasi'
                        : 'Click the card to flip and view contribution history'}
                  </span>
                </button>
              </div>

              {/* Separate Generators & WhatsApp / SMS Text Dispatchers */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#203B5B] dark:text-[#C6A15B] shrink-0" />
                    <span>{sl.sectionTitle}</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {sl.sectionSubtitle}
                  </p>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {/* Link 1: Independent Liinkii Gabaasa ID */}
                  <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#0B1F3A] dark:text-[#E7D5AC] flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{sl.idReportTitle}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {sl.idReportDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleGenerateIdLink}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3 h-3 text-[#FACC15]" />
                        <span>{sl.generateIdLinkBtn}</span>
                      </button>
                    </div>

                    <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {activeRow.memberName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeRow.memberId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedYear} E.C.</span>
                      {verificationMeta?.payload.checksum && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                            {verificationMeta.payload.checksum}
                          </span>
                        </>
                      )}
                    </div>



                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {lang === 'om' ? 'Bilbila WhatsApp Miseensaa' : 'Member WhatsApp Phone'}
                        </label>
                        <input
                          type="tel"
                          value={idWhatsappPhone}
                          onChange={(e) => setIdWhatsappPhone(e.target.value)}
                          placeholder={sl.recipientPhonePlaceholder}
                          className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {lang === 'om' ? 'Bilbila SMS Miseensaa' : 'Member SMS Phone'}
                        </label>
                        <input
                          type="tel"
                          value={idSmsPhone}
                          onChange={(e) => setIdSmsPhone(e.target.value)}
                          placeholder={sl.recipientPhonePlaceholder}
                          className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {sl.messagePreviewLabel}
                      </label>
                      <textarea
                        rows={3}
                        value={idShareMessage}
                        onChange={(e) => setIdCustomMessage(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#294A70]"
                      />
                    </div>

                    {verificationMeta && (
                      <LinkVisualPreviewCard
                        kind="id_report"
                        url={verificationMeta.url}
                        lang={lang}
                        shareText={idShareMessage}
                        customTitle={`${activeShareBundle?.memberName || activeRow?.memberName || 'Al-Furqaan'} · ${lang === 'om' ? 'Gabaasa Miseensaa' : 'ID Report Card'}`}
                        openUrl={verificationMeta.url}
                        onOpen={
                          onOpenVerification
                            ? () => onOpenVerification(verificationMeta.token)
                            : undefined
                        }
                        openLabel={sl.openLinkBtn}
                        compact
                      />
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <a
                        href={idShareUrls.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{sl.sendWhatsappBtn}</span>
                      </a>
                      <a
                        href={idShareUrls.smsUrl}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#FACC15]" />
                        <span>{sl.sendSmsBtn}</span>
                      </a>
                      <a
                        href={idShareUrls.telegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sl.sendTelegramBtn}</span>
                      </a>
                    </div>
                  </div>

                  {/* Link 2: Liinkii Galmee Miseensa Haaraa */}
                  <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#0B5E34] dark:text-emerald-400 flex items-center gap-1.5">
                          <UserPlus className="w-4 h-4 shrink-0" />
                          <span>{sl.regLinkTitle}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {sl.regLinkDesc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleGenerateRegistrationLink}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B5E34] hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3 text-[#FACC15]" />
                        <span>{sl.generateRegLinkBtn}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {sl.defaultPledgeOpt}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={50}
                          value={regDefaultPledge}
                          onChange={(e) => {
                            setRegDefaultPledge(e.target.value);
                            setRegCustomMessage('');
                          }}
                          className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {sl.recipientPhoneLabel}
                        </label>
                        <input
                          type="tel"
                          value={regRecipientPhone}
                          onChange={(e) => setRegRecipientPhone(e.target.value)}
                          placeholder={sl.recipientPhonePlaceholder}
                          className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {lang === 'om'
                          ? 'Telegram Bot (Auto @username Login · Dirqama Miti)'
                          : 'Telegram Bot (@botname for Auto @username Login · Optional)'}
                      </label>
                      <input
                        type="text"
                        value={regBotUsername}
                        onChange={(e) => {
                          setRegBotUsername(e.target.value);
                          saveConfiguredTelegramBotUsername(e.target.value);
                        }}
                        placeholder="@AlFurqaanBot"
                        className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {sl.messagePreviewLabel}
                      </label>
                      <textarea
                        rows={3}
                        value={regShareMessage}
                        onChange={(e) => setRegCustomMessage(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <LinkVisualPreviewCard
                      kind="register"
                      url={registrationUrl}
                      lang={lang}
                      shareText={regShareMessage}
                      openUrl={registrationUrl}
                      openLabel={sl.openLinkBtn}
                      hideBanner
                    />

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <a
                        href={regShareUrls.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{sl.sendWhatsappBtn}</span>
                      </a>
                      <a
                        href={regShareUrls.smsUrl}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#FACC15]" />
                        <span>{sl.sendSmsBtn}</span>
                      </a>
                      <a
                        href={regShareUrls.telegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sl.sendTelegramBtn}</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Flat Contact & Recent Contributions Summary (No Card Flip) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100 dark:border-[#1E293B] flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <Phone className="w-3.5 h-3.5 text-[#203B5B] dark:text-[#C6A15B]" />
                    <span>{lang === 'om' ? 'Odeeffannoo Qunnamtii Miseensaa' : 'Member Contact Details'}</span>
                  </div>
                  <div className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {lang === 'om' ? 'Bilbila 1ffaa' : 'Primary Phone'}
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                        {activeRow.member.phoneNumber || '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {lang === 'om' ? 'Bilbila 2ffaa' : 'Alt. Phone'}
                      </span>
                      <span className="font-mono-tabular text-slate-700 dark:text-slate-300">
                        {activeRow.member.altPhoneNumber || '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Mail className="w-3 h-3" />
                        <span>{lang === 'om' ? 'Imeelii' : 'Email'}</span>
                      </span>
                      <span className="text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                        {activeRow.member.email || activeRow.member.memberAccountEmail || '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        {lang === 'om' ? 'Teessoo / Aanaa' : 'Location'}
                      </span>
                      <span className="text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                        {[activeRow.member.city, activeRow.member.kebele].filter(Boolean).join(', ') || 'Ciroo'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-100 dark:border-[#1E293B] flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white">
                    <span className="flex items-center gap-2">
                      <Receipt className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{lang === 'om' ? 'Kaffaltiiwwan Dhiyoo' : 'Recent Contributions'}</span>
                    </span>
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {recentMemberContributions.length}
                    </span>
                  </div>
                  {recentMemberContributions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'om' ? 'Kaffaltiin dhiyoo galmaa’e hin jiru.' : 'No recent contributions recorded yet.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                      {recentMemberContributions.map((c) => (
                        <div key={c.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {c.ethiopianMonth} {c.ethiopianYear} E.C.
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                              {c.receiptNumber} · {t.paymentMethods[c.paymentMethod] || c.paymentMethod}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                            {formatETB(c.amountETB)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-12 text-center space-y-2">
              <IdCard className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-semibold text-slate-800 dark:text-white">
                {t.memberReport.noDataTitle}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.memberReport.noDataHint}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* QR Code Generation & Verification Utility Modal */}
      {showQrModal && activeRow && verificationMeta && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#D4AF37]/60 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#071B3D] text-white px-5 py-3.5 flex items-center justify-between gap-3 border-b-2 border-[#D4AF37]">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#FACC15] tracking-wide">
                  {activeRow.memberId} · Bara {selectedYear} E.C. · {verificationMeta.payload.checksum}
                </div>
                <div className="text-sm font-extrabold truncate">
                  {lang === 'om'
                    ? `QR Koodii Mirkaneessaa — ${activeRow.memberName}`
                    : `QR Verification Utility — ${activeRow.memberName}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close QR Modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col items-center text-center space-y-4">
              <div className="rounded-xl border-2 border-[#D4AF37] bg-white p-3 shadow-xs">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`Large Verification QR for ${activeRow.memberId}`}
                    className="w-[232px] h-[232px] object-contain"
                    style={{ imageRendering: 'crisp-edges' }}
                  />
                ) : (
                  <div className="w-[232px] h-[232px] bg-slate-100 flex items-center justify-center">
                    <QrCode className="w-12 h-12 text-slate-400" />
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'om'
                  ? 'Kaameeraa bilbila keessaniitiin QR koodii kana iskaan godhuun gabaasa deeggarsaa mirkaneessaa, ykn akka PNG / SVG / Poster buufadhaa.'
                  : 'Scan with any phone camera for instant mobile verification, or export as PNG, vector SVG, or a printable scan poster.'}
              </p>

              {/* Size & Error Correction Options */}
              <div className="w-full grid grid-cols-2 gap-2.5 text-left">
                <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-2.5 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {lang === 'om' ? 'Qulqullina PNG' : 'PNG Resolution'}
                  </div>
                  <div className="flex items-center gap-1">
                    {([256, 512, 1024] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setQrDownloadSize(sz)}
                        className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold font-mono-tabular transition-colors cursor-pointer ${
                          qrDownloadSize === sz
                            ? 'bg-[#071B3D] text-[#FACC15]'
                            : 'bg-white dark:bg-[#0F172A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B]'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-2.5 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {lang === 'om' ? 'Error Correction' : 'Error Correction'}
                  </div>
                  <div className="flex items-center gap-1">
                    {(['L', 'M', 'Q', 'H'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setQrErrorLevel(lvl)}
                        className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold font-mono-tabular transition-colors cursor-pointer ${
                          qrErrorLevel === lvl
                            ? 'bg-[#071B3D] text-[#FACC15]'
                            : 'bg-white dark:bg-[#0F172A] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#1E293B]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Export Buttons */}
              <div className="w-full grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={qrBusyFormat !== null}
                  onClick={() => void handleDownloadQrFile('png')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#071B3D] hover:bg-[#123978] px-2.5 py-2 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#FACC15]" />
                  <span>{qrBusyFormat === 'png' ? '...' : 'PNG'}</span>
                </button>
                <button
                  type="button"
                  disabled={qrBusyFormat !== null}
                  onClick={() => void handleDownloadQrFile('svg')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-2 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{qrBusyFormat === 'svg' ? '...' : 'SVG'}</span>
                </button>
                <button
                  type="button"
                  disabled={qrBusyFormat !== null}
                  onClick={() => void handleDownloadQrFile('poster')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#C6A15B] bg-[#C6A15B]/15 hover:bg-[#C6A15B]/25 px-2.5 py-2 text-[11px] font-bold text-[#14243A] dark:text-[#FACC15] disabled:opacity-50 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{qrBusyFormat === 'poster' ? '...' : 'Poster'}</span>
                </button>
              </div>

              {/* Secondary Utility Actions */}
              <div className="w-full flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-[#1E293B]">
                <button
                  type="button"
                  onClick={handleCopyIdLink}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedIdLink ? sl.copiedBtn : sl.copyLinkBtn}</span>
                </button>
                {onOpenVerification && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowQrModal(false);
                      onOpenVerification(verificationMeta.token);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'Bani' : 'Verify'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowQrModal(false);
                    setShowInlineScanner(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D4AF37]/60 bg-[#FAF7EC] dark:bg-[#1E293B] px-3 py-2 text-xs font-semibold text-[#071B3D] dark:text-[#FACC15] cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Iskaani' : 'Scan'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Batch Member ID Report Links Dispatch Queue (Unmerged from CR80 PNG Cards) */}
      {showBatchDispatchModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowBatchDispatchModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] rounded-2xl border border-[#D4AF37]/60 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#071B3D] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#D4AF37]">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#FACC15] tracking-wide">
                  {selectedYear} E.C. · {batchShareEntries.length}{' '}
                  {lang === 'om' ? 'Miseensota' : 'Members'}
                </div>
                <div className="text-sm font-extrabold truncate">
                  {lang === 'om'
                    ? 'Liinkii Gabaasa Miseensotaa (WhatsApp Fi SMS Bilbila Miseensaatiin)'
                    : 'Member ID Report Links (Direct Member WhatsApp, SMS & Telegram)'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={batchShareEntries.length === 0}
                  onClick={() => void handleCopyAllBatchBundles()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                >
                  {copiedBatchAll ? <Check className="w-3.5 h-3.5 text-[#FACC15]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedBatchAll
                      ? sl.copiedBtn
                      : lang === 'om'
                        ? 'Liinkii Hunda Copy'
                        : 'Copy All Links'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBatchDispatchModal(false)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                  aria-label="Close Batch Dispatch Modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-3">
              {batchShareEntries.map(({ row, bundle }) => {
                const smsPhone = row.phoneNumber || row.member.altPhoneNumber || '';
                const waPhone = row.member.whatsappPhone || row.phoneNumber || '';
                return (
                  <div
                    key={row.member.id}
                    className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {row.memberName}
                        </span>
                        <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                          {row.memberId}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
                        {smsPhone && (
                          <span>
                            SMS: <strong>{smsPhone}</strong>
                          </span>
                        )}
                        {waPhone && (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            WA: <strong>{waPhone}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={bundle.verificationUrl}
                        aria-label={`${row.memberName} ID Report Link`}
                        className="flex-1 min-w-[220px] rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-mono-tabular text-slate-700 dark:text-slate-300"
                      />
                      {onOpenVerification && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowBatchDispatchModal(false);
                            onOpenVerification(bundle.verificationToken);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{sl.openLinkBtn}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={bundle.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>WhatsApp</span>
                      </a>
                      <a
                        href={bundle.smsUrl}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-2.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap"
                      >
                        <MessageSquare className="w-3 h-3 text-[#FACC15]" />
                        <span>SMS</span>
                      </a>
                      <a
                        href={bundle.telegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-600 hover:bg-sky-700 px-2.5 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        <span>Telegram</span>
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <QrBadgeScannerModal
        isOpen={showScannerModal}
        lang={lang}
        onClose={() => setShowScannerModal(false)}
        onScannedToken={(scannedToken) => {
          setShowScannerModal(false);
          if (onOpenVerification) {
            onOpenVerification(scannedToken);
          }
        }}
      />

      <IdCardPrintPreviewModal
        isOpen={showPrintPreviewModal}
        onClose={() => setShowPrintPreviewModal(false)}
        cardRef={cardSheetRef}
        row={activeRow}
        centerSettings={centerSettings}
        ethiopianYear={selectedYear}
        nowEth={currentEth}
        lang={lang}
        onDownloadPdf={handleDownloadPdf}
        busyPdf={busyAction === 'pdf'}
      />

      <Cr80CardPdfModal
        isOpen={showCr80PdfModal}
        onClose={() => setShowCr80PdfModal(false)}
        activeRow={activeRow}
        batchRows={batchTargetRows}
        initialScope={cr80PdfInitialScope}
        contributions={contributions}
        centerSettings={centerSettings}
        ethiopianYear={selectedYear}
        nowEth={currentEth}
        lang={lang}
        issuedDateIso={idIssuedDateIso}
        onExported={(fileName) => {
          setActionNotice(`${mc.pdfSavedNotice} (${fileName})`);
        }}
      />
    </div>
  );
};
