import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  CenterSetting,
  ETHIOPIAN_MONTHS,
  Member,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';
import {
  isElapsedOrCurrentPastDay20Period,
  isPeriodBeforeMemberRegistration,
} from './financeEngine';
import { MemberSummaryReportRow } from './pdfGenerator';
import { injectPngPhysicalDimensions } from './notificationImageUtils';
import {
  MonthCardVisualStatus,
  buildMemberVerificationToken,
  buildMemberVerificationUrl,
} from './memberVerification';
import { buildIdReportShareMessage, buildLinkShareUrls } from './registrationLink';

export type { MonthCardVisualStatus };

/**
 * Standard CR80 Member ID Report Card physical size: 85.67 mm x 54.00 mm.
 * Canvas rendered at 2056 x 1296 px (2x HiDPI over 1028 x 648 logical space) with
 * pHYs metadata set to 24000 px/m for razor-sharp QR modules and typography.
 */
export const MEMBER_ID_CARD_WIDTH = 2056;
export const MEMBER_ID_CARD_HEIGHT = 1296;
export const MEMBER_ID_CARD_PX_PER_METER = 24000;
export const MEMBER_ID_CARD_PDF_WIDTH_MM = 85.67;
export const MEMBER_ID_CARD_PDF_HEIGHT_MM = 54.0;
const LOGICAL_CARD_WIDTH = 1028;
const LOGICAL_CARD_HEIGHT = 648;
const CARD_RENDER_SCALE = MEMBER_ID_CARD_WIDTH / LOGICAL_CARD_WIDTH;

const LOGO_PATH = '/assets/aistudio/loog_6003b99d.jpg';

export interface MemberIdMonthCell {
  month: string;
  monthIndex: number;
  amountETB: number;
  status: MonthCardVisualStatus;
  subTag: string;
  isCurrentMonth: boolean;
  isFutureMonth: boolean;
  isBeforeRegistration?: boolean;
  oromoStatusText: string;
}

export interface MemberIdCardSummaryModel {
  row: MemberSummaryReportRow;
  ethiopianYear: number;
  sexLabel: string;
  sexOromoLabel: string;
  phoneLabel: string;
  paidMonthsCount: number;
  progressPct: number;
  monthCells: MemberIdMonthCell[];
}

export function formatMemberSexLabel(gender: Member['gender']): string {
  if (gender === 'male') return 'Male (Dhiira)';
  if (gender === 'female') return 'Female (Dubartii)';
  return '—';
}

export function formatMemberSexOromoLabel(gender: Member['gender']): string {
  if (gender === 'male') return 'Dhiira';
  if (gender === 'female') return 'Dubartii';
  return '—';
}

export function formatMemberPhoneLabel(phoneNumber?: string | null): string {
  const trimmed = (phoneNumber ?? '').trim();
  return trimmed || '—';
}

export function evaluateMemberYearMonthCards(params: {
  row: MemberSummaryReportRow;
  ethiopianYear: number;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
}): MemberIdCardSummaryModel {
  const { row, ethiopianYear, nowEth = getCurrentEthiopianDate() } = params;
  const currentMonthIdx = ETHIOPIAN_MONTHS.indexOf(
    nowEth.month as (typeof ETHIOPIAN_MONTHS)[number]
  );
  const monthlyPledge = Math.max(0, Number(row.monthlyPledgeETB) || 0);

  let paidMonthsCount = 0;

  const monthCells: MemberIdMonthCell[] = ETHIOPIAN_MONTHS.map((month, idx) => {
    const amountETB = Math.max(0, Number(row.monthAmounts[month]) || 0);
    const isCurrentMonth = ethiopianYear === nowEth.year && idx === currentMonthIdx;
    const isFutureMonth =
      ethiopianYear > nowEth.year ||
      (ethiopianYear === nowEth.year && currentMonthIdx >= 0 && idx > currentMonthIdx);
    const isElapsedOrPastDay20 = isElapsedOrCurrentPastDay20Period(
      ethiopianYear,
      month,
      nowEth
    );

    const isBeforeRegistration =
      amountETB === 0 && isPeriodBeforeMemberRegistration(row.member, ethiopianYear, month);

    let status: MonthCardVisualStatus;
    if (amountETB > 0) {
      if (monthlyPledge > 0 && amountETB < monthlyPledge) {
        status = 'partial';
      } else {
        status = 'paid';
      }
      paidMonthsCount += 1;
    } else if (isBeforeRegistration) {
      status = 'upcoming';
    } else if (monthlyPledge > 0 && isElapsedOrPastDay20) {
      status = 'unpaid_due';
    } else {
      status = 'upcoming';
    }

    let subTag = '';
    if (!isBeforeRegistration) {
      if (isCurrentMonth) {
        subTag = '(Current Month)';
      } else if (status === 'paid' && isFutureMonth) {
        subTag = '(Paid in Advance)';
      }
    }

    let oromoStatusText = 'YEROON HIN GEENYE';
    if (isBeforeRegistration) {
      oromoStatusText = '';
    } else if (status === 'paid') {
      oromoStatusText = isFutureMonth ? 'KAFFALAME — Of-Dura' : 'KAFFALAME';
    } else if (status === 'partial') {
      oromoStatusText = 'GAR-TOKKOO';
    } else if (status === 'unpaid_due') {
      oromoStatusText = 'HIN KAFFALE';
    }

    return {
      month,
      monthIndex: idx,
      amountETB,
      status,
      subTag,
      isCurrentMonth,
      isFutureMonth,
      isBeforeRegistration,
      oromoStatusText,
    };
  });

  const eligibleMonthsCount = monthCells.filter((c) => !c.isBeforeRegistration).length;
  const progressPct =
    eligibleMonthsCount > 0
      ? Math.round((paidMonthsCount / eligibleMonthsCount) * 1000) / 10
      : 0;

  return {
    row,
    ethiopianYear,
    sexLabel: formatMemberSexLabel(row.member.gender),
    sexOromoLabel: formatMemberSexOromoLabel(row.member.gender),
    phoneLabel: formatMemberPhoneLabel(row.phoneNumber || row.member.phoneNumber),
    paidMonthsCount,
    progressPct,
    monthCells,
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawIslamicStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strokeStyle: string,
  lineWidth = 1.2
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI * 2) / 8;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawOpenQuranStand(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  // Wooden Rehal stand
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-28, 22);
  ctx.lineTo(14, -5);
  ctx.moveTo(28, 22);
  ctx.lineTo(-14, -5);
  ctx.stroke();

  // Open Quran pages
  ctx.fillStyle = '#FFFBEB';
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 1);
  ctx.quadraticCurveTo(-20, -13, -36, -9);
  ctx.lineTo(-30, 9);
  ctx.quadraticCurveTo(-13, 6, 0, 14);
  ctx.quadraticCurveTo(13, 6, 30, 9);
  ctx.lineTo(36, -9);
  ctx.quadraticCurveTo(20, -13, 0, 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  [-22, -16, -10].forEach((px, idx) => {
    const yy = -3 + idx * 3.5;
    ctx.beginPath();
    ctx.moveTo(px, yy);
    ctx.lineTo(-5, yy + 1);
    ctx.moveTo(5, yy + 1);
    ctx.lineTo(-px, yy);
    ctx.stroke();
  });
  ctx.restore();
}

