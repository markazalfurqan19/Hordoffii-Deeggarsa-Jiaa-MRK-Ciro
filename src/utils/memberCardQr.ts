import QRCode from 'qrcode';

export type MemberQrErrorCorrection = 'L' | 'M' | 'Q' | 'H';
export type MemberQrPixelSize = 256 | 512 | 1024;
export type MemberQrDownloadFormat = 'png' | 'svg' | 'poster';

export interface MemberQrRenderOptions {
  margin?: number;
  errorCorrectionLevel?: MemberQrErrorCorrection;
  darkColor?: string;
  lightColor?: string;
}

export interface MemberQrPosterParams {
  qrUrl: string;
  memberName: string;
  memberId: string;
  ethiopianYear: number;
  centerName: string;
  checksum?: string;
  totalPaidLabel?: string;
  paidMonthsLabel?: string;
  errorCorrectionLevel?: MemberQrErrorCorrection;
  size?: number;
}

function sanitizeFilenameSegment(raw: string): string {
  return (raw || 'member')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'member';
}

export function buildMemberQrFilename(
  memberId: string,
  ethiopianYear: number,
  format: MemberQrDownloadFormat
): string {
  const safeId = sanitizeFilenameSegment(memberId);
  const safeYear = Number.isFinite(ethiopianYear) ? Math.round(ethiopianYear) : 0;
  if (format === 'svg') {
    return `Al-Furqaan-QR-${safeId}-${safeYear}-EC.svg`;
  }
  if (format === 'poster') {
    return `Al-Furqaan-QR-Poster-${safeId}-${safeYear}-EC.png`;
  }
  return `Al-Furqaan-QR-${safeId}-${safeYear}-EC.png`;
}

export async function generateMemberVerificationQrSvg(
  url: string,
  options?: MemberQrRenderOptions
): Promise<string> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) {
    throw new Error('Verification URL is required to generate QR code.');
  }
  return QRCode.toString(cleanUrl, {
    type: 'svg',
    margin: options?.margin ?? 2,
    errorCorrectionLevel: options?.errorCorrectionLevel ?? 'M',
    color: {
      dark: options?.darkColor ?? '#071B3D',
      light: options?.lightColor ?? '#FFFFFF',
    },
  });
}

export async function generateMemberVerificationQrPng(
  url: string,
  options?: MemberQrRenderOptions & { size?: number }
): Promise<string> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) {
    throw new Error('Verification URL is required to generate QR code.');
  }
  const width = Math.max(128, Math.min(2048, options?.size ?? 512));
  return QRCode.toDataURL(cleanUrl, {
    width,
    margin: options?.margin ?? 2,
    errorCorrectionLevel: options?.errorCorrectionLevel ?? 'M',
    color: {
      dark: options?.darkColor ?? '#071B3D',
      light: options?.lightColor ?? '#FFFFFF',
    },
  });
}

/**
 * Generates a crisp SVG data URL for inline rendering with automatic PNG fallback.
 */
export async function generateMemberVerificationQrDataUrl(
  url: string,
  options?: MemberQrRenderOptions & { fallbackSize?: number }
): Promise<string> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return '';
  try {
    const svg = await generateMemberVerificationQrSvg(cleanUrl, {
      margin: options?.margin ?? 2,
      errorCorrectionLevel: options?.errorCorrectionLevel ?? 'L',
      darkColor: options?.darkColor ?? '#000000',
      lightColor: options?.lightColor ?? '#FFFFFF',
    });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  } catch {
    try {
      return await generateMemberVerificationQrPng(cleanUrl, {
        size: options?.fallbackSize ?? 512,
        margin: options?.margin ?? 2,
        errorCorrectionLevel: options?.errorCorrectionLevel ?? 'L',
        darkColor: options?.darkColor ?? '#000000',
        lightColor: options?.lightColor ?? '#FFFFFF',
      });
    } catch {
      return '';
    }
  }
}

function loadCanvasImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Generates a print-ready branded Al-Furqaan QR verification card poster PNG
 * optimized for instant phone camera scanning.
 */
