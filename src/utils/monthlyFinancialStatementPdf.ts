import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  PaymentMethod,
  formatETB,
  formatEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { MonthlyCollectionSummary, addETB } from './financeEngine';
import {
  REPORT_QURAN_AYAH,
  getCircularLogoDataUrl,
  renderArabicAyahDataUrl,
  sanitizePdfText,
} from './pdfGenerator';
import {
  getAlFurqaanDirectorSignature,
  getAlFurqaanStampDataUrl,
} from './stampGenerator';

export interface MonthlyStatementMethodRow {
  method: PaymentMethod;
  label: string;
  count: number;
  totalETB: number;
  sharePct: number;
}

export interface MonthlyStatementStatusRow {
  key: 'paid' | 'partially_paid' | 'unpaid' | 'overdue' | 'pending_verification';
  label: string;
  count: number;
  expectedETB: number;
  collectedETB: number;
  remainingETB: number;
}

export function buildMonthlyStatementFileName(
  ethiopianMonth: string,
  ethiopianYear: number
): string {
  const safeMonth = (ethiopianMonth || 'Month')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-');
  const safeYear = Math.max(2000, Math.min(2200, Math.round(Number(ethiopianYear) || 2019)));
  return `Al-Furqaan-Monthly-Financial-Statement-${safeMonth}-${safeYear}-EC.pdf`;
}

export function buildMonthlyStatementRefCode(
  ethiopianMonth: string,
  ethiopianYear: number
): string {
  const idx = ETHIOPIAN_MONTHS.indexOf(ethiopianMonth as (typeof ETHIOPIAN_MONTHS)[number]);
  const monthNum = String(idx >= 0 ? idx + 1 : 1).padStart(2, '0');
  const safeYear = Math.max(2000, Math.min(2200, Math.round(Number(ethiopianYear) || 2019)));
  return `ALF-MFS-${safeYear}-${monthNum}`;
}