function drawBarcodeIcon(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  roundedRectPath(ctx, x, y, w, h, 3);
  ctx.fill();
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  const widths = [2, 1, 2.5, 1, 1.5, 2.5, 1, 2.5, 1, 1.8, 1, 2.5, 1.8, 1, 2];
  let cx = x + 4;
  widths.forEach((bw, idx) => {
    if (cx + bw < x + w - 4) {
      if (idx % 2 === 0) {
        ctx.fillRect(cx, y + 4, bw, h - 8);
      }
      cx += bw + 1.5;
    }
  });
  ctx.restore();
}

function drawGoldCoinsIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  // Back stack of gold coins
  const drawCoin = (x: number, y: number, rx: number, ry: number) => {
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#9A742B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  };
  for (let i = 0; i < 4; i += 1) {
    drawCoin(cx - 3, cy + 5 - i * 3.2, 6.2, 2.3);
  }
  for (let i = 0; i < 3; i += 1) {
    drawCoin(cx + 5, cy + 6 - i * 3.2, 5.4, 2.1);
  }
  ctx.restore();
}

function drawTrendChartIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(cx - 8, cy + 2, 3.5, 6);
  ctx.fillRect(cx - 2.5, cy - 1.5, 3.5, 9.5);
  ctx.fillRect(cx + 3, cy - 5, 3.5, 13);

  ctx.strokeStyle = '#86EFAC';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy - 1);
  ctx.lineTo(cx - 1, cy - 5);
  ctx.lineTo(cx + 6.5, cy - 9.5);
  ctx.stroke();

  ctx.fillStyle = '#86EFAC';
  ctx.beginPath();
  ctx.moveTo(cx + 8, cy - 10.5);
  ctx.lineTo(cx + 2.5, cy - 10.5);
  ctx.lineTo(cx + 7.5, cy - 5.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawGoldUsersGroupIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  const drawPerson = (px: number, py: number, scale: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(px, py - 4 * scale, 3.3 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py + 6.2 * scale, 6 * scale, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  drawPerson(cx - 7.5, cy + 1, 0.82, '#EAB308');
  drawPerson(cx + 7.5, cy + 1, 0.82, '#EAB308');
  drawPerson(cx, cy + 1.5, 1.0, '#FDE047');
  ctx.restore();
}

function drawPhoneHandsetIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color = '#FACC15',
  scale = 1
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-5.5, -5.5);
  ctx.quadraticCurveTo(-7, -2, -3.5, 3.5);
  ctx.quadraticCurveTo(2, 7, 5.5, 5.5);
  ctx.lineTo(6.5, 3.5);
  ctx.quadraticCurveTo(4.5, 2, 2.5, 3);
  ctx.quadraticCurveTo(0, 1.5, -1.5, -0.5);
  ctx.quadraticCurveTo(-2.5, -2.5, -1.5, -4.5);
  ctx.lineTo(-3.5, -6.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawStatusCircleIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  status: MonthCardVisualStatus
) {
  ctx.save();
  if (status === 'paid') {
    ctx.fillStyle = '#16A34A';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.44, cy + r * 0.05);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.36);
    ctx.lineTo(cx + r * 0.46, cy - r * 0.32);
    ctx.stroke();
  } else if (status === 'unpaid_due') {
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.36, cy - r * 0.36);
    ctx.lineTo(cx + r * 0.36, cy + r * 0.36);
    ctx.moveTo(cx + r * 0.36, cy - r * 0.36);
    ctx.lineTo(cx - r * 0.36, cy + r * 0.36);
    ctx.stroke();
  } else if (status === 'partial') {
    ctx.fillStyle = '#D97706';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(r * 1.4)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', cx, cy + 0.5);
  } else {
    ctx.strokeStyle = '#1D4ED8';
    ctx.fillStyle = '#DBEAFE';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.46);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + r * 0.4, cy + r * 0.24);
    ctx.stroke();
  }
  ctx.restore();
}

function drawQrCodeBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  boxW: number,
  boxH: number,
  url: string
) {
  ctx.save();
  roundedRectPath(ctx, x, y, boxW, boxH, 6);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#D4AF37';
  ctx.stroke();

  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'L' });
    const count = qr.modules.size;
    const labelH = 10;
    const minQuiet = 4;

    // Snap QR modules onto exact physical device pixels for zero blur/anti-aliasing
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const devX = Math.round(x * CARD_RENDER_SCALE);
    const devY = Math.round(y * CARD_RENDER_SCALE);
    const devW = Math.round(boxW * CARD_RENDER_SCALE);
    const devH = Math.round((boxH - labelH) * CARD_RENDER_SCALE);
    const padDev = Math.round(minQuiet * CARD_RENDER_SCALE);
    const availDev = Math.max(count, Math.min(devW - padDev * 2, devH - padDev * 2));
    const cellDev = Math.max(1, Math.floor(availDev / count));
    const matrixDev = cellDev * count;
    const startXDev = devX + Math.floor((devW - matrixDev) / 2);
    const startYDev = devY + Math.floor((devH - matrixDev) / 2) + Math.round(CARD_RENDER_SCALE);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(
      startXDev - cellDev * 2,
      startYDev - cellDev * 2,
      matrixDev + cellDev * 4,
      matrixDev + cellDev * 4
    );

    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r += 1) {
      for (let c = 0; c < count; c += 1) {
        if (qr.modules.get(r, c)) {
          ctx.fillRect(startXDev + c * cellDev, startYDev + r * cellDev, cellDev, cellDev);
        }
      }
    }
    ctx.restore();
  } catch {
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(x + 8, y + 6, boxW - 16, boxW - 16);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#071B3D';
  ctx.font = '800 7.2px Manrope, Inter, sans-serif';
  ctx.fillText('MIRKANEESSI · QR', x + boxW / 2, y + boxH - 3.2, boxW - 6);
  ctx.restore();
}

