import {
  AppNotification,
  BulkReminderChannelMode,
  Contribution,
  ETHIOPIAN_CALENDAR_MONTHS,
  ETHIOPIAN_MONTHS,
  Member,
  MemberCategory,
  MonthlyObligation,
  MonthlyPledge,
  NotificationChannel,
  NotificationEventType,
  ObligationStatus,
  PledgeChangeType,
  PledgeHistoryEntry,
  PledgeStatus,
  SCHEMA_LIMITS,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
  sanitizeDocId,
} from '../types';
import { getEthiopianMonthDays, parseDateToEthiopian } from './ethiopianCalendar';

/**
 * Integer-santim arithmetic helpers (1 ETB = 100 santim) to avoid
 * floating-point precision drift across partial payments and balances.
 */
export function toSantim(amountETB: number): number {
  if (!Number.isFinite(amountETB)) return 0;
  return Math.round(amountETB * 100);
}

export function fromSantim(santim: number): number {
  return Math.round(santim) / 100;
}

export function addETB(...amounts: number[]): number {
  const totalSantim = amounts.reduce((sum, val) => sum + toSantim(val), 0);
  return fromSantim(totalSantim);
}

export function subtractETB(a: number, b: number): number {
  return fromSantim(toSantim(a) - toSantim(b));
}

export function getEthiopianMonthIndex(monthName: string): number {
  return ETHIOPIAN_MONTHS.indexOf(monthName as (typeof ETHIOPIAN_MONTHS)[number]);
}

/**
 * Returns chronological integer index for Ethiopian (year, month) for exact comparisons.
 */
export function toPeriodOrdinal(year: number, monthName: string): number {
  const idx = getEthiopianMonthIndex(monthName);
  return year * 12 + (idx >= 0 ? idx : 0);
}

export function compareEthiopianPeriod(
  yearA: number,
  monthA: string,
  yearB: number,
  monthB: string
): number {
  return toPeriodOrdinal(yearA, monthA) - toPeriodOrdinal(yearB, monthB);
}

export function isPastEthiopianPeriod(
  year: number,
  monthName: string,
  nowEth: { month: string; year: number } = getCurrentEthiopianDate()
): boolean {
  return toPeriodOrdinal(year, monthName) < toPeriodOrdinal(nowEth.year, nowEth.month);
}

/**
 * Returns true when the current active Ethiopian month has passed Day 20
 * (i.e., Day 21–30, or Qaammee month 13 after Hagayya 30).
 */
export function isCurrentMonthPastDay20(
  nowEth: { month: string; year: number; day?: number; monthNumber?: number } = getCurrentEthiopianDate()
): boolean {
  if (typeof nowEth.monthNumber === 'number' && nowEth.monthNumber === 13) {
    return true;
  }
  return typeof nowEth.day === 'number' && Number.isFinite(nowEth.day) && nowEth.day > MONTHLY_PAYMENT_WINDOW_START_DAY;
}

/**
 * Returns true if (year, monthName) is strictly before the current Ethiopian month, OR
 * is the current Ethiopian month once Day 20 has passed (day > 20 or monthNumber === 13).
 */
export function isElapsedOrCurrentPastDay20Period(
  year: number,
  monthName: string,
  nowEth: { month: string; year: number; day?: number; monthNumber?: number } = getCurrentEthiopianDate()
): boolean {
  if (isPastEthiopianPeriod(year, monthName, nowEth)) {
    return true;
  }
  return year === nowEth.year && monthName === nowEth.month && isCurrentMonthPastDay20(nowEth);
}

/**
 * Returns true if the Ethiopian calendar period (ethiopianYear, ethiopianMonth)
 * falls strictly BEFORE the Ethiopian month in which the member registered.
 * Returns false if registrationDate/createdAt is missing or unparseable.
 */
export function isPeriodBeforeMemberRegistration(
  member: Pick<Member, 'registrationDate' | 'createdAt'>,
  ethiopianYear: number,
  ethiopianMonth: string
): boolean {
  const regRaw = member.registrationDate || member.createdAt;
  if (!regRaw) return false;
  const regParts = parseDateToEthiopian(regRaw);
  if (!regParts) return false;
  const periodIdx = getEthiopianMonthIndex(ethiopianMonth);
  if (periodIdx < 0) return false;
  const periodMonthNum = periodIdx + 1; // 1..12 (Fulbaana..Hagayya)
  if (ethiopianYear < regParts.year) return true;
  if (ethiopianYear > regParts.year) return false;
  return periodMonthNum < regParts.month;
}

export interface EthiopianPeriodRef {
  year: number;
  month: string;
  ordinal: number;
  label: string;
  shortLabel: string;
}

/**
 * Enumerates Ethiopian calendar billing periods chronologically from
 * (startYear, startMonth) through (endYear, endMonth) inclusive.
 */
export function enumerateEthiopianPeriods(
  startYear: number,
  startMonth: string,
  endYear: number,
  endMonth: string,
  maxMonths = 60
): EthiopianPeriodRef[] {
  const startOrd = toPeriodOrdinal(startYear, startMonth);
  const rawEndOrd = toPeriodOrdinal(endYear, endMonth);
  const endOrd = Math.max(startOrd, rawEndOrd);
  const cappedEndOrd = Math.min(endOrd, startOrd + Math.max(1, maxMonths) - 1);

  const periods: EthiopianPeriodRef[] = [];
  for (let ord = startOrd; ord <= cappedEndOrd; ord += 1) {
    const year = Math.floor(ord / 12);
    const monthIdx = ((ord % 12) + 12) % 12;
    const month = ETHIOPIAN_MONTHS[monthIdx];
    const yrShort = String(year).slice(-2);
    periods.push({
      year,
      month,
      ordinal: ord,
      label: `${month} ${year} E.C.`,
      shortLabel: `${month.slice(0, 3)} '${yrShort}`,
    });
  }
  return periods;
}

/**
 * Checks whether an Ethiopian (year, month) falls inclusively within [start, end].
 */
export function isPeriodInRange(
  year: number,
  monthName: string,
  startYear: number,
  startMonth: string,
  endYear: number,
  endMonth: string
): boolean {
  const startOrd = toPeriodOrdinal(startYear, startMonth);
  const endOrd = Math.max(startOrd, toPeriodOrdinal(endYear, endMonth));
  const targetOrd = toPeriodOrdinal(year, monthName);
  return targetOrd >= startOrd && targetOrd <= endOrd;
}

/**
 * Deterministic obligation ID prevents duplicate monthly obligations for the same
 * member, Ethiopian year, and month.
 */
export function buildObligationDocId(
  memberId: string,
  ethiopianYear: number,
  ethiopianMonth: string
): string {
  const idx = Math.max(0, getEthiopianMonthIndex(ethiopianMonth)) + 1;
  return sanitizeDocId(
    `OBL-${memberId}-${ethiopianYear}-${String(idx).padStart(2, '0')}`
  );
}

export function buildNotificationDedupeKey(
  eventType: NotificationEventType,
  memberId: string,
  ethiopianYear: number,
  ethiopianMonth: string,
  channel: NotificationChannel
): string {
  const idx = Math.max(0, getEthiopianMonthIndex(ethiopianMonth)) + 1;
  return `${eventType}:${memberId}:${ethiopianYear}-${String(idx).padStart(2, '0')}:${channel}`;
}

export function normalizePhoneForCompare(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('251') && digits.length >= 12) return digits.slice(-9);
  if (digits.startsWith('0') && digits.length === 10) return digits.slice(1);
  return digits;
}

export function findDuplicateMember(
  members: Member[],
  phoneNumber: string,
  memberId: string,
  excludeDocId?: string
): { reason: 'phone' | 'memberId'; existing: Member } | null {
  const targetPhone = normalizePhoneForCompare(phoneNumber);
  const targetCode = memberId.trim().toLowerCase();

  for (const m of members) {
    if (excludeDocId && m.id === excludeDocId) continue;
    if (targetCode && m.memberId.trim().toLowerCase() === targetCode) {
      return { reason: 'memberId', existing: m };
    }
    if (targetPhone && targetPhone.length >= 7) {
      const mPhone = normalizePhoneForCompare(m.phoneNumber);
      const mAlt = m.altPhoneNumber ? normalizePhoneForCompare(m.altPhoneNumber) : '';
      if (mPhone === targetPhone || (mAlt && mAlt === targetPhone)) {
        return { reason: 'phone', existing: m };
      }
    }
  }
  return null;
}

/**
 * Checks whether a pledge covers the specified (ethiopianYear, ethiopianMonth).
 */
export function isPeriodCoveredByPledge(
  pledge: MonthlyPledge,
  ethiopianYear: number,
  ethiopianMonth: string
): boolean {
  if (pledge.status === 'cancelled') return false;
  const startOrd = toPeriodOrdinal(pledge.startYear, pledge.startMonth);
  const targetOrd = toPeriodOrdinal(ethiopianYear, ethiopianMonth);
  if (targetOrd < startOrd) return false;
  if (pledge.durationType === 'fixed' && pledge.durationMonths && pledge.durationMonths > 0) {
    return targetOrd < startOrd + pledge.durationMonths;
  }
  return true;
}

/**
 * A member is effectively active for monthly pledge expectations unless explicitly suspended
 * or marked inactive with zero monthly pledge plan (note: in Afaan Oromo UI, 'inactive' was
 * previously labelled 'Dhaabbataa' / permanent, so members with monthlyPledgeETB > 0 retain their plan).
 */
export function isMemberEffectivelyActive(
  member: Pick<Member, 'status' | 'monthlyPledgeETB'>
): boolean {
  if (member.status === 'suspended') return false;
  if (member.status === 'inactive') {
    return (Number(member.monthlyPledgeETB) || 0) > 0;
  }
  return true;
}

/**
 * Resolves the agreed monthly pledge amount for a member in a specific (year, month)
 * while preserving historical pledge amounts via PledgeHistoryEntry effective dates.
 */
export function resolveExpectedAmountForPeriod(params: {
  member: Member;
  pledge?: MonthlyPledge | null;
  pledgeHistory: PledgeHistoryEntry[];
  existingObligation?: MonthlyObligation | null;
  ethiopianYear: number;
  ethiopianMonth: string;
}): number {
  const { member, pledge, pledgeHistory, existingObligation, ethiopianYear, ethiopianMonth } =
    params;

  const targetOrd = toPeriodOrdinal(ethiopianYear, ethiopianMonth);

  // Check historical pledge entries at or before the target period
  const memberHistory = pledgeHistory
    .filter((h) => h.memberId === member.memberId)
    .map((h) => ({
      entry: h,
      ord: toPeriodOrdinal(h.effectiveYear, h.effectiveMonth),
    }))
    .sort((a, b) => {
      if (a.ord !== b.ord) return a.ord - b.ord;
      return (a.entry.createdAt || '').localeCompare(b.entry.createdAt || '');
    });

  if (memberHistory.length > 0) {
    let matched: PledgeHistoryEntry | null = null;
    for (const item of memberHistory) {
      if (item.ord <= targetOrd) {
        matched = item.entry;
      }
    }
    if (matched) {
      if (matched.newStatus === 'cancelled' || matched.newStatus === 'suspended') {
        return 0;
      }
      const hasLaterAmendment = memberHistory.some(
        (item) => item.ord > targetOrd && item.entry.changeType === 'amended'
      );
      if (!hasLaterAmendment && pledge && pledge.status === 'active') {
        return Math.max(0, pledge.monthlyAmountETB || Number(member.monthlyPledgeETB) || 0);
      }
      return Math.max(0, matched.newAmountETB);
    }

    // Target period is before the first recorded history entry:
    // For ongoing pledges in or after their start year, Karoora stays consistent across all months of the year unless modified.
    if (
      pledge &&
      pledge.durationType !== 'fixed' &&
      pledge.status === 'active' &&
      ethiopianYear >= pledge.startYear
    ) {
      const firstEntry = memberHistory[0].entry;
      const baseAmount =
        firstEntry.changeType === 'created'
          ? firstEntry.newAmountETB
          : firstEntry.previousAmountETB > 0
          ? firstEntry.previousAmountETB
          : pledge.monthlyAmountETB;
      return Math.max(0, baseAmount || Number(member.monthlyPledgeETB) || 0);
    }

    if (pledge && !isPeriodCoveredByPledge(pledge, ethiopianYear, ethiopianMonth)) {
      return 0;
    }
  }

  if (pledge) {
    if (pledge.status === 'suspended' || pledge.status === 'cancelled') return 0;
    if (pledge.durationType === 'fixed') {
      if (!isPeriodCoveredByPledge(pledge, ethiopianYear, ethiopianMonth)) return 0;
    } else if (ethiopianYear < pledge.startYear) {
      return 0;
    }
    return Math.max(0, pledge.monthlyAmountETB || Number(member.monthlyPledgeETB) || 0);
  }

  // Fallback for legacy/Dhaabbataa members without explicit MonthlyPledge records
  if (member.status === 'suspended') {
    if (existingObligation && existingObligation.expectedAmountETB > 0) {
      return existingObligation.expectedAmountETB;
    }
    return 0;
  }
  const memberPlan = Math.max(0, Number(member.monthlyPledgeETB) || 0);
  if (memberPlan > 0) return memberPlan;
  if (existingObligation && existingObligation.expectedAmountETB >= 0) {
    return existingObligation.expectedAmountETB;
  }
  return 0;
}

