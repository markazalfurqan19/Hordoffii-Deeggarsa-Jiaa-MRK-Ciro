import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import {
  AL_FURQAAN_BANK_ACCOUNTS,
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyPledge,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  PAYMENT_STAMP_ASPECT_RATIO,
  SignatureAssetResult,
  getAlFurqaanDirectorSignature,
  getAlFurqaanPaymentStampDataUrl,
  getAlFurqaanStampDataUrl,
} from './stampGenerator';
import {
  ComputedMemberObligation,
  EthiopianPeriodRef,
  MemberMonthlyTrackRow,
  MonthlyCollectionSummary,
  RollingMonthPerformancePoint,
  addETB,
  computeMemberPastMonthsUnpaidSummary,
  isElapsedOrCurrentPastDay20Period,
  isPeriodBeforeMemberRegistration,
} from './financeEngine';
import {
  buildReceiptFileName,
  buildReceiptQrPayload,
  formatAmountInWordsETB,
  getReceiptStatusPalette,
} from './receiptPdfHelpers';

const LOGO_PATH = '/assets/aistudio/loog_6003b99d.jpg';
let cachedCircularLogo: string | null = null;

export const REPORT_QURAN_AYAH =
  '«وَمَا تُقَدِّمُوا لِأَنفُسِكُم مِّنْ خَيْرٍ تَجِدُوهُ عِندَ اللَّهِ هُوَ خَيْرًا وَأَعْظَمَ أَجْرًا»';

export function sanitizePdfText(value: string | undefined | null): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '-')
    .replace(/\u00B7/g, ' | ');
}

export function renderArabicAyahDataUrl(opts: {
  text: string;
  color: string;
  fontSizePx?: number;
  align?: 'center' | 'right';
  maxWidthPx?: number;
}): { dataUrl: string; aspectRatio: number } | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const fontSize = opts.fontSizePx ?? 32;
    const width = opts.maxWidthPx ?? 1400;
    const height = Math.round(fontSize * 1.9);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, width, height);
    ctx.direction = 'rtl';
    ctx.fillStyle = opts.color;
    ctx.font = `600 ${fontSize}px "Amiri", "Traditional Arabic", "Noto Naskh Arabic", "Geez", serif`;
    ctx.textBaseline = 'middle';
    if (opts.align === 'right') {
      ctx.textAlign = 'right';
      ctx.fillText(opts.text, width - 8, height / 2);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(opts.text, width / 2, height / 2);
    }
    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: width / height,
    };
  } catch {
    return null;
  }
}

function renderCanvasTextBlock(opts: {
  text: string;
  color: string;
  fontSizePx: number;
  widthPx: number;
  heightPx: number;
  lineHeightPx: number;
  dir?: 'ltr' | 'rtl';
  align?: 'left' | 'right' | 'center';
  fontFamily?: string;
  fontWeight?: string;
}): { dataUrl: string; aspectRatio: number } | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = opts.widthPx;
    canvas.height = opts.heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, opts.widthPx, opts.heightPx);
    ctx.direction = opts.dir || 'ltr';
    ctx.fillStyle = opts.color;
    ctx.font = `${opts.fontWeight || '500'} ${opts.fontSizePx}px ${
      opts.fontFamily || '"Noto Sans Ethiopic", "Inter", sans-serif'
    }`;
    ctx.textBaseline = 'top';

    const align = opts.align || (opts.dir === 'rtl' ? 'right' : 'left');
    ctx.textAlign = align;

    const words = opts.text.trim().split(/\s+/);
    const lines: string[] = [];
    const maxLineW = opts.widthPx - 12;
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxLineW) {
        currentLine = candidate;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);

    const startX =
      align === 'right' ? opts.widthPx - 6 : align === 'center' ? opts.widthPx / 2 : 6;
    const maxLines = Math.max(1, Math.floor((opts.heightPx - 6) / opts.lineHeightPx));

    lines.slice(0, maxLines).forEach((line, idx) => {
      ctx.fillText(line, startX, 4 + idx * opts.lineHeightPx);
    });

    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: opts.widthPx / opts.heightPx,
    };
  } catch {
    return null;
  }
}

export async function getCircularLogoDataUrl(): Promise<string | null> {
  if (cachedCircularLogo) return cachedCircularLogo;
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        ctx.save();
        ctx.beginPath();
        ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, 0, 0, size, size);
        ctx.restore();

        cachedCircularLogo = canvas.toDataURL('image/png');
        resolve(cachedCircularLogo);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = LOGO_PATH;
  });
}

export function drawPdfStampAndSignature(
  doc: jsPDF,
  opts: {
    centerX: number;
    stampY: number;
    stampSize: number;
    sigWidth: number;
    fallbackRightX: number;
    fallbackY: number;
    fallbackFontSize: number;
    stampDataUrl: string | null;
    sigAsset: SignatureAssetResult | null;
  }
) {
  const {
    centerX,
    stampY,
    stampSize,
    sigWidth,
    fallbackRightX,
    fallbackY,
    fallbackFontSize,
    stampDataUrl,
    sigAsset,
  } = opts;
  if (stampDataUrl) {
    doc.addImage(
      stampDataUrl,
      'PNG',
      centerX - stampSize / 2,
      stampY,
      stampSize,
      stampSize
    );
  }
  if (sigAsset) {
    const sigH = sigWidth / sigAsset.aspectRatio;
    doc.addImage(
      sigAsset.dataUrl,
      'PNG',
      centerX - sigWidth / 2,
      stampY + stampSize - 1,
      sigWidth,
      sigH
    );
  } else {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fallbackFontSize);
    doc.text('Ustaaz Khadiir Hamzaa - Duree Markazaa', fallbackRightX, fallbackY, {
      align: 'right',
    });
  }
}