export async function renderMemberIdCardReportCanvas(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
}): Promise<HTMLCanvasElement> {
  const { row, center, ethiopianYear, nowEth = getCurrentEthiopianDate() } = params;
  const model = evaluateMemberYearMonthCards({ row, ethiopianYear, nowEth });
  const verificationUrl = buildMemberVerificationUrl({
    row,
    center,
    ethiopianYear,
    nowEth,
  });
  const W = LOGICAL_CARD_WIDTH;
  const H = LOGICAL_CARD_HEIGHT;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font errors
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = MEMBER_ID_CARD_WIDTH;
  canvas.height = MEMBER_ID_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(CARD_RENDER_SCALE, CARD_RENDER_SCALE);

  const logoImg = await loadImageElement(LOGO_PATH);

  // Warm Ivory Background Canvas matching reference design
  ctx.fillStyle = '#FAF7EC';
  ctx.fillRect(0, 0, W, H);

  // TOP STRAIGHT NAVY & GOLD HEADER BANNER (CLEAN LOGO LEFT + ISLAMIC GREETING + SINGLE QR CODE TOP-RIGHT)
  const headerH = 108;
  ctx.save();
  const navyGrad = ctx.createLinearGradient(0, 0, W * 0.85, headerH);
  navyGrad.addColorStop(0, '#04112B');
  navyGrad.addColorStop(0.55, '#0A275C');
  navyGrad.addColorStop(1, '#133D82');
  ctx.fillStyle = navyGrad;
  ctx.fillRect(0, 0, W, headerH);

  // Subtle Islamic 5-point star filigree watermark inside navy header (away from QR box)
  const drawHeaderStarAccent = (cx: number, cy: number, r: number) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.11)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const rad = i % 2 === 0 ? r : r * 0.44;
      const px = cx + Math.cos(angle) * rad;
      const py = cy + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  drawHeaderStarAccent(160, 48, 28);
  drawHeaderStarAccent(W - 166, 48, 28);
  ctx.restore();

  // Delicate Top Gold Crown Hairline
  const crownGrad = ctx.createLinearGradient(0, 0, W, 3);
  crownGrad.addColorStop(0, '#B48811');
  crownGrad.addColorStop(0.5, '#FEF08A');
  crownGrad.addColorStop(1, '#B48811');
  ctx.fillStyle = crownGrad;
  ctx.fillRect(0, 0, W, 3);

  // Delicate Inner Gold Card Frame Line
  ctx.save();
  roundedRectPath(ctx, 5, 5, W - 10, H - 10, 7);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.52)';
  ctx.stroke();
  ctx.restore();

  // Straight Horizontal Gold Divider Line along Bottom of Header
  const goldBarGrad = ctx.createLinearGradient(0, headerH - 2, W, headerH + 4);
  goldBarGrad.addColorStop(0, '#B48811');
  goldBarGrad.addColorStop(0.3, '#FDE047');
  goldBarGrad.addColorStop(0.5, '#D4AF37');
  goldBarGrad.addColorStop(0.7, '#FDE047');
  goldBarGrad.addColorStop(1, '#B48811');
  ctx.fillStyle = goldBarGrad;
  ctx.fillRect(0, headerH - 2, W, 5.5);

  // Larger Clean Circular Official Logo on Top Left with Gold Halo Ring
  const logoCx = 64;
  const logoCy = 54;
  const logoR = 44;
  ctx.save();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR + 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip();
  if (logoImg) {
    ctx.drawImage(logoImg, logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
  }
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
  ctx.strokeStyle = '#FDE047';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Single Scannable Verification QR Code in Top-Right Header Slot
  const qrBoxW = 96;
  const qrBoxH = 98;
  const qrBoxX = W - 16 - qrBoxW;
  const qrBoxY = 5;
  drawQrCodeBadge(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, verificationUrl);

  const titleCenterX = Math.round(W / 2);
  const headerMaxW = 736;

  // Islamic Greeting Crown Pill at Top Center of Header
  const greetW = 556;
  const greetH = 18;
  const greetX = titleCenterX - greetW / 2;
  const greetY = 6.5;
  ctx.save();
  roundedRectPath(ctx, greetX, greetY, greetW, greetH, 9);
  ctx.fillStyle = 'rgba(4, 17, 43, 0.72)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FEF08A';
  ctx.font = '700 10.6px "Amiri", "Noto Sans Arabic", Manrope, sans-serif';
  ctx.fillText(
    'السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ  •  ASSALAAMU ALAYKUM WARAHMATULLAAHI WABARAKAATUH',
    titleCenterX,
    greetY + 12.6,
    greetW - 20
  );
  ctx.restore();

  // Single-Line Combined Hero Title Centered Symmetrically Between Logo & QR Badge
  const prefixText = "GIDDU-GALA HIFZII QUR'AANAA ";
  const brandText = 'AL-FURQAAN';
  const prefixFont = '900 20.5px Manrope, Inter, sans-serif';
  const brandFont = '900 31px Manrope, Inter, sans-serif';

  ctx.save();
  ctx.font = prefixFont;
  const prefixW = ctx.measureText(prefixText).width;
  ctx.font = brandFont;
  const brandW = ctx.measureText(brandText).width;
  const totalHeroW = prefixW + brandW;
  const scaleFactor = totalHeroW > headerMaxW ? headerMaxW / totalHeroW : 1;
  const scaledTotalW = totalHeroW * scaleFactor;
  const startHeroX = titleCenterX - scaledTotalW / 2;

  ctx.textAlign = 'left';
  ctx.translate(startHeroX, 48.5);
  ctx.scale(scaleFactor, scaleFactor);

  ctx.font = prefixFont;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(prefixText, 0, 0);

  const goldTitleGrad = ctx.createLinearGradient(0, -26, 0, 6);
  goldTitleGrad.addColorStop(0, '#FEF08A');
  goldTitleGrad.addColorStop(0.55, '#FACC15');
  goldTitleGrad.addColorStop(1, '#CA8A04');
  ctx.font = brandFont;
  ctx.fillStyle = goldTitleGrad;
  ctx.fillText(brandText, prefixW, 1);
  ctx.restore();

  // Unwrapped Subtitle Line Directly Underneath
  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 12.8px Manrope, Inter, sans-serif';
  ctx.fillText(
    "GABAASA HIRMAANNAA MISEENSOOTA DEEGGARSA JI'AA AL-FURQAAN",
    titleCenterX,
    65,
    headerMaxW
  );

  // Stacked Dual-Ribbon Pill Straddling the Straight Gold Header Divider
  const yearW = 356;
  const yearH = 23;
  const yearX = titleCenterX - yearW / 2;
  const yearY = 72;

  // Folded gold ribbon tail accents behind main pill
  ctx.fillStyle = '#A17C1C';
  ctx.beginPath();
  ctx.moveTo(yearX - 14, yearY + 10);
  ctx.lineTo(yearX + 12, yearY + 2);
  ctx.lineTo(yearX + 12, yearY + 22);
  ctx.lineTo(yearX - 24, yearY + 25);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(yearX + yearW + 14, yearY + 10);
  ctx.lineTo(yearX + yearW - 12, yearY + 2);
  ctx.lineTo(yearX + yearW - 12, yearY + 22);
  ctx.lineTo(yearX + yearW + 24, yearY + 25);
  ctx.closePath();
  ctx.fill();

  roundedRectPath(ctx, yearX, yearY, yearW, yearH, 11.5);
  const yearGrad = ctx.createLinearGradient(yearX, yearY, yearX + yearW, yearY);
  yearGrad.addColorStop(0, '#D4AF37');
  yearGrad.addColorStop(0.5, '#FDE047');
  yearGrad.addColorStop(1, '#D4AF37');
  ctx.fillStyle = yearGrad;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#9A742B';
  ctx.stroke();

  ctx.fillStyle = '#071B3D';
  ctx.font = '900 15px "JetBrains Mono", Manrope, sans-serif';
  ctx.fillText(`Bara ${ethiopianYear} E.C. — CIROO`, titleCenterX, yearY + 16.5);

  // Directly Nested Dark Navy Sub-Ribbon: ODEEFFANNOO MISEENSAA
  const infoRibbonW = 298;
  const infoRibbonH = 21;
  const infoRibbonX = titleCenterX - infoRibbonW / 2;
  const infoRibbonY = 95;
  roundedRectPath(ctx, infoRibbonX, infoRibbonY, infoRibbonW, infoRibbonH, 10.5);
  const ribbonNavyGrad = ctx.createLinearGradient(
    infoRibbonX,
    infoRibbonY,
    infoRibbonX + infoRibbonW,
    infoRibbonY
  );
  ribbonNavyGrad.addColorStop(0, '#071B3D');
  ribbonNavyGrad.addColorStop(0.5, '#0F346B');
  ribbonNavyGrad.addColorStop(1, '#071B3D');
  ctx.fillStyle = ribbonNavyGrad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#D4AF37';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 12.2px Manrope, Inter, sans-serif';
  ctx.fillText('ODEEFFANNOO MISEENSAA', titleCenterX, infoRibbonY + 14.5);

  // SECTION 1: SINGLE-ROW INLINE 4-COLUMN MEMBER INFO BAR (Maqaa | Saala | Bilbila | Lakk Mis-)
  const marginX = 22;
  const contentW = W - marginX * 2;
  const infoY = 123;
  const infoH = 38;
  roundedRectPath(ctx, marginX, infoY, contentW, infoH, 9);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#D4AF37';
  ctx.stroke();

  const drawInfoCircleBadge = (cx: number, cy: number) => {
    ctx.save();
    ctx.fillStyle = 'rgba(11, 53, 107, 0.1)';
    ctx.beginPath();
    ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawInlineUserIcon = (cx: number, cy: number) => {
    drawInfoCircleBadge(cx, cy);
    ctx.save();
    ctx.fillStyle = '#0B356B';
    ctx.beginPath();
    ctx.arc(cx, cy - 3.6, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy + 7.6, 6.8, Math.PI, 0);
    ctx.fill();
    ctx.restore();
  };

  const infoBaselineY = infoY + 23.5;

  // Col 1: Maqaa: {memberName} (width: 336px)
  const col1EndX = marginX + 336;
  drawInlineUserIcon(marginX + 24, infoY + infoH / 2);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = '700 12.8px Manrope, sans-serif';
  const maqaaLbl = 'Maqaa:';
  const maqaaLblW = ctx.measureText(maqaaLbl).width;
  const maqaaTextX = marginX + 43;
  ctx.fillText(maqaaLbl, maqaaTextX, infoBaselineY);

  ctx.fillStyle = '#071B3D';
  ctx.font = '800 15px Manrope, "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(
    row.memberName,
    maqaaTextX + maqaaLblW + 6,
    infoBaselineY,
    col1EndX - (maqaaTextX + maqaaLblW + 14)
  );

  // Vertical Gold Divider 1
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(col1EndX, infoY + 6);
  ctx.lineTo(col1EndX, infoY + infoH - 6);
  ctx.stroke();

  // Col 2: Saala: {sexOromoLabel} (width: 152px)
  const col2EndX = marginX + 488;
  drawInlineUserIcon(col1EndX + 22, infoY + infoH / 2);
  ctx.fillStyle = '#475569';
  ctx.font = '700 12.8px Manrope, sans-serif';
  const saalaLbl = 'Saala:';
  const saalaLblW = ctx.measureText(saalaLbl).width;
  const saalaTextX = col1EndX + 40;
  ctx.fillText(saalaLbl, saalaTextX, infoBaselineY);

  ctx.fillStyle = '#071B3D';
  ctx.font = '800 14.5px Manrope, sans-serif';
  ctx.fillText(
    model.sexOromoLabel,
    saalaTextX + saalaLblW + 5,
    infoBaselineY,
    col2EndX - (saalaTextX + saalaLblW + 10)
  );

  // Vertical Gold Divider 2
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(col2EndX, infoY + 6);
  ctx.lineTo(col2EndX, infoY + infoH - 6);
  ctx.stroke();

  // Col 3: Bilbila: {phoneLabel} (width: 246px)
  const col3EndX = marginX + 734;
  drawInfoCircleBadge(col2EndX + 22, infoY + infoH / 2);
  drawPhoneHandsetIcon(ctx, col2EndX + 22, infoY + infoH / 2, '#0B356B', 0.92);
  ctx.fillStyle = '#475569';
  ctx.font = '700 12.8px Manrope, sans-serif';
  const phoneLbl = 'Bilbila:';
  const phoneLblW = ctx.measureText(phoneLbl).width;
  const phoneTextX = col2EndX + 40;
  ctx.fillText(phoneLbl, phoneTextX, infoBaselineY);

  ctx.fillStyle = '#071B3D';
  ctx.font = '800 14.5px "JetBrains Mono", monospace';
  ctx.fillText(
    model.phoneLabel,
    phoneTextX + phoneLblW + 6,
    infoBaselineY,
    col3EndX - (phoneTextX + phoneLblW + 12)
  );

  // Vertical Gold Divider 3
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(col3EndX, infoY + 6);
  ctx.lineTo(col3EndX, infoY + infoH - 6);
  ctx.stroke();

  // Col 4: Barcode + Lakk Mis-: {memberId} (width: 250px)
  drawBarcodeIcon(ctx, col3EndX + 12, infoY + 8, 42, 22);
  ctx.fillStyle = '#475569';
  ctx.font = '700 12.5px Manrope, sans-serif';
  const idLbl = 'Lakk Mis-:';
  const idLblW = ctx.measureText(idLbl).width;
  const idTextX = col3EndX + 61;
  ctx.fillText(idLbl, idTextX, infoBaselineY);

  ctx.fillStyle = '#071B3D';
  ctx.font = '800 15px "JetBrains Mono", monospace';
  ctx.fillText(
    row.memberId,
    idTextX + idLblW + 5,
    infoBaselineY,
    marginX + contentW - (idTextX + idLblW + 12)
  );

  // SECTION 2: TWO SIDE-BY-SIDE CARDS (CUUNFAA HIRMAANNAA & GABAASA RAAWWII KAFFALTII)
  const midY = 168;
  const midH = 114;
  const midGap = 14;
  const leftBoxW = Math.round(contentW * 0.49);
  const rightBoxX = marginX + leftBoxW + midGap;
  const rightBoxW = contentW - leftBoxW - midGap;

  // Left Panel: CUUNFAA HIRMAANNAA
  roundedRectPath(ctx, marginX, midY, leftBoxW, midH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, marginX, midY, leftBoxW, midH, 8);
  ctx.clip();

  const panelHdrH = 26;
  const leftHdrGrad = ctx.createLinearGradient(marginX, midY, marginX + leftBoxW, midY);
  leftHdrGrad.addColorStop(0, '#071B3D');
  leftHdrGrad.addColorStop(0.5, '#0A3161');
  leftHdrGrad.addColorStop(1, '#123D78');
  ctx.fillStyle = leftHdrGrad;
  ctx.fillRect(marginX, midY, leftBoxW, panelHdrH);
  drawGoldCoinsIcon(ctx, marginX + 46, midY + 14);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 13.5px Manrope, Inter, sans-serif';
  ctx.fillText('CUUNFAA HIRMAANNAA', marginX + leftBoxW / 2 + 12, midY + 17.5);

  const summaryItems = [
    { label: "Waadaa Ji'aa", value: formatETB(row.monthlyPledgeETB), valueColor: '#0F172A' },
    {
      label: 'Hirmaannaa Walii-galaa',
      value: formatETB(row.totalContributedETB),
      valueColor: '#065F46',
    },
    {
      label: "Ji'oota Hin Hirmaatamin(Kuufama)",
      value: `${row.missedPastMonthsCount} Ji'a · ${formatETB(row.missedPastPledgeTotalETB)}`,
      valueColor: row.missedPastMonthsCount > 0 ? '#B91C1C' : '#065F46',
    },
  ];

  const sRowH = (midH - panelHdrH) / 3;
  summaryItems.forEach((item, idx) => {
    const ry = midY + panelHdrH + idx * sRowH;
    ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#EBF3FA';
    ctx.fillRect(marginX, ry, leftBoxW, sRowH);

    if (idx > 0) {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX, ry);
      ctx.lineTo(marginX + leftBoxW, ry);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12.4px Manrope, Inter, sans-serif';
    ctx.fillText(item.label, marginX + 12, ry + sRowH * 0.64, leftBoxW * 0.61);

    ctx.textAlign = 'right';
    ctx.fillStyle = item.valueColor;
    ctx.font = '800 13.2px "JetBrains Mono", monospace';
    ctx.fillText(item.value, marginX + leftBoxW - 12, ry + sRowH * 0.64, leftBoxW * 0.34);
  });
  ctx.restore();

  roundedRectPath(ctx, marginX, midY, leftBoxW, midH, 8);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#0A3161';
  ctx.stroke();

  // Right Panel: GABAASA RAAWWII KAFFALTII
  roundedRectPath(ctx, rightBoxX, midY, rightBoxW, midH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, rightBoxX, midY, rightBoxW, midH, 8);
  ctx.clip();

  const rightHdrGrad = ctx.createLinearGradient(rightBoxX, midY, rightBoxX + rightBoxW, midY);
  rightHdrGrad.addColorStop(0, '#084A29');
  rightHdrGrad.addColorStop(0.5, '#0B5E34');
  rightHdrGrad.addColorStop(1, '#0F7643');
  ctx.fillStyle = rightHdrGrad;
  ctx.fillRect(rightBoxX, midY, rightBoxW, panelHdrH);
  drawTrendChartIcon(ctx, rightBoxX + 104, midY + 14);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 13.5px Manrope, Inter, sans-serif';
  ctx.fillText('GABAASA RAAWWII KAFFALTII', rightBoxX + rightBoxW / 2 + 12, midY + 17.5);

  const progressAreaW = rightBoxW - 36;
  const progressCenterX = rightBoxX + rightBoxW / 2;

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 14.5px Manrope, Inter, sans-serif';
  ctx.fillText(
    `Ji'oota 12 keessaa ji'a ${model.paidMonthsCount} kaffalame`,
    progressCenterX,
    midY + 47,
    progressAreaW
  );

  // Large High-Contrast Emerald Progress Bar Spanning Full Width of Panel
  const barX = rightBoxX + 24;
  const barY = midY + 56;
  const barW = rightBoxW - 48;
  const barH = 26;
  roundedRectPath(ctx, barX, barY, barW, barH, 13);
  const trackGrad = ctx.createLinearGradient(barX, barY, barX, barY + barH);
  trackGrad.addColorStop(0, '#E2E8F0');
  trackGrad.addColorStop(1, '#F8FAFC');
  ctx.fillStyle = trackGrad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  const pFillW = Math.round((barW * Math.min(100, model.progressPct)) / 100);
  if (pFillW > 0) {
    ctx.save();
    roundedRectPath(ctx, barX, barY, barW, barH, 13);
    ctx.clip();
    roundedRectPath(ctx, barX, barY, Math.max(22, pFillW), barH, 13);
    const fillGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    fillGrad.addColorStop(0, '#16A34A');
    fillGrad.addColorStop(1, '#15803D');
    ctx.fillStyle = fillGrad;
    ctx.fill();
    ctx.restore();
  }

  const pctStr = `${model.progressPct.toFixed(1)}%`;
  ctx.font = '800 15px "JetBrains Mono", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = pFillW >= barW * 0.54 ? '#FFFFFF' : '#0F172A';
  ctx.fillText(pctStr, barX + barW / 2, barY + 18.5);

  ctx.fillStyle = '#0F172A';
  ctx.font = '800 13.8px Manrope, Inter, sans-serif';
  ctx.fillText(
    `${pctStr} kaffaltii raawwatame`,
    progressCenterX,
    midY + 102,
    progressAreaW
  );
  ctx.restore();

  roundedRectPath(ctx, rightBoxX, midY, rightBoxW, midH, 8);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#0B5E34';
  ctx.stroke();

  // SECTION 3: 4x3 MULTI-COLUMN MONTHLY MATRIX ("HAALA KAFFALTII JI'AA — BARA XXXX E.C.")
  const matrixTop = 289;
  const matrixH = 136;
  roundedRectPath(ctx, marginX, matrixTop, contentW, matrixH, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, marginX, matrixTop, contentW, matrixH, 8);
  ctx.clip();

  const mTitleH = 25;
  const mTitleGrad = ctx.createLinearGradient(marginX, matrixTop, marginX + contentW, matrixTop);
  mTitleGrad.addColorStop(0, '#071B3D');
  mTitleGrad.addColorStop(0.5, '#0F346B');
  mTitleGrad.addColorStop(1, '#071B3D');
  ctx.fillStyle = mTitleGrad;
  ctx.fillRect(marginX, matrixTop, contentW, mTitleH);

  drawGoldUsersGroupIcon(ctx, marginX + 278, matrixTop + 13.5);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 13.5px Manrope, Inter, sans-serif';
  ctx.fillText(
    `HAALA KAFFALTII JI'AA — BARA ${ethiopianYear} E.C.`,
    marginX + contentW / 2 + 16,
    matrixTop + 17.5
  );

  // 4 Side-by-Side Column Groups (each 3 rows vertical: 0-2, 3-5, 6-8, 9-11)
  const subHdrY = matrixTop + mTitleH;
  const subHdrH = 22;
  const groupGap = 4;
  const groupW = (contentW - groupGap * 3) / 4;
  const monthNameRatio = 0.36;
  const dataRowH = (matrixH - mTitleH - subHdrH) / 3;

  for (let g = 0; g < 4; g += 1) {
    const gx = marginX + g * (groupW + groupGap);
    const nameColW = Math.round(groupW * monthNameRatio);
    const statusColW = groupW - nameColW;

    ctx.fillStyle = '#BCE39B';
    ctx.fillRect(gx, subHdrY, groupW, subHdrH);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx, subHdrY + subHdrH);
    ctx.lineTo(gx + groupW, subHdrY + subHdrH);
    ctx.moveTo(gx + nameColW, subHdrY);
    ctx.lineTo(gx + nameColW, matrixTop + matrixH);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 11.5px Manrope, sans-serif';
    ctx.fillText("Ji'a", gx + nameColW / 2, subHdrY + 15);
    ctx.fillText('Haala Kaffaltii', gx + nameColW + statusColW / 2, subHdrY + 15);

    for (let r = 0; r < 3; r += 1) {
      const mIdx = g * 3 + r;
      const cell = model.monthCells[mIdx];
      const ry = subHdrY + subHdrH + r * dataRowH;

      ctx.fillStyle = r % 2 === 0 ? '#FFFFFF' : '#F0F7EC';
      ctx.fillRect(gx, ry, groupW, dataRowH);

      if (r > 0) {
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(gx, ry);
        ctx.lineTo(gx + groupW, ry);
        ctx.stroke();
      }

      ctx.strokeStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(gx + nameColW, ry);
      ctx.lineTo(gx + nameColW, ry + dataRowH);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 11.6px Manrope, sans-serif';
      ctx.fillText(cell.month, gx + 7, ry + dataRowH / 2 + 4, nameColW - 11);

      if (!cell.isBeforeRegistration) {
        const iconCx = gx + nameColW + 13;
        const iconCy = ry + dataRowH / 2;
        drawStatusCircleIcon(ctx, iconCx, iconCy, 7.2, cell.status);

        ctx.fillStyle =
          cell.status === 'paid'
            ? '#166534'
            : cell.status === 'partial'
              ? '#92400E'
              : cell.status === 'unpaid_due'
                ? '#991B1B'
                : '#1E3A8A';
        ctx.font = '800 10.2px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(
          cell.oromoStatusText,
          gx + nameColW + 25,
          ry + dataRowH / 2 + 3.6,
          statusColW - 29
        );
      }
    }

    if (g < 3) {
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(gx + groupW, subHdrY, groupGap, matrixH - mTitleH);
    }
  }
  ctx.restore();

  roundedRectPath(ctx, marginX, matrixTop, contentW, matrixH, 8);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#071B3D';
  ctx.stroke();

  // SECTION 4: FULL-WIDTH ALIGNED LEGEND BOX ("IBSA MALLATTOO HAALA KAFFALTII")
  const legX = marginX;
  const legW = contentW;
  const legY = 432;
  const legH = 74;
  roundedRectPath(ctx, legX, legY, legW, legH, 8);
  ctx.fillStyle = '#FFFDF5';
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, legX, legY, legW, legH, 8);
  ctx.clip();

  const legHdrH = 21;
  ctx.fillStyle = '#0A3161';
  ctx.fillRect(legX, legY, legW, legHdrH);

  // Gold Circle Checkmark Icon left of Header Text
  const chkCx = legX + legW / 2 - 140;
  const chkCy = legY + 10.5;
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(chkCx, chkCy, 7.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#071B3D';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(chkCx - 3.4, chkCy + 0.3);
  ctx.lineTo(chkCx - 0.7, chkCy + 2.9);
  ctx.lineTo(chkCx + 3.8, chkCy - 2.4);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 12px Manrope, Inter, sans-serif';
  ctx.fillText('IBSA MALLATTOO HAALA KAFFALTII', legX + legW / 2 + 12, legY + 14.5);

  const legColW = legW / 3;
  const legendEntries: {
    status: MonthCardVisualStatus;
    title: string;
    desc: string[];
    xStart: number;
  }[] = [
    {
      status: 'paid',
      title: 'KAFFALAME',
      desc: ["Kaffaltiin ji'aa guutumatti", 'raawwatame.'],
      xStart: legX + 26,
    },
    {
      status: 'unpaid_due',
      title: 'HIN KAFFALE',
      desc: ['Yeroon kaffaltii darbe, garuu', 'kaffaltiin hin raawwatamne.'],
      xStart: legX + Math.round(legColW) + 26,
    },
    {
      status: 'upcoming',
      title: 'YEROON HIN GEENYE',
      desc: ["Ji'a Yeroon kaffaltii isaa hin", "ga'in."],
      xStart: legX + Math.round(legColW * 2) + 26,
    },
  ];

  // Vertical Gold Dividers between Legend Columns
  [legX + Math.round(legColW), legX + Math.round(legColW * 2)].forEach((lx) => {
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(lx, legY + legHdrH + 6);
    ctx.lineTo(lx, legY + legH - 6);
    ctx.stroke();
  });

  legendEntries.forEach((entry) => {
    drawStatusCircleIcon(ctx, entry.xStart, legY + 47.5, 12.5, entry.status);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 11.8px Inter, sans-serif';
    ctx.fillText(entry.title, entry.xStart + 21, legY + 39);

    ctx.fillStyle = '#334155';
    ctx.font = '600 10.2px Inter, sans-serif';
    ctx.fillText(entry.desc[0], entry.xStart + 21, legY + 52.5);
    if (entry.desc[1]) {
      ctx.fillText(entry.desc[1], entry.xStart + 21, legY + 64.5);
    }
  });
  ctx.restore();

  roundedRectPath(ctx, legX, legY, legW, legH, 8);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#D4AF37';
  ctx.stroke();

  // SECTION 5: QURANIC SADAQAH AYAH PLAQUE (SURAH SABA 34:39) FRAMED BY CORNER TRIANGLES
  const ayahX = 66;
  const ayahW = W - ayahX * 2;
  const ayahY = 513;
  const ayahH = 44;
  roundedRectPath(ctx, ayahX, ayahY, ayahW, ayahH, 9);
  const ayahGrad = ctx.createLinearGradient(ayahX, ayahY, ayahX, ayahY + ayahH);
  ayahGrad.addColorStop(0, '#FFFDF7');
  ayahGrad.addColorStop(1, '#FAF0D1');
  ctx.fillStyle = ayahGrad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#D4AF37';
  ctx.stroke();

  // Subtle Gold Ornament Dots flanking Ayah
  [ayahX + 22, ayahX + ayahW - 22].forEach((ox) => {
    ctx.save();
    ctx.translate(ox, ayahY + ayahH / 2);
    ctx.fillStyle = '#D4AF37';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 6);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#071B3D';
  ctx.font = '700 18.5px "Amiri", "Traditional Arabic", "Noto Sans Arabic", serif';
  ctx.fillText(
    '«وَمَا أَنفَقْتُم مِّن شَيْءٍ فَهُوَ يُخْلِفُهُ ۖ وَهُوَ خَيْرُ الرَّازِقِينَ»',
    W / 2,
    ayahY + 21,
    ayahW - 70
  );

  ctx.fillStyle = '#334155';
  ctx.font = 'italic 700 10.8px Georgia, Manrope, serif';
  ctx.fillText(
    '"Waan isin sadaqaa kennitan hunda Rabbiin bakka isiniif buusa; Innis irra caalaa kennitootaati." — Qur\'aana 34:39',
    W / 2,
    ayahY + 37,
    ayahW - 60
  );

  // SECTION 6: STRAIGHT HORIZONTAL NAVY & GOLD FOOTER + CORNER ISLAMIC LATTICE TRIANGLES
  const footerTop = 564;
  const drawBottomCornerTriangle = (isRight: boolean) => {
    ctx.save();
    if (isRight) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }
    ctx.beginPath();
    ctx.moveTo(0, 510);
    ctx.lineTo(54, footerTop);
    ctx.lineTo(0, footerTop);
    ctx.closePath();
    ctx.fillStyle = '#071B3D';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 508);
    ctx.lineTo(56, footerTop);
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    drawIslamicStar(ctx, 16, 541, 11, 'rgba(212, 175, 55, 0.55)', 1.2);
    drawIslamicStar(ctx, 34, 555, 8, 'rgba(212, 175, 55, 0.45)', 1.1);
    ctx.restore();
  };
  drawBottomCornerTriangle(false);
  drawBottomCornerTriangle(true);

  const botGrad = ctx.createLinearGradient(0, footerTop, W, H);
  botGrad.addColorStop(0, '#061738');
  botGrad.addColorStop(0.5, '#0B285B');
  botGrad.addColorStop(1, '#061738');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, footerTop, W, H - footerTop);

  const botGoldLine = ctx.createLinearGradient(0, footerTop, W, footerTop);
  botGoldLine.addColorStop(0, '#B48811');
  botGoldLine.addColorStop(0.5, '#FDE047');
  botGoldLine.addColorStop(1, '#B48811');
  ctx.fillStyle = botGoldLine;
  ctx.fillRect(0, footerTop, W, 4.5);

  // Left: Gold Map Pin, Center Location & Official Contact Phones
  const pinX = 48;
  const pinY = 590;
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(pinX, pinY - 3, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(pinX - 6, pinY + 1.5);
  ctx.lineTo(pinX, pinY + 13);
  ctx.lineTo(pinX + 6, pinY + 1.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#071B3D';
  ctx.beginPath();
  ctx.arc(pinX, pinY - 3, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 13.2px Manrope, Inter, sans-serif';
  ctx.fillText("Giddu-gala Hifzii Qur'aanaa Al-Furqaan", 68, 590);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 12px Manrope, Inter, sans-serif';
  ctx.fillText('Ciroo, Bahaa Oromiyaa, Itoophiyaa', 68, 607);

  drawPhoneHandsetIcon(ctx, 48, 624);
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 12.4px "JetBrains Mono", Manrope, monospace';
  ctx.fillText('+251991272425 / +251935097339', 68, 628, 295);

  // Center: Symmetric Golden Swoop Ribbon Underneath Open Quran Stand
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 148, 623);
  ctx.quadraticCurveTo(W / 2 - 75, 629, W / 2, 611);
  ctx.quadraticCurveTo(W / 2 + 75, 629, W / 2 + 148, 623);
  ctx.quadraticCurveTo(W / 2 + 75, 623, W / 2, 606);
  ctx.quadraticCurveTo(W / 2 - 75, 623, W / 2 - 148, 623);
  ctx.closePath();
  const swoopGrad = ctx.createLinearGradient(W / 2 - 148, 613, W / 2 + 148, 627);
  swoopGrad.addColorStop(0, '#B48811');
  swoopGrad.addColorStop(0.5, '#FDE047');
  swoopGrad.addColorStop(1, '#B48811');
  ctx.fillStyle = swoopGrad;
  ctx.fill();
  ctx.restore();

  drawOpenQuranStand(ctx, W / 2, 593);

  // Right: Closing Motto & Blessing (Preserving exact original text)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'italic 700 13px Georgia, serif';
  ctx.fillText("Waliin Taanee Dhaloota Qur'aana Baratu,", W - 186, 596);
  ctx.fillText('Beekuu Fi Itti Hojjatu Haa Oomishnu', W - 186, 614);
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 13px Manrope, Inter, sans-serif';
  ctx.fillText('| Jazaakumullaahu Kheeyran |', W - 186, 634);
  ctx.textAlign = 'left';

  // Crisp Outer Frame
  ctx.strokeStyle = '#0B1F3A';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  return canvas;
}

export async function generateMemberIdCardReportPngBlob(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
}): Promise<{ blob: Blob; fileName: string }> {
  const canvas = await renderMemberIdCardReportCanvas(params);
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode ID card PNG'))),
      'image/png'
    );
  });

  const buffer = new Uint8Array(await rawBlob.arrayBuffer());
  const withPhys = injectPngPhysicalDimensions(
    buffer,
    MEMBER_ID_CARD_PX_PER_METER,
    MEMBER_ID_CARD_PX_PER_METER
  );
  const exactArrayBuffer = withPhys.buffer.slice(
    withPhys.byteOffset,
    withPhys.byteOffset + withPhys.byteLength
  ) as ArrayBuffer;
  const finalBlob = new Blob([exactArrayBuffer], { type: 'image/png' });

  const slug = params.row.memberId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const fileName = `Al-Furqaan-ID-Report-${slug}-${params.ethiopianYear}-EC.png`;
  return { blob: finalBlob, fileName };
}

