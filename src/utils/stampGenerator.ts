import { parseDateToEthiopian } from './ethiopianCalendar';
import { getCurrentEthiopianDate } from '../types';

export const OFFICIAL_STAMP_IMAGE_PATH =
  '/assets/aistudio/7c2845c9-b4de-4867-825b-0a3ab4a7b9b5_aa9d6421.webp';
export const PAYMENT_STAMP_IMAGE_PATH =
  '/assets/aistudio/f793129e-51d6-41a5-a8c8-cf6eaeb13375_3af98a9c.webp';
const SIGNATURE_IMAGE_PATH = '/assets/aistudio/image_c597d935.png';

/** Exact tight-cropped aspect ratios measured from the uploaded transparent WebP stamps. */
export const OFFICIAL_STAMP_ASPECT_RATIO = 975 / 974;
export const PAYMENT_STAMP_ASPECT_RATIO = 951 / 528;

const OFFICIAL_STAMP_CROP = { x: 24, y: 25, w: 975, h: 974 };
const PAYMENT_STAMP_CROP = { x: 36, y: 248, w: 951, h: 528 };

export interface SignatureAssetResult {
  dataUrl: string;
  aspectRatio: number;
}

export interface PaymentStampFillData {
  receiptNumber?: string;
  paymentDate?: string | Date | null;
  ethiopianDay?: number;
  ethiopianMonthNumber?: number;
  ethiopianYear?: number;
  amountETB?: number;
  signatureText?: string;
  includeDirectorSignature?: boolean;
  opacity?: number;
}

export interface FormattedPaymentStampFields {
  receiptText: string;
  dayText: string;
  monthText: string;
  yearSuffixText: string;
  amountText: string;
  signatureText: string;
}

const assetCache = new Map<string, SignatureAssetResult>();
const inFlightCache = new Map<string, Promise<SignatureAssetResult | null>>();
const rawCanvasCache = new Map<string, HTMLCanvasElement>();
const rawCanvasInFlight = new Map<string, Promise<HTMLCanvasElement | null>>();

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function formatStampAmount(amountETB?: number): string {
  if (amountETB === undefined || amountETB === null || !Number.isFinite(amountETB)) {
    return '';
  }
  const hasDecimals = Math.abs(amountETB - Math.round(amountETB)) > 0.004;
  return amountETB.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
}

/**
 * Pure helper that converts payment metadata into exact auto-fill text fields
 * for the rectangular Al-Furqaan "KAFFALAMEERA / PAID" stamp.
 */
export function formatPaymentStampFields(
  fill?: PaymentStampFillData
): FormattedPaymentStampFields {
  let dayNum: number | undefined = fill?.ethiopianDay;
  let monthNum: number | undefined = fill?.ethiopianMonthNumber;
  let yearNum: number | undefined = fill?.ethiopianYear;

  if ((dayNum == null || monthNum == null || yearNum == null) && fill?.paymentDate) {
    const parts = parseDateToEthiopian(fill.paymentDate);
    if (parts) {
      dayNum = dayNum ?? parts.day;
      monthNum = monthNum ?? parts.month;
      yearNum = yearNum ?? parts.year;
    }
  }

  if (fill?.paymentDate !== null && (dayNum == null || monthNum == null || yearNum == null)) {
    const todayEth = getCurrentEthiopianDate();
    dayNum = dayNum ?? todayEth.day;
    monthNum = monthNum ?? todayEth.monthNumber;
    yearNum = yearNum ?? todayEth.year;
  }

  const yearStr = yearNum != null ? String(Math.floor(yearNum)) : '';
  const yearSuffixText = yearStr.length >= 2 ? yearStr.slice(-2) : yearStr;

  return {
    receiptText: (fill?.receiptNumber || '').trim(),
    dayText: dayNum != null ? pad2(dayNum) : '',
    monthText: monthNum != null ? pad2(monthNum) : '',
    yearSuffixText,
    amountText: formatStampAmount(fill?.amountETB),
    signatureText: (fill?.signatureText || '').trim(),
  };
}

/**
 * Loads a natively transparent WebP stamp asset, tight-crops it cleanly using
 * its exact alpha bounding box, and caches the resulting canvas for fast reuse
 * across PDFs and UI views without stripping any genuine ink pixels.
 */
