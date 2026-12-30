import { Contribution, formatETB } from '../types';
import { Language } from '../i18n';

export const DEFAULT_HIGH_VALUE_THRESHOLD_ETB = 5000;
export const DESKTOP_ALERTS_STORAGE_KEY = 'alfurqaan_desktop_alerts_config_v1';
const LOGO_ICON_PATH = '/assets/aistudio/loog_6003b99d.jpg';

export type DesktopNotificationPermissionState =
  | NotificationPermission
  | 'unsupported';

export interface DesktopAlertsConfig {
  enabled: boolean;
  thresholdETB: number;
}

export function loadDesktopAlertsConfig(): DesktopAlertsConfig {
  const fallback: DesktopAlertsConfig = {
    enabled: true,
    thresholdETB: DEFAULT_HIGH_VALUE_THRESHOLD_ETB,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(DESKTOP_ALERTS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DesktopAlertsConfig>;
    const threshold = Number(parsed.thresholdETB);
    return {
      enabled: parsed.enabled !== false,
      thresholdETB:
        Number.isFinite(threshold) && threshold >= 100
          ? Math.round(threshold)
          : DEFAULT_HIGH_VALUE_THRESHOLD_ETB,
    };
  } catch {
    return fallback;
  }
}

export function saveDesktopAlertsConfig(config: DesktopAlertsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const clean: DesktopAlertsConfig = {
      enabled: Boolean(config.enabled),
      thresholdETB: Math.max(100, Math.round(Number(config.thresholdETB) || DEFAULT_HIGH_VALUE_THRESHOLD_ETB)),
    };
    window.localStorage.setItem(DESKTOP_ALERTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}

export function isDesktopNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.Notification === 'function';
}

export function getDesktopNotificationPermission(): DesktopNotificationPermissionState {
  if (!isDesktopNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export async function requestDesktopNotificationPermission(): Promise<DesktopNotificationPermissionState> {
  if (!isDesktopNotificationSupported()) return 'unsupported';
  try {
    const permission = await window.Notification.requestPermission();
    return permission;
  } catch {
    return getDesktopNotificationPermission();
  }
}

export interface DetectHighValuePendingResult {
  triggered: Contribution[];
  nextSeenIds: Set<string>;
}

/**
 * Pure detector that identifies newly arrived (or newly escalated) high-value contributions
 * in `pending` verification state, deduplicating against previously observed IDs.
 */
export function detectNewHighValuePendingPayments(params: {
  previousContributions: Contribution[];
  nextContributions: Contribution[];
  thresholdETB: number;
  seenAlertedIds?: Iterable<string>;
}): DetectHighValuePendingResult {
  const { previousContributions, nextContributions, thresholdETB, seenAlertedIds } = params;
  const safeThreshold = Math.max(1, Number(thresholdETB) || DEFAULT_HIGH_VALUE_THRESHOLD_ETB);

  const prevMap = new Map<string, Contribution>();
  for (const prev of previousContributions) {
    prevMap.set(prev.id, prev);
  }

  const nextSeenIds = new Set<string>(seenAlertedIds || []);
  const triggered: Contribution[] = [];

  for (const item of nextContributions) {
    if (item.status !== 'pending') continue;
    if ((Number(item.amountETB) || 0) < safeThreshold) continue;

    const prev = prevMap.get(item.id);
    const wasAlreadyHighValuePending =
      Boolean(prev) &&
      prev?.status === 'pending' &&
      (Number(prev.amountETB) || 0) >= safeThreshold;

    if (!wasAlreadyHighValuePending && !nextSeenIds.has(item.id)) {
      triggered.push(item);
      nextSeenIds.add(item.id);
    }
  }

  return { triggered, nextSeenIds };
}

export function triggerHighValuePendingDesktopNotification(params: {
  contribution: Contribution;
  centerName: string;
  lang: Language;
  onSelect?: (contribution: Contribution) => void;
}): boolean {
  if (!isDesktopNotificationSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;

  const { contribution, centerName, lang, onSelect } = params;
  const amountStr = formatETB(contribution.amountETB);
  const title =
    lang === 'om'
      ? `Kaffaltii Guddaan Mirkaneessa Eega · ${amountStr}`
      : `High-Value Payment Pending Verification · ${amountStr}`;

  const body =
    lang === 'om'
      ? `${contribution.memberName} (${contribution.memberId}) — ${amountStr} (${contribution.ethiopianMonth} ${contribution.ethiopianYear} E.C. · ${contribution.receiptNumber}). ${centerName}`
      : `${contribution.memberName} (${contribution.memberId}) submitted ${amountStr} for ${contribution.ethiopianMonth} ${contribution.ethiopianYear} E.C. (${contribution.receiptNumber}). Click to review in ${centerName}.`;

  try {
    const notification = new window.Notification(title, {
      body,
      icon: LOGO_ICON_PATH,
      badge: LOGO_ICON_PATH,
      tag: `alf-high-value-pending-${contribution.id}`,
      requireInteraction: false,
    });

    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      onSelect?.(contribution);
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function triggerTestDesktopNotification(params: {
  thresholdETB: number;
  centerName: string;
  lang: Language;
  onClick?: () => void;
}): boolean {
  if (!isDesktopNotificationSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;

  const { thresholdETB, centerName, lang, onClick } = params;
  const thresholdStr = formatETB(thresholdETB);
  const title =
    lang === 'om'
      ? `Beeksisa Kompiitaraa Hojjechaa Jira — ${centerName}`
      : `Desktop Alerts Active — ${centerName}`;
  const body =
    lang === 'om'
      ? `Kaffaltiin haaraan >= ${thresholdStr} mirkaneessa eegaa yoo galmaa'e beeksisa akkanaa isiniif ergama.`
      : `You will receive native desktop alerts whenever a new pending payment >= ${thresholdStr} arrives for verification.`;

  try {
    const notification = new window.Notification(title, {
      body,
      icon: LOGO_ICON_PATH,
      tag: 'alf-high-value-test',
    });
    notification.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      onClick?.();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}
