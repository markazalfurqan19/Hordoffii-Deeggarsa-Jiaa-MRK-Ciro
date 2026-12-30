import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  CheckSquare,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppNotification,
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  NotificationChannel,
  PledgeHistoryEntry,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  MONTHLY_PAYMENT_WINDOW_START_DAY,
  buildBulkSmsDispatchUrl,
  buildMemberNotificationDispatchTargets,
  buildNotificationDedupeKey,
  computeMonthlyCollectionSummary,
  formatMonthlyPaymentReminderMessage,
} from '../utils/financeEngine';
import {
  downloadNotificationIdCardPng,
  prepareChannelPngShare,
  shareOrDownloadNotificationIdCardPng,
} from '../utils/notificationImageUtils';
import {
  DesktopAlertsConfig,
  DesktopNotificationPermissionState,
} from '../utils/desktopNotifications';
import { AlFurqaanRedStamp } from './AlFurqaanStamp';

interface NotificationsViewProps {
  notifications: AppNotification[];
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  loading: boolean;
  canWrite: boolean;
  canDelete?: boolean;
  canManageDesktopAlerts?: boolean;
  desktopAlertsConfig?: DesktopAlertsConfig;
  notificationPermission?: DesktopNotificationPermissionState;
  onUpdateDesktopAlertsConfig?: (next: DesktopAlertsConfig) => void;
  onRequestDesktopPermission?: () => Promise<DesktopNotificationPermissionState>;
  onTestDesktopNotification?: () => boolean;
  lang: Language;
  onCreateNotifications: (
    items: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[]
  ) => Promise<number>;
  onMarkAsRead: (notification: AppNotification) => Promise<void>;
  onMarkAllAsRead: (items: AppNotification[]) => Promise<number>;
  onMarkNotificationsSent?: (items: AppNotification[]) => Promise<number>;
  onDeleteNotifications: (items: AppNotification[], clearAll?: boolean) => Promise<number>;
}

const SEND_MODE_STORAGE_KEY = 'alfurqaan_beeksisaa_send_mode';

type BatchDispatchChannel = 'sms' | 'telegram' | 'whatsapp';

interface BatchDispatchItem {
  notification: AppNotification;
  member?: Member;
  recipientLabel: string;
  contactLabel: string;
  url: string;
  hasDirectContact: boolean;
  dispatched: boolean;
}