async function loadTransparentWebpCanvas(
  src: string,
  fallbackCrop: { x: number; y: number; w: number; h: number },
  targetWidth: number
): Promise<HTMLCanvasElement | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const cached = rawCanvasCache.get(src);
  if (cached) return cached;

  const inFlight = rawCanvasInFlight.get(src);
  if (inFlight) return inFlight;

  const promise = new Promise<HTMLCanvasElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || 1024;
        const srcH = img.naturalHeight || img.height || 1024;
        const tmp = document.createElement('canvas');
        tmp.width = srcW;
        tmp.height = srcH;
        const tCtx = tmp.getContext('2d');
        if (!tCtx) {
          resolve(null);
          return;
        }
        tCtx.clearRect(0, 0, srcW, srcH);
        tCtx.drawImage(img, 0, 0, srcW, srcH);

        // Compute tight alpha bounding box if image dimensions match expected source; otherwise use fallback ratio.
        let cropX = fallbackCrop.x;
        let cropY = fallbackCrop.y;
        let cropW = fallbackCrop.w;
        let cropH = fallbackCrop.h;
        if (srcW !== 1024 || srcH !== 1024) {
          const sx = srcW / 1024;
          const sy = srcH / 1024;
          cropX = Math.round(fallbackCrop.x * sx);
          cropY = Math.round(fallbackCrop.y * sy);
          cropW = Math.round(fallbackCrop.w * sx);
          cropH = Math.round(fallbackCrop.h * sy);
        }

        const outW = targetWidth;
        const outH = Math.max(120, Math.round((outW * cropH) / cropW));
        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) {
          resolve(null);
          return;
        }
        outCtx.clearRect(0, 0, outW, outH);
        outCtx.drawImage(tmp, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

        rawCanvasCache.set(src, outCanvas);
        resolve(outCanvas);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  }).finally(() => {
    rawCanvasInFlight.delete(src);
  });

  rawCanvasInFlight.set(src, promise);
  return promise;
}

/**
 * Shared canvas processor that loads a scanned/printed royal-blue ink asset
 * (used for the director's handwritten signature), strips its white background
 * with smooth alpha feathering, tight-crops, and caches a transparent PNG.
 */
