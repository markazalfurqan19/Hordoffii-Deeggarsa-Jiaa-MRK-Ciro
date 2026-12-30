import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  History,
  IdCard,
  Link2,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { formatETB } from '../types';
import { Language } from '../i18n';
import { MemberSummaryReportRow } from '../utils/pdfGenerator';
import {
  MemberVerificationPayload,
  extractVerificationTokenFromScan,
  parseMemberVerificationToken,
} from '../utils/memberVerification';
import { AlFurqaanRedStamp } from './AlFurqaanStamp';

interface ScannedEntry {
  id: string;
  token: string;
  payload: MemberVerificationPayload;
  authentic: boolean;
  reason?: string;
  scannedAtLabel: string;
}

interface MemberCardQrScannerPanelProps {
  isOpen: boolean;
  lang: Language;
  summaryRows: MemberSummaryReportRow[];
  onClose: () => void;
  onSelectMember: (memberId: string, year?: number) => void;
  onOpenVerification?: (token: string) => void;
}

export const MemberCardQrScannerPanel: React.FC<MemberCardQrScannerPanelProps> = ({
  isOpen,
  lang,
  summaryRows,
  onClose,
  onSelectMember,
  onOpenVerification,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanTsRef = useRef<number>(0);
  const lastDecodedTokenRef = useRef<string | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [latestScan, setLatestScan] = useState<ScannedEntry | null>(null);
  const [recentScans, setRecentScans] = useState<ScannedEntry[]>([]);
  const [scanFlash, setScanFlash] = useState(false);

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
          // ignore track cleanup errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore video cleanup errors
      }
    }
  }, []);

  const processDecodedText = useCallback(
    (rawText: string, source: 'camera' | 'upload' | 'manual') => {
      const token = extractVerificationTokenFromScan(rawText);
      if (!token) {
        setScanWarning(
          lang === 'om'
            ? 'QR koodiin kun kan Kaardii Gabaasaa Al-Furqaan miti. Maaloo QR kaardii sirrii agarsiisi.'
            : 'Detected QR code is not an Al-Furqaan Member ID badge. Please scan a valid member card QR.'
        );
        return false;
      }

      if (source === 'camera' && lastDecodedTokenRef.current === token) {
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

      lastDecodedTokenRef.current = token;
      setScanWarning(null);
      setScanFlash(true);
      window.setTimeout(() => setScanFlash(false), 700);

      const nowTime = new Date();
      const scannedAtLabel = `${String(nowTime.getHours()).padStart(2, '0')}:${String(
        nowTime.getMinutes()
      ).padStart(2, '0')}:${String(nowTime.getSeconds()).padStart(2, '0')}`;

      const entry: ScannedEntry = {
        id: `${parsed.payload.memberId}-${Date.now()}`,
        token,
        payload: parsed.payload,
        authentic: parsed.authentic,
        reason: parsed.reason,
        scannedAtLabel,
      };

      setLatestScan(entry);
      setRecentScans((prev) => {
        const deduped = prev.filter((item) => item.token !== token);
        return [entry, ...deduped].slice(0, 5);
      });
      setCameraEnabled(false);
      stopCamera();
      return true;
    },
    [lang, stopCamera]
  );

  useEffect(() => {
    if (!isOpen || !cameraEnabled) {
      stopCamera();
      if (!cameraEnabled) setCameraState('idle');
      return;
    }

    lastDecodedTokenRef.current = null;
    setCameraError(null);
    setCameraState('starting');

    let cancelled = false;

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraState('error');
        setCameraError(
          lang === 'om'
            ? 'Kaameeraan biraawuzarii kana keessatti hin argamne. Suuraa QR ol-kaa’i ykn hidhoo maxxansi.'
            : 'Camera is not supported in this browser. Upload a card image or paste the verification link.'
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

        const tick = (timestamp: number) => {
          if (cancelled) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (timestamp - lastScanTsRef.current >= 110) {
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
                  const matched = processDecodedText(decoded.data, 'camera');
                  if (matched) return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        setCameraState('error');
        setCameraError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? lang === 'om'
              ? 'Hayyamni kaameeraa dhorkameera. Suuraa QR ol-kaa’i ykn hidhoo maxxansi.'
              : 'Camera permission was denied. Allow access or upload a badge image below.'
            : lang === 'om'
              ? 'Kaameeraan banamuu hin dandeenye. Suuraa QR ol-kaa’i ykn hidhoo maxxansi.'
              : 'Could not start camera stream. Upload a badge image or paste the link below.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, cameraEnabled, facingMode, lang, processDecodedText, stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      setLatestScan(null);
      setScanWarning(null);
      setCameraEnabled(true);
      lastDecodedTokenRef.current = null;
    }
  }, [isOpen]);

  const matchedLiveRow = useMemo(() => {
    if (!latestScan) return null;
    return (
      summaryRows.find((r) => r.memberId === latestScan.payload.memberId) || null
    );
  }, [latestScan, summaryRows]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
              ? 'Suuraa kana keessaa QR koodiin hin argamne.'
              : 'No QR code detected in the uploaded image.'
          );
          return;
        }
        processDecodedText(decoded.data, 'upload');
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
    const ok = processDecodedText(manualInput, 'manual');
    if (ok) setManualInput('');
  };

  const handleScanNext = () => {
    lastDecodedTokenRef.current = null;
    setLatestScan(null);
    setScanWarning(null);
    setCameraEnabled(true);
  };

  if (!isOpen) return null;

  return (
    <div className="print:hidden rounded-xl border border-[#D4AF37]/70 bg-white dark:bg-[#0F172A] overflow-hidden shadow-md">
      {/* Header Bar */}
      <div className="bg-gradient-to-r from-[#071B3D] via-[#0F346B] to-[#071B3D] border-b border-[#D4AF37]/50 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/60 flex items-center justify-center shrink-0">
            <Camera className="w-4 h-4 text-[#FACC15]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-white truncate">
              {lang === 'om'
                ? 'Iskaanaara QR Kaardii Miseensaa (Mirkaneessa Ariifachiisaa)'
                : 'Inline QR Badge Scanner (Rapid Verification)'}
            </div>
            <div className="text-[11px] text-[#E7D5AC] truncate">
              {lang === 'om'
                ? 'Fuula kana osoo hin dhiisin kaameraa mobaayiliin QR dubbisi Fi galmee mirkaneessi'
                : 'Scan member QR badges directly inside the report view with instant ledger verification'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label={lang === 'om' ? 'Iskaanaara cufi' : 'Close scanner'}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{lang === 'om' ? 'Cufi' : 'Close'}</span>
        </button>
      </div>

      {/* Main Content Grid */}
      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Live Camera / Upload / Paste */}
        <div className="lg:col-span-5 space-y-3">
          <div
            className={`relative rounded-xl overflow-hidden bg-slate-950 border aspect-[4/3] flex items-center justify-center transition-all ${
              scanFlash
                ? 'border-emerald-400 ring-4 ring-emerald-400/40'
                : 'border-slate-800'
            }`}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`w-full h-full object-cover ${
                cameraState === 'active' ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {cameraState === 'active' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-44 h-44 sm:w-48 sm:h-48">
                  <span className="absolute top-0 left-0 w-6 h-6 border-t-[3px] border-l-[3px] border-[#FACC15] rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-6 h-6 border-t-[3px] border-r-[3px] border-[#FACC15] rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-6 h-6 border-b-[3px] border-l-[3px] border-[#FACC15] rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-6 h-6 border-b-[3px] border-r-[3px] border-[#FACC15] rounded-br-md" />
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-[#FACC15] to-transparent animate-pulse" />
                </div>
              </div>
            )}

            {cameraState === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                <div className="w-6 h-6 rounded-full border-2 border-slate-600 border-t-[#FACC15] animate-spin" />
                <span>{lang === 'om' ? 'Kaameeraan banamaa jira...' : 'Starting camera...'}</span>
              </div>
            )}

            {cameraState === 'idle' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-5 text-center text-slate-200">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                <div className="text-xs font-semibold">
                  {lang === 'om'
                    ? 'Kaameeraan dhaabbateera. Itti aansuuf "Iskaani Itti Fufi" cuqaasi.'
                    : 'Camera paused after scan. Tap Resume to scan the next card.'}
                </div>
                <button
                  type="button"
                  onClick={handleScanNext}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#C6A15B] px-3.5 py-1.5 text-xs font-extrabold text-[#071B3D] cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Iskaani Itti Fufi' : 'Scan Next Card'}</span>
                </button>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-5 text-center text-slate-300">
                <AlertCircle className="w-7 h-7 text-amber-400 shrink-0" />
                <p className="text-xs leading-relaxed">{cameraError}</p>
              </div>
            )}

            {/* Camera Quick Controls */}
            <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-2">
              {cameraState === 'active' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraEnabled(false);
                      stopCamera();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 border border-white/20 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Pause className="w-3 h-3 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Dhaabi' : 'Pause'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((prev) =>
                        prev === 'environment' ? 'user' : 'environment'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 border border-white/20 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Kaameraa Jijjiiri' : 'Flip Cam'}</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {scanWarning && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{scanWarning}</span>
            </div>
          )}

          {/* Upload & Manual Token Input */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5 text-[#071B3D] dark:text-[#FACC15]" />
              <span>{lang === 'om' ? 'Suuraa QR Ol-kaa’i' : 'Upload QR Image'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <form onSubmit={handleManualSubmit} className="flex-1 min-w-[200px] flex items-center gap-1.5">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    lang === 'om'
                      ? 'Hidhoo ?verify=... maxxansi...'
                      : 'Paste ?verify=... URL or token...'
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-8 pr-2.5 py-1.5 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]"
                />
              </div>
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#071B3D] hover:bg-[#123978] px-2.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#FACC15]" />
                <span>{lang === 'om' ? 'Mirkaneessi' : 'Verify'}</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right: Instant Verification Result & Recent Scans */}
        <div className="lg:col-span-7 flex flex-col gap-3 min-w-0">
          {latestScan ? (
            <div
              className={`relative overflow-hidden rounded-xl border-2 p-4 space-y-3 ${
                latestScan.authentic
                  ? 'border-emerald-500/70 bg-emerald-50/55 dark:bg-emerald-950/20'
                  : 'border-rose-500/70 bg-rose-50/60 dark:bg-rose-950/25'
              }`}
            >
              {latestScan.authentic && (
                <div className="absolute -right-2 bottom-2 pointer-events-none select-none z-0">
                  <AlFurqaanRedStamp
                    size={96}
                    opacity={0.14}
                    tilted={true}
                    label={lang === 'om' ? 'MIRKANAA’E' : 'VERIFIED'}
                  />
                </div>
              )}

              <div className="relative z-10 flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {latestScan.authentic ? (
                    <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-black text-slate-900 dark:text-white truncate">
                      {latestScan.payload.memberName}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300">
                      {latestScan.payload.memberId} · {latestScan.payload.ethiopianYear} E.C. · Digest:{' '}
                      <strong>{latestScan.payload.checksum}</strong>
                    </div>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wide border ${
                    latestScan.authentic
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-rose-600 text-white border-rose-700'
                  }`}
                >
                  {latestScan.authentic
                    ? lang === 'om'
                      ? 'MIRKANAA’E (AUTHENTIC)'
                      : 'AUTHENTIC CREDENTIAL'
                    : lang === 'om'
                      ? 'CHECKSUM HIN WAL-SIMNE'
                      : 'CHECKSUM MISMATCH'}
                </span>
              </div>

              <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg bg-white/90 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'om' ? 'Hirmaannaa' : 'Total Paid'}
                  </div>
                  <div className="font-mono-tabular font-black text-emerald-700 dark:text-emerald-400">
                    {formatETB(
                      matchedLiveRow
                        ? matchedLiveRow.totalContributedETB
                        : latestScan.payload.totalContributedETB
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-white/90 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'om' ? 'Waadaa Ji’aa' : 'Monthly Pledge'}
                  </div>
                  <div className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                    {formatETB(
                      matchedLiveRow
                        ? matchedLiveRow.monthlyPledgeETB
                        : latestScan.payload.monthlyPledgeETB
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-white/90 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'om' ? 'Ji’oota Kaffalame' : 'Paid Months'}
                  </div>
                  <div className="font-mono-tabular font-bold text-[#071B3D] dark:text-[#FACC15]">
                    {latestScan.payload.paidMonthsCount} / 12 ({latestScan.payload.progressPct.toFixed(1)}%)
                  </div>
                </div>
                <div className="rounded-lg bg-white/90 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500">
                    {lang === 'om' ? 'Galmee Sirnaa' : 'Live Ledger'}
                  </div>
                  <div
                    className={`font-bold text-[11px] ${
                      matchedLiveRow
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {matchedLiveRow
                      ? lang === 'om'
                        ? '✓ Argameera'
                        : '✓ Matched'
                      : lang === 'om'
                        ? 'Hin argamne'
                        : 'Not in current list'}
                  </div>
                </div>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-2 pt-1">
                {matchedLiveRow && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectMember(
                        matchedLiveRow.memberId,
                        latestScan.payload.ethiopianYear
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#071B3D] hover:bg-[#123978] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <IdCard className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>{lang === 'om' ? 'Kaardii Miseensaa Bani' : 'Open Member Card'}</span>
                  </button>
                )}
                {onOpenVerification && (
                  <button
                    type="button"
                    onClick={() => onOpenVerification(latestScan.token)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-[#0F172A] hover:bg-emerald-50 dark:hover:bg-emerald-950/40 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'Fuula Mirkaneessaa Guutuu' : 'Full Verify Page'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleScanNext}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#C6A15B] px-3 py-1.5 text-xs font-extrabold text-[#071B3D] cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'om' ? 'Kan Biraa Iskaani' : 'Scan Next'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex-1 rounded-xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 p-5 flex flex-col items-center justify-center text-center gap-2 min-h-[155px]">
              <ShieldCheck className="w-8 h-8 text-slate-300 dark:text-slate-600" />
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {lang === 'om'
                  ? 'QR Kaardii Miseensaa Mirkaneessuuf Qophii Dha'
                  : 'Ready to Verify Al-Furqaan Member ID QR Codes'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-sm">
                {lang === 'om'
                  ? 'Kaameraa mobaayiliin koodii QR kaardii irratti qabi ykn suuraa kaardii ol-kaa’i. Bu’aan mirkaneessaa battalumatti asitti mul’ata.'
                  : 'Point your mobile camera at any front or reverse member card QR code, or upload a badge image to verify authenticity instantaneously.'}
              </p>
            </div>
          )}

          {/* Recent Rapid Scans Strip */}
          {recentScans.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <History className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>
                  {lang === 'om'
                    ? `Iskaanawwan Dhiyoo (${recentScans.length})`
                    : `Recent Scans (${recentScans.length})`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentScans.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setLatestScan(entry);
                      const live = summaryRows.find(
                        (r) => r.memberId === entry.payload.memberId
                      );
                      if (live) {
                        onSelectMember(live.memberId, entry.payload.ethiopianYear);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                      entry.authentic
                        ? 'border-emerald-200 dark:border-emerald-800 bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-200 hover:bg-emerald-50'
                        : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        entry.authentic ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <span className="truncate max-w-[140px]">
                      {entry.payload.memberName}
                    </span>
                    <span className="font-mono-tabular text-[10px] text-slate-400">
                      {entry.scannedAtLabel}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