export function isVerifiedContribution(c: Contribution): boolean {
  return c.status === 'completed' || c.status === 'verified';
}

export type ObligationRemainingReason =
  | 'no_plan_expected'
  | 'paid_in_full'
  | 'overpaid'
  | 'covered_by_pending'
  | 'partially_paid_with_pending'
  | 'partially_paid'
  | 'pending_only'
  | 'overdue_unpaid'
  | 'unpaid';

export interface ObligationBreakdown {
  expectedETB: number;
  paidETB: number;
  pendingETB: number;
  remainingETB: number;
  projectedRemainingAfterPendingETB: number;
  overpaidETB: number;
  reason: ObligationRemainingReason;
}

export function computeObligationBreakdown(params: {
  expectedETB: number;
  paidETB: number;
  pendingETB: number;
  isPastPeriod?: boolean;
}): ObligationBreakdown {
  const expectedSantim = Math.max(0, toSantim(params.expectedETB));
  const paidSantim = Math.max(0, toSantim(params.paidETB));
  const pendingSantim = Math.max(0, toSantim(params.pendingETB));
  const remainingSantim = Math.max(0, expectedSantim - paidSantim);
  const projectedRemainingSantim = Math.max(0, expectedSantim - (paidSantim + pendingSantim));
  const overpaidSantim = Math.max(0, paidSantim - expectedSantim);

  let reason: ObligationRemainingReason;
  if (expectedSantim === 0) {
    reason = 'no_plan_expected';
  } else if (remainingSantim === 0) {
    reason = overpaidSantim > 0 ? 'overpaid' : 'paid_in_full';
  } else if (pendingSantim > 0 && projectedRemainingSantim === 0) {
    reason = 'covered_by_pending';
  } else if (paidSantim > 0 && pendingSantim > 0) {
    reason = 'partially_paid_with_pending';
  } else if (paidSantim > 0) {
    reason = 'partially_paid';
  } else if (pendingSantim > 0) {
    reason = 'pending_only';
  } else if (params.isPastPeriod) {
    reason = 'overdue_unpaid';
  } else {
    reason = 'unpaid';
  }

  return {
    expectedETB: fromSantim(expectedSantim),
    paidETB: fromSantim(paidSantim),
    pendingETB: fromSantim(pendingSantim),
    remainingETB: fromSantim(remainingSantim),
    projectedRemainingAfterPendingETB: fromSantim(projectedRemainingSantim),
    overpaidETB: fromSantim(overpaidSantim),
    reason,
  };
}

export interface ComputedMemberObligation {
  obligationKey: string;
  existingObligationId?: string;
  member: Member;
  pledge?: MonthlyPledge | null;
  ethiopianMonth: string;
  ethiopianYear: number;
  expectedAmountETB: number;
  paidAmountETB: number;
  pendingAmountETB: number;
  remainingAmountETB: number;
  status: ObligationStatus;
  payments: Contribution[];
  breakdown: ObligationBreakdown;
}

export function computeMemberPeriodObligation(params: {
  member: Member;
  pledge?: MonthlyPledge | null;
  pledgeHistory: PledgeHistoryEntry[];
  existingObligation?: MonthlyObligation | null;
  contributions: Contribution[];
  ethiopianYear: number;
  ethiopianMonth: string;
  nowEth?: { month: string; year: number };
}): ComputedMemberObligation {
  const {
    member,
    pledge,
    pledgeHistory,
    existingObligation,
    contributions,
    ethiopianYear,
    ethiopianMonth,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const expectedAmountETB = resolveExpectedAmountForPeriod({
    member,
    pledge,
    pledgeHistory,
    existingObligation,
    ethiopianYear,
    ethiopianMonth,
  });

  const periodPayments = contributions.filter(
    (c) =>
      c.memberId === member.memberId &&
      c.ethiopianYear === ethiopianYear &&
      c.ethiopianMonth === ethiopianMonth &&
      c.status !== 'voided'
  );

  let paidSantim = 0;
  let pendingSantim = 0;

  for (const p of periodPayments) {
    if (isVerifiedContribution(p)) {
      paidSantim += toSantim(p.amountETB);
    } else if (p.status === 'pending') {
      pendingSantim += toSantim(p.amountETB);
    }
  }

  const expectedSantim = toSantim(expectedAmountETB);
  const remainingSantim = Math.max(0, expectedSantim - paidSantim);
  const pastPeriod = isPastEthiopianPeriod(ethiopianYear, ethiopianMonth, nowEth);

  let status: ObligationStatus = 'unpaid';
  if (expectedSantim > 0 && paidSantim >= expectedSantim) {
    status = 'paid';
  } else if (expectedSantim === 0 && paidSantim > 0) {
    status = 'paid';
  } else if (paidSantim > 0 && remainingSantim > 0) {
    status = 'partially_paid';
  } else if (pendingSantim > 0) {
    status = 'pending_verification';
  } else if (pastPeriod && expectedSantim > 0) {
    status = 'overdue';
  } else {
    status = 'unpaid';
  }

  const breakdown = computeObligationBreakdown({
    expectedETB: fromSantim(expectedSantim),
    paidETB: fromSantim(paidSantim),
    pendingETB: fromSantim(pendingSantim),
    isPastPeriod: pastPeriod,
  });

  return {
    obligationKey: buildObligationDocId(member.memberId, ethiopianYear, ethiopianMonth),
    existingObligationId: existingObligation?.id,
    member,
    pledge,
    ethiopianMonth,
    ethiopianYear,
    expectedAmountETB: breakdown.expectedETB,
    paidAmountETB: breakdown.paidETB,
    pendingAmountETB: breakdown.pendingETB,
    remainingAmountETB: breakdown.remainingETB,
    status,
    payments: periodPayments,
    breakdown,
  };
}

export interface MonthlyCollectionSummary {
  ethiopianMonth: string;
  ethiopianYear: number;
  totalExpectedETB: number;
  totalVerifiedCollectedETB: number;
  totalPendingVerificationETB: number;
  totalUnpaidETB: number;
  totalPartiallyPaidETB: number;
  expectedMembersCount: number;
  paidFullCount: number;
  partiallyPaidCount: number;
  pendingVerificationCount: number;
  unpaidCount: number;
  collectionRatePct: number;
  rows: ComputedMemberObligation[];
}

export function computeMonthlyCollectionSummary(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  ethiopianYear: number;
  ethiopianMonth: string;
  nowEth?: { month: string; year: number };
}): MonthlyCollectionSummary {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    ethiopianMonth,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const obligationByMember = new Map<string, MonthlyObligation>();
  obligations.forEach((ob) => {
    if (ob.ethiopianYear === ethiopianYear && ob.ethiopianMonth === ethiopianMonth) {
      obligationByMember.set(ob.memberId, ob);
    }
  });

  const rows: ComputedMemberObligation[] = [];
  for (const member of members) {
    const ob = computeMemberPeriodObligation({
      member,
      pledge: pledgeByMember.get(member.memberId) || null,
      pledgeHistory,
      existingObligation: obligationByMember.get(member.memberId) || null,
      contributions,
      ethiopianYear,
      ethiopianMonth,
      nowEth,
    });
    if (ob.expectedAmountETB > 0 || ob.paidAmountETB > 0 || ob.pendingAmountETB > 0) {
      rows.push(ob);
    }
  }

  let expectedSantim = 0;
  let verifiedSantim = 0;
  let pendingSantim = 0;
  let unpaidSantim = 0;
  let partialPaidSantim = 0;

  let expectedMembersCount = 0;
  let paidFullCount = 0;
  let partiallyPaidCount = 0;
  let pendingVerificationCount = 0;
  let unpaidCount = 0;

  for (const r of rows) {
    if (r.expectedAmountETB > 0) {
      expectedMembersCount += 1;
    }
    expectedSantim += toSantim(r.expectedAmountETB);
    verifiedSantim += toSantim(r.paidAmountETB);
    pendingSantim += toSantim(r.pendingAmountETB);
    unpaidSantim += toSantim(r.remainingAmountETB);

    if (r.status === 'paid') {
      paidFullCount += 1;
    } else if (r.status === 'partially_paid') {
      partiallyPaidCount += 1;
      partialPaidSantim += toSantim(r.paidAmountETB);
    } else if (r.status === 'pending_verification') {
      pendingVerificationCount += 1;
    } else {
      unpaidCount += 1;
    }
  }

  const collectionRatePct =
    expectedSantim > 0
      ? Math.min(100, Math.round((verifiedSantim / expectedSantim) * 1000) / 10)
      : 0;

  return {
    ethiopianMonth,
    ethiopianYear,
    totalExpectedETB: fromSantim(expectedSantim),
    totalVerifiedCollectedETB: fromSantim(verifiedSantim),
    totalPendingVerificationETB: fromSantim(pendingSantim),
    totalUnpaidETB: fromSantim(unpaidSantim),
    totalPartiallyPaidETB: fromSantim(partialPaidSantim),
    expectedMembersCount,
    paidFullCount,
    partiallyPaidCount,
    pendingVerificationCount,
    unpaidCount,
    collectionRatePct,
    rows,
  };
}

export interface PaymentValidationResult {
  valid: boolean;
  errorCode?:
    | 'invalid_amount'
    | 'duplicate_receipt'
    | 'duplicate_tx_ref'
    | 'exceeds_outstanding';
  remainingBeforePaymentETB: number;
  remainingAfterPaymentETB: number;
}

export function validateContributionPayment(params: {
  amountETB: number;
  receiptNumber: string;
  transactionReference?: string;
  memberId: string;
  ethiopianYear: number;
  ethiopianMonth: string;
  expectedAmountETB: number;
  alreadyPaidOrPendingETB: number;
  existingContributions: Contribution[];
  editingContributionId?: string;
  allowAdvanceOrOverpayment?: boolean;
}): PaymentValidationResult {
  const {
    amountETB,
    receiptNumber,
    transactionReference,
    expectedAmountETB,
    alreadyPaidOrPendingETB,
    existingContributions,
    editingContributionId,
    allowAdvanceOrOverpayment = false,
  } = params;

  const amountSantim = toSantim(amountETB);
  const expectedSantim = toSantim(expectedAmountETB);
  const priorSantim = toSantim(alreadyPaidOrPendingETB);
  const remainingBeforeSantim = Math.max(0, expectedSantim - priorSantim);
  const remainingAfterSantim = Math.max(0, remainingBeforeSantim - amountSantim);

  if (!Number.isFinite(amountETB) || amountSantim <= 0) {
    return {
      valid: false,
      errorCode: 'invalid_amount',
      remainingBeforePaymentETB: fromSantim(remainingBeforeSantim),
      remainingAfterPaymentETB: fromSantim(remainingBeforeSantim),
    };
  }

  const cleanRec = receiptNumber.trim().toLowerCase();
  const cleanRef = (transactionReference || '').trim().toLowerCase();

  for (const c of existingContributions) {
    if (editingContributionId && c.id === editingContributionId) continue;
    if (c.status === 'voided') continue;
    if (cleanRec && c.receiptNumber.trim().toLowerCase() === cleanRec) {
      return {
        valid: false,
        errorCode: 'duplicate_receipt',
        remainingBeforePaymentETB: fromSantim(remainingBeforeSantim),
        remainingAfterPaymentETB: fromSantim(remainingAfterSantim),
      };
    }
    if (
      cleanRef &&
      cleanRef.length >= 4 &&
      (c.transactionReference || '').trim().toLowerCase() === cleanRef
    ) {
      return {
        valid: false,
        errorCode: 'duplicate_tx_ref',
        remainingBeforePaymentETB: fromSantim(remainingBeforeSantim),
        remainingAfterPaymentETB: fromSantim(remainingAfterSantim),
      };
    }
  }

  if (
    !allowAdvanceOrOverpayment &&
    expectedSantim > 0 &&
    remainingBeforeSantim > 0 &&
    amountSantim > remainingBeforeSantim
  ) {
    return {
      valid: false,
      errorCode: 'exceeds_outstanding',
      remainingBeforePaymentETB: fromSantim(remainingBeforeSantim),
      remainingAfterPaymentETB: fromSantim(remainingAfterSantim),
    };
  }

  return {
    valid: true,
    remainingBeforePaymentETB: fromSantim(remainingBeforeSantim),
    remainingAfterPaymentETB: fromSantim(remainingAfterSantim),
  };
}