export async function buildReceiptPDF(
  contribution: Contribution,
  center: CenterSetting,
  lang: Language = 'om'
): Promise<BuiltMemberReportPDF> {
  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const pageW = doc.internal.pageSize.getWidth(); // 148mm
  const pageH = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 9;
  const contentW = pageW - marginX * 2; // 130mm
  const centerName = sanitizePdfText(center.centerName || t.centerDefaultName);
  const statusLabel = sanitizePdfText(
    t.status[contribution.status] || contribution.status
  ).toUpperCase();
  const statusPalette = getReceiptStatusPalette(contribution.status);
  const paymentMethodLabel = sanitizePdfText(
    t.paymentMethods[contribution.paymentMethod] || contribution.paymentMethod
  );
  const dateStr = formatEthiopianDate(
    contribution.paymentDate || contribution.createdAt || new Date(),
    { withMonthName: true, asciiSafe: true }
  );

  doc.setProperties({
    title: `${contribution.receiptNumber} - ${sanitizePdfText(contribution.memberName)}`,
    subject: 'Official Contribution Receipt',
    author: centerName,
    creator: 'Al-Furqaan Member Contribution System',
    keywords: 'receipt, contribution, al-furqaan, verified',
  });

  const isPaidApproved =
    contribution.status === 'verified' || contribution.status === 'completed';
  const qrPayload = buildReceiptQrPayload(contribution);
  const [logoDataUrl, stampDataUrl, watermarkStampDataUrl, paymentStampAsset, sigAsset, qrDataUrl] =
    await Promise.all([
      getCircularLogoDataUrl(),
      getAlFurqaanStampDataUrl({ opacity: 0.85 }),
      isPaidApproved ? getAlFurqaanStampDataUrl({ opacity: 0.12 }) : Promise.resolve(null),
      isPaidApproved
        ? getAlFurqaanPaymentStampDataUrl({
            receiptNumber: contribution.receiptNumber,
            paymentDate: contribution.paymentDate || contribution.createdAt || new Date(),
            amountETB: contribution.amountETB,
            signatureText: contribution.verifiedBy,
            includeDirectorSignature: true,
            opacity: 0.9,
          })
        : Promise.resolve(null),
      getAlFurqaanDirectorSignature(),
      QRCode.toDataURL(qrPayload, {
        margin: 1,
        width: 240,
        color: { dark: '#0B1F3A', light: '#FFFFFF' },
      }).catch(() => null),
    ]);

  const ayahAsset = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#F3DF9E',
    fontSizePx: 24,
    align: 'center',
    maxWidthPx: 1120,
  });

  // Outer institutional frame & subtle inner gold border
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, pageH, 'F');
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.5);
  doc.roundedRect(4.5, 4.5, pageW - 9, pageH - 9, 2.5, 2.5, 'S');
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.22);
  doc.roundedRect(5.8, 5.8, pageW - 11.6, pageH - 11.6, 2, 2, 'S');

  // Top Quranic Ayah Bar
  doc.setFillColor(7, 21, 43);
  doc.rect(4.5, 4.5, pageW - 9, 7.5, 'F');
  if (ayahAsset) {
    const ayahH = 4.9;
    const ayahW = Math.min(pageW - 20, ayahH * ayahAsset.aspectRatio);
    doc.addImage(ayahAsset.dataUrl, 'PNG', (pageW - ayahW) / 2, 5.8, ayahW, ayahH);
  }
  doc.setFillColor(212, 175, 55);
  doc.rect(4.5, 12, pageW - 9, 0.7, 'F');

  // Deep Navy Institutional Header Banner
  doc.setFillColor(11, 31, 58);
  doc.rect(4.5, 12.7, pageW - 9, 29, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(4.5, 41.7, pageW - 9, 1.0, 'F');

  const logoCenterX = 22.5;
  const logoCenterY = 27.2;
  if (logoDataUrl) {
    doc.setDrawColor(212, 175, 55);
    doc.setLineWidth(0.55);
    doc.circle(logoCenterX, logoCenterY, 10.6, 'S');
    doc.addImage(logoDataUrl, 'PNG', logoCenterX - 9.8, logoCenterY - 9.8, 19.6, 19.6);
  }

  const textX = logoDataUrl ? 37 : 11;
  const maxHeaderW = logoDataUrl ? pageW - 47 : pageW - 22;

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  const titleLines = doc.splitTextToSize(centerName, maxHeaderW);
  doc.text(titleLines[0] || centerName, textX, 22.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.text(
    lang === 'om'
      ? 'NAGAHEE KAFFALTII DIJITAALAA  |  OFFICIAL RECEIPT'
      : 'OFFICIAL DIGITAL CONTRIBUTION RECEIPT',
    textX,
    28.8
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  const contactLine = [center.phone, center.email, 'Chiro, Baha Oromiyaa, Itoophiyaa']
    .filter(Boolean)
    .join('  |  ');
  doc.text(sanitizePdfText(contactLine), textX, 34.4, { maxWidth: maxHeaderW });

  // Receipt Metadata Strip Card (Receipt No, Date, Status Pill)
  const metaY = 46;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, metaY, contentW, 14.5, 1.8, 1.8, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text(sanitizePdfText(t.labels.receiptNo.toUpperCase()), marginX + 3.5, metaY + 4.8);
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.text(sanitizePdfText(contribution.receiptNumber), marginX + 3.5, metaY + 10.6);

  doc.setDrawColor(226, 232, 240);
  doc.line(marginX + 54, metaY + 2.5, marginX + 54, metaY + 12);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.text(sanitizePdfText(t.labels.date.toUpperCase()), marginX + 57.5, metaY + 4.8);
  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(sanitizePdfText(dateStr), marginX + 57.5, metaY + 10.4);

  // Semantic Status Badge Pill
  const pillW = 31;
  const pillX = marginX + contentW - pillW - 3.2;
  doc.setFillColor(statusPalette.bg[0], statusPalette.bg[1], statusPalette.bg[2]);
  doc.setDrawColor(statusPalette.border[0], statusPalette.border[1], statusPalette.border[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(pillX, metaY + 3.8, pillW, 6.8, 1.6, 1.6, 'FD');
  doc.setTextColor(statusPalette.fg[0], statusPalette.fg[1], statusPalette.fg[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.7);
  doc.text(statusLabel, pillX + pillW / 2, metaY + 8.3, { align: 'center' });

  // Contribution Details Table
  const detailRows: Array<[string, string]> = [
    [sanitizePdfText(t.labels.fullName), sanitizePdfText(contribution.memberName)],
    [sanitizePdfText(t.labels.memberCode), sanitizePdfText(contribution.memberId)],
    [
      sanitizePdfText(`${t.labels.ethiopianMonth} / ${t.labels.ethiopianYear}`),
      sanitizePdfText(`${contribution.ethiopianMonth} ${contribution.ethiopianYear} E.C.`),
    ],
    [sanitizePdfText(t.labels.paymentMethod), paymentMethodLabel],
    [
      sanitizePdfText(t.labels.txReference),
      sanitizePdfText(contribution.transactionReference || contribution.proofFileName || '-'),
    ],
  ];

  if (contribution.verifiedBy) {
    detailRows.push([
      lang === 'om' ? 'Kan Mirkaneesse' : 'Verified By',
      sanitizePdfText(contribution.verifiedBy),
    ]);
  }
  if (contribution.notes) {
    detailRows.push([sanitizePdfText(t.labels.notes), sanitizePdfText(contribution.notes)]);
  }
  if (contribution.status === 'voided' && contribution.reversalReason) {
    detailRows.push([
      lang === 'om' ? 'Sababa Haqaa (Void)' : 'Void Reason',
      sanitizePdfText(contribution.reversalReason),
    ]);
  }

  autoTable(doc, {
    startY: 64.5,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      cellPadding: { top: 2.8, right: 3.5, bottom: 2.8, left: 3.5 },
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [231, 213, 172],
      fontSize: 7.8,
      fontStyle: 'bold',
    },
    bodyStyles: {
      fontSize: 8.3,
      textColor: [30, 41, 59],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46, textColor: [51, 65, 85] },
      1: { cellWidth: contentW - 46 },
    },
    head: [
      [
        lang === 'om' ? 'Odeeffannoo / Field' : 'Field',
        lang === 'om' ? 'Ibsa / Details' : 'Details',
      ],
    ],
    body: detailRows,
  });

  const tableEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 128;

  // Amount Paid Highlight Card with Amount in Words
  const amtY = tableEndY + 5;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(11, 31, 58);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, amtY, contentW, 20, 1.8, 1.8, 'FD');

  doc.setFillColor(11, 31, 58);
  doc.rect(marginX, amtY, 2.2, 20, 'F');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(
    lang === 'om' ? 'WALIIGALA KAFFALAME (TOTAL PAID)' : 'TOTAL AMOUNT PAID',
    marginX + 6,
    amtY + 6.5
  );

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(formatETB(contribution.amountETB), marginX + contentW - 4.5, amtY + 8.8, {
    align: 'right',
  });

  doc.setDrawColor(191, 219, 254);
  doc.setLineWidth(0.2);
  doc.line(marginX + 6, amtY + 11.8, marginX + contentW - 4.5, amtY + 11.8);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.7);
  const wordsText = formatAmountInWordsETB(contribution.amountETB);
  const wordLines = doc.splitTextToSize(wordsText, contentW - 11);
  doc.text(wordLines[0] || wordsText, marginX + 6, amtY + 16.4);

  // Subtle Void Watermark Diagonal Banner when voided
  if (contribution.status === 'voided') {
    doc.setTextColor(225, 29, 72);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    doc.text('VOIDED', pageW / 2, 118, { align: 'center', angle: 30 });
  }

  // Bottom Row: QR Verification + Bank Details (left) | Stamp & Signature (right)
  const bottomY = Math.min(Math.max(amtY + 25, 150), 156);

  if (qrDataUrl) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(marginX, bottomY, 21, 21, 1.2, 1.2, 'FD');
    doc.addImage(qrDataUrl, 'PNG', marginX + 1.2, bottomY + 1.2, 18.6, 18.6);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.1);
    doc.text('SCAN TO VERIFY', marginX + 10.5, bottomY + 23.2, { align: 'center' });
    doc.setTextColor(11, 31, 58);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.4);
    doc.text('PUBLIC PORTAL', marginX + 10.5, bottomY + 25.3, { align: 'center' });
  }

  const bankX = qrDataUrl ? marginX + 24.5 : marginX;
  const bankMaxW = qrDataUrl ? 56 : 78;
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.text(
    lang === 'om' ? 'Odeeffannoo Baankii:' : 'Bank Details:',
    bankX,
    bottomY + 3.2
  );
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  const bankLines = doc.splitTextToSize(
    sanitizePdfText(center.bankAccountDetails || 'CBE: 1000642788314 | Markazul Furqan'),
    bankMaxW
  );
  doc.text(bankLines.slice(0, 4), bankX, bottomY + 7.2);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.0);
  doc.text(
    'Jazaakumullaahu Khayran for your support.',
    bankX,
    bottomY + 22.8
  );

  if (isPaidApproved && watermarkStampDataUrl) {
    // Subtle translucent official seal watermark in safe upper-right area (never obscures receipt text)
    try {
      doc.addImage(watermarkStampDataUrl, 'PNG', pageW - 43, 44, 29, 29);
    } catch {
      // Skip optional watermark if image placement fails
    }
  }

  if (isPaidApproved && paymentStampAsset) {
    // Auto-filled transparent rectangular KAFFALAMEERA / PAID payment verification stamp
    const pStampW = 54;
    const pStampH = pStampW / (paymentStampAsset.aspectRatio || PAYMENT_STAMP_ASPECT_RATIO);
    const pStampX = marginX + contentW - pStampW;
    const pStampY = Math.min(bottomY - 1.5, pageH - 16 - pStampH);
    try {
      doc.addImage(paymentStampAsset.dataUrl, 'PNG', pStampX, pStampY, pStampW, pStampH);
    } catch {
      drawPdfStampAndSignature(doc, {
        centerX: pageW - 28,
        stampY: bottomY - 3,
        stampSize: 22,
        sigWidth: 36,
        fallbackRightX: marginX + contentW,
        fallbackY: bottomY + 26,
        fallbackFontSize: 6.8,
        stampDataUrl,
        sigAsset,
      });
    }
  } else {
    drawPdfStampAndSignature(doc, {
      centerX: pageW - 28,
      stampY: bottomY - 3,
      stampSize: 22,
      sigWidth: 36,
      fallbackRightX: marginX + contentW,
      fallbackY: bottomY + 26,
      fallbackFontSize: 6.8,
      stampDataUrl,
      sigAsset,
    });
  }

  // Footer Bar inside Border Frame
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(marginX, pageH - 13.5, pageW - marginX, pageH - 13.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.text(
    sanitizePdfText(`${centerName}  |  Chiro, Baha Oromiyaa  |  Digital Official Receipt`),
    pageW / 2,
    pageH - 9.2,
    { align: 'center' }
  );

  const fileName = buildReceiptFileName(contribution.receiptNumber);
  const blob = doc.output('blob');
  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function downloadReceiptPDF(
  contribution: Contribution,
  center: CenterSetting,
  lang: Language = 'om'
) {
  const built = await buildReceiptPDF(contribution, center, lang);
  built.save();
}

export async function downloadLedgerReportPDF(
  contributions: Contribution[],
  members: Member[],
  center: CenterSetting,
  filterLabel: string,
  lang: Language = 'om',
  customFileName?: string
) {
  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const logoDataUrl = await getCircularLogoDataUrl();

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 297, 32, 'F');

  const textX = logoDataUrl ? 40 : 14;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 12, 4, 24, 24);
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(sanitizePdfText(center.centerName || t.centerDefaultName), textX, 14);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    sanitizePdfText(
      `Gabaasa Faayinaansii Buusii  |  ${filterLabel}  |  ${formatEthiopianDate(new Date(), {
        withMonthName: true,
        asciiSafe: true,
      })}`
    ),
    textX,
    22
  );

  const activeTotal = contributions
    .filter((c) => c.status !== 'voided')
    .reduce((sum, c) => sum + c.amountETB, 0);

  const memberCount =
    members.length > 0 ? members.length : new Set(contributions.map((c) => c.memberId)).size;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(
    `Galmeewwan: ${contributions.length}   |   Miseensota: ${memberCount}   |   Waliigala: ${formatETB(activeTotal)}`,
    14,
    40
  );

  autoTable(doc, {
    startY: 46,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    head: [
      [
        t.labels.receiptNo,
        t.labels.memberCode,
        t.labels.fullName,
        `${t.labels.ethiopianMonth} / Bara`,
        t.labels.paymentMethod,
        t.labels.proofColumn,
        t.labels.statusLabel,
        t.labels.amountETB,
      ],
    ],
    body: contributions.map((c) => [
      c.receiptNumber,
      c.memberId,
      sanitizePdfText(c.memberName),
      `${c.ethiopianMonth} ${c.ethiopianYear}`,
      sanitizePdfText(t.paymentMethods[c.paymentMethod] || c.paymentMethod),
      sanitizePdfText(c.proofFileName || c.transactionReference || '-'),
      sanitizePdfText(t.status[c.status] || c.status),
      formatETB(c.amountETB),
    ]),
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  let signY = finalY + 8;
  if (signY > pageHeight - 48) {
    doc.addPage();
    signY = 20;
  }

  const [stampDataUrl, sigAsset] = await Promise.all([
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);
  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 36,
    stampY: signY,
    stampSize: 26,
    sigWidth: 46,
    fallbackRightX: pageWidth - 14,
    fallbackY: signY + 32,
    fallbackFontSize: 8.5,
    stampDataUrl,
    sigAsset,
  });
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Chiro, Baha Oromiyaa, Itoophiyaa",
    14,
    signY + 35
  );

  doc.save(customFileName || `Al-Furqaan-Report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function buildFinancialSummaryPDF(params: {
  center: CenterSetting;
  ethiopianYear: number;
  ethiopianMonth: string;
  monthSummary: MonthlyCollectionSummary;
  annualComparisonRows: MonthlyCollectionSummary[];
  annualTotals: {
    expected: number;
    collected: number;
    pending: number;
    remaining: number;
    ratePct: number;
  };
  lang?: Language;
  autoPrint?: boolean;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    center,
    ethiopianYear,
    ethiopianMonth,
    monthSummary,
    annualComparisonRows,
    annualTotals,
    lang = 'om',
    autoPrint = true,
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);

  // Deep Navy Header Banner
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 34, 'F');

  const textX = logoDataUrl ? 40 : 14;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 12, 5, 24, 24);
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sanitizePdfText(center.centerName || t.centerDefaultName), textX, 13);

  doc.setTextColor(241, 245, 249);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `GABAASA CUUNFAA FAAYINAANSII  |  ${ethiopianMonth} ${ethiopianYear} E.C.`
        : `FINANCIAL SUMMARY REPORT  |  ${ethiopianMonth} ${ethiopianYear} E.C.`
    ),
    textX,
    20.5
  );

  doc.setTextColor(203, 213, 225);
  doc.setFontSize(8);
  doc.text(
    sanitizePdfText(
      `${t.labels.date}: ${formatEthiopianDate(new Date(), {
        withMonthName: true,
        asciiSafe: true,
      })}${center.phone ? `  |  ${center.phone}` : ''}`
    ),
    textX,
    27.5
  );

  let cursorY = 42;

  // Section 1: Selected Month Financial Summary
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    sanitizePdfText(
      `${t.labels.monthlyAccountingTitle} (${ethiopianMonth} ${ethiopianYear} E.C.)`
    ),
    14,
    cursorY
  );

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 96 },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    head: [
      [
        lang === 'om' ? 'Ibsa Faayinaansii' : 'Financial Metric',
        lang === 'om' ? 'Hanga / Lakkoofsa' : 'Value',
      ],
    ],
    body: [
      [
        lang === 'om' ? 'Miseensota Eegaman' : 'Expected Members',
        String(monthSummary.expectedMembersCount),
      ],
      [sanitizePdfText(t.collections.expectedTotal), formatETB(monthSummary.totalExpectedETB)],
      [
        sanitizePdfText(t.collections.verifiedCollected),
        formatETB(monthSummary.totalVerifiedCollectedETB),
      ],
      [
        sanitizePdfText(t.collections.pendingVerification),
        formatETB(monthSummary.totalPendingVerificationETB),
      ],
      [
        sanitizePdfText(t.collections.unpaidBalance),
        formatETB(monthSummary.totalUnpaidETB),
      ],
      [
        lang === 'om' ? 'Guutummaa / Gartokkee / Hin Kaffalle' : 'Full Paid / Partial / Unpaid',
        `${monthSummary.paidFullCount}  /  ${monthSummary.partiallyPaidCount}  /  ${monthSummary.unpaidCount}`,
      ],
      [sanitizePdfText(t.collections.collectionRate), `${monthSummary.collectionRatePct}%`],
    ],
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY + 60) + 9;

  // Section 2: Annual 12-Month Summary Comparison
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `Madaallii Faayinaansii Waggaa (${ethiopianYear} E.C.)`
        : `Annual Financial Comparison (${ethiopianYear} E.C.)`
    ),
    14,
    cursorY
  );

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    headStyles: { fillColor: [20, 36, 58], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
    head: [
      [
        sanitizePdfText(t.labels.ethiopianMonth),
        sanitizePdfText(t.collections.expectedTotal),
        sanitizePdfText(t.collections.verifiedCollected),
        sanitizePdfText(t.collections.pendingVerification),
        sanitizePdfText(t.collections.unpaidBalance),
        '%',
      ],
    ],
    body: annualComparisonRows.map((row) => [
      row.ethiopianMonth,
      formatETB(row.totalExpectedETB),
      formatETB(row.totalVerifiedCollectedETB),
      row.totalPendingVerificationETB > 0 ? formatETB(row.totalPendingVerificationETB) : '-',
      formatETB(row.totalUnpaidETB),
      `${row.collectionRatePct}%`,
    ]),
    foot: [
      [
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        formatETB(annualTotals.expected),
        formatETB(annualTotals.collected),
        formatETB(annualTotals.pending),
        formatETB(annualTotals.remaining),
        `${annualTotals.ratePct}%`,
      ],
    ],
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 210) + 8;

  if (cursorY > pageHeight - 48) {
    doc.addPage();
    cursorY = 20;
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 36,
    stampY: cursorY,
    stampSize: 25,
    sigWidth: 44,
    fallbackRightX: pageWidth - 14,
    fallbackY: cursorY + 30,
    fallbackFontSize: 8.5,
    stampDataUrl,
    sigAsset,
  });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Chiro, Baha Oromiyaa, Itoophiyaa",
    14,
    pageHeight - 10
  );

  if (autoPrint) {
    doc.autoPrint({ variant: 'non-conform' });
  }

  const safeSlug = ethiopianMonth.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  const fileName =
    customFileName ||
    `Al-Furqaan-Financial-Summary-${safeSlug || ethiopianYear}-${ethiopianYear}-EC.pdf`;
  const blob = doc.output('blob');

  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function buildMonthlyCollectionSummaryPDF(params: {
  center: CenterSetting;
  ethiopianYear: number;
  ethiopianMonth: string;
  summary: MonthlyCollectionSummary;
  filteredRows?: ComputedMemberObligation[];
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    center,
    ethiopianYear,
    ethiopianMonth,
    summary,
    filteredRows,
    filterLabel,
    lang = 'om',
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const rowsToRender = filteredRows ?? summary.rows;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);

  // Institutional Navy & Gold Header
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 32, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 32, pageWidth, 1.2, 'F');

  const textX = logoDataUrl ? 38 : 14;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 12, 4, 22, 22);
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(sanitizePdfText(center.centerName || t.centerDefaultName), textX, 12);

  doc.setTextColor(241, 245, 249);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `GABAASA SASSAABBII DEEGGARSA JI'AA  |  ${ethiopianMonth} ${ethiopianYear} E.C.`
        : `MONTHLY COLLECTION SUMMARY REPORT  |  ${ethiopianMonth} ${ethiopianYear} E.C.`
    ),
    textX,
    19
  );

  doc.setTextColor(203, 213, 225);
  doc.setFontSize(8);
  doc.text(
    sanitizePdfText(
      `${t.labels.date}: ${formatEthiopianDate(new Date(), {
        withMonthName: true,
        asciiSafe: true,
      })}${filterLabel ? `  |  ${filterLabel}` : ''}${center.phone ? `  |  ${center.phone}` : ''}`
    ),
    textX,
    26
  );

  // Executive KPI Summary Bar Table
  autoTable(doc, {
    startY: 38,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    headStyles: { fillColor: [20, 36, 58], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 8.5, fontStyle: 'bold', textColor: [15, 23, 42] },
    head: [
      [
        sanitizePdfText(t.collections.expectedTotal),
        sanitizePdfText(t.collections.verifiedCollected),
        sanitizePdfText(t.collections.pendingVerification),
        sanitizePdfText(t.collections.unpaidBalance),
        sanitizePdfText(t.collections.collectionRate),
        lang === 'om' ? 'Miseensota / Haala' : 'Members / Breakdown',
      ],
    ],
    body: [
      [
        formatETB(summary.totalExpectedETB),
        formatETB(summary.totalVerifiedCollectedETB),
        formatETB(summary.totalPendingVerificationETB),
        formatETB(summary.totalUnpaidETB),
        `${summary.collectionRatePct}%`,
        sanitizePdfText(
          `${summary.expectedMembersCount} (${summary.paidFullCount} full / ${summary.partiallyPaidCount} part / ${summary.unpaidCount} unpaid)`
        ),
      ],
    ],
  });

  const kpiEndY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 56) + 5;

  const totalExpected = addETB(...rowsToRender.map((r) => r.expectedAmountETB));
  const totalPaid = addETB(...rowsToRender.map((r) => r.paidAmountETB));
  const totalPending = addETB(...rowsToRender.map((r) => r.pendingAmountETB));
  const totalRemaining = addETB(...rowsToRender.map((r) => r.remainingAmountETB));

  autoTable(doc, {
    startY: kpiEndY,
    margin: { left: 14, right: 14 },
    theme: 'striped',
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 26 },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        sanitizePdfText(t.labels.phone),
        sanitizePdfText(t.pledges.pledgeRef),
        sanitizePdfText(t.labels.expectedAmount),
        sanitizePdfText(t.labels.alreadyPaid),
        sanitizePdfText(t.collections.pendingVerification),
        sanitizePdfText(t.labels.remainingBalance),
        sanitizePdfText(t.labels.statusLabel),
      ],
    ],
    body: rowsToRender.map((row, idx) => [
      String(idx + 1),
      sanitizePdfText(row.member.memberId),
      sanitizePdfText(row.member.fullName),
      sanitizePdfText(row.member.phoneNumber || '-'),
      sanitizePdfText(row.pledge?.pledgeReference || '-'),
      formatETB(row.expectedAmountETB),
      formatETB(row.paidAmountETB),
      row.pendingAmountETB > 0 ? formatETB(row.pendingAmountETB) : '-',
      formatETB(row.remainingAmountETB),
      sanitizePdfText(t.obligationStatus[row.status] || row.status),
    ]),
    foot: [
      [
        '',
        sanitizePdfText(lang === 'om' ? 'WALIIGALA' : 'TOTAL'),
        sanitizePdfText(`${rowsToRender.length}`),
        '',
        '',
        formatETB(totalExpected),
        formatETB(totalPaid),
        formatETB(totalPending),
        formatETB(totalRemaining),
        `${summary.collectionRatePct}%`,
      ],
    ],
  });

  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 8;

  if (cursorY > pageHeight - 40) {
    doc.addPage();
    cursorY = 20;
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 36,
    stampY: cursorY,
    stampSize: 24,
    sigWidth: 42,
    fallbackRightX: pageWidth - 14,
    fallbackY: cursorY + 28,
    fallbackFontSize: 8.5,
    stampDataUrl,
    sigAsset,
  });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(
    "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Chiro, Baha Oromiyaa, Itoophiyaa",
    14,
    pageHeight - 9
  );

  const safeMonth = ethiopianMonth.replace(/[^a-zA-Z0-9_-]+/g, '-');
  const fileName =
    customFileName || `Al-Furqaan-Monthly-Collection-${safeMonth}-${ethiopianYear}-EC.pdf`;
  const blob = doc.output('blob');

  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

