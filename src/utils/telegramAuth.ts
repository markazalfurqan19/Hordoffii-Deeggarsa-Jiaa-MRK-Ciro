import { validateTelegramHandle } from './authUsername';

export interface TelegramDetectedIdentity {
  id: string;
  username: string; // normalized without @
  displayHandle: string; // @username
  fullName: string;
  firstName?: string;
  lastName?: string;
  photoUrl?: string;
  source: 'webapp' | 'widget' | 'hash_callback' | 'query_param';
  rawInitData?: string;
  authDate?: number;
  hash?: string;
}

export interface TelegramRawUser {
  id?: string | number;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
  auth_date?: number;
  hash?: string;
}

interface TelegramWebAppGlobal {
  ready?: () => void;
  expand?: () => void;
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramRawUser;
    start_param?: string;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppGlobal;
    };
    onAlFurqanTelegramAuth?: (user: TelegramRawUser) => void;
  }
}

export const TELEGRAM_BOT_STORAGE_KEY = 'alfurqaan_telegram_bot';
export const TELEGRAM_DETECTED_SESSION_KEY = 'alfurqaan_detected_tg_user';

export function normalizeTelegramBotUsername(raw?: string | null): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '')
    .replace(/^t\.me\//i, '')
    .split(/[/?#]/)[0]
    .replace(/^@+/, '')
    .trim();
  return /^[a-zA-Z0-9_]{3,32}$/.test(cleaned) ? cleaned : '';
}

export function getConfiguredTelegramBotUsername(inviteBot?: string | null): string {
  const fromInvite = normalizeTelegramBotUsername(inviteBot);
  if (fromInvite) return fromInvite;

  const fromEnv = normalizeTelegramBotUsername(
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_TELEGRAM_BOT_USERNAME
  );
  if (fromEnv) return fromEnv;

  if (typeof window !== 'undefined') {
    try {
      const fromStorage = normalizeTelegramBotUsername(
        window.localStorage.getItem(TELEGRAM_BOT_STORAGE_KEY)
      );
      if (fromStorage) return fromStorage;
    } catch {
      // ignore storage access errors
    }
  }
  return '';
}

export function saveConfiguredTelegramBotUsername(raw: string): string {
  const normalized = normalizeTelegramBotUsername(raw);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(TELEGRAM_BOT_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(TELEGRAM_BOT_STORAGE_KEY);
      }
    } catch {
      // ignore storage access errors
    }
  }
  return normalized;
}

export function normalizeTelegramRawUser(
  raw: TelegramRawUser | null | undefined,
  source: TelegramDetectedIdentity['source'],
  rawInitData?: string
): TelegramDetectedIdentity | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawUsername = typeof raw.username === 'string' ? raw.username : '';
  const handleCheck = validateTelegramHandle(rawUsername);
  if (!handleCheck.valid) return null;

  const firstName = typeof raw.first_name === 'string' ? raw.first_name.trim() : '';
  const lastName = typeof raw.last_name === 'string' ? raw.last_name.trim() : '';
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim() || handleCheck.normalized;

  return {
    id: raw.id !== undefined && raw.id !== null ? String(raw.id) : handleCheck.normalized,
    username: handleCheck.normalized,
    displayHandle: handleCheck.displayHandle,
    fullName,
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(typeof raw.photo_url === 'string' && raw.photo_url.trim()
      ? { photoUrl: raw.photo_url.trim() }
      : {}),
    source,
    ...(rawInitData ? { rawInitData } : {}),
    ...(typeof raw.auth_date === 'number' ? { authDate: raw.auth_date } : {}),
    ...(typeof raw.hash === 'string' && raw.hash ? { hash: raw.hash } : {}),
  };
}

