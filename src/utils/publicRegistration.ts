import {
  Member,
  MemberCategory,
  MemberGender,
  MemberStatus,
  SCHEMA_LIMITS,
  getCurrentEthiopianDate,
  sanitizeDocId,
} from '../types';

export interface PublicRegistrationInput {
  fullName: string;
  phoneNumber: string;
  altPhoneNumber?: string;
  gender?: MemberGender;
  email?: string;
  memberAccountEmail?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  monthlyPledgeETB: number;
  status: MemberStatus;
  category?: MemberCategory;
  city?: string;
  kebele?: string;
  registrationDate?: string;
  notes?: string;
}

export interface ValidatedPublicRegistrationPayload {
  docId: string;
  payload: {
    referenceCode: string;
    fullName: string;
    phoneNumber: string;
    altPhoneNumber?: string;
    gender?: MemberGender;
    email?: string;
    memberAccountEmail?: string;
    telegramUsername?: string;
    whatsappPhone?: string;
    monthlyPledgeETB: number;
    status: Exclude<MemberStatus, 'suspended'>;
    category?: MemberCategory;
    city?: string;
    kebele?: string;
    registrationDate?: string;
    notes?: string;
    inviteToken?: string;
    source: 'public_link';
    reviewStatus: 'pending_review';
    submittedByUid?: string;
    createdAt: string;
  };
}

const ALLOWED_STATUSES: ReadonlySet<Exclude<MemberStatus, 'suspended'>> = new Set([
  'monthly',
  'semi_annual',
  'annual',
  'active',
  'inactive',
]);

const ALLOWED_CATEGORIES: ReadonlySet<MemberCategory> = new Set([
  'student',
  'merchant',
  'gov_employee',
  'self_employed',
  'ngo',
  'other',
  'teacher',
  'supporter',
]);

const ALLOWED_GENDERS: ReadonlySet<MemberGender> = new Set(['male', 'female', 'unspecified']);

function generateShortRandomCode(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function buildPublicRegistrationIds(now: Date = new Date()): {
  docId: string;
  referenceCode: string;
} {
  const eth = getCurrentEthiopianDate(now);
  const rand = generateShortRandomCode(6);
  const stamp = now.getTime().toString(36).toUpperCase().slice(-4);
  const referenceCode = `ALF-REG-${eth.year}-${rand}`.slice(0, SCHEMA_LIMITS.PUBLIC_REG_REF);
  const docId = sanitizeDocId(`PREG-${eth.year}-${stamp}-${rand}`);
  return { docId, referenceCode };
}

export function buildPublicRegistrationPayload(
  input: PublicRegistrationInput,
  options?: {
    inviteToken?: string | null;
    submittedByUid?: string | null;
    now?: Date;
  }
): ValidatedPublicRegistrationPayload {
  const now = options?.now ?? new Date();
  const createdAt = now.toISOString().slice(0, 64);

  const fullName = (input.fullName || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
  const phoneNumber = (input.phoneNumber || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
  if (fullName.length < 2) {
    throw new Error('Full name must be at least 2 characters.');
  }
  if (phoneNumber.length < 6) {
    throw new Error('Phone number must be at least 6 characters.');
  }

  const rawPledge = Number(input.monthlyPledgeETB);
  const monthlyPledgeETB =
    Number.isFinite(rawPledge) && rawPledge >= 0
      ? Math.min(SCHEMA_LIMITS.MAX_TARGET_ETB, Math.round(rawPledge * 100) / 100)
      : 0;

  const normalizedStatus: Exclude<MemberStatus, 'suspended'> =
    input.status !== 'suspended' && ALLOWED_STATUSES.has(input.status) ? input.status : 'monthly';

  const { docId, referenceCode } = buildPublicRegistrationIds(now);

  const payload: ValidatedPublicRegistrationPayload['payload'] = {
    referenceCode,
    fullName,
    phoneNumber,
    monthlyPledgeETB,
    status: normalizedStatus,
    source: 'public_link',
    reviewStatus: 'pending_review',
    createdAt,
  };

  const altPhoneNumber = (input.altPhoneNumber || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
  if (altPhoneNumber) payload.altPhoneNumber = altPhoneNumber;

  if (input.gender && ALLOWED_GENDERS.has(input.gender)) {
    payload.gender = input.gender;
  }

  const email = (input.email || '').trim().toLowerCase().slice(0, SCHEMA_LIMITS.MEMBER_EMAIL);
  if (email) payload.email = email;

  const memberAccountEmail = (input.memberAccountEmail || '')
    .trim()
    .toLowerCase()
    .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL);
  if (memberAccountEmail) payload.memberAccountEmail = memberAccountEmail;

  const telegramUsername = (input.telegramUsername || '')
    .trim()
    .slice(0, SCHEMA_LIMITS.MEMBER_TELEGRAM);
  if (telegramUsername) payload.telegramUsername = telegramUsername;

  const whatsappPhone = (input.whatsappPhone || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
  if (whatsappPhone) payload.whatsappPhone = whatsappPhone;

  if (input.category && ALLOWED_CATEGORIES.has(input.category)) {
    payload.category = input.category;
  }

  const city = (input.city || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_CITY);
  if (city) payload.city = city;

  const kebele = (input.kebele || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_KEBELE);
  if (kebele) payload.kebele = kebele;

  const registrationDate = (input.registrationDate || createdAt.slice(0, 10)).trim().slice(0, 64);
  if (registrationDate) payload.registrationDate = registrationDate;

  const notes = (input.notes || '').trim().slice(0, SCHEMA_LIMITS.MEMBER_NOTES);
  if (notes) payload.notes = notes;

  const inviteToken = (options?.inviteToken || '')
    .trim()
    .slice(0, SCHEMA_LIMITS.PUBLIC_REG_INVITE_TOKEN);
  if (inviteToken) payload.inviteToken = inviteToken;

  const uid = (options?.submittedByUid || '').trim().slice(0, 128);
  if (uid) payload.submittedByUid = uid;

  return { docId, payload };
}

export function buildMemberNotesFromPublicReg(
  existingNotes: string | undefined,
  referenceCode: string
): string {
  const tag = `Ref: ${referenceCode}`;
  const clean = (existingNotes || '').trim();
  const combined = clean ? `${clean} (${tag})` : `Public link registration (${tag})`;
  return combined.slice(0, SCHEMA_LIMITS.MEMBER_NOTES);
}

export function isDuplicatePhoneInMembers(
  members: Member[],
  phoneNumber: string
): Member | null {
  const digits = (phoneNumber || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  const tail = digits.slice(-9);
  return (
    members.find((m) => {
      const mDigits = (m.phoneNumber || '').replace(/\D/g, '');
      const altDigits = (m.altPhoneNumber || '').replace(/\D/g, '');
      return (
        (mDigits.length >= 7 && mDigits.slice(-9) === tail) ||
        (altDigits.length >= 7 && altDigits.slice(-9) === tail)
      );
    }) || null
  );
}
