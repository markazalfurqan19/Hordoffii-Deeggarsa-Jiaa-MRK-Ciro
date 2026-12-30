import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CenterSetting,
  Contribution,
  Member,
  MonthlyPledge,
  formatETB,
  formatEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  MonthlyCollectionSummary,
  addETB,
  getEthiopianMonthIndex,
  isVerifiedContribution,
  subtractETB,
} from './financeEngine';
import {
  BuiltMemberReportPDF,
  REPORT_QURAN_AYAH,
  drawPdfStampAndSignature,
  getCircularLogoDataUrl,
  renderArabicAyahDataUrl,
  sanitizePdfText,
} from './pdfGenerator';
import { getAlFurqaanDirectorSignature, getAlFurqaanStampDataUrl } from './stampGenerator';

export interface CenterLedgerMethodBreakdownRow {
  method: string;
  label: string;
  verifiedCount: number;
  verifiedETB: number;
  pendingCount: number;
  pendingETB: number;
  sharePct: number;
}

export interface CenterLedgerEntryRow {
  index: number;
  id: string;
  dateDisplay: string;
  receiptNumber: string;
  memberId: string;
  memberName: string;
  periodLabel: string;
  methodLabel: string;
  reference: string;
  status: Contribution['status'];
  statusLabel: string;
  amountETB: number;
  isVerified: boolean;
  runningVerifiedBalanceETB: number;
}

export interface CenterFinancialLedgerData {
  rangeLabel: string;
  filterLabel?: string;
  expectedETB: number;
  verifiedCollectedETB: number;
  pendingETB: number;
  voidedETB: number;
  remainingETB: number;
  collectionRatePct: number;
  verifiedTxCount: number;
  pendingTxCount: number;
  voidedTxCount: number;
  monthlyRows: MonthlyCollectionSummary[];
  methodBreakdown: CenterLedgerMethodBreakdownRow[];
  entries: CenterLedgerEntryRow[];
}

function getLedgerEntrySortKey(c: Contribution): string {
  const yr = String(c.ethiopianYear || 0).padStart(4, '0');
  const mIdx = getEthiopianMonthIndex(c.ethiopianMonth);
  const mo = String(mIdx >= 0 ? mIdx : 99).padStart(2, '0');
  const dt = (c.paymentDate || c.createdAt || '').slice(0, 19);
  const rcpt = c.receiptNumber || '';
  return `${yr}-${mo}-${dt}-${rcpt}`;
}