function decodeBase64Json<T = unknown>(encoded: string): T | null {
  try {
    const padded =
      encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
    const decoded =
      typeof atob === 'function'
        ? decodeURIComponent(
            Array.from(atob(padded))
              .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
              .join('')
          )
        : Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

/**
 * Parses `#tgAuthResult=<base64_json>` returned by official Telegram Login Widget OAuth redirects
 * or Telegram WebApp `tgWebAppData` hash parameters.
 */
export function parseTelegramHashAuth(hashString: string): TelegramDetectedIdentity | null {
  const hash = (hashString || '').replace(/^#/, '').trim();
  if (!hash) return null;

  // 1. Official Telegram Login Widget redirect: #tgAuthResult=<base64>
  const hashParams = new URLSearchParams(hash);
  const tgAuthResult = hashParams.get('tgAuthResult');
  if (tgAuthResult) {
    const parsed = decodeBase64Json<TelegramRawUser>(tgAuthResult);
    const normalized = normalizeTelegramRawUser(parsed, 'hash_callback');
    if (normalized) return normalized;
  }

  // 2. Direct Telegram WebApp URL hash payload: #tgWebAppData=user%3D...
  const tgWebAppData = hashParams.get('tgWebAppData');
  if (tgWebAppData) {
    const dataParams = new URLSearchParams(tgWebAppData);
    const userJson = dataParams.get('user');
    if (userJson) {
      try {
        const parsedUser = JSON.parse(userJson) as TelegramRawUser;
        const normalized = normalizeTelegramRawUser(parsedUser, 'webapp', tgWebAppData);
        if (normalized) return normalized;
      } catch {
        // ignore invalid user JSON
      }
    }
  }

  return null;
}

/**
 * Parses URL query parameters when launched from a Telegram bot link (`tg_user` / `tg_username`).
 */
export function parseTelegramQueryAuth(searchString: string): TelegramDetectedIdentity | null {
  const params = new URLSearchParams(searchString || '');
  const rawUser = params.get('tg_user') || params.get('tg_username') || params.get('telegram');
  if (!rawUser) return null;

  const firstName = params.get('tg_first_name') || params.get('first_name') || '';
  const lastName = params.get('tg_last_name') || params.get('last_name') || '';
  const id = params.get('tg_id') || undefined;

  return normalizeTelegramRawUser(
    {
      id,
      username: rawUser,
      first_name: firstName,
      last_name: lastName,
    },
    'query_param'
  );
}

/**
 * Automatically detects the visitor's Telegram account from:
 * 1. Telegram WebApp / Mini App runtime (`window.Telegram.WebApp.initDataUnsafe.user`)
 * 2. Official Telegram OAuth hash (`#tgAuthResult=` or `#tgWebAppData=`)
 * 3. Signed Telegram Bot launch query params (`?tg_username=...`)
 * 4. Persisted sessionStorage result from an earlier widget callback in the same session
 */
export function detectAutomaticTelegramIdentity(): TelegramDetectedIdentity | null {
  if (typeof window === 'undefined') return null;

  // 1. Live Telegram WebApp / Mini App context
  const webApp = window.Telegram?.WebApp;
  if (webApp) {
    try {
      webApp.ready?.();
      webApp.expand?.();
    } catch {
      // ignore WebApp lifecycle errors outside Telegram
    }
    const webAppUser = normalizeTelegramRawUser(
      webApp.initDataUnsafe?.user,
      'webapp',
      webApp.initData
    );
    if (webAppUser) {
      persistDetectedTelegramIdentity(webAppUser);
      return webAppUser;
    }
  }

  // 2. Hash callback (#tgAuthResult / #tgWebAppData)
  const fromHash = parseTelegramHashAuth(window.location.hash);
  if (fromHash) {
    persistDetectedTelegramIdentity(fromHash);
    return fromHash;
  }

  // 3. Query params (?tg_user / ?tg_username)
  const fromQuery = parseTelegramQueryAuth(window.location.search);
  if (fromQuery) {
    persistDetectedTelegramIdentity(fromQuery);
    return fromQuery;
  }

  // 4. Session cache (e.g. captured before Firebase page transition)
  try {
    const cached = window.sessionStorage.getItem(TELEGRAM_DETECTED_SESSION_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as TelegramDetectedIdentity;
      if (parsed && parsed.username && validateTelegramHandle(parsed.username).valid) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }

  return null;
}

export function persistDetectedTelegramIdentity(identity: TelegramDetectedIdentity | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (identity) {
      window.sessionStorage.setItem(TELEGRAM_DETECTED_SESSION_KEY, JSON.stringify(identity));
    } else {
      window.sessionStorage.removeItem(TELEGRAM_DETECTED_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Generates a strong, deterministic-free random password for auto-Telegram quick signup
 * so members never need to manually enter a username or remember boilerplate credentials.
 */
export function generateAutoTelegramAccountSecret(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#';
  let result = 'Tg!';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(18);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i += 1) {
      result += alphabet[buf[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 18; i += 1) {
      result += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return result;
}

export type SocialRegistrationChannel = 'telegram' | 'whatsapp';

export interface WhatsAppDetectedIdentity {
  raw: string;
  digits: string;
  accountLink: string;
  displayValue: string;
  source: 'query_param';
}

export interface OperatorSocialContact {
  telegram: string;
  whatsapp: string;
}

export const OPERATOR_SOCIAL_STORAGE_PREFIX = 'alfurqaan_operator_social_';
const MAX_TELEGRAM_LEN = 64;
const MAX_WHATSAPP_LEN = 30;

export function formatTelegramAccountValue(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const fromUrl = trimmed.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{3,32})(?:[/?#].*)?$/i);
  if (fromUrl?.[1]) {
    const link = `https://t.me/${fromUrl[1]}`;
    return link.slice(0, MAX_TELEGRAM_LEN);
  }

  const stripped = trimmed.replace(/^@+/, '');
  if (/^[a-zA-Z0-9_]{3,32}$/.test(stripped)) {
    return `@${stripped}`.slice(0, MAX_TELEGRAM_LEN);
  }

  return trimmed.slice(0, MAX_TELEGRAM_LEN);
}

export function buildTelegramAccountLink(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const handle = normalizeTelegramBotUsername(trimmed);
  return handle ? `https://t.me/${handle}` : '';
}

function normalizePhoneDigitsForWhatsApp(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (/^0[79]\d{8}$/.test(digits)) {
    // Ethiopian local mobile format (09XXXXXXXX / 07XXXXXXXX) -> 251...
    digits = `251${digits.slice(1)}`;
  }
  return digits;
}

export function formatWhatsAppAccountValue(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const waUrlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com\/send\?.*?phone=)(\+?\d{6,16})/i
  );
  if (waUrlMatch?.[1]) {
    const digits = normalizePhoneDigitsForWhatsApp(waUrlMatch[1]);
    if (digits.length >= 6) {
      const link = `https://wa.me/${digits}`;
      return link.length <= MAX_WHATSAPP_LEN ? link : digits.slice(0, MAX_WHATSAPP_LEN);
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.slice(0, MAX_WHATSAPP_LEN);
  }

  const digits = normalizePhoneDigitsForWhatsApp(trimmed);
  if (digits.length >= 9) {
    const link = `https://wa.me/${digits}`;
    if (link.length <= MAX_WHATSAPP_LEN) return link;
  }

  return trimmed.slice(0, MAX_WHATSAPP_LEN);
}

export function buildWhatsAppAccountLink(raw?: string | null): string {
  const formatted = formatWhatsAppAccountValue(raw);
  if (!formatted) return '';
  if (/^https?:\/\/wa\.me\/\d{6,16}$/i.test(formatted)) {
    return formatted;
  }
  const digits = normalizePhoneDigitsForWhatsApp(formatted);
  return digits.length >= 9 && digits.length <= 16 ? `https://wa.me/${digits}` : '';
}

export function parseWhatsAppQueryIdentity(searchString: string): WhatsAppDetectedIdentity | null {
  const params = new URLSearchParams(searchString || '');
  const raw =
    params.get('wa') ||
    params.get('whatsapp') ||
    params.get('wa_phone') ||
    params.get('wa_link') ||
    '';
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const digits = normalizePhoneDigitsForWhatsApp(trimmed);
  if (digits.length < 7) return null;

  const accountLink = formatWhatsAppAccountValue(trimmed);
  return {
    raw: trimmed,
    digits,
    accountLink,
    displayValue: accountLink,
    source: 'query_param',
  };
}

export function detectSocialRegistrationChannel(options?: {
  hasTelegramWebApp?: boolean;
  search?: string;
  hash?: string;
  referrer?: string;
  userAgent?: string;
}): SocialRegistrationChannel | null {
  const isBrowser = typeof window !== 'undefined';
  const hasTelegramWebApp =
    options?.hasTelegramWebApp ??
    Boolean(
      isBrowser &&
        (window.Telegram?.WebApp?.initData || window.Telegram?.WebApp?.initDataUnsafe?.user)
    );
  const search = options?.search ?? (isBrowser ? window.location.search : '');
  const hash = options?.hash ?? (isBrowser ? window.location.hash : '');
  const referrer =
    options?.referrer ?? (typeof document !== 'undefined' ? document.referrer || '' : '');
  const userAgent =
    options?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');

  if (hasTelegramWebApp) return 'telegram';

  const hashLower = hash.toLowerCase();
  if (hashLower.includes('tgauthresult=') || hashLower.includes('tgwebappdata=')) {
    return 'telegram';
  }

  const params = new URLSearchParams(search || '');
  if (
    params.get('tg_user') ||
    params.get('tg_username') ||
    params.get('telegram') ||
    params.get('tgWebAppStartParam')
  ) {
    return 'telegram';
  }

  if (
    params.get('wa') ||
    params.get('whatsapp') ||
    params.get('wa_phone') ||
    params.get('wa_link')
  ) {
    return 'whatsapp';
  }

  const sourceTokens = [
    params.get('utm_source'),
    params.get('source'),
    params.get('via'),
    params.get('channel'),
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  if (sourceTokens.some((v) => v.includes('telegram') || v === 'tg')) return 'telegram';
  if (sourceTokens.some((v) => v.includes('whatsapp') || v === 'wa')) return 'whatsapp';

  const refLower = referrer.toLowerCase();
  if (refLower.includes('t.me') || refLower.includes('telegram.org') || refLower.includes('telegram.me')) {
    return 'telegram';
  }
  if (refLower.includes('wa.me') || refLower.includes('whatsapp.com')) {
    return 'whatsapp';
  }

  const uaLower = userAgent.toLowerCase();
  if (uaLower.includes('telegram')) return 'telegram';
  if (uaLower.includes('whatsapp')) return 'whatsapp';

  return null;
}

export function loadOperatorSocialContact(uid?: string | null): OperatorSocialContact {
  if (!uid || typeof window === 'undefined') {
    return { telegram: '', whatsapp: '' };
  }
  try {
    const raw = window.localStorage.getItem(`${OPERATOR_SOCIAL_STORAGE_PREFIX}${uid}`);
    if (!raw) return { telegram: '', whatsapp: '' };
    const parsed = JSON.parse(raw) as Partial<OperatorSocialContact>;
    return {
      telegram: typeof parsed.telegram === 'string' ? formatTelegramAccountValue(parsed.telegram) : '',
      whatsapp: typeof parsed.whatsapp === 'string' ? formatWhatsAppAccountValue(parsed.whatsapp) : '',
    };
  } catch {
    return { telegram: '', whatsapp: '' };
  }
}

export function saveOperatorSocialContact(
  uid: string | null | undefined,
  contact: { telegram?: string; whatsapp?: string }
): OperatorSocialContact {
  const existing = loadOperatorSocialContact(uid);
  const next: OperatorSocialContact = {
    telegram:
      contact.telegram !== undefined
        ? formatTelegramAccountValue(contact.telegram)
        : existing.telegram,
    whatsapp:
      contact.whatsapp !== undefined
        ? formatWhatsAppAccountValue(contact.whatsapp)
        : existing.whatsapp,
  };
  if (uid && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${OPERATOR_SOCIAL_STORAGE_PREFIX}${uid}`, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