function escapeCSV(val: string | number | undefined): string {
  const raw = val === undefined || val === null ? '' : String(val);
  // Neutralize spreadsheet formula prefixes while keeping valid signed phone numbers (+251...) and numeric literals intact
  const isFormulaRisk =
    /^[=@\t\r]/.test(raw) ||
    (/^[+-]/.test(raw) && !/^[+-][\d\s\-()./]+$/.test(raw));
  const safe = isFormulaRisk ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function downloadContributionsCSV(
  contributions: Contribution[],
  customFileName?: string,
  includeTotalRow = false
) {
  const headers = [
    'ReceiptNumber',
    'MemberID',
    'MemberName',
    'AmountETB',
    'EthiopianMonth',
    'EthiopianYear',
    'PaymentMethod',
    'ProofOrReference',
    'Status',
    'Notes',
    'CreatedAt',
  ];
  const rows = contributions.map((c) => [
    escapeCSV(c.receiptNumber),
    escapeCSV(c.memberId),
    escapeCSV(c.memberName),
    escapeCSV(c.amountETB),
    escapeCSV(c.ethiopianMonth),
    escapeCSV(c.ethiopianYear),
    escapeCSV(c.paymentMethod),
    escapeCSV(c.proofFileName || c.transactionReference),
    escapeCSV(c.status),
    escapeCSV(c.notes),
    escapeCSV(c.createdAt),
  ]);

  if (includeTotalRow) {
    const validTotal = contributions
      .filter((c) => c.status !== 'voided')
      .reduce((sum, c) => sum + c.amountETB, 0);
    rows.push([
      'TOTAL',
      '',
      `${contributions.length} records`,
      escapeCSV(validTotal),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    customFileName || `al-furqaan-contributions-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface MembersCsvOptions {
  paidThisMonthIds?: Set<string>;
}

export function buildMembersDirectoryCSV(
  members: Member[],
  pledges: MonthlyPledge[] = [],
  options?: MembersCsvOptions
): string {
  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const hasPaidTracker = Boolean(options?.paidThisMonthIds);

  const headers = [
    'MemberID',
    'FullName',
    'Gender',
    'PhoneNumber',
    'AltPhoneNumber',
    'WhatsAppPhone',
    'TelegramUsername',
    'Email',
    'MemberAccountEmail',
    'Category',
    'City',
    'Kebele',
    'RegistrationDate',
    'RegistrationDateEC',
    'MembershipStatus',
    'PledgeReference',
    'CurrentPledgeStatus',
    'MonthlyPledgeETB',
    ...(hasPaidTracker ? ['PaidThisMonth'] : []),
    'Notes',
    'CreatedAt',
  ];

  const rows = members.map((m) => {
    const pledge = pledgeByMember.get(m.memberId);
    const currentPledgeStatus = pledge
      ? pledge.status
      : m.status === 'suspended'
      ? 'suspended'
      : (Number(m.monthlyPledgeETB) || 0) > 0
      ? 'active'
      : 'none';
    const currentMonthlyAmount = pledge ? pledge.monthlyAmountETB : m.monthlyPledgeETB;
    const regDateRaw = m.registrationDate || m.createdAt || '';
    const regDateEc = regDateRaw
      ? formatEthiopianDate(regDateRaw, { shortYear: false, fallback: '' })
      : '';
    const paidThisMonth = options?.paidThisMonthIds?.has(m.memberId) ? 'Yes' : 'No';

    return [
      escapeCSV(m.memberId),
      escapeCSV(m.fullName),
      escapeCSV(m.gender || 'unspecified'),
      escapeCSV(m.phoneNumber),
      escapeCSV(m.altPhoneNumber || ''),
      escapeCSV(m.whatsappPhone || ''),
      escapeCSV(m.telegramUsername || ''),
      escapeCSV(m.email || ''),
      escapeCSV(m.memberAccountEmail || ''),
      escapeCSV(m.category || 'other'),
      escapeCSV(m.city || ''),
      escapeCSV(m.kebele || ''),
      escapeCSV(m.registrationDate || ''),
      escapeCSV(regDateEc),
      escapeCSV(m.status),
      escapeCSV(pledge?.pledgeReference || ''),
      escapeCSV(currentPledgeStatus),
      escapeCSV(currentMonthlyAmount),
      ...(hasPaidTracker ? [escapeCSV(paidThisMonth)] : []),
      escapeCSV(m.notes || ''),
      escapeCSV(m.createdAt || ''),
    ];
  });

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function downloadMembersCSV(
  members: Member[],
  pledges: MonthlyPledge[] = [],
  customFileName?: string,
  options?: MembersCsvOptions
) {
  const csv = buildMembersDirectoryCSV(members, pledges, options);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    customFileName || `al-furqaan-members-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface MembersDirectoryPdfOptions {
  filterSummary?: string;
  pledges?: MonthlyPledge[];
  fileName?: string;
  scope?: 'complete' | 'filtered';
  paidThisMonthIds?: Set<string>;
}

export function buildMembersDirectoryPdfFileName(
  scope: 'complete' | 'filtered' = 'complete',
  dateIso: string = new Date().toISOString().slice(0, 10)
): string {
  const safeDate = dateIso.replace(/[^0-9-]/g, '').slice(0, 10) || 'report';
  return scope === 'filtered'
    ? `Al-Furqaan-Filtered-Members-Directory-${safeDate}.pdf`
    : `Al-Furqaan-Complete-Members-Directory-${safeDate}.pdf`;
}

export function computeMembersDirectoryPdfSummary(
  members: Member[],
  pledges: MonthlyPledge[] = []
): {
  totalMembers: number;
  activeCount: number;
  inactiveCount: number;
  totalMonthlyPledgeETB: number;
} {
  const activePledgeByMember = new Map<string, MonthlyPledge>();
  for (const p of pledges) {
    if (p.status === 'active') {
      activePledgeByMember.set(p.memberId, p);
    }
  }

  let activeCount = 0;
  let totalMonthlyPledgeETB = 0;

  for (const m of members) {
    if (m.status !== 'inactive' && m.status !== 'suspended') {
      activeCount += 1;
    }
    const activePledge = activePledgeByMember.get(m.memberId);
    const pledgeAmount =
      activePledge && Number.isFinite(activePledge.monthlyAmountETB)
        ? activePledge.monthlyAmountETB
        : Number(m.monthlyPledgeETB) || 0;
    totalMonthlyPledgeETB = addETB(totalMonthlyPledgeETB, pledgeAmount);
  }

  return {
    totalMembers: members.length,
    activeCount,
    inactiveCount: Math.max(0, members.length - activeCount),
    totalMonthlyPledgeETB,
  };
}

export async function downloadMembersPDF(
  members: Member[],
  center: CenterSetting,
  lang: Language = 'om',
  options?: MembersDirectoryPdfOptions
) {
  const t = TRANSLATIONS[lang];
  const scope: 'complete' | 'filtered' = options?.scope ?? 'complete';
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const centerName = sanitizePdfText(center.centerName || t.centerDefaultName);
  const generatedLabel = formatEthiopianDate(new Date(), {
    withMonthName: true,
    asciiSafe: true,
  });

  const directorySubtitle =
    scope === 'filtered'
      ? lang === 'om'
        ? 'Galmee Miseensotaa Calalame Fi Teessoo Quunnamtii'
        : 'Filtered Member Directory & Contact Register'
      : lang === 'om'
      ? 'Galmee Miseensotaa Guutuu Fi Teessoo Quunnamtii'
      : 'Complete Member Directory & Contact Register';

  doc.setProperties({
    title: `${centerName} - ${directorySubtitle}`,
    subject:
      scope === 'filtered'
        ? 'Filtered Member Directory & Contact Details'
        : 'Complete Institutional Member Directory & Contact Register',
    author: centerName,
    creator: 'Al-Furqaan Member Contribution System',
    keywords: 'members, directory, complete, contacts, al-furqaan',
  });

  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl({ opacity: 0.85 }),
    getAlFurqaanDirectorSignature(),
  ]);
  const ayahAsset = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#F3DF9E',
    fontSizePx: 26,
    align: 'center',
    maxWidthPx: 1400,
  });

  // Active pledge map (fallback to member.monthlyPledgeETB)
  const activePledgeByMember = new Map<string, MonthlyPledge>();
  if (options?.pledges) {
    for (const p of options.pledges) {
      if (p.status === 'active') {
        activePledgeByMember.set(p.memberId, p);
      }
    }
  }

  const summary = computeMembersDirectoryPdfSummary(members, options?.pledges);
  const activeCount = summary.activeCount;
  const totalMonthlyPledge = summary.totalMonthlyPledgeETB;

  const tableRows = members.map((m, idx) => {
    const activePledge = activePledgeByMember.get(m.memberId);
    const pledgeAmount =
      activePledge && Number.isFinite(activePledge.monthlyAmountETB)
        ? activePledge.monthlyAmountETB
        : Number(m.monthlyPledgeETB) || 0;

    const phones = [m.phoneNumber, m.altPhoneNumber ? `Alt: ${m.altPhoneNumber}` : '']
      .filter(Boolean)
      .join('\n');
    const socials = [
      m.whatsappPhone ? `WA: ${m.whatsappPhone}` : '',
      m.telegramUsername ? `TG: ${m.telegramUsername}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const location = [m.city, m.kebele].filter(Boolean).join(' / ') || '-';
    const regRaw = m.registrationDate || (m.createdAt ? m.createdAt.slice(0, 10) : '');
    const regDate = regRaw ? regRaw.slice(0, 10) : '-';

    return [
      String(idx + 1),
      sanitizePdfText(m.memberId),
      sanitizePdfText(m.fullName),
      sanitizePdfText(phones || '-'),
      sanitizePdfText(socials || '-'),
      sanitizePdfText(m.email || m.memberAccountEmail || '-'),
      sanitizePdfText(location),
      sanitizePdfText(t.memberCategories[m.category || 'other'] || m.category || '-'),
      sanitizePdfText(t.status[m.status] || m.status),
      formatETB(pledgeAmount),
      regDate,
    ];
  });

  // Top Quranic Ayah Bar (Page 1)
  doc.setFillColor(7, 21, 43);
  doc.rect(0, 0, pageWidth, 8.5, 'F');
  if (ayahAsset) {
    const ayahH = 5.4;
    const ayahW = Math.min(pageWidth - 24, ayahH * ayahAsset.aspectRatio);
    doc.addImage(ayahAsset.dataUrl, 'PNG', (pageWidth - ayahW) / 2, 1.5, ayahW, ayahH);
  }
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 8.5, pageWidth, 0.8, 'F');

  // Deep Navy Institutional Banner (Page 1)
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 9.3, pageWidth, 27.5, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 36.8, pageWidth, 0.9, 'F');

  if (logoDataUrl) {
    doc.setDrawColor(212, 175, 55);
    doc.setLineWidth(0.55);
    doc.circle(23, 23, 10.6, 'S');
    doc.addImage(logoDataUrl, 'PNG', 13.2, 13.2, 19.6, 19.6);
  }

  const textX = logoDataUrl ? 37.5 : marginX;
  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(centerName, textX, 18.2);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(sanitizePdfText(directorySubtitle), textX, 25);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  const contactMeta = [
    center.phone,
    center.email,
    'Chiro, Baha Oromiyaa',
    generatedLabel,
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(sanitizePdfText(contactMeta), textX, 31.2);

  // Executive KPI Strip on right side of banner
  const kpiX = pageWidth - marginX - 80;
  doc.setFillColor(18, 46, 84);
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.3);
  doc.roundedRect(kpiX, 13, 80, 20, 1.8, 1.8, 'FD');

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.text(
    lang === 'om' ? 'MISEENSOTA' : 'TOTAL',
    kpiX + 13.5,
    18.5,
    { align: 'center' }
  );
  doc.text(
    lang === 'om' ? 'SOCHII IRRA' : 'ACTIVE',
    kpiX + 34.5,
    18.5,
    { align: 'center' }
  );
  doc.text(
    lang === 'om' ? "WAADAA JI'AA" : 'MONTHLY PLEDGE',
    kpiX + 61.5,
    18.5,
    { align: 'center' }
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(String(members.length), kpiX + 13.5, 27.2, { align: 'center' });
  doc.setTextColor(110, 231, 183);
  doc.text(String(activeCount), kpiX + 34.5, 27.2, { align: 'center' });
  doc.setTextColor(253, 224, 71);
  doc.setFontSize(8.5);
  doc.text(formatETB(totalMonthlyPledge), kpiX + 61.5, 27.2, { align: 'center' });

  // Scope & Filter Context Strip
  const filterText = sanitizePdfText(
    options?.filterSummary ||
      (scope === 'complete'
        ? lang === 'om'
          ? `Ulaagaa: Galmee Miseensotaa Guutuu (${members.length} Miseensota)`
          : `Scope: Complete Member Directory (${members.length} Members)`
        : lang === 'om'
        ? `Gingilchaa: Miseensota Calalaman (${members.length})`
        : `Filter: Filtered Members (${members.length})`)
  );
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, 40.5, pageWidth - marginX * 2, 7.6, 1.2, 1.2, 'FD');
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  const clippedFilter =
    filterText.length > 160 ? `${filterText.slice(0, 157)}...` : filterText;
  doc.text(clippedFilter, marginX + 3.5, 45.4);

  autoTable(doc, {
    startY: 51,
    margin: { top: 20, left: marginX, right: marginX, bottom: 16 },
    theme: 'grid',
    styles: {
      fontSize: 7.3,
      cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 2 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.3,
      halign: 'left',
      lineColor: [11, 31, 58],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [11, 31, 58],
      fontStyle: 'bold',
      fontSize: 7.5,
      lineColor: [191, 219, 254],
      lineWidth: 0.3,
    },
    showFoot: 'lastPage',
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22, fontStyle: 'bold', textColor: [11, 31, 58] },
      2: { cellWidth: 36, fontStyle: 'bold' },
      3: { cellWidth: 30 },
      4: { cellWidth: 28 },
      5: { cellWidth: 34 },
      6: { cellWidth: 26 },
      7: { cellWidth: 22 },
      8: { cellWidth: 19, halign: 'center' },
      9: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      10: { cellWidth: 22, halign: 'center' },
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        lang === 'om' ? 'Bilbila / Dabalata' : 'Phone / Alt',
        'WhatsApp / TG',
        lang === 'om' ? 'Imeelii' : 'Email',
        lang === 'om' ? 'Magaalaa / Ganda' : 'Location',
        sanitizePdfText(t.labels.category),
        sanitizePdfText(t.labels.memberStatusLabel),
        sanitizePdfText(t.labels.monthlyPledge),
        lang === 'om' ? 'Guyyaa Galmee' : 'Reg. Date',
      ],
    ],
    body: tableRows,
    foot: [
      [
        '',
        '',
        sanitizePdfText(
          lang === 'om'
            ? `IDA'AMA (${members.length} Miseensota)`
            : `TOTAL (${members.length} Members)`
        ),
        '',
        '',
        '',
        '',
        '',
        sanitizePdfText(
          lang === 'om' ? `${activeCount} Sochii Irra` : `${activeCount} Active`
        ),
        formatETB(totalMonthlyPledge),
        '',
      ],
    ],
    didDrawPage: (data) => {
      // Compact institutional branding header on continuation pages (page 2+)
      if (data.pageNumber > 1) {
        doc.setFillColor(11, 31, 58);
        doc.rect(0, 0, pageWidth, 13.5, 'F');
        doc.setFillColor(212, 175, 55);
        doc.rect(0, 13.5, pageWidth, 0.7, 'F');
        if (logoDataUrl) {
          doc.addImage(logoDataUrl, 'PNG', marginX, 1.8, 9.8, 9.8);
        }
        const hx = logoDataUrl ? marginX + 12.5 : marginX;
        doc.setTextColor(231, 213, 172);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text(centerName, hx, 6.4);
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.text(sanitizePdfText(directorySubtitle), hx, 10.9);
        doc.setTextColor(203, 213, 225);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.text(sanitizePdfText(generatedLabel), pageWidth - marginX, 8.2, {
          align: 'right',
        });
      }

      const footerY = pageHeight - 7.5;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.text(
        sanitizePdfText(`${centerName}  |  Chiro, Baha Oromiyaa  |  ${generatedLabel}`),
        marginX,
        footerY
      );
    },
  });

  // Institutional Certification, Bank Details, Official Stamp & Signature Block
  const lastTableEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;
  let certY = lastTableEndY + 7;
  const certBlockH = 34;

  if (certY + certBlockH > pageHeight - 13) {
    doc.addPage('a4', 'landscape');
    doc.setFillColor(11, 31, 58);
    doc.rect(0, 0, pageWidth, 13.5, 'F');
    doc.setFillColor(212, 175, 55);
    doc.rect(0, 13.5, pageWidth, 0.7, 'F');
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', marginX, 1.8, 9.8, 9.8);
    }
    const hx = logoDataUrl ? marginX + 12.5 : marginX;
    doc.setTextColor(231, 213, 172);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(centerName, hx, 6.4);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.text(sanitizePdfText(directorySubtitle), hx, 10.9);
    doc.setTextColor(203, 213, 225);
    doc.setFontSize(7.2);
    doc.text(sanitizePdfText(generatedLabel), pageWidth - marginX, 8.2, {
      align: 'right',
    });

    const footerY = pageHeight - 7.5;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.text(
      sanitizePdfText(`${centerName}  |  Chiro, Baha Oromiyaa  |  ${generatedLabel}`),
      marginX,
      footerY
    );
    certY = 22;
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, certY, pageWidth - marginX * 2, certBlockH, 2, 2, 'FD');

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? 'Mirkaneessa Galmee Dhaabbataa'
        : 'Official Directory Certification'
    ),
    marginX + 4,
    certY + 6.5
  );

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `Galmeen kun ${members.length} miseensota (${activeCount} sochii irra, ${summary.inactiveCount} hin sochoone/dhorkaman) of keessatti qabata. Ida'amni waadaa ji'aa ${formatETB(totalMonthlyPledge)} dha.`
        : `This register covers ${members.length} member record(s) (${activeCount} active, ${summary.inactiveCount} inactive/suspended) with total monthly pledges of ${formatETB(totalMonthlyPledge)}.`
    ),
    marginX + 4,
    certY + 12.2,
    { maxWidth: 175 }
  );

  if (center.bankAccountDetails) {
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(6.8);
    doc.text(
      sanitizePdfText(
        `${lang === 'om' ? 'Baankii' : 'Bank'}: ${center.bankAccountDetails}`
      ),
      marginX + 4,
      certY + 21.5,
      { maxWidth: 175 }
    );
  }

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(6.6);
  doc.text(
    sanitizePdfText(
      `${centerName}  |  ${[center.phone, center.email].filter(Boolean).join('  |  ')}`
    ),
    marginX + 4,
    certY + 28.5
  );

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - marginX - 30,
    stampY: certY + 2,
    stampSize: 21,
    sigWidth: 36,
    fallbackRightX: pageWidth - marginX - 4,
    fallbackY: certY + 27,
    fallbackFontSize: 7.2,
    stampDataUrl,
    sigAsset,
  });

  // Update page numbers on all pages after document completes
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    const footerY = pageHeight - 7.5;
    doc.setFillColor(255, 255, 255);
    doc.rect(pageWidth - marginX - 38, footerY - 3.2, 38.5, 5, 'F');
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.text(
      lang === 'om'
        ? `Fuula ${p} / ${totalPages}`
        : `Page ${p} of ${totalPages}`,
      pageWidth - marginX,
      footerY,
      { align: 'right' }
    );
  }

  doc.save(
    options?.fileName || buildMembersDirectoryPdfFileName(scope)
  );
}

