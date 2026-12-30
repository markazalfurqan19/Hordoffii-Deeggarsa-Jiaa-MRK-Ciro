import { AppNotification, CenterSetting, ETHIOPIAN_MONTHS, Member } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  PaymentStampFillData,
  formatStampAmount,
  getAlFurqaanStampDataUrl,
} from './stampGenerator';

/**
 * Standard ISO/IEC 7810 ID-1 (CR80) card dimensions: 85.60 mm x 53.98 mm.
 * Canvas rendered at 514 x 324 px (~152 DPI -> 6000 px/meter physical size = 85.67 mm x 54.00 mm),
 * keeping both pixel footprint compact and physical PNG pHYs print metadata strictly within ID-card size.
 */
export const ID_CARD_PNG_WIDTH = 514;
export const ID_CARD_PNG_HEIGHT = 324;
export const ID_CARD_PX_PER_METER = 6000;

const LOGO_PATH = '/assets/aistudio/loog_6003b99d.jpg';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects a PNG `pHYs` chunk directly after `IHDR` so image viewers and printers
 * recognize the physical dimensions as strictly CR80 ID-card sized (85.67 mm x 54.00 mm).
 */
export function injectPngPhysicalDimensions(
  pngBytes: Uint8Array,
  pxPerMeterX = ID_CARD_PX_PER_METER,
  pxPerMeterY = ID_CARD_PX_PER_METER
): Uint8Array {
  // Minimum valid PNG has 8-byte signature + 25-byte IHDR chunk (33 bytes)
  if (
    pngBytes.length < 33 ||
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBytes;
  }

  // Build 21-byte pHYs chunk: 4B len (9) + 4B "pHYs" + 9B data + 4B CRC
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // payload length
  chunk[4] = 0x70; // 'p'
  chunk[5] = 0x48; // 'H'
  chunk[6] = 0x59; // 'Y'
  chunk[7] = 0x73; // 's'
  view.setUint32(8, pxPerMeterX >>> 0, false);
  view.setUint32(12, pxPerMeterY >>> 0, false);
  chunk[16] = 1; // unit specifier: meter

  const crcValue = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crcValue, false);

  // Strip any existing pHYs chunk first, then insert right after IHDR (offset 33)
  const outParts: Uint8Array[] = [];
  outParts.push(pngBytes.subarray(0, 33));
  outParts.push(chunk);

  let offset = 33;
  while (offset + 12 <= pngBytes.length) {
    const chunkLen = new DataView(
      pngBytes.buffer,
      pngBytes.byteOffset + offset,
      4
    ).getUint32(0, false);
    const totalChunkBytes = 12 + chunkLen;
    if (offset + totalChunkBytes > pngBytes.length) {
      outParts.push(pngBytes.subarray(offset));
      break;
    }
    const isPhys =
      pngBytes[offset + 4] === 0x70 &&
      pngBytes[offset + 5] === 0x48 &&
      pngBytes[offset + 6] === 0x59 &&
      pngBytes[offset + 7] === 0x73;
    if (!isPhys) {
      outParts.push(pngBytes.subarray(offset, offset + totalChunkBytes));
    }
    offset += totalChunkBytes;
  }

  const totalLen = outParts.reduce((s, p) => s + p.length, 0);
  const result = new Uint8Array(totalLen);
  let writePos = 0;
  for (const part of outParts) {
    result.set(part, writePos);
    writePos += part.length;
  }
  return result;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  if (lines.length <= maxLines) return lines;
  const trimmedLines = lines.slice(0, maxLines);
  const last = trimmedLines[maxLines - 1] || '';
  trimmedLines[maxLines - 1] =
    last.length > 3 ? `${last.slice(0, Math.max(1, last.length - 3))}...` : `${last}...`;
  return trimmedLines;
}

const PAID_MONTH_ALIASES: string[] = [...ETHIOPIAN_MONTHS, 'Mudde'];
const PAID_MONTH_REGEX = new RegExp(
  `\\b(${PAID_MONTH_ALIASES.join('|')})\\b`,
  'gi'
);
const PAID_MONTH_COLOR = '#047857';

export interface StyledTextSegment {
  text: string;
  isMonth: boolean;
}

/**
 * Splits a text line into ordinary and Ethiopian month-name segments so paid
 * month names can be styled in a distinct, high-contrast color on the PNG card.
 */
