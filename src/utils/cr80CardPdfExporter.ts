import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  CenterSetting,
  Contribution,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';
import { MemberSummaryReportRow } from './pdfGenerator';
import {
  MEMBER_ID_CARD_HEIGHT,
  MEMBER_ID_CARD_PDF_HEIGHT_MM,
  MEMBER_ID_CARD_PDF_WIDTH_MM,
  MEMBER_ID_CARD_WIDTH,
  MonthCardVisualStatus,
  evaluateMemberYearMonthCards,
  renderMemberIdCardReportCanvas,
} from './memberIdReportExporter';
import {
  buildMemberVerificationPayload,
  buildMemberVerificationUrl,
} from './memberVerification';
import { getAlFurqaanStampDataUrl } from './stampGenerator';

export type Cr80PdfLayout =
  | 'cr80_exact_front'
  | 'cr80_exact_duplex'
  | 'a4_front_back_proof'
  | 'a4_folded_wallet_pass'
  | 'a4_grid_4up_large'
  | 'a4_member_certificate_card'
  | 'a4_batch_grid';

export interface Cr80PdfExportOptions {
  rows: MemberSummaryReportRow[];
  contributions: Contribution[];
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  lang?: Language;
  layout: Cr80PdfLayout;
  includeCropMarks?: boolean;
  includePrintHeader?: boolean;
  includeBackSide?: boolean;
  issuedDateIso?: string;
  onProgress?: (current: number, total: number, label: string) => void;
}

export interface Cr80LayoutMeta {
  id: Cr80PdfLayout;
  pageSizeLabel: string;
  paperWidthMm: number;
  paperHeightMm: number;
  cardsPerPage: number;
  supportsCropMarks: boolean;
  supportsPrintHeader: boolean;
  supportsBackToggle: boolean;
  alwaysIncludesBack: boolean;
}

export interface Cr80GridSlot {
  col: number;
  row: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export const A4_PORTRAIT_WIDTH_MM = 210;
export const A4_PORTRAIT_HEIGHT_MM = 297;
export const CR80_GRID_COLS = 2;
export const CR80_GRID_ROWS = 4;
export const CR80_GRID_CAPACITY = CR80_GRID_COLS * CR80_GRID_ROWS;
export const CR80_GRID_GAP_X_MM = 11;
export const CR80_GRID_GAP_Y_MM = 9;
export const CR80_GRID_TOP_WITH_HEADER_MM = 32;
export const CR80_GRID_TOP_NO_HEADER_MM = 21;

const LOGICAL_CARD_WIDTH = 1028;
const LOGICAL_CARD_HEIGHT = 648;
const CARD_RENDER_SCALE = MEMBER_ID_CARD_WIDTH / LOGICAL_CARD_WIDTH;

export function getCr80LayoutMeta(layout: Cr80PdfLayout): Cr80LayoutMeta {
  switch (layout) {
    case 'cr80_exact_front':
      return {
        id: 'cr80_exact_front',
        pageSizeLabel: '85.67 × 54.00 mm (1:1 CR80)',
        paperWidthMm: MEMBER_ID_CARD_PDF_WIDTH_MM,
        paperHeightMm: MEMBER_ID_CARD_PDF_HEIGHT_MM,
        cardsPerPage: 1,
        supportsCropMarks: false,
        supportsPrintHeader: false,
        supportsBackToggle: false,
        alwaysIncludesBack: false,
      };
    case 'cr80_exact_duplex':
      return {
        id: 'cr80_exact_duplex',
        pageSizeLabel: '85.67 × 54.00 mm (2 pages / card)',
        paperWidthMm: MEMBER_ID_CARD_PDF_WIDTH_MM,
        paperHeightMm: MEMBER_ID_CARD_PDF_HEIGHT_MM,
        cardsPerPage: 1,
        supportsCropMarks: false,
        supportsPrintHeader: false,
        supportsBackToggle: false,
        alwaysIncludesBack: true,
      };
    case 'a4_front_back_proof':
      return {
        id: 'a4_front_back_proof',
        pageSizeLabel: 'A4 Portrait · 210 × 297 mm',
        paperWidthMm: A4_PORTRAIT_WIDTH_MM,
        paperHeightMm: A4_PORTRAIT_HEIGHT_MM,
        cardsPerPage: 1,
        supportsCropMarks: true,
        supportsPrintHeader: true,
        supportsBackToggle: false,
        alwaysIncludesBack: true,
      };
    case 'a4_folded_wallet_pass':
      return {
        id: 'a4_folded_wallet_pass',
        pageSizeLabel: 'A4 Portrait · Side-by-Side 1:1 Folded Badge',
        paperWidthMm: A4_PORTRAIT_WIDTH_MM,
        paperHeightMm: A4_PORTRAIT_HEIGHT_MM,
        cardsPerPage: 2,
        supportsCropMarks: true,
        supportsPrintHeader: true,
        supportsBackToggle: false,
        alwaysIncludesBack: true,
      };
    case 'a4_grid_4up_large':
      return {
        id: 'a4_grid_4up_large',
        pageSizeLabel: 'A4 Portrait · 210 × 297 mm (4-up Large)',
        paperWidthMm: A4_PORTRAIT_WIDTH_MM,
        paperHeightMm: A4_PORTRAIT_HEIGHT_MM,
        cardsPerPage: 4,
        supportsCropMarks: true,
        supportsPrintHeader: true,
        supportsBackToggle: true,
        alwaysIncludesBack: false,
      };
    case 'a4_member_certificate_card':
      return {
        id: 'a4_member_certificate_card',
        pageSizeLabel: 'A4 Portrait · Summary Ledger + CR80 Card',
        paperWidthMm: A4_PORTRAIT_WIDTH_MM,
        paperHeightMm: A4_PORTRAIT_HEIGHT_MM,
        cardsPerPage: 1,
        supportsCropMarks: true,
        supportsPrintHeader: true,
        supportsBackToggle: false,
        alwaysIncludesBack: true,
      };
    case 'a4_batch_grid':
      return {
        id: 'a4_batch_grid',
        pageSizeLabel: 'A4 Portrait · 210 × 297 mm (8-up)',
        paperWidthMm: A4_PORTRAIT_WIDTH_MM,
        paperHeightMm: A4_PORTRAIT_HEIGHT_MM,
        cardsPerPage: CR80_GRID_CAPACITY,
        supportsCropMarks: true,
        supportsPrintHeader: true,
        supportsBackToggle: true,
        alwaysIncludesBack: false,
      };
  }
}

export function computeA4Cr80GridSlots(params?: {
  includePrintHeader?: boolean;
  mirrorHorizontal?: boolean;
}): Cr80GridSlot[] {
  const includeHeader = params?.includePrintHeader ?? true;
  const mirrorHorizontal = params?.mirrorHorizontal ?? false;

  const totalGridW =
    CR80_GRID_COLS * MEMBER_ID_CARD_PDF_WIDTH_MM +
    (CR80_GRID_COLS - 1) * CR80_GRID_GAP_X_MM;
  const startX = (A4_PORTRAIT_WIDTH_MM - totalGridW) / 2;
  const startY = includeHeader
    ? CR80_GRID_TOP_WITH_HEADER_MM
    : CR80_GRID_TOP_NO_HEADER_MM;

  const slots: Cr80GridSlot[] = [];
  for (let row = 0; row < CR80_GRID_ROWS; row += 1) {
    for (let col = 0; col < CR80_GRID_COLS; col += 1) {
      const physicalCol = mirrorHorizontal ? CR80_GRID_COLS - 1 - col : col;
      slots.push({
        col: physicalCol,
        row,
        xMm: startX + physicalCol * (MEMBER_ID_CARD_PDF_WIDTH_MM + CR80_GRID_GAP_X_MM),
        yMm: startY + row * (MEMBER_ID_CARD_PDF_HEIGHT_MM + CR80_GRID_GAP_Y_MM),
        widthMm: MEMBER_ID_CARD_PDF_WIDTH_MM,
        heightMm: MEMBER_ID_CARD_PDF_HEIGHT_MM,
      });
    }
  }
  return slots;
}

export const CR80_GRID_4UP_CAPACITY = 4;

/**
 * Computes 2×2 enlarged card slots on A4 portrait (1.06× CR80 scale = 90.81 × 57.24 mm)
 * ideal for desk reference sheets, office binders, and high-visibility laminated passes.
 */
export function computeA4Grid4UpSlots(params?: {
  includePrintHeader?: boolean;
  mirrorHorizontal?: boolean;
}): Cr80GridSlot[] {
  const includeHeader = params?.includePrintHeader ?? true;
  const mirrorHorizontal = params?.mirrorHorizontal ?? false;
  const scale = 1.06;
  const cardW = MEMBER_ID_CARD_PDF_WIDTH_MM * scale;
  const cardH = MEMBER_ID_CARD_PDF_HEIGHT_MM * scale;
  const gapX = 10;
  const gapY = 18;
  const totalW = cardW * 2 + gapX;
  const startX = (A4_PORTRAIT_WIDTH_MM - totalW) / 2;
  const startY = includeHeader ? 46 : 34;

  const slots: Cr80GridSlot[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const physicalCol = mirrorHorizontal ? 1 - col : col;
      slots.push({
        col: physicalCol,
        row,
        xMm: startX + physicalCol * (cardW + gapX),
        yMm: startY + row * (cardH + gapY),
        widthMm: cardW,
        heightMm: cardH,
      });
    }
  }
  return slots;
}