export interface MemberSummaryReportRow {
  member: Member;
  memberName: string;
  memberId: string;
  phoneNumber: string;
  monthlyPledgeETB: number;
  annualPledgeETB: number;
  monthsParticipated: number;
  paidMonths: string[];
  monthAmounts: Record<string, number>;
  totalContributedETB: number;
  remainingPledgeETB: number;
  pastElapsedMonthsCount: number;
  missedPastMonthsCount: number;
  missedPastPledgeTotalETB: number;
}

export function computeMemberSummaryRows(
  members: Member[],
  contributions: Contribution[],
  ethiopianYear: number,
  nowEth: { month: string; year: number; day?: number; monthNumber?: number } = getCurrentEthiopianDate()
): MemberSummaryReportRow[] {
  const paidByMember = new Map<string, Contribution[]>();
  contributions.forEach((c) => {
    if (
      c.ethiopianYear === ethiopianYear &&
      (c.status === 'completed' || c.status === 'verified')
    ) {
      const existing = paidByMember.get(c.memberId) || [];
      existing.push(c);
      paidByMember.set(c.memberId, existing);
    }
  });

  return members.map((member) => {
    const memberPayments = paidByMember.get(member.memberId) || [];
    const monthAmounts: Record<string, number> = {};
    let totalContributedETB = 0;

    memberPayments.forEach((p) => {
      totalContributedETB += p.amountETB;
      monthAmounts[p.ethiopianMonth] = (monthAmounts[p.ethiopianMonth] || 0) + p.amountETB;
    });

    const paidMonths = ETHIOPIAN_MONTHS.filter((m) => (monthAmounts[m] || 0) > 0);
    const monthlyPledgeETB = Number(member.monthlyPledgeETB) || 0;
    const annualPledgeETB = monthlyPledgeETB * 12;
    const remainingPledgeETB = Math.max(0, annualPledgeETB - totalContributedETB);
    const pastUnpaid = computeMemberPastMonthsUnpaidSummary({
      member,
      monthAmounts,
      ethiopianYear,
      nowEth,
    });

    return {
      member,
      memberName: member.fullName,
      memberId: member.memberId,
      phoneNumber: member.phoneNumber || '',
      monthlyPledgeETB,
      annualPledgeETB,
      monthsParticipated: paidMonths.length,
      paidMonths,
      monthAmounts,
      totalContributedETB,
      remainingPledgeETB,
      pastElapsedMonthsCount: pastUnpaid.pastElapsedMonthsCount,
      missedPastMonthsCount: pastUnpaid.missedPastMonthsCount,
      missedPastPledgeTotalETB: pastUnpaid.missedPastPledgeTotalETB,
    };
  });
}

export interface BuiltMemberReportPDF {
  blob: Blob;
  fileName: string;
  save: () => void;
}