export function extractMemberCodeSequence(memberId: string): number | null {
  const match = memberId.trim().toUpperCase().match(/^ALF-M-(\d+)$/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : null;
}

function extractMemberCodeOrder(memberId: string): number {
  return extractMemberCodeSequence(memberId) ?? Number.MAX_SAFE_INTEGER;
}

export function formatMemberCode(seq: number): string {
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(seq) ? seq : 1));
  return `ALF-M-${String(safeSeq).padStart(3, '0')}`;
}

export function getHighestMemberCodeSequence(
  members: Pick<Member, 'memberId'>[]
): number {
  let maxSeq = 0;
  for (const m of members) {
    const seq = extractMemberCodeSequence(m.memberId || '');
    if (seq !== null && seq > maxSeq) {
      maxSeq = seq;
    }
  }
  return maxSeq;
}

/**
 * Returns the next unified monotonic ALF-M-### code continuing from the highest
 * existing member code or shared Firestore counter sequence (never restarting at 001
 * or jumping backward into deleted slots).
 */
export function getNextAvailableMemberCode(
  members: Pick<Member, 'memberId'>[],
  sharedSequence: number = 0
): string {
  const used = new Set(members.map((m) => m.memberId.trim().toUpperCase()));
  const highestExisting = getHighestMemberCodeSequence(members);
  const safeShared = Number.isFinite(sharedSequence) ? Math.max(0, Math.floor(sharedSequence)) : 0;
  let seq = Math.max(highestExisting, safeShared) + 1;
  while (used.has(formatMemberCode(seq))) {
    seq += 1;
  }
  return formatMemberCode(seq);
}

export interface MemberCodeChange {
  member: Member;
  oldCode: string;
  newCode: string;
}

/**
 * Computes a deterministic sequential re-numbering plan (ALF-M-001..ALF-M-NNN)
 * ordered by existing numeric member code then registration/creation date.
 */
export function computeMemberCodeResequencePlan(members: Member[]): MemberCodeChange[] {
  const sorted = [...members].sort((a, b) => {
    const numA = extractMemberCodeOrder(a.memberId);
    const numB = extractMemberCodeOrder(b.memberId);
    if (numA !== numB) return numA - numB;
    const dateA = a.registrationDate || a.createdAt || '';
    const dateB = b.registrationDate || b.createdAt || '';
    if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB);
    return a.memberId.localeCompare(b.memberId);
  });

  const changes: MemberCodeChange[] = [];
  sorted.forEach((member, idx) => {
    const newCode = `ALF-M-${String(idx + 1).padStart(3, '0')}`;
    if (member.memberId !== newCode) {
      changes.push({
        member,
        oldCode: member.memberId,
        newCode,
      });
    }
  });
  return changes;
}

export interface PledgeAnnualProgress {
  ethiopianYear: number;
  monthlyAmountETB: number;
  annualExpectedETB: number;
  totalPaidETB: number;
  remainingETB: number;
  progressPct: number;
}

/**
 * Computes confirmed (completed or verified) contributions in the given Ethiopian year
 * against the annual expected pledge commitment (monthlyAmountETB * 12).
 */
export function computePledgeAnnualProgress(params: {
  pledge: MonthlyPledge;
  contributions: Contribution[];
  ethiopianYear: number;
}): PledgeAnnualProgress {
  const { pledge, contributions, ethiopianYear } = params;
  const monthlyAmountETB = Math.max(0, Number(pledge.monthlyAmountETB) || 0);
  const annualExpectedETB = fromSantim(toSantim(monthlyAmountETB) * 12);
  const confirmed = contributions.filter(
    (c) =>
      c.memberId === pledge.memberId &&
      c.ethiopianYear === ethiopianYear &&
      (c.status === 'completed' || c.status === 'verified')
  );
  const totalPaidETB = addETB(...confirmed.map((c) => c.amountETB));
  const remainingETB = Math.max(0, subtractETB(annualExpectedETB, totalPaidETB));
  const progressPct =
    annualExpectedETB > 0
      ? Math.min(100, Math.round((totalPaidETB / annualExpectedETB) * 1000) / 10)
      : 0;

  return {
    ethiopianYear,
    monthlyAmountETB,
    annualExpectedETB,
    totalPaidETB,
    remainingETB,
    progressPct,
  };
}

export interface BankTransferMigrationPlan {
  contributionIds: string[];
  pledgeIds: string[];
  totalToUpdate: number;
}

const VALID_FIRESTORE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Identifies recorded contributions and monthly pledges whose payment method
 * is not yet 'bank_transfer', filtering to valid Firestore document IDs.
 */
export function computeBankTransferMigrationPlan(
  contributions: Contribution[],
  pledges: MonthlyPledge[]
): BankTransferMigrationPlan {
  const contributionIds = contributions
    .filter((c) => VALID_FIRESTORE_ID_RE.test(c.id) && c.paymentMethod !== 'bank_transfer')
    .map((c) => c.id);

  const pledgeIds = pledges
    .filter((p) => VALID_FIRESTORE_ID_RE.test(p.id) && p.preferredPaymentMethod !== 'bank_transfer')
    .map((p) => p.id);

  return {
    contributionIds,
    pledgeIds,
    totalToUpdate: contributionIds.length + pledgeIds.length,
  };
}

export interface PledgeTimelineEvent {
  id: string;
  memberId: string;
  memberName: string;
  pledgeReference: string;
  changeType: PledgeChangeType;
  previousAmountETB: number;
  newAmountETB: number;
  deltaETB: number;
  annualDeltaETB: number;
  previousStatus?: PledgeStatus;
  newStatus: PledgeStatus;
  effectiveMonth: string;
  effectiveYear: number;
  reason?: string;
  changedByEmail: string;
  createdAt: string;
  isSynthesizedBaseline: boolean;
}

export interface MemberPledgeTimelineSummary {
  memberId: string;
  memberName: string;
  memberStatus?: Member['status'];
  pledgeReference: string;
  initialAmountETB: number;
  currentAmountETB: number;
  netChangeETB: number;
  annualImpactETB: number;
  amendmentCount: number;
  statusChangeCount: number;
  events: PledgeTimelineEvent[];
}

export function buildMemberPledgeTimeline(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  memberIdFilter?: string;
}): MemberPledgeTimelineSummary[] {
  const { members, pledges, pledgeHistory, memberIdFilter } = params;
  const currentEth = getCurrentEthiopianDate();

  const memberById = new Map<string, Member>();
  members.forEach((m) => memberById.set(m.memberId, m));

  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const historyByMember = new Map<string, PledgeHistoryEntry[]>();
  pledgeHistory.forEach((h) => {
    const arr = historyByMember.get(h.memberId) || [];
    arr.push(h);
    historyByMember.set(h.memberId, arr);
  });

  const candidateIds = new Set<string>();
  if (memberIdFilter) {
    candidateIds.add(memberIdFilter);
  } else {
    historyByMember.forEach((_, id) => candidateIds.add(id));
    pledgeByMember.forEach((_, id) => candidateIds.add(id));
    members.forEach((m) => {
      if ((Number(m.monthlyPledgeETB) || 0) > 0) {
        candidateIds.add(m.memberId);
      }
    });
  }

  const summaries: MemberPledgeTimelineSummary[] = [];

  candidateIds.forEach((memberId) => {
    const member = memberById.get(memberId);
    const pledge = pledgeByMember.get(memberId);
    const rawEntries = [...(historyByMember.get(memberId) || [])].sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );

    const hasExplicitCreated = rawEntries.some((e) => e.changeType === 'created');
    const events: PledgeTimelineEvent[] = [];

    if (!hasExplicitCreated) {
      const firstEntry = rawEntries[0];
      const baselineAmount = firstEntry
        ? Math.max(0, Number(firstEntry.previousAmountETB) || 0)
        : Math.max(0, Number(pledge?.monthlyAmountETB ?? member?.monthlyPledgeETB) || 0);

      if (baselineAmount > 0 || pledge || rawEntries.length > 0) {
        const baselineDate =
          pledge?.registrationDate ||
          member?.registrationDate ||
          pledge?.createdAt ||
          member?.createdAt ||
          firstEntry?.createdAt ||
          '';
        events.push({
          id: `baseline-${memberId}`,
          memberId,
          memberName: member?.fullName || pledge?.memberName || firstEntry?.memberName || memberId,
          pledgeReference: pledge?.pledgeReference || firstEntry?.pledgeReference || `ALF-PLG-${memberId}`,
          changeType: 'created',
          previousAmountETB: 0,
          newAmountETB: baselineAmount,
          deltaETB: baselineAmount,
          annualDeltaETB: fromSantim(toSantim(baselineAmount) * 12),
          newStatus: pledge?.status || 'active',
          effectiveMonth: pledge?.startMonth || ETHIOPIAN_MONTHS[0],
          effectiveYear: pledge?.startYear || firstEntry?.effectiveYear || currentEth.year,
          reason:
            rawEntries.length > 0
              ? 'Initial pledge baseline prior to recorded amendments'
              : 'Initial monthly pledge baseline',
          changedByEmail: member?.createdByEmail || pledge?.createdByName || 'system',
          createdAt: baselineDate,
          isSynthesizedBaseline: true,
        });
      }
    }

    for (const entry of rawEntries) {
      const deltaETB = subtractETB(entry.newAmountETB, entry.previousAmountETB);
      events.push({
        id: entry.id,
        memberId: entry.memberId,
        memberName: member?.fullName || entry.memberName,
        pledgeReference: entry.pledgeReference,
        changeType: entry.changeType,
        previousAmountETB: entry.previousAmountETB,
        newAmountETB: entry.newAmountETB,
        deltaETB,
        annualDeltaETB: fromSantim(toSantim(deltaETB) * 12),
        previousStatus: entry.previousStatus,
        newStatus: entry.newStatus,
        effectiveMonth: entry.effectiveMonth,
        effectiveYear: entry.effectiveYear,
        reason: entry.reason,
        changedByEmail: entry.changedByEmail,
        createdAt: entry.createdAt,
        isSynthesizedBaseline: false,
      });
    }

    if (events.length === 0) return;

    const initialAmountETB = events[0].newAmountETB;
    const currentAmountETB =
      pledge !== undefined
        ? pledge.status === 'active' && (!member || isMemberEffectivelyActive(member))
          ? Math.max(0, Number(pledge.monthlyAmountETB) || 0)
          : 0
        : member
        ? isMemberEffectivelyActive(member)
          ? Math.max(0, Number(member.monthlyPledgeETB) || 0)
          : 0
        : events[events.length - 1].newAmountETB;

    const netChangeETB = subtractETB(currentAmountETB, initialAmountETB);
    const amendmentCount = events.filter((e) => e.changeType === 'amended').length;
    const statusChangeCount = events.filter(
      (e) =>
        e.changeType === 'suspended' ||
        e.changeType === 'cancelled' ||
        e.changeType === 'reactivated' ||
        e.changeType === 'completed'
    ).length;

    summaries.push({
      memberId,
      memberName: member?.fullName || pledge?.memberName || events[0].memberName,
      memberStatus: member?.status,
      pledgeReference: pledge?.pledgeReference || events[0].pledgeReference,
      initialAmountETB,
      currentAmountETB,
      netChangeETB,
      annualImpactETB: fromSantim(toSantim(netChangeETB) * 12),
      amendmentCount,
      statusChangeCount,
      events,
    });
  });

  summaries.sort((a, b) => {
    if (b.amendmentCount !== a.amendmentCount) return b.amendmentCount - a.amendmentCount;
    return a.memberId.localeCompare(b.memberId);
  });

  return summaries;
}

export interface RollingMonthPerformancePoint {
  ethiopianYear: number;
  ethiopianMonth: string;
  shortLabel: string;
  fullLabel: string;
  expectedETB: number;
  collectedETB: number;
  pendingETB: number;
  varianceETB: number;
  collectionRatePct: number;
  paidFullCount: number;
  partiallyPaidCount: number;
  pendingVerificationCount: number;
  unpaidCount: number;
  evaluatedMembersCount: number;
}

/**
 * Computes a chronological 12-month rolling performance series ending at (endYear, endMonth),
 * spanning Ethiopian calendar year boundaries cleanly for trend analysis.
 */