export function tokenizeTextWithPaidMonths(text: string): StyledTextSegment[] {
  if (!text) return [];
  const segments: StyledTextSegment[] = [];
  let lastIndex = 0;
  PAID_MONTH_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = PAID_MONTH_REGEX.exec(text);
  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index), isMonth: false });
    }
    segments.push({ text: match[0], isMonth: true });
    lastIndex = match.index + match[0].length;
    match = PAID_MONTH_REGEX.exec(text);
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), isMonth: false });
  }
  return segments;
}

/**
 * Extracts ordered unique paid Ethiopian month names from a notification's
 * message, falling back to `ethiopianMonth` when none are listed inline.
 */
export function extractPaidMonthNamesFromNotification(
  notification: Pick<AppNotification, 'message' | 'ethiopianMonth'>
): string[] {
  const seen = new Set<string>();
  const months: string[] = [];
  const message = notification.message || '';
  PAID_MONTH_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = PAID_MONTH_REGEX.exec(message);
  while (match !== null) {
    const raw = match[0];
    const normalized = raw.toLowerCase() === 'mudde' ? 'Muddee' : raw;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      months.push(normalized);
    }
    match = PAID_MONTH_REGEX.exec(message);
  }
  if (months.length === 0 && notification.ethiopianMonth) {
    const fallback = notification.ethiopianMonth.trim();
    if (fallback) months.push(fallback);
  }
  return months;
}

function drawStyledLineWithMonthColor(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  baseFont: string,
  baseColor: string,
  monthFont: string,
  monthColor: string
) {
  const segments = tokenizeTextWithPaidMonths(line);
  let cursorX = x;
  for (const segment of segments) {
    ctx.font = segment.isMonth ? monthFont : baseFont;
    ctx.fillStyle = segment.isMonth ? monthColor : baseColor;
    ctx.fillText(segment.text, cursorX, y);
    cursorX += ctx.measureText(segment.text).width;
  }
}

export type NotificationStampKind = 'paid_stamp' | 'official_seal';

/**
 * Every exported notification PNG displays an authentic Al-Furqaan stamp:
 * verified/recorded paid notices carry the auto-filled rectangular PAID stamp,
 * and all other notices (reminders, partial, pledge, general) carry the
 * official transparent circular center seal.
 */
export function getNotificationStampKind(
  notification: Pick<AppNotification, 'eventType'>
): NotificationStampKind {
  return isPaidPaymentNotification(notification) ? 'paid_stamp' : 'official_seal';
}

export function isPaidPaymentNotification(
  notification: Pick<AppNotification, 'eventType'>
): boolean {
  return (
    notification.eventType === 'payment_verified' ||
    notification.eventType === 'payment_recorded'
  );
}

/**
 * Extracts receipt number, amount in Birr, and payment date from a paid payment
 * notification so the rectangular "KAFFALAMEERA / PAID" stamp auto-fills cleanly.
 */
export function extractPaymentStampDataFromNotification(
  notification: Pick<AppNotification, 'eventType' | 'title' | 'message' | 'createdAt'>
): PaymentStampFillData | null {
  if (!isPaidPaymentNotification(notification)) {
    return null;
  }

  const title = (notification.title || '').trim();
  const message = (notification.message || '').trim();

  // Receipt number: prefer structured ALF-REC-... / REC-... token, fallback to title suffix after ":"
  const receiptMatch =
    /\b(?:ALF-)?REC-[A-Za-z0-9-]+\b/i.exec(`${title} ${message}`) ||
    /:\s*([A-Za-z0-9][A-Za-z0-9_-]{3,39})\s*$/.exec(title);
  const receiptNumber = receiptMatch ? (receiptMatch[1] || receiptMatch[0]).trim() : '';

  // Amount: match numbers paired with ETB / Birr / Qarshii (handles commas and decimals)
  const amountMatch =
    /(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:ETB|Birr|Qarshii)\b/i.exec(
      message
    ) ||
    /(?:ETB|Birr|Qarshii)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i.exec(
      message
    );
  const parsedAmount = amountMatch
    ? Number((amountMatch[1] || '').replace(/,/g, ''))
    : undefined;
  const amountETB =
    parsedAmount !== undefined && Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount
      : undefined;

  return {
    receiptNumber: receiptNumber || undefined,
    paymentDate: notification.createdAt || undefined,
    amountETB,
    includeDirectorSignature: true,
    opacity: 0.96,
  };
}