export function computeMonthlyStatementMethodBreakdown(
  contributions: Contribution[],
  lang: Language = 'om'
): MonthlyStatementMethodRow[] {
  const t = TRANSLATIONS[lang];
  const map = new Map<PaymentMethod, { count: number; totalETB: number }>();

  const valid = contributions.filter((c) => c.status !== 'voided');
  valid.forEach((c) => {
    const prev = map.get(c.paymentMethod) || { count: 0, totalETB: 0 };
    map.set(c.paymentMethod, {
      count: prev.count + 1,
      totalETB: addETB(prev.totalETB, Number(c.amountETB) || 0),
    });
  });

  const grandTotal = addETB(...Array.from(map.values()).map((v) => v.totalETB));
  return Array.from(map.entries())
    .map(([method, stats]) => ({
      method,
      label: sanitizePdfText(t.paymentMethods[method] || method),
      count: stats.count,
      totalETB: stats.totalETB,
      sharePct:
        grandTotal > 0 ? Math.round((stats.totalETB / grandTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalETB - a.totalETB);
}

export function computeMonthlyStatementStatusBreakdown(
  summary: MonthlyCollectionSummary,
  lang: Language = 'om'
): MonthlyStatementStatusRow[] {
  const t = TRANSLATIONS[lang];
  const buckets: MonthlyStatementStatusRow['key'][] = [
    'paid',
    'partially_paid',
    'pending_verification',
    'unpaid',
    'overdue',
  ];

  return buckets.map((key) => {
    const rows = summary.rows.filter((r) => r.status === key);
    return {
      key,
      label: sanitizePdfText(t.obligationStatus[key] || key),
      count: rows.length,
      expectedETB: addETB(...rows.map((r) => r.expectedAmountETB)),
      collectedETB: addETB(...rows.map((r) => r.paidAmountETB)),
      remainingETB: addETB(...rows.map((r) => r.remainingAmountETB)),
    };
  });
}

export async function downloadMonthlyFinancialStatementPDF(params: {
  center: CenterSetting;
  ethiopianMonth: string;
  ethiopianYear: number;
  summary: MonthlyCollectionSummary;
  contributions: Contribution[];
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<string> {
  const {
    center,
    ethiopianMonth,
    ethiopianYear,
    summary,
    contributions,
    filterLabel,
    lang = 'om',
    customFileName,
  } = params;

  const t = TRANSLATIONS[lang];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth(); // 210
  const pageHeight = doc.internal.pageSize.getHeight(); // 297
  const marginX = 12;
  const contentW = pageWidth - marginX * 2;

  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl({ opacity: 0.78, size: 520 }),
    getAlFurqaanDirectorSignature(),
  ]);

  const headerAyah = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#F3DF9E',
    fontSizePx: 26,
    align: 'center',
    maxWidthPx: 1400,
  });
  const footerAyah = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#0B1F3A',
    fontSizePx: 22,
    align: 'center',
    maxWidthPx: 1200,
  });

  const statementRef = buildMonthlyStatementRefCode(ethiopianMonth, ethiopianYear);
  const issueDateText = formatEthiopianDate(new Date(), {
    withMonthName: true,
    asciiSafe: true,
  });

  const drawInstitutionHeader = () => {
    // Top Quranic Ayah Gold-trimmed Navy Bar
    doc.setFillColor(7, 23, 45);
    doc.rect(0, 0, pageWidth, 8.5, 'F');
    if (headerAyah?.dataUrl) {
      const ayahH = 6.2;
      const ayahW = Math.min(pageWidth - 20, ayahH * headerAyah.aspectRatio);
      doc.addImage(
        headerAyah.dataUrl,
        'PNG',
        (pageWidth - ayahW) / 2,
        1.1,
        ayahW,
        ayahH
      );
    }

    // Main Deep Navy Institutional Header Banner
    doc.setFillColor(11, 31, 58);
    doc.rect(0, 8.5, pageWidth, 30, 'F');

    // Gold bottom accent rule
    doc.setFillColor(198, 161, 91);
    doc.rect(0, 38.5, pageWidth, 1.4, 'F');

    const textX = logoDataUrl ? marginX + 25 : marginX;
    if (logoDataUrl) {
      doc.setFillColor(255, 255, 255);
      doc.circle(marginX + 10.5, 23.5, 10.8, 'F');
      doc.addImage(logoDataUrl, 'PNG', marginX + 0.5, 13.5, 20, 20);
      doc.setDrawColor(212, 175, 55);
      doc.setLineWidth(0.5);
      doc.circle(marginX + 10.5, 23.5, 10.8, 'S');
    }

    doc.setTextColor(212, 175, 55);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.text(
      sanitizePdfText(center.centerName || t.centerDefaultName),
      textX,
      17.5,
      { maxWidth: 118 }
    );

    doc.setTextColor(241, 245, 249);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      lang === 'om'
        ? `IBSA FAAYINAANSII JI'AA  |  ${ethiopianMonth.toUpperCase()} ${ethiopianYear} E.C.`
        : `MONTHLY FINANCIAL STATEMENT  |  ${ethiopianMonth.toUpperCase()} ${ethiopianYear} E.C.`,
      textX,
      24
    );

    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    const metaLine = [
      lang === 'om' ? 'Chiro, Baha Oromiyaa' : 'Chiro, East Oromia',
      center.phone ? `Tel: ${center.phone}` : '',
      center.email || '',
    ]
      .filter(Boolean)
      .join('  |  ');
    doc.text(sanitizePdfText(metaLine), textX, 30.2);

    // Right Statement Reference Box
    doc.setFillColor(20, 44, 79);
    doc.roundedRect(pageWidth - marginX - 46, 13, 46, 21, 1.5, 1.5, 'F');
    doc.setDrawColor(198, 161, 91);
    doc.setLineWidth(0.35);
    doc.roundedRect(pageWidth - marginX - 46, 13, 46, 21, 1.5, 1.5, 'S');

    doc.setTextColor(243, 223, 158);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.text(
      lang === 'om' ? 'LAKKOOFSA RAGAA' : 'STATEMENT REF',
      pageWidth - marginX - 23,
      18,
      { align: 'center' }
    );
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text(statementRef, pageWidth - marginX - 23, 23.2, { align: 'center' });

    doc.setTextColor(203, 213, 225);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.text(
      `${lang === 'om' ? 'Guyyaa' : 'Issued'}: ${issueDateText}`,
      pageWidth - marginX - 23,
      29,
      { align: 'center', maxWidth: 42 }
    );
  };

  drawInstitutionHeader();

  let cursorY = 45.5;
  if (filterLabel) {
    doc.setFillColor(244, 246, 249);
    doc.roundedRect(marginX, cursorY - 3.5, contentW, 6.8, 1, 1, 'F');
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(
      sanitizePdfText(
        `${lang === 'om' ? 'Calallii Hojiirra Jiru' : 'Active Filter'}: ${filterLabel}`
      ),
      marginX + 3,
      cursorY + 1.1
    );
    cursorY += 8.5;
  }

  // Executive KPI Summary Band (5 cards)
  const kpiGap = 2.6;
  const kpiW = (contentW - kpiGap * 4) / 5;
  const kpiH = 16.5;
  const kpis: {
    label: string;
    value: string;
    accent: [number, number, number];
    bg: [number, number, number];
  }[] = [
    {
      label: lang === 'om' ? 'Eegamaa Waliigalaa' : 'Total Expected',
      value: formatETB(summary.totalExpectedETB),
      accent: [11, 31, 58],
      bg: [244, 246, 249],
    },
    {
      label: lang === 'om' ? 'Mirkaneeffame' : 'Verified Collected',
      value: formatETB(summary.totalVerifiedCollectedETB),
      accent: [5, 150, 105],
      bg: [236, 253, 245],
    },
    {
      label: lang === 'om' ? 'Mirkaneessa Eegaa' : 'Pending Verification',
      value: formatETB(summary.totalPendingVerificationETB),
      accent: [217, 119, 6],
      bg: [255, 251, 235],
    },
    {
      label: lang === 'om' ? 'Haftee Hin Kaffalamne' : 'Outstanding Balance',
      value: formatETB(summary.totalUnpaidETB),
      accent: [225, 29, 72],
      bg: [255, 241, 242],
    },
    {
      label: lang === 'om' ? 'Reetii Sassaabbii' : 'Collection Rate',
      value: `${summary.collectionRatePct.toFixed(1)}%`,
      accent: [30, 58, 138],
      bg: [239, 246, 255],
    },
  ];

  kpis.forEach((k, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(...k.bg);
    doc.roundedRect(x, cursorY, kpiW, kpiH, 1.5, 1.5, 'F');
    doc.setDrawColor(...k.accent);
    doc.setLineWidth(0.35);
    doc.line(x, cursorY, x, cursorY + kpiH);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.text(sanitizePdfText(k.label), x + 2.8, cursorY + 5.6, {
      maxWidth: kpiW - 4.5,
    });

    doc.setTextColor(...k.accent);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(sanitizePdfText(k.value), x + 2.8, cursorY + 12.2, {
      maxWidth: kpiW - 4.5,
    });
  });

  cursorY += kpiH + 7;

  // Section 1: Side-by-Side Breakdown — Status Summary + Payment Methods
  const monthContribs = contributions.filter(
    (c) =>
      c.status !== 'voided' &&
      c.ethiopianYear === ethiopianYear &&
      c.ethiopianMonth === ethiopianMonth
  );
  const methodRows = computeMonthlyStatementMethodBreakdown(monthContribs, lang);
  const statusRows = computeMonthlyStatementStatusBreakdown(summary, lang);

  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text(
    lang === 'om'
      ? "1. Cuunfaa Haala Kaffaltii Fi Mala Kaffaltii"
      : '1. Collection Status & Payment Channel Breakdown',
    marginX,
    cursorY
  );

  autoTable(doc, {
    startY: cursorY + 2.5,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontSize: 7.4,
      cellPadding: 2,
    },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59], cellPadding: 1.9 },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [11, 31, 58],
      fontStyle: 'bold',
      fontSize: 7.4,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 50 },
      1: { halign: 'center', cellWidth: 20 },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
    head: [
      [
        lang === 'om' ? 'Haala Kaffaltii' : 'Collection Status',
        lang === 'om' ? 'Miseensa' : 'Members',
        lang === 'om' ? 'Eegamaa (ETB)' : 'Expected (ETB)',
        lang === 'om' ? 'Kaffalame (ETB)' : 'Collected (ETB)',
        lang === 'om' ? 'Haftee (ETB)' : 'Remaining (ETB)',
      ],
    ],
    body: statusRows.map((r) => [
      r.label,
      String(r.count),
      formatETB(r.expectedETB),
      formatETB(r.collectedETB),
      formatETB(r.remainingETB),
    ]),
    foot: [
      [
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        String(summary.expectedMembersCount),
        formatETB(summary.totalExpectedETB),
        formatETB(summary.totalVerifiedCollectedETB),
        formatETB(summary.totalUnpaidETB),
      ],
    ],
  });

  const afterStatusY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY + 35) + 5.5;

  // Payment Method Breakdown Table
  const totalMethodCount = methodRows.reduce((s, r) => s + r.count, 0);
  const totalMethodAmount = addETB(...methodRows.map((r) => r.totalETB));
  autoTable(doc, {
    startY: afterStatusY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontSize: 7.4,
      cellPadding: 2,
    },
    bodyStyles: { fontSize: 7.4, textColor: [30, 41, 59], cellPadding: 1.9 },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [11, 31, 58],
      fontStyle: 'bold',
      fontSize: 7.4,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 64 },
      1: { halign: 'center', cellWidth: 26 },
      2: { halign: 'right' },
      3: { halign: 'right', cellWidth: 28 },
    },
    head: [
      [
        lang === 'om' ? 'Mala Kaffaltii' : 'Payment Channel',
        lang === 'om' ? 'Lakkoofsa' : 'Transactions',
        lang === 'om' ? 'Hanga (ETB)' : 'Total Amount (ETB)',
        lang === 'om' ? 'Qooda %' : 'Share %',
      ],
    ],
    body:
      methodRows.length > 0
        ? methodRows.map((r) => [
            r.label,
            String(r.count),
            formatETB(r.totalETB),
            `${r.sharePct.toFixed(1)}%`,
          ])
        : [
            [
              lang === 'om'
                ? "Kaffaltiin ji'a kana keessatti hin galmoofne."
                : 'No payment transactions recorded for this month.',
              '0',
              formatETB(0),
              '0.0%',
            ],
          ],
    foot: [
      [
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        String(totalMethodCount),
        formatETB(totalMethodAmount),
        methodRows.length > 0 ? '100.0%' : '0.0%',
      ],
    ],
  });

  const afterMethodY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      afterStatusY + 28) + 7;

  // Section 2: Monthly Contribution Transaction Ledger
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text(
    lang === 'om'
      ? `2. Galmee Kaffaltiiwwan Ji'aa (${monthContribs.length})`
      : `2. Monthly Contribution Ledger (${monthContribs.length})`,
    marginX,
    afterMethodY
  );

  const sortedContribs = [...monthContribs].sort((a, b) =>
    (a.receiptNumber || '').localeCompare(b.receiptNumber || '')
  );

  autoTable(doc, {
    startY: afterMethodY + 2.5,
    margin: { left: marginX, right: marginX, top: 14, bottom: 20 },
    theme: 'striped',
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontSize: 7.2,
      cellPadding: 2,
    },
    bodyStyles: { fontSize: 7.1, textColor: [30, 41, 59], cellPadding: 1.8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    footStyles: {
      fillColor: [236, 253, 245],
      textColor: [6, 95, 70],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    columnStyles: {
      0: { cellWidth: 27, fontStyle: 'bold' },
      1: { cellWidth: 21 },
      2: { cellWidth: 42 },
      3: { cellWidth: 24 },
      4: { cellWidth: 24 },
      5: { halign: 'right', cellWidth: 26, fontStyle: 'bold' },
      6: { halign: 'center', cellWidth: 22 },
    },
    head: [
      [
        sanitizePdfText(t.labels.receiptNo),
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        lang === 'om' ? 'Guyyaa' : 'Date',
        sanitizePdfText(t.labels.paymentMethod),
        sanitizePdfText(t.labels.amountETB),
        sanitizePdfText(t.labels.statusLabel),
      ],
    ],
    body:
      sortedContribs.length > 0
        ? sortedContribs.map((c) => [
            sanitizePdfText(c.receiptNumber),
            sanitizePdfText(c.memberId),
            sanitizePdfText(c.memberName),
            sanitizePdfText((c.paymentDate || c.createdAt || '').slice(0, 10)),
            sanitizePdfText(t.paymentMethods[c.paymentMethod] || c.paymentMethod),
            formatETB(c.amountETB),
            sanitizePdfText(t.status[c.status] || c.status),
          ])
        : [
            [
              '-',
              '-',
              lang === 'om' ? "Galmeen kaffaltii hin jiru." : 'No contribution records.',
              '-',
              '-',
              formatETB(0),
              '-',
            ],
          ],
    foot: [
      [
        lang === 'om' ? 'WALIIGALA' : 'TOTAL',
        `${sortedContribs.length}`,
        '',
        '',
        '',
        formatETB(addETB(...sortedContribs.map((c) => c.amountETB))),
        '',
      ],
    ],
  });

  // Official Sign-Off & Transparent Circular Seal Block
  let signY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      afterMethodY + 30) + 10;
  if (signY + 38 > pageHeight - 16) {
    doc.addPage();
    drawInstitutionHeader();
    signY = 50;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, signY, contentW, 31, 1.5, 1.5, 'S');

  // Left: Prepared By
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(
    lang === 'om' ? 'Kan Qopheesse (Faayinaansii)' : 'Prepared By (Finance Officer)',
    marginX + 6,
    signY + 7.5
  );
  doc.setDrawColor(148, 163, 184);
  doc.line(marginX + 6, signY + 21.5, marginX + 64, signY + 21.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.text(
    `${lang === 'om' ? 'Maqaa / Mallattoo' : 'Name / Signature'} · ${issueDateText}`,
    marginX + 6,
    signY + 26
  );

  // Center: Transparent Circular Official Al-Furqaan Stamp
  if (stampDataUrl) {
    const sealSize = 25;
    doc.addImage(
      stampDataUrl,
      'PNG',
      pageWidth / 2 - sealSize / 2,
      signY + 3,
      sealSize,
      sealSize
    );
  }

  // Right: Approved By Director with Signature
  const rightColX = pageWidth - marginX - 64;
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(
    lang === 'om' ? 'Kan Mirkaneesse (Daayirektara)' : 'Approved By (Director)',
    rightColX,
    signY + 7.5
  );
  if (sigAsset?.dataUrl) {
    const sigW = Math.min(38, 10.5 * sigAsset.aspectRatio);
    const sigH = sigW / sigAsset.aspectRatio;
    doc.addImage(sigAsset.dataUrl, 'PNG', rightColX + 8, signY + 11.2, sigW, sigH);
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(rightColX, signY + 21.5, pageWidth - marginX - 6, signY + 21.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.text(
    sanitizePdfText(center.centerName || 'Al-Furqaan Center'),
    rightColX,
    signY + 26,
    { maxWidth: 58 }
  );

  // Consistent Footer + Quranic Ayah + Page Numbering across ALL pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(198, 161, 91);
    doc.setLineWidth(0.35);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    if (footerAyah?.dataUrl) {
      const fH = 5.4;
      const fW = Math.min(125, fH * footerAyah.aspectRatio);
      doc.addImage(
        footerAyah.dataUrl,
        'PNG',
        (pageWidth - fW) / 2,
        pageHeight - 12.2,
        fW,
        fH
      );
    }

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.text(
      `${statementRef}  |  ${sanitizePdfText(center.centerName || 'Al-Furqaan')}`,
      marginX,
      pageHeight - 4.2
    );
    doc.text(
      `${lang === 'om' ? 'Fuula' : 'Page'} ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 4.2,
      { align: 'right' }
    );
  }

  const fileName =
    customFileName || buildMonthlyStatementFileName(ethiopianMonth, ethiopianYear);
  doc.save(fileName);
  return fileName;
}
