export const USERNAME_EMAIL_DOMAIN = 'users.alfurqaan.local';

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/;
export const TELEGRAM_HANDLE_REGEX = /^[a-z0-9_]{3,32}$/;

export type UsernameValidationError =
  | 'empty'
  | 'hasAt'
  | 'tooShort'
  | 'tooLong'
  | 'invalidChars';

export interface UsernameValidationResult {
  valid: boolean;
  normalized: string;
  errorKey?: UsernameValidationError;
}

export interface TelegramHandleValidationResult {
  valid: boolean;
  normalized: string;
  displayHandle: string;
  errorKey?: 'empty' | 'tooShort' | 'tooLong' | 'invalidChars';
}

export interface WhatsAppPhoneValidationResult {
  valid: boolean;
  digits: string;
  displayPhone: string;
  errorKey?: 'empty' | 'invalidPhone';
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function validateUsername(raw: string): UsernameValidationResult {
  const normalized = normalizeUsername(raw);
  if (!normalized) {
    return { valid: false, normalized, errorKey: 'empty' };
  }
  if (normalized.includes('@')) {
    return { valid: false, normalized, errorKey: 'hasAt' };
  }
  if (normalized.length < 3) {
    return { valid: false, normalized, errorKey: 'tooShort' };
  }
  if (normalized.length > 30) {
    return { valid: false, normalized, errorKey: 'tooLong' };
  }
  if (!USERNAME_REGEX.test(normalized)) {
    return { valid: false, normalized, errorKey: 'invalidChars' };
  }
  return { valid: true, normalized };
}

export function normalizeTelegramHandle(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '')
    .replace(/^t\.me\//i, '')
    .split(/[/?#]/)[0]
    .replace(/^@+/, '')
    .trim()
    .toLowerCase();
}

export function validateTelegramHandle(raw: string): TelegramHandleValidationResult {
  const normalized = normalizeTelegramHandle(raw);
  if (!normalized) {
    return { valid: false, normalized, displayHandle: '', errorKey: 'empty' };
  }
  if (normalized.length < 3) {
    return { valid: false, normalized, displayHandle: `@${normalized}`, errorKey: 'tooShort' };
  }
  if (normalized.length > 32) {
    return { valid: false, normalized, displayHandle: `@${normalized}`, errorKey: 'tooLong' };
  }
  if (!TELEGRAM_HANDLE_REGEX.test(normalized)) {
    return { valid: false, normalized, displayHandle: `@${normalized}`, errorKey: 'invalidChars' };
  }
  return {
    valid: true,
    normalized,
    displayHandle: `@${normalized}`,
  };
}

/**
 * Maps a validated Telegram handle to a 3–30 char synthetic username matching USERNAME_REGEX.
 */
export function telegramHandleToUsername(raw: string): string {
  const check = validateTelegramHandle(raw);
  if (!check.valid) {
    throw new Error(`Invalid Telegram username (${check.errorKey || 'invalid'})`);
  }
  let candidate = `tg.${check.normalized.slice(0, 27)}`;
  if (!/[a-z0-9]$/.test(candidate)) {
    candidate = `${candidate.slice(0, 29)}0`;
  }
  return candidate;
}

export function normalizeWhatsAppDigits(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('251') && digits.length >= 11) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `251${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith('9')) return `251${digits}`;
  return digits;
}

export function validateWhatsAppPhone(raw: string): WhatsAppPhoneValidationResult {
  const digits = normalizeWhatsAppDigits(raw);
  if (!(raw || '').trim()) {
    return { valid: false, digits: '', displayPhone: '', errorKey: 'empty' };
  }
  if (digits.length < 7 || digits.length > 15) {
    return { valid: false, digits, displayPhone: raw.trim(), errorKey: 'invalidPhone' };
  }
  return {
    valid: true,
    digits,
    displayPhone: `+${digits}`,
  };
}

/**
 * Maps a validated WhatsApp phone number to a 3–30 char synthetic username matching USERNAME_REGEX.
 */
export function whatsappPhoneToUsername(raw: string): string {
  const check = validateWhatsAppPhone(raw);
  if (!check.valid) {
    throw new Error(`Invalid WhatsApp phone (${check.errorKey || 'invalid'})`);
  }
  return `wa.${check.digits}`;
}

export function validateEmailAddress(raw: string): { valid: boolean; normalized: string } {
  const normalized = (raw || '').trim().toLowerCase();
  const valid =
    normalized.length >= 5 &&
    normalized.length <= 120 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) &&
    !normalized.endsWith(`@${USERNAME_EMAIL_DOMAIN}`);
  return { valid, normalized };
}

/**
 * Derives a valid Firestore `users/{uid}.username` for Google or Email Sign-Up profiles.
 */
export function emailToProfileUsername(email?: string | null, uid?: string): string {
  const prefix = (email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanUid = (uid || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  let candidate = (prefix.length >= 3 ? prefix : `u.${cleanUid || 'member'}`).slice(0, 30);
  if (!/^[a-z0-9]/.test(candidate)) candidate = `u${candidate.slice(1)}`;
  if (!/[a-z0-9]$/.test(candidate)) candidate = `${candidate.slice(0, 29)}1`;
  while (candidate.length < 3) candidate += '1';
  return candidate;
}

/**
 * Derives a valid Firestore `users/{uid}.username` for Google Sign-In profiles.
 */
export function googleUserToProfileUsername(email?: string | null, uid?: string): string {
  const prefix = (email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const cleanUid = (uid || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  let candidate = (prefix.length >= 3 ? prefix : `g.${cleanUid || 'member'}`).slice(0, 30);
  if (!/^[a-z0-9]/.test(candidate)) candidate = `g${candidate.slice(1)}`;
  if (!/[a-z0-9]$/.test(candidate)) candidate = `${candidate.slice(0, 29)}1`;
  while (candidate.length < 3) candidate += '1';
  return candidate;
}

export function usernameToAuthEmail(username: string): string {
  const check = validateUsername(username);
  if (!check.valid) {
    throw new Error(`Invalid username (${check.errorKey || 'invalid'})`);
  }
  return `${check.normalized}@${USERNAME_EMAIL_DOMAIN}`;
}

export function isPhoneLikeIdentifier(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function identifierToAuthEmail(
  identifier: string,
  methodHint?: 'auto' | 'telegram' | 'whatsapp' | 'username'
): string {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) {
    throw new Error('Identifier is required');
  }
  if (methodHint === 'telegram' || /^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\//i.test(trimmed)) {
    return usernameToAuthEmail(telegramHandleToUsername(trimmed));
  }
  if (methodHint === 'whatsapp' || (methodHint !== 'username' && isPhoneLikeIdentifier(trimmed))) {
    return usernameToAuthEmail(whatsappPhoneToUsername(trimmed));
  }
  if (trimmed.includes('@') && !trimmed.startsWith('@')) {
    return trimmed;
  }
  return usernameToAuthEmail(trimmed);
}

export function isSyntheticUsernameEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${USERNAME_EMAIL_DOMAIN}`);
}

export function formatAccountIdentifier(emailOrUsername?: string | null): string {
  if (!emailOrUsername) return '';
  const trimmed = emailOrUsername.trim();
  const suffix = `@${USERNAME_EMAIL_DOMAIN}`;
  if (trimmed.toLowerCase().endsWith(suffix)) {
    const local = trimmed.slice(0, -suffix.length);
    if (local.startsWith('tg.')) return `@${local.slice(3)}`;
    if (local.startsWith('wa.')) return `+${local.slice(3)}`;
    return `@${local}`;
  }
  return trimmed;
}