export function buildCr80PdfFileName(params: {
  rows: MemberSummaryReportRow[];
  ethiopianYear: number;
  layout: Cr80PdfLayout;
}): string {
  const { rows, ethiopianYear, layout } = params;
  const slug =
    rows.length === 1
      ? rows[0].memberId.replace(/[^a-zA-Z0-9_-]/g, '-')
      : `Batch-${rows.length}`;
  const layoutTag =
    layout === 'cr80_exact_front'
      ? 'CR80-Front'
      : layout === 'cr80_exact_duplex'
        ? 'CR80-Duplex'
        : layout === 'a4_front_back_proof'
          ? 'CR80-A4-Proof'
          : layout === 'a4_folded_wallet_pass'
            ? 'CR80-Folded-Badge'
            : layout === 'a4_grid_4up_large'
              ? 'CR80-A4-4Up'
              : layout === 'a4_member_certificate_card'
                ? 'Member-Summary-Card'
                : 'CR80-A4-Sheet';
  return `Al-Furqaan-${layoutTag}-${slug}-${ethiopianYear}-EC.pdf`;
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

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawStatusDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  status: MonthCardVisualStatus
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (status === 'paid') {
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.42, cy + r * 0.05);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.36);
    ctx.lineTo(cx + r * 0.44, cy - r * 0.3);
    ctx.stroke();
  } else if (status === 'partial') {
    ctx.fillStyle = '#D97706';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 9px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', cx, cy + 0.5);
  } else if (status === 'unpaid_due') {
    ctx.fillStyle = '#DC2626';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.35, cy - r * 0.35);
    ctx.lineTo(cx + r * 0.35, cy + r * 0.35);
    ctx.moveTo(cx + r * 0.35, cy - r * 0.35);
    ctx.lineTo(cx - r * 0.35, cy + r * 0.35);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#DBEAFE';
    ctx.fill();
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

/**
 * Renders the reverse side of the CR80 digital member card (2056 × 1296 px)
 * showing contribution history synced with the official HAALA KAFFALTII JI'AA rule
 * (and marking all KAFFALAME rows as MIRKANAA’E / VERIFIED in the Mirkana column).
 */