export function computeRolling12MonthPerformance(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  endYear: number;
  endMonth: string;
  nowEth?: { month: string; year: number };
}): RollingMonthPerformancePoint[] {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    endYear,
    endMonth,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const endIdx = Math.max(0, getEthiopianMonthIndex(endMonth));
  const endOrd = endYear * 12 + endIdx;
  const points: RollingMonthPerformancePoint[] = [];

  for (let offset = 11; offset >= 0; offset -= 1) {
    const ord = endOrd - offset;
    const year = Math.floor(ord / 12);
    const monthIdx = ((ord % 12) + 12) % 12;
    const month = ETHIOPIAN_MONTHS[monthIdx];
    const summary = computeMonthlyCollectionSummary({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear: year,
      ethiopianMonth: month,
      nowEth,
    });
    const yearShort = String(year).slice(-2);
    points.push({
      ethiopianYear: year,
      ethiopianMonth: month,
      shortLabel: `${month.slice(0, 3)} '${yearShort}`,
      fullLabel: `${month} ${year} E.C.`,
      expectedETB: summary.totalExpectedETB,
      collectedETB: summary.totalVerifiedCollectedETB,
      pendingETB: summary.totalPendingVerificationETB,
      varianceETB: subtractETB(summary.totalVerifiedCollectedETB, summary.totalExpectedETB),
      collectionRatePct: summary.collectionRatePct,
      paidFullCount: summary.paidFullCount,
      partiallyPaidCount: summary.partiallyPaidCount,
      pendingVerificationCount: summary.pendingVerificationCount,
      unpaidCount: summary.unpaidCount,
      evaluatedMembersCount: summary.rows.length,
    });
  }

  return points;
}

/**
 * Computes the 12-month performance series for an entire Ethiopian year in strict
 * calendar order from left to right (Fulbaana -> Hagayya), plotting every month's
 * Plan (Karoora) and Actual Verified Collected (Raawwii).
 */
export function computeYear12MonthPerformance(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
}): RollingMonthPerformancePoint[] {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  return ETHIOPIAN_MONTHS.map((month) => {
    const summary = computeMonthlyCollectionSummary({
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      ethiopianYear,
      ethiopianMonth: month,
      nowEth,
    });

    return {
      ethiopianYear,
      ethiopianMonth: month,
      shortLabel: month,
      fullLabel: `${month} ${ethiopianYear} E.C.`,
      expectedETB: summary.totalExpectedETB,
      collectedETB: summary.totalVerifiedCollectedETB,
      pendingETB: summary.totalPendingVerificationETB,
      varianceETB: subtractETB(summary.totalVerifiedCollectedETB, summary.totalExpectedETB),
      collectionRatePct: summary.collectionRatePct,
      paidFullCount: summary.paidFullCount,
      partiallyPaidCount: summary.partiallyPaidCount,
      pendingVerificationCount: summary.pendingVerificationCount,
      unpaidCount: summary.unpaidCount,
      evaluatedMembersCount: summary.rows.length,
    };
  });
}

/**
 * Generates a unique sequential official receipt number (ALF-REC-{YYYY}-{####})
 * checking existing contributions and an optional reserved Set for batch operations.
 */
export function generateNextReceiptNumber(params: {
  ethiopianYear: number;
  existingContributions: Pick<Contribution, 'receiptNumber' | 'status'>[];
  reservedReceipts?: Set<string>;
}): string {
  const { ethiopianYear, existingContributions, reservedReceipts } = params;
  const prefix = `ALF-REC-${ethiopianYear}-`;
  const seqRegex = new RegExp(`^ALF-REC-${ethiopianYear}-(\\d+)$`, 'i');

  const usedUpper = new Set<string>();
  let maxSeq = 0;

  for (const c of existingContributions) {
    const rec = (c.receiptNumber || '').trim();
    if (!rec) continue;
    usedUpper.add(rec.toUpperCase());
    const match = rec.match(seqRegex);
    if (match) {
      const seqNum = Number(match[1]);
      if (Number.isFinite(seqNum) && seqNum > maxSeq) {
        maxSeq = seqNum;
      }
    }
  }

  if (reservedReceipts) {
    for (const r of reservedReceipts) {
      const rec = r.trim();
      if (!rec) continue;
      usedUpper.add(rec.toUpperCase());
      const match = rec.match(seqRegex);
      if (match) {
        const seqNum = Number(match[1]);
        if (Number.isFinite(seqNum) && seqNum > maxSeq) {
          maxSeq = seqNum;
        }
      }
    }
  }

  let candidateSeq = maxSeq + 1;
  let candidate = `${prefix}${String(candidateSeq).padStart(4, '0')}`.slice(
    0,
    SCHEMA_LIMITS.CONTRIBUTION_RECEIPT
  );
  while (usedUpper.has(candidate.toUpperCase())) {
    candidateSeq += 1;
    candidate = `${prefix}${String(candidateSeq).padStart(4, '0')}`.slice(
      0,
      SCHEMA_LIMITS.CONTRIBUTION_RECEIPT
    );
  }

  if (reservedReceipts) {
    reservedReceipts.add(candidate);
  }
  return candidate;
}

export type MemberFrequencyTier = 'consistent' | 'regular' | 'irregular' | 'rare';

export interface MemberContributionFrequencyRow {
  member: Member;
  expectedMonthsCount: number;
  paidMonthsCount: number;
  fullyPaidMonthsCount: number;
  missedMonthsCount: number;
  consistencyPct: number;
  totalExpected12ETB: number;
  totalPaid12ETB: number;
  lastPaidPeriod: string | null;
  tier: MemberFrequencyTier;
}

export interface ContributionFrequencyTierBucket {
  tier: MemberFrequencyTier;
  labelEn: string;
  labelOm: string;
  rangeLabel: string;
  memberCount: number;
  sharePct: number;
}

export interface ContributionFrequencyMonthBin {
  monthsPaid: number;
  label: string;
  memberCount: number;
}

export interface MemberContributionFrequencyDistribution {
  windowStartLabel: string;
  windowEndLabel: string;
  totalEvaluatedMembers: number;
  tierBuckets: ContributionFrequencyTierBucket[];
  monthBins: ContributionFrequencyMonthBin[];
  memberRows: MemberContributionFrequencyRow[];
}

/**
 * Analyzes per-member contribution consistency across either a specified
 * [startYear/startMonth .. endYear/endMonth] range or the rolling 12 Ethiopian months
 * ending at (endYear, endMonth), classifying members from consistent on-time payers
 * to irregular/at-risk contributors.
 */
export function computeMemberContributionFrequencyDistribution(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  startYear?: number;
  startMonth?: string;
  endYear: number;
  endMonth: string;
  nowEth?: { month: string; year: number };
}): MemberContributionFrequencyDistribution {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    startYear,
    startMonth,
    endYear,
    endMonth,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const periods: { year: number; month: string }[] =
    startYear !== undefined && startMonth !== undefined
      ? enumerateEthiopianPeriods(startYear, startMonth, endYear, endMonth).map((p) => ({
          year: p.year,
          month: p.month,
        }))
      : (() => {
          const endIdx = Math.max(0, getEthiopianMonthIndex(endMonth));
          const endOrd = endYear * 12 + endIdx;
          const rolling: { year: number; month: string }[] = [];
          for (let offset = 11; offset >= 0; offset -= 1) {
            const ord = endOrd - offset;
            const year = Math.floor(ord / 12);
            const monthIdx = ((ord % 12) + 12) % 12;
            rolling.push({ year, month: ETHIOPIAN_MONTHS[monthIdx] });
          }
          return rolling;
        })();

  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const obligationByKey = new Map<string, MonthlyObligation>();
  obligations.forEach((ob) => {
    obligationByKey.set(`${ob.memberId}__${ob.ethiopianYear}__${ob.ethiopianMonth}`, ob);
  });

  const memberRows: MemberContributionFrequencyRow[] = [];

  for (const member of members) {
    const pledge = pledgeByMember.get(member.memberId) || null;
    let expectedMonthsCount = 0;
    let paidMonthsCount = 0;
    let fullyPaidMonthsCount = 0;
    let expectedSantim12 = 0;
    let paidSantim12 = 0;
    let lastPaidPeriod: string | null = null;

    for (const p of periods) {
      const existingOb =
        obligationByKey.get(`${member.memberId}__${p.year}__${p.month}`) || null;
      const ob = computeMemberPeriodObligation({
        member,
        pledge,
        pledgeHistory,
        existingObligation: existingOb,
        contributions,
        ethiopianYear: p.year,
        ethiopianMonth: p.month,
        nowEth,
      });

      if (ob.expectedAmountETB > 0) {
        expectedMonthsCount += 1;
        expectedSantim12 += toSantim(ob.expectedAmountETB);
        if (ob.paidAmountETB > 0) {
          paidMonthsCount += 1;
          lastPaidPeriod = `${p.month} ${p.year}`;
        }
        if (ob.paidAmountETB >= ob.expectedAmountETB) {
          fullyPaidMonthsCount += 1;
        }
      } else if (ob.paidAmountETB > 0) {
        paidMonthsCount += 1;
        fullyPaidMonthsCount += 1;
        lastPaidPeriod = `${p.month} ${p.year}`;
      }

      if (ob.paidAmountETB > 0) {
        paidSantim12 += toSantim(ob.paidAmountETB);
      }
    }

    if (expectedMonthsCount === 0 && paidMonthsCount === 0) {
      continue;
    }

    const denominator = expectedMonthsCount > 0 ? expectedMonthsCount : Math.max(1, paidMonthsCount);
    const effectivePaidCount = Math.min(denominator, paidMonthsCount);
    const consistencyPct = Math.min(
      100,
      Math.round((effectivePaidCount / denominator) * 1000) / 10
    );
    const missedMonthsCount = Math.max(0, expectedMonthsCount - paidMonthsCount);

    let tier: MemberFrequencyTier;
    if (consistencyPct >= 75) {
      tier = 'consistent';
    } else if (consistencyPct >= 50) {
      tier = 'regular';
    } else if (consistencyPct >= 25) {
      tier = 'irregular';
    } else {
      tier = 'rare';
    }

    memberRows.push({
      member,
      expectedMonthsCount,
      paidMonthsCount,
      fullyPaidMonthsCount,
      missedMonthsCount,
      consistencyPct,
      totalExpected12ETB: fromSantim(expectedSantim12),
      totalPaid12ETB: fromSantim(paidSantim12),
      lastPaidPeriod,
      tier,
    });
  }

  memberRows.sort((a, b) => {
    if (a.consistencyPct !== b.consistencyPct) return b.consistencyPct - a.consistencyPct;
    if (a.paidMonthsCount !== b.paidMonthsCount) return b.paidMonthsCount - a.paidMonthsCount;
    return a.member.memberId.localeCompare(b.member.memberId);
  });

  const totalEvaluatedMembers = memberRows.length;
  const tierDefs: {
    tier: MemberFrequencyTier;
    labelEn: string;
    labelOm: string;
    rangeLabel: string;
  }[] = [
    {
      tier: 'consistent',
      labelEn: 'Consistent (On-Time)',
      labelOm: 'Yeroo Eegatee (Consistent)',
      rangeLabel: '9–12 mo (>=75%)',
    },
    {
      tier: 'regular',
      labelEn: 'Moderate',
      labelOm: 'Giddu-galeessa',
      rangeLabel: '6–8 mo (50–74%)',
    },
    {
      tier: 'irregular',
      labelEn: 'Irregular',
      labelOm: 'Addaan Citaa (Irregular)',
      rangeLabel: '3–5 mo (25–49%)',
    },
    {
      tier: 'rare',
      labelEn: 'Rarely / Unpaid',
      labelOm: 'Baay’ee Xiqqaa / Hin Kaffalle',
      rangeLabel: '0–2 mo (<25%)',
    },
  ];

  const tierCounts = new Map<MemberFrequencyTier, number>();
  for (const r of memberRows) {
    tierCounts.set(r.tier, (tierCounts.get(r.tier) || 0) + 1);
  }

  const tierBuckets: ContributionFrequencyTierBucket[] = tierDefs.map((def) => {
    const count = tierCounts.get(def.tier) || 0;
    const sharePct =
      totalEvaluatedMembers > 0
        ? Math.round((count / totalEvaluatedMembers) * 1000) / 10
        : 0;
    return {
      ...def,
      memberCount: count,
      sharePct,
    };
  });

  const maxMonthBins = Math.max(1, periods.length);
  const monthCounts = new Array<number>(maxMonthBins + 1).fill(0);
  for (const r of memberRows) {
    const idx = Math.max(0, Math.min(maxMonthBins, r.paidMonthsCount));
    monthCounts[idx] += 1;
  }

  const monthBins: ContributionFrequencyMonthBin[] = monthCounts.map((count, monthsPaid) => ({
    monthsPaid,
    label: `${monthsPaid} mo`,
    memberCount: count,
  }));

  const first = periods[0];
  const last = periods[periods.length - 1];

  return {
    windowStartLabel: `${first.month} ${first.year} E.C.`,
    windowEndLabel: `${last.month} ${last.year} E.C.`,
    totalEvaluatedMembers,
    tierBuckets,
    monthBins,
    memberRows,
  };
}

