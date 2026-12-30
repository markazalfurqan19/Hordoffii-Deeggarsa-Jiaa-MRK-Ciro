import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BellRing,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileStack,
  FileText,
  Image as ImageIcon,
  Landmark,
  Mail,
  MessageCircle,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppNotification,
  BulkReminderChannelMode,
  BulkReminderConfig,
  CenterSetting,
  Contribution,
  ContributionStatus,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  NotificationChannel,
  PaymentMethod,
  PledgeHistoryEntry,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  buildCurrentMonthPendingReminders,
  buildGracePeriodBulkReminders,
  buildMemberNotificationDispatchTargets,
  buildTelegramDispatchUrl,
  buildWhatsAppDispatchUrl,
  formatMemberReceiptShareMessage,
  getDefaultBulkReminderTemplate,
} from '../utils/financeEngine';
import { prepareChannelPngShare } from '../utils/notificationImageUtils';
import {
  DesktopAlertsConfig,
  DesktopNotificationPermissionState,
} from '../utils/desktopNotifications';
import {
  downloadContributionsCSV,
  downloadLedgerReportPDF,
  downloadReceiptPDF,
} from '../utils/pdfGenerator';
import { canTriggerHaptic, triggerHapticFeedback } from '../utils/haptics';
import { PrintReceiptModal } from './PrintReceiptModal';
import { ProofPreviewModal } from './ProofPreviewModal';
import { GmailReceiptModal } from './GmailReceiptModal';
import { PaymentDateHeatmap } from './PaymentDateHeatmap';
import { ReceiptQrScannerModal } from './ReceiptQrScannerModal';
import { ParsedPaymentReceiptQr } from '../utils/paymentLink';

interface ContributionsViewProps {
  contributions: Contribution[];
  members: Member[];
  pledges?: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  notifications?: AppNotification[];
  centerSettings: CenterSetting;
  loading: boolean;
  isAdmin: boolean;
  canVerify?: boolean;
  canWrite?: boolean;
  canDelete?: boolean;
  desktopAlertsConfig?: DesktopAlertsConfig;
  notificationPermission?: DesktopNotificationPermissionState;
  onRequestDesktopPermission?: () => Promise<DesktopNotificationPermissionState>;
  lang: Language;
  onAddContribution: () => void;
  onEditContribution: (c: Contribution) => void;
  onQuickVerify: (c: Contribution) => Promise<void>;
  onVerifyAllPending?: () => Promise<number>;
  onVoidContribution?: (c: Contribution, reason: string) => Promise<void>;
  onDeleteContribution: (c: Contribution) => Promise<void>;
  onSetAllBankTransfer?: () => Promise<{ contributionsUpdated: number; pledgesUpdated: number }>;
  onCreateNotifications?: (
    items: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[]
  ) => Promise<number>;
  onOpenNotifications?: () => void;
  globalSearch?: string;
  initialStatusFilter?: 'all' | ContributionStatus;
}

interface ActionMenuState {
  id: string;
  top: number;
  right: number;
  openUp: boolean;
}

const SEND_MODE_STORAGE_KEY = 'alfurqaan_beeksisaa_send_mode';