function isSafeDispatchHref(url: string): boolean {
  return (
    url.startsWith('https://wa.me/') ||
    url.startsWith('https://t.me/') ||
    url.startsWith('sms:') ||
    url.startsWith('mailto:')
  );
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  centerSettings,
  loading,
  canWrite,
  canDelete = false,
  canManageDesktopAlerts = false,
  desktopAlertsConfig,
  notificationPermission = 'unsupported',
  onUpdateDesktopAlertsConfig,
  onRequestDesktopPermission,
  onTestDesktopNotification,
  lang,
  onCreateNotifications,
  onMarkAsRead,
  onMarkAllAsRead,
  onMarkNotificationsSent,
  onDeleteNotifications,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const [channelFilter, setChannelFilter] = useState<'all' | NotificationChannel>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [sendMode, setSendMode] = useState<'text' | 'png'>(() => {
    if (typeof window === 'undefined') return 'text';
    return window.localStorage.getItem(SEND_MODE_STORAGE_KEY) === 'png' ? 'png' : 'text';
  });

  const [reminderMonth, setReminderMonth] = useState<string>(currentEth.month);
  const [reminderYear, setReminderYear] = useState<number>(currentEth.year);
  const [reminderChannel, setReminderChannel] = useState<NotificationChannel>('whatsapp');
  const [generating, setGenerating] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [pngBusyId, setPngBusyId] = useState<string | null>(null);
  const [confirmClearMode, setConfirmClearMode] = useState<'all' | 'read' | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchQueue, setBatchQueue] = useState<{
    channel: BatchDispatchChannel;
    items: BatchDispatchItem[];
    cursor: number;
    bulkSmsHref?: string;
    skippedCount: number;
  } | null>(null);
  const [notice, setNotice] = useState<{
    text: string;
    actionUrl?: string;
    actionLabel?: string;
  } | null>(null);

  const handleChangeSendMode = (mode: 'text' | 'png') => {
    setSendMode(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SEND_MODE_STORAGE_KEY, mode);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    members.forEach((m) => map.set(m.memberId, m));
    return map;
  }, [members]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const readCount = useMemo(
    () => notifications.filter((n) => n.read).length,
    [notifications]
  );

  const existingDedupeKeys = useMemo(() => {
    const set = new Set<string>();
    notifications.forEach((n) => {
      if (n.dedupeKey) set.add(n.dedupeKey);
    });
    return set;
  }, [notifications]);

  const filtered = useMemo(() => {
    return [...notifications]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .filter((n) => {
        if (channelFilter !== 'all' && n.channel !== channelFilter) return false;
        if (unreadOnly && n.read) return false;
        return true;
      });
  }, [notifications, channelFilter, unreadOnly]);

  const selectedNotifications = useMemo(
    () => filtered.filter((n) => selectedIds.has(n.id)),
    [filtered, selectedIds]
  );

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((n) => selectedIds.has(n.id));

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((n) => n.id)));
    }
  };

  const triggerSafeHrefClick = (href: string) => {
    if (!href || !isSafeDispatchHref(href) || typeof document === 'undefined') return;
    const a = document.createElement('a');
    a.href = href;
    if (href.startsWith('https://')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const startBatchDispatch = async (channel: BatchDispatchChannel) => {
    if (selectedNotifications.length === 0) return;
    setNotice(null);
    const centerName = centerSettings.centerName || 'Al-Furqaan';

    const builtItems: BatchDispatchItem[] = [];
    let skippedCount = 0;

    for (const n of selectedNotifications) {
      const member = n.recipientMemberId ? memberMap.get(n.recipientMemberId) : undefined;
      const targets = buildMemberNotificationDispatchTargets(member, n.message, centerName);

      if (channel === 'sms') {
        if (!targets.hasPhone || !targets.smsUrl) {
          skippedCount += 1;
          continue;
        }
        builtItems.push({
          notification: n,
          member,
          recipientLabel: member?.fullName || n.recipientName || n.recipientMemberId || n.title,
          contactLabel: targets.registeredPhone,
          url: targets.smsUrl,
          hasDirectContact: true,
          dispatched: false,
        });
      } else if (channel === 'telegram') {
        builtItems.push({
          notification: n,
          member,
          recipientLabel: member?.fullName || n.recipientName || n.recipientMemberId || n.title,
          contactLabel: targets.hasTelegramUsername
            ? targets.telegramUsername
            : lang === 'om'
            ? 'Share Link'
            : 'Share Link',
          url: targets.telegramUrl,
          hasDirectContact: targets.hasTelegramUsername,
          dispatched: false,
        });
      } else {
        if (!targets.hasWhatsApp) {
          skippedCount += 1;
          continue;
        }
        builtItems.push({
          notification: n,
          member,
          recipientLabel: member?.fullName || n.recipientName || n.recipientMemberId || n.title,
          contactLabel: targets.whatsappPhone,
          url: targets.whatsappUrl,
          hasDirectContact: true,
          dispatched: false,
        });
      }
    }

    if (builtItems.length === 0) {
      setNotice({
        text: `${t.notifications.batchMissingContact} (${skippedCount})`,
      });
      return;
    }

    if (channel === 'sms') {
      const phones = builtItems.map((b) => b.contactLabel);
      const combinedMessage =
        builtItems.length === 1
          ? builtItems[0].notification.message
          : builtItems.every((b) => b.notification.message === builtItems[0].notification.message)
          ? builtItems[0].notification.message
          : `${centerName}: ${lang === 'om' ? 'Yaadachiisa buusii ji\'aa Al-Furqaan.' : 'Al-Furqaan monthly contribution reminder.'}`;
      const bulkSmsHref = buildBulkSmsDispatchUrl(phones, combinedMessage);
      if (bulkSmsHref) {
        triggerSafeHrefClick(bulkSmsHref);
      }
      if (canWrite && onMarkNotificationsSent) {
        await onMarkNotificationsSent(builtItems.map((b) => b.notification));
      }
      setBatchQueue({
        channel,
        items: builtItems.map((b) => ({ ...b, dispatched: builtItems.length === 1 })),
        cursor: 0,
        bulkSmsHref,
        skippedCount,
      });
      setNotice({ text: t.notifications.batchSmsOpenedNotice });
      return;
    }

    setBatchQueue({
      channel,
      items: builtItems,
      cursor: 0,
      skippedCount,
    });
  };

  const handleAdvanceBatchQueueItem = async (index: number) => {
    if (!batchQueue) return;
    const item = batchQueue.items[index];
    if (!item) return;

    if (canWrite && onMarkNotificationsSent) {
      await onMarkNotificationsSent([item.notification]);
    }

    setBatchQueue((prev) => {
      if (!prev) return null;
      const updated = prev.items.map((it, i) =>
        i === index ? { ...it, dispatched: true } : it
      );
      const nextCursor = updated.findIndex((it, i) => i > index && !it.dispatched);
      return {
        ...prev,
        items: updated,
        cursor: nextCursor >= 0 ? nextCursor : index,
      };
    });
  };

  const handleMarkAllQueueSent = async () => {
    if (!batchQueue || !canWrite || !onMarkNotificationsSent) return;
    const remaining = batchQueue.items
      .filter((it) => !it.dispatched)
      .map((it) => it.notification);
    if (remaining.length > 0) {
      await onMarkNotificationsSent(remaining);
    }
    setBatchQueue((prev) =>
      prev ? { ...prev, items: prev.items.map((it) => ({ ...it, dispatched: true })) } : null
    );
    setNotice({ text: t.notifications.batchSentMarkedNotice });
  };

  const handleMarkAllReadClick = async () => {
    if (!canWrite || unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    setNotice(null);
    try {
      const updated = await onMarkAllAsRead(notifications);
      setNotice({ text: `${t.notifications.markedAllNotice} (${updated})` });
    } finally {
      setMarkingAll(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!canDelete || !confirmClearMode || deletingBusy) return;
    setDeletingBusy(true);
    setNotice(null);
    try {
      const targets =
        confirmClearMode === 'read' ? notifications.filter((n) => n.read) : notifications;
      const deleted = await onDeleteNotifications(targets, confirmClearMode === 'all');
      setConfirmClearMode(null);
      setSelectedIds(new Set());
      setNotice({ text: `${t.notifications.deletedNotice} (${deleted})` });
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleDeleteSingle = async (n: AppNotification) => {
    if (!canDelete || deletingBusy) return;
    setDeletingBusy(true);
    try {
      await onDeleteNotifications([n], false);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(n.id);
        return next;
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleDownloadIdPng = async (n: AppNotification, member?: Member) => {
    if (pngBusyId) return;
    setPngBusyId(n.id);
    setNotice(null);
    try {
      await downloadNotificationIdCardPng({
        notification: n,
        member,
        center: centerSettings,
        lang,
      });
      setNotice({ text: t.notifications.idPngDownloadedNotice });
    } finally {
      setPngBusyId(null);
    }
  };

  const handleShareIdPng = async (n: AppNotification, member?: Member) => {
    if (pngBusyId) return;
    setPngBusyId(n.id);
    setNotice(null);
    try {
      const res = await shareOrDownloadNotificationIdCardPng({
        notification: n,
        member,
        center: centerSettings,
        lang,
      });
      setNotice({
        text: res.sharedNatively
          ? t.notifications.idPngSharedNotice
          : t.notifications.idPngDownloadedNotice,
      });
    } finally {
      setPngBusyId(null);
    }
  };

  const handleSendChannelPng = async (
    n: AppNotification,
    member: Member | undefined,
    channel: 'whatsapp' | 'telegram',
    whatsappUrl: string,
    telegramUrl: string
  ) => {
    if (pngBusyId) return;
    setPngBusyId(n.id);
    setNotice(null);
    try {
      const res = await prepareChannelPngShare({
        channel,
        notification: n,
        member,
        center: centerSettings,
        lang,
        whatsappUrl,
        telegramUrl,
      });
      if (canWrite && onMarkNotificationsSent) {
        await onMarkNotificationsSent([n]);
      }
      if (res.sharedNatively) {
        setNotice({ text: t.notifications.idPngSharedNotice });
      } else {
        setNotice({
          text:
            channel === 'whatsapp'
              ? t.notifications.pngPreparedWhatsapp
              : t.notifications.pngPreparedTelegram,
          actionUrl: res.fallbackUrl,
          actionLabel:
            channel === 'whatsapp'
              ? t.notifications.openWhatsappBtn
              : t.notifications.openTelegramBtn,
        });
      }
    } finally {
      setPngBusyId(null);
    }
  };

  const handleGenerateMonthlyReminders = async () => {
    setGenerating(true);
    setNotice(null);
    try {
      const summary = computeMonthlyCollectionSummary({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: reminderYear,
        ethiopianMonth: reminderMonth,
        nowEth: currentEth,
      });

      const unpaidRows = summary.rows.filter(
        (r) =>
          r.remainingAmountETB > 0 &&
          (r.status === 'unpaid' || r.status === 'overdue' || r.status === 'partially_paid')
      );

      const toCreate: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[] = [];
      for (const row of unpaidRows) {
        const dedupeKey = buildNotificationDedupeKey(
          'monthly_reminder',
          row.member.memberId,
          reminderYear,
          reminderMonth,
          reminderChannel
        );
        if (existingDedupeKeys.has(dedupeKey)) continue;

        const centerName = centerSettings.centerName || t.centerDefaultName;
        const paymentDay = Math.min(
          30,
          Math.max(
            MONTHLY_PAYMENT_WINDOW_START_DAY,
            Number(centerSettings.reminderDayOfMonth) || MONTHLY_PAYMENT_WINDOW_START_DAY
          )
        );
        const message = formatMonthlyPaymentReminderMessage({
          lang,
          fullName: row.member.fullName,
          memberId: row.member.memberId,
          centerName,
          ethiopianMonth: reminderMonth,
          ethiopianYear: reminderYear,
          amountETBFormatted: formatETB(row.remainingAmountETB),
          paymentDay,
        });

        toCreate.push({
          recipientMemberId: row.member.memberId,
          recipientName: row.member.fullName,
          eventType: 'monthly_reminder',
          channel: reminderChannel,
          title: `${reminderMonth} ${reminderYear} E.C. — ${row.member.fullName}`,
          message,
          dedupeKey,
          deliveryStatus: 'recorded',
          read: false,
          ethiopianMonth: reminderMonth,
          ethiopianYear: reminderYear,
        });
      }

      if (toCreate.length === 0) {
        setNotice({
          text:
            lang === 'om'
              ? `Yaadachiisni haaraan hin jiru (hundi kaffalameera ykn duraan qophaa’eera).`
              : `No new reminders needed — all unpaid members already have a reminder for ${reminderMonth} ${reminderYear} E.C. via ${reminderChannel}.`,
        });
      } else {
        const created = await onCreateNotifications(toCreate);
        setNotice({
          text:
            lang === 'om'
              ? `Yaadachiisni haaraan ${created} (${reminderMonth} ${reminderYear} E.C.) qophaa’eera.`
              : `Created ${created} monthly reminder(s) for ${reminderMonth} ${reminderYear} E.C.`,
        });
      }
    } finally {
      setGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-6 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 rounded bg-slate-100 dark:bg-[#1E293B] animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Deduplicated Reminder Generator */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#C6A15B]" />
              <span>{t.notifications.title}</span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 text-[11px] font-mono-tabular font-bold">
                  {unreadCount}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t.notifications.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setUnreadOnly((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                unreadOnly
                  ? 'border-[#14243A] bg-[#14243A] text-white'
                  : 'border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-200'
              }`}
            >
              {lang === 'om' ? 'Hin Dubbifamin Qofa' : 'Unread Only'} ({unreadCount})
            </button>

            {canWrite && unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllReadClick()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>
                  {markingAll ? '...' : `${t.notifications.markAllRead} (${unreadCount})`}
                </span>
              </button>
            )}

            {canDelete && readCount > 0 && (
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmClearMode('read')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {t.notifications.deleteReadBtn} ({readCount})
                </span>
              </button>
            )}

            {canDelete && notifications.length > 0 && (
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmClearMode('all')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {t.notifications.deleteAllBtn} ({notifications.length})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Inline Two-Step Delete Confirmation (No window.confirm) */}
        {canDelete && confirmClearMode && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-900 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                {t.notifications.confirmDeleteAllTitle} (
                {confirmClearMode === 'read' ? readCount : notifications.length})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmBulkDelete()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingBusy ? '...' : t.notifications.confirmDeleteBtn}</span>
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmClearMode(null)}
                className="rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                {t.notifications.cancelBtn}
              </button>
            </div>
          </div>
        )}

        {/* High-Value Pending Verification Desktop Alerts Configuration */}
        {canManageDesktopAlerts && desktopAlertsConfig && onUpdateDesktopAlertsConfig && (
          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/80 dark:bg-[#0B1120] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#203B5B]/10 dark:bg-[#203B5B] flex items-center justify-center shrink-0 mt-0.5">
                <BellRing className="w-4 h-4 text-[#203B5B] dark:text-[#E7D5AC]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-xs font-bold text-slate-900 dark:text-white">
                    {t.desktopAlerts.title}
                  </strong>
                  {notificationPermission === 'granted' && desktopAlertsConfig.enabled && (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      · {t.desktopAlerts.enabledLabel}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {notificationPermission === 'unsupported'
                    ? t.desktopAlerts.unsupportedHint
                    : notificationPermission === 'denied'
                    ? t.desktopAlerts.deniedHint
                    : t.desktopAlerts.desc}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold whitespace-nowrap">
                  {t.desktopAlerts.thresholdLabel}
                </span>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={desktopAlertsConfig.thresholdETB}
                  onChange={(e) =>
                    onUpdateDesktopAlertsConfig({
                      ...desktopAlertsConfig,
                      thresholdETB: Math.max(100, Number(e.target.value) || 5000),
                    })
                  }
                  className="w-24 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs font-mono-tabular text-slate-900 dark:text-white"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={desktopAlertsConfig.enabled}
                  onChange={(e) =>
                    onUpdateDesktopAlertsConfig({
                      ...desktopAlertsConfig,
                      enabled: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>{t.desktopAlerts.enabledLabel}</span>
              </label>

              {notificationPermission === 'default' && onRequestDesktopPermission && (
                <button
                  type="button"
                  onClick={() => void onRequestDesktopPermission()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  <BellRing className="w-3.5 h-3.5 text-[#E7D5AC]" />
                  <span>{t.desktopAlerts.enableBtn}</span>
                </button>
              )}

              {notificationPermission === 'granted' && onTestDesktopNotification && (
                <button
                  type="button"
                  onClick={() => {
                    const fired = onTestDesktopNotification();
                    if (fired) {
                      setNotice({ text: t.desktopAlerts.testSentNotice });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                >
                  <Bell className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>{t.desktopAlerts.testBtn}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {canWrite && (
          <div className="rounded-xl border border-[#C6A15B]/35 bg-amber-50/40 dark:bg-[#0B1120] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <strong className="text-[#14243A] dark:text-[#E7D5AC] block">
                {t.notifications.sendRemindersBtn}
              </strong>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t.notifications.dedupeNotice}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reminderMonth}
                onChange={(e) => setReminderMonth(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
              >
                {ETHIOPIAN_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={2010}
                max={2050}
                value={reminderYear}
                onChange={(e) => setReminderYear(Number(e.target.value) || currentEth.year)}
                className="w-20 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-800 dark:text-slate-200"
              />
              <select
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
                disabled={generating}
                onClick={() => void handleGenerateMonthlyReminders()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#14243A] hover:bg-[#203B5B] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>{generating ? '...' : t.notifications.sendRemindersBtn}</span>
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
            <span>{notice.text}</span>
            {notice.actionUrl && notice.actionLabel && (
              <a
                href={notice.actionUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
              >
                <span>{notice.actionLabel}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {/* Channel Filters + WhatsApp/Telegram Text vs PNG Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120] w-fit">
            {(['all', 'website', 'whatsapp', 'telegram', 'email', 'sms'] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                  channelFilter === ch
                    ? 'bg-white dark:bg-[#1E293B] text-[#14243A] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {ch === 'all' ? t.labels.allStatuses : ch}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {t.notifications.sendFormatLabel}:
            </span>
            <div
              className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-100/80 dark:bg-[#0B1120] p-0.5 text-[11px] font-semibold"
              role="group"
              aria-label={t.notifications.sendFormatLabel}
            >
              <button
                type="button"
                onClick={() => handleChangeSendMode('text')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sendMode === 'text'
                    ? 'bg-[#203B5B] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MessageCircle className="w-3 h-3" />
                <span>{t.notifications.sendFormatText}</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeSendMode('png')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sendMode === 'png'
                    ? 'bg-[#203B5B] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ImageIcon className="w-3 h-3" />
                <span>{t.notifications.sendFormatPng}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Select All & Multi-Channel Auto-Dispatch Toolbar */}
        {filtered.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/90 dark:bg-[#0B1120] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] transition-colors whitespace-nowrap shrink-0"
              >
                {allFilteredSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-400" />
                )}
                <span>
                  {allFilteredSelected ? t.notifications.deselectAll : t.notifications.selectAll} (
                  {filtered.length})
                </span>
              </button>

              {selectedNotifications.length > 0 && (
                <span className="text-xs font-semibold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC] whitespace-nowrap">
                  {selectedNotifications.length} {t.notifications.selectedCountLabel}
                </span>
              )}
            </div>

            {selectedNotifications.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startBatchDispatch('sms')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#E7D5AC]" />
                  <span>{t.notifications.autoSendSmsBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void startBatchDispatch('telegram')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t.notifications.sendSelectedTelegramBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void startBatchDispatch('whatsapp')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{t.notifications.sendSelectedWhatsappBtn}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Batch Dispatch Queue Runner (Safe non-popup-blocked progressive sending) */}
        {batchQueue && (
          <div className="rounded-xl border border-[#C6A15B]/60 bg-[#203B5B]/5 dark:bg-[#0B1120] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#14243A] dark:text-[#E7D5AC] flex flex-wrap items-center gap-2">
                <span>
                  {t.notifications.batchQueueTitle} · {batchQueue.channel.toUpperCase()} (
                  {batchQueue.items.filter((it) => it.dispatched).length}/{batchQueue.items.length})
                </span>
                {batchQueue.skippedCount > 0 && (
                  <span className="text-[11px] font-normal text-amber-700 dark:text-amber-300">
                    · {batchQueue.skippedCount} {t.notifications.batchMissingContact}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {batchQueue.channel === 'sms' && batchQueue.bulkSmsHref && (
                  <a
                    href={batchQueue.bulkSmsHref}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="w-3 h-3 text-[#E7D5AC]" />
                    <span>{t.notifications.autoSendSmsBtn}</span>
                  </a>
                )}
                {canWrite && onMarkNotificationsSent && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllQueueSent()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                  >
                    <CheckCheck className="w-3 h-3" />
                    <span>{t.notifications.batchMarkSentBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setBatchQueue(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <X className="w-3 h-3" />
                  <span>{t.notifications.batchCloseBtn}</span>
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 dark:divide-[#1E293B] rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A]">
              {batchQueue.items.map((item, idx) => (
                <div
                  key={item.notification.id}
                  className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
                    item.dispatched
                      ? 'opacity-60'
                      : idx === batchQueue.cursor
                      ? 'bg-amber-50/50 dark:bg-amber-950/15'
                      : ''
                  }`}
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular text-[11px] text-slate-400">#{idx + 1}</span>
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {item.recipientLabel}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                      {item.contactLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.dispatched ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Sent</span>
                      </span>
                    ) : (
                      <a
                        href={item.url}
                        target={batchQueue.channel === 'sms' ? undefined : '_blank'}
                        rel={batchQueue.channel === 'sms' ? undefined : 'noopener noreferrer'}
                        onClick={() => void handleAdvanceBatchQueueItem(idx)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#203B5B] hover:bg-[#14243A] px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                      >
                        <span>{t.notifications.batchLaunchNextBtn}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Notification Feed */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {t.notifications.empty}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
            {filtered.map((n) => {
              const member = n.recipientMemberId ? memberMap.get(n.recipientMemberId) : undefined;
              const targets = buildMemberNotificationDispatchTargets(
                member,
                n.message,
                centerSettings.centerName || 'Al-Furqaan'
              );
              const mailHref = member?.email
                ? `mailto:${member.email}?subject=${encodeURIComponent(n.title)}&body=${encodeURIComponent(n.message)}`
                : '';
              const isSelected = selectedIds.has(n.id);
              const lowerText = `${n.title} ${n.message}`.toLowerCase();
              const isPaidNotice = n.eventType === 'payment_verified';
              const isApprovedNotice =
                n.eventType === 'pledge_registered' ||
                n.eventType === 'pledge_amended' ||
                n.eventType === 'pledge_status_changed';
              const isUrgentNotice =
                n.eventType === 'outstanding_reminder' ||
                (!n.read && n.eventType === 'monthly_reminder') ||
                /urgent|ariifachiis|overdue|yeroo darbe/.test(lowerText);
              const noticeStampLabel = isPaidNotice
                ? lang === 'om'
                  ? 'KAFFALAME'
                  : 'PAID'
                : isUrgentNotice
                ? lang === 'om'
                  ? 'ARIIFACHIISAA'
                  : 'URGENT'
                : isApprovedNotice
                ? lang === 'om'
                  ? 'MIRKANAA’E'
                  : 'APPROVED'
                : '';

              return (
                <div
                  key={n.id}
                  className={`relative overflow-hidden p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isSelected
                      ? 'bg-amber-50/50 dark:bg-amber-950/15'
                      : n.read
                      ? 'bg-white dark:bg-[#0F172A]'
                      : 'bg-blue-50/40 dark:bg-blue-950/20'
                  }`}
                >
                  {noticeStampLabel && (
                    <div className="absolute -bottom-2 right-3 z-0 pointer-events-none select-none hidden sm:block">
                      <AlFurqaanRedStamp
                        size={54}
                        opacity={0.14}
                        tilted={true}
                        label={noticeStampLabel}
                      />
                    </div>
                  )}
                  <div className="relative z-10 flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleSelectId(n.id)}
                      aria-label={isSelected ? t.notifications.deselectAll : t.notifications.selectAll}
                      className="mt-0.5 text-slate-400 hover:text-[#14243A] dark:hover:text-white shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {!n.read && (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        )}
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {n.title}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#1E293B] text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                          {n.channel}
                        </span>
                        {n.deliveryStatus === 'sent' && (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                            SENT
                          </span>
                        )}
                        {n.recipientMemberId && (
                          <span className="font-mono-tabular text-[11px] text-slate-500">
                            {n.recipientMemberId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono-tabular text-slate-400">
                        <span>{formatEthiopianDate(n.createdAt, { includeTime: true, fallback: '' })}</span>
                        {targets.hasPhone && (
                          <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-300">
                            <Phone className="w-2.5 h-2.5" />
                            {targets.registeredPhone}
                          </span>
                        )}
                        {targets.hasTelegramUsername && (
                          <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                            <Send className="w-2.5 h-2.5" />
                            {targets.telegramUsername}
                          </span>
                        )}
                        {targets.hasWhatsApp && member?.whatsappPhone && (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <MessageCircle className="w-2.5 h-2.5" />
                            {targets.whatsappPhone}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="relative z-10 flex flex-wrap items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
                    <button
                      type="button"
                      disabled={pngBusyId === n.id}
                      onClick={() => void handleDownloadIdPng(n, member)}
                      title="CR80 ID Card PNG (85.6mm x 54mm)"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C6A15B]/60 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-[#0B1F3A] dark:text-[#E7D5AC] hover:bg-amber-100/80 dark:hover:bg-amber-900/40 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      <span>{pngBusyId === n.id ? '...' : t.notifications.downloadIdPng}</span>
                    </button>
                    <button
                      type="button"
                      disabled={pngBusyId === n.id}
                      onClick={() => void handleShareIdPng(n, member)}
                      title="Share or save CR80 ID-Card PNG"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#1E3A8A]/35 bg-blue-50/70 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <ImageIcon className="w-3 h-3" />
                      <span>{t.notifications.shareIdPng}</span>
                    </button>

                    {targets.hasPhone && (
                      <a
                        href={targets.smsUrl}
                        onClick={() => {
                          if (canWrite && onMarkNotificationsSent) {
                            void onMarkNotificationsSent([n]);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50/80 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 whitespace-nowrap shrink-0"
                      >
                        <MessageSquare className="w-3 h-3 text-[#C6A15B]" />
                        <span>{t.notifications.smsBtn}</span>
                      </a>
                    )}

                    {sendMode === 'text' ? (
                      <>
                        <a
                          href={targets.whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (canWrite && onMarkNotificationsSent) {
                              void onMarkNotificationsSent([n]);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>WhatsApp · Text</span>
                          <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                        </a>
                        <a
                          href={targets.telegramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (canWrite && onMarkNotificationsSent) {
                              void onMarkNotificationsSent([n]);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 px-2.5 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {targets.hasTelegramUsername
                              ? `Telegram (${targets.telegramUsername})`
                              : 'Telegram · Text'}
                          </span>
                          <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                        </a>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={pngBusyId === n.id}
                          onClick={() =>
                            void handleSendChannelPng(
                              n,
                              member,
                              'whatsapp',
                              targets.whatsappUrl,
                              targets.telegramUrl
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-600/10 dark:bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>{pngBusyId === n.id ? '...' : 'WhatsApp · PNG'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={pngBusyId === n.id}
                          onClick={() =>
                            void handleSendChannelPng(
                              n,
                              member,
                              'telegram',
                              targets.whatsappUrl,
                              targets.telegramUrl
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-600/10 dark:bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-800 dark:text-sky-300 hover:bg-sky-600/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>{pngBusyId === n.id ? '...' : 'Telegram · PNG'}</span>
                        </button>
                      </>
                    )}

                    {mailHref && (
                      <a
                        href={mailHref}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Email</span>
                      </a>
                    )}
                    {canWrite && !n.read && (
                      <button
                        type="button"
                        onClick={() => void onMarkAsRead(n)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
                      >
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>{t.notifications.markRead}</span>
                      </button>
                    )}
                    {n.read && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 px-1.5">
                        <CheckCheck className="w-3 h-3" />
                      </span>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        disabled={deletingBusy}
                        onClick={() => void handleDeleteSingle(n)}
                        title={t.notifications.deleteSingle}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200/80 dark:border-rose-900/50 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
