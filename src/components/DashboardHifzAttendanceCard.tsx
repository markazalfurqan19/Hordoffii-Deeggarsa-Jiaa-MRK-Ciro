import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  QrCode,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  HifzAttendanceRecord,
  HifzAttendanceScanSource,
  HifzSessionType,
  Member,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';
import {
  HIFZ_SESSIONS,
  buildHifzAttendanceDocId,
  buildHifzAttendancePayload,
  computeHifzAttendanceStats,
  deleteHifzAttendance,
  downloadHifzAttendanceCSV,
  formatHifzSessionLabel,
  getLocalDateKey,
  recordHifzAttendance,
  subscribeHifzAttendanceByDate,
} from '../utils/hifzAttendance';
import { isMemberEffectivelyActive } from '../utils/financeEngine';
import { PngExportButton } from './PngExportButton';
import { AttendanceScanEvent, QrBadgeScannerModal } from './QrBadgeScannerModal';

interface DashboardHifzAttendanceCardProps {
  members: Member[];
  currentUserUid?: string;
  currentUserName?: string;
  canRecord: boolean;
  canDelete: boolean;
  lang: Language;
  onInspectToken?: (token: string) => void;
}

export const DashboardHifzAttendanceCard: React.FC<DashboardHifzAttendanceCardProps> = ({
  members,
  currentUserUid,
  currentUserName,
  canRecord,
  canDelete,
  lang,
  onInspectToken,
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const currentEth = getCurrentEthiopianDate();
  const [dateKey, setDateKey] = useState<string>(() => getLocalDateKey());
  const [sessionFilter, setSessionFilter] = useState<HifzSessionType>('fajr');
  const [halqaFilter, setHalqaFilter] = useState<string>('all');
  const [records, setRecords] = useState<HifzAttendanceRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [manualQuery, setManualQuery] = useState<string>('');
  const [manualBusyId, setManualBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!currentUserUid) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const unsub = subscribeHifzAttendanceByDate(
      dateKey,
      (list) => {
        setRecords(list);
        setLoading(false);
      },
      () => {
        setErrorMsg(
          lang === 'om'
            ? 'Galmeen argamaa hifzii fe’amuu hin dandeenye.'
            : 'Unable to load hifz attendance records.'
        );
        setLoading(false);
      }
    );
    return unsub;
  }, [dateKey, currentUserUid, lang]);

  const membersById = useMemo(() => {
    const map = new Map<string, Member>();
    members.forEach((m) => map.set(m.memberId, m));
    return map;
  }, [members]);

  const activeMembersCount = useMemo(
    () => members.filter(isMemberEffectivelyActive).length,
    [members]
  );

  const availableHalqas = useMemo(() => {
    const set = new Set<string>();
    members.forEach((m) => {
      if (m.halqa && m.halqa.trim()) set.add(m.halqa.trim());
    });
    records.forEach((r) => {
      if (r.halqa && r.halqa.trim()) set.add(r.halqa.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [members, records]);

  const stats = useMemo(
    () =>
      computeHifzAttendanceStats({
        records,
        activeMembersCount,
        selectedSession: sessionFilter,
      }),
    [records, activeMembersCount, sessionFilter]
  );

  const visibleRecords = useMemo(() => {
    return records.filter((r) => {
      if (halqaFilter !== 'all' && (r.halqa || '').trim() !== halqaFilter) {
        return false;
      }
      return true;
    });
  }, [records, halqaFilter]);

  const quickMatchMembers = useMemo(() => {
    const q = manualQuery.trim().toLowerCase();
    if (!q) return [];
    return members
      .filter(
        (m) =>
          (m.fullName || '').toLowerCase().includes(q) ||
          (m.memberId || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [members, manualQuery]);

  const showNotice = (tone: 'success' | 'warning' | 'error', text: string) => {
    setStatusNotice({ tone, text });
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const handleSaveCheckIn = async (params: {
    memberId: string;
    memberName: string;
    ethiopianYear: number;
    scanSource: HifzAttendanceScanSource;
    verified: boolean;
  }): Promise<'checked_in' | 'duplicate' | 'invalid'> => {
    if (!currentUserUid || !canRecord) {
      showNotice(
        'error',
        lang === 'om'
          ? 'Hayyama galmee argamaa hin qabdu.'
          : 'You do not have permission to record attendance.'
      );
      return 'invalid';
    }
    const targetDocId = buildHifzAttendanceDocId(dateKey, sessionFilter, params.memberId);
    const alreadyExists = records.some((r) => r.id === targetDocId || r.recordId === targetDocId);
    if (alreadyExists) {
      showNotice(
        'warning',
        lang === 'om'
          ? `${params.memberName} sagantaa ${formatHifzSessionLabel(sessionFilter, lang)} keessatti duraan galmaa’eera.`
          : `${params.memberName} is already checked in for ${formatHifzSessionLabel(sessionFilter, lang)}.`
      );
      return 'duplicate';
    }

    const memberRecord = membersById.get(params.memberId);
    const payload = buildHifzAttendancePayload({
      memberId: params.memberId,
      memberName: memberRecord?.fullName || params.memberName,
      sessionType: sessionFilter,
      scanSource: params.scanSource,
      verified: params.verified,
      recordedBy: currentUserUid,
      recordedByName: currentUserName,
      halqa: memberRecord?.halqa,
      dateKey,
      ethiopianYear: params.ethiopianYear || currentEth.year,
    });

    await recordHifzAttendance(payload);
    showNotice(
      'success',
      lang === 'om'
        ? `${payload.memberName} (${formatHifzSessionLabel(sessionFilter, lang)}) galmaa’eera.`
        : `Checked in ${payload.memberName} for ${formatHifzSessionLabel(sessionFilter, lang)}.`
    );
    return 'checked_in';
  };

  const handleQrAttendanceScan = async (
    event: AttendanceScanEvent
  ): Promise<'checked_in' | 'duplicate' | 'invalid'> => {
    if (!event.authentic) return 'invalid';
    const scanSource: HifzAttendanceScanSource =
      event.source === 'upload'
        ? 'qr_image'
        : event.source === 'manual'
        ? 'qr_manual'
        : 'qr_camera';
    return handleSaveCheckIn({
      memberId: event.memberId,
      memberName: event.memberName,
      ethiopianYear: event.ethiopianYear,
      scanSource,
      verified: true,
    });
  };

  const handleManualMemberCheckIn = async (member: Member) => {
    if (manualBusyId) return;
    setManualBusyId(member.memberId);
    try {
      await handleSaveCheckIn({
        memberId: member.memberId,
        memberName: member.fullName,
        ethiopianYear: currentEth.year,
        scanSource: 'manual_select',
        verified: true,
      });
      setManualQuery('');
    } finally {
      setManualBusyId(null);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!canDelete) return;
    try {
      await deleteHifzAttendance(recordId);
      setConfirmDeleteId(null);
    } catch {
      showNotice(
        'error',
        lang === 'om' ? 'Galmeen haqamuu hin dandeenye.' : 'Unable to delete attendance entry.'
      );
    }
  };

  const selectedDateObj = useMemo(() => {
    const parsed = new Date(`${dateKey}T12:00:00`);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }, [dateKey]);

  return (
    <section
      ref={cardRef}
      className="alf-surface rounded-2xl border border-[#C6A15B]/35 overflow-hidden"
    >
      {/* Header Bar */}
      <div className="bg-[#0B1F3A] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C6A15B]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#C6A15B]/15 border border-[#C6A15B]/50 flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 text-[#F3DF9E]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">
              {lang === 'om'
                ? "Galmee Argamaa Sagantaa Hifzii Qur'aanaa (QR)"
                : "Daily Qur'an Hifz Session Attendance Log"}
            </h3>
            <p className="text-[11px] font-mono-tabular text-slate-300 truncate">
              {formatEthiopianDate(selectedDateObj, { withMonthName: true })} E.C. · {dateKey}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-[#F3DF9E] shrink-0" />
            <input
              type="date"
              aria-label={lang === 'om' ? 'Guyyaa' : 'Attendance Date'}
              value={dateKey}
              onChange={(e) => setDateKey(e.target.value || getLocalDateKey())}
              className="bg-transparent text-white font-mono-tabular text-xs focus:outline-none [color-scheme:dark]"
            />
          </div>
          <PngExportButton
            targetRef={cardRef}
            filename={`Al-Furqaan-Hifz-Attendance-${dateKey}`}
            lang={lang}
            compact
          />
          <button
            type="button"
            disabled={visibleRecords.length === 0}
            onClick={() => downloadHifzAttendanceCSV(visibleRecords, dateKey, lang)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-45 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV ({visibleRecords.length})</span>
          </button>
          {canRecord && (
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5904b] px-3.5 py-1.5 text-xs font-bold text-[#0B1F3A] transition-colors whitespace-nowrap cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>
                {lang === 'om' ? 'QR Iskaani · Argamaa Galmeessi' : 'Scan QR Attendance'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-5 space-y-4">
        {/* Session Switcher & Halqa Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {HIFZ_SESSIONS.map((s) => {
              const active = sessionFilter === s;
              const count = stats.bySession[s] || 0;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSessionFilter(s)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#0B1F3A] text-[#F3DF9E] border-[#0B1F3A] dark:bg-[#C6A15B] dark:text-[#0B1F3A] dark:border-[#C6A15B]'
                      : 'alf-surface-muted alf-border alf-text-secondary hover:alf-text-primary'
                  }`}
                >
                  {formatHifzSessionLabel(s, lang)}
                  <span className="ml-1.5 font-mono-tabular opacity-80">({count})</span>
                </button>
              );
            })}
          </div>

          {availableHalqas.length > 0 && (
            <select
              aria-label={lang === 'om' ? 'Halqaa' : 'Halqa'}
              value={halqaFilter}
              onChange={(e) => setHalqaFilter(e.target.value)}
              className="rounded-lg border alf-border alf-surface-muted px-2.5 py-1.5 text-xs font-semibold alf-text-primary focus:outline-none cursor-pointer"
            >
              <option value="all">
                {lang === 'om' ? 'Halqaa: Hunda' : 'Halqa: All'}
              </option>
              {availableHalqas.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Status Toast */}
        {statusNotice && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs font-semibold flex items-center gap-2 ${
              statusNotice.tone === 'success'
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-200'
                : statusNotice.tone === 'warning'
                ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200'
                : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{statusNotice.text}</span>
          </div>
        )}

        {/* Compact KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border alf-border alf-surface-muted p-3">
            <div className="text-[11px] font-semibold alf-text-muted">
              {lang === 'om' ? 'Galmee Guyyaa Kanaa' : 'Total Check-Ins'}
            </div>
            <div className="mt-1 text-xl font-bold font-mono-tabular alf-text-brand">
              {stats.totalCheckIns}
            </div>
          </div>
          <div className="rounded-xl border alf-border alf-surface-muted p-3">
            <div className="text-[11px] font-semibold alf-text-muted">
              {formatHifzSessionLabel(sessionFilter, lang)}
            </div>
            <div className="mt-1 text-xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
              {stats.sessionCheckIns}
            </div>
          </div>
          <div className="rounded-xl border alf-border alf-surface-muted p-3">
            <div className="text-[11px] font-semibold alf-text-muted">
              {lang === 'om' ? 'Miseensota Argaman' : 'Unique Students/Members'}
            </div>
            <div className="mt-1 text-xl font-bold font-mono-tabular alf-text-primary inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#C6A15B]" />
              <span>{stats.uniqueMembersCount}</span>
            </div>
          </div>
          <div className="rounded-xl border alf-border alf-surface-muted p-3">
            <div className="text-[11px] font-semibold alf-text-muted">
              {lang === 'om' ? 'Reetii Argamaa Sagantaa' : 'Session Rate'}
            </div>
            <div className="mt-1 text-xl font-bold font-mono-tabular text-blue-700 dark:text-blue-400">
              {stats.attendanceRatePct.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Quick Manual Check-In Search (fallback when a card is forgotten) */}
        {canRecord && (
          <div className="relative no-print">
            <div className="flex items-center gap-2 rounded-lg border alf-border alf-surface-muted px-3 py-1.5">
              <Search className="w-3.5 h-3.5 alf-text-muted shrink-0" />
              <input
                type="text"
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder={
                  lang === 'om'
                    ? `Harkaan galmeessi (${formatHifzSessionLabel(sessionFilter, lang)}): maqaa ykn ID barreessi...`
                    : `Quick manual check-in (${formatHifzSessionLabel(sessionFilter, lang)}): search name or ID...`
                }
                className="w-full bg-transparent text-xs alf-text-primary placeholder:alf-text-muted focus:outline-none"
              />
            </div>
            {quickMatchMembers.length > 0 && (
              <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border alf-border bg-white dark:bg-[#0F172A] shadow-lg divide-y alf-border max-h-52 overflow-y-auto">
                {quickMatchMembers.map((m) => {
                  const docId = buildHifzAttendanceDocId(dateKey, sessionFilter, m.memberId);
                  const checkedIn = records.some(
                    (r) => r.id === docId || r.recordId === docId
                  );
                  return (
                    <div
                      key={m.id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold alf-text-primary truncate">{m.fullName}</div>
                        <div className="text-[11px] font-mono-tabular alf-text-muted">
                          {m.memberId}
                          {m.halqa ? ` · ${m.halqa}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={checkedIn || manualBusyId === m.memberId}
                        onClick={() => void handleManualMemberCheckIn(m)}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                          checkedIn
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 cursor-default'
                            : 'bg-[#0B1F3A] text-white hover:bg-[#1a345a] cursor-pointer'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>
                          {checkedIn
                            ? lang === 'om'
                              ? 'Galmaa’e'
                              : 'Logged'
                            : lang === 'om'
                            ? 'Galmeessi'
                            : 'Check In'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Attendance Log Table */}
        {errorMsg ? (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-rose-700 dark:text-rose-300 text-center">
            {errorMsg}
          </div>
        ) : loading ? (
          <div className="p-6 text-center text-xs alf-text-muted">
            {lang === 'om' ? 'Galmeen fe’amaa jira...' : 'Loading attendance log...'}
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className="rounded-xl border border-dashed alf-border p-6 text-center space-y-2">
            <QrCode className="w-7 h-7 mx-auto text-[#C6A15B]/80" />
            <div className="text-xs font-semibold alf-text-primary">
              {lang === 'om'
                ? 'Galmeen argamaa guyyaa kanaa hin jiru.'
                : 'No hifz session check-ins recorded for this date yet.'}
            </div>
            <p className="text-[11px] alf-text-muted">
              {lang === 'om'
                ? 'Kaardii ID CR80 QR iskaani gochuun ykn maqaa barbaaduun galmeessi.'
                : 'Click "Scan QR Attendance" to scan member CR80 badges or use quick search above.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border alf-border">
            <table className="w-full text-left text-xs">
              <thead className="alf-surface-muted border-b alf-border text-[11px] uppercase tracking-wider alf-text-muted">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">#</th>
                  <th className="py-2.5 px-3 font-semibold">
                    {lang === 'om' ? 'Miseensa / Barataa' : 'Member / Student'}
                  </th>
                  <th className="py-2.5 px-3 font-semibold">
                    {lang === 'om' ? 'Sagantaa' : 'Session'}
                  </th>
                  <th className="py-2.5 px-3 font-semibold">
                    {lang === 'om' ? 'Halqaa' : 'Halqa'}
                  </th>
                  <th className="py-2.5 px-3 font-semibold">
                    {lang === 'om' ? 'Sa’aatii' : 'Time'}
                  </th>
                  <th className="py-2.5 px-3 font-semibold">
                    {lang === 'om' ? 'Madda' : 'Source'}
                  </th>
                  {canDelete && (
                    <th className="py-2.5 px-3 font-semibold text-right no-print">
                      {lang === 'om' ? 'Haqi' : 'Action'}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y alf-border">
                {visibleRecords.map((rec, idx) => (
                  <tr
                    key={rec.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-[#1E293B]/35 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono-tabular alf-text-muted">{idx + 1}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold alf-text-primary">{rec.memberName}</div>
                      <div className="text-[11px] font-mono-tabular alf-text-muted">
                        {rec.memberId}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-medium alf-text-primary whitespace-nowrap">
                      {formatHifzSessionLabel(rec.sessionType, lang)}
                    </td>
                    <td className="py-2.5 px-3 alf-text-secondary whitespace-nowrap">
                      {rec.halqa || '—'}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular alf-text-primary whitespace-nowrap">
                      {rec.timeLabel}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {rec.scanSource === 'manual_select'
                          ? lang === 'om'
                            ? 'Harkaan'
                            : 'Manual'
                          : 'QR'}
                      </span>
                    </td>
                    {canDelete && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                        {confirmDeleteId === rec.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteRecord(rec.id)}
                              className="rounded px-2 py-0.5 text-[10px] font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                            >
                              {lang === 'om' ? 'Eeyyee' : 'Yes'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-2 py-0.5 text-[10px] font-semibold border alf-border alf-text-secondary cursor-pointer"
                            >
                              {lang === 'om' ? 'Dhiisi' : 'No'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label="Delete attendance record"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            className="p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reuses the existing QrBadgeScannerModal directly in attendance mode */}
      <QrBadgeScannerModal
        isOpen={scannerOpen}
        lang={lang}
        defaultMode="attendance"
        onClose={() => setScannerOpen(false)}
        onAttendanceCheckIn={handleQrAttendanceScan}
        onScannedToken={(token) => {
          setScannerOpen(false);
          onInspectToken?.(token);
        }}
      />
    </section>
  );
};
