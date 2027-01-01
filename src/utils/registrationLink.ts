import { Member, MemberCategory } from '../types';
import { Language } from '../i18n';
import {
  buildSmsDispatchUrl,
  buildTelegramDispatchUrl,
  buildWhatsAppDispatchUrl,
} from './financeEngine';

import { normalizeTelegramBotUsername } from './telegramAuth';

export interface MemberRegistrationLinkPayload {
  version: number;
  inviteId: string;
  centerName: string;
  defaultPledgeETB?: number;
  defaultCategory?: MemberCategory;
  telegramBotUsername?: string;
  createdAtIso: string;
}

const VALID_CATEGORIES = new Set<MemberCategory>([
  'student',
  'teacher',
  'supporter',
  'merchant',
  'gov_employee',
  'self_employed',
  'ngo',
  'other',
]);

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function generateRegistrationInviteId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(6);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i += 1) {
      code += alphabet[buf[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 6; i += 1) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `REG-${code}`;
}

export function buildMemberRegistrationToken(params: {
  centerName: string;
  defaultPledgeETB?: number;
  defaultCategory?: MemberCategory;
  telegramBotUsername?: string;
  inviteId?: string;
  createdAtIso?: string;
}): string {
  const compact: Record<string, unknown> = {
    v: 1,
    id: (params.inviteId || generateRegistrationInviteId()).slice(0, 24),
    c: (params.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan").slice(0, 120),
    ts: (params.createdAtIso || new Date().toISOString().slice(0, 10)).slice(0, 32),
  };

  if (
    typeof params.defaultPledgeETB === 'number' &&
    Number.isFinite(params.defaultPledgeETB) &&
    params.defaultPledgeETB > 0
  ) {
    compact.p = Math.round(params.defaultPledgeETB);
  }
  if (params.defaultCategory && VALID_CATEGORIES.has(params.defaultCategory)) {
    compact.cat = params.defaultCategory;
  }
  const cleanBot = normalizeTelegramBotUsername(params.telegramBotUsername);
  if (cleanBot) {
    compact.bot = cleanBot;
  }

  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  return toBase64Url(bytes);
}

export function buildMemberRegistrationUrl(params: {
  centerName: string;
  defaultPledgeETB?: number;
  defaultCategory?: MemberCategory;
  telegramBotUsername?: string;
  inviteId?: string;
  createdAtIso?: string;
  origin?: string;
}): string {
  const token = buildMemberRegistrationToken(params);
  const baseOrigin =
    params.origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://hordoffii-deeggarsa-ji-aa-markaz-al-furqaan.ai.studio/');
  const separator = baseOrigin.includes('?') ? '&' : '?';
  return `${baseOrigin}${separator}register=${token}`;
}

export function parseMemberRegistrationToken(
  rawToken: string | null | undefined
): MemberRegistrationLinkPayload | null {
  const token = (rawToken || '').trim();
  if (!token) return null;

  if (token === '1' || token === 'true' || token === 'new') {
    return {
      version: 1,
      inviteId: 'REG-OPEN',
      centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
      createdAtIso: new Date().toISOString().slice(0, 10),
    };
  }

  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(token));
    const parsed = JSON.parse(json) as {
      v?: unknown;
      id?: unknown;
      c?: unknown;
      p?: unknown;
      cat?: unknown;
      bot?: unknown;
      ts?: unknown;
    };
    const pledgeNum = Number(parsed.p);
    const catStr = typeof parsed.cat === 'string' ? (parsed.cat as MemberCategory) : undefined;
    const botStr =
      typeof parsed.bot === 'string' ? normalizeTelegramBotUsername(parsed.bot) : '';
    return {
      version: Number(parsed.v) || 1,
      inviteId:
        typeof parsed.id === 'string' && parsed.id.trim()
          ? parsed.id.trim().slice(0, 24)
          : 'REG-OPEN',
      centerName:
        typeof parsed.c === 'string' && parsed.c.trim()
          ? parsed.c.trim().slice(0, 120)
          : "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
      ...(Number.isFinite(pledgeNum) && pledgeNum > 0 ? { defaultPledgeETB: Math.round(pledgeNum) } : {}),
      ...(catStr && VALID_CATEGORIES.has(catStr) ? { defaultCategory: catStr } : {}),
      ...(botStr ? { telegramBotUsername: botStr } : {}),
      createdAtIso:
        typeof parsed.ts === 'string' && parsed.ts.trim()
          ? parsed.ts.trim().slice(0, 32)
          : new Date().toISOString().slice(0, 10),
    };
  } catch {
    return {
      version: 1,
      inviteId: token.slice(0, 24),
      centerName: "Giddu-gala Hifzii Qur'aanaa Al-Furqaan",
      createdAtIso: new Date().toISOString().slice(0, 10),
    };
  }
}