export interface PendingReminderCandidate {
  obligation: ComputedMemberObligation;
  hasZeroContributionThisMonth: boolean;
  alreadyReminded: boolean;
  dedupeKey: string;
  notificationPayload: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>;
}

export interface CurrentMonthPendingRemindersPlan {
  ethiopianMonth: string;
  ethiopianYear: number;
  unpaidMembersCount: number;
  zeroContributionCount: number;
  partialPaymentCount: number;
  totalOutstandingETB: number;
  alreadyRemindedCount: number;
  readyToGenerateCount: number;
  candidates: PendingReminderCandidate[];
  toCreate: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[];
}

/**
 * Identifies members who have not yet contributed in full for the target Ethiopian month
 * (highlighting members with zero contributions recorded this month) and builds
 * deduplicated, personalized AppNotification payloads referencing their outstanding balance.
 */
export function buildCurrentMonthPendingReminders(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  notifications: Pick<AppNotification, 'dedupeKey'>[];
  ethiopianYear: number;
  ethiopianMonth: string;
  channel: NotificationChannel;
  centerName: string;
  lang: 'om' | 'en';
  onlyZeroContribution?: boolean;
  paymentDay?: number;
  nowEth?: { month: string; year: number };
}): CurrentMonthPendingRemindersPlan {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    notifications,
    ethiopianYear,
    ethiopianMonth,
    channel,
    centerName,
    lang,
    onlyZeroContribution = false,
    paymentDay = MONTHLY_PAYMENT_WINDOW_START_DAY,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const summary = computeMonthlyCollectionSummary({
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    ethiopianMonth,
    nowEth,
  });

  const existingKeys = new Set<string>();
  notifications.forEach((n) => {
    if (n.dedupeKey) existingKeys.add(n.dedupeKey);
  });

  const matchingRows = summary.rows.filter((r) => {
    if (r.remainingAmountETB <= 0) return false;
    if (r.status === 'pending_verification') return false;
    if (onlyZeroContribution && (r.paidAmountETB > 0 || r.pendingAmountETB > 0)) {
      return false;
    }
    return r.status === 'unpaid' || r.status === 'overdue' || r.status === 'partially_paid';
  });

  let zeroContributionCount = 0;
  let partialPaymentCount = 0;
  let alreadyRemindedCount = 0;
  let totalOutstandingSantim = 0;

  const candidates: PendingReminderCandidate[] = [];
  const toCreate: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[] = [];

  for (const row of matchingRows) {
    const hasZero = row.paidAmountETB === 0 && row.pendingAmountETB === 0;
    if (hasZero) zeroContributionCount += 1;
    else partialPaymentCount += 1;

    totalOutstandingSantim += toSantim(row.remainingAmountETB);

    const dedupeKey = buildNotificationDedupeKey(
      'monthly_reminder',
      row.member.memberId,
      ethiopianYear,
      ethiopianMonth,
      channel
    );
    const alreadyReminded = existingKeys.has(dedupeKey);
    if (alreadyReminded) {
      alreadyRemindedCount += 1;
    }

    const balanceStr = formatETB(row.remainingAmountETB);
    const message = formatMonthlyPaymentReminderMessage({
      lang,
      fullName: row.member.fullName,
      memberId: row.member.memberId,
      centerName,
      ethiopianMonth,
      ethiopianYear,
      amountETBFormatted: balanceStr,
      paymentDay,
    });

    const notificationPayload: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'> = {
      recipientMemberId: row.member.memberId,
      recipientName: row.member.fullName,
      eventType: 'monthly_reminder',
      channel,
      title: `${ethiopianMonth} ${ethiopianYear} E.C. — ${row.member.fullName}`.slice(
        0,
        SCHEMA_LIMITS.NOTIFICATION_TITLE
      ),
      message: message.slice(0, SCHEMA_LIMITS.NOTIFICATION_MESSAGE),
      dedupeKey: dedupeKey.slice(0, SCHEMA_LIMITS.NOTIFICATION_DEDUPE),
      deliveryStatus: 'recorded',
      read: false,
      ethiopianMonth: ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
      ethiopianYear,
    };

    candidates.push({
      obligation: row,
      hasZeroContributionThisMonth: hasZero,
      alreadyReminded,
      dedupeKey,
      notificationPayload,
    });

    if (!alreadyReminded) {
      toCreate.push(notificationPayload);
    }
  }

  return {
    ethiopianMonth,
    ethiopianYear,
    unpaidMembersCount: matchingRows.length,
    zeroContributionCount,
    partialPaymentCount,
    totalOutstandingETB: fromSantim(totalOutstandingSantim),
    alreadyRemindedCount,
    readyToGenerateCount: toCreate.length,
    candidates,
    toCreate,
  };
}

export interface PaymentHeatmapDayEntry {
  id: string;
  receiptNumber: string;
  memberId: string;
  memberName: string;
  amountETB: number;
  billingPeriod: string;
  status: Contribution['status'];
}

export interface PaymentHeatmapDayCell {
  key: string;
  ethiopianYear: number;
  ethiopianMonthNumber: number;
  ethiopianMonthName: string;
  day: number;
  formattedDate: string;
  count: number;
  amountETB: number;
  entries: PaymentHeatmapDayEntry[];
}

export interface PaymentHeatmapMonthRow {
  monthNumber: number;
  monthName: string;
  amharicMonthName: string;
  daysInMonth: number;
  totalPayments: number;
  totalAmountETB: number;
  activeDaysCount: number;
  days: PaymentHeatmapDayCell[];
}

export interface PaymentDateHeatmapSummary {
  ethiopianYear: number;
  totalPayments: number;
  totalAmountETB: number;
  activeDaysCount: number;
  totalDaysInYear: number;
  maxDayCount: number;
  maxDayAmountETB: number;
  busiestMonth: PaymentHeatmapMonthRow | null;
  lowestActivityMonths: PaymentHeatmapMonthRow[];
  months: PaymentHeatmapMonthRow[];
}

/**
 * Builds an Ethiopian Calendar (13-month) payment-date density heat map for a given year,
 * aggregating non-voided contributions by their exact payment date (or creation timestamp fallback)
 * to reveal peak collection days and lowest-activity periods.
 */
export function computePaymentDateHeatmap(params: {
  contributions: Contribution[];
  ethiopianYear: number;
}): PaymentDateHeatmapSummary {
  const { contributions, ethiopianYear } = params;

  const dayMap = new Map<string, PaymentHeatmapDayCell>();
  const months: PaymentHeatmapMonthRow[] = [];
  let totalDaysInYear = 0;

  for (const mInfo of ETHIOPIAN_CALENDAR_MONTHS) {
    const daysInMonth = getEthiopianMonthDays(ethiopianYear, mInfo.number);
    totalDaysInYear += daysInMonth;
    const days: PaymentHeatmapDayCell[] = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dd = String(day).padStart(2, '0');
      const mm = String(mInfo.number).padStart(2, '0');
      const yy = String(ethiopianYear).slice(-2).padStart(2, '0');
      const key = `${ethiopianYear}-${mm}-${dd}`;
      const cell: PaymentHeatmapDayCell = {
        key,
        ethiopianYear,
        ethiopianMonthNumber: mInfo.number,
        ethiopianMonthName: mInfo.oromo,
        day,
        formattedDate: `${dd}/${mm}/${yy}`,
        count: 0,
        amountETB: 0,
        entries: [],
      };
      dayMap.set(key, cell);
      days.push(cell);
    }
    months.push({
      monthNumber: mInfo.number,
      monthName: mInfo.oromo,
      amharicMonthName: mInfo.amharic,
      daysInMonth,
      totalPayments: 0,
      totalAmountETB: 0,
      activeDaysCount: 0,
      days,
    });
  }

  let totalPayments = 0;
  let totalAmountSantim = 0;

  for (const c of contributions) {
    if (c.status === 'voided') continue;
    const rawDate = c.paymentDate || c.createdAt;
    const parsed = rawDate ? parseDateToEthiopian(rawDate) : null;
    if (!parsed || parsed.year !== ethiopianYear) continue;

    const mm = String(parsed.month).padStart(2, '0');
    const dd = String(parsed.day).padStart(2, '0');
    const cell = dayMap.get(`${ethiopianYear}-${mm}-${dd}`);
    if (!cell) continue;

    cell.count += 1;
    cell.amountETB = addETB(cell.amountETB, c.amountETB);
    cell.entries.push({
      id: c.id,
      receiptNumber: c.receiptNumber,
      memberId: c.memberId,
      memberName: c.memberName,
      amountETB: c.amountETB,
      billingPeriod: `${c.ethiopianMonth} ${c.ethiopianYear}`,
      status: c.status,
    });

    totalPayments += 1;
    totalAmountSantim += toSantim(c.amountETB);
  }

  let activeDaysCount = 0;
  let maxDayCount = 0;
  let maxDayAmountETB = 0;

  for (const monthRow of months) {
    let mCount = 0;
    let mSantim = 0;
    let mActive = 0;

    for (const dayCell of monthRow.days) {
      if (dayCell.count > 0) {
        mCount += dayCell.count;
        mSantim += toSantim(dayCell.amountETB);
        mActive += 1;
        activeDaysCount += 1;
        if (dayCell.count > maxDayCount) maxDayCount = dayCell.count;
        if (dayCell.amountETB > maxDayAmountETB) maxDayAmountETB = dayCell.amountETB;
      }
    }

    monthRow.totalPayments = mCount;
    monthRow.totalAmountETB = fromSantim(mSantim);
    monthRow.activeDaysCount = mActive;
  }

  const regularMonths = months.slice(0, 12);
  const busiestMonth = regularMonths.reduce<PaymentHeatmapMonthRow | null>((best, row) => {
    if (row.totalPayments === 0) return best;
    if (!best) return row;
    if (row.totalPayments !== best.totalPayments) {
      return row.totalPayments > best.totalPayments ? row : best;
    }
    return row.totalAmountETB > best.totalAmountETB ? row : best;
  }, null);

  const lowestActivityMonths = [...regularMonths]
    .sort((a, b) => {
      if (a.totalPayments !== b.totalPayments) return a.totalPayments - b.totalPayments;
      if (a.totalAmountETB !== b.totalAmountETB) return a.totalAmountETB - b.totalAmountETB;
      return a.monthNumber - b.monthNumber;
    })
    .slice(0, 3);

  return {
    ethiopianYear,
    totalPayments,
    totalAmountETB: fromSantim(totalAmountSantim),
    activeDaysCount,
    totalDaysInYear,
    maxDayCount,
    maxDayAmountETB,
    busiestMonth,
    lowestActivityMonths,
    months,
  };
}

export type CriticalMemberFieldKey = 'phoneNumber' | 'email' | 'city' | 'gender';

export interface MissingCriticalMemberFieldsResult {
  memberId: string;
  missingFields: CriticalMemberFieldKey[];
  hasMissingCritical: boolean;
  missingPhone: boolean;
  missingEmail: boolean;
  missingCity: boolean;
  missingGender: boolean;
}

const PLACEHOLDER_EMPTY_RE = /^[-—–.\s]*$/;

function isBlankOrPlaceholder(val?: string | null): boolean {
  if (!val) return true;
  return PLACEHOLDER_EMPTY_RE.test(val.trim());
}

/**
 * Evaluates a member record for missing critical contact and profile fields
 * (primary phone number, email/self-service email, city/address, and gender).
 */
export function getMissingCriticalMemberFields(
  member: Pick<
    Member,
    'memberId' | 'phoneNumber' | 'email' | 'memberAccountEmail' | 'city' | 'gender'
  >
): MissingCriticalMemberFieldsResult {
  const missingPhone = isBlankOrPlaceholder(member.phoneNumber);
  const missingEmail =
    isBlankOrPlaceholder(member.email) && isBlankOrPlaceholder(member.memberAccountEmail);
  const missingCity = isBlankOrPlaceholder(member.city);
  const missingGender = !member.gender || member.gender === 'unspecified';

  const missingFields: CriticalMemberFieldKey[] = [];
  if (missingPhone) missingFields.push('phoneNumber');
  if (missingEmail) missingFields.push('email');
  if (missingCity) missingFields.push('city');
  if (missingGender) missingFields.push('gender');

  return {
    memberId: member.memberId,
    missingFields,
    hasMissingCritical: missingFields.length > 0,
    missingPhone,
    missingEmail,
    missingCity,
    missingGender,
  };
}

