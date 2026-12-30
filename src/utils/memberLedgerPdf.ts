import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  formatETB,
  formatEthiopianDate,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  ComputedMemberObligation,
  addETB,
  computeMemberPeriodObligation,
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
import { normalizeCustomBounds, normalizeRecordDateToIso } from './memberDateFilter';

export type MemberLedgerScope = 'year' | 'all' | 'custom';

export interface LedgerTransactionRow {
  index: number;
  id: string;
  dateDisplay: string;
  receiptNumber: string;
  periodLabel: string;
  ethiopianMonth: string;
  ethiopianYear: number;
  methodLabel: string;
  reference: string;
  status: Contribution['status'];
  statusLabel: string;
  amountETB: number;
  isVerified: boolean;
  runningVerifiedBalanceETB: number;
  notes: string;
}

export interface MemberLedgerTotals {
  verifiedETB: number;
  pendingETB: number;
  voidedOrRejectedETB: number;
  totalTransactionCount: number;
  verifiedCount: number;
  pendingCount: number;
  voidedCount: number;
}

export interface MemberLedgerMethodSummary {
  method: string;
  label: string;
  count: number;
  verifiedETB: number;
}

export interface MemberLedgerSummaryData {
  member: Member;
  scope: MemberLedgerScope;
  ethiopianYear: number;
  startDate?: string;
  endDate?: string;
  activePledge: MonthlyPledge | null;
  monthlyPledgeETB: number;
  yearObligations: ComputedMemberObligation[];
  yearExpectedETB: number;
  yearVerifiedPaidETB: number;
  yearPendingETB: number;
  yearRemainingETB: number;
  paidMonthsCount: number;
  partialMonthsCount: number;
  overdueMonthsCount: number;
  unpaidMonthsCount: number;
  collectionRatePct: number;
  lifetimeVerifiedETB: number;
  lifetimePendingETB: number;
  lifetimeTransactionCount: number;
  transactions: LedgerTransactionRow[];
  methodBreakdown: MemberLedgerMethodSummary[];
  totals: MemberLedgerTotals;
  pledgeHistory: PledgeHistoryEntry[];
}

export function formatStatementDateRangeLabel(
  startDate?: string,
  endDate?: string,
  lang: Language = 'om'
): string {
  const { start, end } = normalizeCustomBounds(startDate || '', endDate || '');
  if (start && end) return `${start} to ${end}`;
  if (start) return lang === 'om' ? `${start} irraa` : `From ${start}`;
  if (end) return lang === 'om' ? `Hanga ${end}` : `Until ${end}`;
  return lang === 'om' ? 'Yeroo Hunda' : 'All Dates';
}

export function buildMemberLedgerPdfFileName(
  member: Pick<Member, 'memberId' | 'fullName'>,
  ethiopianYear: number,
  scope: MemberLedgerScope = 'year',
  startDate?: string,
  endDate?: string
): string {
  const safeId = (member.memberId || 'MEMBER')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase();
  if (scope === 'custom') {
    const { start, end } = normalizeCustomBounds(startDate || '', endDate || '');
    const fromPart = start || 'Start';
    const toPart = end || new Date().toISOString().slice(0, 10);
    return `Al-Furqaan-Statement-${safeId || 'MEMBER'}-${fromPart}_to_${toPart}.pdf`;
  }
  const suffix = scope === 'all' ? 'All-Time' : `${ethiopianYear}-EC`;
  return `Al-Furqaan-Ledger-${safeId || 'MEMBER'}-${suffix}.pdf`;
}

function getContributionSortKey(c: Contribution): string {
  const yr = String(c.ethiopianYear || 0).padStart(4, '0');
  const mIdx = getEthiopianMonthIndex(c.ethiopianMonth);
  const mo = String(mIdx >= 0 ? mIdx : 99).padStart(2, '0');
  const dt = (c.paymentDate || c.createdAt || '').slice(0, 19);
  const rcpt = c.receiptNumber || '';
  return `${yr}-${mo}-${dt}-${rcpt}`;
}