const HONORIFIC_PREFIX_RE =
  /^(obbo\/aadde|obbo|aadde|ustaaz|ustaz|sheekh|sheikh|sh\.|dr\.|haajii|haji|prof\.|eng\.)\b/i;

function formatMemberAddressedName(memberName: string, gender?: Member['gender']): string {
  const cleanName = memberName.trim();
  if (!cleanName) return 'Obbo/Aadde';
  if (HONORIFIC_PREFIX_RE.test(cleanName)) {
    return cleanName;
  }
  if (gender === 'male') return `Obbo ${cleanName}`;
  if (gender === 'female') return `Aadde ${cleanName}`;
  return `Obbo/Aadde ${cleanName}`;
}

export function buildIdReportShareMessage(params: {
  lang: Language;
  memberName: string;
  memberId: string;
  ethiopianYear: number;
  centerName: string;
  url: string;
  pngFileName?: string;
  gender?: Member['gender'];
}): string {
  const { lang, memberName, memberId, ethiopianYear, centerName, url, pngFileName, gender } = params;
  if (lang === 'om') {
    const addressedName = formatMemberAddressedName(memberName, gender);
    const cardLine = pngFileName ? `\nKaardii Gabaasa PNG (ID Size): ${pngFileName}` : '';
    return `Assalaamu Alaykum Wa Rahmatullaahi Wa Barakaatuh Kabajamoo Deeggaraa Markaz Al-Furqaan ${addressedName} (${memberId}), Haala Hirmaannaa Deeggarsa Markazaaf Ji'aan(${ethiopianYear} E.C.) Taasisaa Jirtanii Beekuuf/Hordofuuf Liinkii Gadi Kana Fayyadamuun(Tuquudhaan) Ilaalaa.${cardLine}\n\n${url}\n\nJazaakumullaahu Khayran.`;
  }
  const cardLine = pngFileName ? `\nID Report Card (PNG): ${pngFileName}` : '';
  return `Assalamu Alaikum ${memberName} (${memberId}), please open the verification link below to view your ${centerName} Member ID Donation Report for ${ethiopianYear} E.C.:${cardLine}\n\n${url}\n\nJazakumullahu Khayran.`;
}

export function buildNewMemberRegistrationShareMessage(params: {
  lang: Language;
  centerName: string;
  url: string;
}): string {
  const { lang, centerName, url } = params;
  if (lang === 'om') {
    return `Assalaamu Alaykum! Deeggarsa ${centerName} keessatti miseensa haaraa ta'uun galmaa'uuf liinkii armaan gadii tuqaa:\n\n${url}\n\nJazaakumullaahu Khayran.`;
  }
  return `Assalamu Alaikum! Please use the registration link below to join as a new supporter member of ${centerName}:\n\n${url}\n\nJazakumullahu Khayran.`;
}

export function buildLinkShareUrls(
  phone: string,
  message: string,
  telegramUsername?: string | null,
  shareTargetUrl?: string
): {
  whatsappUrl: string;
  telegramUrl: string;
  smsUrl: string;
} {
  return {
    whatsappUrl: buildWhatsAppDispatchUrl(phone, message),
    telegramUrl: buildTelegramDispatchUrl(shareTargetUrl || 'Al-Furqaan', message, telegramUsername),
    smsUrl: buildSmsDispatchUrl(phone, message),
  };
}