export async function generateBrandedMemberQrPosterPng(
  params: MemberQrPosterParams
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas QR poster generation is only available in the browser.');
  }

  const width = params.size && params.size >= 600 ? params.size : 840;
  const height = Math.round(width * 1.24);
  const qrDataUrl = await generateMemberVerificationQrPng(params.qrUrl, {
    size: Math.round(width * 0.62),
    margin: 2,
    errorCorrectionLevel: params.errorCorrectionLevel ?? 'M',
    darkColor: '#071B3D',
    lightColor: '#FFFFFF',
  });

  const [qrImg, logoImg] = await Promise.all([
    loadCanvasImage(qrDataUrl),
    loadCanvasImage('/assets/aistudio/loog_6003b99d.jpg'),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas context.');
  }

  // Cream card backdrop
  ctx.fillStyle = '#FAF7EC';
  ctx.fillRect(0, 0, width, height);

  // Outer navy + inner gold border
  const outerPad = Math.round(width * 0.032);
  ctx.strokeStyle = '#071B3D';
  ctx.lineWidth = Math.max(4, Math.round(width * 0.008));
  drawRoundedRectPath(ctx, outerPad, outerPad, width - outerPad * 2, height - outerPad * 2, 24);
  ctx.stroke();

  const innerPad = outerPad + Math.round(width * 0.012);
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = Math.max(2, Math.round(width * 0.0035));
  drawRoundedRectPath(ctx, innerPad, innerPad, width - innerPad * 2, height - innerPad * 2, 18);
  ctx.stroke();

  // Header band
  const headerH = Math.round(height * 0.19);
  ctx.save();
  drawRoundedRectPath(ctx, innerPad + 2, innerPad + 2, width - (innerPad + 2) * 2, headerH, 14);
  ctx.clip();
  const headerGrad = ctx.createLinearGradient(0, innerPad, width, innerPad + headerH);
  headerGrad.addColorStop(0, '#04112B');
  headerGrad.addColorStop(0.5, '#0A275C');
  headerGrad.addColorStop(1, '#133D82');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(innerPad, innerPad, width - innerPad * 2, headerH);
  ctx.restore();

  // Gold divider line below header
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(innerPad + 2, innerPad + headerH - 4, width - (innerPad + 2) * 2, 5);

  // Circular Logo
  if (logoImg) {
    const logoSize = Math.round(headerH * 0.56);
    const logoX = innerPad + Math.round(width * 0.045);
    const logoY = innerPad + Math.round((headerH - logoSize) / 2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
    ctx.restore();
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Header typography
  const textCenterX = width * 0.54;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FACC15';
  ctx.font = `800 ${Math.round(width * 0.029)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(params.centerName.slice(0, 42), textCenterX, innerPad + Math.round(headerH * 0.36));

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${Math.round(width * 0.036)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText('MEMBER VERIFICATION QR', textCenterX, innerPad + Math.round(headerH * 0.62));

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `700 ${Math.round(width * 0.024)}px monospace`;
  ctx.fillText(`${params.memberId}  ·  ${params.ethiopianYear} E.C.`, textCenterX, innerPad + Math.round(headerH * 0.83));

  // Member name block
  const nameY = innerPad + headerH + Math.round(height * 0.068);
  ctx.fillStyle = '#071B3D';
  ctx.font = `900 ${Math.round(width * 0.044)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(params.memberName.slice(0, 34), width / 2, nameY);

  if (params.paidMonthsLabel || params.totalPaidLabel) {
    ctx.fillStyle = '#0B5E34';
    ctx.font = `700 ${Math.round(width * 0.026)}px system-ui, -apple-system, sans-serif`;
    const metaLine = [params.paidMonthsLabel, params.totalPaidLabel].filter(Boolean).join('  ·  ');
    ctx.fillText(metaLine, width / 2, nameY + Math.round(height * 0.036));
  }

  // White QR Frame with Gold border
  const qrBoxSize = Math.round(width * 0.6);
  const qrBoxX = Math.round((width - qrBoxSize) / 2);
  const qrBoxY = nameY + Math.round(height * 0.06);
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 20);
  ctx.fill();
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 4;
  ctx.stroke();

  if (qrImg) {
    const pad = Math.round(qrBoxSize * 0.06);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrBoxX + pad, qrBoxY + pad, qrBoxSize - pad * 2, qrBoxSize - pad * 2);
    ctx.imageSmoothingEnabled = true;
  }

  // Footer instructions
  const footY = qrBoxY + qrBoxSize + Math.round(height * 0.055);
  ctx.fillStyle = '#071B3D';
  ctx.font = `800 ${Math.round(width * 0.028)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText('SCAN WITH PHONE CAMERA TO VERIFY', width / 2, footY);

  if (params.checksum) {
    ctx.fillStyle = '#64748B';
    ctx.font = `600 ${Math.round(width * 0.022)}px monospace`;
    ctx.fillText(`INTEGRITY: ${params.checksum}`, width / 2, footY + Math.round(height * 0.034));
  }

  return canvas.toDataURL('image/png');
}

function triggerBrowserDownload(href: string, filename: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadMemberVerificationQrFile(params: {
  format: MemberQrDownloadFormat;
  qrUrl: string;
  memberId: string;
  memberName: string;
  ethiopianYear: number;
  centerName: string;
  checksum?: string;
  totalPaidLabel?: string;
  paidMonthsLabel?: string;
  size?: MemberQrPixelSize;
  errorCorrectionLevel?: MemberQrErrorCorrection;
}): Promise<string> {
  const filename = buildMemberQrFilename(params.memberId, params.ethiopianYear, params.format);

  if (params.format === 'svg') {
    const svg = await generateMemberVerificationQrSvg(params.qrUrl, {
      margin: 2,
      errorCorrectionLevel: params.errorCorrectionLevel ?? 'M',
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    triggerBrowserDownload(objectUrl, filename);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return filename;
  }

  if (params.format === 'poster') {
    const dataUrl = await generateBrandedMemberQrPosterPng({
      qrUrl: params.qrUrl,
      memberName: params.memberName,
      memberId: params.memberId,
      ethiopianYear: params.ethiopianYear,
      centerName: params.centerName,
      checksum: params.checksum,
      totalPaidLabel: params.totalPaidLabel,
      paidMonthsLabel: params.paidMonthsLabel,
      errorCorrectionLevel: params.errorCorrectionLevel ?? 'M',
      size: params.size === 1024 ? 1080 : 840,
    });
    triggerBrowserDownload(dataUrl, filename);
    return filename;
  }

  const dataUrl = await generateMemberVerificationQrPng(params.qrUrl, {
    size: params.size ?? 512,
    margin: 2,
    errorCorrectionLevel: params.errorCorrectionLevel ?? 'M',
  });
  triggerBrowserDownload(dataUrl, filename);
  return filename;
}