export interface PaidStampBadgeLines {
  headerLine: string;
  referenceLine: string;
  statusLine: string;
}

/**
 * Pure helper that builds the three crisp lines displayed inside the unified
 * teal-bordered "KAFFALAMEERA · PAID" badge stamp on all paid notification PNGs.
 */
export function buildPaidStampBadgeLines(params: {
  paidStampFill: PaymentStampFillData;
  memberCode?: string;
  periodLabel?: string;
}): PaidStampBadgeLines {
  const { paidStampFill, memberCode, periodLabel } = params;
  const receipt = (paidStampFill.receiptNumber || '').trim();
  const referenceLine = receipt
    ? `REC: ${receipt}`
    : memberCode
    ? `ID: ${memberCode}`
    : periodLabel
    ? periodLabel
    : 'AL-FURQAAN';

  const amountStr = formatStampAmount(paidStampFill.amountETB);
  const statusLine = amountStr ? `${amountStr} ETB · VERIFIED` : 'PAYMENT VERIFIED';

  return {
    headerLine: 'KAFFALAMEERA · PAID',
    referenceLine,
    statusLine,
  };
}

function drawRoundedRectPath(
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
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws the unified modern teal-bordered rounded "KAFFALAMEERA · PAID" stamp
 * with the official circular Al-Furqaan seal and auto-fitted width so every
 * receipt number and amount renders razor-sharp without clipping or overlap.
 */
function drawPaidVerificationBadgeStamp(
  ctx: CanvasRenderingContext2D,
  options: {
    rightX: number;
    bottomY: number;
    lines: PaidStampBadgeLines;
    sealImg: HTMLImageElement | null;
  }
) {
  const { rightX, bottomY, lines, sealImg } = options;
  const badgeH = 56;
  const padLeft = 10;
  const padRight = 14;
  const sealSize = sealImg ? 40 : 0;
  const dividerGap = sealImg ? 10 : 0;
  const dividerW = sealImg ? 1 : 0;
  const textGap = sealImg ? 10 : 0;

  const headerFont = '800 10.5px "Inter", "Noto Sans Ethiopic", sans-serif';
  const refFont = '700 9.4px "JetBrains Mono", monospace';
  const statusFont = '600 8.5px "Inter", "Noto Sans Ethiopic", sans-serif';

  ctx.font = headerFont;
  const wHeader = ctx.measureText(lines.headerLine).width;
  ctx.font = refFont;
  const wRef = ctx.measureText(lines.referenceLine).width;
  ctx.font = statusFont;
  const wStatus = ctx.measureText(lines.statusLine).width;

  const textColW = Math.min(182, Math.max(122, Math.ceil(Math.max(wHeader, wRef, wStatus) + 4)));
  const badgeW = padLeft + sealSize + dividerGap + dividerW + textGap + textColW + padRight;

  const centerX = rightX - badgeW / 2;
  const centerY = bottomY - badgeH / 2;
  const x = -badgeW / 2;
  const y = -badgeH / 2;

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((-2.4 * Math.PI) / 180);

  // Subtle ambient shadow for crisp stamped lift against white background
  ctx.shadowColor = 'rgba(15, 118, 110, 0.12)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  drawRoundedRectPath(ctx, x, y, badgeW, badgeH, 8);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Crisp deep-teal rounded stamp border
  ctx.strokeStyle = '#0F766E';
  ctx.lineWidth = 1.75;
  ctx.stroke();

  let textStartX = x + padLeft;
  if (sealImg) {
    const sealX = x + padLeft;
    const sealY = y + (badgeH - sealSize) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sealImg, sealX, sealY, sealSize, sealSize);

    const dividerX = sealX + sealSize + dividerGap;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(dividerX, y + 9, 1, badgeH - 18);
    textStartX = dividerX + dividerW + textGap;
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Line 1: KAFFALAMEERA · PAID
  ctx.fillStyle = '#0F766E';
  ctx.font = headerFont;
  ctx.fillText(lines.headerLine, textStartX, y + 20.5, textColW);

  // Line 2: REC: ALF-REC-2019-XXXX
  ctx.fillStyle = '#0F172A';
  ctx.font = refFont;
  ctx.fillText(lines.referenceLine, textStartX, y + 34.5, textColW);

  // Line 3: 1,200 ETB · VERIFIED
  ctx.fillStyle = '#475569';
  ctx.font = statusFont;
  ctx.fillText(lines.statusLine, textStartX, y + 46.5, textColW);

  ctx.restore();
}

export async function generateNotificationIdCardPngBlob(params: {
  notification: AppNotification;
  member?: Member;
  center: CenterSetting;
  lang?: Language;
}): Promise<{ blob: Blob; fileName: string }> {
  const { notification, member, center, lang = 'om' } = params;
  const t = TRANSLATIONS[lang];
  const centerName = center.centerName || t.centerDefaultName;
  const paidStampFill = extractPaymentStampDataFromNotification(notification);
  const isPaidNotice = Boolean(paidStampFill);

  // Render at crisp 2x resolution while scaling pHYs density so physical size remains strictly CR80 (85.67 x 54.00 mm)
  const renderScale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = ID_CARD_PNG_WIDTH * renderScale;
  canvas.height = ID_CARD_PNG_HEIGHT * renderScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to create PNG drawing context.');
  }
  ctx.scale(renderScale, renderScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const [logoImg, officialSealDataUrl] = await Promise.all([
    loadImage(LOGO_PATH),
    getAlFurqaanStampDataUrl({ opacity: isPaidNotice ? 0.98 : 0.9, size: 520 }),
  ]);
  const officialSealImg = officialSealDataUrl ? await loadImage(officialSealDataUrl) : null;

  // Outer crisp white ID-card background + Deep Navy outer border + inner Gold trim
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, ID_CARD_PNG_WIDTH, ID_CARD_PNG_HEIGHT);

  // Deep Navy Header Banner (56px)
  const headerH = 56;
  ctx.fillStyle = '#0B1F3A';
  ctx.fillRect(0, 0, ID_CARD_PNG_WIDTH, headerH);

  // Gold hairline accent directly below header
  ctx.fillStyle = '#C6A15B';
  ctx.fillRect(0, headerH, ID_CARD_PNG_WIDTH, 2.5);

  // Subtle decorative Islamic corner border accent on right header
  ctx.fillStyle = '#1E3A8A';
  ctx.fillRect(ID_CARD_PNG_WIDTH - 108, 0, 108, headerH);

  // Circular Logo
  let textStartX = 16;
  if (logoImg) {
    const logoSize = 36;
    const logoX = 14;
    const logoY = 10;
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
    ctx.restore();

    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(logoX + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.stroke();
    textStartX = logoX + logoSize + 10;
  }

  // Organization Header Text
  ctx.fillStyle = '#D4AF37';
  ctx.font = '700 12.5px "Inter", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(centerName, textStartX, 25, ID_CARD_PNG_WIDTH - textStartX - 118);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 10px "Inter", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(
    lang === 'om' ? 'Chiro, Baha Oromiyaa · Beeksisa Miseensaa' : 'Official Member Notification',
    textStartX,
    42,
    ID_CARD_PNG_WIDTH - textStartX - 118
  );

  // Right Header Tag: BEEKSISA / NOTICE (structured block)
  ctx.fillStyle = '#F3DF9E';
  ctx.font = '700 11px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isPaidNotice
      ? lang === 'om'
        ? 'KAFFALAME'
        : 'PAID'
      : lang === 'om'
      ? 'BEEKSISA'
      : 'NOTICE',
    ID_CARD_PNG_WIDTH - 54,
    25
  );
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 9.5px "JetBrains Mono", monospace';
  ctx.fillText(notification.channel.toUpperCase(), ID_CARD_PNG_WIDTH - 54, 41);
  ctx.textAlign = 'left';

  // Recipient & Member ID Info Strip
  const metaY = headerH + 2.5;
  const metaH = 42;
  ctx.fillStyle = '#F4F6F9';
  ctx.fillRect(0, metaY, ID_CARD_PNG_WIDTH, metaH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, metaY + metaH);
  ctx.lineTo(ID_CARD_PNG_WIDTH, metaY + metaH);
  ctx.stroke();

  const recipientName =
    member?.fullName ||
    notification.recipientName ||
    notification.recipientMemberId ||
    (lang === 'om' ? 'Miseensa Kabajamaa' : 'Valued Member');
  const memberCode = member?.memberId || notification.recipientMemberId || '';

  ctx.fillStyle = '#0B1F3A';
  ctx.font = '700 12.5px "Inter", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(recipientName, 16, metaY + 17, 320);

  if (memberCode) {
    ctx.fillStyle = '#1E3A8A';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`ID: ${memberCode}`, 16, metaY + 33);
  } else if (member?.phoneNumber) {
    ctx.fillStyle = '#475569';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText(member.phoneNumber, 16, metaY + 33);
  }

  // Right Side of Meta Strip: Date / Period & Phone
  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  const periodLabel =
    notification.ethiopianMonth && notification.ethiopianYear
      ? `${notification.ethiopianMonth} ${notification.ethiopianYear} E.C.`
      : notification.createdAt
      ? notification.createdAt.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  ctx.fillText(periodLabel, ID_CARD_PNG_WIDTH - 16, metaY + 17);
  if (member?.phoneNumber) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillText(member.phoneNumber, ID_CARD_PNG_WIDTH - 16, metaY + 33);
  }
  ctx.textAlign = 'left';

  // Notification Title & Message Body
  const bodyTop = metaY + metaH + 14;
  ctx.fillStyle = '#1E3A8A';
  ctx.font = '700 13px "Inter", "Noto Sans Ethiopic", sans-serif';
  ctx.fillText(notification.title || 'Beeksisa', 16, bodyTop + 8, ID_CARD_PNG_WIDTH - 32);

  // Subtle gold short underline under title
  ctx.fillStyle = '#C6A15B';
  ctx.fillRect(16, bodyTop + 14, 52, 2);

  // Footer Band (32px) — compute early so the paid stamp aligns cleanly above it
  const footerH = 32;
  const footerY = ID_CARD_PNG_HEIGHT - footerH;

  // Message Paragraph:
  // - Paid notices wrap naturally full-width in the upper area with emerald-highlighted month names,
  //   leaving the entire bottom-right completely clear for the unified teal PAID badge stamp.
  // - Non-paid notices reserve a clean right gutter for the circular official center seal.
  const bodyTextX = 16;
  const bodyTextMaxW = isPaidNotice
    ? ID_CARD_PNG_WIDTH - 32
    : officialSealImg
    ? ID_CARD_PNG_WIDTH - 144
    : ID_CARD_PNG_WIDTH - 32;
  const baseBodyFont = isPaidNotice
    ? '500 11.2px "Inter", "Noto Sans Ethiopic", sans-serif'
    : '500 11px "Inter", "Noto Sans Ethiopic", sans-serif';
  const monthHighlightFont = isPaidNotice
    ? '700 11.2px "Inter", "Noto Sans Ethiopic", sans-serif'
    : '700 11px "Inter", "Noto Sans Ethiopic", sans-serif';
  ctx.font = baseBodyFont;
  const maxLines = isPaidNotice ? 4 : 6;
  const lines = wrapLines(ctx, notification.message || '', bodyTextMaxW, maxLines);
  const lineH = isPaidNotice ? (lines.length >= 4 ? 17 : 18) : 16.5;
  lines.forEach((line, idx) => {
    const lineY = bodyTop + 34 + idx * lineH;
    if (isPaidNotice) {
      drawStyledLineWithMonthColor(
        ctx,
        line,
        bodyTextX,
        lineY,
        baseBodyFont,
        '#1E293B',
        monthHighlightFont,
        PAID_MONTH_COLOR
      );
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.font = baseBodyFont;
      ctx.fillText(line, bodyTextX, lineY);
    }
  });

  // Official stamp in bottom-right corner:
  // - Paid notices: unified tilted teal-bordered rounded KAFFALAMEERA · PAID badge with circular seal
  // - All other notices: transparent circular Al-Furqaan official center seal
  if (isPaidNotice && paidStampFill) {
    const badgeLines = buildPaidStampBadgeLines({
      paidStampFill,
      memberCode,
      periodLabel,
    });
    drawPaidVerificationBadgeStamp(ctx, {
      rightX: ID_CARD_PNG_WIDTH - 16,
      bottomY: footerY - 12,
      lines: badgeLines,
      sealImg: officialSealImg,
    });
  } else if (officialSealImg) {
    const sealSize = 104;
    const sealX = ID_CARD_PNG_WIDTH - 14 - sealSize;
    const sealY = footerY - 10 - sealSize;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(officialSealImg, sealX, sealY, sealSize, sealSize);
    ctx.restore();
  }

  ctx.fillStyle = '#C6A15B';
  ctx.fillRect(0, footerY - 2, ID_CARD_PNG_WIDTH, 2);

  ctx.fillStyle = '#0B1F3A';
  ctx.fillRect(0, footerY, ID_CARD_PNG_WIDTH, footerH);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 10px "Inter", sans-serif';
  const phoneLabel = center.phone ? `Tel: ${center.phone}` : 'Markazul-Furqaan';
  ctx.fillText(phoneLabel, 16, footerY + 20, 260);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#F3DF9E';
  ctx.font = '700 10px "Inter", sans-serif';
  ctx.fillText('Jazaakumullaahu Khayran', ID_CARD_PNG_WIDTH - 16, footerY + 20);
  ctx.textAlign = 'left';

  // Crisp outer card frame border
  ctx.strokeStyle = '#0B1F3A';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, ID_CARD_PNG_WIDTH - 2, ID_CARD_PNG_HEIGHT - 2);

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG export failed'))),
      'image/png'
    );
  });

  const buffer = new Uint8Array(await rawBlob.arrayBuffer());
  const withPhysicalSize = injectPngPhysicalDimensions(
    buffer,
    ID_CARD_PX_PER_METER * renderScale,
    ID_CARD_PX_PER_METER * renderScale
  );
  const exactArrayBuffer = withPhysicalSize.buffer.slice(
    withPhysicalSize.byteOffset,
    withPhysicalSize.byteOffset + withPhysicalSize.byteLength
  ) as ArrayBuffer;
  const finalBlob = new Blob([exactArrayBuffer], { type: 'image/png' });

  const slug = (memberCode || 'Al-Furqaan').replace(/[^a-zA-Z0-9_-]/g, '-');
  const fileName = `Beeksisa-${slug}-ID-Card.png`;
  return { blob: finalBlob, fileName };
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadNotificationIdCardPng(params: {
  notification: AppNotification;
  member?: Member;
  center: CenterSetting;
  lang?: Language;
}): Promise<string> {
  const { blob, fileName } = await generateNotificationIdCardPngBlob(params);
  triggerBlobDownload(blob, fileName);
  return fileName;
}