export async function generateMemberIdCardReportPngDataUrl(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
  previewWidthPx?: number;
}): Promise<{ dataUrl: string; fileName: string }> {
  const canvas = await renderMemberIdCardReportCanvas(params);
  const fileName = buildMemberIdCardPngFileName(params.row.memberId, params.ethiopianYear);
  const targetW = params.previewWidthPx;

  if (targetW && targetW > 0 && targetW < canvas.width) {
    const targetH = Math.round((targetW * canvas.height) / canvas.width);
    const thumb = document.createElement('canvas');
    thumb.width = targetW;
    thumb.height = targetH;
    const tctx = thumb.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(canvas, 0, 0, targetW, targetH);
      return { dataUrl: thumb.toDataURL('image/png'), fileName };
    }
  }

  return { dataUrl: canvas.toDataURL('image/png'), fileName };
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadMemberIdCardReportPng(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
}): Promise<string> {
  const { blob, fileName } = await generateMemberIdCardReportPngBlob(params);
  triggerBlobDownload(blob, fileName);
  return fileName;
}

export async function downloadMemberIdCardReportPdf(params: {
  rows: MemberSummaryReportRow[];
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
}): Promise<string> {
  const { rows, center, ethiopianYear, nowEth, lang } = params;
  if (rows.length === 0) return '';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM],
    compress: true,
  });

  for (let i = 0; i < rows.length; i += 1) {
    if (i > 0) doc.addPage([MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM], 'landscape');
    const canvas = await renderMemberIdCardReportCanvas({
      row: rows[i],
      center,
      ethiopianYear,
      nowEth,
      lang,
    });
    const imgUrl = canvas.toDataURL('image/png');
    doc.addImage(
      imgUrl,
      'PNG',
      0,
      0,
      MEMBER_ID_CARD_PDF_WIDTH_MM,
      MEMBER_ID_CARD_PDF_HEIGHT_MM,
      undefined,
      'FAST'
    );
  }

  const slug =
    rows.length === 1
      ? rows[0].memberId.replace(/[^a-zA-Z0-9_-]/g, '-')
      : `Batch-${rows.length}`;
  const fileName = `Al-Furqaan-ID-Report-${slug}-${ethiopianYear}-EC.pdf`;
  doc.save(fileName);
  return fileName;
}