export function buildMemberLedgerSummaryData(params: {
  member: Member;
  pledges: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions: Contribution[];
  ethiopianYear: number;
  scope?: MemberLedgerScope;
  startDate?: string;
  endDate?: string;
  lang?: Language;
  nowEth?: { year: number; month: string; day: number; monthNumber: number };
}): MemberLedgerSummaryData {
  const {
    member,
    pledges,
    pledgeHistory = [],
    obligations = [],
    contributions,
    ethiopianYear,
    scope = 'year',
    startDate,
    endDate,
    lang = 'om',
    nowEth = getCurrentEthiopianDate(),
  } = params;

  const bounds = normalizeCustomBounds(startDate || '', endDate || '');

  const t = TRANSLATIONS[lang];
  const memberContributions = contributions.filter((c) => c.memberId === member.memberId);

  const activePledge =
    pledges.find((p) => p.memberId === member.memberId && p.status === 'active') ||
    pledges.find((p) => p.memberId === member.memberId) ||
    null;

  const monthlyPledgeETB = activePledge?.monthlyAmountETB ?? member.monthlyPledgeETB ?? 0;

  const yearObligations = ETHIOPIAN_MONTHS.map((month) => {
    const existingOb = obligations.find(
      (ob) =>
        ob.memberId === member.memberId &&
        ob.ethiopianYear === ethiopianYear &&
        ob.ethiopianMonth === month
    );
    return computeMemberPeriodObligation({
      member,
      pledge: activePledge,
      pledgeHistory,
      existingObligation: existingOb || null,
      contributions: memberContributions,
      ethiopianYear,
      ethiopianMonth: month,
      nowEth,
    });
  });

  const yearExpectedETB = addETB(...yearObligations.map((o) => o.expectedAmountETB));
  const yearVerifiedPaidETB = addETB(...yearObligations.map((o) => o.paidAmountETB));
  const yearPendingETB = addETB(...yearObligations.map((o) => o.pendingAmountETB));
  const yearRemainingETB = Math.max(0, subtractETB(yearExpectedETB, yearVerifiedPaidETB));
  const paidMonthsCount = yearObligations.filter((o) => o.status === 'paid').length;
  const partialMonthsCount = yearObligations.filter((o) => o.status === 'partially_paid').length;
  const overdueMonthsCount = yearObligations.filter((o) => o.status === 'overdue').length;
  const unpaidMonthsCount = yearObligations.filter(
    (o) => o.status === 'unpaid' || o.status === 'pending_verification'
  ).length;
  const collectionRatePct =
    yearExpectedETB > 0
      ? Math.min(100, Math.round((yearVerifiedPaidETB / yearExpectedETB) * 1000) / 10)
      : 0;

  const lifetimeVerifiedETB = addETB(
    ...memberContributions.filter(isVerifiedContribution).map((c) => c.amountETB)
  );
  const lifetimePendingETB = addETB(
    ...memberContributions.filter((c) => c.status === 'pending').map((c) => c.amountETB)
  );

  const scopedContributions = (
    scope === 'year'
      ? memberContributions.filter((c) => c.ethiopianYear === ethiopianYear)
      : scope === 'custom'
      ? memberContributions.filter((c) => {
          if (!bounds.start && !bounds.end) return true;
          const iso = normalizeRecordDateToIso(c.paymentDate || c.createdAt || '');
          if (!iso) return false;
          if (bounds.start && iso < bounds.start) return false;
          if (bounds.end && iso > bounds.end) return false;
          return true;
        })
      : memberContributions
  )
    .slice()
    .sort((a, b) => getContributionSortKey(a).localeCompare(getContributionSortKey(b)));

  let runningVerified = 0;
  let verifiedETB = 0;
  let pendingETB = 0;
  let voidedOrRejectedETB = 0;
  let verifiedCount = 0;
  let pendingCount = 0;
  let voidedCount = 0;

  const transactions: LedgerTransactionRow[] = scopedContributions.map((c, idx) => {
    const verified = isVerifiedContribution(c);
    if (verified) {
      runningVerified = addETB(runningVerified, c.amountETB);
      verifiedETB = addETB(verifiedETB, c.amountETB);
      verifiedCount += 1;
    } else if (c.status === 'pending') {
      pendingETB = addETB(pendingETB, c.amountETB);
      pendingCount += 1;
    } else {
      voidedOrRejectedETB = addETB(voidedOrRejectedETB, c.amountETB);
      voidedCount += 1;
    }

    return {
      index: idx + 1,
      id: c.id,
      dateDisplay: formatEthiopianDate(c.paymentDate || c.createdAt || '', {
        withMonthName: false,
        asciiSafe: true,
      }),
      receiptNumber: c.receiptNumber || '-',
      periodLabel: `${c.ethiopianMonth} ${c.ethiopianYear}`,
      ethiopianMonth: c.ethiopianMonth,
      ethiopianYear: c.ethiopianYear,
      methodLabel: t.paymentMethods[c.paymentMethod] || c.paymentMethod,
      reference: c.transactionReference || c.proofFileName || '-',
      status: c.status,
      statusLabel: t.status[c.status] || c.status,
      amountETB: c.amountETB,
      isVerified: verified,
      runningVerifiedBalanceETB: runningVerified,
      notes: c.notes || '',
    };
  });

  const methodMap = new Map<string, { count: number; verifiedETB: number }>();
  scopedContributions.forEach((c) => {
    const key = c.paymentMethod || 'other';
    const prev = methodMap.get(key) || { count: 0, verifiedETB: 0 };
    methodMap.set(key, {
      count: prev.count + 1,
      verifiedETB: isVerifiedContribution(c)
        ? addETB(prev.verifiedETB, c.amountETB)
        : prev.verifiedETB,
    });
  });
  const methodBreakdown: MemberLedgerMethodSummary[] = Array.from(methodMap.entries())
    .map(([method, stats]) => ({
      method,
      label: sanitizePdfText(t.paymentMethods[method as Contribution['paymentMethod']] || method),
      count: stats.count,
      verifiedETB: stats.verifiedETB,
    }))
    .sort((a, b) => b.verifiedETB - a.verifiedETB);

  const memberPledgeHistory = pledgeHistory
    .filter((h) => h.memberId === member.memberId)
    .slice()
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  return {
    member,
    scope,
    ethiopianYear,
    startDate: bounds.start || undefined,
    endDate: bounds.end || undefined,
    activePledge,
    monthlyPledgeETB,
    yearObligations,
    yearExpectedETB,
    yearVerifiedPaidETB,
    yearPendingETB,
    yearRemainingETB,
    paidMonthsCount,
    partialMonthsCount,
    overdueMonthsCount,
    unpaidMonthsCount,
    collectionRatePct,
    lifetimeVerifiedETB,
    lifetimePendingETB,
    lifetimeTransactionCount: memberContributions.length,
    transactions,
    methodBreakdown,
    totals: {
      verifiedETB,
      pendingETB,
      voidedOrRejectedETB,
      totalTransactionCount: scopedContributions.length,
      verifiedCount,
      pendingCount,
      voidedCount,
    },
    pledgeHistory: memberPledgeHistory,
  };
}

