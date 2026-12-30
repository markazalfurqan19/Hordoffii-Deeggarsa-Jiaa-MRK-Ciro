import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SafeChartContainer } from './SafeChartContainer';
import { PngExportButton } from './PngExportButton';
import { formatCompactChartValue } from '../utils/chartFormatters';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Eye,
  FileText,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Printer,
  X,
} from 'lucide-react';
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
import { downloadReceiptPDF } from '../utils/pdfGenerator';
import { downloadMemberFinancialLedgerPDF } from '../utils/memberLedgerPdf';
import {
  buildMemberNotificationDispatchTargets,
  formatMemberReceiptShareMessage,
} from '../utils/financeEngine';
import { canTriggerHaptic, triggerHapticFeedback } from '../utils/haptics';
import { ProofPreviewModal } from './ProofPreviewModal';

interface MemberPaymentHistoryProps {
  member: Member;
  pledges?: MonthlyPledge[];
  pledgeHistory?: PledgeHistoryEntry[];
  obligations?: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  canEditContribution?: (c: Contribution) => boolean;
  lang: Language;
  onClose: () => void;
  onRecordForMember: (member: Member) => void;
  onEditContribution?: (contribution: Contribution) => void;
  onPrintReceipt: (contribution: Contribution) => void;
  onSendGmail: (contribution: Contribution) => void;
}

