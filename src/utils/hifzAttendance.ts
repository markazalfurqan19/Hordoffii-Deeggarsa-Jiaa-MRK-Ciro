import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  HifzAttendanceRecord,
  HifzAttendanceScanSource,
  HifzSessionType,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';

export const HIFZ_SESSIONS: readonly HifzSessionType[] = [
  'fajr',
  'morning',
  'afternoon',
  'maghrib',
  'full_day',
] as const;

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatHifzSessionLabel(session: HifzSessionType, lang: Language = 'om'): string {
  const labels: Record<HifzSessionType, { om: string; en: string }> = {
    fajr: { om: 'Subhii (Fajr)', en: 'Fajr Session' },
    morning: { om: 'Ganama', en: 'Morning Session' },
    afternoon: { om: 'Waaree Booda', en: 'Afternoon Session' },
    maghrib: { om: 'Maghriba', en: 'Maghrib Session' },
    full_day: { om: 'Guyyaa Guutuu', en: 'Full Day' },
  };
  return labels[session]?.[lang] ?? session;
}

export function buildHifzAttendanceDocId(
  dateKey: string,
  sessionType: HifzSessionType,
  memberId: string
): string {
  const safeDate = DATE_KEY_RE.test(dateKey) ? dateKey : getLocalDateKey();
  const safeSession = HIFZ_SESSIONS.includes(sessionType) ? sessionType : 'fajr';
  const safeMember = (memberId || '')
    .trim()
    .replace(/[^a-zA-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  const raw = `${safeDate}_${safeSession}_${safeMember || 'MEMBER'}`;
  return VALID_ID_RE.test(raw) ? raw.slice(0, 128) : `${safeDate}_${safeSession}_MEMBER`;
}

export function buildHifzAttendancePayload(params: {
  memberId: string;
  memberName: string;
  sessionType: HifzSessionType;
  scanSource: HifzAttendanceScanSource;
  verified: boolean;
  recordedBy: string;
  recordedByName?: string;
  halqa?: string;
  notes?: string;
  dateKey?: string;
  ethiopianYear?: number;
  now?: Date;
}): Omit<HifzAttendanceRecord, 'id'> {
  const now = params.now ?? new Date();
  const dateKey =
    params.dateKey && DATE_KEY_RE.test(params.dateKey) ? params.dateKey : getLocalDateKey(now);
  const safeSession: HifzSessionType = HIFZ_SESSIONS.includes(params.sessionType)
    ? params.sessionType
    : 'fajr';
  const safeMemberId = ((params.memberId || '').trim() || 'MEMBER').slice(0, 40);
  const safeMemberName = ((params.memberName || '').trim() || safeMemberId).slice(0, 120);
  const recordId = buildHifzAttendanceDocId(dateKey, safeSession, safeMemberId);
  const currentEth = getCurrentEthiopianDate();
  const safeYear = Math.max(
    2000,
    Math.min(2200, Math.round(Number(params.ethiopianYear) || currentEth.year))
  );
  const ethDateLabel = (
    formatEthiopianDate(now, { withMonthName: true, asciiSafe: true }) ||
    `${currentEth.month} ${currentEth.day}, ${currentEth.year}`
  ).slice(0, 64);
  const timeLabel = now
    .toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    .slice(0, 24);
  const safeSource: HifzAttendanceScanSource =
    params.scanSource === 'qr_camera' ||
    params.scanSource === 'qr_image' ||
    params.scanSource === 'qr_manual' ||
    params.scanSource === 'manual_select'
      ? params.scanSource
      : 'qr_camera';

  const payload: Omit<HifzAttendanceRecord, 'id'> = {
    recordId,
    memberId: safeMemberId,
    memberName: safeMemberName,
    dateKey,
    ethiopianDateLabel: ethDateLabel,
    ethiopianYear: safeYear,
    sessionType: safeSession,
    timeLabel: timeLabel || '00:00',
    checkedInAtIso: now.toISOString().slice(0, 64),
    scanSource: safeSource,
    verified: Boolean(params.verified),
    recordedBy: (params.recordedBy || '').trim().slice(0, 128),
  };

  if (typeof params.halqa === 'string' && params.halqa.trim()) {
    payload.halqa = params.halqa.trim().slice(0, 60);
  }
  if (typeof params.recordedByName === 'string' && params.recordedByName.trim()) {
    payload.recordedByName = params.recordedByName.trim().slice(0, 120);
  }
  if (typeof params.notes === 'string' && params.notes.trim()) {
    payload.notes = params.notes.trim().slice(0, 240);
  }

  return payload;
}

export function computeHifzAttendanceStats(params: {
  records: HifzAttendanceRecord[];
  activeMembersCount: number;
  selectedSession: HifzSessionType | 'all';
}): {
  totalCheckIns: number;
  uniqueMembersCount: number;
  sessionCheckIns: number;
  attendanceRatePct: number;
  bySession: Record<HifzSessionType, number>;
} {
  const bySession: Record<HifzSessionType, number> = {
    fajr: 0,
    morning: 0,
    afternoon: 0,
    maghrib: 0,
    full_day: 0,
  };
  const uniqueMembers = new Set<string>();
  const uniqueInSession = new Set<string>();

  params.records.forEach((r) => {
    if (r.sessionType in bySession) {
      bySession[r.sessionType] += 1;
    }
    uniqueMembers.add(r.memberId);
    if (params.selectedSession === 'all' || r.sessionType === params.selectedSession) {
      uniqueInSession.add(r.memberId);
    }
  });

  const sessionCheckIns =
    params.selectedSession === 'all'
      ? params.records.length
      : bySession[params.selectedSession] || 0;
  const activeCount = Math.max(0, params.activeMembersCount);
  const numerator = params.selectedSession === 'all' ? uniqueMembers.size : uniqueInSession.size;
  const attendanceRatePct =
    activeCount > 0 ? Math.min(100, Math.round((numerator / activeCount) * 1000) / 10) : 0;

  return {
    totalCheckIns: params.records.length,
    uniqueMembersCount: uniqueMembers.size,
    sessionCheckIns,
    attendanceRatePct,
    bySession,
  };
}

function escapeCsvCell(value: unknown): string {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildHifzAttendanceCSV(
  records: HifzAttendanceRecord[],
  lang: Language = 'om'
): string {
  const header =
    lang === 'om'
      ? [
          'ID Miseensaa',
          'Maqaa Guutuu',
          'Guyyaa',
          'Guyyaa E.C.',
          'Sagantaa Hifzii',
          'Halqaa',
          'Sa’aatii',
          'Madda',
          'Mirkanaa’e',
        ]
      : [
          'Member ID',
          'Member Name',
          'Date',
          'Ethiopian Date',
          'Hifz Session',
          'Halqa',
          'Time',
          'Source',
          'Verified',
        ];
  const rows = records.map((r) => [
    r.memberId,
    r.memberName,
    r.dateKey,
    r.ethiopianDateLabel,
    formatHifzSessionLabel(r.sessionType, lang),
    r.halqa || '',
    r.timeLabel,
    r.scanSource,
    r.verified ? 'YES' : 'NO',
  ]);
  return '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadHifzAttendanceCSV(
  records: HifzAttendanceRecord[],
  dateKey: string,
  lang: Language = 'om'
): void {
  const csv = buildHifzAttendanceCSV(records, lang);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Al-Furqaan-Hifz-Attendance-${dateKey}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function subscribeHifzAttendanceByDate(
  dateKey: string,
  onUpdate: (records: HifzAttendanceRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeDate = DATE_KEY_RE.test(dateKey) ? dateKey : getLocalDateKey();
  const q = query(
    collection(db, 'hifz_attendance'),
    where('dateKey', '==', safeDate),
    limit(250)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: HifzAttendanceRecord[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<HifzAttendanceRecord, 'id'>),
        }))
        .sort((a, b) => (b.checkedInAtIso || '').localeCompare(a.checkedInAtIso || ''));
      onUpdate(list);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'hifz_attendance');
      }
    }
  );
}

export async function recordHifzAttendance(
  payload: Omit<HifzAttendanceRecord, 'id'>
): Promise<HifzAttendanceRecord> {
  const path = `hifz_attendance/${payload.recordId}`;
  try {
    await setDoc(doc(db, 'hifz_attendance', payload.recordId), payload);
    return { id: payload.recordId, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteHifzAttendance(recordId: string): Promise<void> {
  if (!recordId || !VALID_ID_RE.test(recordId)) return;
  const path = `hifz_attendance/${recordId}`;
  try {
    await deleteDoc(doc(db, 'hifz_attendance', recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