export interface MemberIdCardShareBundle {
  memberId: string;
  memberName: string;
  ethiopianYear: number;
  pngFileName: string;
  verificationToken: string;
  verificationUrl: string;
  message: string;
  whatsappUrl: string;
  telegramUrl: string;
  smsUrl: string;
}

export function buildMemberIdCardPngFileName(memberId: string, ethiopianYear: number): string {
  const slug = memberId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `Al-Furqaan-ID-Report-${slug}-${ethiopianYear}-EC.png`;
}

export function buildMemberIdCardShareBundle(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
  issuedDateIso?: string;
  recipientPhone?: string;
  whatsappPhone?: string;
  smsPhone?: string;
  customMessage?: string;
  origin?: string;
  includePngFileName?: boolean;
}): MemberIdCardShareBundle {
  const {
    row,
    center,
    ethiopianYear,
    nowEth,
    lang = 'om',
    issuedDateIso,
    recipientPhone,
    whatsappPhone,
    smsPhone,
    customMessage,
    origin,
    includePngFileName = false,
  } = params;
  const pngFileName = buildMemberIdCardPngFileName(row.memberId, ethiopianYear);
  const verificationToken = buildMemberVerificationToken({
    row,
    center,
    ethiopianYear,
    nowEth,
    issuedDateIso,
  });
  const verificationUrl = buildMemberVerificationUrl({
    row,
    center,
    ethiopianYear,
    nowEth,
    issuedDateIso,
    origin,
  });
  const centerName = center.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";
  const message =
    customMessage?.trim() ||
    buildIdReportShareMessage({
      lang,
      memberName: row.memberName,
      memberId: row.memberId,
      ethiopianYear,
      centerName,
      url: verificationUrl,
      gender: row.member.gender,
      ...(includePngFileName ? { pngFileName } : {}),
    });

  const resolvedSmsPhone =
    smsPhone ??
    recipientPhone ??
    row.phoneNumber ??
    row.member.altPhoneNumber ??
    row.member.whatsappPhone ??
    '';
  const resolvedWhatsappPhone =
    whatsappPhone ??
    recipientPhone ??
    row.member.whatsappPhone ??
    row.phoneNumber ??
    row.member.altPhoneNumber ??
    '';

  const whatsappUrls = buildLinkShareUrls(
    resolvedWhatsappPhone,
    message,
    row.member.telegramUsername,
    verificationUrl
  );
  const smsUrls = buildLinkShareUrls(
    resolvedSmsPhone,
    message,
    row.member.telegramUsername,
    verificationUrl
  );

  return {
    memberId: row.memberId,
    memberName: row.memberName,
    ethiopianYear,
    pngFileName,
    verificationToken,
    verificationUrl,
    message,
    whatsappUrl: whatsappUrls.whatsappUrl,
    telegramUrl: whatsappUrls.telegramUrl,
    smsUrl: smsUrls.smsUrl,
  };
}