export const ContributionsView: React.FC<ContributionsViewProps> = ({
  contributions,
  members,
  pledges = [],
  pledgeHistory = [],
  obligations = [],
  notifications = [],
  centerSettings,
  loading,
  isAdmin,
  canVerify = isAdmin,
  canWrite = true,
  canDelete = isAdmin,
  desktopAlertsConfig,
  notificationPermission = 'unsupported',
  onRequestDesktopPermission,
  lang,
  onAddContribution,
  onEditContribution,
  onQuickVerify,
  onVerifyAllPending,
  onVoidContribution,
  onDeleteContribution,
  onSetAllBankTransfer,
  onCreateNotifications,
  onOpenNotifications,
  globalSearch,
  initialStatusFilter,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (globalSearch !== undefined) {
      setSearch(globalSearch);
    }
  }, [globalSearch]);
  const [monthFilter, setMonthFilter] = useState('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ContributionStatus>(
    initialStatusFilter ?? 'all'
  );
  useEffect(() => {
    if (initialStatusFilter !== undefined) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [voidingTarget, setVoidingTarget] = useState<Contribution | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [confirmBankMigration, setConfirmBankMigration] = useState(false);
  const [migratingBankTransfer, setMigratingBankTransfer] = useState(false);
  const [bankMigrationNotice, setBankMigrationNotice] = useState<string | null>(null);
  const [confirmBatchVerify, setConfirmBatchVerify] = useState(false);
  const [verifyingBatch, setVerifyingBatch] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [csvExportNotice, setCsvExportNotice] = useState<string | null>(null);
  const [reminderChannel, setReminderChannel] = useState<NotificationChannel>('whatsapp');
  const [generatingReminders, setGeneratingReminders] = useState(false);
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [showUnpaidPreview, setShowUnpaidPreview] = useState(false);
  const [beeksisaaSendMode, setBeeksisaaSendMode] = useState<'text' | 'png'>(() => {
    if (typeof window === 'undefined') return 'text';
    return window.localStorage.getItem(SEND_MODE_STORAGE_KEY) === 'png' ? 'png' : 'text';
  });
  const [pngSendingKey, setPngSendingKey] = useState<string | null>(null);
  const [pngShareFallback, setPngShareFallback] = useState<{
    scope: 'pending' | 'bulk';
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);

  const [bulkConfig, setBulkConfig] = useState<BulkReminderConfig>(() => {
    const fallback: BulkReminderConfig = {
      gracePeriodDay: 20,
      autoTriggerEnabled: true,
      channelMode: 'whatsapp',
      templateText: getDefaultBulkReminderTemplate(lang),
    };
    if (typeof window === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem('alfurqaan_bulk_reminder_config_v3');
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<BulkReminderConfig>;
      return {
        gracePeriodDay: Math.min(30, Math.max(1, Number(parsed.gracePeriodDay) || 20)),
        autoTriggerEnabled: parsed.autoTriggerEnabled !== false,
        channelMode:
          parsed.channelMode === 'sms' || parsed.channelMode === 'both'
            ? parsed.channelMode
            : 'whatsapp',
        templateText:
          typeof parsed.templateText === 'string' && parsed.templateText.trim()
            ? parsed.templateText
            : fallback.templateText,
      };
    } catch {
      return fallback;
    }
  });
  const [showBulkQueuePreview, setShowBulkQueuePreview] = useState(false);
  const [bulkSending, setBulkSending] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkAutoNotice, setBulkAutoNotice] = useState<string | null>(null);
  const autoTriggerKeyRef = useRef<string>('');

  const [openMenu, setOpenMenu] = useState<ActionMenuState | null>(null);
  const [printContribution, setPrintContribution] = useState<Contribution | null>(null);
  const [proofPreview, setProofPreview] = useState<Contribution | null>(null);
  const [gmailContribution, setGmailContribution] = useState<Contribution | null>(null);
  const [receiptQrOpen, setReceiptQrOpen] = useState(false);
  const [scannedReceiptResult, setScannedReceiptResult] =
    useState<ParsedPaymentReceiptQr | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('alfurqaan_bulk_reminder_config_v3', JSON.stringify(bulkConfig));
    } catch {
      // ignore storage quota failures
    }
  }, [bulkConfig]);

  useEffect(() => {
    if (!openMenu) return;

    const handleOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-row-menu-trigger="true"]')) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setOpenMenu(null);
        setConfirmDeleteId(null);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setConfirmDeleteId(null);
      }
    };

    const handleScroll = () => {
      setOpenMenu(null);
      setConfirmDeleteId(null);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [openMenu]);

  const memberEmailMap = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => {
      if (m.email) {
        map.set(m.memberId, m.email);
      }
    });
    return map;
  }, [members]);

  const memberByCode = useMemo(() => {
    const map = new Map<string, Member>();
    members.forEach((m) => map.set(m.memberId, m));
    return map;
  }, [members]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    contributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [contributions, currentEth.year]);

  const kpiSummary = useMemo(() => {
    const nonVoided = contributions.filter((c) => c.status !== 'voided');
    const totalAmount = nonVoided.reduce((sum, c) => sum + c.amountETB, 0);
    const completedItems = contributions.filter(
      (c) => c.status === 'completed' || c.status === 'verified'
    );
    const completedAmount = completedItems.reduce((sum, c) => sum + c.amountETB, 0);
    const pendingItems = contributions.filter((c) => c.status === 'pending');
    const pendingAmount = pendingItems.reduce((sum, c) => sum + c.amountETB, 0);

    return {
      totalAmount,
      totalRecords: contributions.length,
      completedAmount,
      completedCount: completedItems.length,
      pendingCount: pendingItems.length,
      pendingAmount,
      pendingIds: pendingItems.map((c) => c.id),
    };
  }, [contributions]);

  const seenPendingIdsRef = useRef<Set<string> | null>(null);
  const prevPendingCountRef = useRef<number>(kpiSummary.pendingCount);
  const [newlyArrivedPendingIds, setNewlyArrivedPendingIds] = useState<Set<string>>(() => new Set());
  const [pendingPopSeq, setPendingPopSeq] = useState(0);
  const [pendingBannerPulseActive, setPendingBannerPulseActive] = useState(false);

  useEffect(() => {
    if (seenPendingIdsRef.current === null) {
      seenPendingIdsRef.current = new Set(kpiSummary.pendingIds);
      prevPendingCountRef.current = kpiSummary.pendingCount;
      return;
    }

    const arrived: string[] = [];
    for (const id of kpiSummary.pendingIds) {
      if (!seenPendingIdsRef.current.has(id)) {
        arrived.push(id);
        seenPendingIdsRef.current.add(id);
      }
    }

    // Keep seen set synced if pending items were verified/removed
    const currentSet = new Set(kpiSummary.pendingIds);
    for (const id of Array.from(seenPendingIdsRef.current)) {
      if (!currentSet.has(id)) {
        seenPendingIdsRef.current.delete(id);
      }
    }

    if (arrived.length > 0 || kpiSummary.pendingCount > prevPendingCountRef.current) {
      setPendingPopSeq((seq) => seq + 1);
      setPendingBannerPulseActive(true);
      if (arrived.length > 0) {
        setNewlyArrivedPendingIds((prev) => {
          const next = new Set(prev);
          arrived.forEach((id) => next.add(id));
          return next;
        });
      }
      const timer = window.setTimeout(() => {
        setPendingBannerPulseActive(false);
        if (arrived.length > 0) {
          setNewlyArrivedPendingIds((prev) => {
            const next = new Set(prev);
            arrived.forEach((id) => next.delete(id));
            return next;
          });
        }
      }, 4500);
      prevPendingCountRef.current = kpiSummary.pendingCount;
      return () => window.clearTimeout(timer);
    }

    prevPendingCountRef.current = kpiSummary.pendingCount;
  }, [kpiSummary.pendingCount, kpiSummary.pendingIds]);

  const prevStatusByIdRef = useRef<Map<string, Contribution['status']> | null>(null);
  const statusUpdateSeqRef = useRef(0);
  const lastVerifyHapticAtRef = useRef<number>(0);
  const [statusUpdates, setStatusUpdates] = useState<
    Record<string, { seq: number; status: Contribution['status'] }>
  >({});

  useEffect(() => {
    const nextMap = new Map<string, Contribution['status']>();
    for (const c of contributions) {
      nextMap.set(c.id, c.status);
    }

    if (prevStatusByIdRef.current === null) {
      prevStatusByIdRef.current = nextMap;
      return;
    }

    const changed: Array<{ id: string; status: Contribution['status'] }> = [];
    for (const c of contributions) {
      const prevStatus = prevStatusByIdRef.current.get(c.id);
      if (prevStatus !== undefined && prevStatus !== c.status) {
        changed.push({ id: c.id, status: c.status });
      }
    }

    prevStatusByIdRef.current = nextMap;

    if (changed.length === 0) return;

    statusUpdateSeqRef.current += 1;
    const seq = statusUpdateSeqRef.current;

    setStatusUpdates((prev) => {
      const next = { ...prev };
      for (const item of changed) {
        next[item.id] = { seq, status: item.status };
      }
      return next;
    });

    const now = Date.now();
    const hasVerifiedTransition = changed.some(
      (item) => item.status === 'verified' || item.status === 'completed'
    );
    if (hasVerifiedTransition && canTriggerHaptic(lastVerifyHapticAtRef.current, now)) {
      lastVerifyHapticAtRef.current = now;
      triggerHapticFeedback(changed.length > 1 ? 'batch_verify' : 'verify');
    }

    const timer = window.setTimeout(() => {
      setStatusUpdates((prev) => {
        let mutated = false;
        const next = { ...prev };
        for (const item of changed) {
          if (next[item.id]?.seq === seq) {
            delete next[item.id];
            mutated = true;
          }
        }
        return mutated ? next : prev;
      });
    }, 2600);

    return () => window.clearTimeout(timer);
  }, [contributions]);

  const nonBankTransferCount = useMemo(
    () => contributions.filter((c) => c.paymentMethod !== 'bank_transfer').length,
    [contributions]
  );

  const handleConfirmBankTransferAll = async () => {
    if (!onSetAllBankTransfer || migratingBankTransfer) return;
    setMigratingBankTransfer(true);
    try {
      const res = await onSetAllBankTransfer();
      setConfirmBankMigration(false);
      setBankMigrationNotice(
        lang === 'om'
          ? `Galmeen kaffaltii ${res.contributionsUpdated} fi waadaa ${res.pledgesUpdated} gara "Bank Transfer" jijjiirameera.`
          : `Updated ${res.contributionsUpdated} payment(s) and ${res.pledgesUpdated} pledge(s) to Bank Transfer.`
      );
    } finally {
      setMigratingBankTransfer(false);
    }
  };

  const handleConfirmVerifyAllPending = async () => {
    if (!onVerifyAllPending || verifyingBatch) return;
    triggerHapticFeedback('tap');
    setVerifyingBatch(true);
    try {
      const count = await onVerifyAllPending();
      if (count > 0) {
        lastVerifyHapticAtRef.current = Date.now();
        triggerHapticFeedback('batch_verify');
      }
      setConfirmBatchVerify(false);
      setVerifyNotice(
        lang === 'om'
          ? `Kaffaltiiwwan hin mirkanaa'in ${count} mirkanaa'anii lakkoofsi nagahee haaraan (ALF-REC-...) isaaniif qophaa'eera.`
          : `Verified ${count} pending payment(s) and generated new official receipt numbers.`
      );
    } finally {
      setVerifyingBatch(false);
    }
  };

  const handleSingleQuickVerify = async (c: Contribution) => {
    if (verifyingId) return;
    triggerHapticFeedback('tap');
    setVerifyingId(c.id);
    try {
      await onQuickVerify(c);
      lastVerifyHapticAtRef.current = Date.now();
      triggerHapticFeedback('verify');
    } finally {
      setVerifyingId(null);
    }
  };

  const scannedMatchedContribution = useMemo(() => {
    if (!scannedReceiptResult?.referenceId) return null;
    const normRef = scannedReceiptResult.referenceId.trim().toUpperCase();
    return (
      contributions.find(
        (c) =>
          (c.transactionReference || '').trim().toUpperCase() === normRef ||
          c.receiptNumber.trim().toUpperCase() === normRef
      ) || null
    );
  }, [scannedReceiptResult, contributions]);

  const handleReceiptQrParsed = (parsed: ParsedPaymentReceiptQr) => {
    setScannedReceiptResult(parsed);
    if (parsed.referenceId) {
      setStatusFilter('all');
      setMonthFilter('all');
      setYearFilter('all');
      setSearch(parsed.referenceId);
    }
  };

  const handleChangeBeeksisaaSendMode = (mode: 'text' | 'png') => {
    setBeeksisaaSendMode(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SEND_MODE_STORAGE_KEY, mode);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const handleSendPreviewChannelPng = async (params: {
    scope: 'pending' | 'bulk';
    key: string;
    channel: 'whatsapp' | 'telegram';
    member: Member;
    title: string;
    message: string;
    whatsappUrl: string;
    telegramUrl: string;
  }) => {
    if (pngSendingKey) return;
    setPngSendingKey(params.key);
    setPngShareFallback(null);
    try {
      const syntheticNotification: AppNotification = {
        id: params.key,
        recipientMemberId: params.member.memberId,
        recipientName: params.member.fullName,
        eventType: 'monthly_reminder',
        channel: params.channel,
        title: params.title,
        message: params.message,
        deliveryStatus: 'recorded',
        read: false,
        ethiopianMonth: currentEth.month,
        ethiopianYear: currentEth.year,
        createdBy: 'system',
        createdAt: new Date().toISOString(),
      };
      const res = await prepareChannelPngShare({
        channel: params.channel,
        notification: syntheticNotification,
        member: params.member,
        center: centerSettings,
        lang,
        whatsappUrl: params.whatsappUrl,
        telegramUrl: params.telegramUrl,
      });
      if (res.sharedNatively) {
        setPngShareFallback({
          scope: params.scope,
          text: t.notifications.idPngSharedNotice,
        });
      } else {
        setPngShareFallback({
          scope: params.scope,
          text:
            params.channel === 'whatsapp'
              ? t.notifications.pngPreparedWhatsapp
              : t.notifications.pngPreparedTelegram,
          actionUrl: res.fallbackUrl,
          actionLabel:
            params.channel === 'whatsapp'
              ? t.notifications.openWhatsappBtn
              : t.notifications.openTelegramBtn,
        });
      }
    } finally {
      setPngSendingKey(null);
    }
  };

  const currentMonthReminderPlan = useMemo(
    () =>
      buildCurrentMonthPendingReminders({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        notifications,
        ethiopianYear: currentEth.year,
        ethiopianMonth: currentEth.month,
        channel: reminderChannel,
        centerName: centerSettings.centerName || t.centerDefaultName,
        lang,
        paymentDay: bulkConfig.gracePeriodDay,
        nowEth: currentEth,
      }),
    [
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      notifications,
      currentEth,
      reminderChannel,
      centerSettings.centerName,
      t.centerDefaultName,
      lang,
      bulkConfig.gracePeriodDay,
    ]
  );

  const handleGeneratePendingReminders = async () => {
    if (!onCreateNotifications || generatingReminders) return;
    setGeneratingReminders(true);
    setReminderNotice(null);
    try {
      if (currentMonthReminderPlan.toCreate.length === 0) {
        setReminderNotice(
          lang === 'om'
            ? `Yaadachiisni haaraan hin jiru — miseensonni ji'a ${currentEth.month} ${currentEth.year} E.C. hin kaffalin hundi karaa ${reminderChannel} beeksisa argataniiru.`
            : `All unpaid members for ${currentEth.month} ${currentEth.year} E.C. already have pending reminder notifications queued for ${reminderChannel}.`
        );
        return;
      }
      const created = await onCreateNotifications(currentMonthReminderPlan.toCreate);
      setReminderNotice(
        lang === 'om'
          ? `Yaadachiisni kaffaltii hin raawwatamne ${created} (${currentEth.month} ${currentEth.year} E.C.) haftee maallaqaa isaaniitiin qophaa'eera.`
          : `Generated ${created} personalized reminder notification(s) for ${currentEth.month} ${currentEth.year} E.C. unpaid balances.`
      );
    } finally {
      setGeneratingReminders(false);
    }
  };

  const bulkReminderPlan = useMemo(
    () =>
      buildGracePeriodBulkReminders({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        notifications,
        ethiopianYear: currentEth.year,
        ethiopianMonth: currentEth.month,
        currentDay: currentEth.day,
        gracePeriodDay: bulkConfig.gracePeriodDay,
        channelMode: bulkConfig.channelMode,
        templateText: bulkConfig.templateText,
        centerName: centerSettings.centerName || t.centerDefaultName,
        lang,
        nowEth: currentEth,
      }),
    [
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      notifications,
      currentEth,
      bulkConfig.gracePeriodDay,
      bulkConfig.channelMode,
      bulkConfig.templateText,
      centerSettings.centerName,
      t.centerDefaultName,
      lang,
    ]
  );

  useEffect(() => {
    if (
      loading ||
      !canVerify ||
      !onCreateNotifications ||
      !bulkConfig.autoTriggerEnabled ||
      !bulkReminderPlan.isGracePeriodPassed ||
      bulkReminderPlan.toCreate.length === 0
    ) {
      return;
    }

    const triggerKey = `${currentEth.year}-${currentEth.month}-${bulkConfig.channelMode}-${bulkReminderPlan.gracePeriodDay}`;
    if (autoTriggerKeyRef.current === triggerKey) return;

    const dispatchedStorageKey = 'alf_bulk_auto_dispatched_v1';
    try {
      const rawDispatched = localStorage.getItem(dispatchedStorageKey);
      const parsedDispatched: string[] = rawDispatched ? JSON.parse(rawDispatched) : [];
      if (Array.isArray(parsedDispatched) && parsedDispatched.includes(triggerKey)) {
        autoTriggerKeyRef.current = triggerKey;
        return;
      }
    } catch {
      // Ignore storage read errors
    }

    autoTriggerKeyRef.current = triggerKey;

    let cancelled = false;
    void onCreateNotifications(bulkReminderPlan.toCreate)
      .then((created) => {
        try {
          const rawDispatched = localStorage.getItem(dispatchedStorageKey);
          const parsedDispatched: string[] = rawDispatched ? JSON.parse(rawDispatched) : [];
          if (!parsedDispatched.includes(triggerKey)) {
            localStorage.setItem(
              dispatchedStorageKey,
              JSON.stringify([...parsedDispatched.slice(-24), triggerKey])
            );
          }
        } catch {
          // Ignore storage write errors
        }
        if (!cancelled && created > 0) {
          setBulkAutoNotice(
            `${t.bulkReminders.autoTriggeredNotice} ${created} (${currentEth.month} ${currentEth.year} E.C.)`
          );
        }
      })
      .catch(() => {
        autoTriggerKeyRef.current = '';
      });

    return () => {
      cancelled = true;
    };
  }, [
    loading,
    canVerify,
    onCreateNotifications,
    bulkConfig.autoTriggerEnabled,
    bulkConfig.channelMode,
    bulkReminderPlan.isGracePeriodPassed,
    bulkReminderPlan.gracePeriodDay,
    bulkReminderPlan.toCreate,
    currentEth.year,
    currentEth.month,
    t.bulkReminders.autoTriggeredNotice,
  ]);

  const handleRunBulkRemindersNow = async () => {
    if (!onCreateNotifications || bulkSending) return;
    setBulkSending(true);
    setBulkNotice(null);
    try {
      if (bulkReminderPlan.toCreate.length === 0) {
        setBulkNotice(
          lang === 'om'
            ? `Yaadachiisni haaraan hin jiru — miseensonni bilbila qaban hundi ji'a ${currentEth.month} ${currentEth.year} E.C.f ergaa argataniiru.`
            : `All unpaid members with valid phone numbers already have bulk reminders queued for ${currentEth.month} ${currentEth.year} E.C.`
        );
        return;
      }
      const created = await onCreateNotifications(bulkReminderPlan.toCreate);
      setBulkNotice(
        lang === 'om'
          ? `Yaadachiisni SMS/WhatsApp ${created} unka qophaa'een (${currentEth.month} ${currentEth.year} E.C.) galmaa'eera.`
          : `Queued ${created} automated SMS/WhatsApp reminder record(s) for ${currentEth.month} ${currentEth.year} E.C.`
      );
    } finally {
      setBulkSending(false);
    }
  };

  const handleCopyBulkQueue = async () => {
    if (bulkReminderPlan.items.length === 0 || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    const text = bulkReminderPlan.items
      .map(
        (item) =>
          `${item.obligation.member.fullName} (${item.obligation.member.phoneNumber || 'No Phone'}): ${item.formattedMessage}`
      )
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setBulkNotice(t.bulkReminders.copiedNotice);
    } catch {
      // ignore clipboard permission issues
    }
  };

  const handleExportBulkDispatchCsv = () => {
    if (bulkReminderPlan.items.length === 0) return;
    const headers = [
      'Member ID',
      'Full Name',
      'Phone Number',
      'Period',
      'Monthly Pledge (ETB)',
      'Remaining Balance (ETB)',
      'Channel Mode',
      'Message',
      'WhatsApp Link',
    ];
    const escapeCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = bulkReminderPlan.items.map((item) => [
      item.obligation.member.memberId,
      item.obligation.member.fullName,
      item.obligation.member.phoneNumber || '',
      `${bulkReminderPlan.ethiopianMonth} ${bulkReminderPlan.ethiopianYear} E.C.`,
      item.obligation.expectedAmountETB,
      item.obligation.remainingAmountETB,
      bulkConfig.channelMode,
      item.formattedMessage,
      item.hasValidPhone ? item.whatsappUrl : '',
    ]);
    const csv = `\uFEFF${[headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Al-Furqaan-Bulk-Reminders-${bulkReminderPlan.ethiopianMonth}-${bulkReminderPlan.ethiopianYear}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...contributions]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .filter((c) => {
        if (monthFilter !== 'all' && c.ethiopianMonth !== monthFilter) return false;
        if (yearFilter !== 'all' && c.ethiopianYear !== Number(yearFilter)) return false;
        if (statusFilter !== 'all') {
          if (statusFilter === 'completed') {
            if (c.status !== 'completed' && c.status !== 'verified') return false;
          } else if (c.status !== statusFilter) {
            return false;
          }
        }
        if (methodFilter !== 'all' && c.paymentMethod !== methodFilter) return false;
        if (!q) return true;
        return (
          c.memberName.toLowerCase().includes(q) ||
          c.memberId.toLowerCase().includes(q) ||
          c.receiptNumber.toLowerCase().includes(q) ||
          (c.proofFileName || '').toLowerCase().includes(q) ||
          (c.transactionReference || '').toLowerCase().includes(q)
        );
      });
  }, [contributions, search, monthFilter, yearFilter, statusFilter, methodFilter]);

  const filteredTotal = useMemo(
    () =>
      filtered
        .filter((c) => c.status !== 'voided')
        .reduce((sum, c) => sum + c.amountETB, 0),
    [filtered]
  );

  const filterLabel = useMemo(() => {
    const parts: string[] = [];
    if (monthFilter !== 'all') parts.push(monthFilter);
    if (yearFilter !== 'all') parts.push(`${yearFilter} E.C.`);
    if (parts.length === 0) return t.nav.contributions;
    return parts.join(' ');
  }, [monthFilter, yearFilter, t.nav.contributions]);

  const currentYearMonthlySummary = useMemo(() => {
    const yearContributions = contributions.filter(
      (c) => c.status !== 'voided' && c.ethiopianYear === currentEth.year
    );
    const total = yearContributions.reduce((sum, c) => sum + c.amountETB, 0);
    const months = ETHIOPIAN_MONTHS.map((month) => {
      const monthItems = yearContributions.filter((c) => c.ethiopianMonth === month);
      const amount = monthItems.reduce((sum, c) => sum + c.amountETB, 0);
      return {
        month,
        amount,
        count: monthItems.length,
      };
    });
    return { total, months };
  }, [contributions, currentEth.year]);

  const activeMenuContribution = useMemo(
    () => (openMenu ? filtered.find((c) => c.id === openMenu.id) || null : null),
    [openMenu, filtered]
  );

  const toggleRowMenu = (c: Contribution, buttonEl: HTMLButtonElement) => {
    if (openMenu?.id === c.id) {
      setOpenMenu(null);
      setConfirmDeleteId(null);
      return;
    }
    const rect = buttonEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 240;
    setConfirmDeleteId(null);
    setOpenMenu({
      id: c.id,
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUp,
    });
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidingTarget || !onVoidContribution) return;
    setVoidSubmitting(true);
    try {
      await onVoidContribution(voidingTarget, voidReason.trim());
      setVoidingTarget(null);
      setVoidReason('');
    } finally {
      setVoidSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] animate-pulse"
            />
          ))}
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded bg-slate-100 dark:bg-[#1E293B] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {t.kpi.totalCollected}
            </div>
            <div className="mt-1.5 text-xl font-bold font-mono-tabular text-slate-900 dark:text-white truncate">
              {formatETB(kpiSummary.totalAmount)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'om' ? 'Kaffaltii hin haqamin' : 'Non-voided ledger total'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Coins className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {t.kpi.totalRecords}
            </div>
            <div className="mt-1.5 text-xl font-bold font-mono-tabular text-slate-900 dark:text-white">
              {kpiSummary.totalRecords}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'om' ? 'Nagaheewwan galmaa’an' : 'Total receipts logged'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400 flex items-center justify-center shrink-0">
            <FileStack className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {t.kpi.completedPayments}
            </div>
            <div className="mt-1.5 text-xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 truncate">
              {formatETB(kpiSummary.completedAmount)}
            </div>
            <div className="mt-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
              {kpiSummary.completedCount} {lang === 'om' ? 'galmee' : 'records'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-500/10 dark:text-teal-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div
          className={`rounded-xl border bg-white dark:bg-[#0F172A] p-4 flex items-start justify-between gap-3 transition-colors ${
            pendingBannerPulseActive
              ? 'border-amber-400 dark:border-amber-500/70 pending-queue-card-pulse'
              : 'border-slate-200 dark:border-[#1E293B]'
          }`}
        >
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
              <span>{t.kpi.pendingPayments}</span>
              {kpiSummary.pendingCount > 0 && (
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                key={`kpi-pending-pop-${pendingPopSeq}`}
                className={`text-xl font-bold font-mono-tabular text-amber-600 dark:text-amber-400 ${
                  pendingPopSeq > 0 ? 'pending-badge-pop' : ''
                }`}
              >
                {kpiSummary.pendingCount}
              </span>
              {pendingBannerPulseActive && (
                <span className="pending-badge-pop rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-950">
                  {lang === 'om' ? 'Haaraa' : 'New'}
                </span>
              )}
            </div>
            <div className="mt-1 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
              {formatETB(kpiSummary.pendingAmount)}
            </div>
          </div>
          <div
            className={`w-10 h-10 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400 flex items-center justify-center shrink-0 ${
              pendingBannerPulseActive ? 'animate-pulse' : ''
            }`}
          >
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.labels.searchContributions}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1 gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <select
                aria-label={t.labels.ethiopianMonth}
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="bg-transparent py-1 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="all">{t.labels.allMonths}</option>
                {ETHIOPIAN_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <select
                aria-label={t.labels.ethiopianYear}
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="bg-transparent py-1 text-xs font-mono-tabular text-slate-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="all">{t.labels.allYears}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr} E.C.
                  </option>
                ))}
              </select>
            </div>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
              className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            >
              <option value="all">
                {t.labels.paymentMethod}: {t.labels.allStatuses}
              </option>
              {(['bank_transfer', 'telebirr', 'ebirr', 'cash', 'other'] as PaymentMethod[]).map(
                (m) => (
                  <option key={m} value={m}>
                    {t.paymentMethods[m]}
                  </option>
                )
              )}
            </select>

            <button
              type="button"
              onClick={() => setReceiptQrOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-90"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{t.cbePay.scanReceiptQrBtn}</span>
            </button>

            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() =>
                void downloadLedgerReportPDF(
                  filtered,
                  [],
                  centerSettings,
                  filterLabel,
                  lang
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t.actions.exportPDF}</span>
            </button>

            <button
              type="button"
              disabled={contributions.length === 0}
              onClick={() => {
                const dateStamp = new Date().toISOString().slice(0, 10);
                const fileName = `Al-Furqaan-Contributions-Complete-${dateStamp}.csv`;
                downloadContributionsCSV(contributions, fileName, true);
                setCsvExportNotice(
                  lang === 'om'
                    ? `CSV Kaffaltii Guutuu buufameera: ${contributions.length} galmee (${fileName})`
                    : `Complete Contributions CSV exported: ${contributions.length} record(s) (${fileName})`
                );
              }}
              title={
                lang === 'om'
                  ? `Galmee kaffaltii guutuu (${contributions.length}) CSV’n buusi`
                  : `Export complete contributions ledger (${contributions.length} records) to CSV`
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'om' ? 'CSV Kaffaltii Guutuu' : 'Complete CSV'}</span>
              <span className="font-mono-tabular text-white/90">({contributions.length})</span>
            </button>

            {filtered.length !== contributions.length && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={() => {
                  const dateStamp = new Date().toISOString().slice(0, 10);
                  const fileName = `Al-Furqaan-Contributions-Filtered-${filtered.length}-${dateStamp}.csv`;
                  downloadContributionsCSV(filtered, fileName, true);
                  setCsvExportNotice(
                    lang === 'om'
                      ? `CSV Kaffaltii Calalame buufameera: ${filtered.length} / ${contributions.length} (${fileName})`
                      : `Filtered Contributions CSV exported: ${filtered.length} / ${contributions.length} record(s) (${fileName})`
                  );
                }}
                title={
                  lang === 'om'
                    ? `Kaffaltii calalaman (${filtered.length}) CSV’n buusi`
                    : `Export ${filtered.length} filtered contribution record(s) to CSV`
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/35 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'om' ? 'CSV Calalame' : 'Filtered CSV'}</span>
                <span className="font-mono-tabular">({filtered.length})</span>
              </button>
            )}
          </div>
        </div>

        {csvExportNotice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 min-w-0 truncate">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{csvExportNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setCsvExportNotice(null)}
              className="p-0.5 rounded hover:bg-emerald-200/50 dark:hover:bg-emerald-900/50 shrink-0 cursor-pointer"
              aria-label={lang === 'om' ? 'Cufi' : 'Dismiss'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {scannedReceiptResult && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-extrabold text-emerald-800 dark:text-emerald-300">
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.cbePay.qrParsedBannerTitle}:</span>
                </span>
                <span className="px-2 py-0.5 rounded alf-badge-brand font-mono-tabular font-bold uppercase text-[11px]">
                  {scannedReceiptResult.channel}
                </span>
                <span className="font-mono-tabular font-extrabold alf-text-primary">
                  {scannedReceiptResult.referenceId}
                </span>
                {scannedReceiptResult.amountETB && (
                  <span className="font-mono-tabular font-bold alf-text-gold">
                    {formatETB(scannedReceiptResult.amountETB)}
                  </span>
                )}
              </div>
              {scannedMatchedContribution ? (
                <div className="text-[11px] alf-text-secondary">
                  {lang === 'om' ? 'Galmee keessatti argameera:' : 'Matched in ledger:'}{' '}
                  <strong className="alf-text-primary">
                    {scannedMatchedContribution.memberName} ({scannedMatchedContribution.receiptNumber})
                  </strong>{' '}
                  · {formatETB(scannedMatchedContribution.amountETB)} ·{' '}
                  {(() => {
                    const matchedStatus = scannedMatchedContribution.status;
                    const matchedUpdate = statusUpdates[scannedMatchedContribution.id];
                    const isMatchedVerified =
                      matchedStatus === 'verified' || matchedStatus === 'completed';
                    const isMatchedPending = matchedStatus === 'pending';
                    const pillCls = isMatchedVerified
                      ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : isMatchedPending
                      ? 'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300';
                    const animCls = matchedUpdate
                      ? isMatchedVerified
                        ? 'status-badge-update-verified'
                        : isMatchedPending
                        ? 'status-badge-update-pending'
                        : 'status-badge-update-voided'
                      : 'status-badge-update';
                    return (
                      <span
                        key={`${scannedMatchedContribution.id}-${matchedStatus}-${matchedUpdate?.seq || 'stable'}`}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold align-middle status-badge-pill-transition ${pillCls} ${animCls}`}
                      >
                        {isMatchedVerified && (
                          <CheckCircle2 className="w-3 h-3 shrink-0 status-icon-check-pop" />
                        )}
                        <span>{t.status[matchedStatus] || matchedStatus}</span>
                      </span>
                    );
                  })()}
                </div>
              ) : (
                <div className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                  {lang === 'om'
                    ? 'Koodiin kun galmee kaffaltii ammaa keessatti hin argamne.'
                    : 'No matching payment record found in ledger for this receipt code yet.'}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {scannedReceiptResult.receiptUrl && (
                <a
                  href={scannedReceiptResult.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-[11px] font-bold alf-text-brand hover:opacity-85 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t.cbePay.openOfficialReceiptBtn}</span>
                </a>
              )}
              {canVerify && scannedMatchedContribution?.status === 'pending' && (
                <button
                  type="button"
                  disabled={verifyingId === scannedMatchedContribution.id}
                  onClick={() => void handleSingleQuickVerify(scannedMatchedContribution)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer transition-all duration-150"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {verifyingId === scannedMatchedContribution.id
                      ? '...'
                      : t.actions.verifyPayment}
                  </span>
                </button>
              )}
              {!scannedMatchedContribution && canWrite && (
                <button
                  type="button"
                  onClick={onAddContribution}
                  className="inline-flex items-center gap-1 rounded-lg alf-btn-primary px-3 py-1.5 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.actions.recordPayment}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setScannedReceiptResult(null);
                  setSearch('');
                }}
                aria-label={t.labels.closePanel}
                className="p-1.5 rounded-lg border alf-border alf-surface alf-text-muted hover:opacity-80"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
            {(['all', 'completed', 'pending', 'voided'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st === 'all' ? t.labels.allStatuses : t.status[st]}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">
            <span>
              {filtered.length} {lang === 'om' ? 'galmee' : 'records'}
            </span>
            <span className="mx-2" aria-hidden="true">
              ·
            </span>
            <span className="font-bold text-slate-900 dark:text-white">
              {formatETB(filteredTotal)}
            </span>
          </div>
        </div>

        {canVerify && onVerifyAllPending && kpiSummary.pendingCount > 0 && (
          <div
            key={`queue-banner-${pendingPopSeq}`}
            className="pending-pulse-entrance rounded-lg border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs text-amber-950 dark:text-amber-200 min-w-0">
              <span className="relative inline-flex items-center justify-center shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400/60" aria-hidden="true" />
                <span
                  key={`banner-count-${pendingPopSeq}`}
                  className="pending-badge-pop relative inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-black font-mono-tabular text-slate-950 shadow-xs"
                >
                  {kpiSummary.pendingCount}
                </span>
              </span>
              <span>
                {lang === 'om'
                  ? `Kaffaltiiwwan miseensotaa hin mirkanaa'in ${kpiSummary.pendingCount} (${formatETB(kpiSummary.pendingAmount)}) jiru. Yeroo mirkanaa'an lakkoofsi nagahee haaraan ni uumama.`
                  : `${kpiSummary.pendingCount} unverified payment(s) (${formatETB(kpiSummary.pendingAmount)}). Verifying generates a new official receipt number for each record.`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {desktopAlertsConfig &&
                notificationPermission === 'default' &&
                onRequestDesktopPermission && (
                  <button
                    type="button"
                    onClick={() => void onRequestDesktopPermission()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#203B5B]/30 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-[#203B5B] dark:text-[#E7D5AC] hover:bg-slate-50 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                  >
                    <BellRing className="w-3.5 h-3.5 text-[#C6A15B]" />
                    <span>{t.desktopAlerts.enableBtn}</span>
                  </button>
                )}
              {confirmBatchVerify ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={verifyingBatch}
                    onClick={() => void handleConfirmVerifyAllPending()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {verifyingBatch
                        ? '...'
                        : lang === 'om'
                        ? `Mirkaneessi (${kpiSummary.pendingCount})`
                        : `Confirm Verify All (${kpiSummary.pendingCount})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={verifyingBatch}
                    onClick={() => setConfirmBatchVerify(false)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {t.actions.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBatchVerify(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shrink-0 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {t.actions.verifyAllPending} ({kpiSummary.pendingCount})
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {verifyNotice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{verifyNotice}</span>
          </div>
        )}

        {canVerify && onSetAllBankTransfer && nonBankTransferCount > 0 && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800/50 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-blue-950 dark:text-blue-200">
              <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {lang === 'om'
                  ? `Galmeen kaffaltii ${nonBankTransferCount} karaa biroon galmaa’an gara "Bank Transfer" jijjiiri.`
                  : `${nonBankTransferCount} recorded contribution(s) currently use another payment method. Set all recorded data to Bank Transfer.`}
              </span>
            </div>
            {confirmBankMigration ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={migratingBankTransfer}
                  onClick={() => void handleConfirmBankTransferAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${migratingBankTransfer ? 'animate-spin' : ''}`} />
                  <span>
                    {migratingBankTransfer
                      ? '...'
                      : lang === 'om'
                      ? 'Mirkaneessi (Bank Transfer)'
                      : 'Confirm Bank Transfer'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={migratingBankTransfer}
                  onClick={() => setConfirmBankMigration(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {t.actions.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBankMigration(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1.5 text-xs font-semibold text-white shrink-0"
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>
                  {lang === 'om' ? 'Hunda Bank Transfer Godhi' : 'Set All to Bank Transfer'}
                </span>
              </button>
            )}
          </div>
        )}

        {bankMigrationNotice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bankMigrationNotice}</span>
          </div>
        )}

        {canVerify && onCreateNotifications && currentMonthReminderPlan.unpaidMembersCount > 0 && (
          <div className="rounded-lg border border-[#C6A15B]/45 bg-slate-50/80 dark:bg-[#0B1120] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs min-w-0">
                <BellRing className="w-4 h-4 text-[#C6A15B] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {lang === 'om'
                      ? `Miseensota Ji'a ${currentEth.month} ${currentEth.year} E.C. Hin Kaffalin (${currentMonthReminderPlan.unpaidMembersCount})`
                      : `${currentMonthReminderPlan.unpaidMembersCount} Member(s) Pending Contribution for ${currentEth.month} ${currentEth.year} E.C.`}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
                    {lang === 'om' ? 'Hin kaffalle:' : 'No payment yet:'}{' '}
                    <strong>{currentMonthReminderPlan.zeroContributionCount}</strong>
                    {currentMonthReminderPlan.partialPaymentCount > 0 && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>
                          {lang === 'om' ? 'Gartokkee:' : 'Partial:'}{' '}
                          <strong>{currentMonthReminderPlan.partialPaymentCount}</strong>
                        </span>
                      </>
                    )}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>
                      {lang === 'om' ? 'Haftee Waliigalaa:' : 'Outstanding Balance:'}{' '}
                      <strong className="text-rose-600 dark:text-rose-400">
                        {formatETB(currentMonthReminderPlan.totalOutstandingETB)}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowUnpaidPreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  {showUnpaidPreview ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {lang === 'om'
                      ? `Tarree Ilaali (${currentMonthReminderPlan.unpaidMembersCount})`
                      : `Preview (${currentMonthReminderPlan.unpaidMembersCount})`}
                  </span>
                </button>

                <select
                  aria-label={t.notifications.channelLabel}
                  value={reminderChannel}
                  onChange={(e) => setReminderChannel(e.target.value as NotificationChannel)}
                  className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="telegram">Telegram</option>
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                  <option value="website">Website</option>
                </select>

                <button
                  type="button"
                  disabled={generatingReminders || currentMonthReminderPlan.readyToGenerateCount === 0}
                  onClick={() => void handleGeneratePendingReminders()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <BellRing className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>
                    {generatingReminders
                      ? '...'
                      : `${t.actions.generatePendingReminders} (${currentMonthReminderPlan.readyToGenerateCount})`}
                  </span>
                </button>
              </div>
            </div>

            {showUnpaidPreview && (
              <div className="space-y-2.5 border-t border-slate-200 dark:border-[#1E293B] pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t.notifications.sendFormatLabel}:
                  </span>
                  <div
                    className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-100/80 dark:bg-[#0F172A] p-0.5 text-[11px] font-semibold"
                    role="group"
                    aria-label={t.notifications.sendFormatLabel}
                  >
                    <button
                      type="button"
                      onClick={() => handleChangeBeeksisaaSendMode('text')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        beeksisaaSendMode === 'text'
                          ? 'bg-[#203B5B] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>{t.notifications.sendFormatText}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeBeeksisaaSendMode('png')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        beeksisaaSendMode === 'png'
                          ? 'bg-[#203B5B] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <ImageIcon className="w-3 h-3" />
                      <span>{t.notifications.sendFormatPng}</span>
                    </button>
                  </div>
                </div>

                {pngShareFallback?.scope === 'pending' && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                    <span>{pngShareFallback.text}</span>
                    {pngShareFallback.actionUrl && pngShareFallback.actionLabel && (
                      <a
                        href={pngShareFallback.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        <span>{pngShareFallback.actionLabel}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1E293B] text-[11px] text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 pr-3">{t.labels.fullName}</th>
                        <th className="py-1.5 px-3 text-right">{t.labels.remainingBalance}</th>
                        <th className="py-1.5 px-3">
                          {lang === 'om' ? 'Ergaa Yaadachiisaa' : 'Personalized Reminder Preview'}
                        </th>
                        <th className="py-1.5 px-3 text-right">{t.labels.statusLabel}</th>
                        <th className="py-1.5 pl-3 text-right">{t.labels.actions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                      {currentMonthReminderPlan.candidates.slice(0, 12).map((item) => {
                        const member = item.obligation.member;
                        const message = item.notificationPayload.message;
                        const targets = buildMemberNotificationDispatchTargets(
                          member,
                          message,
                          centerSettings.centerName || t.centerDefaultName
                        );
                        const waHref = targets.whatsappUrl;
                        const tgHref = targets.telegramUrl;
                        const smsHref = targets.smsUrl;
                        const rowKey = `pending-${item.obligation.obligationKey}`;

                        return (
                          <tr key={item.obligation.obligationKey}>
                            <td className="py-2 pr-3 whitespace-nowrap">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {member.fullName}
                              </div>
                              <div className="text-[11px] font-mono-tabular text-slate-500">
                                {member.memberId} · {member.phoneNumber}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono-tabular font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              {formatETB(item.obligation.remainingAmountETB)}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-md">
                              <p className="line-clamp-2">{message}</p>
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap text-[11px] font-semibold">
                              {item.alreadyReminded ? (
                                <span className="text-slate-400">
                                  {lang === 'om' ? 'Duraan qophaa’e' : 'Already Queued'}
                                </span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  {lang === 'om' ? 'Qophii dha' : 'Ready'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {beeksisaaSendMode === 'text' ? (
                                  <>
                                    <a
                                      href={waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 whitespace-nowrap"
                                    >
                                      <span>WhatsApp</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                    {targets.hasPhone && (
                                      <a
                                        href={smsHref}
                                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2 py-1 text-[11px] font-semibold text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-100 whitespace-nowrap"
                                      >
                                        <span>SMS</span>
                                        <MessageSquare className="w-2.5 h-2.5" />
                                      </a>
                                    )}
                                    <a
                                      href={tgHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-2 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 whitespace-nowrap"
                                    >
                                      <span>Telegram</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={pngSendingKey === `${rowKey}-wa`}
                                      onClick={() =>
                                        void handleSendPreviewChannelPng({
                                          scope: 'pending',
                                          key: `${rowKey}-wa`,
                                          channel: 'whatsapp',
                                          member,
                                          title: item.notificationPayload.title,
                                          message,
                                          whatsappUrl: waHref,
                                          telegramUrl: tgHref,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-600/10 dark:bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <ImageIcon className="w-3 h-3" />
                                      <span>
                                        {pngSendingKey === `${rowKey}-wa` ? '...' : 'WhatsApp · PNG'}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={pngSendingKey === `${rowKey}-tg`}
                                      onClick={() =>
                                        void handleSendPreviewChannelPng({
                                          scope: 'pending',
                                          key: `${rowKey}-tg`,
                                          channel: 'telegram',
                                          member,
                                          title: item.notificationPayload.title,
                                          message,
                                          whatsappUrl: waHref,
                                          telegramUrl: tgHref,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-sky-300 dark:border-sky-700 bg-sky-600/10 dark:bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-600/20 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <ImageIcon className="w-3 h-3" />
                                      <span>
                                        {pngSendingKey === `${rowKey}-tg` ? '...' : 'Telegram · PNG'}
                                      </span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {reminderNotice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{reminderNotice}</span>
            </div>
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="text-xs font-bold underline text-[#14243A] dark:text-[#E7D5AC] whitespace-nowrap"
              >
                {lang === 'om' ? 'Beeksisawwan Bani →' : 'View in Notifications →'}
              </button>
            )}
          </div>
        )}

        {/* Bulk Automated SMS / WhatsApp Reminders (Grace Period Trigger) */}
        {canVerify && onCreateNotifications && (
          <div className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t.bulkReminders.title}
                    </h3>
                    <span
                      className={`text-[11px] font-semibold font-mono-tabular ${
                        bulkReminderPlan.isGracePeriodPassed
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {bulkReminderPlan.isGracePeriodPassed
                        ? `${t.bulkReminders.statusPassed} (${bulkReminderPlan.daysPastGrace} ${t.bulkReminders.daysOver})`
                        : `${t.bulkReminders.statusWaiting} · ${bulkReminderPlan.daysRemainingInGrace} ${t.bulkReminders.daysLeft}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t.bulkReminders.subtitle}
                  </p>
                </div>
              </div>

              <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300 shrink-0">
                {t.bulkReminders.currentDayLabel}:{' '}
                <strong>
                  {currentEth.month} {currentEth.day}, {currentEth.year} E.C.
                </strong>
              </div>
            </div>

            {bulkAutoNotice && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{bulkAutoNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkAutoNotice(null)}
                  className="text-[11px] underline"
                >
                  {t.labels.closePanel}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <label className="md:col-span-2 block space-y-1 text-[11px]">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {t.bulkReminders.graceDayLabel}
                </span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={bulkConfig.gracePeriodDay}
                  onChange={(e) => {
                    const nextDay = Math.min(30, Math.max(1, Number(e.target.value) || 20));
                    setBulkConfig((prev) => ({ ...prev, gracePeriodDay: nextDay }));
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white"
                />
              </label>

              <label className="md:col-span-3 block space-y-1 text-[11px]">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {t.bulkReminders.channelLabel}
                </span>
                <select
                  value={bulkConfig.channelMode}
                  onChange={(e) =>
                    setBulkConfig((prev) => ({
                      ...prev,
                      channelMode: e.target.value as BulkReminderChannelMode,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="whatsapp">{t.bulkReminders.channelWhatsapp}</option>
                  <option value="sms">{t.bulkReminders.channelSms}</option>
                  <option value="both">{t.bulkReminders.channelBoth}</option>
                </select>
              </label>

              <div className="md:col-span-4 flex items-center pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={bulkConfig.autoTriggerEnabled}
                    onChange={(e) =>
                      setBulkConfig((prev) => ({
                        ...prev,
                        autoTriggerEnabled: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>{t.bulkReminders.autoTriggerLabel}</span>
                </label>
              </div>

              <div className="md:col-span-3 flex justify-start md:justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setBulkConfig((prev) => ({
                      ...prev,
                      templateText: getDefaultBulkReminderTemplate(lang),
                    }))
                  }
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t.bulkReminders.resetTemplateBtn}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {t.bulkReminders.templateLabel}
              </label>
              <textarea
                rows={2}
                value={bulkConfig.templateText}
                onChange={(e) =>
                  setBulkConfig((prev) => ({ ...prev, templateText: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
              <div className="text-[10.5px] font-mono-tabular text-slate-500 dark:text-slate-400">
                {t.bulkReminders.placeholdersHint}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
                <span>
                  {lang === 'om' ? 'Qophii:' : 'Eligible:'}{' '}
                  <strong>{bulkReminderPlan.eligibleMembersCount}</strong>
                </span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>
                  {lang === 'om' ? 'Bilbila Qabu:' : 'With Phone:'}{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {bulkReminderPlan.withPhoneCount}
                  </strong>
                </span>
                {bulkReminderPlan.missingPhoneCount > 0 && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="text-amber-600 dark:text-amber-400">
                      {t.bulkReminders.missingPhoneBadge}:{' '}
                      <strong>{bulkReminderPlan.missingPhoneCount}</strong>
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkReminderPlan.items.length === 0}
                  onClick={() => setShowBulkQueuePreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-40 whitespace-nowrap"
                >
                  {showBulkQueuePreview ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {t.bulkReminders.previewQueueBtn} ({bulkReminderPlan.items.length})
                  </span>
                </button>

                <button
                  type="button"
                  disabled={bulkReminderPlan.items.length === 0}
                  onClick={() => void handleCopyBulkQueue()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-40 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t.bulkReminders.copyQueueBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={bulkReminderPlan.items.length === 0}
                  onClick={handleExportBulkDispatchCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.bulkReminders.exportDispatchCsvBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={bulkSending || bulkReminderPlan.readyToSendCount === 0}
                  onClick={() => void handleRunBulkRemindersNow()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {bulkSending
                      ? '...'
                      : `${t.bulkReminders.runNowBtn} (${bulkReminderPlan.readyToSendCount})`}
                  </span>
                </button>
              </div>
            </div>

            {bulkNotice && (
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{bulkNotice}</span>
                </div>
                {onOpenNotifications && (
                  <button
                    type="button"
                    onClick={onOpenNotifications}
                    className="text-xs font-bold underline text-[#14243A] dark:text-[#E7D5AC] whitespace-nowrap"
                  >
                    {lang === 'om' ? 'Beeksisawwan Bani →' : 'View in Notifications →'}
                  </button>
                )}
              </div>
            )}

            {showBulkQueuePreview && bulkReminderPlan.items.length > 0 && (
              <div className="space-y-2.5 border-t border-slate-200 dark:border-[#1E293B] pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t.notifications.sendFormatLabel}:
                  </span>
                  <div
                    className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-100/80 dark:bg-[#0F172A] p-0.5 text-[11px] font-semibold"
                    role="group"
                    aria-label={t.notifications.sendFormatLabel}
                  >
                    <button
                      type="button"
                      onClick={() => handleChangeBeeksisaaSendMode('text')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        beeksisaaSendMode === 'text'
                          ? 'bg-[#203B5B] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>{t.notifications.sendFormatText}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeBeeksisaaSendMode('png')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        beeksisaaSendMode === 'png'
                          ? 'bg-[#203B5B] text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <ImageIcon className="w-3 h-3" />
                      <span>{t.notifications.sendFormatPng}</span>
                    </button>
                  </div>
                </div>

                {pngShareFallback?.scope === 'bulk' && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                    <span>{pngShareFallback.text}</span>
                    {pngShareFallback.actionUrl && pngShareFallback.actionLabel && (
                      <a
                        href={pngShareFallback.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        <span>{pngShareFallback.actionLabel}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1E293B] text-[11px] text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 pr-3">{t.labels.fullName}</th>
                        <th className="py-1.5 px-3 text-right">{t.labels.remainingBalance}</th>
                        <th className="py-1.5 px-3">{t.bulkReminders.templateLabel}</th>
                        <th className="py-1.5 pl-3 text-right">{t.labels.actions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                      {bulkReminderPlan.items.map((item) => {
                        const member = item.obligation.member;
                        const rowKey = `bulk-${item.obligation.obligationKey}`;
                        const titleText = `${bulkReminderPlan.ethiopianMonth} ${bulkReminderPlan.ethiopianYear} E.C. — ${member.fullName}`;
                        return (
                          <tr key={item.obligation.obligationKey}>
                            <td className="py-2 pr-3 whitespace-nowrap">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {member.fullName}
                              </div>
                              <div className="text-[11px] font-mono-tabular text-slate-500">
                                {member.memberId} ·{' '}
                                {item.hasValidPhone ? (
                                  <span>{member.phoneNumber}</span>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                    {t.bulkReminders.missingPhoneBadge}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono-tabular font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              {formatETB(item.obligation.remainingAmountETB)}
                            </td>
                            <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-md">
                              <p className="line-clamp-2">{item.formattedMessage}</p>
                            </td>
                            <td className="py-2 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {beeksisaaSendMode === 'text' ? (
                                  <>
                                    {item.hasValidPhone &&
                                      (bulkConfig.channelMode === 'whatsapp' ||
                                        bulkConfig.channelMode === 'both') && (
                                        <a
                                          href={item.whatsappUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 whitespace-nowrap"
                                        >
                                          <span>{t.bulkReminders.openWhatsapp}</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                    <a
                                      href={item.telegramUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-2 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 whitespace-nowrap"
                                    >
                                      <span>Telegram</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </>
                                ) : (
                                  <>
                                    {(bulkConfig.channelMode === 'whatsapp' ||
                                      bulkConfig.channelMode === 'both') && (
                                      <button
                                        type="button"
                                        disabled={pngSendingKey === `${rowKey}-wa`}
                                        onClick={() =>
                                          void handleSendPreviewChannelPng({
                                            scope: 'bulk',
                                            key: `${rowKey}-wa`,
                                            channel: 'whatsapp',
                                            member,
                                            title: titleText,
                                            message: item.formattedMessage,
                                            whatsappUrl: item.whatsappUrl,
                                            telegramUrl: item.telegramUrl,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-600/10 dark:bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <ImageIcon className="w-3 h-3" />
                                        <span>
                                          {pngSendingKey === `${rowKey}-wa`
                                            ? '...'
                                            : 'WhatsApp · PNG'}
                                        </span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={pngSendingKey === `${rowKey}-tg`}
                                      onClick={() =>
                                        void handleSendPreviewChannelPng({
                                          scope: 'bulk',
                                          key: `${rowKey}-tg`,
                                          channel: 'telegram',
                                          member,
                                          title: titleText,
                                          message: item.formattedMessage,
                                          whatsappUrl: item.whatsappUrl,
                                          telegramUrl: item.telegramUrl,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-sky-300 dark:border-sky-700 bg-sky-600/10 dark:bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-600/20 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <ImageIcon className="w-3 h-3" />
                                      <span>
                                        {pngSendingKey === `${rowKey}-tg`
                                          ? '...'
                                          : 'Telegram · PNG'}
                                      </span>
                                    </button>
                                  </>
                                )}
                                {item.hasValidPhone &&
                                  (bulkConfig.channelMode === 'sms' ||
                                    bulkConfig.channelMode === 'both') && (
                                    <a
                                      href={item.smsUrl}
                                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 whitespace-nowrap"
                                    >
                                      <span>{t.bulkReminders.openSms}</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Current Year Summary by Ethiopian Month */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900 dark:text-white">
            {t.labels.monthlySummaryTitle} · {currentEth.year} E.C.
          </div>
          <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
            <span>{t.kpi.totalCollected}: </span>
            <strong className="text-emerald-700 dark:text-emerald-400">
              {formatETB(currentYearMonthlySummary.total)}
            </strong>
          </div>
        </div>
        <div className="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {currentYearMonthlySummary.months.map((item) => {
            const isSelected =
              monthFilter === item.month && yearFilter === String(currentEth.year);
            const isCurrentMonth = item.month === currentEth.month;
            const isZero = item.amount === 0;

            let tileClasses =
              'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:hover:border-slate-600';

            if (isCurrentMonth && !isSelected) {
              tileClasses =
                'border-emerald-500/50 bg-emerald-50/40 ring-1 ring-emerald-500/20 dark:border-emerald-500/40 dark:bg-emerald-500/10';
            } else if (isSelected) {
              tileClasses =
                'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600/30 dark:border-emerald-400 dark:bg-emerald-500/15';
            } else if (isZero) {
              tileClasses =
                'opacity-60 border-slate-200/80 dark:border-[#1E293B] bg-slate-50/50 dark:bg-[#0B1120]/50 hover:opacity-90';
            }

            return (
              <button
                key={item.month}
                type="button"
                onClick={() => {
                  if (isSelected) {
                    setMonthFilter('all');
                    setYearFilter('all');
                  } else {
                    setMonthFilter(item.month);
                    setYearFilter(String(currentEth.year));
                  }
                }}
                className={`rounded-lg border px-3 py-2.5 text-left transition-all ${tileClasses}`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span
                    className={`font-semibold truncate flex items-center gap-1.5 ${
                      isCurrentMonth
                        ? 'text-emerald-800 dark:text-emerald-300'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isCurrentMonth && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    )}
                    <span className="truncate">{item.month}</span>
                  </span>
                  <span className="font-mono-tabular text-slate-400 dark:text-slate-500 shrink-0">
                    {item.count}
                  </span>
                </div>
                <div
                  className={`mt-1 text-xs font-bold font-mono-tabular ${
                    item.amount > 0
                      ? isCurrentMonth || isSelected
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-slate-900 dark:text-white'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {formatETB(item.amount)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Calendar Payment Date Density Heat Map */}
      <PaymentDateHeatmap
        contributions={contributions}
        availableYears={availableYears}
        defaultYear={currentEth.year}
        lang={lang}
        onSelectMonth={(month, year) => {
          setMonthFilter(month);
          setYearFilter(String(year));
        }}
      />

      {/* Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {t.labels.emptyContributions}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {t.labels.emptyContributionsHint}
            </p>
            {canWrite && (
              <button
                type="button"
                onClick={onAddContribution}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.actions.recordPayment}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/80 dark:bg-[#0B1120]/70">
                  <th className="py-3 pl-6 pr-3 whitespace-nowrap">{t.labels.receiptNo}</th>
                  <th className="py-3 px-3 whitespace-nowrap min-w-[190px]">{t.labels.fullName}</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <span>{t.labels.ethiopianMonth}</span>
                      <select
                        aria-label={`${t.labels.ethiopianMonth} quick filter`}
                        value={monthFilter}
                        onChange={(e) => setMonthFilter(e.target.value)}
                        className={`rounded-md border px-1.5 py-0.5 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer transition-colors ${
                          monthFilter !== 'all'
                            ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-600/70 dark:bg-emerald-950/60 dark:text-emerald-200'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-[#1E293B] dark:bg-[#0F172A] dark:text-slate-300'
                        }`}
                      >
                        <option value="all">{t.labels.allMonths}</option>
                        {ETHIOPIAN_MONTHS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">{t.labels.paymentMethod}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t.labels.proofColumn}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t.labels.statusLabel}</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">{t.labels.amountETB}</th>
                  <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">{t.labels.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B] text-xs">
                {filtered.map((c) => {
                  const isSuccessStatus = c.status === 'verified' || c.status === 'completed';
                  const isPendingStatus = c.status === 'pending';

                  const statusPillClasses = isSuccessStatus
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                    : isPendingStatus
                    ? 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                    : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20';

                  const statusDotClasses = isSuccessStatus
                    ? 'bg-emerald-500'
                    : isPendingStatus
                    ? 'bg-amber-500'
                    : 'bg-rose-500';

                  const isNewlyArrivedPending = isPendingStatus && newlyArrivedPendingIds.has(c.id);
                  const isFreshlyVerified =
                    isSuccessStatus &&
                    (statusUpdates[c.id]?.status === 'verified' ||
                      statusUpdates[c.id]?.status === 'completed');

                  return (
                    <tr
                      key={c.id}
                      className={`hover:bg-slate-50/80 dark:hover:bg-[#1E293B]/45 transition-colors ${
                        c.status === 'voided' ? 'opacity-65' : ''
                      } ${
                        isNewlyArrivedPending
                          ? 'pending-row-entrance border-l-4 border-l-amber-500'
                          : isFreshlyVerified
                          ? 'status-row-verified-flash'
                          : ''
                      }`}
                    >
                      <td className="py-3 pl-6 pr-3 font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{c.receiptNumber}</span>
                          {isNewlyArrivedPending && (
                            <span className="pending-badge-pop rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-950">
                              {lang === 'om' ? 'HAARAA' : 'NEW'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {c.memberName}
                        </div>
                        <span className="inline-block mt-1 font-mono text-[11px] tabular-nums bg-slate-100 text-slate-600 dark:bg-[#1E293B] dark:text-slate-300 px-1.5 py-0.5 rounded">
                          {c.memberId}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        <div>
                          {c.ethiopianMonth} {c.ethiopianYear}
                        </div>
                        {c.paymentDate && (
                          <div className="text-[10px] font-mono-tabular text-slate-400">
                            {formatEthiopianDate(c.paymentDate)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {t.paymentMethods[c.paymentMethod] || c.paymentMethod}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {c.proofFileUrl ? (
                          <button
                            type="button"
                            onClick={() => setProofPreview(c)}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/20 dark:hover:bg-blue-500/20 px-2 py-0.5 text-[11px] font-semibold transition-colors"
                          >
                            <Paperclip className="w-3 h-3" />
                            <span>{t.labels.viewProof}</span>
                          </button>
                        ) : c.transactionReference ? (
                          <span className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                            {c.transactionReference}
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                            {t.labels.noProof}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {(() => {
                          const updateMeta = statusUpdates[c.id];
                          const statusAnimClass = updateMeta
                            ? isSuccessStatus
                              ? 'status-badge-update-verified'
                              : isPendingStatus
                              ? 'status-badge-update-pending'
                              : 'status-badge-update-voided'
                            : '';

                          return (
                            <>
                              <span
                                key={`${c.id}-${c.status}-${updateMeta ? updateMeta.seq : 'stable'}`}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold status-badge-pill-transition ${statusPillClasses} ${statusAnimClass}`}
                              >
                                <span className="relative inline-flex w-1.5 h-1.5 shrink-0">
                                  {updateMeta && (
                                    <span
                                      aria-hidden="true"
                                      className={`absolute inset-0 rounded-full ${statusDotClasses} status-dot-ripple`}
                                    />
                                  )}
                                  {updateMeta && isSuccessStatus ? (
                                    <CheckCircle2
                                      className="relative -ml-0.5 -mt-0.5 w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 status-icon-check-pop"
                                    />
                                  ) : (
                                    <span
                                      className={`relative w-1.5 h-1.5 rounded-full ${statusDotClasses} ${
                                        updateMeta ? 'status-dot-pop' : ''
                                      }`}
                                    />
                                  )}
                                </span>
                                <span className="relative z-[1]">{t.status[c.status] || c.status}</span>
                              </span>
                              {c.verifiedByName && isSuccessStatus && (
                                <div
                                  className={`text-[10px] text-slate-400 mt-0.5 truncate max-w-[140px] ${
                                    updateMeta ? 'status-meta-slide-in' : ''
                                  }`}
                                >
                                  ✓ {c.verifiedByName}
                                </div>
                              )}
                              {canVerify && c.verificationNotes && (
                                <div
                                  title={c.verificationNotes}
                                  className={`text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5 truncate max-w-[160px] ${
                                    updateMeta ? 'status-meta-slide-in' : ''
                                  }`}
                                >
                                  {c.verificationNotes}
                                </div>
                              )}
                              {c.status === 'voided' && c.reversalReason && (
                                <div
                                  className={`text-[10px] text-rose-500 mt-0.5 truncate max-w-[140px] ${
                                    updateMeta ? 'status-meta-slide-in' : ''
                                  }`}
                                >
                                  {c.reversalReason}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatETB(c.amountETB)}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canVerify && isPendingStatus && (
                            <button
                              type="button"
                              disabled={verifyingId === c.id}
                              onClick={() => void handleSingleQuickVerify(c)}
                              title={t.actions.verifyPayment}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 active:scale-95 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{verifyingId === c.id ? '...' : t.actions.verifyPayment}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void downloadReceiptPDF(c, centerSettings, lang)}
                            title={t.actions.downloadReceipt}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0 transition-colors"
                          >
                            <FileText className="w-3 h-3" />
                            <span>PDF</span>
                          </button>

                          <button
                            type="button"
                            data-row-menu-trigger="true"
                            aria-haspopup="menu"
                            aria-expanded={openMenu?.id === c.id}
                            aria-label={t.labels.actions}
                            onClick={(e) => toggleRowMenu(c, e.currentTarget)}
                            className={`p-1.5 rounded-md border transition-colors ${
                              openMenu?.id === c.id
                                ? 'border-emerald-500/40 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                                : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E293B]'
                            }`}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Three-dot Row Actions Dropdown */}
      {openMenu && activeMenuContribution && (
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: 'fixed',
            right: `${openMenu.right}px`,
            ...(openMenu.openUp
              ? { bottom: `${window.innerHeight - openMenu.top}px` }
              : { top: `${openMenu.top}px` }),
          }}
          className="z-50 w-52 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-xl py-1.5 text-xs"
        >
          {canVerify && activeMenuContribution.status === 'pending' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = activeMenuContribution;
                setOpenMenu(null);
                void handleSingleQuickVerify(target);
              }}
              className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.actions.verifyPayment}</span>
            </button>
          )}

          {activeMenuContribution.proofFileUrl && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setProofPreview(activeMenuContribution);
                setOpenMenu(null);
              }}
              className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{t.labels.viewProof}</span>
            </button>
          )}

          {(() => {
            const targetMember = memberByCode.get(activeMenuContribution.memberId);
            const centerName = centerSettings.centerName || t.centerDefaultName;
            const receiptMsg = formatMemberReceiptShareMessage({
              lang,
              centerName,
              receiptNumber: activeMenuContribution.receiptNumber,
              memberName: activeMenuContribution.memberName,
              memberId: activeMenuContribution.memberId,
              ethiopianMonth: activeMenuContribution.ethiopianMonth,
              ethiopianYear: activeMenuContribution.ethiopianYear,
              amountETBFormatted: formatETB(activeMenuContribution.amountETB),
              paymentMethodLabel:
                t.paymentMethods[activeMenuContribution.paymentMethod] ||
                activeMenuContribution.paymentMethod,
              statusLabel:
                t.status[activeMenuContribution.status] || activeMenuContribution.status,
              reference:
                activeMenuContribution.transactionReference ||
                activeMenuContribution.proofFileName,
            });
            const targets = buildMemberNotificationDispatchTargets(
              targetMember,
              receiptMsg,
              centerName
            );
            return (
              <>
                {targets.hasWhatsApp && (
                  <a
                    href={targets.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'om' ? 'Nagahee WhatsApp’n Ergi' : 'Send Receipt via WhatsApp'}
                    </span>
                  </a>
                )}
                {targets.hasPhone && (
                  <a
                    href={targets.smsUrl}
                    role="menuitem"
                    onClick={() => setOpenMenu(null)}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'om' ? 'Nagahee SMS’n Ergi' : 'Send Receipt via SMS'}</span>
                  </a>
                )}
              </>
            );
          })()}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setGmailContribution(activeMenuContribution);
              setOpenMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-colors"
          >
            <Mail className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{t.workspace.sendViaGmail}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPrintContribution(activeMenuContribution);
              setOpenMenu(null);
            }}
            className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-colors"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            <span>{t.actions.printReceipt}</span>
          </button>

          {canWrite && activeMenuContribution.status !== 'voided' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onEditContribution(activeMenuContribution);
                setOpenMenu(null);
              }}
              className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>{t.actions.edit}</span>
            </button>
          )}

          {canWrite &&
            onVoidContribution &&
            activeMenuContribution.status !== 'voided' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setVoidingTarget(activeMenuContribution);
                  setVoidReason('');
                  setOpenMenu(null);
                }}
                className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors"
              >
                <Ban className="w-3.5 h-3.5 shrink-0" />
                <span>{t.actions.voidPayment}</span>
              </button>
            )}

          {canDelete && (
            <div className="mt-1 pt-1 border-t border-slate-100 dark:border-[#1E293B]">
              {confirmDeleteId === activeMenuContribution.id ? (
                <div className="px-3 py-1.5 flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeMenuContribution;
                      setOpenMenu(null);
                      setConfirmDeleteId(null);
                      void onDeleteContribution(target);
                    }}
                    className="flex-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-[11px] font-semibold text-white text-center"
                  >
                    {t.actions.delete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
                  >
                    {t.actions.cancel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setConfirmDeleteId(activeMenuContribution.id)}
                  className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.actions.delete}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Void / Reverse Reason Modal */}
      {voidingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void handleConfirmVoid(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Ban className="w-4 h-4 text-amber-600" />
              <span>
                {t.actions.voidPayment} · {voidingTarget.receiptNumber}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {voidingTarget.memberName} — {formatETB(voidingTarget.amountETB)} (
              {voidingTarget.ethiopianMonth} {voidingTarget.ethiopianYear} E.C.)
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.pledges.reason} *
              </label>
              <input
                type="text"
                required
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder={
                  lang === 'om'
                    ? 'Sababa haquu/deebisuu barreessaa...'
                    : 'Enter reversal / void reason...'
                }
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidingTarget(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {t.actions.cancel}
              </button>
              <button
                type="submit"
                disabled={voidSubmitting}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-xs font-semibold text-white disabled:opacity-50"
              >
                {voidSubmitting ? '...' : t.actions.voidPayment}
              </button>
            </div>
          </form>
        </div>
      )}

      <PrintReceiptModal
        contribution={printContribution}
        member={printContribution ? memberByCode.get(printContribution.memberId) : undefined}
        centerSettings={centerSettings}
        lang={lang}
        onClose={() => setPrintContribution(null)}
      />

      <ProofPreviewModal
        contribution={proofPreview}
        lang={lang}
        onClose={() => setProofPreview(null)}
      />

      <GmailReceiptModal
        contribution={gmailContribution}
        defaultRecipientEmail={
          gmailContribution ? memberEmailMap.get(gmailContribution.memberId) || '' : ''
        }
        centerSettings={centerSettings}
        lang={lang}
        onClose={() => setGmailContribution(null)}
      />

      <ReceiptQrScannerModal
        isOpen={receiptQrOpen}
        lang={lang}
        onClose={() => setReceiptQrOpen(false)}
        onReceiptParsed={handleReceiptQrParsed}
      />
    </div>
  );
};