export async function renderMemberCardBackCanvas(params: {
  row: MemberSummaryReportRow;
  contributions: Contribution[];
  center: CenterSetting;
  ethiopianYear: number;
  nowEth?: { month: string; year: number; day?: number; monthNumber?: number };
  lang?: Language;
  issuedDateIso?: string;
}): Promise<HTMLCanvasElement> {
  const {
    row,
    contributions,
    center,
    ethiopianYear,
    nowEth = getCurrentEthiopianDate(),
    lang = 'om',
    issuedDateIso,
  } = params;

  const canvas = document.createElement('canvas');
  canvas.width = MEMBER_ID_CARD_WIDTH;
  canvas.height = MEMBER_ID_CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.scale(CARD_RENDER_SCALE, CARD_RENDER_SCALE);
  const W = LOGICAL_CARD_WIDTH;
  const H = LOGICAL_CARD_HEIGHT;

  const centerName =
    center.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";
  const model = evaluateMemberYearMonthCards({ row, ethiopianYear, nowEth });

  const memberAllContributions = contributions
    .filter((c) => c.memberId === row.memberId && c.status !== 'voided')
    .sort((a, b) =>
      (b.paymentDate || b.createdAt || '').localeCompare(
        a.paymentDate || a.createdAt || ''
      )
    );
  const recentRows = memberAllContributions.slice(0, 7);

  const verificationPayload = buildMemberVerificationPayload({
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
  });

  const [qrImgSrc, stampSrc] = await Promise.all([
    QRCode.toDataURL(verificationUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
      color: { dark: '#071B3D', light: '#FFFFFF' },
    }).catch(() => ''),
    getAlFurqaanStampDataUrl({ opacity: 0.92 }).catch(() => null),
  ]);
  const [qrImg, stampImg] = await Promise.all([
    loadImageElement(qrImgSrc),
    stampSrc ? loadImageElement(stampSrc) : Promise.resolve(null),
  ]);

  // Card Base Frame
  roundedRectPath(ctx, 0, 0, W, H, 16);
  ctx.fillStyle = '#FAF7EC';
  ctx.fill();
  ctx.save();
  roundedRectPath(ctx, 0, 0, W, H, 16);
  ctx.clip();

  // Top Navy Header Banner
  const headerH = 74;
  const headerGrad = ctx.createLinearGradient(0, 0, W, 0);
  headerGrad.addColorStop(0, '#061738');
  headerGrad.addColorStop(0.5, '#0B285B');
  headerGrad.addColorStop(1, '#061738');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, W, headerH);

  // Header Gold Bottom Rule
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(0, headerH - 4, W, 4);

  // Header Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 18px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    lang === 'om'
      ? `SEENAA KAFFALTII MISEENSAA · ${ethiopianYear} E.C.`
      : `MEMBER CONTRIBUTION HISTORY · ${ethiopianYear} E.C.`,
    28,
    27
  );

  ctx.fillStyle = '#E7D5AC';
  ctx.font = '600 12.5px Inter, system-ui, sans-serif';
  ctx.fillText(
    truncateText(ctx, `${row.memberName} · ${row.memberId}`, W - 260),
    28,
    51
  );

  // Right Pill Badge in Header
  const badgeLabel =
    lang === 'om' ? 'RAGAA DUGDA KAARDII' : 'OFFICIAL REVERSE';
  ctx.font = '800 11px Inter, system-ui, sans-serif';
  const badgeW = Math.max(150, ctx.measureText(badgeLabel).width + 28);
  roundedRectPath(ctx, W - 26 - badgeW, 20, badgeW, 32, 16);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.2)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.75)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.textAlign = 'center';
  ctx.fillText(badgeLabel, W - 26 - badgeW / 2, 36.5);

  // 3 Summary Cards
  const padX = 28;
  const gap = 16;
  const pillY = headerH + 18;
  const pillH = 58;
  const pillW = (W - padX * 2 - gap * 2) / 3;

  const summaryItems = [
    {
      label: lang === 'om' ? 'Hirmaannaa Walii-galaa' : 'Total Contributed',
      value: formatETB(row.totalContributedETB),
      border: '#0A3161',
      valueColor: '#047857',
    },
    {
      label: lang === 'om' ? 'Baay’ina Nagahee' : 'Total Receipts',
      value: String(memberAllContributions.length),
      border: '#D4AF37',
      valueColor: '#071B3D',
    },
    {
      label: lang === 'om' ? 'Ji’oota Kaffalame' : 'Paid Months',
      value: `${model.paidMonthsCount} / 12`,
      border: '#059669',
      valueColor: '#047857',
    },
  ];

  summaryItems.forEach((item, idx) => {
    const x = padX + idx * (pillW + gap);
    roundedRectPath(ctx, x, pillY, pillW, pillH, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = item.border;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '700 11.5px Inter, system-ui, sans-serif';
    ctx.fillText(item.label, x + 16, pillY + 21);

    ctx.textAlign = 'left';
    ctx.fillStyle = item.valueColor;
    ctx.font = '900 19px Inter, system-ui, sans-serif';
    ctx.fillText(item.value, x + 16, pillY + 42);
  });

  // Table Card
  const tableX = padX;
  const tableY = pillY + pillH + 16;
  const tableW = W - padX * 2;
  const footerH = 74;
  const tableH = H - footerH - 18 - tableY;

  roundedRectPath(ctx, tableX, tableY, tableW, tableH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.save();
  roundedRectPath(ctx, tableX, tableY, tableW, tableH, 12);
  ctx.clip();

  // Table Title Bar (Emerald)
  const titleBarH = 34;
  const tbGrad = ctx.createLinearGradient(tableX, 0, tableX + tableW, 0);
  tbGrad.addColorStop(0, '#084A29');
  tbGrad.addColorStop(0.5, '#0B5E34');
  tbGrad.addColorStop(1, '#0F7643');
  ctx.fillStyle = tbGrad;
  ctx.fillRect(tableX, tableY, tableW, titleBarH);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 11.8px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    lang === 'om'
      ? 'TARREEFFAMA KAFFALTIIWWAN DHIYOO'
      : 'RECENT CONTRIBUTION TRANSACTIONS',
    tableX + 16,
    tableY + titleBarH / 2
  );

  ctx.fillStyle = '#FEF08A';
  ctx.font = '800 11px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right';
  const countLabel =
    memberAllContributions.length > 7
      ? `${lang === 'om' ? 'Agarsiifame' : 'Showing'} 7 / ${memberAllContributions.length}`
      : `${memberAllContributions.length} ${lang === 'om' ? 'galmee' : 'records'}`;
  ctx.fillText(countLabel, tableX + tableW - 16, tableY + titleBarH / 2);

  // Table Column Definitions
  const colHeaderY = tableY + titleBarH;
  const colHeaderH = 30;
  ctx.fillStyle = '#EBF3FA';
  ctx.fillRect(tableX, colHeaderY, tableW, colHeaderH);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(tableX, colHeaderY + colHeaderH - 1, tableW, 1);

  const cols = [
    { label: lang === 'om' ? 'GUYYAA (E.C.)' : 'DATE (E.C.)', x: tableX + 14, align: 'left' as const },
    { label: lang === 'om' ? 'JI’A FI BARA' : 'PERIOD', x: tableX + 148, align: 'left' as const },
    { label: lang === 'om' ? 'LAKK. NAGAHEE' : 'RECEIPT #', x: tableX + 296, align: 'left' as const },
    { label: lang === 'om' ? 'HAALA KAFFALTII JI’AA' : 'MONTHLY RULE STATUS', x: tableX + 498, align: 'left' as const },
    { label: lang === 'om' ? 'MIRKANA' : 'VERIFY', x: tableX + 754, align: 'center' as const },
    { label: lang === 'om' ? 'HANGA (ETB)' : 'AMOUNT', x: tableX + tableW - 14, align: 'right' as const },
  ];

  ctx.fillStyle = '#071B3D';
  ctx.font = '800 10px Inter, system-ui, sans-serif';
  cols.forEach((col) => {
    ctx.textAlign = col.align;
    ctx.fillText(col.label, col.x, colHeaderY + colHeaderH / 2 + 0.5);
  });

  // Table Rows
  const bodyStartY = colHeaderY + colHeaderH;
  const bodyAvailH = tableH - titleBarH - colHeaderH;
  if (recentRows.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '700 13.5px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      lang === 'om'
        ? 'Kaffaltiin galmaa’e hin jiru.'
        : 'No contribution receipts recorded yet.',
      tableX + tableW / 2,
      bodyStartY + bodyAvailH / 2
    );
  } else {
    const rowH = Math.min(46, Math.max(36, bodyAvailH / 7));
    recentRows.forEach((c, idx) => {
      const ry = bodyStartY + idx * rowH;
      ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      ctx.fillRect(tableX, ry, tableW, rowH);
      if (idx < recentRows.length - 1) {
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(tableX, ry + rowH - 1, tableW, 1);
      }

      const matchedCell =
        c.ethiopianYear === ethiopianYear
          ? model.monthCells.find((mc) => mc.month === c.ethiopianMonth)
          : undefined;
      const ruleStatus: MonthCardVisualStatus = matchedCell
        ? matchedCell.status
        : c.amountETB > 0 && row.monthlyPledgeETB > 0 && c.amountETB < row.monthlyPledgeETB
          ? 'partial'
          : 'paid';
      const ruleText = matchedCell
        ? matchedCell.oromoStatusText
        : ruleStatus === 'partial'
          ? 'GAR-TOKKOO'
          : 'KAFFALAME';
      const isKaffalame =
        ruleStatus === 'paid' || ruleText.toUpperCase().includes('KAFFALAME');
      const isMirkanaVerified = c.status === 'verified' || isKaffalame;

      const midY = ry + rowH / 2 + 0.5;

      // Date (E.C.)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#334155';
      ctx.font = '600 11.2px Inter, system-ui, sans-serif';
      ctx.fillText(
        formatEthiopianDate(c.paymentDate || c.createdAt || ''),
        tableX + 14,
        midY
      );

      // Period
      ctx.fillStyle = '#071B3D';
      ctx.font = '800 11.5px Inter, system-ui, sans-serif';
      ctx.fillText(
        truncateText(ctx, `${c.ethiopianMonth} ${c.ethiopianYear}`, 138),
        tableX + 148,
        midY
      );

      // Receipt #
      ctx.fillStyle = '#475569';
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, c.receiptNumber || '—', 190), tableX + 296, midY);

      // Monthly Rule Status
      drawStatusDot(ctx, tableX + 505, midY, 6.5, ruleStatus);
      ctx.fillStyle =
        ruleStatus === 'paid'
          ? '#065F46'
          : ruleStatus === 'partial'
            ? '#92400E'
            : ruleStatus === 'unpaid_due'
              ? '#9F1239'
              : '#1E3A8A';
      ctx.font = '800 10.6px Inter, system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, ruleText, 165), tableX + 518, midY);

      // Mirkana Pill
      const pillText = isMirkanaVerified
        ? lang === 'om'
          ? 'MIRKANAA’E'
          : 'VERIFIED'
        : lang === 'om'
          ? 'EEGAA JIRA'
          : 'PENDING';
      const pW = 92;
      const pH = 20;
      const pX = tableX + 754 - pW / 2;
      const pY = midY - pH / 2;
      roundedRectPath(ctx, pX, pY, pW, pH, 10);
      ctx.fillStyle = isMirkanaVerified ? '#D1FAE5' : '#FEF3C7';
      ctx.fill();
      ctx.strokeStyle = isMirkanaVerified ? '#6EE7B7' : '#FCD34D';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = isMirkanaVerified ? '#065F46' : '#92400E';
      ctx.font = '800 9.4px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pillText, tableX + 754, midY + 0.3);

      // Amount
      ctx.textAlign = 'right';
      ctx.fillStyle = '#065F46';
      ctx.font = '900 11.6px Inter, system-ui, sans-serif';
      ctx.fillText(formatETB(c.amountETB), tableX + tableW - 14, midY);
    });
  }

  // Translucent Official Red Stamp Watermark on verified/paid cards
  const hasVerifiedOrPaid =
    memberAllContributions.some((c) => c.status === 'verified') ||
    model.paidMonthsCount > 0;
  if (stampImg && hasVerifiedOrPaid) {
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.translate(tableX + tableW - 110, tableY + tableH - 64);
    ctx.rotate(-0.18);
    ctx.drawImage(stampImg, -54, -54, 108, 108);
    ctx.restore();
  }

  ctx.restore();

  // Table Outer Border
  roundedRectPath(ctx, tableX, tableY, tableW, tableH, 12);
  ctx.strokeStyle = '#071B3D';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Reverse Footer Banner
  const footerY = H - footerH;
  const footGrad = ctx.createLinearGradient(0, footerY, W, footerY);
  footGrad.addColorStop(0, '#061738');
  footGrad.addColorStop(0.5, '#0B285B');
  footGrad.addColorStop(1, '#061738');
  ctx.fillStyle = footGrad;
  ctx.fillRect(0, footerY, W, footerH);
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(0, footerY, W, 4);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FACC15';
  ctx.font = '800 12px Inter, system-ui, sans-serif';
  ctx.fillText(
    truncateText(ctx, `${centerName} · Chiro, Baha Oromiyaa`, W - 260),
    28,
    footerY + 29
  );
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 10.6px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Integrity Digest: ${verificationPayload.checksum} · ${center.phone || '+251991272425 / +251935097339'}`,
    28,
    footerY + 50
  );

  // Embedded Footer Verification QR Box
  if (qrImg) {
    const qrBoxW = 148;
    const qrBoxH = 52;
    const qrBoxX = W - 26 - qrBoxW;
    const qrBoxY = footerY + 13;
    roundedRectPath(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.drawImage(qrImg, qrBoxX + 6, qrBoxY + 4, 44, 44);
    ctx.fillStyle = '#071B3D';
    ctx.font = '800 9.6px Inter, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SCAN QR', qrBoxX + 56, qrBoxY + 21);
    ctx.fillStyle = '#475569';
    ctx.font = '700 8.8px Inter, system-ui, sans-serif';
    ctx.fillText(lang === 'om' ? 'MIRKANEESSI' : 'TO VERIFY', qrBoxX + 56, qrBoxY + 35);
  }

  ctx.restore();

  // Outer Card Border & Gold Accent Frame
  roundedRectPath(ctx, 1.25, 1.25, W - 2.5, H - 2.5, 16);
  ctx.strokeStyle = '#071B3D';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  roundedRectPath(ctx, 5, 5, W - 10, H - 10, 12);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();

  return canvas;
}

function drawCropMarks(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  gapMm = 1.6,
  lenMm = 4.2
) {
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.2);

  // Top-left
  doc.line(x - gapMm - lenMm, y, x - gapMm, y);
  doc.line(x, y - gapMm - lenMm, x, y - gapMm);
  // Top-right
  doc.line(x + w + gapMm, y, x + w + gapMm + lenMm, y);
  doc.line(x + w, y - gapMm - lenMm, x + w, y - gapMm);
  // Bottom-left
  doc.line(x - gapMm - lenMm, y + h, x - gapMm, y + h);
  doc.line(x, y + h + gapMm, x, y + h + gapMm + lenMm);
  // Bottom-right
  doc.line(x + w + gapMm, y + h, x + w + gapMm + lenMm, y + h);
  doc.line(x + w, y + h + gapMm, x + w, y + h + gapMm + lenMm);

  // Hairline CR80 corner guide box
  doc.setDrawColor(180, 190, 204);
  doc.setLineWidth(0.12);
  doc.roundedRect(x, y, w, h, 3.18, 3.18, 'S');
}

function drawA4SheetHeaderFooter(params: {
  doc: jsPDF;
  center: CenterSetting;
  title: string;
  subtitle: string;
  pageNumber: number;
  totalPages: number;
  printedDateLabel: string;
  lang: Language;
}) {
  const { doc, center, title, subtitle, pageNumber, totalPages, printedDateLabel, lang } = params;
  const centerName = center.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";

  // Top midnight navy accent bar
  doc.setFillColor(7, 27, 61);
  doc.rect(12, 10, A4_PORTRAIT_WIDTH_MM - 24, 15.5, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(12, 24.4, A4_PORTRAIT_WIDTH_MM - 24, 1.1, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(title, 16.5, 16.6);

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(subtitle, 16.5, 21.5);

  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(
    `${printedDateLabel}`,
    A4_PORTRAIT_WIDTH_MM - 16.5,
    16.6,
    { align: 'right' }
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(
    `CR80 · 85.67 × 54.00 mm (1:1 Scale)`,
    A4_PORTRAIT_WIDTH_MM - 16.5,
    21.5,
    { align: 'right' }
  );

  // Footer
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(12, A4_PORTRAIT_HEIGHT_MM - 13, A4_PORTRAIT_WIDTH_MM - 12, A4_PORTRAIT_HEIGHT_MM - 13);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(
    `${centerName} · ${lang === 'om' ? 'Maxxansa 100% (Actual Size) filadhu.' : 'Print at 100% / Actual Size for exact CR80 dimensions.'}`,
    12,
    A4_PORTRAIT_HEIGHT_MM - 8.8
  );
  doc.text(
    `${lang === 'om' ? 'Fuula' : 'Page'} ${pageNumber} / ${totalPages}`,
    A4_PORTRAIT_WIDTH_MM - 12,
    A4_PORTRAIT_HEIGHT_MM - 8.8,
    { align: 'right' }
  );
}

/**
 * Dedicated CR80 digital member card PDF exporter supporting exact PVC sizes,
 * double-sided duplex cards, A4 front+back proof sheets with crop marks and
 * verification metadata, and 8-up A4 cut-ready batch sheets.
 */
export async function exportCr80MemberCardPdf(
  options: Cr80PdfExportOptions
): Promise<string> {
  const {
    rows,
    contributions,
    center,
    ethiopianYear,
    nowEth = getCurrentEthiopianDate(),
    lang = 'om',
    layout,
    includeCropMarks = true,
    includePrintHeader = true,
    includeBackSide = false,
    issuedDateIso,
    onProgress,
  } = options;

  if (rows.length === 0) return '';

  const printedDateLabel = `${String(nowEth.day ?? 1).padStart(2, '0')} ${nowEth.month} ${nowEth.year} E.C.`;
  const centerName = center.centerName || "Giddu-gala Hifzii Qur'aanaa Al-Furqaan";

  let doc: jsPDF;

  if (layout === 'cr80_exact_front' || layout === 'cr80_exact_duplex') {
    const withBack = layout === 'cr80_exact_duplex';
    doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM],
      compress: true,
    });

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      onProgress?.(i + 1, rows.length, row.memberName);
      if (i > 0) {
        doc.addPage([MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM], 'landscape');
      }
      const frontCanvas = await renderMemberIdCardReportCanvas({
        row,
        center,
        ethiopianYear,
        nowEth,
        lang,
      });
      doc.addImage(
        frontCanvas.toDataURL('image/png'),
        'PNG',
        0,
        0,
        MEMBER_ID_CARD_PDF_WIDTH_MM,
        MEMBER_ID_CARD_PDF_HEIGHT_MM,
        undefined,
        'FAST'
      );

      if (withBack) {
        doc.addPage([MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM], 'landscape');
        const backCanvas = await renderMemberCardBackCanvas({
          row,
          contributions,
          center,
          ethiopianYear,
          nowEth,
          lang,
          issuedDateIso,
        });
        doc.addImage(
          backCanvas.toDataURL('image/png'),
          'PNG',
          0,
          0,
          MEMBER_ID_CARD_PDF_WIDTH_MM,
          MEMBER_ID_CARD_PDF_HEIGHT_MM,
          undefined,
          'FAST'
        );
      }
    }
  } else if (layout === 'a4_front_back_proof') {
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const stampDataUrl = await getAlFurqaanStampDataUrl({ opacity: 0.84 }).catch(() => null);
    const cardScaleFactor = 1.62; // Crisp enlarged print proof (138.79 x 87.48 mm) while preserving CR80 aspect
    const proofCardW = MEMBER_ID_CARD_PDF_WIDTH_MM * cardScaleFactor;
    const proofCardH = MEMBER_ID_CARD_PDF_HEIGHT_MM * cardScaleFactor;
    const proofX = (A4_PORTRAIT_WIDTH_MM - proofCardW) / 2;

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      onProgress?.(i + 1, rows.length, row.memberName);
      if (i > 0) doc.addPage('a4', 'portrait');

      const [frontCanvas, backCanvas] = await Promise.all([
        renderMemberIdCardReportCanvas({
          row,
          center,
          ethiopianYear,
          nowEth,
          lang,
        }),
        renderMemberCardBackCanvas({
          row,
          contributions,
          center,
          ethiopianYear,
          nowEth,
          lang,
          issuedDateIso,
        }),
      ]);

      const model = evaluateMemberYearMonthCards({ row, ethiopianYear, nowEth });
      const verificationPayload = buildMemberVerificationPayload({
        row,
        center,
        ethiopianYear,
        nowEth,
        issuedDateIso,
      });

      if (includePrintHeader) {
        drawA4SheetHeaderFooter({
          doc,
          center,
          title: lang === 'om' ? 'KAARDII MISEENSAA CR80 — RAGAA MAXXANSAA' : 'CR80 MEMBER ID CARD — PRINT PROOF',
          subtitle: `${centerName} · ${ethiopianYear} E.C.`,
          pageNumber: i + 1,
          totalPages: rows.length,
          printedDateLabel,
          lang,
        });
      }

      // Member Metadata Strip
      const metaY = includePrintHeader ? 31 : 16;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(18, metaY, A4_PORTRAIT_WIDTH_MM - 36, 17.5, 2, 2, 'FD');

      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(`${row.memberName} (${row.memberId})`, 22.5, metaY + 6.5);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.text(
        `${lang === 'om' ? 'Bilbila' : 'Phone'}: ${model.phoneLabel}  ·  ${lang === 'om' ? 'Waadaa Ji’aa' : 'Monthly Pledge'}: ${formatETB(row.monthlyPledgeETB)}  ·  ${lang === 'om' ? 'Kaffalame' : 'Paid'}: ${model.paidMonthsCount}/12 (${model.progressPct.toFixed(1)}%)`,
        22.5,
        metaY + 12.6
      );

      doc.setTextColor(4, 120, 87);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(
        `${lang === 'om' ? 'Walii-gala' : 'Total'}: ${formatETB(row.totalContributedETB)}`,
        A4_PORTRAIT_WIDTH_MM - 22.5,
        metaY + 6.5,
        { align: 'right' }
      );
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.text(
        `Digest: ${verificationPayload.checksum}`,
        A4_PORTRAIT_WIDTH_MM - 22.5,
        metaY + 12.6,
        { align: 'right' }
      );

      // Front Card Label & Image
      const frontLabelY = metaY + 25;
      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(
        lang === 'om' ? 'FUULA DURAA (FRONT FACE — HAALA KAFFALTII JI’AA)' : 'FRONT FACE — ANNUAL PAYMENT GRID & QR CREDENTIAL',
        proofX,
        frontLabelY
      );
      const frontY = frontLabelY + 2.8;
      doc.addImage(
        frontCanvas.toDataURL('image/png'),
        'PNG',
        proofX,
        frontY,
        proofCardW,
        proofCardH,
        undefined,
        'FAST'
      );
      if (includeCropMarks) {
        drawCropMarks(doc, proofX, frontY, proofCardW, proofCardH);
      }

      // Dashed Fold / Cut Divider
      const dividerY = frontY + proofCardH + 10;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.25);
      doc.setLineDashPattern([2.2, 1.8], 0);
      doc.line(20, dividerY, A4_PORTRAIT_WIDTH_MM - 20, dividerY);
      doc.setLineDashPattern([], 0);
      doc.setFillColor(255, 255, 255);
      doc.rect(A4_PORTRAIT_WIDTH_MM / 2 - 28, dividerY - 2.6, 56, 5.2, 'F');
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.text(
        lang === 'om' ? '✂ MURII / DACHAASI (CUT / FOLD)' : 'CUT OR FOLD LINE',
        A4_PORTRAIT_WIDTH_MM / 2,
        dividerY + 0.8,
        { align: 'center' }
      );

      // Back Card Label & Image
      const backLabelY = dividerY + 8.5;
      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(
        lang === 'om' ? 'FUULA DUUBAA (REVERSE FACE — SEENAA KAFFALTII)' : 'REVERSE FACE — CONTRIBUTION HISTORY & VERIFICATION',
        proofX,
        backLabelY
      );
      const backY = backLabelY + 2.8;
      doc.addImage(
        backCanvas.toDataURL('image/png'),
        'PNG',
        proofX,
        backY,
        proofCardW,
        proofCardH,
        undefined,
        'FAST'
      );
      if (includeCropMarks) {
        drawCropMarks(doc, proofX, backY, proofCardW, proofCardH);
      }

      // Print Spec & Optional Red Stamp Seal Strip at Bottom
      const noteY = backY + proofCardH + 10;
      doc.setFillColor(250, 247, 236);
      doc.setDrawColor(212, 175, 55);
      doc.setLineWidth(0.25);
      doc.roundedRect(18, noteY, A4_PORTRAIT_WIDTH_MM - 36, 19, 2, 2, 'FD');

      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(
        lang === 'om' ? 'Qajeelfama Maxxansaa Fi Mirkaneessaa:' : 'Print & Verification Guidelines:',
        22.5,
        noteY + 6.2
      );
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.text(
        lang === 'om'
          ? '• Maxxansa kaardii PVC/laamineeshiniif "CR80 Exact Duplex (85.67 × 54.00 mm)" filadhu.\n• Koodiin QR fuula duraa fi duubaa irratti jiru kaameraa mobaayiliin battalumatti mirkanaa’a.'
          : '• For exact PVC wallet card printing, choose "CR80 Exact Duplex (85.67 × 54.00 mm)".\n• Both front and reverse QR codes verify live member standing and checksum authenticity.',
        22.5,
        noteY + 11.2
      );

      if (stampDataUrl) {
        try {
          doc.addImage(stampDataUrl, 'PNG', A4_PORTRAIT_WIDTH_MM - 36.5, noteY + 1.2, 16.5, 16.5, undefined, 'FAST');
        } catch {
          // ignore optional stamp image errors
        }
      }
    }
  } else if (layout === 'a4_folded_wallet_pass') {
    // Side-by-side exact CR80 Front + Back cards with vertical fold line & lanyard punch guide (2 members per A4 page)
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const stampDataUrl = await getAlFurqaanStampDataUrl({ opacity: 0.78 }).catch(() => null);
    const pairWidth = MEMBER_ID_CARD_PDF_WIDTH_MM * 2;
    const startX = (A4_PORTRAIT_WIDTH_MM - pairWidth) / 2;
    const pairsPerPage = 2;
    const totalPages = Math.ceil(rows.length / pairsPerPage);

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
      const slice = rows.slice(pageIdx * pairsPerPage, (pageIdx + 1) * pairsPerPage);
      if (pageIdx > 0) doc.addPage('a4', 'portrait');

      if (includePrintHeader) {
        drawA4SheetHeaderFooter({
          doc,
          center,
          title: lang === 'om'
            ? 'KAARDII DACHA’UU (FOLDED WALLET / LANYARD BADGE)'
            : 'FOLDED WALLET & LANYARD BADGE SHEET (1:1 CR80)',
          subtitle: `${centerName} · ${ethiopianYear} E.C. · Cut outer border & fold on center dashed line`,
          pageNumber: pageIdx + 1,
          totalPages,
          printedDateLabel,
          lang,
        });
      }

      for (let i = 0; i < slice.length; i += 1) {
        const row = slice[i];
        const globalIdx = pageIdx * pairsPerPage + i + 1;
        onProgress?.(globalIdx, rows.length, row.memberName);

        const [frontCanvas, backCanvas] = await Promise.all([
          renderMemberIdCardReportCanvas({ row, center, ethiopianYear, nowEth, lang }),
          renderMemberCardBackCanvas({ row, contributions, center, ethiopianYear, nowEth, lang, issuedDateIso }),
        ]);

        const cardY = (includePrintHeader ? 42 : 24) + i * 116;

        // Label bar
        doc.setTextColor(7, 27, 61);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.text(`${row.memberName} (${row.memberId})`, startX, cardY - 4);
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.text(
          lang === 'om'
            ? `Waadaa Ji’aa: ${formatETB(row.monthlyPledgeETB)} · Hirmaannaa: ${formatETB(row.totalContributedETB)}`
            : `Monthly: ${formatETB(row.monthlyPledgeETB)} · Total Paid: ${formatETB(row.totalContributedETB)}`,
          startX + pairWidth,
          cardY - 4,
          { align: 'right' }
        );

        // Front (left) & Back (right) touching at center fold seam
        doc.addImage(
          frontCanvas.toDataURL('image/png'),
          'PNG',
          startX,
          cardY,
          MEMBER_ID_CARD_PDF_WIDTH_MM,
          MEMBER_ID_CARD_PDF_HEIGHT_MM,
          undefined,
          'FAST'
        );
        doc.addImage(
          backCanvas.toDataURL('image/png'),
          'PNG',
          startX + MEMBER_ID_CARD_PDF_WIDTH_MM,
          cardY,
          MEMBER_ID_CARD_PDF_WIDTH_MM,
          MEMBER_ID_CARD_PDF_HEIGHT_MM,
          undefined,
          'FAST'
        );

        if (includeCropMarks) {
          drawCropMarks(doc, startX, cardY, pairWidth, MEMBER_ID_CARD_PDF_HEIGHT_MM);
        }

        // Center vertical fold line
        const midX = A4_PORTRAIT_WIDTH_MM / 2;
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.3);
        doc.setLineDashPattern([2, 1.5], 0);
        doc.line(midX, cardY - 2, midX, cardY + MEMBER_ID_CARD_PDF_HEIGHT_MM + 2);
        doc.setLineDashPattern([], 0);

        // Lanyard slot guide circles above Front & Back
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        doc.roundedRect(startX + MEMBER_ID_CARD_PDF_WIDTH_MM / 2 - 6, cardY + 2.5, 12, 2.2, 1.1, 1.1, 'S');
        doc.roundedRect(startX + MEMBER_ID_CARD_PDF_WIDTH_MM * 1.5 - 6, cardY + 2.5, 12, 2.2, 1.1, 1.1, 'S');

        // Caption strip beneath each folded badge
        const capY = cardY + MEMBER_ID_CARD_PDF_HEIGHT_MM + 7;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.roundedRect(startX, capY, pairWidth, 16, 1.6, 1.6, 'FD');

        doc.setTextColor(7, 27, 61);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.text(
          lang === 'om' ? 'Qajeelfama Dachaasuu:' : 'Assembly Guide:',
          startX + 4,
          capY + 5.5
        );
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.text(
          lang === 'om'
            ? '1) Sarara alaa irraan muri   2) Sarara jidduu irratti dachaasi   3) Laamineetii gochuu ykn qabduu laanyaardiitti hidhi.'
            : '1) Cut along outer crop marks   2) Fold along center dashed line   3) Laminate or insert into ID badge pouch.',
          startX + 4,
          capY + 11.2
        );
        if (stampDataUrl) {
          try {
            doc.addImage(stampDataUrl, 'PNG', startX + pairWidth - 16, capY + 1.4, 13.2, 13.2, undefined, 'FAST');
          } catch {
            // ignore optional stamp error
          }
        }
      }
    }
  } else if (layout === 'a4_grid_4up_large') {
    // 4-up enlarged A4 desk proof sheet (2×2 grid) with optional mirrored reverse page
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const totalChunks = Math.ceil(rows.length / CR80_GRID_4UP_CAPACITY);
    const totalPages = includeBackSide ? totalChunks * 2 : totalChunks;
    const frontSlots = computeA4Grid4UpSlots({ includePrintHeader, mirrorHorizontal: false });
    const backSlots = computeA4Grid4UpSlots({ includePrintHeader, mirrorHorizontal: true });

    let renderedPage = 0;
    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
      const slice = rows.slice(
        chunkIdx * CR80_GRID_4UP_CAPACITY,
        (chunkIdx + 1) * CR80_GRID_4UP_CAPACITY
      );
      if (renderedPage > 0) doc.addPage('a4', 'portrait');
      renderedPage += 1;

      if (includePrintHeader) {
        drawA4SheetHeaderFooter({
          doc,
          center,
          title: lang === 'om'
            ? 'WARAQAA KAARDII GUDDAA A4 — FUULA DURAA (4-UP)'
            : 'A4 LARGE MEMBER ID PROOF SHEET — FRONT (4-UP)',
          subtitle: `${centerName} · ${ethiopianYear} E.C. · ${slice.length} ${lang === 'om' ? 'kaardii' : 'card(s)'} (106% clarity scale)`,
          pageNumber: renderedPage,
          totalPages,
          printedDateLabel,
          lang,
        });
      }

      for (let slotIdx = 0; slotIdx < slice.length; slotIdx += 1) {
        const row = slice[slotIdx];
        onProgress?.(chunkIdx * CR80_GRID_4UP_CAPACITY + slotIdx + 1, rows.length, row.memberName);
        const slot = frontSlots[slotIdx];
        const frontCanvas = await renderMemberIdCardReportCanvas({
          row,
          center,
          ethiopianYear,
          nowEth,
          lang,
        });
        doc.addImage(
          frontCanvas.toDataURL('image/png'),
          'PNG',
          slot.xMm,
          slot.yMm,
          slot.widthMm,
          slot.heightMm,
          undefined,
          'FAST'
        );
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.text(`${row.memberId} · ${row.memberName}`, slot.xMm, slot.yMm - 2.2);
        if (includeCropMarks) {
          drawCropMarks(doc, slot.xMm, slot.yMm, slot.widthMm, slot.heightMm);
        }
      }

      if (includeBackSide) {
        doc.addPage('a4', 'portrait');
        renderedPage += 1;

        if (includePrintHeader) {
          drawA4SheetHeaderFooter({
            doc,
            center,
            title: lang === 'om'
              ? 'WARAQAA KAARDII GUDDAA A4 — FUULA DUUBAA (DUPLEX)'
              : 'A4 LARGE MEMBER ID PROOF SHEET — REVERSE (MIRRORED)',
            subtitle: `${centerName} · ${ethiopianYear} E.C. · Flip on long edge for duplex print`,
            pageNumber: renderedPage,
            totalPages,
            printedDateLabel,
            lang,
          });
        }

        for (let slotIdx = 0; slotIdx < slice.length; slotIdx += 1) {
          const row = slice[slotIdx];
          const slot = backSlots[slotIdx];
          const backCanvas = await renderMemberCardBackCanvas({
            row,
            contributions,
            center,
            ethiopianYear,
            nowEth,
            lang,
            issuedDateIso,
          });
          doc.addImage(
            backCanvas.toDataURL('image/png'),
            'PNG',
            slot.xMm,
            slot.yMm,
            slot.widthMm,
            slot.heightMm,
            undefined,
            'FAST'
          );
          if (includeCropMarks) {
            drawCropMarks(doc, slot.xMm, slot.yMm, slot.widthMm, slot.heightMm);
          }
        }
      }
    }
  } else if (layout === 'a4_member_certificate_card') {
    // Executive A4 Member Contribution Certificate + 12-Month Summary + Cutout Exact CR80 Front & Back Cards
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const stampDataUrl = await getAlFurqaanStampDataUrl({ opacity: 0.85 }).catch(() => null);

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      onProgress?.(i + 1, rows.length, row.memberName);
      if (i > 0) doc.addPage('a4', 'portrait');

      const [frontCanvas, backCanvas] = await Promise.all([
        renderMemberIdCardReportCanvas({ row, center, ethiopianYear, nowEth, lang }),
        renderMemberCardBackCanvas({ row, contributions, center, ethiopianYear, nowEth, lang, issuedDateIso }),
      ]);
      const model = evaluateMemberYearMonthCards({ row, ethiopianYear, nowEth });
      const verificationPayload = buildMemberVerificationPayload({
        row,
        center,
        ethiopianYear,
        nowEth,
        issuedDateIso,
      });

      if (includePrintHeader) {
        drawA4SheetHeaderFooter({
          doc,
          center,
          title: lang === 'om'
            ? 'WARAQAA MIRKANEESSA MISEENSAA FI KAARDII CR80'
            : 'OFFICIAL MEMBER RECOGNITION & CR80 ID SHEET',
          subtitle: `${centerName} · ${ethiopianYear} E.C.`,
          pageNumber: i + 1,
          totalPages: rows.length,
          printedDateLabel,
          lang,
        });
      }

      // Outer decorative double frame around upper recognition panel
      const panelTop = includePrintHeader ? 31 : 14;
      doc.setDrawColor(212, 175, 55);
      doc.setLineWidth(0.55);
      doc.roundedRect(14, panelTop, A4_PORTRAIT_WIDTH_MM - 28, 128, 2.5, 2.5, 'S');
      doc.setDrawColor(7, 27, 61);
      doc.setLineWidth(0.2);
      doc.roundedRect(15.6, panelTop + 1.6, A4_PORTRAIT_WIDTH_MM - 31.2, 124.8, 1.8, 1.8, 'S');

      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.text(
        lang === 'om' ? 'RAGAA DEEGGARSA MISEENSAA' : 'MEMBER CONTRIBUTION SUMMARY',
        A4_PORTRAIT_WIDTH_MM / 2,
        panelTop + 12,
        { align: 'center' }
      );
      doc.setTextColor(180, 136, 17);
      doc.setFontSize(8.2);
      doc.text(
        `${row.memberName}  ·  ${row.memberId}  ·  ${ethiopianYear} E.C.`,
        A4_PORTRAIT_WIDTH_MM / 2,
        panelTop + 18,
        { align: 'center' }
      );

      // 3 KPI Summary Pills
      const kpiW = 54;
      const kpiGap = 5;
      const kpiStartX = (A4_PORTRAIT_WIDTH_MM - (kpiW * 3 + kpiGap * 2)) / 2;
      const kpiY = panelTop + 24;
      const kpis = [
        {
          label: lang === 'om' ? 'Waadaa Ji’aa' : 'Monthly Pledge',
          value: formatETB(row.monthlyPledgeETB),
          color: [7, 27, 61] as [number, number, number],
        },
        {
          label: lang === 'om' ? 'Hirmaannaa Walii-galaa' : 'Total Contributed',
          value: formatETB(row.totalContributedETB),
          color: [4, 120, 87] as [number, number, number],
        },
        {
          label: lang === 'om' ? 'Ji’oota Kaffalame' : 'Months Paid',
          value: `${model.paidMonthsCount} / 12 (${model.progressPct.toFixed(1)}%)`,
          color: [180, 83, 9] as [number, number, number],
        },
      ];
      kpis.forEach((k, idx) => {
        const kx = kpiStartX + idx * (kpiW + kpiGap);
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.roundedRect(kx, kpiY, kpiW, 15, 1.5, 1.5, 'FD');
        doc.setTextColor(100, 116, 139);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.text(k.label, kx + kpiW / 2, kpiY + 5.2, { align: 'center' });
        doc.setTextColor(k.color[0], k.color[1], k.color[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text(k.value, kx + kpiW / 2, kpiY + 11.4, { align: 'center' });
      });

      // 12-Month Grid (3 cols x 4 rows)
      const gridStartX = 20;
      const gridY = kpiY + 21;
      const cellW = (A4_PORTRAIT_WIDTH_MM - 40) / 3;
      const cellH = 10.5;
      model.monthCells.forEach((cell, idx) => {
        const col = idx % 3;
        const r = Math.floor(idx / 3);
        const cx = gridStartX + col * cellW;
        const cy = gridY + r * cellH;
        const bg: [number, number, number] =
          cell.status === 'paid'
            ? [236, 253, 245]
            : cell.status === 'partial'
              ? [255, 251, 235]
              : cell.status === 'unpaid_due'
                ? [255, 241, 242]
                : [241, 245, 249];
        doc.setFillColor(bg[0], bg[1], bg[2]);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.18);
        doc.rect(cx, cy, cellW, cellH, 'FD');

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.text(`${idx + 1}. ${cell.month}`, cx + 2.5, cy + 4.3);

        doc.setTextColor(
          cell.status === 'paid' ? 4 : cell.status === 'partial' ? 180 : cell.status === 'unpaid_due' ? 190 : 71,
          cell.status === 'paid' ? 120 : cell.status === 'partial' ? 83 : cell.status === 'unpaid_due' ? 18 : 85,
          cell.status === 'paid' ? 87 : cell.status === 'partial' ? 9 : cell.status === 'unpaid_due' ? 60 : 105
        );
        doc.setFontSize(6.2);
        doc.text(cell.oromoStatusText, cx + 2.5, cy + 8.3);

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.text(cell.amountETB > 0 ? formatETB(cell.amountETB) : '—', cx + cellW - 2.5, cy + 6.5, { align: 'right' });
      });

      // Signature & Official Circular Stamp Certification Row
      const sigY = gridY + cellH * 4 + 13;
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.25);
      doc.line(24, sigY + 11, 84, sigY + 11);
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.text(
        lang === 'om' ? 'Mallattoo Daayirektaraa / Itti-gaafatamaa' : 'Authorized Signature',
        54,
        sigY + 15.5,
        { align: 'center' }
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.text(`Digest: ${verificationPayload.checksum}`, 24, sigY + 21);

      if (stampDataUrl) {
        try {
          doc.addImage(stampDataUrl, 'PNG', A4_PORTRAIT_WIDTH_MM - 54, sigY - 5, 24, 24, undefined, 'FAST');
        } catch {
          // ignore optional stamp error
        }
      }

      // Cut Divider
      const cutY = panelTop + 138;
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.28);
      doc.setLineDashPattern([2.2, 1.8], 0);
      doc.line(14, cutY, A4_PORTRAIT_WIDTH_MM - 14, cutY);
      doc.setLineDashPattern([], 0);
      doc.setFillColor(255, 255, 255);
      doc.rect(A4_PORTRAIT_WIDTH_MM / 2 - 34, cutY - 2.6, 68, 5.2, 'F');
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.text(
        lang === 'om' ? '✂ KAARDII CR80 1:1 (CUT OUT WALLET CARD)' : 'DETACHABLE 1:1 CR80 WALLET CARD',
        A4_PORTRAIT_WIDTH_MM / 2,
        cutY + 0.8,
        { align: 'center' }
      );

      // Exact 1:1 CR80 Front + Back side-by-side at bottom
      const pairGap = 8;
      const pairW = MEMBER_ID_CARD_PDF_WIDTH_MM * 2 + pairGap;
      const bx = (A4_PORTRAIT_WIDTH_MM - pairW) / 2;
      const by = cutY + 12;

      doc.setTextColor(7, 27, 61);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.text(lang === 'om' ? 'FUULA DURAA (FRONT)' : 'FRONT FACE', bx, by - 2.4);
      doc.text(lang === 'om' ? 'FUULA DUUBAA (REVERSE)' : 'REVERSE FACE', bx + MEMBER_ID_CARD_PDF_WIDTH_MM + pairGap, by - 2.4);

      doc.addImage(
        frontCanvas.toDataURL('image/png'),
        'PNG',
        bx,
        by,
        MEMBER_ID_CARD_PDF_WIDTH_MM,
        MEMBER_ID_CARD_PDF_HEIGHT_MM,
        undefined,
        'FAST'
      );
      doc.addImage(
        backCanvas.toDataURL('image/png'),
        'PNG',
        bx + MEMBER_ID_CARD_PDF_WIDTH_MM + pairGap,
        by,
        MEMBER_ID_CARD_PDF_WIDTH_MM,
        MEMBER_ID_CARD_PDF_HEIGHT_MM,
        undefined,
        'FAST'
      );

      if (includeCropMarks) {
        drawCropMarks(doc, bx, by, MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM);
        drawCropMarks(doc, bx + MEMBER_ID_CARD_PDF_WIDTH_MM + pairGap, by, MEMBER_ID_CARD_PDF_WIDTH_MM, MEMBER_ID_CARD_PDF_HEIGHT_MM);
      }
    }
  } else {
    // a4_batch_grid — Exact 1:1 scale 2x4 CR80 cut sheet
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const totalChunks = Math.ceil(rows.length / CR80_GRID_CAPACITY);
    const totalPages = includeBackSide ? totalChunks * 2 : totalChunks;
    const frontSlots = computeA4Cr80GridSlots({ includePrintHeader, mirrorHorizontal: false });
    const backSlots = computeA4Cr80GridSlots({ includePrintHeader, mirrorHorizontal: true });

    let renderedPage = 0;
    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx += 1) {
      const slice = rows.slice(
        chunkIdx * CR80_GRID_CAPACITY,
        (chunkIdx + 1) * CR80_GRID_CAPACITY
      );
      if (renderedPage > 0) doc.addPage('a4', 'portrait');
      renderedPage += 1;

      if (includePrintHeader) {
        drawA4SheetHeaderFooter({
          doc,
          center,
          title: lang === 'om'
            ? 'WARAQAA MAXXANSAA CR80 — FUULA DURAA (8-UP)'
            : 'CR80 CUT-READY BATCH SHEET — FRONT (8-UP)',
          subtitle: `${centerName} · ${ethiopianYear} E.C. · ${slice.length} ${lang === 'om' ? 'kaardii' : 'card(s)'}`,
          pageNumber: renderedPage,
          totalPages,
          printedDateLabel,
          lang,
        });
      }

      for (let slotIdx = 0; slotIdx < slice.length; slotIdx += 1) {
        const row = slice[slotIdx];
        const globalIdx = chunkIdx * CR80_GRID_CAPACITY + slotIdx + 1;
        onProgress?.(globalIdx, rows.length, row.memberName);
        const slot = frontSlots[slotIdx];
        const frontCanvas = await renderMemberIdCardReportCanvas({
          row,
          center,
          ethiopianYear,
          nowEth,
          lang,
        });
        doc.addImage(
          frontCanvas.toDataURL('image/png'),
          'PNG',
          slot.xMm,
          slot.yMm,
          slot.widthMm,
          slot.heightMm,
          undefined,
          'FAST'
        );
        if (includeCropMarks) {
          drawCropMarks(doc, slot.xMm, slot.yMm, slot.widthMm, slot.heightMm);
        }
      }

      if (includeBackSide) {
        doc.addPage('a4', 'portrait');
        renderedPage += 1;

        if (includePrintHeader) {
          drawA4SheetHeaderFooter({
            doc,
            center,
            title: lang === 'om'
              ? 'WARAQAA MAXXANSAA CR80 — FUULA DUUBAA (DUPLEX)'
              : 'CR80 CUT-READY BATCH SHEET — REVERSE (MIRRORED)',
            subtitle: `${centerName} · ${ethiopianYear} E.C. · Flip on long edge for exact duplex alignment`,
            pageNumber: renderedPage,
            totalPages,
            printedDateLabel,
            lang,
          });
        }

        for (let slotIdx = 0; slotIdx < slice.length; slotIdx += 1) {
          const row = slice[slotIdx];
          const slot = backSlots[slotIdx];
          const backCanvas = await renderMemberCardBackCanvas({
            row,
            contributions,
            center,
            ethiopianYear,
            nowEth,
            lang,
            issuedDateIso,
          });
          doc.addImage(
            backCanvas.toDataURL('image/png'),
            'PNG',
            slot.xMm,
            slot.yMm,
            slot.widthMm,
            slot.heightMm,
            undefined,
            'FAST'
          );
          if (includeCropMarks) {
            drawCropMarks(doc, slot.xMm, slot.yMm, slot.widthMm, slot.heightMm);
          }
        }
      }
    }
  }

  const fileName = buildCr80PdfFileName({ rows, ethiopianYear, layout });
  doc.save(fileName);
  return fileName;
}