export function formatWhatsAppPhoneDigits(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) return '';
  if (digits.startsWith('00251') && digits.length >= 13) return digits.slice(2);
  if (digits.startsWith('251') && digits.length >= 11) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `251${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith('9') || digits.startsWith('7'))) {
    return `251${digits}`;
  }
  return digits;
}

export function buildWhatsAppDispatchUrl(rawPhone: string, message: string): string {
  const waDigits = formatWhatsAppPhoneDigits(rawPhone);
  const encoded = encodeURIComponent(message);
  return waDigits ? `https://wa.me/${waDigits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function normalizeTelegramUsername(rawHandle?: string | null): string {
  return (rawHandle || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, '')
    .replace(/^t\.me\//i, '')
    .split(/[/?#]/)[0]
    .replace(/^@+/, '')
    .trim();
}

export function buildTelegramDispatchUrl(
  centerName: string,
  message: string,
  telegramUsername?: string | null
): string {
  const cleanHandle = normalizeTelegramUsername(telegramUsername);
  const encodedText = encodeURIComponent(message);
  if (cleanHandle && /^[a-zA-Z0-9_]{3,32}$/.test(cleanHandle)) {
    return `https://t.me/${cleanHandle}?text=${encodedText}`;
  }
  const safeUrl = encodeURIComponent(centerName || 'Al-Furqaan');
  return `https://t.me/share/url?url=${safeUrl}&text=${encodedText}`;
}

export function buildSmsDispatchUrl(rawPhone: string, message: string): string {
  const cleanDigits = (rawPhone || '').replace(/[^\d+]/g, '');
  const encoded = encodeURIComponent(message);
  return cleanDigits ? `sms:${cleanDigits}?body=${encoded}` : `sms:?body=${encoded}`;
}

export function buildBulkSmsDispatchUrl(phoneNumbers: string[], message: string): string {
  const uniquePhones = Array.from(
    new Set(
      phoneNumbers
        .map((p) => (p || '').replace(/[^\d+]/g, '').trim())
        .filter((p) => p.replace(/\D/g, '').length >= 7)
    )
  );
  if (uniquePhones.length === 0) return '';
  return `sms:${uniquePhones.join(',')}?body=${encodeURIComponent(message)}`;
}

export interface MemberNotificationDispatchTargets {
  hasPhone: boolean;
  hasWhatsApp: boolean;
  hasTelegramUsername: boolean;
  registeredPhone: string;
  whatsappPhone: string;
  telegramUsername: string;
  smsUrl: string;
  whatsappUrl: string;
  telegramUrl: string;
}

export function buildMemberNotificationDispatchTargets(
  member:
    | (Pick<Member, 'phoneNumber' | 'whatsappPhone' | 'telegramUsername'> & {
        altPhoneNumber?: string;
      })
    | undefined,
  message: string,
  centerName: string
): MemberNotificationDispatchTargets {
  const primaryCandidate = (
    member?.phoneNumber ||
    member?.altPhoneNumber ||
    member?.whatsappPhone ||
    ''
  )
    .replace(/[^\d+]/g, '')
    .trim();
  const hasPhone = primaryCandidate.replace(/\D/g, '').length >= 7;

  const waSource = (
    member?.whatsappPhone ||
    member?.phoneNumber ||
    member?.altPhoneNumber ||
    ''
  ).trim();
  const waDigits = formatWhatsAppPhoneDigits(waSource);
  const hasWhatsApp = waDigits.length >= 7;

  const cleanTg = normalizeTelegramUsername(member?.telegramUsername);
  const hasTelegramUsername = /^[a-zA-Z0-9_]{3,32}$/.test(cleanTg);

  return {
    hasPhone,
    hasWhatsApp,
    hasTelegramUsername,
    registeredPhone: primaryCandidate,
    whatsappPhone: hasWhatsApp ? `+${waDigits}` : '',
    telegramUsername: hasTelegramUsername ? `@${cleanTg}` : '',
    smsUrl: hasPhone ? buildSmsDispatchUrl(primaryCandidate, message) : '',
    whatsappUrl: buildWhatsAppDispatchUrl(waSource, message),
    telegramUrl: buildTelegramDispatchUrl(centerName, message, cleanTg),
  };
}

export function formatMemberReceiptShareMessage(params: {
  lang: 'om' | 'en';
  centerName: string;
  receiptNumber: string;
  memberName: string;
  memberId: string;
  ethiopianMonth: string;
  ethiopianYear: number;
  amountETBFormatted: string;
  paymentMethodLabel: string;
  statusLabel: string;
  reference?: string;
}): string {
  const refLine = params.reference ? `\nRef: ${params.reference}` : '';
  if (params.lang === 'om') {
    return `Assalaamu Alaykum ${params.memberName} (${params.memberId}),\nNagahee Kaffaltii ${params.centerName}:\nLakk. Nagahee: ${params.receiptNumber}\nJi'a: ${params.ethiopianMonth} ${params.ethiopianYear} E.C.\nHanga Kaffalame: ${params.amountETBFormatted}\nKaraa Kaffaltii: ${params.paymentMethodLabel}\nHaala: ${params.statusLabel}${refLine}\nJazaakumullaahu Khayran.`;
  }
  return `Assalamu Alaikum ${params.memberName} (${params.memberId}),\nOfficial Receipt from ${params.centerName}:\nReceipt No: ${params.receiptNumber}\nPeriod: ${params.ethiopianMonth} ${params.ethiopianYear} E.C.\nAmount Paid: ${params.amountETBFormatted}\nMethod: ${params.paymentMethodLabel}\nStatus: ${params.statusLabel}${refLine}\nJazakumullahu Khayran.`;
}

export const MONTHLY_PAYMENT_WINDOW_START_DAY = 20;
export const MONTHLY_PAYMENT_WINDOW_END_DAY = 30;

export function formatMonthlyPaymentReminderMessage(params: {
  lang: 'om' | 'en';
  fullName: string;
  memberId: string;
  centerName: string;
  ethiopianMonth: string;
  ethiopianYear: number;
  amountETBFormatted: string;
  paymentDay?: number;
}): string {
  const day = Math.min(30, Math.max(1, Math.round(params.paymentDay ?? MONTHLY_PAYMENT_WINDOW_START_DAY)));
  if (params.lang === 'om') {
    return `Assalaamu Alaykum ${params.fullName} (${params.memberId}), Guyyaan Kaffaltii Deeggarsa ji'aa Al-furqaan (Guyyaa ${day} Haga 30) Waan Ga'eef, Deeggarsa ${params.centerName} kan ji'a ${params.ethiopianMonth} ${params.ethiopianYear} E.C. Waadaa ji'aa ${params.amountETBFormatted} akka kaffaltan kabajaan isin yaadachiisna. Jazaakumullaahu Khayran.`;
  }
  return `Assalamu Alaikum ${params.fullName} (${params.memberId}), since the monthly Al-Furqaan support payment window (Day ${day}–30) has arrived, we respectfully remind you to pay your ${params.ethiopianMonth} ${params.ethiopianYear} E.C. pledge for ${params.centerName} of ${params.amountETBFormatted}. Jazakumullahu Khayran.`;
}

export function getDefaultBulkReminderTemplate(lang: 'om' | 'en'): string {
  if (lang === 'om') {
    return "Assalaamu Alaykum {{fullName}} ({{memberId}}), Guyyaan Kaffaltii Deeggarsa ji'aa Al-furqaan (Guyyaa {{graceDay}} Haga 30) Waan Ga'eef, Deeggarsa {{centerName}} kan ji'a {{month}} {{year}} E.C. Waadaa ji'aa {{remainingBalance}} akka kaffaltan kabajaan isin yaadachiisna. Jazaakumullaahu Khayran.";
  }
  return 'Assalamu Alaikum {{fullName}} ({{memberId}}), since the monthly Al-Furqaan support payment window (Day {{graceDay}}–30) has arrived, we respectfully remind you to pay your {{month}} {{year}} E.C. pledge for {{centerName}} of {{remainingBalance}}. Jazakumullahu Khayran.';
}

export function renderReminderTemplate(
  template: string,
  vars: {
    fullName: string;
    memberId: string;
    month: string;
    year: number;
    remainingBalance: string;
    monthlyPledge: string;
    paidAmount: string;
    graceDay: number;
    centerName: string;
  }
): string {
  const base = (template || '').trim();
  const safeBase = base || getDefaultBulkReminderTemplate('en');
  return safeBase
    .replace(/\{\{\s*fullName\s*\}\}/gi, vars.fullName)
    .replace(/\{\{\s*memberId\s*\}\}/gi, vars.memberId)
    .replace(/\{\{\s*month\s*\}\}/gi, vars.month)
    .replace(/\{\{\s*year\s*\}\}/gi, String(vars.year))
    .replace(/\{\{\s*remainingBalance\s*\}\}/gi, vars.remainingBalance)
    .replace(/\{\{\s*monthlyPledge\s*\}\}/gi, vars.monthlyPledge)
    .replace(/\{\{\s*paidAmount\s*\}\}/gi, vars.paidAmount)
    .replace(/\{\{\s*graceDay\s*\}\}/gi, String(vars.graceDay))
    .replace(/\{\{\s*centerName\s*\}\}/gi, vars.centerName);
}

export interface GracePeriodBulkReminderItem {
  obligation: ComputedMemberObligation;
  hasValidPhone: boolean;
  formattedMessage: string;
  whatsappUrl: string;
  telegramUrl: string;
  smsUrl: string;
  alreadyRemindedByChannel: Record<'whatsapp' | 'sms', boolean>;
  willCreateCount: number;
}

export interface GracePeriodBulkReminderPlan {
  ethiopianMonth: string;
  ethiopianYear: number;
  currentDay: number;
  gracePeriodDay: number;
  paymentWindowEndDay: number;
  isGracePeriodPassed: boolean;
  isWithinPaymentWindow: boolean;
  daysRemainingInGrace: number;
  daysPastGrace: number;
  channels: ('whatsapp' | 'sms')[];
  eligibleMembersCount: number;
  withPhoneCount: number;
  missingPhoneCount: number;
  alreadyRemindedCount: number;
  readyToSendCount: number;
  totalOutstandingETB: number;
  items: GracePeriodBulkReminderItem[];
  toCreate: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[];
}

/**
 * Evaluates current Ethiopian calendar day against the monthly payment window (Day 20 to Day 30)
 * and builds deduplicated bulk SMS/WhatsApp reminders using the configured template.
 */
export function buildGracePeriodBulkReminders(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  notifications: Pick<AppNotification, 'dedupeKey'>[];
  ethiopianYear: number;
  ethiopianMonth: string;
  currentDay: number;
  gracePeriodDay?: number;
  channelMode: BulkReminderChannelMode;
  templateText: string;
  centerName: string;
  lang: 'om' | 'en';
  nowEth?: { month: string; year: number; day?: number };
}): GracePeriodBulkReminderPlan {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    notifications,
    ethiopianYear,
    ethiopianMonth,
    currentDay,
    gracePeriodDay: rawGraceDay = MONTHLY_PAYMENT_WINDOW_START_DAY,
    channelMode,
    templateText,
    centerName,
    lang,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const gracePeriodDay = Math.min(MONTHLY_PAYMENT_WINDOW_END_DAY, Math.max(1, Math.round(rawGraceDay)));
  const safeDay = Math.min(MONTHLY_PAYMENT_WINDOW_END_DAY, Math.max(1, Math.round(currentDay)));
  const isGracePeriodPassed = safeDay >= gracePeriodDay;
  const isWithinPaymentWindow = safeDay >= gracePeriodDay && safeDay <= MONTHLY_PAYMENT_WINDOW_END_DAY;
  const daysRemainingInGrace = Math.max(0, gracePeriodDay - safeDay);
  const daysPastGrace = Math.max(0, safeDay - gracePeriodDay);

  const channels: ('whatsapp' | 'sms')[] =
    channelMode === 'both' ? ['whatsapp', 'sms'] : [channelMode];

  const summary = computeMonthlyCollectionSummary({
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    ethiopianMonth,
    nowEth,
  });

  const existingKeys = new Set<string>();
  notifications.forEach((n) => {
    if (n.dedupeKey) existingKeys.add(n.dedupeKey);
  });

  const unpaidRows = summary.rows.filter(
    (r) =>
      r.remainingAmountETB > 0 &&
      r.status !== 'pending_verification' &&
      (r.status === 'unpaid' || r.status === 'overdue' || r.status === 'partially_paid')
  );

  let withPhoneCount = 0;
  let missingPhoneCount = 0;
  let alreadyRemindedCount = 0;
  let totalOutstandingSantim = 0;

  const items: GracePeriodBulkReminderItem[] = [];
  const toCreate: Omit<AppNotification, 'id' | 'createdBy' | 'createdAt'>[] = [];

  for (const row of unpaidRows) {
    const smsSourcePhone =
      !isBlankOrPlaceholder(row.member.phoneNumber)
        ? row.member.phoneNumber
        : row.member.altPhoneNumber || row.member.whatsappPhone || '';
    const waSourcePhone =
      !isBlankOrPlaceholder(row.member.whatsappPhone)
        ? row.member.whatsappPhone || ''
        : smsSourcePhone;
    const phoneDigits = formatWhatsAppPhoneDigits(smsSourcePhone);
    const waDigits = formatWhatsAppPhoneDigits(waSourcePhone);
    const hasValidPhone = phoneDigits.length >= 7 || waDigits.length >= 7;
    if (hasValidPhone) withPhoneCount += 1;
    else missingPhoneCount += 1;

    totalOutstandingSantim += toSantim(row.remainingAmountETB);

    const formattedMessage = renderReminderTemplate(
      templateText || getDefaultBulkReminderTemplate(lang),
      {
        fullName: row.member.fullName,
        memberId: row.member.memberId,
        month: ethiopianMonth,
        year: ethiopianYear,
        remainingBalance: formatETB(row.remainingAmountETB),
        monthlyPledge: formatETB(row.expectedAmountETB),
        paidAmount: formatETB(row.paidAmountETB),
        graceDay: gracePeriodDay,
        centerName,
      }
    ).slice(0, SCHEMA_LIMITS.NOTIFICATION_MESSAGE);

    const whatsappUrl = buildWhatsAppDispatchUrl(waSourcePhone, formattedMessage);
    const telegramUrl = buildTelegramDispatchUrl(
      centerName,
      formattedMessage,
      row.member.telegramUsername
    );
    const smsUrl = buildSmsDispatchUrl(smsSourcePhone, formattedMessage);

    const alreadyRemindedByChannel: Record<'whatsapp' | 'sms', boolean> = {
      whatsapp: existingKeys.has(
        buildNotificationDedupeKey(
          'outstanding_reminder',
          row.member.memberId,
          ethiopianYear,
          ethiopianMonth,
          'whatsapp'
        )
      ),
      sms: existingKeys.has(
        buildNotificationDedupeKey(
          'outstanding_reminder',
          row.member.memberId,
          ethiopianYear,
          ethiopianMonth,
          'sms'
        )
      ),
    };

    let willCreateCount = 0;
    let allSelectedAlreadyReminded = true;

    for (const ch of channels) {
      const dedupeKey = buildNotificationDedupeKey(
        'outstanding_reminder',
        row.member.memberId,
        ethiopianYear,
        ethiopianMonth,
        ch
      );
      if (existingKeys.has(dedupeKey)) {
        continue;
      }
      allSelectedAlreadyReminded = false;
      if (!hasValidPhone) continue;

      willCreateCount += 1;
      toCreate.push({
        recipientMemberId: row.member.memberId.slice(0, SCHEMA_LIMITS.MEMBER_CODE),
        recipientName: row.member.fullName.slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME),
        eventType: 'outstanding_reminder',
        channel: ch,
        title: `${ethiopianMonth} ${ethiopianYear} E.C. · Grace Day ${gracePeriodDay} — ${row.member.fullName}`.slice(
          0,
          SCHEMA_LIMITS.NOTIFICATION_TITLE
        ),
        message: formattedMessage,
        dedupeKey: dedupeKey.slice(0, SCHEMA_LIMITS.NOTIFICATION_DEDUPE),
        deliveryStatus: 'recorded',
        read: false,
        ethiopianMonth: ethiopianMonth.slice(0, SCHEMA_LIMITS.CONTRIBUTION_MONTH),
        ethiopianYear,
      });
    }

    if (allSelectedAlreadyReminded) {
      alreadyRemindedCount += 1;
    }

    items.push({
      obligation: row,
      hasValidPhone,
      formattedMessage,
      whatsappUrl,
      telegramUrl,
      smsUrl,
      alreadyRemindedByChannel,
      willCreateCount,
    });
  }

  return {
    ethiopianMonth,
    ethiopianYear,
    currentDay: safeDay,
    gracePeriodDay,
    paymentWindowEndDay: MONTHLY_PAYMENT_WINDOW_END_DAY,
    isGracePeriodPassed,
    isWithinPaymentWindow,
    daysRemainingInGrace,
    daysPastGrace,
    channels,
    eligibleMembersCount: unpaidRows.length,
    withPhoneCount,
    missingPhoneCount,
    alreadyRemindedCount,
    readyToSendCount: toCreate.length,
    totalOutstandingETB: fromSantim(totalOutstandingSantim),
    items,
    toCreate,
  };
}