async function loadProcessedInkAsset(options: {
  src: string;
  cacheKey?: string;
  cropTopOnly?: boolean;
  whiteThreshold: number;
  featherStart: number;
  edgeMarginPct: number;
  outputMode: 'square' | 'fit_width';
  targetSize: number;
}): Promise<SignatureAssetResult | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const key = options.cacheKey || options.src;
  const cached = assetCache.get(key);
  if (cached) return cached;

  const existingPromise = inFlightCache.get(key);
  if (existingPromise) return existingPromise;

  const promise = new Promise<SignatureAssetResult | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || 512;
        const srcH = img.naturalHeight || img.height || 512;
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = srcW;
        rawCanvas.height = srcH;
        const rawCtx = rawCanvas.getContext('2d');
        if (!rawCtx) {
          resolve(null);
          return;
        }

        rawCtx.drawImage(img, 0, 0, srcW, srcH);
        const imageData = rawCtx.getImageData(0, 0, srcW, srcH);
        const data = imageData.data;

        // When cropTopOnly is enabled (e.g. signature-only for paid stamp), locate the
        // horizontal whitespace band separating the handwritten signature from printed text below.
        let effectiveH = srcH;
        if (options.cropTopOnly) {
          const scanStart = Math.floor(srcH * 0.55);
          const scanEnd = Math.floor(srcH * 0.72);
          let bestRow = Math.floor(srcH * 0.629);
          let minInk = Number.POSITIVE_INFINITY;
          let runStart = -1;
          let bestRunStart = -1;
          let bestRunLen = 0;

          for (let y = scanStart; y <= scanEnd; y += 1) {
            let inkCount = 0;
            const rowOffset = y * srcW * 4;
            for (let x = 0; x < srcW; x += 1) {
              const idx = rowOffset + x * 4;
              if (data[idx + 3] > 24 && Math.min(data[idx], data[idx + 1], data[idx + 2]) < 220) {
                inkCount += 1;
              }
            }
            if (inkCount === 0) {
              if (runStart === -1) runStart = y;
              const runLen = y - runStart + 1;
              if (runLen > bestRunLen) {
                bestRunLen = runLen;
                bestRunStart = runStart;
              }
            } else {
              runStart = -1;
            }
            if (inkCount < minInk) {
              minInk = inkCount;
              bestRow = y;
            }
          }

          effectiveH = bestRunLen > 0 ? bestRunStart + Math.floor(bestRunLen / 2) : bestRow;
        }

        const edgeMargin =
          options.edgeMarginPct > 0
            ? Math.max(3, Math.round(Math.min(srcW, srcH) * options.edgeMarginPct))
            : 0;

        let minX = srcW;
        let minY = effectiveH;
        let maxX = 0;
        let maxY = 0;

        const featherSpan = Math.max(1, options.whiteThreshold - options.featherStart);

        for (let i = 0; i < data.length; i += 4) {
          const px = (i / 4) % srcW;
          const py = Math.floor(i / 4 / srcW);

          if (py >= effectiveH) {
            data[i + 3] = 0;
            continue;
          }

          if (
            edgeMargin > 0 &&
            (px < edgeMargin || px >= srcW - edgeMargin || py < edgeMargin || py >= srcH - edgeMargin)
          ) {
            data[i + 3] = 0;
            continue;
          }

          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a === 0) continue;

          const minRgb = Math.min(r, g, b);
          const maxRgb = Math.max(r, g, b);
          const chroma = maxRgb - minRgb;

          let nextAlpha = a;
          if (minRgb >= options.whiteThreshold && chroma < 26) {
            nextAlpha = 0;
          } else if (minRgb >= options.featherStart && chroma < 38) {
            nextAlpha = Math.round(a * ((options.whiteThreshold - minRgb) / featherSpan));
          }

          data[i + 3] = nextAlpha;

          if (nextAlpha > 16) {
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
        }

        rawCtx.putImageData(imageData, 0, 0);

        if (maxX <= minX || maxY <= minY) {
          resolve(null);
          return;
        }

        const boxW = maxX - minX + 1;
        const boxH = maxY - minY + 1;

        let cropX: number;
        let cropY: number;
        let cropW: number;
        let cropH: number;
        let outW: number;
        let outH: number;

        if (options.outputMode === 'square') {
          const boxSize = Math.max(boxW, boxH);
          const pad = Math.round(boxSize * 0.03);
          const squareSize = boxSize + pad * 2;
          cropX = Math.max(0, minX - Math.round((squareSize - boxW) / 2));
          cropY = Math.max(0, minY - Math.round((squareSize - boxH) / 2));
          cropW = Math.min(srcW - cropX, squareSize);
          cropH = Math.min(srcH - cropY, squareSize);
          outW = options.targetSize;
          outH = options.targetSize;
        } else {
          const padX = Math.round(boxW * 0.02);
          const padY = Math.round(boxH * 0.04);
          cropX = Math.max(0, minX - padX);
          cropY = Math.max(0, minY - padY);
          cropW = Math.min(srcW - cropX, boxW + padX * 2);
          cropH = Math.min(srcH - cropY, boxH + padY * 2);
          outW = options.targetSize;
          outH = Math.max(120, Math.round((outW * cropH) / cropW));
        }

        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) {
          resolve(null);
          return;
        }

        outCtx.clearRect(0, 0, outW, outH);
        outCtx.drawImage(rawCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

        const result: SignatureAssetResult = {
          dataUrl: outCanvas.toDataURL('image/png'),
          aspectRatio: outW / outH,
        };
        assetCache.set(key, result);
        resolve(result);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = options.src;
  }).finally(() => {
    inFlightCache.delete(key);
  });

  inFlightCache.set(key, promise);
  return promise;
}

function clampOpacity(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0.05, Math.min(1, value));
}

function fitTextFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  initialPx: number,
  minPx: number,
  fontWeight: string,
  fontFamily: string
): number {
  let size = initialPx;
  while (size > minPx) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 0.75;
  }
  return minPx;
}