export function buildCenterFinancialLedgerData(params: {
  monthlyRows: MonthlyCollectionSummary[];
  contributions: Contribution[];
  rangeLabel: string;
  filterLabel?: string;
  lang?: Language;
}): CenterFinancialLedgerData {
  const { monthlyRows, contributions, rangeLabel, filterLabel, lang = 'om' } = params;
  const t = TRANSLATIONS[lang];

  const expectedETB = addETB(...monthlyRows.map((r) => r.totalExpectedETB));
  const sorted = contributions
    .slice()
    .sort((a, b) => getLedgerEntrySortKey(a).localeCompare(getLedgerEntrySortKey(b)));

  let runningVerified = 0;
  let verifiedCollectedETB = 0;
  let pendingETB = 0;
  let voidedETB = 0;
  let verifiedTxCount = 0;
  let pendingTxCount = 0;
  let voidedTxCount = 0;

  const methodMap = new Map<
    string,
    { verifiedCount: number; verifiedETB: number; pendingCount: number; pendingETB: number }
  >();

  const entries: CenterLedgerEntryRow[] = sorted.map((c, idx) => {
    const verified = isVerifiedContribution(c);
    const methodKey = c.paymentMethod || 'other';
    const currentMethod = methodMap.get(methodKey) || {
      verifiedCount: 0,
      verifiedETB: 0,
      pendingCount: 0,
      pendingETB: 0,
    };

    if (verified) {
      runningVerified = addETB(runningVerified, c.amountETB);
      verifiedCollectedETB = addETB(verifiedCollectedETB, c.amountETB);
      verifiedTxCount += 1;
      currentMethod.verifiedCount += 1;
      currentMethod.verifiedETB = addETB(currentMethod.verifiedETB, c.amountETB);
      methodMap.set(methodKey, currentMethod);
    } else if (c.status === 'pending') {
      pendingETB = addETB(pendingETB, c.amountETB);
      pendingTxCount += 1;
      currentMethod.pendingCount += 1;
      currentMethod.pendingETB = addETB(currentMethod.pendingETB, c.amountETB);
      methodMap.set(methodKey, currentMethod);
    } else {
      voidedETB = addETB(voidedETB, c.amountETB);
      voidedTxCount += 1;
    }

    return {
      index: idx + 1,
      id: c.id,
      dateDisplay: formatEthiopianDate(c.paymentDate || c.createdAt || '', {
        withMonthName: false,
        asciiSafe: true,
      }),
      receiptNumber: c.receiptNumber || '-',
      memberId: c.memberId,
      memberName: c.memberName,
      periodLabel: `${c.ethiopianMonth} ${c.ethiopianYear}`,
      methodLabel: t.paymentMethods[c.paymentMethod] || c.paymentMethod,
      reference: c.transactionReference || c.proofFileName || '-',
      status: c.status,
      statusLabel: t.status[c.status] || c.status,
      amountETB: c.amountETB,
      isVerified: verified,
      runningVerifiedBalanceETB: runningVerified,
    };
  });

  const remainingETB = Math.max(0, subtractETB(expectedETB, verifiedCollectedETB));
  const collectionRatePct =
    expectedETB > 0
      ? Math.min(100, Math.round((verifiedCollectedETB / expectedETB) * 1000) / 10)
      : 0;

  const methodBreakdown: CenterLedgerMethodBreakdownRow[] = Array.from(methodMap.entries())
    .map(([method, stats]) => ({
      method,
      label: t.paymentMethods[method as keyof typeof t.paymentMethods] || method,
      verifiedCount: stats.verifiedCount,
      verifiedETB: stats.verifiedETB,
      pendingCount: stats.pendingCount,
      pendingETB: stats.pendingETB,
      sharePct:
        verifiedCollectedETB > 0
          ? Math.round((stats.verifiedETB / verifiedCollectedETB) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.verifiedETB - a.verifiedETB);

  return {
    rangeLabel,
    filterLabel,
    expectedETB,
    verifiedCollectedETB,
    pendingETB,
    voidedETB,
    remainingETB,
    collectionRatePct,
    verifiedTxCount,
    pendingTxCount,
    voidedTxCount,
    monthlyRows,
    methodBreakdown,
    entries,
  };
}

export async function buildCenterFinancialLedgerPDF(params: {
  center: CenterSetting;
  monthlyRows: MonthlyCollectionSummary[];
  contributions: Contribution[];
  membersCount: number;
  rangeLabel: string;
  filterLabel?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    center,
    monthlyRows,
    contributions,
    membersCount,
    rangeLabel,
    filterLabel,
    lang = 'om',
    customFileName,
  } = params;
  const t = TRANSLATIONS[lang];
  const ledger = buildCenterFinancialLedgerData({
    monthlyRows,
    contributions,
    rangeLabel,
    filterLabel,
    lang,
  });

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentW = pageWidth - marginX * 2;

  const [logoDataUrl, stampDataUrl, sigAsset] = await Promise.all([
    getCircularLogoDataUrl(),
    getAlFurqaanStampDataUrl(),
    getAlFurqaanDirectorSignature(),
  ]);

  const ayahImg = renderArabicAyahDataUrl({
    text: REPORT_QURAN_AYAH,
    color: '#F3E5AB',
    fontSizePx: 26,
    align: 'right',
    maxWidthPx: 1400,
  });

  const centerName = sanitizePdfText(center.centerName || t.centerDefaultName);
  const generatedDate = sanitizePdfText(
    formatEthiopianDate(new Date(), { withMonthName: true, asciiSafe: true })
  );

  // Midnight Blue + Gold Header Banner
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 30, pageWidth, 1.3, 'F');

  const textX = logoDataUrl ? 34 : marginX;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 5.5, 19, 19);
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(centerName, textX, 11.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? 'GABAASA GUUTUU GALMEE HERREGA FAAYINAANSII GIDDU-GALAA'
        : 'FULL CENTER FINANCIAL LEDGER SUMMARY REPORT'
    ),
    textX,
    17.8
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const metaParts = [
    `${lang === 'om' ? 'Waqtii' : 'Period'}: ${rangeLabel}`,
    `${lang === 'om' ? 'Miseensota' : 'Members'}: ${membersCount}`,
    `${t.labels.date}: ${generatedDate}`,
    filterLabel ? `${lang === 'om' ? 'Calallii' : 'Filter'}: ${filterLabel}` : '',
  ].filter(Boolean);
  doc.text(sanitizePdfText(metaParts.join('  |  ')), textX, 24);

  if (ayahImg) {
    const ayahW = 104;
    const ayahH = Math.min(7.5, ayahW / ayahImg.aspectRatio);
    doc.addImage(ayahImg.dataUrl, 'PNG', pageWidth - marginX - ayahW, 7, ayahW, ayahH);
  }

  let cursorY = 36;

  // Executive KPI Cards (5 across landscape width)
  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 4) / 5;
  const kpiH = 16;
  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    bg: [number, number, number];
    border: [number, number, number];
    valColor: [number, number, number];
  }> = [
    {
      label: lang === 'om' ? 'Galma Eegamuu' : 'Total Target',
      value: formatETB(ledger.expectedETB),
      sub: `${monthlyRows.length} ${lang === 'om' ? "ji'a" : 'month(s)'}`,
      bg: [248, 250, 252],
      border: [203, 213, 225],
      valColor: [15, 23, 42],
    },
    {
      label: lang === 'om' ? "Buusii Mirkanaa'e" : 'Verified Collected',
      value: formatETB(ledger.verifiedCollectedETB),
      sub: `${ledger.verifiedTxCount} tx`,
      bg: [236, 253, 245],
      border: [167, 243, 208],
      valColor: [4, 120, 87],
    },
    {
      label: lang === 'om' ? 'Mirkana Eegaa' : 'Pending Review',
      value: formatETB(ledger.pendingETB),
      sub: `${ledger.pendingTxCount} tx`,
      bg: [239, 246, 255],
      border: [191, 219, 254],
      valColor: [29, 78, 216],
    },
    {
      label: lang === 'om' ? 'Haftee Hin Kaffalamne' : 'Unpaid Balance',
      value: formatETB(ledger.remainingETB),
      sub: `${lang === 'om' ? 'Haqame' : 'Voided'}: ${formatETB(ledger.voidedETB)}`,
      bg: [255, 251, 235],
      border: [253, 230, 138],
      valColor: [180, 83, 9],
    },
    {
      label: lang === 'om' ? 'Raawwii Galmaa (%)' : 'Collection Rate',
      value: `${ledger.collectionRatePct.toFixed(1)}%`,
      sub: `${membersCount} ${lang === 'om' ? 'miseensa' : 'members'}`,
      bg: [248, 250, 252],
      border: [203, 213, 225],
      valColor: [11, 31, 58],
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(...kpi.bg);
    doc.setDrawColor(...kpi.border);
    doc.roundedRect(x, cursorY, kpiW, kpiH, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(kpi.label.toUpperCase()), x + 3, cursorY + 4.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    doc.setTextColor(...kpi.valColor);
    doc.text(sanitizePdfText(kpi.value), x + 3, cursorY + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(kpi.sub), x + 3, cursorY + 13.8);
  });

  cursorY += kpiH + 6;

  // Section 1: Monthly Target vs Actual Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? "1. Madaallii Galma Ji'aa Fi Buusii Qabatamaa"
        : '1. Monthly Target vs Actual Collection Summary'
    ),
    marginX,
    cursorY
  );
  cursorY += 2;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.4,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: { fillColor: [20, 36, 58], textColor: [255, 255, 255], fontSize: 7.2 },
    footStyles: { fillColor: [241, 245, 249], textColor: [11, 31, 58], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    columnStyles: {
      1: { halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    head: [
      [
        sanitizePdfText(t.labels.ethiopianMonth),
        sanitizePdfText(lang === 'om' ? 'Miseensota' : 'Expected Mbrs'),
        sanitizePdfText(lang === 'om' ? 'Galma (ETB)' : 'Target (ETB)'),
        sanitizePdfText(lang === 'om' ? 'Sassaabame (ETB)' : 'Actual Verified'),
        sanitizePdfText(lang === 'om' ? 'Pending (ETB)' : 'Pending (ETB)'),
        sanitizePdfText(lang === 'om' ? 'Haftee (ETB)' : 'Remaining (ETB)'),
        sanitizePdfText(lang === 'om' ? 'Raawwii (%)' : 'Rate (%)'),
      ],
    ],
    body: ledger.monthlyRows.map((row) => [
      sanitizePdfText(`${row.ethiopianMonth} ${row.ethiopianYear} E.C.`),
      String(row.expectedMembersCount),
      formatETB(row.totalExpectedETB),
      formatETB(row.totalVerifiedCollectedETB),
      row.totalPendingVerificationETB > 0 ? formatETB(row.totalPendingVerificationETB) : '-',
      formatETB(row.totalUnpaidETB),
      `${row.collectionRatePct}%`,
    ]),
    foot: [
      [
        sanitizePdfText(lang === 'om' ? 'WALIIGALA' : 'TOTAL'),
        '-',
        formatETB(ledger.expectedETB),
        formatETB(ledger.verifiedCollectedETB),
        ledger.pendingETB > 0 ? formatETB(ledger.pendingETB) : '-',
        formatETB(ledger.remainingETB),
        `${ledger.collectionRatePct.toFixed(1)}%`,
      ],
    ],
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 40) +
    6;

  // Section 2: Payment Method Breakdown
  if (ledger.methodBreakdown.length > 0) {
    if (cursorY > pageHeight - 48) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(11, 31, 58);
    doc.text(
      sanitizePdfText(
        lang === 'om' ? '2. Qoqqooddaa Mala Kaffaltii' : '2. Payment Method Breakdown'
      ),
      marginX,
      cursorY
    );
    cursorY += 2;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      styles: {
        fontSize: 7.3,
        cellPadding: 1.9,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: { fillColor: [32, 59, 91], textColor: [255, 255, 255], fontSize: 7.1 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'right' },
        3: { halign: 'center' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
      },
      head: [
        [
          sanitizePdfText(t.labels.paymentMethod),
          sanitizePdfText(lang === 'om' ? 'Lakk. Mirkanaa\'e' : 'Verified Tx'),
          sanitizePdfText(lang === 'om' ? 'Mirkanaa\'e (ETB)' : 'Verified (ETB)'),
          sanitizePdfText(lang === 'om' ? 'Lakk. Pending' : 'Pending Tx'),
          sanitizePdfText(lang === 'om' ? 'Pending (ETB)' : 'Pending (ETB)'),
          sanitizePdfText(lang === 'om' ? 'Qooda (%)' : 'Share (%)'),
        ],
      ],
      body: ledger.methodBreakdown.map((m) => [
        sanitizePdfText(m.label),
        String(m.verifiedCount),
        formatETB(m.verifiedETB),
        String(m.pendingCount),
        m.pendingETB > 0 ? formatETB(m.pendingETB) : '-',
        `${m.sharePct.toFixed(1)}%`,
      ]),
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) +
      6;
  }

  // Section 3: Full Itemized Center Transaction Ledger
  if (cursorY > pageHeight - 46) {
    doc.addPage();
    cursorY = 16;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `3. Galmee Kaffaltii Guutuu Giddu-galaa (${ledger.entries.length})`
        : `3. Itemized Center Financial Ledger (${ledger.entries.length} Entries)`
    ),
    marginX,
    cursorY
  );
  cursorY += 2;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 6.7,
      cellPadding: 1.7,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [11, 31, 58], textColor: [255, 255, 255], fontSize: 6.6 },
    footStyles: { fillColor: [241, 245, 249], textColor: [11, 31, 58], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 20 },
      2: { fontStyle: 'bold', cellWidth: 29 },
      3: { cellWidth: 22 },
      4: { cellWidth: 42 },
      5: { cellWidth: 27 },
      6: { cellWidth: 25 },
      7: { cellWidth: 28 },
      8: { halign: 'center', cellWidth: 21 },
      9: { halign: 'right', cellWidth: 24 },
      10: { halign: 'right', cellWidth: 26, fontStyle: 'bold' },
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.date),
        sanitizePdfText(t.labels.receiptNo),
        sanitizePdfText(t.labels.memberCode),
        sanitizePdfText(t.labels.fullName),
        sanitizePdfText(lang === 'om' ? 'Waqtii' : 'Period'),
        sanitizePdfText(lang === 'om' ? 'Mala' : 'Method'),
        sanitizePdfText(lang === 'om' ? 'FT / Ragaa' : 'Ref / Proof'),
        sanitizePdfText(t.labels.statusLabel),
        sanitizePdfText(lang === 'om' ? 'Hanga' : 'Amount'),
        sanitizePdfText(lang === 'om' ? 'Kuufama' : 'Running Bal.'),
      ],
    ],
    body:
      ledger.entries.length > 0
        ? ledger.entries.map((entry) => [
            String(entry.index),
            entry.dateDisplay,
            sanitizePdfText(entry.receiptNumber),
            sanitizePdfText(entry.memberId),
            sanitizePdfText(entry.memberName),
            sanitizePdfText(entry.periodLabel),
            sanitizePdfText(entry.methodLabel),
            sanitizePdfText(entry.reference),
            sanitizePdfText(entry.statusLabel),
            formatETB(entry.amountETB),
            formatETB(entry.runningVerifiedBalanceETB),
          ])
        : [
            [
              '-',
              '-',
              '-',
              '-',
              sanitizePdfText(
                lang === 'om'
                  ? 'Kaffaltiin waqtii kana keessatti galmaa\'e hin jiru.'
                  : 'No ledger entries found in the selected period.'
              ),
              '-',
              '-',
              '-',
              '-',
              formatETB(0),
              formatETB(0),
            ],
          ],
    foot: [
      [
        '',
        '',
        '',
        '',
        sanitizePdfText(
          lang === 'om'
            ? `Waliigala Mirkanaa'e (${ledger.verifiedTxCount} tx)`
            : `Verified Ledger Total (${ledger.verifiedTxCount} tx)`
        ),
        '',
        '',
        '',
        '',
        formatETB(ledger.verifiedCollectedETB),
        formatETB(ledger.verifiedCollectedETB),
      ],
    ],
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 8) {
        const entry = ledger.entries[hookData.row.index];
        if (!entry) return;
        if (entry.isVerified) {
          hookData.cell.styles.textColor = [4, 120, 87];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (entry.status === 'pending') {
          hookData.cell.styles.textColor = [180, 83, 9];
          hookData.cell.styles.fontStyle = 'bold';
        } else {
          hookData.cell.styles.textColor = [190, 18, 60];
        }
      }
    },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) +
    6;

  // Stamp & Signature Block
  if (cursorY > pageHeight - 38) {
    doc.addPage();
    cursorY = 18;
  }
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om' ? 'Mirkaneessa Galmee Faayinaansii' : 'Official Financial Ledger Verification'
    ),
    marginX,
    cursorY + 6
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `Ragaan kun ${centerName} irraa qophaa'e. Kaffaltiin mirkanaa'e qofti kuufama herregaa keessatti herregama.`
        : `Issued by ${centerName}. Only verified contributions are included in the running verified ledger balance.`
    ),
    marginX,
    cursorY + 11,
    { maxWidth: 165 }
  );
  if (center.bankAccountDetails) {
    doc.setFontSize(6.6);
    doc.text(sanitizePdfText(center.bankAccountDetails), marginX, cursorY + 19, {
      maxWidth: 165,
    });
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - marginX - 28,
    stampY: cursorY + 2,
    stampSize: 21,
    sigWidth: 36,
    fallbackRightX: pageWidth - marginX,
    fallbackY: cursorY + 24,
    fallbackFontSize: 7.5,
    stampDataUrl,
    sigAsset,
  });

  // Footer pagination on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 9.5, pageWidth - marginX, pageHeight - 9.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(`${centerName}  |  ${rangeLabel}`), marginX, pageHeight - 5.5);
    doc.text(
      `${lang === 'om' ? 'Fuula' : 'Page'} ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 5.5,
      { align: 'right' }
    );
  }

  const fileName = customFileName || `Al-Furqaan-Center-Ledger-${Date.now()}.pdf`;
  const blob = doc.output('blob');
  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function downloadCenterFinancialLedgerPDF(
  params: Parameters<typeof buildCenterFinancialLedgerPDF>[0]
): Promise<string> {
  const built = await buildCenterFinancialLedgerPDF(params);
  built.save();
  return built.fileName;
}

function escapeSafeCsvCell(value: string | number | undefined | null): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (neutralized.includes(',') || neutralized.includes('"') || neutralized.includes('\n')) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildFilteredMemberContributionCSV(params: {
  members: Member[];
  pledges: MonthlyPledge[];
  monthlyRows: MonthlyCollectionSummary[];
  contributions: Contribution[];
  rangeLabel: string;
}): string {
  const { members, pledges, monthlyRows, contributions, rangeLabel } = params;

  const pledgeByMember = new Map<string, MonthlyPledge>();
  pledges.forEach((p) => {
    const prev = pledgeByMember.get(p.memberId);
    if (!prev || p.status === 'active') {
      pledgeByMember.set(p.memberId, p);
    }
  });

  const expectedByMember = new Map<string, number>();
  const paidByMember = new Map<string, number>();
  const pendingByMember = new Map<string, number>();
  const remainingByMember = new Map<string, number>();

  monthlyRows.forEach((summary) => {
    summary.rows.forEach((r) => {
      const id = r.member.memberId;
      expectedByMember.set(id, addETB(expectedByMember.get(id) || 0, r.expectedAmountETB));
      paidByMember.set(id, addETB(paidByMember.get(id) || 0, r.paidAmountETB));
      pendingByMember.set(id, addETB(pendingByMember.get(id) || 0, r.pendingAmountETB));
      remainingByMember.set(id, addETB(remainingByMember.get(id) || 0, r.remainingAmountETB));
    });
  });

  const txCountByMember = new Map<string, number>();
  const lastReceiptByMember = new Map<string, { sortKey: string; receiptNumber: string }>();

  contributions.forEach((c) => {
    if (c.status === 'voided') return;
    txCountByMember.set(c.memberId, (txCountByMember.get(c.memberId) || 0) + 1);
    const sortKey = getLedgerEntrySortKey(c);
    const prev = lastReceiptByMember.get(c.memberId);
    if (!prev || sortKey >= prev.sortKey) {
      lastReceiptByMember.set(c.memberId, { sortKey, receiptNumber: c.receiptNumber });
    }
  });

  const headers = [
    'MemberID',
    'FullName',
    'Gender',
    'Status',
    'Category',
    'PhoneNumber',
    'WhatsAppPhone',
    'TelegramUsername',
    'Email',
    'City',
    'Kebele',
    'ActiveMonthlyPledgeETB',
    'PeriodRange',
    'ExpectedETB',
    'VerifiedPaidETB',
    'PendingETB',
    'RemainingETB',
    'CollectionRatePct',
    'ContributionCount',
    'LastReceiptNo',
  ];

  const dataRows = members.map((m) => {
    const pledge = pledgeByMember.get(m.memberId);
    const monthlyPledgeETB = pledge ? pledge.monthlyAmountETB : m.monthlyPledgeETB;
    const expected = expectedByMember.get(m.memberId) || 0;
    const paid = paidByMember.get(m.memberId) || 0;
    const pending = pendingByMember.get(m.memberId) || 0;
    const remaining = remainingByMember.get(m.memberId) || 0;
    const ratePct = expected > 0 ? Math.min(100, Math.round((paid / expected) * 1000) / 10) : 0;
    const txCount = txCountByMember.get(m.memberId) || 0;
    const lastReceipt = lastReceiptByMember.get(m.memberId)?.receiptNumber || '';

    return [
      m.memberId,
      m.fullName,
      m.gender || 'unspecified',
      m.status,
      m.category || 'other',
      m.phoneNumber,
      m.whatsappPhone || '',
      m.telegramUsername || '',
      m.email || m.memberAccountEmail || '',
      m.city || '',
      m.kebele || '',
      monthlyPledgeETB,
      rangeLabel,
      expected,
      paid,
      pending,
      remaining,
      ratePct,
      txCount,
      lastReceipt,
    ].map(escapeSafeCsvCell);
  });

  const totalExpected = addETB(...members.map((m) => expectedByMember.get(m.memberId) || 0));
  const totalPaid = addETB(...members.map((m) => paidByMember.get(m.memberId) || 0));
  const totalPending = addETB(...members.map((m) => pendingByMember.get(m.memberId) || 0));
  const totalRemaining = addETB(...members.map((m) => remainingByMember.get(m.memberId) || 0));
  const totalTx = members.reduce((sum, m) => sum + (txCountByMember.get(m.memberId) || 0), 0);
  const totalRate =
    totalExpected > 0 ? Math.min(100, Math.round((totalPaid / totalExpected) * 1000) / 10) : 0;

  const totalsRow = [
    'TOTAL',
    `${members.length} members`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    addETB(...members.map((m) => pledgeByMember.get(m.memberId)?.monthlyAmountETB ?? m.monthlyPledgeETB)),
    rangeLabel,
    totalExpected,
    totalPaid,
    totalPending,
    totalRemaining,
    totalRate,
    totalTx,
    '',
  ].map(escapeSafeCsvCell);

  return '\uFEFF' + [headers.map(escapeSafeCsvCell).join(','), ...dataRows.map((r) => r.join(',')), totalsRow.join(',')].join('\n');
}

export function downloadFilteredMemberContributionCSV(
  params: Parameters<typeof buildFilteredMemberContributionCSV>[0] & { fileName?: string }
): void {
  const csv = buildFilteredMemberContributionCSV(params);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    params.fileName || `Al-Furqaan-Members-Contribution-Summary-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