export type EngagementTier = 'champion' | 'engaged' | 'contributor' | 'active_only';

export interface EngagedMemberCertificateRecord {
  member: Member;
  monthlyPledgeETB: number;
  annualExpectedETB: number;
  paidMonthsYearCount: number;
  totalContributedYearETB: number;
  paidMonths12Count: number;
  expectedMonths12Count: number;
  consistencyPct: number;
  totalContributedAllTimeETB: number;
  totalVerifiedPaymentsCount: number;
  registrationDateDisplay: string;
  scheduleLabelOm: string;
  scheduleLabelAm: string;
  engagementTier: EngagementTier;
  isActivelyEngaged: boolean;
  certificateCode: string;
}

const CERTIFICATE_SCHEDULE_LABELS: Record<
  Member['status'],
  { om: string; am: string }
> = {
  monthly: { om: "Dhaabbataa Ji'aa", am: 'ቋሚ ወርሃዊ' },
  semi_annual: { om: "Ji'a 6n Dhaabbataa", am: 'በየ6 ወሩ' },
  annual: { om: 'Waggaa Dhaabbataa', am: 'ዓመታዊ' },
  active: { om: "Dhaabbataa Ji'aa", am: 'ቋሚ ወርሃዊ' },
  inactive: { om: "Dhaabbataa Ji'aa", am: 'ቋሚ ወርሃዊ' },
  suspended: { om: 'Yeroof Dhaabame', am: 'የተቋረጠ' },
};

/**
 * Evaluates registered members for official Appreciation & Recognition Certificates
 * based on active membership status, verified payment history, and rolling consistency.
 */
export function evaluateActivelyEngagedMembers(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  ethiopianYear: number;
  minPaidMonths?: number;
  nowEth?: { month: string; year: number };
}): EngagedMemberCertificateRecord[] {
  const {
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    minPaidMonths = 3,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const endMonth =
    ethiopianYear === nowEth.year ? nowEth.month : ETHIOPIAN_MONTHS[ETHIOPIAN_MONTHS.length - 1];

  const freq = computeMemberContributionFrequencyDistribution({
    members,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    endYear: ethiopianYear,
    endMonth,
    nowEth,
  });

  const freqByMember = new Map<string, MemberContributionFrequencyRow>();
  freq.memberRows.forEach((r) => freqByMember.set(r.member.memberId, r));

  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const verifiedContributions = contributions.filter((c) => isVerifiedContribution(c));

  const records: EngagedMemberCertificateRecord[] = members.map((member) => {
    const pledge = pledgeByMember.get(member.memberId);
    const freqRow = freqByMember.get(member.memberId);

    const memberVerified = verifiedContributions.filter(
      (c) => c.memberId === member.memberId
    );
    const memberYearVerified = memberVerified.filter(
      (c) => c.ethiopianYear === ethiopianYear
    );

    const yearPaidMonths = new Set<string>(memberYearVerified.map((c) => c.ethiopianMonth));
    const paidMonthsYearCount = yearPaidMonths.size;
    const totalContributedYearETB = addETB(...memberYearVerified.map((c) => c.amountETB));
    const totalContributedAllTimeETB = addETB(...memberVerified.map((c) => c.amountETB));

    const monthlyPledgeETB = Math.max(
      0,
      Number(pledge?.monthlyAmountETB ?? member.monthlyPledgeETB) || 0
    );
    const annualExpectedETB = fromSantim(toSantim(monthlyPledgeETB) * 12);
    const paidMonths12Count = freqRow?.paidMonthsCount ?? paidMonthsYearCount;
    const expectedMonths12Count = freqRow?.expectedMonthsCount ?? (monthlyPledgeETB > 0 ? 12 : 0);
    const consistencyPct = freqRow?.consistencyPct ?? 0;

    const effectiveActive = isMemberEffectivelyActive(member);
    const hasActivity = paidMonthsYearCount > 0 || paidMonths12Count > 0 || memberVerified.length > 0;
    const isActivelyEngaged =
      effectiveActive &&
      (paidMonths12Count >= minPaidMonths || paidMonthsYearCount >= minPaidMonths);

    let engagementTier: EngagementTier;
    if (effectiveActive && (consistencyPct >= 75 || paidMonths12Count >= 9 || paidMonthsYearCount >= 9)) {
      engagementTier = 'champion';
    } else if (isActivelyEngaged) {
      engagementTier = 'engaged';
    } else if (hasActivity) {
      engagementTier = 'contributor';
    } else {
      engagementTier = 'active_only';
    }

    const regSource = member.registrationDate || member.createdAt || '';
    const registrationDateDisplay = regSource
      ? formatEthiopianDate(regSource, { fallback: '—' })
      : '—';

    const scheduleLabels =
      CERTIFICATE_SCHEDULE_LABELS[member.status] || CERTIFICATE_SCHEDULE_LABELS.monthly;

    const cleanSuffix = member.memberId.replace(/^ALF-M-/i, '').trim() || member.memberId;
    const certificateCode = `ALF-CERT-${ethiopianYear}-${cleanSuffix}`;

    return {
      member,
      monthlyPledgeETB,
      annualExpectedETB,
      paidMonthsYearCount,
      totalContributedYearETB,
      paidMonths12Count,
      expectedMonths12Count,
      consistencyPct,
      totalContributedAllTimeETB,
      totalVerifiedPaymentsCount: memberVerified.length,
      registrationDateDisplay,
      scheduleLabelOm: scheduleLabels.om,
      scheduleLabelAm: scheduleLabels.am,
      engagementTier,
      isActivelyEngaged,
      certificateCode,
    };
  });

  records.sort((a, b) => {
    if (a.isActivelyEngaged !== b.isActivelyEngaged) {
      return a.isActivelyEngaged ? -1 : 1;
    }
    if (a.consistencyPct !== b.consistencyPct) {
      return b.consistencyPct - a.consistencyPct;
    }
    if (a.paidMonthsYearCount !== b.paidMonthsYearCount) {
      return b.paidMonthsYearCount - a.paidMonthsYearCount;
    }
    if (a.totalContributedYearETB !== b.totalContributedYearETB) {
      return b.totalContributedYearETB - a.totalContributedYearETB;
    }
    return a.member.memberId.localeCompare(b.member.memberId);
  });

  return records;
}

export type MemberHealthLevel = 'healthy' | 'watch' | 'attention';

export interface MemberHealthSummary {
  totalMembers: number;
  activeCount: number;
  suspendedCount: number;
  pendingCount: number;
  pendingVerificationMembersCount: number;
  unpaidBalanceMembersCount: number;
  activeRatePct: number;
  suspendedRatePct: number;
  pendingRatePct: number;
  healthLevel: MemberHealthLevel;
}

/**
 * Computes membership status & health counts for the Dashboard summary card:
 * - activeCount: effectively active members contributing under a plan
 * - suspendedCount: suspended or inactive zero-pledge members
 * - pendingCount: active members with pending contribution verifications or unpaid/partial obligations in the selected period
 */
export function computeMemberHealthSummary(params: {
  members: Member[];
  monthSummary: MonthlyCollectionSummary;
  contributions: Contribution[];
}): MemberHealthSummary {
  const { members, monthSummary, contributions } = params;

  let activeCount = 0;
  let suspendedCount = 0;
  const activeMemberIdSet = new Set<string>();

  for (const m of members) {
    if (isMemberEffectivelyActive(m)) {
      activeCount += 1;
      activeMemberIdSet.add(m.memberId);
    } else {
      suspendedCount += 1;
    }
  }

  const pendingVerificationIds = new Set<string>();
  for (const c of contributions) {
    if (c.status === 'pending' && activeMemberIdSet.has(c.memberId)) {
      pendingVerificationIds.add(c.memberId);
    }
  }

  const unpaidBalanceIds = new Set<string>();
  for (const row of monthSummary.rows) {
    if (!activeMemberIdSet.has(row.member.memberId)) continue;
    if (row.status === 'pending_verification') {
      pendingVerificationIds.add(row.member.memberId);
    } else if (
      row.status === 'unpaid' ||
      row.status === 'overdue' ||
      row.status === 'partially_paid'
    ) {
      unpaidBalanceIds.add(row.member.memberId);
    }
  }

  const pendingMemberIds = new Set<string>([
    ...pendingVerificationIds,
    ...unpaidBalanceIds,
  ]);

  const totalMembers = members.length;
  const pendingCount = pendingMemberIds.size;
  const activeRatePct =
    totalMembers > 0 ? Math.round((activeCount / totalMembers) * 1000) / 10 : 0;
  const suspendedRatePct =
    totalMembers > 0 ? Math.round((suspendedCount / totalMembers) * 1000) / 10 : 0;
  const pendingRatePct =
    activeCount > 0 ? Math.round((pendingCount / activeCount) * 1000) / 10 : 0;

  let healthLevel: MemberHealthLevel = 'healthy';
  if (totalMembers === 0 || activeRatePct < 60 || suspendedRatePct >= 25) {
    healthLevel = totalMembers === 0 ? 'watch' : 'attention';
  } else if (suspendedRatePct >= 10 || pendingRatePct >= 40) {
    healthLevel = 'watch';
  }

  return {
    totalMembers,
    activeCount,
    suspendedCount,
    pendingCount,
    pendingVerificationMembersCount: pendingVerificationIds.size,
    unpaidBalanceMembersCount: unpaidBalanceIds.size,
    activeRatePct,
    suspendedRatePct,
    pendingRatePct,
    healthLevel,
  };
}

export interface MemberCategoryDistributionItem {
  category: MemberCategory;
  count: number;
  activeCount: number;
  sharePct: number;
  totalMonthlyPledgeETB: number;
}

export function computeMemberCategoryDistribution(
  members: Member[]
): MemberCategoryDistributionItem[] {
  const grouped = new Map<
    MemberCategory,
    { count: number; activeCount: number; pledgeSantim: number }
  >();

  for (const m of members) {
    const cat: MemberCategory = m.category || 'other';
    const current = grouped.get(cat) || { count: 0, activeCount: 0, pledgeSantim: 0 };
    current.count += 1;
    if (isMemberEffectivelyActive(m)) {
      current.activeCount += 1;
      current.pledgeSantim += toSantim(Math.max(0, Number(m.monthlyPledgeETB) || 0));
    }
    grouped.set(cat, current);
  }

  const totalMembers = members.length;
  const items: MemberCategoryDistributionItem[] = [];

  grouped.forEach((stats, category) => {
    const sharePct =
      totalMembers > 0 ? Math.round((stats.count / totalMembers) * 1000) / 10 : 0;
    items.push({
      category,
      count: stats.count,
      activeCount: stats.activeCount,
      sharePct,
      totalMonthlyPledgeETB: fromSantim(stats.pledgeSantim),
    });
  });

  items.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.category.localeCompare(b.category);
  });

  return items;
}