/**
 * Returns the new transparent circular official Al-Furqaan stamp as a PNG
 * data URL with baked opacity so it never obscures underlying PDF/HTML text.
 */
export async function getAlFurqaanStampDataUrl(options?: {
  opacity?: number;
  size?: number;
}): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const opacity = clampOpacity(options?.opacity, 0.84);
  const size = Math.max(128, Math.round(options?.size ?? 560));
  const cacheKey = `${OFFICIAL_STAMP_IMAGE_PATH}|${size}|${opacity.toFixed(2)}`;
  const cached = assetCache.get(cacheKey);
  if (cached) return cached.dataUrl;

  const baseCanvas = await loadTransparentWebpCanvas(
    OFFICIAL_STAMP_IMAGE_PATH,
    OFFICIAL_STAMP_CROP,
    640
  );
  if (!baseCanvas) return null;

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  ctx.globalAlpha = opacity;
  ctx.drawImage(baseCanvas, 0, 0, size, size);
  const dataUrl = out.toDataURL('image/png');
  assetCache.set(cacheKey, { dataUrl, aspectRatio: 1 });
  return dataUrl;
}

/**
 * Alias kept for backwards compatibility across reports, CR80 proofs, and UI
 * badges — now always serves the new transparent circular official stamp.
 */
export async function getAlFurqaanRedStampDataUrl(options?: {
  opacity?: number;
  size?: number;
}): Promise<string | null> {
  return getAlFurqaanStampDataUrl({
    opacity: options?.opacity ?? 0.82,
    size: options?.size ?? 560,
  });
}

/**
 * Renders the new transparent rectangular "KAFFALAMEERA / PAID" payment
 * verification stamp with receipt number, Ethiopian date (DD / MM / 20YY E.C.),
 * amount in Birr, and cashier/director signature automatically filled directly
 * onto the measured stamp underlines.
 */