export async function buildMemberFinancialLedgerPDF(params: {
  member: Member;
  pledges: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions: Contribution[];
  center: CenterSetting;
  ethiopianYear: number;
  scope?: MemberLedgerScope;
  startDate?: string;
  endDate?: string;
  lang?: Language;
  customFileName?: string;
}): Promise<BuiltMemberReportPDF> {
  const {
    member,
    pledges,
    pledgeHistory = [],
    obligations = [],
    contributions,
    center,
    ethiopianYear,
    scope = 'year',
    startDate,
    endDate,
    lang = 'om',
    customFileName,
  } = params;

  const t = TRANSLATIONS[lang];
  const ledger = buildMemberLedgerSummaryData({
    member,
    pledges,
    pledgeHistory,
    obligations,
    contributions,
    ethiopianYear,
    scope,
    startDate,
    endDate,
    lang,
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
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
    fontSizePx: 28,
    align: 'center',
    maxWidthPx: 1400,
  });

  const centerName = sanitizePdfText(center.centerName || t.centerDefaultName);
  const scopeLabel =
    scope === 'custom'
      ? formatStatementDateRangeLabel(ledger.startDate, ledger.endDate, lang)
      : scope === 'all'
      ? lang === 'om'
        ? 'Seenaa Yeroo Hundaa (All-Time)'
        : 'All-Time Ledger'
      : `${ethiopianYear} E.C.`;
  const generatedDate = sanitizePdfText(
    formatEthiopianDate(new Date(), { withMonthName: true, asciiSafe: true })
  );

  // Header Banner (Midnight Blue + Gold Accent)
  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(212, 175, 55);
  doc.rect(0, 34, pageWidth, 1.3, 'F');

  const headerTextX = logoDataUrl ? 34 : marginX;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', marginX, 6, 19, 19);
  }

  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(centerName, headerTextX, 11.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(
    sanitizePdfText(
      scope === 'custom'
        ? lang === 'om'
          ? 'IBSA FAAYINAANSII MISEENSAA (DHUUNFAA)'
          : 'INDIVIDUAL MEMBER FINANCIAL STATEMENT'
        : lang === 'om'
        ? 'GABAASA HERREGA FAAYINAANSII MISEENSAA'
        : 'MEMBER FINANCIAL LEDGER SUMMARY'
    ),
    headerTextX,
    17.5
  );

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const metaLine = [
    `${lang === 'om' ? 'Daangaa' : 'Scope'}: ${scopeLabel}`,
    `${t.labels.date}: ${generatedDate}`,
    center.phone ? sanitizePdfText(center.phone) : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(metaLine, headerTextX, 23);

  if (ayahImg) {
    const ayahW = 128;
    const ayahH = ayahW / ayahImg.aspectRatio;
    doc.addImage(ayahImg.dataUrl, 'PNG', (pageWidth - ayahW) / 2, 25.5, ayahW, Math.min(ayahH, 7.2));
  }

  // Scope pill in header right
  doc.setFillColor(212, 175, 55);
  doc.roundedRect(pageWidth - marginX - 36, 7.5, 36, 7, 1.5, 1.5, 'F');
  doc.setTextColor(11, 31, 58);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(sanitizePdfText(member.memberId), pageWidth - marginX - 18, 12.1, { align: 'center' });

  let cursorY = 40;

  // Member Profile Summary Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, cursorY, contentW, 25, 2, 2, 'FD');

  doc.setFillColor(11, 31, 58);
  doc.rect(marginX, cursorY, 2.2, 25, 'F');

  const col1X = marginX + 6;
  const col2X = marginX + contentW * 0.36;
  const col3X = marginX + contentW * 0.69;

  const drawField = (x: number, y: number, label: string, value: string, bold = true) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(label.toUpperCase()), x, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(value || '-'), x, y + 3.6, { maxWidth: contentW * 0.31 });
  };

  const categoryLabel =
    (member.category && t.memberCategories[member.category]) || member.category || '-';
  const locationLabel = [member.city, member.kebele].filter(Boolean).join(', ') || '-';
  const regDateLabel = formatEthiopianDate(member.registrationDate || member.createdAt || '', {
    withMonthName: false,
    asciiSafe: true,
  });
  const statusLabel = t.status[member.status] || member.status;

  drawField(col1X, cursorY + 5, lang === 'om' ? 'Maqaa Guutuu' : 'Full Name', member.fullName);
  drawField(
    col1X,
    cursorY + 13.5,
    lang === 'om' ? 'Bilbila Fi WhatsApp' : 'Phone & WhatsApp',
    [member.phoneNumber, member.whatsappPhone].filter(Boolean).join(' / ') || '-'
  );
  drawField(
    col1X,
    cursorY + 21.5,
    lang === 'om' ? 'Teessoo' : 'Location',
    locationLabel,
    false
  );

  drawField(
    col2X,
    cursorY + 5,
    lang === 'om' ? 'Koodii Fi Haala' : 'ID & Status',
    `${member.memberId}  |  ${statusLabel}`
  );
  drawField(
    col2X,
    cursorY + 13.5,
    lang === 'om' ? 'Ramaddii' : 'Category',
    categoryLabel
  );
  drawField(
    col2X,
    cursorY + 21.5,
    'Email / Telegram',
    [member.email || member.memberAccountEmail, member.telegramUsername].filter(Boolean).join(' | ') || '-',
    false
  );

  drawField(
    col3X,
    cursorY + 5,
    lang === 'om' ? "Waadaa Ji'aa" : 'Monthly Pledge',
    formatETB(ledger.monthlyPledgeETB)
  );
  drawField(
    col3X,
    cursorY + 13.5,
    lang === 'om' ? 'Guyyaa Galmee' : 'Registration Date',
    regDateLabel
  );
  drawField(
    col3X,
    cursorY + 21.5,
    lang === 'om' ? 'Lakkoofsa Waadaa' : 'Pledge Ref',
    ledger.activePledge?.pledgeReference || '-',
    false
  );

  cursorY += 29;

  // Executive KPI Strip (5 Cards)
  const kpiGap = 2.6;
  const kpiCount = 5;
  const kpiW = (contentW - kpiGap * (kpiCount - 1)) / kpiCount;
  const kpiH = 15.5;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    bg: [number, number, number];
    border: [number, number, number];
    valColor: [number, number, number];
  }> = [
    {
      label: lang === 'om' ? `Karoora (${ethiopianYear})` : `Expected (${ethiopianYear})`,
      value: formatETB(ledger.yearExpectedETB),
      sub: `${formatETB(ledger.monthlyPledgeETB)}/mo`,
      bg: [248, 250, 252],
      border: [203, 213, 225],
      valColor: [15, 23, 42],
    },
    {
      label:
        scope === 'custom'
          ? lang === 'om'
            ? 'Kaffalame (Yeroo Filatame)'
            : 'Verified (Selected Range)'
          : scope === 'all'
          ? lang === 'om'
            ? 'Kaffalame (Hundaa)'
            : 'Verified Paid (All)'
          : lang === 'om'
          ? `Kaffalame (${ethiopianYear})`
          : `Verified Paid (${ethiopianYear})`,
      value: formatETB(
        scope === 'year' ? ledger.yearVerifiedPaidETB : ledger.totals.verifiedETB
      ),
      sub: `${lang === 'om' ? 'Yeroo hunda' : 'Lifetime'}: ${formatETB(ledger.lifetimeVerifiedETB)}`,
      bg: [236, 253, 245],
      border: [167, 243, 208],
      valColor: [4, 120, 87],
    },
    {
      label: lang === 'om' ? `Haftee (${ethiopianYear})` : `Remaining (${ethiopianYear})`,
      value: formatETB(ledger.yearRemainingETB),
      sub: `${ledger.overdueMonthsCount} ${lang === 'om' ? 'darban' : 'overdue'}`,
      bg: [255, 251, 235],
      border: [253, 230, 138],
      valColor: [180, 83, 9],
    },
    {
      label: lang === 'om' ? 'Mirkana Eegaa' : 'Pending Review',
      value: formatETB(
        scope === 'year' ? ledger.yearPendingETB : ledger.totals.pendingETB
      ),
      sub: `${ledger.totals.pendingCount} ${lang === 'om' ? 'galmee' : 'entries'}`,
      bg: [239, 246, 255],
      border: [191, 219, 254],
      valColor: [29, 78, 216],
    },
    {
      label: lang === 'om' ? 'Raawwii (%)' : 'Collection Rate',
      value: `${ledger.collectionRatePct.toFixed(1)}%`,
      sub: `${ledger.paidMonthsCount}/12 ${lang === 'om' ? "ji'a guutuu" : 'mo paid'}`,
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
    doc.setFontSize(6);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(kpi.label.toUpperCase()), x + 2.5, cursorY + 4.1);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...kpi.valColor);
    doc.text(sanitizePdfText(kpi.value), x + 2.5, cursorY + 9.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(kpi.sub), x + 2.5, cursorY + 13.1);
  });

  cursorY += kpiH + 5;

  // Section 1: 12-Month Ethiopian Calendar Obligation Schedule
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `1. Gabatee Dirqama Ji'oota 12 (${ethiopianYear} E.C.)`
        : `1. 12-Month Ethiopian Calendar Obligation Schedule (${ethiopianYear} E.C.)`
    ),
    marginX,
    cursorY
  );
  cursorY += 2;

  const scheduleBody = ledger.yearObligations.map((ob, idx) => {
    const receiptRefs = ob.payments.map((p) => p.receiptNumber).filter(Boolean).join(', ');
    return [
      String(idx + 1),
      sanitizePdfText(ob.ethiopianMonth),
      formatETB(ob.expectedAmountETB),
      formatETB(ob.paidAmountETB),
      ob.pendingAmountETB > 0 ? formatETB(ob.pendingAmountETB) : '-',
      formatETB(ob.remainingAmountETB),
      sanitizePdfText(t.obligationStatus[ob.status] || ob.status),
      sanitizePdfText(receiptRefs || '-'),
    ];
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 7.2,
      cellPadding: 1.9,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 36, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.9,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [11, 31, 58],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { fontStyle: 'bold', cellWidth: 23 },
      2: { halign: 'right', cellWidth: 23 },
      3: { halign: 'right', cellWidth: 23 },
      4: { halign: 'right', cellWidth: 21 },
      5: { halign: 'right', cellWidth: 23 },
      6: { halign: 'center', cellWidth: 26 },
      7: { cellWidth: 'auto' },
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.ethiopianMonth),
        sanitizePdfText(lang === 'om' ? 'Karoora' : 'Expected'),
        sanitizePdfText(lang === 'om' ? 'Kaffalame' : 'Paid'),
        sanitizePdfText(lang === 'om' ? 'Pending' : 'Pending'),
        sanitizePdfText(lang === 'om' ? 'Haftee' : 'Remaining'),
        sanitizePdfText(t.labels.statusLabel),
        sanitizePdfText(lang === 'om' ? 'Nagaheewwan' : 'Receipt Ref(s)'),
      ],
    ],
    body: scheduleBody,
    foot: [
      [
        '',
        sanitizePdfText(lang === 'om' ? `Waliigala (${ethiopianYear})` : `Total (${ethiopianYear})`),
        formatETB(ledger.yearExpectedETB),
        formatETB(ledger.yearVerifiedPaidETB),
        ledger.yearPendingETB > 0 ? formatETB(ledger.yearPendingETB) : '-',
        formatETB(ledger.yearRemainingETB),
        `${ledger.collectionRatePct.toFixed(1)}%`,
        `${ledger.paidMonthsCount}/12 ${lang === 'om' ? "mirkanaa'e" : 'paid'}`,
      ],
    ],
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 6) {
        const ob = ledger.yearObligations[hookData.row.index];
        if (!ob) return;
        if (ob.status === 'paid') {
          hookData.cell.styles.textColor = [4, 120, 87];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (ob.status === 'overdue') {
          hookData.cell.styles.textColor = [190, 18, 60];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (ob.status === 'partially_paid') {
          hookData.cell.styles.textColor = [29, 78, 216];
          hookData.cell.styles.fontStyle = 'bold';
        } else {
          hookData.cell.styles.textColor = [180, 83, 9];
        }
      }
      if (hookData.section === 'body' && hookData.column.index === 3) {
        const ob = ledger.yearObligations[hookData.row.index];
        if (ob && ob.paidAmountETB > 0) {
          hookData.cell.styles.textColor = [4, 120, 87];
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
      if (hookData.section === 'body' && hookData.column.index === 5) {
        const ob = ledger.yearObligations[hookData.row.index];
        if (ob && ob.remainingAmountETB > 0 && ob.status === 'overdue') {
          hookData.cell.styles.textColor = [190, 18, 60];
        }
      }
    },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 60) +
    6;

  // Section 2: Detailed Financial Transaction Ledger
  if (cursorY > pageHeight - 48) {
    doc.addPage();
    cursorY = 16;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `2. Tarreeffama Galmee Kaffaltii (${scopeLabel} | ${ledger.totals.totalTransactionCount})`
        : `2. Itemized Financial Transaction Ledger (${scopeLabel} | ${ledger.totals.totalTransactionCount})`
    ),
    marginX,
    cursorY
  );
  cursorY += 2;

  const txBody =
    ledger.transactions.length > 0
      ? ledger.transactions.map((tx) => [
          String(tx.index),
          tx.dateDisplay,
          sanitizePdfText(tx.receiptNumber),
          sanitizePdfText(tx.periodLabel),
          sanitizePdfText(tx.methodLabel),
          sanitizePdfText(tx.reference),
          sanitizePdfText(tx.statusLabel),
          formatETB(tx.amountETB),
          formatETB(tx.runningVerifiedBalanceETB),
        ])
      : [
          [
            '-',
            '-',
            '-',
            sanitizePdfText(
              lang === 'om'
                ? 'Kaffaltiin galmaa’e hin jiru.'
                : 'No contribution transactions recorded in this period.'
            ),
            '-',
            '-',
            '-',
            formatETB(0),
            formatETB(0),
          ],
        ];

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      fontSize: 6.7,
      cellPadding: 1.75,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 31, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 6.6,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [11, 31, 58],
      fontStyle: 'bold',
      fontSize: 6.8,
    },
    alternateRowStyles: { fillColor: [250, 251, 253] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 7 },
      1: { cellWidth: 18 },
      2: { fontStyle: 'bold', cellWidth: 26 },
      3: { cellWidth: 22 },
      4: { cellWidth: 21 },
      5: { cellWidth: 24 },
      6: { halign: 'center', cellWidth: 19 },
      7: { halign: 'right', cellWidth: 23 },
      8: { halign: 'right', cellWidth: 26 },
    },
    head: [
      [
        '#',
        sanitizePdfText(t.labels.date),
        sanitizePdfText(t.labels.receiptNo),
        sanitizePdfText(lang === 'om' ? 'Waqtii' : 'Period'),
        sanitizePdfText(lang === 'om' ? 'Mala' : 'Method'),
        sanitizePdfText(lang === 'om' ? 'FT / Ragaa' : 'Ref / Proof'),
        sanitizePdfText(t.labels.statusLabel),
        sanitizePdfText(lang === 'om' ? 'Hanga' : 'Amount'),
        sanitizePdfText(lang === 'om' ? 'Kuufama' : 'Running Bal.'),
      ],
    ],
    body: txBody,
    foot: [
      [
        '',
        '',
        '',
        sanitizePdfText(lang === 'om' ? 'Mirkanaa’e (Verified)' : 'Verified Total'),
        `${ledger.totals.verifiedCount} tx`,
        '',
        '',
        formatETB(ledger.totals.verifiedETB),
        formatETB(ledger.totals.verifiedETB),
      ],
      ...(ledger.totals.pendingCount > 0 || ledger.totals.voidedCount > 0
        ? [
            [
              '',
              '',
              '',
              sanitizePdfText(
                lang === 'om'
                  ? `Pending: ${formatETB(ledger.totals.pendingETB)}  |  Haqame: ${formatETB(ledger.totals.voidedOrRejectedETB)}`
                  : `Pending: ${formatETB(ledger.totals.pendingETB)}  |  Voided/Rej: ${formatETB(ledger.totals.voidedOrRejectedETB)}`
              ),
              `${ledger.totals.pendingCount + ledger.totals.voidedCount} tx`,
              '',
              '',
              formatETB(addETB(ledger.totals.pendingETB, ledger.totals.voidedOrRejectedETB)),
              '-',
            ],
          ]
        : []),
    ],
    didParseCell(hookData) {
      if (hookData.section === 'body' && hookData.column.index === 6) {
        const tx = ledger.transactions[hookData.row.index];
        if (!tx) return;
        if (tx.isVerified) {
          hookData.cell.styles.textColor = [4, 120, 87];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (tx.status === 'pending') {
          hookData.cell.styles.textColor = [180, 83, 9];
          hookData.cell.styles.fontStyle = 'bold';
        } else {
          hookData.cell.styles.textColor = [190, 18, 60];
        }
      }
      if (hookData.section === 'body' && hookData.column.index === 8) {
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
  });

  cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 40) +
    5;

  // Payment Method Breakdown Summary Strip (for statements with transactions)
  if (ledger.methodBreakdown.length > 0) {
    if (cursorY > pageHeight - 36) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(11, 31, 58);
    doc.text(
      sanitizePdfText(
        lang === 'om'
          ? 'Cuunfaa Karaalee Kaffaltii:'
          : 'Verified Totals by Payment Channel:'
      ),
      marginX,
      cursorY
    );
    const channelSummary = ledger.methodBreakdown
      .map((m) => `${m.label}: ${formatETB(m.verifiedETB)} (${m.count})`)
      .join('   |   ');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(51, 65, 85);
    doc.text(sanitizePdfText(channelSummary), marginX, cursorY + 4.3, {
      maxWidth: contentW,
    });
    cursorY += 9;
  }

  // Section 3: Pledge Amendment History (when available)
  if (ledger.pledgeHistory.length > 0) {
    if (cursorY > pageHeight - 44) {
      doc.addPage();
      cursorY = 16;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(11, 31, 58);
    doc.text(
      sanitizePdfText(
        lang === 'om'
          ? `3. Seenaa Jijjiirraa Waadaa (${ledger.pledgeHistory.length})`
          : `3. Pledge History & Amendments (${ledger.pledgeHistory.length})`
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
      },
      headStyles: {
        fillColor: [32, 59, 91],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 6.6,
      },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 26 },
        2: { halign: 'right', cellWidth: 25 },
        3: { halign: 'right', cellWidth: 25 },
        4: { cellWidth: 24 },
        5: { cellWidth: 'auto' },
      },
      head: [
        [
          sanitizePdfText(t.labels.date),
          sanitizePdfText(lang === 'om' ? 'Gosa Jijjiirraa' : 'Change Type'),
          sanitizePdfText(lang === 'om' ? 'Waadaa Duraa' : 'Previous'),
          sanitizePdfText(lang === 'om' ? 'Waadaa Haaraa' : 'New Amount'),
          sanitizePdfText(lang === 'om' ? 'Irraa Eegalee' : 'Effective'),
          sanitizePdfText(lang === 'om' ? 'Sababa / Yaadannoo' : 'Reason / Notes'),
        ],
      ],
      body: ledger.pledgeHistory.slice(0, 15).map((h) => [
        formatEthiopianDate(h.createdAt, { withMonthName: false, asciiSafe: true }),
        sanitizePdfText(h.changeType.replace(/_/g, ' ')),
        formatETB(h.previousAmountETB),
        formatETB(h.newAmountETB),
        sanitizePdfText(`${h.effectiveMonth} ${h.effectiveYear}`),
        sanitizePdfText(h.reason || h.changedByEmail || '-'),
      ]),
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30) +
      6;
  }

  // Signature & Official Stamp Verification Block
  if (cursorY > pageHeight - 40) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.4);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(11, 31, 58);
  doc.text(
    sanitizePdfText(
      lang === 'om' ? 'Mirkaneessa Herrega Dijitaalaa' : 'Official Ledger Verification'
    ),
    marginX,
    cursorY + 6
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    sanitizePdfText(
      lang === 'om'
        ? `Ragaan kun ${centerName} irraa qophaa'e. Kaffaltiin mirkanaa'e qofti kuufama herregaa keessatti herregama.`
        : `Issued by ${centerName}. Only verified contributions count toward the running verified balance.`
    ),
    marginX,
    cursorY + 10.5,
    { maxWidth: 118 }
  );
  if (center.bankAccountDetails) {
    doc.setFontSize(6.4);
    doc.text(sanitizePdfText(center.bankAccountDetails), marginX, cursorY + 19, {
      maxWidth: 118,
    });
  }

  drawPdfStampAndSignature(doc, {
    centerX: pageWidth - marginX - 24,
    stampY: cursorY + 2.5,
    stampSize: 20,
    sigWidth: 34,
    fallbackRightX: pageWidth - marginX,
    fallbackY: cursorY + 24,
    fallbackFontSize: 7,
    stampDataUrl,
    sigAsset,
  });

  // Consistent Footer & Page Numbers Across Every Page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(
        `${centerName}  |  ${member.memberId} - ${member.fullName}  |  ${scopeLabel}`
      ),
      marginX,
      pageHeight - 6
    );
    doc.text(
      `${lang === 'om' ? 'Fuula' : 'Page'} ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 6,
      { align: 'right' }
    );
  }

  const fileName =
    customFileName ||
    buildMemberLedgerPdfFileName(member, ethiopianYear, scope, ledger.startDate, ledger.endDate);
  const blob = doc.output('blob');
  return {
    blob,
    fileName,
    save: () => doc.save(fileName),
  };
}

export async function downloadMemberFinancialLedgerPDF(
  params: Parameters<typeof buildMemberFinancialLedgerPDF>[0]
): Promise<string> {
  const built = await buildMemberFinancialLedgerPDF(params);
  built.save();
  return built.fileName;
}

/**
 * Dedicated individual member financial statement PDF export filtered by an
 * inclusive custom date range with full Al-Furqaan institution branding.
 */
export async function downloadMemberFinancialStatementPDF(
  params: Omit<Parameters<typeof buildMemberFinancialLedgerPDF>[0], 'scope'>
): Promise<string> {
  return downloadMemberFinancialLedgerPDF({
    ...params,
    scope: 'custom',
  });
}