export const MemberPaymentHistory: React.FC<MemberPaymentHistoryProps> = ({
  member,
  pledges = [],
  pledgeHistory = [],
  obligations = [],
  contributions,
  centerSettings,
  canEditContribution,
  lang,
  onClose,
  onRecordForMember,
  onEditContribution,
  onPrintReceipt,
  onSendGmail,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const memberContributions = useMemo(() => {
    return contributions
      .filter((c) => c.memberId === member.memberId)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [contributions, member.memberId]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    memberContributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [memberContributions, currentEth.year]);

  const [selectedYear, setSelectedYear] = useState<number>(currentEth.year);
  const [proofPreview, setProofPreview] = useState<Contribution | null>(null);
  const [exportingLedgerPdf, setExportingLedgerPdf] = useState(false);
  const [statusUpdates, setStatusUpdates] = useState<
    Record<string, { seq: number; status: Contribution['status'] }>
  >({});
  const prevStatusByIdRef = useRef<Map<string, Contribution['status']>>(new Map());
  const statusUpdateSeqRef = useRef(0);
  const lastVerifyHapticAtRef = useRef(0);
  const regularitySectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const nextMap = new Map<string, Contribution['status']>();
    for (const c of memberContributions) {
      nextMap.set(c.id, c.status);
    }

    if (prevStatusByIdRef.current.size === 0) {
      prevStatusByIdRef.current = nextMap;
      return;
    }

    const changed: Array<{ id: string; status: Contribution['status'] }> = [];
    for (const c of memberContributions) {
      const prevStatus = prevStatusByIdRef.current.get(c.id);
      if (prevStatus !== undefined && prevStatus !== c.status) {
        changed.push({ id: c.id, status: c.status });
      }
    }

    prevStatusByIdRef.current = nextMap;
    if (changed.length === 0) return;

    statusUpdateSeqRef.current += 1;
    const seq = statusUpdateSeqRef.current;

    setStatusUpdates((prev) => {
      const next = { ...prev };
      for (const item of changed) {
        next[item.id] = { seq, status: item.status };
      }
      return next;
    });

    const now = Date.now();
    const hasVerifiedTransition = changed.some(
      (item) => item.status === 'verified' || item.status === 'completed'
    );
    if (hasVerifiedTransition && canTriggerHaptic(lastVerifyHapticAtRef.current, now)) {
      lastVerifyHapticAtRef.current = now;
      triggerHapticFeedback(changed.length > 1 ? 'batch_verify' : 'verify');
    }

    const timer = window.setTimeout(() => {
      setStatusUpdates((prev) => {
        let mutated = false;
        const next = { ...prev };
        for (const item of changed) {
          if (next[item.id]?.seq === seq) {
            delete next[item.id];
            mutated = true;
          }
        }
        return mutated ? next : prev;
      });
    }, 2600);

    return () => window.clearTimeout(timer);
  }, [memberContributions]);

  const handleExportLedgerPdf = async () => {
    setExportingLedgerPdf(true);
    try {
      await downloadMemberFinancialLedgerPDF({
        member,
        pledges,
        pledgeHistory,
        obligations,
        contributions: memberContributions,
        center: centerSettings,
        ethiopianYear: selectedYear,
        scope: 'year',
        lang,
      });
    } finally {
      setExportingLedgerPdf(false);
    }
  };

  const totalContributed = useMemo(
    () =>
      memberContributions
        .filter((c) => c.status !== 'voided')
        .reduce((sum, c) => sum + c.amountETB, 0),
    [memberContributions]
  );

  const regularityStats = useMemo(() => {
    const validForYear = memberContributions.filter(
      (c) => c.status !== 'voided' && c.ethiopianYear === selectedYear
    );
    const currentMonthIdx = ETHIOPIAN_MONTHS.indexOf(
      currentEth.month as (typeof ETHIOPIAN_MONTHS)[number]
    );
    const expectedCutoffIdx =
      selectedYear === currentEth.year && currentMonthIdx >= 0
        ? currentMonthIdx
        : selectedYear < currentEth.year
        ? ETHIOPIAN_MONTHS.length - 1
        : -1;

    const chartData = ETHIOPIAN_MONTHS.map((month, idx) => {
      const amount = validForYear
        .filter((c) => c.ethiopianMonth === month)
        .reduce((sum, c) => sum + c.amountETB, 0);
      const isDue = idx <= expectedCutoffIdx;
      const isMissed = isDue && amount === 0;
      return {
        month: month.slice(0, 3),
        fullMonth: month,
        amount,
        isDue,
        isMissed,
      };
    });

    const dueMonths = chartData.filter((d) => d.isDue);
    const paidDueCount = dueMonths.filter((d) => d.amount > 0).length;
    const missedMonths = dueMonths.filter((d) => d.isMissed).map((d) => d.fullMonth);
    const regularityPct =
      dueMonths.length > 0 ? Math.round((paidDueCount / dueMonths.length) * 100) : 100;

    return {
      chartData,
      dueCount: dueMonths.length,
      paidDueCount,
      missedMonths,
      regularityPct,
    };
  }, [memberContributions, selectedYear, currentEth.month, currentEth.year]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/assets/aistudio/loog_6003b99d.jpg"
            alt="Al-Furqaan Logo"
            className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-[#1E293B] bg-white shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t.labels.contributionHistory}
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {member.fullName} · <span className="font-mono-tabular">{member.memberId}</span>
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(() => {
            const centerName = centerSettings.centerName || t.centerDefaultName;
            const summaryMsg =
              lang === 'om'
                ? `Assalaamu Alaykum ${member.fullName} (${member.memberId}), Seenaa Kaffaltii ${centerName} (${selectedYear} E.C.): ${regularityStats.paidDueCount}/${regularityStats.dueCount} ji'a kaffalame (${regularityStats.regularityPct}%), Waliigala: ${formatETB(totalContributed)}. Jazaakumullaahu Khayran.`
                : `Assalamu Alaikum ${member.fullName} (${member.memberId}), ${centerName} (${selectedYear} E.C.) Payment History: ${regularityStats.paidDueCount}/${regularityStats.dueCount} months paid (${regularityStats.regularityPct}%), Total: ${formatETB(totalContributed)}. Jazakumullahu Khayran.`;
            const targets = buildMemberNotificationDispatchTargets(member, summaryMsg, centerName);
            return (
              <>
                {targets.hasWhatsApp && (
                  <a
                    href={targets.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`WhatsApp: ${targets.whatsappPhone}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
                {targets.hasPhone && (
                  <a
                    href={targets.smsUrl}
                    title={`SMS: ${targets.registeredPhone}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-2.5 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>SMS</span>
                  </a>
                )}
              </>
            );
          })()}
          <button
            type="button"
            disabled={exportingLedgerPdf}
            onClick={() => void handleExportLedgerPdf()}
            title={
              lang === 'om'
                ? `Gabaasa herrega faayinaansii (${selectedYear} E.C.) PDF buusi`
                : `Export ${selectedYear} E.C. Financial Ledger PDF`
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A15B]/60 bg-[#FAF6EC] dark:bg-[#1E293B] hover:bg-[#F3EBD6] dark:hover:bg-[#27354D] px-2.5 py-1.5 text-xs font-semibold text-[#14243A] dark:text-[#E7D5AC] whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{exportingLedgerPdf ? '...' : lang === 'om' ? 'Herrega PDF' : 'Ledger PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => onRecordForMember(member)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>{t.actions.recordPayment}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.labels.closePanel}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1E293B] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Member Info & Total Strip */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120]/60 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-600 dark:text-slate-400">
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">{t.labels.phone}:</span>{' '}
            <span className="font-mono-tabular">{member.phoneNumber}</span>
          </span>
          {member.email && (
            <span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">Email:</span>{' '}
              <span>{member.email}</span>
            </span>
          )}
          <span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">{t.labels.monthlyPledge}:</span>{' '}
            <span className="font-mono-tabular">{formatETB(member.monthlyPledgeETB)}</span>
          </span>
        </div>

        <div className="font-mono-tabular text-slate-600 dark:text-slate-400">
          <span>
            {memberContributions.length} {lang === 'om' ? 'galmee' : 'records'}
          </span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span className="font-bold text-[#1E3A8A] dark:text-blue-400">
            {formatETB(totalContributed)}
          </span>
        </div>
      </div>

      {/* Payment Regularity Trend & Missed Months Detector */}
      <div ref={regularitySectionRef} className="p-5 border-b border-slate-200 dark:border-[#1E293B] space-y-4 bg-white dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              {t.labels.paymentRegularity} · {selectedYear} E.C.
            </h4>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-mono-tabular font-semibold text-[#1E3A8A] dark:text-blue-300">
                {regularityStats.paidDueCount} / {regularityStats.dueCount}{' '}
                {lang === 'om' ? "ji'a kaffalame" : 'months paid'} ({regularityStats.regularityPct}%)
              </span>
              {regularityStats.missedMonths.length === 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t.labels.allCaughtUp}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>
                    {t.labels.missedMonths}: {regularityStats.missedMonths.length}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label={t.labels.ethiopianYear}
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} E.C.
                </option>
              ))}
            </select>
            <PngExportButton
              targetRef={regularitySectionRef}
              filename={`Al-Furqaan-Regularity-${member.memberId}-${selectedYear}-EC`}
              lang={lang}
              compact
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Small Regularity Trend Line */}
          <SafeChartContainer className="lg:col-span-7 w-full" minHeight={144} aspect={3.0} maxHeight={180}>
              <LineChart
                data={regularityStats.chartData}
                margin={{ top: 18, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: unknown) => [formatETB(Number(value || 0)), t.labels.amountETB]}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.fullMonth
                      ? `${payload[0].payload.fullMonth} ${selectedYear} E.C.`
                      : ''
                  }
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '11px',
                  }}
                />
                {member.monthlyPledgeETB > 0 && (
                  <ReferenceLine
                    y={member.monthlyPledgeETB}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="amount"
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#0B1F3A', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  activeDot={{ r: 4.5, fill: '#1D4ED8' }}
                >
                  <LabelList
                    dataKey="amount"
                    position="top"
                    offset={6}
                    formatter={formatCompactChartValue}
                    style={{ fontSize: 9, fontWeight: 700, fill: '#1E3A8A' }}
                  />
                </Line>
              </LineChart>
          </SafeChartContainer>

          {/* 12-Month Status Grid + Missed List */}
          <div className="lg:col-span-5 space-y-2">
            <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-4 gap-1.5">
              {regularityStats.chartData.map((item) => (
                <div
                  key={item.fullMonth}
                  title={`${item.fullMonth}: ${
                    item.amount > 0
                      ? formatETB(item.amount)
                      : item.isMissed
                      ? t.labels.unpaid
                      : '—'
                  }`}
                  className={`rounded-md border px-2 py-1 text-[10px] font-semibold flex items-center justify-between gap-1 ${
                    item.amount > 0
                      ? 'border-blue-200 dark:border-blue-900 bg-blue-50/80 dark:bg-blue-950/40 text-[#0B1F3A] dark:text-blue-300'
                      : item.isMissed
                      ? 'border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-[#1E293B] bg-slate-50/60 dark:bg-[#0B1120]/50 text-slate-400 dark:text-slate-500'
                  }`}
                >
                  <span className="truncate">{item.month}</span>
                  <span className="font-mono-tabular shrink-0">
                    {item.amount > 0 ? '✓' : item.isMissed ? '!' : '·'}
                  </span>
                </div>
              ))}
            </div>

            {regularityStats.missedMonths.length > 0 && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                <span className="font-semibold">{t.labels.missedMonths}: </span>
                <span>{regularityStats.missedMonths.join(', ')}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Payment History Table */}
      {memberContributions.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {t.labels.emptyContributions}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.labels.emptyContributionsHint}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/40 dark:bg-[#0B1120]/40">
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.contributionDate}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.receiptNo}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.ethiopianMonth}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.paymentMethod}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.proofColumn}</th>
                <th className="py-2.5 px-4 whitespace-nowrap">{t.labels.statusLabel}</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">{t.labels.amountETB}</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">{t.labels.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]/80 text-xs">
              {memberContributions.map((c) => (
                <tr
                  key={c.id}
                  className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/50 transition-colors"
                >
                  <td className="py-2.5 px-4 font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatEthiopianDate(c.paymentDate || c.createdAt)}
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {c.receiptNumber}
                  </td>
                  <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {c.ethiopianMonth} {c.ethiopianYear}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {t.paymentMethods[c.paymentMethod] || c.paymentMethod}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {c.proofFileUrl ? (
                      <button
                        type="button"
                        onClick={() => setProofPreview(c)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:underline"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{t.labels.viewProof}</span>
                      </button>
                    ) : (
                      <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                        {c.transactionReference || '—'}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {(() => {
                      const isSuccessStatus =
                        c.status === 'verified' || c.status === 'completed';
                      const isPendingStatus = c.status === 'pending';
                      const updateMeta = statusUpdates[c.id];
                      const statusPillClasses = isSuccessStatus
                        ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                        : isPendingStatus
                        ? 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        : 'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
                      const statusDotClasses = isSuccessStatus
                        ? 'bg-emerald-500'
                        : isPendingStatus
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                      const statusAnimClass = updateMeta
                        ? isSuccessStatus
                          ? 'status-badge-update-verified'
                          : isPendingStatus
                          ? 'status-badge-update-pending'
                          : 'status-badge-update-voided'
                        : '';
                      return (
                        <span
                          key={`${c.id}-${c.status}-${updateMeta ? updateMeta.seq : 'stable'}`}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold status-badge-pill-transition ${statusPillClasses} ${statusAnimClass}`}
                        >
                          <span className="relative inline-flex w-1.5 h-1.5 shrink-0">
                            {updateMeta && (
                              <span
                                aria-hidden="true"
                                className={`absolute inset-0 rounded-full ${statusDotClasses} status-dot-ripple`}
                              />
                            )}
                            {updateMeta && isSuccessStatus ? (
                              <CheckCircle2 className="relative -ml-0.5 -mt-0.5 w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 status-icon-check-pop" />
                            ) : (
                              <span
                                className={`relative w-1.5 h-1.5 rounded-full ${statusDotClasses} ${
                                  updateMeta ? 'status-dot-pop' : ''
                                }`}
                              />
                            )}
                          </span>
                          <span className="relative z-[1]">{t.status[c.status] || c.status}</span>
                        </span>
                      );
                    })()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-slate-900 dark:text-white whitespace-nowrap">
                    {formatETB(c.amountETB)}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {(() => {
                        const centerName = centerSettings.centerName || t.centerDefaultName;
                        const receiptMsg = formatMemberReceiptShareMessage({
                          lang,
                          centerName,
                          receiptNumber: c.receiptNumber,
                          memberName: c.memberName,
                          memberId: c.memberId,
                          ethiopianMonth: c.ethiopianMonth,
                          ethiopianYear: c.ethiopianYear,
                          amountETBFormatted: formatETB(c.amountETB),
                          paymentMethodLabel: t.paymentMethods[c.paymentMethod] || c.paymentMethod,
                          statusLabel: t.status[c.status] || c.status,
                          reference: c.transactionReference || c.proofFileName,
                        });
                        const targets = buildMemberNotificationDispatchTargets(
                          member,
                          receiptMsg,
                          centerName
                        );
                        return (
                          <>
                            {targets.hasWhatsApp && (
                              <a
                                href={targets.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`WhatsApp Receipt: ${targets.whatsappPhone}`}
                                aria-label={`WhatsApp Receipt ${c.receiptNumber}`}
                                className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {targets.hasPhone && (
                              <a
                                href={targets.smsUrl}
                                title={`SMS Receipt: ${targets.registeredPhone}`}
                                aria-label={`SMS Receipt ${c.receiptNumber}`}
                                className="p-1.5 rounded-md text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </>
                        );
                      })()}
                      {onEditContribution &&
                        (canEditContribution ? canEditContribution(c) : true) && (
                          <button
                            type="button"
                            onClick={() => onEditContribution(c)}
                            title={t.actions.edit}
                            aria-label={t.actions.edit}
                            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => onSendGmail(c)}
                        title={t.workspace.sendViaGmail}
                        aria-label={t.workspace.sendViaGmail}
                        className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPrintReceipt(c)}
                        title={t.actions.printReceipt}
                        aria-label={t.actions.printReceipt}
                        className="p-1.5 rounded-md text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-[#1E293B] transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadReceiptPDF(c, centerSettings, lang)}
                        title={t.actions.downloadReceipt}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-[#1E293B] px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                      >
                        <FileText className="w-3 h-3" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ProofPreviewModal
        contribution={proofPreview}
        lang={lang}
        onClose={() => setProofPreview(null)}
      />
    </div>
  );
};