export async function getAlFurqaanPaymentStampDataUrl(
  fill?: PaymentStampFillData
): Promise<SignatureAssetResult | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const opacity = clampOpacity(fill?.opacity, 0.88);
  const includeDirectorSig = fill?.includeDirectorSignature ?? true;
  const fields = formatPaymentStampFields(fill);

  const cacheKey = [
    PAYMENT_STAMP_IMAGE_PATH,
    opacity.toFixed(2),
    fields.receiptText,
    fields.dayText,
    fields.monthText,
    fields.yearSuffixText,
    fields.amountText,
    fields.signatureText,
    includeDirectorSig ? 'sig1' : 'sig0',
  ].join('|');

  const cached = assetCache.get(cacheKey);
  if (cached) return cached;

  const [baseCanvas, sigAsset] = await Promise.all([
    loadTransparentWebpCanvas(PAYMENT_STAMP_IMAGE_PATH, PAYMENT_STAMP_CROP, 1140),
    includeDirectorSig ? getAlFurqaanSignatureOnly() : Promise.resolve(null),
  ]);
  if (!baseCanvas) return null;

  const W = baseCanvas.width;
  const H = baseCanvas.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.drawImage(baseCanvas, 0, 0, W, H);

  // Subtle navy-blue stamp ink matching the circular & border seal color
  const inkColor = '#1E2A78';
  ctx.fillStyle = inkColor;
  ctx.textBaseline = 'alphabetic';
  const fontMono = '"JetBrains Mono", "Consolas", "Courier New", monospace';
  const fontSans = '"Inter", "Helvetica Neue", Arial, sans-serif';

  // 1. Receipt No. line (measured blank: x 81.07%..96.00%, baseline 47.92%)
  if (fields.receiptText) {
    const xStart = W * 0.805;
    const xEnd = W * 0.964;
    const maxW = xEnd - xStart;
    const yBase = H * 0.464;
    const fSize = fitTextFontSize(ctx, fields.receiptText, maxW, H * 0.036, H * 0.021, '800', fontMono);
    ctx.font = `800 ${fSize}px ${fontMono}`;
    ctx.textAlign = 'center';
    ctx.fillText(fields.receiptText, (xStart + xEnd) / 2, yBase);
  }

  // 2. Date blanks (DD / MM / 20YY E.C.) (measured baseline 59.47%)
  const dateY = H * 0.580;
  const dateFont = Math.round(H * 0.037);
  ctx.font = `800 ${dateFont}px ${fontMono}`;
  ctx.textAlign = 'center';
  if (fields.dayText) {
    ctx.fillText(fields.dayText, W * 0.7124, dateY);
  }
  if (fields.monthText) {
    ctx.fillText(fields.monthText, W * 0.7876, dateY);
  }
  if (fields.yearSuffixText) {
    ctx.fillText(fields.yearSuffixText, W * 0.8885, dateY);
  }

  // 3. Amount blank (___ Birr) (measured blank: x 74.03%..91.48%, baseline 71.02%)
  if (fields.amountText) {
    const xStart = W * 0.742;
    const xEnd = W * 0.913;
    const maxW = xEnd - xStart;
    const yBase = H * 0.695;
    const fSize = fitTextFontSize(ctx, fields.amountText, maxW, H * 0.041, H * 0.024, '800', fontMono);
    ctx.font = `800 ${fSize}px ${fontMono}`;
    ctx.textAlign = 'center';
    ctx.fillText(fields.amountText, (xStart + xEnd) / 2, yBase);
  }

  // 4. Signature line (measured blank: x 76.03%..96.00%, baseline 82.39%)
  const sigStart = W * 0.760;
  const sigEnd = W * 0.958;
  const sigMaxW = sigEnd - sigStart;
  const sigLineY = H * 0.822;

  if (includeDirectorSig && sigAsset?.dataUrl) {
    const sigImg = await new Promise<HTMLImageElement | null>((res) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => res(i);
      i.onerror = () => res(null);
      i.src = sigAsset.dataUrl;
    });
    if (sigImg) {
      const drawW = Math.min(sigMaxW * 0.96, H * 0.11 * sigAsset.aspectRatio);
      const drawH = drawW / sigAsset.aspectRatio;
      const drawX = sigStart + (sigMaxW - drawW) / 2;
      const drawY = sigLineY - drawH + H * 0.005;
      ctx.globalAlpha = Math.min(1, opacity + 0.04);
      ctx.drawImage(sigImg, drawX, drawY, drawW, drawH);
      ctx.globalAlpha = opacity;
    } else if (fields.signatureText) {
      const fSize = fitTextFontSize(ctx, fields.signatureText, sigMaxW, H * 0.032, H * 0.020, '700', fontSans);
      ctx.font = `italic 700 ${fSize}px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.fillText(fields.signatureText, (sigStart + sigEnd) / 2, sigLineY - H * 0.012);
    }
  } else if (fields.signatureText) {
    const fSize = fitTextFontSize(ctx, fields.signatureText, sigMaxW, H * 0.032, H * 0.020, '700', fontSans);
    ctx.font = `italic 700 ${fSize}px ${fontSans}`;
    ctx.textAlign = 'center';
    ctx.fillText(fields.signatureText, (sigStart + sigEnd) / 2, sigLineY - H * 0.012);
  }

  ctx.restore();

  const result: SignatureAssetResult = {
    dataUrl: out.toDataURL('image/png'),
    aspectRatio: W / H,
  };
  assetCache.set(cacheKey, result);
  return result;
}

/**
 * Returns only the handwritten cursive signature cropped cleanly above the printed
 * "Ustaaz Khadiir Hamzaa — Duree Markazaa —" name block (used on the paid stamp).
 */
export async function getAlFurqaanSignatureOnly(): Promise<SignatureAssetResult | null> {
  return loadProcessedInkAsset({
    src: SIGNATURE_IMAGE_PATH,
    cacheKey: `${SIGNATURE_IMAGE_PATH}#sig-only`,
    cropTopOnly: true,
    whiteThreshold: 235,
    featherStart: 190,
    edgeMarginPct: 0.012,
    outputMode: 'fit_width',
    targetSize: 720,
  });
}

export async function getAlFurqaanDirectorSignature(): Promise<SignatureAssetResult | null> {
  return loadProcessedInkAsset({
    src: SIGNATURE_IMAGE_PATH,
    whiteThreshold: 235,
    featherStart: 190,
    edgeMarginPct: 0.012,
    outputMode: 'fit_width',
    targetSize: 720,
  });
}