export async function buildMemberGeneralReportPDF(params: {
  rows: MemberSummaryReportRow[];
  center: CenterSetting;
  ethiopianYear: number;
  singleMember?: MemberSummaryReportRow | null;
  yearTrendRows?: RollingMonthPerformancePoint[];
  lang?: Language;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    rows,
    center,
    ethiopianYear,
    singleMember,
    yearTrendRows = [],
    lang = 'om',
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const mr = t.memberReport;
  const isSingle = Boolean(singleMember);
  const currentEth = getCurrentEthiopianDate();
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);
  const headerAyahAsset = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#F3DF9E',
    fontSizePx: 28,
    align: 'center',
    maxWidthPx: 1450,
  });
  const footerAyahAsset = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#0B1F3A',
    fontSizePx: 24,
    align: 'center',
    maxWidthPx: 1350,
  });

  // Top Quranic Ayah Bar over Islamic Corporate Header (0..8mm)
  doc.setFillColor(8, 23, 44);
  doc.rect(0, 0, pageWidth, 8, 'F');
  if (headerAyahAsset) {
    const ayahH = 5.6;
    const ayahW = Math.min(pageWidth - 24, ayahH * headerAyahAsset.aspectRatio);
    doc.addImage(
      headerAyahAsset.dataUrl,
      'PNG',
      (pageWidth - ayahW) / 2,
      1.2,
      ayahW,
      ayahH
    );
  }
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.35);
  doc.line(0, 8, pageWidth, 8);

  // Deep Navy + Royal Blue Islamic Corporate Header Banner (8..30.5mm)
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 8, pageWidth, 22.5, 'F');
  // Royal Blue right accent panel
  doc.setFillColor(30, 58, 138);
  doc.rect(pageWidth - 74, 8, 74, 22.5, 'F');
  // Gold bottom border accent
  doc.setFillColor(198, 161, 91);
  doc.rect(0, 30.5, pageWidth, 0.7, 'F');

  const textX = logoDataUrl ? 34 : 14;
  if (logoDataUrl) {
    // Gold halo ring behind logo
    doc.setDrawColor(212, 175, 55);
    doc.setLineWidth(0.45);
    doc.circle(22, 19.25, 8.7, 'S');
    doc.addImage(logoDataUrl, 'PNG', 13.6, 10.85, 16.8, 16.8);
  }

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text(
    sanitizePdfText(
      `${center.centerName || mr.stampLine1}  |  ${mr.stampLine2}`.toUpperCase()
    ),
    textX,
    13.8
  );

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.2);
  doc.text(
    sanitizePdfText(
      lang === 'en'
        ? isSingle
          ? 'Al-Furqaan Member Annual Financial Contribution Statement'
          : 'Al-Furqaan Supporters Annual Financial Summary'
        : 'Gabaasa Walii-galaa Miseensa Deeggaraa Al-Furqaan'
    ),
    textX,
    20.2
  );

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(
    sanitizePdfText(
      `Chiro, Baha Oromiyaa, Itoophiyaa${center.phone ? `  |  ${center.phone}` : ''}`
    ),
    textX,
    26.2
  );

  // Header Right Info Box (Ethiopian Year & Issue Date)
  doc.setFillColor(8, 23, 44);
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.28);
  doc.roundedRect(pageWidth - 68, 11, 54, 16.5, 1.5, 1.5, 'FD');

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.text(sanitizePdfText(t.labels.ethiopianYear.toUpperCase()), pageWidth - 17, 15.2, {
    align: 'right',
  });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`${ethiopianYear} E.C.`, pageWidth - 17, 20.8, { align: 'right' });
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text(
    sanitizePdfText(
      formatEthiopianDate(new Date(), { withMonthName: true, asciiSafe: true })
    ),
    pageWidth - 17,
    25.4,
    { align: 'right' }
  );

  let cursorY = 33.5;

  if (isSingle && singleMember) {
    const m = singleMember.member;
    const categoryText =
      t.memberCategories[m.category || 'other'] || m.category || '-';
    const genderText = mr.genderLabels[m.gender || 'unspecified'] || '-';
    const statusText = t.status[m.status] || m.status || '-';
    const addressText = [m.city, m.kebele].filter(Boolean).join(' / ') || '-';
    const emailText =
      [m.email, m.memberAccountEmail]
        .filter((v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i)
        .join(' / ') || '-';
    const regSource = m.registrationDate || m.createdAt;
    const regDateText = regSource
      ? formatEthiopianDate(regSource, { withMonthName: true, asciiSafe: true })
      : '-';
    const paymentStanding =
      singleMember.missedPastMonthsCount === 0 && singleMember.monthsParticipated > 0
        ? lang === 'om'
          ? 'Haala Gaarii'
          : 'Good Standing'
        : singleMember.missedPastMonthsCount > 0
        ? lang === 'om'
          ? 'Hordoffii Barbaada'
          : 'Past Due'
        : statusText;

    // 1. Member Identity Ribbon (33.5..42mm)
    doc.setFillColor(244, 246, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(14, cursorY, pageWidth - 28, 8.8, 1.4, 1.4, 'FD');

    doc.setTextColor(11, 31, 58);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(sanitizePdfText(singleMember.memberName), 17.5, cursorY + 5.7);

    doc.setTextColor(30, 58, 138);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(
      sanitizePdfText(
        `ID: ${singleMember.memberId}   |   ${singleMember.phoneNumber || '-'}   |   ${categoryText}${
          m.city ? `   |   ${m.city}` : ''
        }`
      ),
      92,
      cursorY + 5.6
    );

    doc.setTextColor(11, 31, 58);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text(
      sanitizePdfText(`${statusText} (${paymentStanding})`),
      pageWidth - 17.5,
      cursorY + 5.6,
      { align: 'right' }
    );

    cursorY += 10.6;

    // 2. Financial Dashboard KPI Cards (5 Cards across Landscape Width: 44.1..57.6mm)
    const kpiGap = 3.2;
    const kpiW = (pageWidth - 28 - kpiGap * 4) / 5;
    const kpiH = 13.4;
    const singleKpis = [
      {
        label: sanitizePdfText(mr.columns.monthlyPledge),
        value: formatETB(singleMember.monthlyPledgeETB),
        sub: sanitizePdfText(statusText),
        topBar: [11, 31, 58] as [number, number, number],
        valueColor: [11, 31, 58] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.columns.annualPledge),
        value: formatETB(singleMember.annualPledgeETB),
        sub: `12 x ${formatETB(singleMember.monthlyPledgeETB)}`,
        topBar: [30, 58, 138] as [number, number, number],
        valueColor: [30, 58, 138] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.columns.totalContributed),
        value: formatETB(singleMember.totalContributedETB),
        sub: `${singleMember.monthsParticipated} / 12 ${sanitizePdfText(mr.monthsUnit)}`,
        topBar: [22, 134, 91] as [number, number, number],
        valueColor: [6, 95, 70] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.columns.remainingPledge),
        value: formatETB(singleMember.remainingPledgeETB),
        sub: sanitizePdfText(
          `${mr.columns.missedPastPledgeTotal}: ${formatETB(singleMember.missedPastPledgeTotalETB)}`
        ),
        topBar: [198, 161, 91] as [number, number, number],
        valueColor: [146, 64, 14] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.columns.missedPastMonthsShort),
        value: `${singleMember.missedPastMonthsCount} / ${singleMember.pastElapsedMonthsCount} ${sanitizePdfText(mr.monthsUnit)}`,
        sub: sanitizePdfText(paymentStanding),
        topBar: (singleMember.missedPastMonthsCount > 0 ? [190, 18, 60] : [198, 161, 91]) as [
          number,
          number,
          number
        ],
        valueColor: (singleMember.missedPastMonthsCount > 0 ? [190, 18, 60] : [6, 95, 70]) as [
          number,
          number,
          number
        ],
      },
    ];

    singleKpis.forEach((card, idx) => {
      const cx = 14 + idx * (kpiW + kpiGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.22);
      doc.roundedRect(cx, cursorY, kpiW, kpiH, 1.3, 1.3, 'FD');

      doc.setFillColor(card.topBar[0], card.topBar[1], card.topBar[2]);
      doc.rect(cx, cursorY, kpiW, 1.2, 'F');

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.text(card.label, cx + 2.6, cursorY + 4.3, { maxWidth: kpiW - 5 });

      doc.setTextColor(card.valueColor[0], card.valueColor[1], card.valueColor[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.4);
      doc.text(card.value, cx + 2.6, cursorY + 9.2);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.text(card.sub, cx + 2.6, cursorY + 12.2, { maxWidth: kpiW - 5 });
    });

    cursorY += kpiH + 2.8;

    // 3. Landscape 2-Column Content Split: Left Member Details (105mm) + Right 12-Month Table (160mm)
    const splitStartY = cursorY;
    const leftColW = 104;
    const rightColX = 14 + leftColW + 4;
    const rightColW = pageWidth - 14 - rightColX;

    autoTable(doc, {
      startY: splitStartY,
      margin: { left: 14, right: pageWidth - (14 + leftColW) },
      tableWidth: leftColW,
      theme: 'grid',
      headStyles: {
        fillColor: [11, 31, 58],
        textColor: [243, 223, 158],
        fontSize: 7.1,
        fontStyle: 'bold',
        cellPadding: 1.2,
      },
      bodyStyles: {
        fontSize: 6.9,
        textColor: [15, 23, 42],
        cellPadding: 1.08,
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 33, fillColor: [244, 246, 249], textColor: [30, 58, 138] },
        1: { cellWidth: leftColW - 33 },
      },
      head: [[sanitizePdfText(mr.memberDetailsTitle), singleMember.memberId]],
      body: [
        [sanitizePdfText(t.labels.phone), sanitizePdfText(singleMember.phoneNumber || '-')],
        [sanitizePdfText(mr.altPhone), sanitizePdfText(m.altPhoneNumber || '-')],
        [sanitizePdfText(mr.gender), sanitizePdfText(genderText)],
        [sanitizePdfText(mr.category), sanitizePdfText(categoryText)],
        [sanitizePdfText(mr.addressLocation), sanitizePdfText(addressText)],
        [sanitizePdfText(mr.halqa), sanitizePdfText(m.halqa || '-')],
        [sanitizePdfText(mr.regDate), sanitizePdfText(regDateText)],
        [sanitizePdfText(mr.email), sanitizePdfText(emailText)],
        [sanitizePdfText(mr.notes), sanitizePdfText(m.notes || '-')],
      ],
    });
    const leftEndY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        splitStartY + 52);

    // Right Column: 12-Month Structured Payment History Table
    const formatPdfMonthStatus = (
      paid: boolean,
      pastUnpaid: boolean,
      beforeReg: boolean
    ) =>
      beforeReg
        ? ''
        : paid
        ? lang === 'om'
          ? 'Kafaleera'
          : 'Paid'
        : pastUnpaid
        ? lang === 'om'
          ? 'Hin Kaffale'
          : 'Unpaid (Past)'
        : lang === 'om'
        ? 'Eegama'
        : 'Pending';

    const eligibleMonthsCount = ETHIOPIAN_MONTHS.filter(
      (month) =>
        (singleMember.monthAmounts[month] || 0) > 0 ||
        !isPeriodBeforeMemberRegistration(singleMember.member, ethiopianYear, month)
    ).length;

    const monthTableBody = ETHIOPIAN_MONTHS.slice(0, 6).map((leftMonth, idx) => {
      const rightMonth = ETHIOPIAN_MONTHS[idx + 6];
      const leftAmt = singleMember.monthAmounts[leftMonth] || 0;
      const rightAmt = singleMember.monthAmounts[rightMonth] || 0;
      const leftPaid = leftAmt > 0;
      const rightPaid = rightAmt > 0;
      const leftBeforeReg =
        !leftPaid && isPeriodBeforeMemberRegistration(singleMember.member, ethiopianYear, leftMonth);
      const rightBeforeReg =
        !rightPaid && isPeriodBeforeMemberRegistration(singleMember.member, ethiopianYear, rightMonth);
      const leftPastUnpaid =
        !leftPaid &&
        !leftBeforeReg &&
        singleMember.monthlyPledgeETB > 0 &&
        isElapsedOrCurrentPastDay20Period(ethiopianYear, leftMonth, currentEth);
      const rightPastUnpaid =
        !rightPaid &&
        !rightBeforeReg &&
        singleMember.monthlyPledgeETB > 0 &&
        isElapsedOrCurrentPastDay20Period(ethiopianYear, rightMonth, currentEth);

      return [
        String(idx + 1),
        leftMonth,
        formatPdfMonthStatus(leftPaid, leftPastUnpaid, leftBeforeReg),
        leftBeforeReg ? '' : leftPaid ? formatETB(leftAmt) : '-',
        String(idx + 7),
        rightMonth,
        formatPdfMonthStatus(rightPaid, rightPastUnpaid, rightBeforeReg),
        rightBeforeReg ? '' : rightPaid ? formatETB(rightAmt) : '-',
      ];
    });

    autoTable(doc, {
      startY: splitStartY,
      margin: { left: rightColX, right: 14 },
      tableWidth: rightColW,
      theme: 'grid',
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontSize: 7,
        fontStyle: 'bold',
        cellPadding: 1.2,
      },
      bodyStyles: {
        fontSize: 6.9,
        textColor: [15, 23, 42],
        cellPadding: 1.15,
      },
      footStyles: {
        fillColor: [244, 246, 249],
        textColor: [11, 31, 58],
        fontStyle: 'bold',
        fontSize: 7,
        cellPadding: 1.15,
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8, textColor: [100, 116, 139] },
        1: { fontStyle: 'bold', cellWidth: 23 },
        2: { cellWidth: 24 },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 25 },
        4: { halign: 'center', cellWidth: 8, textColor: [100, 116, 139] },
        5: { fontStyle: 'bold', cellWidth: 23 },
        6: { cellWidth: 24 },
        7: { halign: 'right', fontStyle: 'bold', cellWidth: rightColW - 135 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && (data.column.index === 2 || data.column.index === 6)) {
          const val = String(data.cell.raw || '');
          if (val === 'Kafaleera' || val === 'Paid') {
            data.cell.styles.textColor = [6, 95, 70];
            data.cell.styles.fontStyle = 'bold';
          } else if (
            val.includes('Hin Kaffale') ||
            val.includes('Hin Kaffalamin') ||
            val.includes('Unpaid')
          ) {
            data.cell.styles.textColor = [190, 18, 60];
            data.cell.styles.fontStyle = 'bold';
          } else {
            data.cell.styles.textColor = [148, 163, 184];
          }
        }
      },
      head: [
        [
          '#',
          sanitizePdfText(`${mr.monthlyBreakdownTitle} (${ethiopianYear} E.C.)`),
          sanitizePdfText(t.labels.statusLabel),
          sanitizePdfText(t.labels.amountETB),
          '#',
          sanitizePdfText(t.labels.ethiopianMonth),
          sanitizePdfText(t.labels.statusLabel),
          sanitizePdfText(t.labels.amountETB),
        ],
      ],
      body: monthTableBody,
      foot: [
        [
          '',
          sanitizePdfText(`${singleMember.monthsParticipated} / ${eligibleMonthsCount} ${mr.monthsUnit}`),
          sanitizePdfText(
            `${mr.columns.missedPastMonthsShort}: ${singleMember.missedPastMonthsCount}/${singleMember.pastElapsedMonthsCount}`
          ),
          '',
          '',
          sanitizePdfText(mr.columns.totalContributed),
          '',
          formatETB(singleMember.totalContributedETB),
        ],
      ],
    });
    const rightEndY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        splitStartY + 52);

    cursorY = Math.max(leftEndY, rightEndY) + 3;
  } else {
    // Filtered Multi-Member Summary Cards + Table
    const totalAnnual = rows.reduce((s, r) => s + r.annualPledgeETB, 0);
    const totalPaid = rows.reduce((s, r) => s + r.totalContributedETB, 0);
    const totalRemaining = rows.reduce((s, r) => s + r.remainingPledgeETB, 0);
    const totalMissedPast = rows.reduce((s, r) => s + r.missedPastPledgeTotalETB, 0);

    const cardGap = 3.5;
    const cardW = (pageWidth - 28 - cardGap * 4) / 5;
    const summaryCards = [
      {
        label: sanitizePdfText(mr.summaryMembersCount),
        value: String(rows.length),
        accent: [11, 31, 58] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.summaryAnnualTotal),
        value: formatETB(totalAnnual),
        accent: [30, 58, 138] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.summaryCollectedTotal),
        value: formatETB(totalPaid),
        accent: [6, 95, 70] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.summaryMissedPastTotal),
        value: formatETB(totalMissedPast),
        accent: [190, 18, 60] as [number, number, number],
      },
      {
        label: sanitizePdfText(mr.summaryRemainingTotal),
        value: formatETB(totalRemaining),
        accent: [180, 83, 9] as [number, number, number],
      },
    ];

    summaryCards.forEach((card, idx) => {
      const cx = 14 + idx * (cardW + cardGap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(cx, cursorY, cardW, 13, 1.5, 1.5, 'FD');

      doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
      doc.rect(cx, cursorY, cardW, 1.1, 'F');

      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.text(card.label, cx + 3, cursorY + 4.8);

      doc.setTextColor(card.accent[0], card.accent[1], card.accent[2]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.2);
      doc.text(card.value, cx + 3, cursorY + 10.4);
    });

    autoTable(doc, {
      startY: cursorY + 15.5,
      margin: { left: 14, right: 14 },
      theme: 'striped',
      headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontSize: 7.4, cellPadding: 1.4 },
      bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59], valign: 'top', cellPadding: 1.3 },
      footStyles: {
        fillColor: [244, 246, 249],
        textColor: [11, 31, 58],
        fontStyle: 'bold',
        fontSize: 7.4,
      },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 38 },
        2: { cellWidth: 56 },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'center' },
        6: { halign: 'center' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
      },
      head: [
        [
          'Koodii',
          'Maqaa & Bilbila',
          sanitizePdfText(mr.memberProfileColumn),
          "Raawwii Waadaa Ji'aa",
          'Waadaa Waggaa',
          "Ji'oota",
          sanitizePdfText(mr.columns.missedPastMonthsShort),
          sanitizePdfText(mr.columns.missedPastPledgeTotal),
          sanitizePdfText('Ida’ama Hirmaate'),
          'Haftee Waadaa',
        ],
      ],
      body: rows.map((r) => {
        const m = r.member;
        const phones = [r.phoneNumber, m.altPhoneNumber].filter(Boolean).join(' / ');
        const cat = t.memberCategories[m.category || 'other'] || m.category || '';
        const gen =
          m.gender && m.gender !== 'unspecified'
            ? mr.genderLabels[m.gender]
            : '';
        const stat = t.status[m.status] || m.status;
        const loc = [m.city, m.kebele].filter(Boolean).join(' / ');
        const regSource = m.registrationDate || m.createdAt;
        const regDateStr = regSource ? formatEthiopianDate(regSource) : '';
        const emailText = m.email || m.memberAccountEmail || '';
        const profileLines = [
          [cat, gen, stat].filter(Boolean).join(' · '),
          [loc, m.halqa ? `Halqaa: ${m.halqa}` : ''].filter(Boolean).join(' · '),
          [regDateStr ? `Galmee: ${regDateStr}` : '', emailText]
            .filter(Boolean)
            .join(' · '),
          m.notes ? m.notes : '',
        ]
          .filter(Boolean)
          .join('\n');

        return [
          r.memberId,
          sanitizePdfText(phones ? `${r.memberName}\n${phones}` : r.memberName),
          sanitizePdfText(profileLines || '-'),
          formatETB(r.monthlyPledgeETB),
          formatETB(r.annualPledgeETB),
          `${r.monthsParticipated} / 12`,
          `${r.missedPastMonthsCount} / ${r.pastElapsedMonthsCount}`,
          formatETB(r.missedPastPledgeTotalETB),
          formatETB(r.totalContributedETB),
          formatETB(r.remainingPledgeETB),
        ];
      }),
      foot: [
        [
          'WALIIGALA',
          `${rows.length} Miseensota`,
          '',
          '',
          formatETB(totalAnnual),
          '',
          '',
          formatETB(totalMissedPast),
          formatETB(totalPaid),
          formatETB(totalRemaining),
        ],
      ],
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        cursorY + 60) + 5;

    if (yearTrendRows.length > 0) {
      if (cursorY > pageHeight - 75) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.text(
        sanitizePdfText(`${mr.pdfMonthlySummaryTitle} (${ethiopianYear} E.C.)`),
        14,
        cursorY
      );

      const yearTotalExpected = yearTrendRows.reduce((s, p) => s + p.expectedETB, 0);
      const yearTotalCollected = yearTrendRows.reduce((s, p) => s + p.collectedETB, 0);
      const yearTotalPending = yearTrendRows.reduce((s, p) => s + p.pendingETB, 0);
      const yearOverallRate =
        yearTotalExpected > 0
          ? Math.min(100, Math.round((yearTotalCollected / yearTotalExpected) * 1000) / 10)
          : 0;

      autoTable(doc, {
        startY: cursorY + 2,
        margin: { left: 14, right: 14 },
        theme: 'grid',
        headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 7.3, cellPadding: 1.2 },
        bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59], cellPadding: 1.15 },
        footStyles: {
          fillColor: [244, 246, 249],
          textColor: [11, 31, 58],
          fontStyle: 'bold',
          fontSize: 7.3,
        },
        columnStyles: {
          0: { cellWidth: 42 },
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right', cellWidth: 24 },
        },
        head: [
          [
            "Ji'a / Month",
            sanitizePdfText(mr.trendChartExpected),
            sanitizePdfText(mr.trendChartCollected),
            sanitizePdfText(mr.trendChartPending),
            sanitizePdfText(mr.collectionRateLabel),
          ],
        ],
        body: yearTrendRows.map((pt) => [
          sanitizePdfText(pt.fullLabel),
          formatETB(pt.expectedETB),
          formatETB(pt.collectedETB),
          formatETB(pt.pendingETB),
          `${pt.collectionRatePct}%`,
        ]),
        foot: [
          [
            `WALIIGALA (${ethiopianYear} E.C.)`,
            formatETB(yearTotalExpected),
            formatETB(yearTotalCollected),
            formatETB(yearTotalPending),
            `${yearOverallRate}%`,
          ],
        ],
      });

      cursorY =
        ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
          cursorY + 52) + 5;
    }
  }

  // Keep single-member statement strictly on 1 A4 landscape page; paginate multi-member if needed
  const bankSectionHeight = 26;
  const bankFooterGap = 2.8;
  const galataHeight = 35;
  const footerReservedHeight = bankSectionHeight + bankFooterGap + galataHeight + 10;
  if (!isSingle && cursorY > pageHeight - footerReservedHeight) {
    doc.addPage();
    cursorY = 16;
  } else if (isSingle && cursorY > pageHeight - footerReservedHeight) {
    cursorY = pageHeight - footerReservedHeight;
  }

  // Official Donation Bank Accounts in Separate Clearly Labeled Columns (6 Columns: 2x3 rows)
  const bankBoxWidth = pageWidth - 28;
  doc.setFillColor(11, 31, 58);
  doc.rect(14, cursorY, bankBoxWidth, 5, 'F');
  doc.setTextColor(243, 223, 158);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text(sanitizePdfText(mr.bankAccountsTitle.toUpperCase()), 17, cursorY + 3.4);
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(sanitizePdfText(mr.bankAccountsSubtitle), pageWidth - 17, cursorY + 3.4, {
    align: 'right',
  });

  const bankRowsData = [0, 1, 2].map((rowIdx) => {
    const leftAcct = AL_FURQAAN_BANK_ACCOUNTS[rowIdx * 2];
    const rightAcct = AL_FURQAAN_BANK_ACCOUNTS[rowIdx * 2 + 1];
    return [
      sanitizePdfText(leftAcct?.bankShortName || '-'),
      leftAcct?.accountNumber || '-',
      sanitizePdfText(leftAcct?.accountName || '-'),
      sanitizePdfText(rightAcct?.bankShortName || '-'),
      rightAcct?.accountNumber || '-',
      sanitizePdfText(rightAcct?.accountName || '-'),
    ];
  });

  autoTable(doc, {
    startY: cursorY + 5,
    margin: { left: 14, right: 14 },
    tableWidth: bankBoxWidth,
    theme: 'grid',
    headStyles: {
      fillColor: [244, 246, 249],
      textColor: [30, 58, 138],
      fontSize: 6.5,
      fontStyle: 'bold',
      cellPadding: 0.9,
    },
    bodyStyles: {
      fontSize: 7.1,
      textColor: [15, 23, 42],
      cellPadding: 0.95,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 28, textColor: [11, 31, 58] },
      1: { fontStyle: 'bold', cellWidth: 42 },
      2: { cellWidth: (bankBoxWidth - 140) / 2, textColor: [71, 85, 105] },
      3: { fontStyle: 'bold', cellWidth: 28, textColor: [11, 31, 58] },
      4: { fontStyle: 'bold', cellWidth: 42 },
      5: { cellWidth: (bankBoxWidth - 140) / 2, textColor: [71, 85, 105] },
    },
    head: [
      [
        lang === 'om' ? 'Baankii' : 'Bank',
        lang === 'om' ? 'Lakk. Herregaa' : 'Account Number',
        lang === 'om' ? 'Maqaa Herregaa' : 'Account Holder',
        lang === 'om' ? 'Baankii' : 'Bank',
        lang === 'om' ? 'Lakk. Herregaa' : 'Account Number',
        lang === 'om' ? 'Maqaa Herregaa' : 'Account Holder',
      ],
    ],
    body: bankRowsData,
  });

  const bankTableEndY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY + bankSectionHeight);
  cursorY = bankTableEndY + bankFooterGap;

  // Trilingual Institutional Galata Box + Gold Trim + Stamp & Director Signature
  const galataBoxWidth = pageWidth - 78;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.35);
  doc.roundedRect(14, cursorY, galataBoxWidth, galataHeight, 1.8, 1.8, 'FD');

  // Deep Navy Header Strip inside Galata Box
  doc.setFillColor(11, 31, 58);
  doc.rect(14, cursorY, galataBoxWidth, 5, 'F');
  doc.setTextColor(243, 223, 158);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text(
    sanitizePdfText(`${mr.galataLabel.toUpperCase()}  |  ${mr.stampLine1}`),
    17,
    cursorY + 3.5
  );
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(6.4);
  doc.text(sanitizePdfText(mr.stampLine3), 14 + galataBoxWidth - 3, cursorY + 3.5, {
    align: 'right',
  });

  const bodyTopY = cursorY + 6.4;
  const colGap = 2.5;
  const colW = (galataBoxWidth - 8 - colGap * 2) / 3;
  const col1X = 18;
  const col2X = col1X + colW + colGap;
  const col3X = col2X + colW + colGap;

  // Hairline vertical dividers
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(col2X - colGap / 2, bodyTopY, col2X - colGap / 2, cursorY + 26.2);
  doc.line(col3X - colGap / 2, bodyTopY, col3X - colGap / 2, cursorY + 26.2);

  // Column 1: Afaan Oromoo (Bold)
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(7.4);
  const omLines = doc.splitTextToSize(sanitizePdfText(mr.galataMessage), colW - 2);
  doc.text(omLines.slice(0, 4), col1X, bodyTopY + 3.2);

  // Column 2: Amharic (Canvas PNG — Bold & High Contrast)
  const amBodyAsset = renderCanvasTextBlock({
    text: mr.galataAmharic,
    color: '#0F172A',
    fontSizePx: 23,
    widthPx: 540,
    heightPx: 112,
    lineHeightPx: 30,
    dir: 'ltr',
    align: 'left',
    fontWeight: '700',
  });
  if (amBodyAsset) {
    const amImgW = colW - 1;
    doc.addImage(
      amBodyAsset.dataUrl,
      'PNG',
      col2X,
      bodyTopY + 0.4,
      amImgW,
      Math.min(18.5, amImgW / amBodyAsset.aspectRatio)
    );
  }

  // Column 3: Arabic (Canvas PNG — Bold RTL Typography)
  const arBodyAsset = renderCanvasTextBlock({
    text: mr.galataArabic,
    color: '#0F172A',
    fontSizePx: 26,
    widthPx: 540,
    heightPx: 112,
    lineHeightPx: 32,
    dir: 'rtl',
    align: 'right',
    fontFamily: '"Amiri", "Traditional Arabic", "Noto Naskh Arabic", serif',
    fontWeight: '700',
  });
  if (arBodyAsset) {
    const arImgW = colW - 1;
    doc.addImage(
      arBodyAsset.dataUrl,
      'PNG',
      col3X,
      bodyTopY + 0.4,
      arImgW,
      Math.min(18.5, arImgW / arBodyAsset.aspectRatio)
    );
  }

  // Bottom Ayah band inside Galata Box
  if (footerAyahAsset) {
    const ayahBandY = cursorY + 26.8;
    doc.setDrawColor(198, 161, 91);
    doc.setLineWidth(0.25);
    doc.line(16.5, ayahBandY, 14 + galataBoxWidth - 2.5, ayahBandY);
    const fH = 6;
    const fW = Math.min(galataBoxWidth - 8, fH * footerAyahAsset.aspectRatio);
    doc.addImage(
      footerAyahAsset.dataUrl,
      'PNG',
      14 + (galataBoxWidth - fW) / 2,
      ayahBandY + 1,
      fW,
      fH
    );
  }

  // Director & Stamp Area
  const stampSize = 24;
  const stampY = cursorY + 0.5;
  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 38,
    stampY,
    stampSize,
    sigWidth: 44,
    fallbackRightX: pageWidth - 14,
    fallbackY: stampY + stampSize + 4.5,
    fallbackFontSize: 8.2,
    stampDataUrl,
    sigAsset,
  });

  // Official Gold Bottom Rule + Institutional Branding Line
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.35);
  doc.line(14, pageHeight - 9.5, pageWidth - 14, pageHeight - 9.5);

  doc.setTextColor(30, 58, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.1);
  doc.text(
    sanitizePdfText(
      "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Al-Furqan Quran Memorization Center  |  Chiro, Baha Oromiyaa, Itoophiyaa"
    ),
    14,
    pageHeight - 5.5
  );
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text(
    sanitizePdfText(
      `${center.phone ? `Tel: ${center.phone}  |  ` : ''}Bara ${ethiopianYear} E.C.`
    ),
    pageWidth - 14,
    pageHeight - 5.5,
    { align: 'right' }
  );

  const safeSlug = singleMember
    ? singleMember.memberId.replace(/[^a-zA-Z0-9_-]/g, '-')
    : 'All-Members';
  const fileName =
    customFileName || `Gabaasa-Al-Furqaan-${safeSlug}-${ethiopianYear}-EC.pdf`;
  const blob = doc.output('blob');

  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function buildPledgeMatrixPDF(params: {
  rows: MemberMonthlyTrackRow[];
  center: CenterSetting;
  ethiopianYear: number;
  mode?: 'tracks' | 'amounts';
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    rows,
    center,
    ethiopianYear,
    mode = 'tracks',
    filterLabel,
    lang = 'om',
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm

  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);

  // Institutional Midnight Navy + Gold Header
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(198, 161, 91);
  doc.rect(0, 28, pageWidth, 1.1, 'F');

  const textX = logoDataUrl ? 34 : 10;
  if (logoDataUrl) {
    doc.setDrawColor(212, 175, 55);
    doc.setLineWidth(0.4);
    doc.circle(20, 14, 9.2, 'S');
    doc.addImage(logoDataUrl, 'PNG', 11.2, 5.2, 17.6, 17.6);
  }

  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(sanitizePdfText(center.centerName || t.centerDefaultName).toUpperCase(), textX, 9.8);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `Gabatee Hordoffii Raawwii Waadaa Ji'aa Miseensotaa (${ethiopianYear} E.C.)`
        : `Monthly Pledged Contribution Matrix — ${ethiopianYear} E.C.`
    ),
    textX,
    17
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(
    sanitizePdfText(
      `${t.labels.date}: ${formatEthiopianDate(new Date(), {
        withMonthName: true,
        asciiSafe: true,
      })}${filterLabel ? `  |  ${filterLabel}` : ''}${center.phone ? `  |  ${center.phone}` : ''}`
    ),
    textX,
    23.5
  );

  const totalExpected = addETB(...rows.map((r) => r.expectedTotalETB));
  const totalPaid = addETB(...rows.map((r) => r.paidTotalETB));
  const totalPending = addETB(...rows.map((r) => r.pendingTotalETB));
  const totalUnpaidDue = addETB(...rows.map((r) => r.unpaidDueTotalETB));
  const adherencePct =
    totalExpected > 0 ? Math.min(100, Math.round((totalPaid / totalExpected) * 1000) / 10) : 0;

  // KPI Summary Strip
  autoTable(doc, {
    startY: 32.5,
    margin: { left: 10, right: 10 },
    theme: 'grid',
    headStyles: {
      fillColor: [20, 36, 58],
      textColor: [243, 223, 158],
      fontSize: 7.4,
      fontStyle: 'bold',
      cellPadding: 1.4,
    },
    bodyStyles: {
      fontSize: 8.4,
      fontStyle: 'bold',
      textColor: [15, 23, 42],
      cellPadding: 1.6,
    },
    styles: { lineColor: [203, 213, 225], lineWidth: 0.25 },
    head: [
      [
        lang === 'om' ? 'Miseensota' : 'Members',
        sanitizePdfText(t.collections.expectedTotal),
        sanitizePdfText(t.collections.verifiedCollected),
        sanitizePdfText(t.collections.pendingVerification),
        lang === 'om' ? 'Haftee Hin Kaffalamin' : 'Unpaid Due',
        sanitizePdfText(t.pledges.adherenceCol),
      ],
    ],
    body: [
      [
        String(rows.length),
        formatETB(totalExpected),
        formatETB(totalPaid),
        formatETB(totalPending),
        formatETB(totalUnpaidDue),
        `${adherencePct}%`,
      ],
    ],
  });

  const kpiEndY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 48) + 3.5;

  // Helper to draw crisp vector checkmark (✓) and saltire cross (☓) marks that work in every PDF font/viewer
  const drawCheckMark = (cx: number, cy: number, size = 1.65) => {
    doc.saveGraphicsState();
    doc.setDrawColor(4, 120, 87);
    doc.setLineWidth(0.55);
    doc.setLineCap('round');
    doc.setLineJoin('round');
    doc.lines(
      [
        [size * 0.72, size * 0.72],
        [size * 1.48, -size * 1.5],
      ],
      cx - size * 1.05,
      cy + size * 0.1
    );
    doc.restoreGraphicsState();
  };

  const drawXMark = (cx: number, cy: number, size = 1.5) => {
    doc.saveGraphicsState();
    doc.setDrawColor(190, 18, 60);
    doc.setLineWidth(0.52);
    doc.setLineCap('round');
    doc.line(cx - size, cy - size, cx + size, cy + size);
    doc.line(cx + size, cy - size, cx - size, cy + size);
    doc.restoreGraphicsState();
  };

  // Compact Bordered Status Legend with matching vector ✓ and ☓ marks
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.22);
  doc.roundedRect(10, kpiEndY, pageWidth - 20, 6.2, 1, 1, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(30, 41, 59);
  const legendItems: Array<{ kind?: 'check' | 'x'; text: string }> =
    lang === 'om'
      ? [
          { text: 'Mallattoo:' },
          { kind: 'check', text: "Mirkanaa'e" },
          { text: '[1/2] Gartokkee' },
          { text: '[...] Mirkaneessa Eega' },
          { kind: 'x', text: 'Hin Kaffale (Darbe)' },
          { text: '[.] Fuuldura' },
          { text: '[ ] Hin Jiru' },
        ]
      : [
          { text: 'Legend:' },
          { kind: 'check', text: 'Paid' },
          { text: '[1/2] Partial' },
          { text: '[...] Pending Verification' },
          { kind: 'x', text: 'Unpaid Due' },
          { text: '[.] Upcoming' },
          { text: '[-] None' },
        ];
  let lx = 13;
  const ly = kpiEndY + 4.1;
  legendItems.forEach((item, idx) => {
    if (idx > 0) {
      doc.setTextColor(148, 163, 184);
      doc.text('|', lx, ly);
      lx += doc.getTextWidth('|') + 3.2;
    }
    doc.setTextColor(30, 41, 59);
    if (item.kind === 'check') {
      drawCheckMark(lx + 1.5, kpiEndY + 3.1, 1.15);
      lx += 4.3;
    } else if (item.kind === 'x') {
      drawXMark(lx + 1.3, kpiEndY + 3.1, 1.05);
      lx += 3.9;
    }
    const cleanText = sanitizePdfText(item.text);
    doc.text(cleanText, lx, ly);
    lx += doc.getTextWidth(cleanText) + 3.2;
  });

  const monthColStats = ETHIOPIAN_MONTHS.map((m, idx) => {
    const paidCnt = rows.filter((r) => r.cells[idx]?.status === 'paid').length;
    const paidSum = addETB(...rows.map((r) => r.cells[idx]?.paidETB || 0));
    return { month: m, paidCnt, paidSum };
  });

  const statusGrid: string[][] = rows.map((row) =>
    row.cells.map((cell) => cell.status)
  );

  const formatCellDisplay = (
    status: MemberMonthlyTrackRow['cells'][number]['status'],
    paidETB: number,
    pendingETB: number
  ): string => {
    if (mode === 'amounts') {
      if (paidETB > 0) return Math.round(paidETB).toLocaleString();
      if (pendingETB > 0) return `(${Math.round(pendingETB).toLocaleString()})`;
      if (status === 'unpaid_due') return '';
      if (status === 'upcoming') return '.';
      return '';
    }
    switch (status) {
      case 'paid':
        return '';
      case 'partial':
        return '1/2';
      case 'pending':
        return '...';
      case 'unpaid_due':
        return '';
      case 'upcoming':
        return '.';
      default:
        return '';
    }
  };

  autoTable(doc, {
    startY: kpiEndY + 8,
    margin: { left: 10, right: 10 },
    tableWidth: pageWidth - 20, // 277mm exact
    theme: 'grid',
    styles: {
      lineColor: [148, 163, 184],
      lineWidth: 0.22,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontSize: 6.7,
      fontStyle: 'bold',
      cellPadding: 1.2,
      halign: 'center',
      lineColor: [30, 58, 138],
      lineWidth: 0.25,
    },
    bodyStyles: {
      fontSize: 6.7,
      textColor: [15, 23, 42],
      cellPadding: 1.1,
    },
    footStyles: {
      fillColor: [243, 231, 204],
      textColor: [20, 36, 58],
      fontStyle: 'bold',
      fontSize: 6.4,
      cellPadding: 1.2,
      lineColor: [20, 36, 58],
      lineWidth: 0.3,
    },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 19, fontStyle: 'bold', textColor: [30, 58, 138] },
      2: { cellWidth: 38 },
      3: { cellWidth: 14.5, halign: 'center' },
      4: { cellWidth: 14.5, halign: 'center' },
      5: { cellWidth: 14.5, halign: 'center' },
      6: { cellWidth: 14.5, halign: 'center' },
      7: { cellWidth: 14.5, halign: 'center' },
      8: { cellWidth: 14.5, halign: 'center' },
      9: { cellWidth: 14.5, halign: 'center' },
      10: { cellWidth: 14.5, halign: 'center' },
      11: { cellWidth: 14.5, halign: 'center' },
      12: { cellWidth: 14.5, halign: 'center' },
      13: { cellWidth: 14.5, halign: 'center' },
      14: { cellWidth: 14.5, halign: 'center' },
      15: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
      16: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
      17: { cellWidth: 11, halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const colIdx = data.column.index;
        if (colIdx >= 3 && colIdx <= 14) {
          const st = statusGrid[data.row.index]?.[colIdx - 3] || 'none';
          if (st === 'paid') {
            data.cell.styles.fillColor = [236, 253, 245];
            data.cell.styles.textColor = [4, 120, 87];
            data.cell.styles.fontStyle = 'bold';
          } else if (st === 'partial') {
            data.cell.styles.fillColor = [255, 251, 235];
            data.cell.styles.textColor = [180, 83, 9];
            data.cell.styles.fontStyle = 'bold';
          } else if (st === 'pending') {
            data.cell.styles.fillColor = [239, 246, 255];
            data.cell.styles.textColor = [29, 78, 216];
            data.cell.styles.fontStyle = 'bold';
          } else if (st === 'unpaid_due') {
            data.cell.styles.fillColor = [255, 241, 242];
            data.cell.styles.textColor = [190, 18, 60];
            data.cell.styles.fontStyle = 'bold';
          } else if (st === 'upcoming') {
            data.cell.styles.fillColor = [248, 250, 252];
            data.cell.styles.textColor = [100, 116, 139];
          } else {
            data.cell.styles.textColor = [148, 163, 184];
          }
        } else if (colIdx === 16) {
          data.cell.styles.textColor = [4, 120, 87];
        } else if (colIdx === 17) {
          const pctVal = rows[data.row.index]?.adherencePct ?? 0;
          data.cell.styles.textColor =
            pctVal >= 100 ? [4, 120, 87] : pctVal >= 50 ? [180, 83, 9] : [190, 18, 60];
        }
      } else if (data.section === 'foot' && data.column.index >= 3 && data.column.index <= 14) {
        data.cell.styles.halign = 'center';
      }
    },
    didDrawCell: (data) => {
      if (data.section !== 'body') return;
      const colIdx = data.column.index;
      if (colIdx < 3 || colIdx > 14) return;
      const st = statusGrid[data.row.index]?.[colIdx - 3] || 'none';
      const cellCenterX = data.cell.x + data.cell.width / 2;
      const cellCenterY = data.cell.y + data.cell.height / 2;
      if (mode === 'tracks' && st === 'paid') {
        drawCheckMark(cellCenterX, cellCenterY, 1.55);
      } else if (st === 'unpaid_due') {
        drawXMark(cellCenterX, cellCenterY, 1.45);
      }
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        ...ETHIOPIAN_MONTHS.map((m) => m.slice(0, 4)),
        lang === 'om' ? "Ji'a" : 'Mo.',
        lang === 'om' ? "Mirkanaa'e" : 'Paid',
        '%',
      ],
    ],
    body: rows.map((row, idx) => [
      String(idx + 1),
      sanitizePdfText(row.member.memberId),
      sanitizePdfText(
        `${row.member.fullName}\n${row.baselineMonthlyETB > 0 ? formatETB(row.baselineMonthlyETB) : '-'}`
      ),
      ...row.cells.map((c) => formatCellDisplay(c.status, c.paidETB, c.pendingETB)),
      `${row.paidMonthsCount}/${row.trackedMonthsCount}`,
      Math.round(row.paidTotalETB).toLocaleString(),
      `${row.adherencePct}%`,
    ]),
    foot: [
      [
        '',
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        `${rows.length} ${lang === 'om' ? 'Miseensota' : 'Members'}`,
        ...monthColStats.map(
          (mc) => `${mc.paidCnt}/${rows.length}\n${Math.round(mc.paidSum).toLocaleString()}`
        ),
        String(rows.reduce((s, r) => s + r.paidMonthsCount, 0)),
        Math.round(totalPaid).toLocaleString(),
        `${adherencePct}%`,
      ],
    ],
  });

  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 6;
  if (cursorY > pageHeight - 36) {
    doc.addPage();
    cursorY = 18;
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 34,
    stampY: cursorY,
    stampSize: 22,
    sigWidth: 40,
    fallbackRightX: pageWidth - 10,
    fallbackY: cursorY + 26,
    fallbackFontSize: 8,
    stampDataUrl,
    sigAsset,
  });

  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.3);
  doc.line(10, pageHeight - 9, pageWidth - 10, pageHeight - 9);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.text(
    "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Chiro, Baha Oromiyaa, Itoophiyaa",
    10,
    pageHeight - 5
  );

  const fileName =
    customFileName || `Al-Furqaan-Gabatee-Jaa-Matrix-${ethiopianYear}-EC.pdf`;
  const blob = doc.output('blob');

  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function downloadPledgeMatrixPDF(params: {
  rows: MemberMonthlyTrackRow[];
  center: CenterSetting;
  ethiopianYear: number;
  mode?: 'tracks' | 'amounts';
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<void> {
  const built = await buildPledgeMatrixPDF(params);
  built.save();
}

export async function downloadPeriodMatrixPDF(params: {
  center: CenterSetting;
  rangeLabel: string;
  periods: EthiopianPeriodRef[];
  members: Member[];
  paymentLookup: Map<string, number>;
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<void> {
  const {
    center,
    rangeLabel,
    periods,
    members,
    paymentLookup,
    filterLabel,
    lang = 'om',
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(198, 161, 91);
  doc.rect(0, 28, pageWidth, 1.1, 'F');

  const textX = logoDataUrl ? 34 : 10;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 11.2, 5.2, 17.6, 17.6);
  }
  doc.setTextColor(231, 213, 172);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(sanitizePdfText(center.centerName || t.centerDefaultName).toUpperCase(), textX, 9.8);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.text(
    sanitizePdfText(`${t.labels.monthlyMatrix}  |  ${rangeLabel}`),
    textX,
    17
  );
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(
    sanitizePdfText(
      `${t.labels.date}: ${formatEthiopianDate(new Date(), {
        withMonthName: true,
        asciiSafe: true,
      })}  |  ${members.length} ${lang === 'om' ? 'Miseensota' : 'Members'}${
        filterLabel ? `  |  ${filterLabel}` : ''
      }`
    ),
    textX,
    23.5
  );

  // If many periods span > 14 columns, slice gracefully per chunk or fit dynamically
  const activePeriods = periods.slice(0, 15);
  const periodTotals = activePeriods.map((p) =>
    addETB(...members.map((m) => paymentLookup.get(`${m.memberId}__${p.year}__${p.month}`) || 0))
  );
  const grandTotal = addETB(
    ...members.map((m) =>
      addETB(...activePeriods.map((p) => paymentLookup.get(`${m.memberId}__${p.year}__${p.month}`) || 0))
    )
  );

  autoTable(doc, {
    startY: 33,
    margin: { left: 10, right: 10 },
    tableWidth: pageWidth - 20,
    theme: 'grid',
    styles: {
      lineColor: [148, 163, 184],
      lineWidth: 0.22,
      valign: 'middle',
      fontSize: activePeriods.length > 10 ? 6.6 : 7.4,
      cellPadding: 1.15,
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [243, 231, 204],
      textColor: [20, 36, 58],
      fontStyle: 'bold',
      lineColor: [20, 36, 58],
      lineWidth: 0.3,
    },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 19, fontStyle: 'bold', textColor: [30, 58, 138] },
      2: { cellWidth: 38 },
    },
    didParseCell: (data) => {
      const totalColIdx = 3 + activePeriods.length;
      if (data.section === 'body') {
        if (data.column.index >= 3 && data.column.index < totalColIdx) {
          const rawStr = String(data.cell.raw || '');
          if (rawStr && rawStr !== '-') {
            data.cell.styles.fillColor = [236, 253, 245];
            data.cell.styles.textColor = [4, 120, 87];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.halign = 'center';
          } else {
            data.cell.styles.textColor = [148, 163, 184];
            data.cell.styles.halign = 'center';
          }
        } else if (data.column.index === totalColIdx) {
          data.cell.styles.halign = 'right';
          data.cell.styles.fontStyle = 'bold';
        }
      } else if (data.section === 'foot') {
        if (data.column.index >= 3) {
          data.cell.styles.halign = data.column.index === totalColIdx ? 'right' : 'center';
        }
      }
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        ...activePeriods.map((p) => sanitizePdfText(p.shortLabel)),
        sanitizePdfText(t.kpi.totalCollected),
      ],
    ],
    body: members.map((m, idx) => {
      let rowTotal = 0;
      const periodVals = activePeriods.map((p) => {
        const amt = paymentLookup.get(`${m.memberId}__${p.year}__${p.month}`) || 0;
        rowTotal = addETB(rowTotal, amt);
        return amt > 0 ? Math.round(amt).toLocaleString() : '-';
      });
      return [
        String(idx + 1),
        sanitizePdfText(m.memberId),
        sanitizePdfText(m.fullName),
        ...periodVals,
        formatETB(rowTotal),
      ];
    }),
    foot: [
      [
        '',
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        `${members.length} ${lang === 'om' ? 'Miseensota' : 'Members'}`,
        ...periodTotals.map((v) => Math.round(v).toLocaleString()),
        formatETB(grandTotal),
      ],
    ],
  });

  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150) + 6;
  if (cursorY > pageHeight - 36) {
    doc.addPage();
    cursorY = 18;
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - 34,
    stampY: cursorY,
    stampSize: 22,
    sigWidth: 40,
    fallbackRightX: pageWidth - 10,
    fallbackY: cursorY + 26,
    fallbackFontSize: 8,
    stampDataUrl,
    sigAsset,
  });

  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.3);
  doc.line(10, pageHeight - 9, pageWidth - 10, pageHeight - 9);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.text(
    "Giddu-gala Hifzii Qur'aanaa Al-Furqaan  |  Chiro, Baha Oromiyaa, Itoophiyaa",
    10,
    pageHeight - 5
  );

  const slug = rangeLabel.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '');
  doc.save(customFileName || `Al-Furqaan-Period-Matrix-${slug}.pdf`);
}