export async function shareOrDownloadNotificationIdCardPng(params: {
  notification: AppNotification;
  member?: Member;
  center: CenterSetting;
  lang?: Language;
}): Promise<{ sharedNatively: boolean; fileName: string }> {
  const { blob, fileName } = await generateNotificationIdCardPngBlob(params);
  const file = new File([blob], fileName, { type: 'image/png' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: params.notification.title,
        text: params.notification.message,
        files: [file],
      });
      return { sharedNatively: true, fileName };
    } catch {
      // User dismissed or share unavailable; fall back to downloading ID-sized PNG
    }
  }

  triggerBlobDownload(blob, fileName);
  return { sharedNatively: false, fileName };
}

export interface ChannelPngShareResult {
  sharedNatively: boolean;
  fileName: string;
  fallbackUrl: string;
  channel: 'whatsapp' | 'telegram';
}

/**
 * Generates an ID-sized Beeksisaa PNG card and sends it natively via Web Share (where file
 * attachments are supported), or downloads the PNG + copies caption text and returns a direct
 * channel link so the user can attach and send cleanly in WhatsApp or Telegram without window.open.
 */
export async function prepareChannelPngShare(params: {
  channel: 'whatsapp' | 'telegram';
  notification: AppNotification;
  member?: Member;
  center: CenterSetting;
  lang?: Language;
  whatsappUrl: string;
  telegramUrl: string;
}): Promise<ChannelPngShareResult> {
  const { channel, notification, member, center, lang = 'om', whatsappUrl, telegramUrl } = params;
  const fallbackUrl = channel === 'whatsapp' ? whatsappUrl : telegramUrl;
  const { blob, fileName } = await generateNotificationIdCardPngBlob({
    notification,
    member,
    center,
    lang,
  });

  const file = new File([blob], fileName, { type: 'image/png' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: notification.title,
        text: notification.message,
        files: [file],
      });
      return { sharedNatively: true, fileName, fallbackUrl, channel };
    } catch {
      // Fall through to PNG download + direct channel open button
    }
  }

  triggerBlobDownload(blob, fileName);
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(notification.message);
    } catch {
      // Clipboard write optional
    }
  }

  return { sharedNatively: false, fileName, fallbackUrl, channel };
}
