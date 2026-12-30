export type MemberStatus =
  | 'monthly'
  | 'semi_annual'
  | 'annual'
  | 'active'
  | 'inactive'
  | 'suspended';

export type MemberGender = 'male' | 'female' | 'unspecified';

export type MemberCategory =
  | 'student'
  | 'merchant'
  | 'gov_employee'
  | 'self_employed'
  | 'ngo'
  | 'other'
  | 'teacher'
  | 'supporter';

export type PaymentMethod =
  | 'bank_transfer'
  | 'telebirr'
  | 'ebirr'
  | 'cash'
  | 'other'
  | 'cbe'
  | 'awash'
  | 'cbe_birr';

export type ContributionStatus = 'completed' | 'verified' | 'pending' | 'voided';

export type PledgeStatus = 'active' | 'suspended' | 'completed' | 'cancelled';

export type PledgeDurationType = 'ongoing' | 'fixed';

export type PledgeChangeType =
  | 'created'
  | 'amended'
  | 'suspended'
  | 'cancelled'
  | 'reactivated'
  | 'completed';

export type ObligationStatus =
  | 'unpaid'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'pending_verification';

export type NotificationChannel = 'website' | 'telegram' | 'whatsapp' | 'sms' | 'email';

export type NotificationEventType =
  | 'pledge_registered'
  | 'pledge_amended'
  | 'monthly_reminder'
  | 'payment_recorded'
  | 'payment_verified'
  | 'partial_payment'
  | 'outstanding_reminder'
  | 'pledge_status_changed';

export type AdminRoleType = 'owner' | 'admin' | 'finance_officer' | 'auditor';

