import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  getCurrentEthiopianDate,
} from '../types';
import {
  MemberVerificationPayload,
  MonthCardVisualStatus,
  buildMemberVerificationPayload,
  parseMemberVerificationToken,
} from './memberVerification';
import { MemberSummaryReportRow } from './pdfGenerator';

export type LivePassPaymentStatus = 'paid_up' | 'partial' | 'unpaid_due' | 'upcoming';

/**
 * Zero-PII public lookup document stored at `/member_live_passes/{passKey}`.
 * Allows ANY previously sent verification link or payment link to reflect live
 * payment status updates without regenerating or re-sending a new URL.
 * Contains NO phone, email, home address, or private administrative notes.
 */
export interface MemberLivePassDoc {
  passKey: string;
  memberId: string;
  memberName: string;
  gender: Member['gender'];
  ethiopianYear: number;
  monthlyPledgeETB: number;
  annualPledgeETB: number;
  totalContributedETB: number;
  remainingPledgeETB: number;
  paidMonthsCount: number;
  progressPct: number;
  monthStatuses: MonthCardVisualStatus[];
  monthAmounts: number[];
  paymentStatus: LivePassPaymentStatus;
  latestReceiptNumber?: string;
  latestPaymentDate?: string;
  issuedDateIso: string;
  checksum: string;
  updatedAt: string;
  updatedBy: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const SHORT_PASS_KEY_RE = /^([a-zA-Z0-9-]+)_(\d{4})$/;
const VALID_MONTH_STATUSES = new Set<MonthCardVisualStatus>([
  'paid',
  'partial',
  'unpaid_due',
  'upcoming',
]);

/**
 * Sanitizes a memberId + Ethiopian year into a deterministic, Firestore-safe
 * document ID (`^[a-zA-Z0-9_-]{1,128}$`), e.g. `ALF-M-001_2019`.
 */
export function buildLivePassKey(memberId: string, ethiopianYear: number): string {
  const safeMemberId = (memberId || '')
    .trim()
    .replace(/[^a-zA-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  const safeYear = Math.max(2000, Math.min(2200, Math.round(Number(ethiopianYear) || 2019)));
  const key = `${safeMemberId || 'MEMBER'}_${safeYear}`;
  return VALID_ID_RE.test(key) ? key : `MEMBER_${safeYear}`;
}

/**
 * Extracts `{ memberId, ethiopianYear, passKey }` from either:
 *  - A legacy/standard base64url `?verify=<token>` snapshot URL token, OR
 *  - A short stable `?verify=<memberId>_<year>` live pass key.
 */
export function resolveLivePassRefFromVerifyParam(rawVerify: string): {
  memberId: string;
  ethiopianYear: number;
  passKey: string;
  isShortKey: boolean;
} | null {
  const trimmed = (rawVerify || '').trim();
  if (!trimmed) return null;

  const shortMatch = SHORT_PASS_KEY_RE.exec(trimmed);
  if (shortMatch) {
    const memberId = shortMatch[1];
    const ethiopianYear = Number(shortMatch[2]);
    if (ethiopianYear >= 2000 && ethiopianYear <= 2200) {
      return {
        memberId,
        ethiopianYear,
        passKey: buildLivePassKey(memberId, ethiopianYear),
        isShortKey: true,
      };
    }
  }

  const parsed = parseMemberVerificationToken(trimmed);
  if (parsed.validFormat && parsed.payload) {
    const { memberId, ethiopianYear } = parsed.payload;
    if (memberId && ethiopianYear >= 2000 && ethiopianYear <= 2200) {
      return {
        memberId,
        ethiopianYear,
        passKey: buildLivePassKey(memberId, ethiopianYear),
        isShortKey: false,
      };
    }
  }

  return null;
}

export function deriveLivePassPaymentStatus(
  monthStatuses: MonthCardVisualStatus[]
): LivePassPaymentStatus {
  if (monthStatuses.some((s) => s === 'unpaid_due')) return 'unpaid_due';
  if (monthStatuses.some((s) => s === 'partial')) return 'partial';
  if (monthStatuses.some((s) => s === 'paid')) return 'paid_up';
  return 'upcoming';
}

function clampFiniteNumber(value: unknown, min: number, max: number, round = false): number {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : min;
  const clamped = Math.max(min, Math.min(max, safe));
  return round ? Math.round(clamped) : clamped;
}

function normalizeGender(gender: unknown): NonNullable<Member['gender']> {
  if (gender === 'male' || gender === 'female' || gender === 'unspecified') {
    return gender;
  }
  return 'unspecified';
}

export function buildMemberLivePassDoc(params: {
  row: MemberSummaryReportRow;
  contributions?: Contribution[];
  ethiopianYear: number;
  updatedBy: string;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  issuedDateIso?: string;
}): MemberLivePassDoc {
  const {
    row,
    contributions = [],
    ethiopianYear,
    updatedBy,
    nowEth = getCurrentEthiopianDate(),
    issuedDateIso = new Date().toISOString().slice(0, 10),
  } = params;

  const safeYear = clampFiniteNumber(ethiopianYear, 2000, 2200, true);
  const payload = buildMemberVerificationPayload({
    row,
    ethiopianYear: safeYear,
    nowEth,
    issuedDateIso,
  });

  const latestContrib = contributions
    .filter(
      (c) =>
        c.memberId === row.memberId &&
        c.ethiopianYear === safeYear &&
        c.status !== 'voided'
    )
    .sort((a, b) =>
      (b.paymentDate || b.createdAt || '').localeCompare(
        a.paymentDate || a.createdAt || ''
      )
    )[0];

  const safeMemberId = ((payload.memberId || row.memberId || 'MEMBER').trim() || 'MEMBER').slice(0, 40);
  const safeMemberName = ((payload.memberName || row.memberName || safeMemberId).trim() || safeMemberId).slice(0, 120);
  const passKey = buildLivePassKey(safeMemberId, safeYear);

  const monthStatuses: MonthCardVisualStatus[] = Array.from({ length: 12 }, (_, idx) => {
    const status = payload.monthStatuses[idx];
    return VALID_MONTH_STATUSES.has(status) ? status : 'upcoming';
  });
  const monthAmounts: number[] = Array.from({ length: 12 }, (_, idx) =>
    clampFiniteNumber(payload.monthAmounts[idx], 0, 1_000_000_000, true)
  );
  const paymentStatus = deriveLivePassPaymentStatus(monthStatuses);

  const fallbackIssuedDate = new Date().toISOString().slice(0, 10);
  const safeIssuedDateIso =
    (typeof payload.issuedDateIso === 'string' && payload.issuedDateIso.trim()) ||
    fallbackIssuedDate;
  const safeChecksum =
    (typeof payload.checksum === 'string' && payload.checksum.trim()) ||
    'ALF-CHK-00000000';
  const safeUpdatedBy = (typeof updatedBy === 'string' ? updatedBy.trim() : '').slice(0, 128);

  const docData: MemberLivePassDoc = {
    passKey,
    memberId: safeMemberId,
    memberName: safeMemberName,
    gender: normalizeGender(payload.gender ?? row.member?.gender),
    ethiopianYear: safeYear,
    monthlyPledgeETB: clampFiniteNumber(payload.monthlyPledgeETB, 0, 1_000_000_000, true),
    annualPledgeETB: clampFiniteNumber(payload.annualPledgeETB, 0, 12_000_000_000, true),
    totalContributedETB: clampFiniteNumber(payload.totalContributedETB, 0, 100_000_000_000, true),
    remainingPledgeETB: clampFiniteNumber(payload.remainingPledgeETB, 0, 12_000_000_000, true),
    paidMonthsCount: clampFiniteNumber(payload.paidMonthsCount, 0, 12, true),
    progressPct: clampFiniteNumber(payload.progressPct, 0, 100, false),
    monthStatuses,
    monthAmounts,
    paymentStatus,
    issuedDateIso: safeIssuedDateIso.slice(0, 32),
    checksum: safeChecksum.slice(0, 40),
    updatedAt: new Date().toISOString().slice(0, 64),
    updatedBy: safeUpdatedBy,
  };

  if (typeof latestContrib?.receiptNumber === 'string' && latestContrib.receiptNumber.trim()) {
    docData.latestReceiptNumber = latestContrib.receiptNumber.trim().slice(0, 40);
  }
  const latestDate =
    typeof latestContrib?.paymentDate === 'string' && latestContrib.paymentDate.trim()
      ? latestContrib.paymentDate.trim()
      : typeof latestContrib?.createdAt === 'string' && latestContrib.createdAt.trim()
      ? latestContrib.createdAt.trim()
      : '';
  if (latestDate) {
    docData.latestPaymentDate = latestDate.slice(0, 64);
  }

  return docData;
}

/**
 * Deterministic fingerprint excluding volatile timestamps (`updatedAt`, `updatedBy`, `issuedDateIso`)
 * so automatic background sync only writes Firestore docs whose payment state actually changed.
 */
export function computeLivePassFingerprint(pass: MemberLivePassDoc): string {
  return [
    pass.passKey,
    pass.memberName,
    pass.gender,
    pass.monthlyPledgeETB,
    pass.annualPledgeETB,
    pass.totalContributedETB,
    pass.remainingPledgeETB,
    pass.paidMonthsCount,
    pass.paymentStatus,
    pass.monthStatuses.join(''),
    pass.monthAmounts.join(','),
    pass.latestReceiptNumber || '',
    pass.latestPaymentDate || '',
  ].join('|');
}

/**
 * Merges live Firestore payment status on top of a static signed token payload
 * (or synthesizes a complete payload when opened via a short `?verify=<memberId>_<year>` link).
 */
export function applyLivePassToVerificationPayload(
  fallback: MemberVerificationPayload | undefined,
  live: MemberLivePassDoc
): MemberVerificationPayload {
  return {
    version: fallback?.version ?? 2,
    memberId: live.memberId,
    memberName: live.memberName,
    gender: live.gender,
    ethiopianYear: live.ethiopianYear,
    monthlyPledgeETB: live.monthlyPledgeETB,
    annualPledgeETB: live.annualPledgeETB,
    totalContributedETB: live.totalContributedETB,
    remainingPledgeETB: live.remainingPledgeETB,
    paidMonthsCount: live.paidMonthsCount,
    progressPct: live.progressPct,
    monthStatuses: live.monthStatuses,
    monthAmounts: live.monthAmounts,
    issuedDateIso: live.issuedDateIso || fallback?.issuedDateIso || '',
    centerPhone: fallback?.centerPhone || '+251991272425 / +251935097339',
    checksum: live.checksum || fallback?.checksum || '',
  };
}

/**
 * Inspects a specific Ethiopian month inside a live pass doc so sent payment links
 * automatically show "Already Paid / Verified" instead of asking to pay again.
 */
export function getMonthPaymentStateFromLivePass(
  live: MemberLivePassDoc | null | undefined,
  ethiopianMonth: string
): {
  found: boolean;
  status: MonthCardVisualStatus;
  amountETB: number;
  isPaid: boolean;
  isPartial: boolean;
} {
  if (!live) {
    return { found: false, status: 'upcoming', amountETB: 0, isPaid: false, isPartial: false };
  }
  const idx = ETHIOPIAN_MONTHS.indexOf(ethiopianMonth as (typeof ETHIOPIAN_MONTHS)[number]);
  if (idx < 0) {
    return { found: false, status: 'upcoming', amountETB: 0, isPaid: false, isPartial: false };
  }
  const rawStatus = live.monthStatuses[idx];
  const status: MonthCardVisualStatus = VALID_MONTH_STATUSES.has(rawStatus)
    ? rawStatus
    : 'upcoming';
  const amountETB = Math.max(0, Number(live.monthAmounts[idx]) || 0);
  return {
    found: true,
    status,
    amountETB,
    isPaid: status === 'paid',
    isPartial: status === 'partial',
  };
}

export async function syncMemberLivePass(pass: MemberLivePassDoc): Promise<void> {
  const path = `member_live_passes/${pass.passKey}`;
  try {
    await setDoc(doc(db, 'member_live_passes', pass.passKey), pass);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncMemberLivePassesBatch(
  passes: MemberLivePassDoc[]
): Promise<number> {
  if (passes.length === 0) return 0;

  // Deduplicate by passKey and drop any entry missing a valid passKey or updatedBy
  const deduped = new Map<string, MemberLivePassDoc>();
  passes.forEach((p) => {
    if (
      p &&
      typeof p.passKey === 'string' &&
      p.passKey.length > 0 &&
      p.passKey.length <= 80 &&
      VALID_ID_RE.test(p.passKey) &&
      typeof p.updatedBy === 'string' &&
      p.updatedBy.trim().length > 0
    ) {
      deduped.set(p.passKey, p);
    }
  });

  const uniquePasses = Array.from(deduped.values());
  if (uniquePasses.length === 0) return 0;

  let written = 0;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < uniquePasses.length; i += CHUNK_SIZE) {
    const chunk = uniquePasses.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((p) => {
      batch.set(doc(db, 'member_live_passes', p.passKey), p);
    });
    try {
      await batch.commit();
      written += chunk.length;
    } catch (err) {
      const path =
        chunk.length === 1
          ? `member_live_passes/${chunk[0].passKey}`
          : 'member_live_passes';
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
  return written;
}

export async function fetchMemberLivePass(
  passKey: string
): Promise<MemberLivePassDoc | null> {
  if (!passKey || !VALID_ID_RE.test(passKey)) return null;
  try {
    const snap = await getDoc(doc(db, 'member_live_passes', passKey));
    if (!snap.exists()) return null;
    return snap.data() as MemberLivePassDoc;
  } catch {
    return null;
  }
}

export function subscribeMemberLivePass(
  passKey: string,
  onUpdate: (livePass: MemberLivePassDoc | null) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!passKey || !VALID_ID_RE.test(passKey)) {
    onUpdate(null);
    return () => undefined;
  }
  return onSnapshot(
    doc(db, 'member_live_passes', passKey),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(snap.data() as MemberLivePassDoc);
    },
    (err) => {
      onError?.(err);
    }
  );
}