export interface MemberPastUnpaidSummary {
  pastElapsedMonthsCount: number;
  missedPastMonthsCount: number;
  missedPastPledgeTotalETB: number;
  missedPastMonthNames: string[];
}

/**
 * Counts how many elapsed Ethiopian months in `ethiopianYear` (prior to `nowEth`, plus the
 * current month once Day 20 has passed) have passed without full payment and calculates the
 * cumulative unfulfilled pledge balance across those months.
 */
export function computeMemberPastMonthsUnpaidSummary(params: {
  member: Member;
  monthAmounts: Record<string, number>;
  ethiopianYear: number;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
}): MemberPastUnpaidSummary {
  const {
    member,
    monthAmounts,
    ethiopianYear,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const monthlyExpectedETB = isMemberEffectivelyActive(member)
    ? Math.max(0, Number(member.monthlyPledgeETB) || 0)
    : 0;

  let pastElapsedMonthsCount = 0;
  let missedPastMonthsCount = 0;
  let missedPastSantim = 0;
  const missedPastMonthNames: string[] = [];

  for (const month of ETHIOPIAN_MONTHS) {
    const paidETB = Math.max(0, Number(monthAmounts[month]) || 0);
    if (paidETB <= 0 && isPeriodBeforeMemberRegistration(member, ethiopianYear, month)) {
      continue;
    }
    if (!isElapsedOrCurrentPastDay20Period(ethiopianYear, month, nowEth)) {
      continue;
    }
    pastElapsedMonthsCount += 1;

    if (monthlyExpectedETB <= 0) {
      continue;
    }

    if (toSantim(paidETB) < toSantim(monthlyExpectedETB)) {
      missedPastMonthsCount += 1;
      missedPastSantim += toSantim(subtractETB(monthlyExpectedETB, paidETB));
      missedPastMonthNames.push(month);
    }
  }

  return {
    pastElapsedMonthsCount,
    missedPastMonthsCount,
    missedPastPledgeTotalETB: fromSantim(missedPastSantim),
    missedPastMonthNames,
  };
}

export type MatrixTrackCellStatus =
  | 'paid'
  | 'partial'
  | 'pending'
  | 'unpaid_due'
  | 'upcoming'
  | 'none';

export interface MemberMonthlyTrackCell {
  month: string;
  monthIndex: number;
  expectedETB: number;
  paidETB: number;
  pendingETB: number;
  remainingETB: number;
  status: MatrixTrackCellStatus;
}

export interface MemberMonthlyTrackRow {
  member: Member;
  pledge: MonthlyPledge | null;
  category: MemberCategory;
  baselineMonthlyETB: number;
  cells: MemberMonthlyTrackCell[];
  expectedTotalETB: number;
  paidTotalETB: number;
  pendingTotalETB: number;
  unpaidDueTotalETB: number;
  paidMonthsCount: number;
  partialMonthsCount: number;
  pendingMonthsCount: number;
  unpaidDueMonthsCount: number;
  trackedMonthsCount: number;
  adherencePct: number;
}

export interface MatrixColumnTotal {
  month: string;
  monthIndex: number;
  expectedETB: number;
  paidETB: number;
  paidCount: number;
  dueCount: number;
}

export interface MembersMonthlyPledgedMatrixModel {
  ethiopianYear: number;
  rows: MemberMonthlyTrackRow[];
  columnTotals: MatrixColumnTotal[];
  grandExpectedETB: number;
  grandPaidETB: number;
  grandUnpaidDueETB: number;
  overallAdherencePct: number;
}

/**
 * Computes a complete 12-month Ethiopian calendar pledge adherence matrix
 * across members, honoring historical pledge amendments, Day-20 grace windows,
 * verified contributions, and pending verification entries.
 */
export function computeMembersMonthlyPledgedMatrix(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  contributions: Contribution[];
  ethiopianYear: number;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
}): MembersMonthlyPledgedMatrixModel {
  const {
    members,
    pledges,
    pledgeHistory,
    contributions,
    ethiopianYear,
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const activePledgeByMember = new Map<string, MonthlyPledge>();
  const anyPledgeByMember = new Map<string, MonthlyPledge>();
  for (const p of pledges) {
    if (!anyPledgeByMember.has(p.memberId)) {
      anyPledgeByMember.set(p.memberId, p);
    }
    if (p.status === 'active') {
      activePledgeByMember.set(p.memberId, p);
    }
  }

  // Group non-voided contributions in target year by memberId -> month -> { paidSantim, pendingSantim }
  const contribMap = new Map<string, Map<string, { paidSantim: number; pendingSantim: number }>>();
  for (const c of contributions) {
    if (c.ethiopianYear !== ethiopianYear || c.status === 'voided') continue;
    let mMap = contribMap.get(c.memberId);
    if (!mMap) {
      mMap = new Map();
      contribMap.set(c.memberId, mMap);
    }
    const bucket = mMap.get(c.ethiopianMonth) || { paidSantim: 0, pendingSantim: 0 };
    if (isVerifiedContribution(c)) {
      bucket.paidSantim += toSantim(c.amountETB);
    } else if (c.status === 'pending') {
      bucket.pendingSantim += toSantim(c.amountETB);
    }
    mMap.set(c.ethiopianMonth, bucket);
  }

  const columnTotals: MatrixColumnTotal[] = ETHIOPIAN_MONTHS.map((month, idx) => ({
    month,
    monthIndex: idx,
    expectedETB: 0,
    paidETB: 0,
    paidCount: 0,
    dueCount: 0,
  }));

  const sortedMembers = [...members].sort((a, b) => a.memberId.localeCompare(b.memberId));
  const rows: MemberMonthlyTrackRow[] = [];

  for (const member of sortedMembers) {
    const pledge = activePledgeByMember.get(member.memberId) || anyPledgeByMember.get(member.memberId) || null;
    const memberContribs = contribMap.get(member.memberId);
    const hasYearContribs = Boolean(memberContribs && memberContribs.size > 0);
    const baselineMonthlyETB =
      pledge && pledge.status === 'active'
        ? Math.max(0, Number(pledge.monthlyAmountETB) || 0)
        : Math.max(0, Number(member.monthlyPledgeETB) || Number(pledge?.monthlyAmountETB) || 0);

    if (!pledge && baselineMonthlyETB <= 0 && !hasYearContribs) {
      continue;
    }

    let expectedSantimSum = 0;
    let paidSantimSum = 0;
    let pendingSantimSum = 0;
    let unpaidDueSantimSum = 0;
    let paidMonthsCount = 0;
    let partialMonthsCount = 0;
    let pendingMonthsCount = 0;
    let unpaidDueMonthsCount = 0;
    let trackedMonthsCount = 0;

    const cells: MemberMonthlyTrackCell[] = ETHIOPIAN_MONTHS.map((month, idx) => {
      const bucket = memberContribs?.get(month) || { paidSantim: 0, pendingSantim: 0 };
      const paidSantim = bucket.paidSantim;
      const pendingSantim = bucket.pendingSantim;
      const isBeforeRegUnpaid =
        paidSantim === 0 &&
        pendingSantim === 0 &&
        isPeriodBeforeMemberRegistration(member, ethiopianYear, month);
      const expectedETB = isBeforeRegUnpaid
        ? 0
        : resolveExpectedAmountForPeriod({
            member,
            pledge,
            pledgeHistory,
            ethiopianYear,
            ethiopianMonth: month,
          });
      const expectedSantim = toSantim(expectedETB);
      const paidETB = fromSantim(paidSantim);
      const pendingETB = fromSantim(pendingSantim);
      const remainingSantim = Math.max(0, expectedSantim - paidSantim);
      const remainingETB = fromSantim(remainingSantim);
      const isDuePeriod = isElapsedOrCurrentPastDay20Period(ethiopianYear, month, nowEth);

      let status: MatrixTrackCellStatus = 'none';
      if (paidSantim > 0 && (expectedSantim === 0 || paidSantim >= expectedSantim)) {
        status = 'paid';
        paidMonthsCount += 1;
      } else if (paidSantim > 0 && paidSantim < expectedSantim) {
        status = 'partial';
        partialMonthsCount += 1;
      } else if (pendingSantim > 0) {
        status = 'pending';
        pendingMonthsCount += 1;
      } else if (expectedSantim > 0 && isDuePeriod) {
        status = 'unpaid_due';
        unpaidDueMonthsCount += 1;
        unpaidDueSantimSum += remainingSantim;
      } else if (expectedSantim > 0) {
        status = 'upcoming';
      }

      if (expectedSantim > 0 || paidSantim > 0 || pendingSantim > 0) {
        trackedMonthsCount += 1;
      }

      expectedSantimSum += expectedSantim;
      paidSantimSum += paidSantim;
      pendingSantimSum += pendingSantim;

      columnTotals[idx].expectedETB = addETB(columnTotals[idx].expectedETB, expectedETB);
      columnTotals[idx].paidETB = addETB(columnTotals[idx].paidETB, paidETB);
      if (status === 'paid') columnTotals[idx].paidCount += 1;
      if (status === 'unpaid_due' || status === 'partial') columnTotals[idx].dueCount += 1;

      return {
        month,
        monthIndex: idx,
        expectedETB,
        paidETB,
        pendingETB,
        remainingETB,
        status,
      };
    });

    const expectedTotalETB = fromSantim(expectedSantimSum);
    const paidTotalETB = fromSantim(paidSantimSum);
    const pendingTotalETB = fromSantim(pendingSantimSum);
    const unpaidDueTotalETB = fromSantim(unpaidDueSantimSum);
    const adherencePct =
      expectedSantimSum > 0
        ? Math.min(100, Math.round((paidSantimSum / expectedSantimSum) * 1000) / 10)
        : paidSantimSum > 0
        ? 100
        : 0;

    rows.push({
      member,
      pledge,
      category: member.category || 'other',
      baselineMonthlyETB,
      cells,
      expectedTotalETB,
      paidTotalETB,
      pendingTotalETB,
      unpaidDueTotalETB,
      paidMonthsCount,
      partialMonthsCount,
      pendingMonthsCount,
      unpaidDueMonthsCount,
      trackedMonthsCount,
      adherencePct,
    });
  }

  const grandExpectedETB = addETB(...rows.map((r) => r.expectedTotalETB));
  const grandPaidETB = addETB(...rows.map((r) => r.paidTotalETB));
  const grandUnpaidDueETB = addETB(...rows.map((r) => r.unpaidDueTotalETB));
  const overallAdherencePct =
    grandExpectedETB > 0
      ? Math.min(100, Math.round((grandPaidETB / grandExpectedETB) * 1000) / 10)
      : 0;

  return {
    ethiopianYear,
    rows,
    columnTotals,
    grandExpectedETB,
    grandPaidETB,
    grandUnpaidDueETB,
    overallAdherencePct,
  };
}