export interface Member {
  id: string;
  fullName: string;
  phoneNumber: string;
  altPhoneNumber?: string;
  gender?: MemberGender;
  email?: string;
  halqa?: string;
  memberId: string;
  monthlyPledgeETB: number;
  status: MemberStatus;
  category?: MemberCategory;
  city?: string;
  kebele?: string;
  registrationDate?: string;
  photoUrl?: string;
  notes?: string;
  memberAccountEmail?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  createdBy: string;
  createdByEmail?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type PublicRegistrationReviewStatus = 'pending_review' | 'approved' | 'rejected';

export interface PublicRegistration {
  id: string;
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
  reviewStatus: PublicRegistrationReviewStatus;
  submittedByUid?: string;
  reviewedBy?: string;
  reviewedByEmail?: string;
  reviewedAt?: string;
  approvedMemberId?: string;
  reviewNotes?: string;
  createdAt: string;
}

export type UserAuthMethod = 'password' | 'email' | 'google' | 'telegram' | 'whatsapp';

export type UserAccountType = 'member' | 'organization';

export type SignInRoleChoice = 'member' | 'organization' | 'staff';

export interface UserAccountProfile {
  username: string;
  displayName: string;
  authMethod: UserAuthMethod;
  accountType?: UserAccountType;
  organizationName?: string;
  email?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface QuickFillMemberUpdate {
  phoneNumber: string;
  altPhoneNumber?: string;
  email?: string;
  memberAccountEmail?: string;
  telegramUsername?: string;
  whatsappPhone?: string;
  city?: string;
  kebele?: string;
  gender?: MemberGender;
  halqa?: string;
  notes?: string;
}

export interface MonthlyPledge {
  id: string;
  pledgeReference: string;
  memberId: string;
  memberName: string;
  monthlyAmountETB: number;
  startMonth: string;
  startYear: number;
  durationType: PledgeDurationType;
  durationMonths?: number;
  paymentFrequency: 'monthly';
  preferredPaymentMethod: PaymentMethod;
  registrationDate: string;
  status: PledgeStatus;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PledgeHistoryEntry {
  id: string;
  pledgeId: string;
  pledgeReference: string;
  memberId: string;
  memberName: string;
  changeType: PledgeChangeType;
  previousAmountETB: number;
  newAmountETB: number;
  previousStatus?: PledgeStatus;
  newStatus: PledgeStatus;
  effectiveMonth: string;
  effectiveYear: number;
  reason?: string;
  changedBy: string;
  changedByEmail: string;
  createdAt: string;
}

export interface MonthlyObligation {
  id: string;
  memberId: string;
  memberName: string;
  pledgeId?: string;
  pledgeReference?: string;
  ethiopianMonth: string;
  ethiopianYear: number;
  expectedAmountETB: number;
  paidAmountETB: number;
  pendingAmountETB: number;
  remainingAmountETB: number;
  status: ObligationStatus;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Contribution {
  id: string;
  memberId: string;
  memberName: string;
  receiptNumber: string;
  amountETB: number;
  ethiopianMonth: string;
  ethiopianYear: number;
  paymentMethod: PaymentMethod;
  transactionReference?: string;
  proofFileUrl?: string;
  proofFileName?: string;
  notes?: string;
  pledgeId?: string;
  obligationId?: string;
  paymentDate?: string;
  isAdvancePayment?: boolean;
  verifiedBy?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  reversalReason?: string;
  reversedBy?: string;
  reversedAt?: string;
  recordedBy: string;
  status: ContributionStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  recipientMemberId?: string;
  recipientName?: string;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  title: string;
  message: string;
  dedupeKey?: string;
  deliveryStatus: 'recorded' | 'sent' | 'failed';
  read: boolean;
  ethiopianMonth?: string;
  ethiopianYear?: number;
  createdBy: string;
  createdAt: string;
}

export type HifzSessionType = 'fajr' | 'morning' | 'afternoon' | 'maghrib' | 'full_day';
export type HifzAttendanceScanSource = 'qr_camera' | 'qr_image' | 'qr_manual' | 'manual_select';

export interface HifzAttendanceRecord {
  id: string;
  recordId: string;
  memberId: string;
  memberName: string;
  dateKey: string;
  ethiopianDateLabel: string;
  ethiopianYear: number;
  sessionType: HifzSessionType;
  halqa?: string;
  timeLabel: string;
  checkedInAtIso: string;
  scanSource: HifzAttendanceScanSource;
  verified: boolean;
  recordedBy: string;
  recordedByName?: string;
  notes?: string;
}

export type BulkReminderChannelMode = 'whatsapp' | 'sms' | 'both';

export interface BulkReminderConfig {
  gracePeriodDay: number;
  autoTriggerEnabled: boolean;
  channelMode: BulkReminderChannelMode;
  templateText: string;
}

export interface AdminRole {
  id: string;
  email: string;
  role: AdminRoleType;
  grantedBy: string;
  grantedAt: string;
}

export interface CenterSetting {
  centerName: string;
  phone?: string;
  email?: string;
  bankAccountDetails?: string;
  bankInfoImage?: string;
  monthlyTargetETB?: number;
  defaultCurrency?: 'ETB';
  financialYear?: number;
  calendarSystem?: 'ethiopian' | 'gregorian';
  memberIdFormat?: string;
  pledgeRefFormat?: string;
  receiptFormat?: string;
  reminderDayOfMonth?: number;
  enabledChannels?: NotificationChannel[];
  enabledEvents?: NotificationEventType[];
  allowAdvancePayments?: boolean;
  requirePaymentVerification?: boolean;
  allowMemberSelfRegistration?: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export type AuditAction =
  | 'member_created'
  | 'member_updated'
  | 'member_deleted'
  | 'pledge_created'
  | 'pledge_amended'
  | 'pledge_status_changed'
  | 'obligation_generated'
  | 'contribution_created'
  | 'contribution_updated'
  | 'contribution_verified'
  | 'contribution_deleted'
  | 'payment_reversed'
  | 'notification_sent'
  | 'admin_granted'
  | 'admin_revoked'
  | 'settings_updated';

export type AuditTargetType =
  | 'member'
  | 'pledge'
  | 'obligation'
  | 'contribution'
  | 'notification'
  | 'admin'
  | 'settings';

export interface AuditLog {
  id: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  targetLabel: string;
  details?: string;
  actorUid: string;
  actorEmail: string;
  actorName?: string;
  createdAt: string;
}

export const SCHEMA_LIMITS = {
  MEMBER_FULL_NAME: 120,
  MEMBER_PHONE: 30,
  MEMBER_EMAIL: 100,
  MEMBER_TELEGRAM: 64,
  MEMBER_HALQA: 60,
  MEMBER_CODE: 30,
  MEMBER_CITY: 80,
  MEMBER_KEBELE: 80,
  MEMBER_NOTES: 300,
  MEMBER_PHOTO_URL: 150000,
  PLEDGE_REF: 40,
  PLEDGE_NOTES: 300,
  PLEDGE_REASON: 240,
  CONTRIBUTION_MEMBER_ID: 64,
  CONTRIBUTION_MEMBER_NAME: 120,
  CONTRIBUTION_RECEIPT: 40,
  CONTRIBUTION_MONTH: 30,
  CONTRIBUTION_TX_REF: 100,
  CONTRIBUTION_PROOF_URL: 250000,
  CONTRIBUTION_PROOF_NAME: 120,
  CONTRIBUTION_NOTES: 300,
  CONTRIBUTION_VERIFICATION_NOTES: 300,
  ORGANIZATION_NAME: 120,
  NOTIFICATION_TITLE: 140,
  NOTIFICATION_MESSAGE: 500,
  NOTIFICATION_DEDUPE: 120,
  ADMIN_EMAIL: 120,
  SETTING_CENTER_NAME: 150,
  SETTING_PHONE: 40,
  SETTING_EMAIL: 100,
  SETTING_BANK_DETAILS: 500,
  SETTING_BANK_IMAGE: 250000,
  SETTING_FORMAT: 40,
  AUDIT_TARGET_ID: 128,
  AUDIT_TARGET_LABEL: 160,
  AUDIT_DETAILS: 300,
  AUDIT_ACTOR_UID: 128,
  AUDIT_ACTOR_EMAIL: 120,
  AUDIT_ACTOR_NAME: 120,
  MAX_TARGET_ETB: 1000000000,
  PUBLIC_REG_REF: 40,
  PUBLIC_REG_INVITE_TOKEN: 160,
  PUBLIC_REG_REVIEW_NOTES: 300,
  DOC_ID: 128,
} as const;

export interface BankAccountItem {
  bankShortName: string;
  bankFullName: string;
  accountNumber: string;
  accountName?: string;
}

export const AL_FURQAAN_BANK_ACCOUNTS: readonly BankAccountItem[] = [
  {
    bankShortName: 'CBE',
    bankFullName: 'Commercial Bank of Ethiopia',
    accountNumber: '1000642788314',
    accountName: 'Markazul Furqan Ye Hifzcenter',
  },
  {
    bankShortName: 'Hijraa',
    bankFullName: 'Hijra Bank',
    accountNumber: '1007912350001',
    accountName: 'Hifzii Quran Al Fur',
  },
  {
    bankShortName: 'Awash',
    bankFullName: 'Awash Bank',
    accountNumber: '014251493991800',
    accountName: 'Hifzii Quran Al',
  },
  {
    bankShortName: 'CBO',
    bankFullName: 'Commercial Bank of Oromia',
    accountNumber: '1000093683677',
    accountName: 'Wirt.Hif.Qur.Al Fur.',
  },
  {
    bankShortName: 'Siinqee Baank',
    bankFullName: 'Siinqee Bank',
    accountNumber: '1079490491918',
  },
  {
    bankShortName: 'Rammis',
    bankFullName: 'Rammis Bank',
    accountNumber: '1010000319901',
    accountName: 'Markazul Furqaan Hifz Center',
  },
] as const;

export const HARDCODED_OWNER_EMAILS = [
  'markazalfurqan19@gmail.com',
  'iibrahimabdela@gmail.com',
  'shaxaa72@gmail.com',
] as const;

export const ETHIOPIAN_MONTHS = [
  'Fulbaana',
  'Onkololeessa',
  'Sadaasa',
  'Muddee',
  'Amajjii',
  'Guraandhala',
  'Bitootessa',
  'Ebla',
  'Caamsaa',
  'Waxabajjii',
  'Adoolessa',
  'Hagayya',
] as const;

import {
  ETHIOPIAN_CALENDAR_MONTHS,
  ethiopianToIsoDate,
  formatEthiopianDate,
  gregorianToEthiopian,
} from './utils/ethiopianCalendar';

export {
  ETHIOPIAN_CALENDAR_MONTHS,
  ethiopianToIsoDate,
  formatEthiopianDate,
  gregorianToEthiopian,
};

/**
 * Converts a Gregorian Date to the exact active Ethiopian Calendar Year, Month name, and Day.
 * When the calendar is in the 13th month (Qaammee / Pagume), maps billing month to Hagayya
 * so 12-month recurring pledge ledgers remain consistent while preserving exact calendar year & day.
 */
export function getCurrentEthiopianDate(
  date: Date = new Date()
): { month: string; year: number; day: number; monthNumber: number } {
  const eth = gregorianToEthiopian(date);
  const billingMonthIdx = Math.min(ETHIOPIAN_MONTHS.length - 1, Math.max(0, eth.month - 1));
  return {
    month: ETHIOPIAN_MONTHS[billingMonthIdx],
    year: eth.year,
    day: eth.day,
    monthNumber: eth.month,
  };
}

export function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, SCHEMA_LIMITS.DOC_ID);
}

export function formatETB(amount: number): string {
  return `${new Intl.NumberFormat('en-ET', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount)} ETB`;
}
