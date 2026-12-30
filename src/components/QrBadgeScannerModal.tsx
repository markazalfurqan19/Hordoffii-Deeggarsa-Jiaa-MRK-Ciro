import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  History,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../i18n';
import {
  extractVerificationTokenFromScan,
  parseMemberVerificationToken,
} from '../utils/memberVerification';

export type QrScannerMode = 'verify' | 'attendance';

export interface AttendanceScanRecord {
  id: string;
  token: string;
  memberId: string;
  memberName: string;
  ethiopianYear: number;
  standing: string;
  authentic: boolean;
  checkedInAtIso: string;
  dateKey: string;
  timeLabel: string;
}

const ATTENDANCE_STORAGE_KEY = 'alf_qr_attendance_records_v1';

function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function loadAttendanceRecords(): AttendanceScanRecord[] {
  try {
    const raw = window.localStorage.getItem(ATTENDANCE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 300);
  } catch {
    return [];
  }
}

function saveAttendanceRecords(records: AttendanceScanRecord[]): void {
  try {
    window.localStorage.setItem(
      ATTENDANCE_STORAGE_KEY,
      JSON.stringify(records.slice(0, 300))
    );
  } catch {
    // ignore storage quota errors
  }
}

function exportAttendanceCsv(records: AttendanceScanRecord[]): void {
  const escape = (val: unknown) => {
    const s = String(val ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Member ID', 'Member Name', 'Year (E.C.)', 'Date', 'Time', 'Authentic', 'Standing'];
  const rows = records.map((r) => [
    r.memberId,
    r.memberName,
    r.ethiopianYear,
    r.dateKey,
    r.timeLabel,
    r.authentic ? 'VERIFIED' : 'INVALID',
    r.standing,
  ]);
  const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Al-Furqaan-QR-Attendance-${getTodayDateKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface AttendanceScanEvent {
  token: string;
  memberId: string;
  memberName: string;
  ethiopianYear: number;
  standing: string;
  authentic: boolean;
  source: 'camera' | 'upload' | 'manual';
}

interface QrBadgeScannerModalProps {
  isOpen: boolean;
  lang: Language;
  defaultMode?: QrScannerMode;
  onClose: () => void;
  onScannedToken: (token: string) => void;
  onAttendanceCheckIn?: (
    event: AttendanceScanEvent
  ) => Promise<'checked_in' | 'duplicate' | 'invalid' | void> | void;
}

export const QrBadgeScannerModal: React.FC<QrBadgeScannerModalProps> = ({
  isOpen,
  lang,
  defaultMode = 'verify',
  onClose,
  onScannedToken,
  onAttendanceCheckIn,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanTsRef = useRef<number>(0);
  const handledScanRef = useRef<boolean>(false);
  const lastAttendanceTokenRef = useRef<{ token: string; ts: number } | null>(null);

  const [mode, setMode] = useState<QrScannerMode>(defaultMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [scannedSuccessLabel, setScannedSuccessLabel] = useState<string | null>(null);
  const [attendanceFlash, setAttendanceFlash] = useState<{
    name: string;
    memberId: string;
    status: 'checked_in' | 'duplicate' | 'invalid';
  } | null>(null);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceScanRecord[]>(() =>
    typeof window !== 'undefined' ? loadAttendanceRecords() : []
  );

  useEffect(() => {
    if (isOpen) {
      setMode(defaultMode);
      setAttendanceRecords(loadAttendanceRecords());
    }
  }, [isOpen, defaultMode]);

  const todayKey = getTodayDateKey();
  const todayCount = useMemo(
    () =>
      attendanceRecords.filter((r) => r.dateKey === todayKey && r.authentic).length,
    [attendanceRecords, todayKey]
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore cleanup errors
      }
    }
  }, []);

  const handleDecodedRawText = useCallback(
    (rawText: string, source: 'camera' | 'upload' | 'manual' = 'camera') => {
      if (mode === 'verify' && handledScanRef.current) return false;
      const token = extractVerificationTokenFromScan(rawText);
      if (!token) {
        setScanWarning(
          lang === 'om'
            ? 'QR koodiin argame kun kan Kaardii Gabaasaa Al-Furqaan miti. Maaloo QR kaardii sirrii irra qabi.'
            : 'Detected QR code is not an Al-Furqaan Member ID badge. Please align a valid badge QR code.'
        );
        return false;
      }
      const parsed = parseMemberVerificationToken(token);
      if (!parsed.validFormat || !parsed.payload) {
        setScanWarning(
          lang === 'om'
            ? 'Koodiin QR kun hin guutamne ykn sirrii miti.'
            : 'Scanned QR credential is malformed or incomplete.'
        );
        return false;
      }

      if (mode === 'attendance') {
        const nowTs = Date.now();
        if (
          source === 'camera' &&
          lastAttendanceTokenRef.current &&
          lastAttendanceTokenRef.current.token === token &&
          nowTs - lastAttendanceTokenRef.current.ts < 3000
        ) {
          return false;
        }
        lastAttendanceTokenRef.current = { token, ts: nowTs };
        setScanWarning(null);

        const payload = parsed.payload;
        const authentic = parsed.authentic;
        const currentToday = getTodayDateKey();

        if (!authentic) {
          setAttendanceFlash({
            name: payload.memberName,
            memberId: payload.memberId,
            status: 'invalid',
          });
          window.setTimeout(() => setAttendanceFlash(null), 2600);
          return false;
        }

        if (!onAttendanceCheckIn) {
          const alreadyCheckedIn = attendanceRecords.some(
            (r) =>
              r.dateKey === currentToday &&
              r.memberId === payload.memberId &&
              r.authentic
          );

          if (alreadyCheckedIn) {
            setAttendanceFlash({
              name: payload.memberName,
              memberId: payload.memberId,
              status: 'duplicate',
            });
            window.setTimeout(() => setAttendanceFlash(null), 2200);
            return false;
          }
        }

        const derivedStanding =
          payload.progressPct >= 100
            ? 'completed'
            : payload.monthStatuses.includes('unpaid_due')
            ? 'unpaid_due'
            : 'active';

        const nowDate = new Date();
        const nextRecord: AttendanceScanRecord = {
          id: `${payload.memberId}-${nowDate.getTime()}`,
          token,
          memberId: payload.memberId,
          memberName: payload.memberName,
          ethiopianYear: payload.ethiopianYear,
          standing: derivedStanding,
          authentic: true,
          checkedInAtIso: nowDate.toISOString(),
          dateKey: currentToday,
          timeLabel: nowDate.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };

        setAttendanceRecords((prev) => {
          const updated = [nextRecord, ...prev].slice(0, 300);
          saveAttendanceRecords(updated);
          return updated;
        });

        if (onAttendanceCheckIn) {
          void Promise.resolve(
            onAttendanceCheckIn({
              token,
              memberId: payload.memberId,
              memberName: payload.memberName,
              ethiopianYear: payload.ethiopianYear,
              standing: derivedStanding,
              authentic: true,
              source,
            })
          )
            .then((result) => {
              const status =
                result === 'duplicate' || result === 'invalid' ? result : 'checked_in';
              setAttendanceFlash({
                name: payload.memberName,
                memberId: payload.memberId,
                status,
              });
              window.setTimeout(() => setAttendanceFlash(null), 2200);
            })
            .catch(() => {
              setAttendanceFlash({
                name: payload.memberName,
                memberId: payload.memberId,
                status: 'invalid',
              });
              window.setTimeout(() => setAttendanceFlash(null), 2400);
            });
          return false;
        }

        setAttendanceFlash({
          name: payload.memberName,
          memberId: payload.memberId,
          status: 'checked_in',
        });
        window.setTimeout(() => setAttendanceFlash(null), 2000);
        return false; // Keep camera active for continuous scanning
      }

      handledScanRef.current = true;
      setScanWarning(null);
      setScannedSuccessLabel(`${parsed.payload.memberName} (${parsed.payload.memberId})`);
      stopCamera();
      window.setTimeout(() => {
        onScannedToken(token);
      }, 280);
      return true;
    },
    [mode, lang, attendanceRecords, onScannedToken, onAttendanceCheckIn, stopCamera]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    handledScanRef.current = false;
    setScannedSuccessLabel(null);
    setScanWarning(null);
    setCameraError(null);
    setCameraState('starting');

    let cancelled = false;

    const startCameraAndLoop = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraState('error');
        setCameraError(
          lang === 'om'
            ? 'Kaameeraan biraawuzarii kana keessatti hin argamne. Suuraa QR ol-kaa’i ykn hidhoo maxxansi.'
            : 'Camera access is not supported in this browser. Upload a card image or paste the verification link below.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraState('active');

        const scanFrame = (timestamp: number) => {
          if (cancelled || (mode === 'verify' && handledScanRef.current)) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (timestamp - lastScanTsRef.current >= 120) {
              lastScanTsRef.current = timestamp;
              const targetW = Math.min(720, v.videoWidth);
              const scale = targetW / v.videoWidth;
              const targetH = Math.max(1, Math.round(v.videoHeight * scale));
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const decoded = jsQR(imgData.data, targetW, targetH, {
                  inversionAttempts: 'attemptBoth',
                });
                if (decoded?.data) {
                  const accepted = handleDecodedRawText(decoded.data, 'camera');
                  if (accepted) return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? lang === 'om'
              ? 'Hayyamni kaameeraa dhorkameera. Maaloo hayyama kaameeraa bani ykn suuraa kaardii ol-kaa’i.'
              : 'Camera permission was denied. Please allow camera access or upload a card image below.'
            : lang === 'om'
              ? 'Kaameeraan banamuu hin dandeenye. Maaloo suuraa QR ol-kaa’i ykn hidhoo maxxansi.'
              : 'Could not start camera stream. You can still upload a badge image or paste the verification link below.';
        setCameraState('error');
        setCameraError(msg);
      }
    };

    void startCameraAndLoop();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, facingMode, lang, mode, handleDecodedRawText, stopCamera]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, stopCamera]);

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanWarning(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, canvas.width, canvas.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!decoded?.data) {
          setScanWarning(
            lang === 'om'
              ? 'Suuraa ol-kaa’ame keessaa QR koodiin hin argamne. Maaloo suuraa qulqulluu filadhu.'
              : 'No QR code detected in the uploaded image. Try a sharper image or crop closer to the QR badge.'
          );
          return;
        }
        handleDecodedRawText(decoded.data, 'upload');
      };
      img.onerror = () => {
        setScanWarning(
          lang === 'om'
            ? 'Suuraan kun dubbifamuu hin dandeenye.'
            : 'Unable to read the selected image file.'
        );
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedRawText(manualInput, 'manual');
    if (mode === 'attendance') setManualInput('');
  };

  const handleClearAttendance = () => {
    setAttendanceRecords([]);
    saveAttendanceRecords([]);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        lang === 'om'
          ? 'Iskaanaara QR Kaardii Al-Furqaan'
          : 'Al-Furqaan QR Badge Scanner'
      }
      onClick={() => {
        stopCamera();
        onClose();
      }}
      className="alf-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="alf-modal-panel w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-[#D4AF37]/50 bg-white dark:bg-[#0F172A] shadow-2xl"
      >
        {/* Header */}
        <div className="bg-[#071B3D] text-white px-5 py-3.5 border-b border-[#D4AF37]/40 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4 text-[#FACC15]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {lang === 'om'
                  ? 'QR Kaardii CR80 — Argama Fi Mirkaneessa'
                  : 'CR80 Card QR Scanner — Attendance & Verification'}
              </h3>
              <p className="text-[11px] text-[#E7D5AC] truncate">
                {mode === 'attendance'
                  ? lang === 'om'
                    ? 'Iskaana walitti fufaa: kaardii miseensotaa argamaaf galmeessi'
                    : 'Continuous check-in mode: scan member cards one after another'
                  : lang === 'om'
                    ? 'Kaameraa gara QR kaardii qabi — battalumatti ni mirkaneessa'
                    : 'Point camera at a digital CR80 card QR to verify immediately'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label={lang === 'om' ? 'Cufi' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 sm:px-5 pt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-100 dark:bg-[#0B1120] p-0.5">
            <button
              type="button"
              onClick={() => setMode('verify')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                mode === 'verify'
                  ? 'bg-[#071B3D] text-[#FACC15] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Mirkaneessa' : 'Verify Card'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('attendance')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                mode === 'attendance'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Argama' : 'Attendance'}</span>
              {todayCount > 0 && (
                <span className="ml-0.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-mono-tabular">
                  {todayCount}
                </span>
              )}
            </button>
          </div>

          {mode === 'attendance' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                {lang === 'om' ? "Har'a:" : 'Today:'} {todayCount}
              </span>
              {attendanceRecords.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => exportAttendanceCsv(attendanceRecords)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAttendance}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                    title={lang === 'om' ? 'Galmee qulqulleessi' : 'Clear log'}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className={`grid grid-cols-1 gap-4 ${mode === 'attendance' ? 'md:grid-cols-12' : ''}`}>
            {/* Camera Viewfinder */}
            <div className={mode === 'attendance' ? 'md:col-span-7 space-y-3' : 'space-y-3'}>
              <div
                className={`relative rounded-xl overflow-hidden bg-slate-950 border aspect-[4/3] flex items-center justify-center transition-all ${
                  attendanceFlash?.status === 'checked_in'
                    ? 'border-emerald-400 ring-4 ring-emerald-400/35'
                    : attendanceFlash?.status === 'duplicate'
                      ? 'border-amber-400 ring-4 ring-amber-400/35'
                      : attendanceFlash?.status === 'invalid'
                        ? 'border-rose-500 ring-4 ring-rose-500/35'
                        : 'border-slate-800'
                }`}
              >
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`w-full h-full object-cover ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {cameraState === 'active' && !scannedSuccessLabel && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="relative w-48 h-48 sm:w-52 sm:h-52">
                      <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#FACC15] rounded-tl-md" />
                      <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#FACC15] rounded-tr-md" />
                      <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#FACC15] rounded-bl-md" />
                      <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#FACC15] rounded-br-md" />
                      <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-[#FACC15] to-transparent animate-pulse" />
                    </div>
                  </div>
                )}

                {attendanceFlash && (
                  <div
                    className={`absolute top-3 inset-x-3 rounded-xl px-3 py-2 flex items-center gap-2 text-xs font-bold shadow-lg ${
                      attendanceFlash.status === 'checked_in'
                        ? 'bg-emerald-700/95 text-white'
                        : attendanceFlash.status === 'duplicate'
                          ? 'bg-amber-600/95 text-white'
                          : 'bg-rose-700/95 text-white'
                    }`}
                  >
                    {attendanceFlash.status === 'checked_in' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {attendanceFlash.status === 'checked_in'
                        ? lang === 'om'
                          ? `Galmaa’e: ${attendanceFlash.name}`
                          : `Checked in: ${attendanceFlash.name}`
                        : attendanceFlash.status === 'duplicate'
                          ? lang === 'om'
                            ? `Duraan galmaa’eera: ${attendanceFlash.name}`
                            : `Already checked in: ${attendanceFlash.name}`
                          : lang === 'om'
                            ? `Kaardiin hin mirkanoofne: ${attendanceFlash.memberId}`
                            : `Invalid signature: ${attendanceFlash.memberId}`}
                    </span>
                  </div>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                    <div className="w-7 h-7 rounded-full border-2 border-slate-600 border-t-[#FACC15] animate-spin" />
                    <span>{lang === 'om' ? 'Kaameeraan banamaa jira...' : 'Starting camera...'}</span>
                  </div>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-slate-300">
                    <AlertCircle className="w-7 h-7 text-amber-400 shrink-0" />
                    <p className="text-xs leading-relaxed">{cameraError}</p>
                  </div>
                )}

                {scannedSuccessLabel && (
                  <div className="absolute inset-0 bg-emerald-950/90 flex flex-col items-center justify-center gap-2 px-6 text-center text-white">
                    <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                    <div className="text-sm font-bold">{scannedSuccessLabel}</div>
                    <div className="text-xs text-emerald-200">
                      {lang === 'om'
                        ? 'Ragaan mirkanaa’aa banamaa jira...'
                        : 'Opening verified credential...'}
                    </div>
                  </div>
                )}

                {cameraState === 'active' && (
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((prev) =>
                        prev === 'environment' ? 'user' : 'environment'
                      )
                    }
                    className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-900 border border-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Kaameraa Jijjiiri' : 'Switch Camera'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Attendance Check-In Log Sidebar */}
            {mode === 'attendance' && (
              <div className="md:col-span-5 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-3 flex flex-col max-h-[290px]">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200 dark:border-[#1E293B]">
                  <span className="text-xs font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#C6A15B]" />
                    <span>{lang === 'om' ? 'Galmee Argamaa' : 'Attendance Log'}</span>
                  </span>
                  <span className="text-[11px] font-mono-tabular text-slate-500">
                    {attendanceRecords.length}
                  </span>
                </div>

                {attendanceRecords.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-center text-[11px] text-slate-500 dark:text-slate-400 px-3 py-6">
                    {lang === 'om'
                      ? 'Kaardii CR80 miseensotaa iskaani — namni argame asitti galmaa’a.'
                      : 'Scan CR80 member cards to log attendance check-ins here.'}
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-200/80 dark:divide-[#1E293B] pr-1">
                    {attendanceRecords.slice(0, 40).map((rec) => (
                      <div
                        key={rec.id}
                        className="py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {rec.memberName}
                          </div>
                          <div className="font-mono-tabular text-[10px] text-slate-500">
                            {rec.memberId} · {rec.dateKey} {rec.timeLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            onScannedToken(rec.token);
                          }}
                          className="shrink-0 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                        >
                          {lang === 'om' ? 'Ilaali' : 'View'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {scanWarning && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{scanWarning}</span>
            </div>
          )}

          {/* Fallback Actions: Upload Card Image / Paste Link */}
          <div className="grid grid-cols-1 gap-3 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {lang === 'om'
                  ? 'Ykn suuraa kaardii (PNG/JPG) irraa dubbisi:'
                  : 'Or decode from a saved ID badge image:'}
              </span>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5 text-[#071B3D] dark:text-[#FACC15]" />
                <span>{lang === 'om' ? 'Suuraa Ol-kaa’i' : 'Upload QR Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    lang === 'om'
                      ? 'Hidhoo ?verify=... ykn koodii maxxansi...'
                      : 'Paste ?verify=... URL or credential token...'
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                />
              </div>
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#071B3D] hover:bg-[#123978] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {mode === 'attendance' ? (
                  <>
                    <ClipboardCheck className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Galmeessi' : 'Check In'}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Mirkaneessi' : 'Verify'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