export async function shareOrDownloadMemberIdCardReportPng(params: {
  row: MemberSummaryReportRow;
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
  issuedDateIso?: string;
  recipientPhone?: string;
  customMessage?: string;
}): Promise<{
  sharedNatively: boolean;
  copiedMessage: boolean;
  fileName: string;
  bundle: MemberIdCardShareBundle;
}> {
  const [{ blob, fileName }, bundle] = await Promise.all([
    generateMemberIdCardReportPngBlob(params),
    Promise.resolve(buildMemberIdCardShareBundle(params)),
  ]);
  const file = new File([blob], fileName, { type: 'image/png' });
  const centerName = params.center.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";
  const cardShareTitle = `${params.row.memberName} (${params.row.memberId}) — ${centerName} (${params.ethiopianYear} E.C.)`;

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: cardShareTitle,
        text: cardShareTitle,
        files: [file],
      });
      return { sharedNatively: true, copiedMessage: false, fileName, bundle };
    } catch {
      // Fallback to direct PNG download if native file share is cancelled or unsupported
    }
  }

  triggerBlobDownload(blob, fileName);
  return { sharedNatively: false, copiedMessage: false, fileName, bundle };
}

export async function downloadBatchMemberIdCardReportPngs(params: {
  rows: MemberSummaryReportRow[];
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number };
  lang?: Language;
}): Promise<string[]> {
  const fileNames: string[] = [];
  for (const row of params.rows) {
    const fileName = await downloadMemberIdCardReportPng({
      row,
      center: params.center,
      ethiopianYear: params.ethiopianYear,
      nowEth: params.nowEth,
      lang: params.lang,
    });
    fileNames.push(fileName);
  }
  return fileNames;
}
