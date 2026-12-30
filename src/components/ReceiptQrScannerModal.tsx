import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Link2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../i18n';
import { ParsedPaymentReceiptQr, parseCbeReceiptQrPayload } from '../utils/paymentLink';

interface ReceiptQrScannerModalProps {
  isOpen: boolean;
  lang: Language;
  onClose: () => void;
  onReceiptParsed: (parsed: ParsedPaymentReceiptQr) => void;
}

export const ReceiptQrScannerModal: React.FC<ReceiptQrScannerModalProps> = ({
  isOpen,
  lang,
  onClose,
  onReceiptParsed,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanTsRef = useRef<number>(0);
  const handledScanRef = useRef<boolean>(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [parsedSuccess, setParsedSuccess] = useState<ParsedPaymentReceiptQr | null>(null);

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
          // ignore track stop failures
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore video cleanup failures
      }
    }
  }, []);

  const handleDecodedRawText = useCallback(
    (rawText: string) => {
      if (handledScanRef.current) return false;
      const parsed = parseCbeReceiptQrPayload(rawText);
      if (!parsed.valid || !parsed.referenceId) {
        setScanWarning(
          lang === 'om'
            ? 'QR koodiin kun ragaalee nagahee CBE (FT...) ykn Telebirr sirrii hin qabu.'
            : 'QR code detected, but no CBE (FT...) or Telebirr transaction receipt reference was found.'
        );
        return false;
      }

      handledScanRef.current = true;
      setScanWarning(null);
      setParsedSuccess(parsed);
      stopCamera();
      window.setTimeout(() => {
        onReceiptParsed(parsed);
        onClose();
      }, 320);
      return true;
    },
    [lang, onClose, onReceiptParsed, stopCamera]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    handledScanRef.current = false;
    setParsedSuccess(null);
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
            ? 'Kaameeraan biraawuzarii kana keessatti hin argamne. Suuraa nagahee CBE ol-kaa’aa ykn linkii maxxansaa.'
            : 'Camera access is unavailable here. Upload a CBE/Telebirr receipt image or paste the QR link below.'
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
          if (cancelled || handledScanRef.current) return;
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
                  const accepted = handleDecodedRawText(decoded.data);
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
              ? 'Hayyamni kaameeraa dhorkameera. Suuraa nagahee ol-kaa’aa ykn koodii maxxansaa.'
              : 'Camera permission was denied. Upload a receipt screenshot or paste the receipt QR link below.'
            : lang === 'om'
              ? 'Kaameeraan banamuu hin dandeenye. Suuraa nagahee CBE/Telebirr ol-kaa’aa.'
              : 'Could not start camera stream. Upload a CBE/Telebirr receipt screenshot or paste its QR text below.';
        setCameraState('error');
        setCameraError(msg);
      }
    };

    void startCameraAndLoop();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, facingMode, lang, handleDecodedRawText, stopCamera]);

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

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
              ? 'Suuraa nagahee kana keessaa QR koodiin hin argamne. Maaloo suuraa qulqulluu filadhaa.'
              : 'No QR code detected inside the uploaded receipt image. Try cropping closer to the receipt QR code.'
          );
          return;
        }
        handleDecodedRawText(decoded.data);
      };
      img.onerror = () => {
        setScanWarning(
          lang === 'om'
            ? 'Suuraan kun dubbifamuu hin dandeenye.'
            : 'Unable to read the selected receipt image.'
        );
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedRawText(manualInput);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        lang === 'om' ? 'Iskaanaara QR Nagahee CBE / Telebirr' : 'CBE & Telebirr Receipt QR Scanner'
      }
      className="fixed inset-0 z-50 flex items-center justify-center alf-backdrop backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border-2 alf-border-strong alf-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="alf-geometric-banner text-white px-5 py-3.5 border-b border-amber-400/35 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {lang === 'om'
                  ? 'QR Nagahee CBE / Telebirr Iskaani'
                  : 'Scan CBE / Telebirr Receipt QR'}
              </h3>
              <p className="text-[11px] text-slate-200 truncate">
                {lang === 'om'
                  ? 'Kaameraa ykn suuraa nagahee fayyadamuun FT... / Ref battalumatti baasi'
                  : 'Scan printed receipt or uploaded screenshot to extract FT... & amount'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label={lang === 'om' ? 'Cufi' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Camera Viewfinder */}
          <div className="relative rounded-xl overflow-hidden bg-slate-950 border alf-border aspect-[4/3] flex items-center justify-center">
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

            {cameraState === 'active' && !parsedSuccess && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-52 h-52 sm:w-56 sm:h-56">
                  <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-amber-400 rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-amber-400 rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-amber-400 rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-amber-400 rounded-br-md" />
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
                </div>
              </div>
            )}

            {cameraState === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-xs">
                <div className="w-7 h-7 rounded-full border-2 border-slate-600 border-t-amber-400 animate-spin" />
                <span>{lang === 'om' ? 'Kaameeraan banamaa jira...' : 'Starting camera...'}</span>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-slate-300">
                <AlertCircle className="w-7 h-7 text-amber-400 shrink-0" />
                <p className="text-xs leading-relaxed">{cameraError}</p>
              </div>
            )}

            {parsedSuccess && (
              <div className="absolute inset-0 bg-emerald-950/90 flex flex-col items-center justify-center gap-2 px-6 text-center text-white">
                <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                <div className="text-sm font-extrabold font-mono-tabular">
                  {parsedSuccess.referenceId}
                </div>
                <div className="text-xs text-emerald-200">
                  {parsedSuccess.channel === 'telebirr' ? 'Telebirr' : 'CBE'}
                  {parsedSuccess.amountETB ? ` · ${parsedSuccess.amountETB} ETB` : ''}
                </div>
              </div>
            )}

            {cameraState === 'active' && (
              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                }
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-900 border border-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-300" />
                <span>{lang === 'om' ? 'Kaameraa Jijjiiri' : 'Switch Camera'}</span>
              </button>
            )}
          </div>

          {scanWarning && (
            <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{scanWarning}</span>
            </div>
          )}

          {/* Upload Receipt Screenshot or Paste QR Link */}
          <div className="grid grid-cols-1 gap-3 pt-1 border-t alf-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium alf-text-muted flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 alf-text-gold shrink-0" />
                <span>
                  {lang === 'om'
                    ? 'Ykn suuraa nagahee CBE / Telebirr (PNG/JPG) ol-kaa’aa:'
                    : 'Or upload a CBE / Telebirr receipt screenshot:'}
                </span>
              </span>
              <label className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted hover:opacity-85 px-3 py-1.5 text-xs font-bold alf-text-primary cursor-pointer transition-colors whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5 alf-text-brand shrink-0" />
                <span>{lang === 'om' ? 'Suuraa Ol-kaa’i' : 'Upload Receipt Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>
            </div>

            <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Link2 className="w-3.5 h-3.5 alf-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    lang === 'om'
                      ? 'URL nagahee CBE (apps.cbe.com.et...) ykn FT... maxxansi...'
                      : 'Paste CBE receipt QR URL (apps.cbe.com.et...) or FT... ref...'
                  }
                  className="w-full rounded-lg border alf-border alf-surface-muted pl-8 pr-3 py-1.5 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-bold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'Dubbisi' : 'Parse'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