export function downloadMemberGeneralReportCSV(
  rows: MemberSummaryReportRow[],
  ethiopianYear: number,
  customFileName?: string
) {
  const omMr = TRANSLATIONS.om.memberReport;
  const headers = [
    'Koodii Miseensaa',
    'Maqaa Miseensaa',
    'Lakkoofsa Bilbilaa',
    'Bilbila Dabalataa',
    'Saala',
    'Imeelii',
    'Imeelii Self-Service',
    'Hojii Miseensaa',
    'Teessoo',
    'Aanaa / Kebele',
    'Halqaa / Garee',
    'Guyyaa Galmee',
    'Haala Hirmaannaa',
    'Yaadannoo Miseensaa',
    "Raawwii Waadaa Ji'aa (ETB)",
    'Waadaa Waggaa (ETB)',
    "Bay'ina Ji'oota Hirmaate",
    "Baay'ina Ji'oota Osoo Kaffaltaan Hin Raawwatamin Dabree",
    "Ida'ama Waadaa Ji'oota Dabree (ETB)",
    "Ida’ama Maallaqaa Hirmaate (ETB)",
    "Ida'ama Waadaa Hafee (ETB)",
  ];

  const csvRows = rows.map((r) => {
    const m = r.member;
    const genderLabel =
      m.gender === 'male' ? 'Dhiira' : m.gender === 'female' ? 'Dubartii' : '';
    const regSource = m.registrationDate || m.createdAt;
    const regDateStr = regSource ? formatEthiopianDate(regSource) : '';
    return [
      escapeCSV(r.memberId),
      escapeCSV(r.memberName),
      escapeCSV(r.phoneNumber),
      escapeCSV(m.altPhoneNumber || ''),
      escapeCSV(genderLabel),
      escapeCSV(m.email || ''),
      escapeCSV(m.memberAccountEmail || ''),
      escapeCSV(m.category || 'other'),
      escapeCSV(m.city || ''),
      escapeCSV(m.kebele || ''),
      escapeCSV(m.halqa || ''),
      escapeCSV(regDateStr),
      escapeCSV(m.status),
      escapeCSV(m.notes || ''),
      escapeCSV(r.monthlyPledgeETB),
      escapeCSV(r.annualPledgeETB),
      escapeCSV(r.monthsParticipated),
      escapeCSV(r.missedPastMonthsCount),
      escapeCSV(r.missedPastPledgeTotalETB),
      escapeCSV(r.totalContributedETB),
      escapeCSV(r.remainingPledgeETB),
    ];
  });

  const totalAnnual = rows.reduce((s, r) => s + r.annualPledgeETB, 0);
  const totalMissedPast = rows.reduce((s, r) => s + r.missedPastPledgeTotalETB, 0);
  const totalPaid = rows.reduce((s, r) => s + r.totalContributedETB, 0);
  const totalRemaining = rows.reduce((s, r) => s + r.remainingPledgeETB, 0);

  csvRows.push([
    'WALIIGALA',
    escapeCSV(`${rows.length} Miseensota`),
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    escapeCSV(totalAnnual),
    '',
    '',
    escapeCSV(totalMissedPast),
    escapeCSV(totalPaid),
    escapeCSV(totalRemaining),
  ]);
  csvRows.push([]);
  csvRows.push([
    'Header',
    escapeCSV('Gabaasa Walii-galaa Miseensa Deeggaraa Al-Furqaan'),
  ]);
  csvRows.push(['Galata (Afaan Oromoo)', escapeCSV(omMr.galataMessage)]);
  csvRows.push(['Galata (Amharic)', escapeCSV(omMr.galataAmharic)]);
  csvRows.push(['Galata (Arabic)', escapeCSV(omMr.galataArabic)]);
  csvRows.push(['Duree/Director', 'Ustaz Khadir Hamza']);
  csvRows.push([
    'Stamp',
    escapeCSV(
      "Giddu-gala Hifzii Qur'aanaa Al-Furqaan - Al-Furqan Quran Memorization Center - Chiro, Baha Oromiyaa, Itoophiyaa"
    ),
  ]);

  const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    customFileName ||
    `Gabaasa-Walii-galaa-Miseensootaa-${ethiopianYear}-EC.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface PrintableReceiptData {
  recipientEmail: string;
  centerName: string;
  centerContact: string;
  logoUrl: string;
  receiptNumber: string;
  formattedDate: string;
  memberName: string;
  memberId: string;
  ethiopianPeriod: string;
  paymentMethodLabel: string;
  transactionReference: string;
  statusLabel: string;
  formattedAmount: string;
  notes: string;
  bankAccountDetails: string;
  loggedAt: string;
}

export function formatPrintableReceipt(
  contribution: Contribution,
  recipientEmail: string,
  center: CenterSetting,
  lang: Language = 'om'
): PrintableReceiptData {
  const t = TRANSLATIONS[lang];
  const loggedAt = new Date().toISOString();
  const formattedDate = formatEthiopianDate(
    contribution.paymentDate || contribution.createdAt || new Date(),
    { withMonthName: true }
  );

  const payload: PrintableReceiptData = {
    recipientEmail,
    centerName: center.centerName || t.centerDefaultName,
    centerContact: [center.phone, center.email].filter(Boolean).join(' · '),
    logoUrl: LOGO_PATH,
    receiptNumber: contribution.receiptNumber,
    formattedDate,
    memberName: contribution.memberName,
    memberId: contribution.memberId,
    ethiopianPeriod: `${contribution.ethiopianMonth} ${contribution.ethiopianYear} E.C.`,
    paymentMethodLabel: t.paymentMethods[contribution.paymentMethod] || contribution.paymentMethod,
    transactionReference:
      contribution.proofFileName || contribution.transactionReference || '—',
    statusLabel: t.status[contribution.status] || contribution.status,
    formattedAmount: formatETB(contribution.amountETB),
    notes: contribution.notes || '—',
    bankAccountDetails: center.bankAccountDetails || '',
    loggedAt,
  };

  console.info('[Al-Furqaan] Send Receipt action logged:', {
    recipientEmail: payload.recipientEmail,
    receiptNumber: payload.receiptNumber,
    memberId: payload.memberId,
    memberName: payload.memberName,
    ethiopianPeriod: payload.ethiopianPeriod,
    amount: payload.formattedAmount,
    loggedAt: payload.loggedAt,
  });

  return payload;
}
