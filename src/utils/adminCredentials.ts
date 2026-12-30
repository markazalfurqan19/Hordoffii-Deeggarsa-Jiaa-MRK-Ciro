import { Language } from '../i18n';
import { AdminRole, SCHEMA_LIMITS } from '../types';
import {
  emailToProfileUsername,
  formatAccountIdentifier,
  identifierToAuthEmail,
  validateEmailAddress,
  validateUsername,
} from './authUsername';

export interface ResolvedAdminAccount {
  valid: boolean;
  authEmail: string;
  displayIdentifier: string;
  isSyntheticUsername: boolean;
  profileUsername: string;
  errorKey?: 'empty' | 'invalid_email' | 'invalid_username';
}

export interface AdminLoginInviteDraft {
  authEmail: string;
  displayIdentifier: string;
  displayName?: string;
  password?: string;
  roleLabel: string;
  loginUrl: string;
  isSyntheticUsername: boolean;
  accountStatus: 'created' | 'already_exists' | 'role_only';
  emailVerificationSent?: boolean;
}

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%*-_';
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function secureRandomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

/**
 * Generates a strong random password using Web Crypto (never Math.random).
 * Avoids ambiguous characters (0/O, 1/l/I) so admins can type it reliably from messages.
 */
export function generateSecureAdminPassword(length = 12): string {
  const targetLen = Math.max(8, Math.min(32, Math.floor(length)));
  const chars: string[] = [
    UPPER[secureRandomIndex(UPPER.length)],
    LOWER[secureRandomIndex(LOWER.length)],
    DIGITS[secureRandomIndex(DIGITS.length)],
    SYMBOLS[secureRandomIndex(SYMBOLS.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(ALL_CHARS[secureRandomIndex(ALL_CHARS.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

/**
 * Resolves either a real email (e.g. staff@gmail.com) or a username
 * (e.g. ahmed.admin or @ahmed.admin) into a normalized Firebase Auth identifier.
 */
export function resolveAdminAccountInput(rawIdentifier: string): ResolvedAdminAccount {
  const trimmed = (rawIdentifier || '').trim().toLowerCase();
  if (!trimmed) {
    return {
      valid: false,
      authEmail: '',
      displayIdentifier: '',
      isSyntheticUsername: false,
      profileUsername: '',
      errorKey: 'empty',
    };
  }

  if (trimmed.includes('@') && !trimmed.startsWith('@')) {
    const emailCheck = validateEmailAddress(trimmed);
    if (!emailCheck.valid) {
      return {
        valid: false,
        authEmail: '',
        displayIdentifier: trimmed,
        isSyntheticUsername: false,
        profileUsername: '',
        errorKey: 'invalid_email',
      };
    }
    return {
      valid: true,
      authEmail: emailCheck.normalized.slice(0, SCHEMA_LIMITS.ADMIN_EMAIL),
      displayIdentifier: emailCheck.normalized,
      isSyntheticUsername: false,
      profileUsername: emailToProfileUsername(emailCheck.normalized),
    };
  }

  const userCheck = validateUsername(trimmed);
  if (!userCheck.valid) {
    return {
      valid: false,
      authEmail: '',
      displayIdentifier: trimmed,
      isSyntheticUsername: true,
      profileUsername: '',
      errorKey: 'invalid_username',
    };
  }

  const authEmail = identifierToAuthEmail(userCheck.normalized, 'username').slice(
    0,
    SCHEMA_LIMITS.ADMIN_EMAIL
  );
  return {
    valid: true,
    authEmail,
    displayIdentifier: formatAccountIdentifier(authEmail),
    isSyntheticUsername: true,
    profileUsername: userCheck.normalized,
  };
}

/**
 * Builds the login website URL with an optional prefilled username/email hint (never password).
 */
export function buildAdminLoginUrl(baseOrigin: string, displayIdentifier?: string): string {
  const origin = (baseOrigin || '').trim().replace(/\/+$/, '');
  const cleanId = (displayIdentifier || '').trim();
  if (!cleanId) return `${origin}/`;
  const params = new URLSearchParams({ login: cleanId });
  return `${origin}/?${params.toString()}`;
}

/**
 * Formats an invite message ready to copy or send via WhatsApp, Telegram, or SMS.
 * Never embeds a password in the URL; only includes password when explicitly provided in memory.
 */
export function buildAdminLoginInviteMessage(params: {
  lang: Language;
  centerName: string;
  loginUrl: string;
  identifier: string;
  password?: string;
  roleLabel: string;
  displayName?: string;
  isSyntheticUsername?: boolean;
}): string {
  const {
    lang,
    centerName,
    loginUrl,
    identifier,
    password,
    roleLabel,
    displayName,
    isSyntheticUsername,
  } = params;

  const cleanName = displayName?.trim();
  if (lang === 'om') {
    const lines = [
      `Assalaamu Alaikum${cleanName ? ` ${cleanName}` : ''},`,
      `Aangoon bulchiinsaa (${roleLabel}) ${centerName} keessatti isiniif kennameera.`,
      '',
      `Website itti seenamu: ${loginUrl}`,
      `${isSyntheticUsername ? 'Username' : 'Email / Username'}: ${identifier}`,
    ];
    if (password) {
      lines.push(`Password: ${password}`);
    }
    lines.push('');
    lines.push(
      password
        ? 'Maaloo seenaa booda password keessan eegumsaan qabadhaa. Seenuuf email/username Fi password armaan olii fayyadamaa.'
        : isSyntheticUsername
        ? 'Username Fi password keessaniin seenaa.'
        : 'Email armaan oliitiin Google ykn password keessaniin seenaa.'
    );
    return lines.join('\n');
  }

  const lines = [
    `Assalamu Alaikum${cleanName ? ` ${cleanName}` : ''},`,
    `You have been granted ${roleLabel} access for ${centerName}.`,
    '',
    `Website Login: ${loginUrl}`,
    `${isSyntheticUsername ? 'Username' : 'Email / Username'}: ${identifier}`,
  ];
  if (password) {
    lines.push(`Password: ${password}`);
  }
  lines.push('');
  lines.push(
    password
      ? 'Please keep your password private and sign in using the username/email and password above.'
      : isSyntheticUsername
      ? 'Sign in with your assigned username and password.'
      : 'Sign in with this email using Google or your password.'
  );
  return lines.join('\n');
}

export function buildAdminShareLinks(message: string, loginUrl?: string): {
  whatsappUrl: string;
  telegramUrl: string;
  smsUrl: string;
} {
  const encodedMsg = encodeURIComponent(message);
  const tgUrl = loginUrl
    ? `https://t.me/share/url?url=${encodeURIComponent(loginUrl)}&text=${encodedMsg}`
    : `https://t.me/share/url?text=${encodedMsg}`;
  return {
    whatsappUrl: `https://wa.me/?text=${encodedMsg}`,
    telegramUrl: tgUrl,
    smsUrl: `sms:?body=${encodedMsg}`,
  };
}

/**
 * Deduplicates admins list when both email-keyed and uid-keyed companion docs exist
 * for the same email address, preferring the email-keyed record for clean display.
 */
export function deduplicateAdminsByEmail(admins: AdminRole[]): AdminRole[] {
  const map = new Map<string, AdminRole>();
  for (const row of admins) {
    const key = (row.email || row.id).trim().toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, row);
      continue;
    }
    const rowIsEmailKey = row.id.trim().toLowerCase() === key;
    const existingIsEmailKey = existing.id.trim().toLowerCase() === key;
    if (rowIsEmailKey && !existingIsEmailKey) {
      map.set(key, row);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.email.localeCompare(b.email));
}
