import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  Calendar,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Download,
  FileText,
  History,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  AuditLog,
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
  addETB,
  buildMemberNotificationDispatchTargets,
  computeMemberPeriodObligation,
  computeObligationBreakdown,
  isVerifiedContribution,
  subtractETB,
} from '../utils/financeEngine';
import { downloadReceiptPDF } from '../utils/pdfGenerator';
import {
  MemberLedgerScope,
  downloadMemberFinancialLedgerPDF,
  downloadMemberFinancialStatementPDF,
} from '../utils/memberLedgerPdf';
import { normalizeCustomBounds, normalizeRecordDateToIso } from '../utils/memberDateFilter';
import { HafteeBreakdownCell } from './HafteeBreakdownCell';
import { PledgeTimelineView } from './PledgeTimelineView';

interface MemberProfileModalProps {
  member: Member | null;
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  auditLogs: AuditLog[];
  centerSettings: CenterSetting;
  canWrite: boolean;
  canEditContribution?: (c: Contribution) => boolean;
  lang: Language;
  onClose: () => void;
  onEditMember: (member: Member) => void;
  onRecordPayment: (
    member: Member,
    period?: { month: string; year: number; amountETB?: number }
  ) => void;
  onEditContribution?: (contribution: Contribution) => void;
  onManagePledge: (member: Member) => void;
}

export const MemberProfileModal: React.FC<MemberProfileModalProps> = ({
  member,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  auditLogs,
  centerSettings,
  canWrite,
  canEditContribution,
  lang,
  onClose,
  onEditMember,
  onRecordPayment,
  onEditContribution,
  onManagePledge,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();
  const [selectedYear, setSelectedYear] = useState<number>(currentEth.year);
  const [activeSection, setActiveSection] = useState<
    'overview' | 'contributions' | 'pledge' | 'activity'
  >('overview');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [showPdfMenu, setShowPdfMenu] = useState(false);
  const [showCustomStatementBar, setShowCustomStatementBar] = useState(false);
  const [stmtStartDate, setStmtStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 89);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  });
  const [stmtEndDate, setStmtEndDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  });
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  const memberPledge = useMemo(() => {
    if (!member) return null;
    return (
      pledges.find((p) => p.memberId === member.memberId && p.status === 'active') ||
      pledges.find((p) => p.memberId === member.memberId) ||
      null
    );
  }, [member, pledges]);

  const memberPledgeHistory = useMemo(() => {
    if (!member) return [];
    return pledgeHistory
      .filter((h) => h.memberId === member.memberId)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [member, pledgeHistory]);

  const memberContributions = useMemo(() => {
    if (!member) return [];
    return contributions
      .filter((c) => c.memberId === member.memberId)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [member, contributions]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentEth.year]);
    memberContributions.forEach((c) => yrs.add(c.ethiopianYear));
    return Array.from(yrs).sort((a, b) => b - a);
  }, [memberContributions, currentEth.year]);

  const yearObligations = useMemo(() => {
    if (!member) return [];
    return ETHIOPIAN_MONTHS.map((month) => {
      const existingOb = obligations.find(
        (ob) =>
          ob.memberId === member.memberId &&
          ob.ethiopianYear === selectedYear &&
          ob.ethiopianMonth === month
      );
      return computeMemberPeriodObligation({
        member,
        pledge: memberPledge,
        pledgeHistory,
        existingObligation: existingOb || null,
        contributions: memberContributions,
        ethiopianYear: selectedYear,
        ethiopianMonth: month,
        nowEth: currentEth,
      });
    });
  }, [
    member,
    memberPledge,
    pledgeHistory,
    obligations,
    memberContributions,
    selectedYear,
    currentEth,
  ]);

  const financialSummary = useMemo(() => {
    const verifiedLifetime = addETB(
      ...memberContributions.filter(isVerifiedContribution).map((c) => c.amountETB)
    );
    const pendingLifetime = addETB(
      ...memberContributions.filter((c) => c.status === 'pending').map((c) => c.amountETB)
    );
    const yearExpected = addETB(...yearObligations.map((o) => o.expectedAmountETB));
    const yearPaid = addETB(...yearObligations.map((o) => o.paidAmountETB));
    const yearPending = addETB(...yearObligations.map((o) => o.pendingAmountETB));
    const yearRemaining = Math.max(0, subtractETB(yearExpected, yearPaid));
    const yearBreakdown = computeObligationBreakdown({
      expectedETB: yearExpected,
      paidETB: yearPaid,
      pendingETB: yearPending,
    });
    const missedCount = yearObligations.filter((o) => o.status === 'overdue').length;
    const paidMonthsCount = yearObligations.filter((o) => o.paidAmountETB > 0).length;
    return {
      verifiedLifetime,
      pendingLifetime,
      yearExpected,
      yearPaid,
      yearPending,
      yearRemaining,
      yearBreakdown,
      missedCount,
      paidMonthsCount,
    };
  }, [memberContributions, yearObligations]);

  const memberActivity = useMemo(() => {
    if (!member) return [];
    return auditLogs
      .filter(
        (l) =>
          l.targetId === member.memberId ||
          l.targetLabel.toLowerCase() === member.fullName.toLowerCase() ||
          (l.details || '').includes(member.memberId)
      )
      .slice(0, 25);
  }, [auditLogs, member]);

  const customStatementSummary = useMemo(() => {
    const { start, end } = normalizeCustomBounds(stmtStartDate, stmtEndDate);
    const matching = memberContributions.filter((c) => {
      if (!start && !end) return true;
      const iso = normalizeRecordDateToIso(c.paymentDate || c.createdAt || '');
      if (!iso) return false;
      if (start && iso < start) return false;
      if (end && iso > end) return false;
      return true;
    });
    const verifiedTotal = addETB(
      ...matching.filter(isVerifiedContribution).map((c) => c.amountETB)
    );
    return {
      count: matching.length,
      verifiedTotal,
      start,
      end,
    };
  }, [memberContributions, stmtStartDate, stmtEndDate]);

  if (!member) return null;

  const applyStatementPreset = (days: number | 'all') => {
    if (days === 'all') {
      setStmtStartDate('');
      setStmtEndDate('');
      return;
    }
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    const toIso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
    setStmtStartDate(toIso(start));
    setStmtEndDate(toIso(now));
  };

  const handleDownloadCustomStatementPDF = async () => {
    setShowPdfMenu(false);
    setDownloadingPdf(true);
    setPdfNotice(null);
    try {
      await downloadMemberFinancialStatementPDF({
        member,
        pledges,
        pledgeHistory,
        obligations,
        contributions: memberContributions,
        center: centerSettings,
        ethiopianYear: selectedYear,
        startDate: stmtStartDate || undefined,
        endDate: stmtEndDate || undefined,
        lang,
      });
      const rangeText =
        customStatementSummary.start && customStatementSummary.end
          ? `${customStatementSummary.start} -> ${customStatementSummary.end}`
          : customStatementSummary.start || customStatementSummary.end || (lang === 'om' ? 'Yeroo Hunda' : 'All Dates');
      setPdfNotice(
        lang === 'om'
          ? `Ibsi Faayinaansii PDF (${rangeText}) buufameera`
          : `Financial statement PDF (${rangeText}) exported`
      );
      window.setTimeout(() => setPdfNotice(null), 3500);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadLedgerPDF = async (scope: MemberLedgerScope = 'year') => {
    setShowPdfMenu(false);
    setDownloadingPdf(true);
    setPdfNotice(null);
    try {
      await downloadMemberFinancialLedgerPDF({
        member,
        pledges,
        pledgeHistory,
        obligations,
        contributions: memberContributions,
        center: centerSettings,
        ethiopianYear: selectedYear,
        scope,
        lang,
      });
      setPdfNotice(
        lang === 'om'
          ? scope === 'all'
            ? 'PDF herrega yeroo hundaa buufameera'
            : `PDF herrega ${selectedYear} E.C. buufameera`
          : scope === 'all'
          ? 'All-time ledger PDF exported'
          : `${selectedYear} E.C. ledger PDF exported`
      );
      window.setTimeout(() => setPdfNotice(null), 3200);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Institutional Midnight Blue + Gold Header */}
        <div className="alf-geometric-banner px-6 py-5 border-b border-[#C6A15B]/30 text-white shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-full border-2 border-[#C6A15B]/70 bg-[#203B5B] flex items-center justify-center text-lg font-bold text-[#E7D5AC] shrink-0">
                {member.fullName.trim().charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-white truncate">{member.fullName}</h2>
                  <span className="px-2 py-0.5 rounded bg-[#C6A15B]/20 border border-[#C6A15B]/40 text-[#E7D5AC] font-mono-tabular text-xs font-semibold">
                    {member.memberId}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-slate-100 text-[11px] font-semibold">
                    {t.status[member.status] || member.status}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1 font-mono-tabular">
                    <Phone className="w-3 h-3 text-[#C6A15B]" />
                    {member.phoneNumber}
                  </span>
                  {member.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3 h-3 text-[#C6A15B]" />
                      {member.email}
                    </span>
                  )}
                  {member.telegramUsername && (
                    <span className="inline-flex items-center gap-1">
                      <Send className="w-3 h-3 text-sky-300" />
                      {member.telegramUsername}
                    </span>
                  )}
                  {member.whatsappPhone && (
                    <span className="inline-flex items-center gap-1 font-mono-tabular">
                      <MessageCircle className="w-3 h-3 text-emerald-300" />
                      {member.whatsappPhone}
                    </span>
                  )}
                  {(member.city || member.kebele) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#C6A15B]" />
                      {[member.city, member.kebele].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {(() => {
                const centerName = centerSettings.centerName || t.centerDefaultName;
                const statementMsg =
                  lang === 'om'
                    ? `Assalaamu Alaykum ${member.fullName} (${member.memberId}), Ragaa Deeggarsa ${centerName} (${selectedYear} E.C.): Karoora ${formatETB(financialSummary.yearExpected)}, Kaffalame ${formatETB(financialSummary.yearPaid)}, Haftee ${formatETB(financialSummary.yearRemaining)} (${financialSummary.paidMonthsCount}/12 ji'a). Jazaakumullaahu Khayran.`
                    : `Assalamu Alaikum ${member.fullName} (${member.memberId}), ${centerName} (${selectedYear} E.C.) Statement: Expected ${formatETB(financialSummary.yearExpected)}, Paid ${formatETB(financialSummary.yearPaid)}, Remaining ${formatETB(financialSummary.yearRemaining)} (${financialSummary.paidMonthsCount}/12 mo). Jazakumullahu Khayran.`;
                const dispatchTargets = buildMemberNotificationDispatchTargets(
                  member,
                  statementMsg,
                  centerName
                );
                return (
                  <>
                    {dispatchTargets.hasWhatsApp && (
                      <a
                        href={dispatchTargets.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`WhatsApp: ${dispatchTargets.whatsappPhone}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    {dispatchTargets.hasPhone && (
                      <a
                        href={dispatchTargets.smsUrl}
                        title={`SMS: ${dispatchTargets.registeredPhone}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#E7D5AC]" />
                        <span>SMS</span>
                      </a>
                    )}
                  </>
                );
              })()}
              <div className="relative inline-flex items-stretch">
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadLedgerPDF('year')}
                  title={
                    lang === 'om'
                      ? `Gabaasa herrega faayinaansii (${selectedYear} E.C.) PDF buusi`
                      : `Export ${selectedYear} E.C. Financial Ledger PDF`
                  }
                  className="inline-flex items-center gap-1.5 rounded-l-lg bg-[#C6A15B] hover:bg-[#b5914d] px-3 py-1.5 text-xs font-semibold text-[#14243A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {downloadingPdf
                      ? '...'
                      : lang === 'om'
                      ? 'Herrega PDF'
                      : 'Ledger PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf}
                  aria-label={
                    lang === 'om' ? 'Filannoo PDF herregaa' : 'Ledger PDF scope options'
                  }
                  aria-expanded={showPdfMenu}
                  onClick={() => setShowPdfMenu((prev) => !prev)}
                  className="inline-flex items-center justify-center rounded-r-lg border-l border-[#14243A]/20 bg-[#C6A15B] hover:bg-[#b5914d] px-1.5 py-1.5 text-[#14243A] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {showPdfMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setShowPdfMenu(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 top-full mt-1.5 z-20 w-56 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-xl py-1.5 text-left">
                      <button
                        type="button"
                        onClick={() => void handleDownloadLedgerPDF('year')}
                        className="w-full px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center gap-2 text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#C6A15B] shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {lang === 'om'
                              ? `Waggaa ${selectedYear} E.C.`
                              : `Year ${selectedYear} E.C.`}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {lang === 'om'
                              ? "Gabatee ji'oota 12 fi galmee waggaa"
                              : '12-month schedule & year ledger'}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownloadLedgerPDF('all')}
                        className="w-full px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center gap-2 text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {lang === 'om'
                              ? 'Seenaa Yeroo Hundaa'
                              : 'All-Time Financial Ledger'}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {lang === 'om'
                              ? 'Kaffaltii hunda fi kuufama guutuu'
                              : 'All contributions & running balance'}
                          </div>
                        </div>
                      </button>
                      <div className="my-1 border-t border-slate-100 dark:border-[#1E293B]" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowPdfMenu(false);
                          setShowCustomStatementBar(true);
                          setActiveSection('contributions');
                        }}
                        className="w-full px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center gap-2 text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {lang === 'om'
                              ? 'Ibsa PDF (Guyyaa Filatame)'
                              : 'Statement PDF (Custom Dates)'}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {lang === 'om'
                              ? 'Guyyaa jalqabaa fi xumuraa filadhu'
                              : 'Pick exact start & end dates'}
                          </div>
                        </div>
                      </button>
                    </div>
                  </>
                )}
              </div>
              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRecordPayment(member);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#16865B] hover:bg-[#126f4b] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'Kaffali' : 'Record Payment'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditMember(member);
                    }}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                    title={t.actions.edit}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Profile Tabs (Sections A-E) */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['overview', lang === 'om' ? 'A Fi D · Cuunfaa fi Odeeffannoo' : 'A & D · Overview & Summary', <User className="w-3.5 h-3.5" />],
                  ['pledge', lang === 'om' ? 'B · Waadaa fi Seenaa' : 'B · Pledge & History', <Award className="w-3.5 h-3.5" />],
                  ['contributions', lang === 'om' ? 'C · Seenaa Kaffaltii' : 'C · Contributions', <Calendar className="w-3.5 h-3.5" />],
                  ['activity', lang === 'om' ? 'E · Sochii Galmee' : 'E · Member Activity', <Activity className="w-3.5 h-3.5" />],
                ] as const
              ).map(([tabKey, label, icon]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveSection(tabKey)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeSection === tabKey
                      ? 'bg-white text-[#14243A]'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded-lg border border-white/20 bg-[#203B5B] px-2.5 py-1 text-xs font-mono-tabular text-white focus:outline-none"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr} E.C.
                </option>
              ))}
            </select>
          </div>
          {pdfNotice && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-[11px] font-semibold text-emerald-100">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>{pdfNotice}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Section D KPI Financial Summary Strip (Always visible in Overview) */}
          {activeSection === 'overview' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'om' ? `Karoora (${selectedYear} E.C.)` : `Expected (${selectedYear} E.C.)`}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {formatETB(financialSummary.yearExpected)}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 p-4">
                  <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {lang === 'om' ? 'Raawwii Mirkanaa’e' : 'Verified Paid'}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-300">
                    {formatETB(financialSummary.yearPaid)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono-tabular">
                    {lang === 'om' ? 'Waliigala yeroo hunda' : 'Lifetime'}: {formatETB(financialSummary.verifiedLifetime)}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-4">
                  <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    {lang === 'om' ? `Haftee (${selectedYear} E.C.)` : `Remaining (${selectedYear} E.C.)`}
                  </div>
                  <div className="mt-1">
                    <HafteeBreakdownCell
                      breakdown={financialSummary.yearBreakdown}
                      periodLabel={`${selectedYear} E.C.`}
                      lang={lang}
                      className="text-lg text-amber-700 dark:text-amber-300 -ml-1.5"
                    />
                  </div>
                  {financialSummary.pendingLifetime > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5 font-mono-tabular">
                      Pending: {formatETB(financialSummary.pendingLifetime)}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] p-4">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {lang === 'om' ? 'Ji’oota Kaffalaman / Darban' : 'Paid / Overdue Months'}
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
                    {financialSummary.paidMonthsCount} / {financialSummary.missedCount}
                  </div>
                </div>
              </div>

              {/* Section A: Personal Information */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#203B5B] dark:text-[#E7D5AC]">
                  {lang === 'om' ? 'A. Odeeffannoo Dhuunfaa Miseensaa' : 'A. Personal & Membership Details'}
                </h3>
                <div className="grid sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.category}</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {t.memberCategories[member.category || 'other'] || member.category}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.altPhone}</div>
                    <div className="font-mono-tabular font-semibold text-slate-900 dark:text-white mt-0.5">
                      {member.altPhoneNumber || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.registrationDate}</div>
                    <div className="font-mono-tabular font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatEthiopianDate(member.registrationDate || member.createdAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.city}</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {[member.city, member.kebele].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.memberAccountEmail}</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                      {member.memberAccountEmail || member.email || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.labels.memberNotes}</div>
                    <div className="text-slate-700 dark:text-slate-300 mt-0.5">
                      {member.notes || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Monthly Obligation Breakdown Table */}
              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/70 dark:bg-[#0B1120] border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {lang === 'om'
                      ? `Hordoffii Dirqama Ji'aa (${selectedYear} E.C.)`
                      : `Monthly Obligation Schedule (${selectedYear} E.C.)`}
                  </span>
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handleDownloadLedgerPDF('year')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-[#14243A] dark:text-[#E7D5AC] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>
                      {lang === 'om'
                        ? `Herrega PDF (${selectedYear})`
                        : `Export Ledger PDF (${selectedYear})`}
                    </span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1E293B] text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-3">{t.labels.ethiopianMonth}</th>
                        <th className="py-2 px-3 text-right">{t.labels.expectedAmount}</th>
                        <th className="py-2 px-3 text-right">{t.labels.alreadyPaid}</th>
                        <th className="py-2 px-3 text-right">{t.labels.remainingBalance}</th>
                        <th className="py-2 px-3">{t.labels.statusLabel}</th>
                        {canWrite && (
                          <th className="py-2 px-3 text-right">{t.labels.actions}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                      {yearObligations.map((ob) => (
                        <tr key={ob.ethiopianMonth} className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/40">
                          <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">
                            {ob.ethiopianMonth}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                            {formatETB(ob.expectedAmountETB)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatETB(ob.paidAmountETB)}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <HafteeBreakdownCell
                              breakdown={ob.breakdown}
                              periodLabel={`${ob.ethiopianMonth} ${selectedYear} E.C.`}
                              lang={lang}
                              className={
                                ob.remainingAmountETB === 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-300'
                              }
                            />
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                ob.status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                                  : ob.status === 'partially_paid'
                                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400'
                                  : ob.status === 'overdue'
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
                              }`}
                            >
                              {t.obligationStatus[ob.status]}
                            </span>
                          </td>
                          {canWrite && (
                            <td className="py-2 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {onEditContribution &&
                                  ob.payments
                                    .filter((p) => (canEditContribution ? canEditContribution(p) : true))
                                    .map((p, idx, arr) => (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                          onClose();
                                          onEditContribution(p);
                                        }}
                                        title={`${t.actions.edit} (${p.receiptNumber})`}
                                        className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#1E293B] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
                                      >
                                        <Pencil className="w-3 h-3" />
                                        <span>{arr.length > 1 ? `#${idx + 1}` : t.actions.edit}</span>
                                      </button>
                                    ))}
                                {ob.remainingAmountETB > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onRecordPayment(member, {
                                        month: ob.ethiopianMonth,
                                        year: selectedYear,
                                        amountETB: ob.remainingAmountETB,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white"
                                  >
                                    <CreditCard className="w-3 h-3" />
                                    <span>{lang === 'om' ? 'Kaffali' : 'Pay'}</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Section B: Pledge Details & Historical Timeline */}
          {activeSection === 'pledge' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t.pledges.monthlyAmount}
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC]">
                    {formatETB(memberPledge?.monthlyAmountETB ?? member.monthlyPledgeETB)}
                  </div>
                  {memberPledge && (
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {memberPledge.pledgeReference} · {memberPledge.startMonth} {memberPledge.startYear} E.C. ·{' '}
                      {t.pledgeStatus[memberPledge.status]}
                    </div>
                  )}
                </div>

                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onManagePledge(member);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{memberPledge ? t.pledges.amendBtn : t.actions.addPledge}</span>
                  </button>
                )}
              </div>

              <PledgeTimelineView
                members={[member]}
                pledges={pledges}
                pledgeHistory={memberPledgeHistory}
                scopedMemberId={member.memberId}
                lang={lang}
              />
            </div>
          )}

          {/* Section C: Contribution History */}
          {activeSection === 'contributions' && (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-[#0B1120] border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {lang === 'om'
                    ? `Galmee Kaffaltii Guutuu (${memberContributions.length})`
                    : `Full Contribution History (${memberContributions.length})`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowCustomStatementBar((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      showCustomStatementBar
                        ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-[#14243A] dark:text-[#E7D5AC]'
                        : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B]'
                    }`}
                  >
                    <Calendar className="w-3 h-3 text-[#C6A15B]" />
                    <span>
                      {lang === 'om' ? 'Ibsa Guyyaa Filatame' : 'Custom Date Statement'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handleDownloadLedgerPDF('all')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#14315B] dark:bg-blue-700 dark:hover:bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <FileText className="w-3 h-3 text-[#E7D5AC]" />
                    <span>
                      {lang === 'om'
                        ? 'Herrega Yeroo Hundaa PDF'
                        : 'Export All-Time Ledger PDF'}
                    </span>
                  </button>
                </div>
              </div>
              {showCustomStatementBar && (
                <div className="px-4 py-3 bg-[#FAF7EC]/70 dark:bg-[#131F36] border-b border-[#C6A15B]/35 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-[#0B1F3A] dark:text-[#E7D5AC]">
                      {lang === 'om'
                        ? 'Ibsa Faayinaansii Miseensaa PDF (Guyyaa Filatame)'
                        : 'Individual Financial Statement PDF (Custom Date Range)'}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          [30, lang === 'om' ? 'Guyyaa 30' : '30d'],
                          [90, lang === 'om' ? 'Guyyaa 90' : '90d'],
                          [365, lang === 'om' ? 'Waggaa 1' : '1yr'],
                          ['all', lang === 'om' ? 'Hunda' : 'All'],
                        ] as const
                      ).map(([days, label]) => (
                        <button
                          key={String(days)}
                          type="button"
                          onClick={() => applyStatementPreset(days)}
                          className="rounded border border-[#C6A15B]/45 bg-white dark:bg-[#0B1120] hover:bg-[#C6A15B]/15 px-2 py-0.5 text-[10px] font-semibold text-[#14243A] dark:text-slate-200 cursor-pointer transition-colors"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-2.5">
                    <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>{lang === 'om' ? 'Guyyaa Jalqabaa' : 'Start Date'}</span>
                      <input
                        type="date"
                        value={stmtStartDate}
                        onChange={(e) => setStmtStartDate(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#0B1120] px-2.5 py-1 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C6A15B]/50"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>{lang === 'om' ? 'Guyyaa Xumuraa' : 'End Date'}</span>
                      <input
                        type="date"
                        value={stmtEndDate}
                        onChange={(e) => setStmtEndDate(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#0B1120] px-2.5 py-1 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C6A15B]/50"
                      />
                    </label>
                    <div className="flex-1 min-w-[140px] text-[11px] text-slate-600 dark:text-slate-300 pb-1">
                      <span className="font-mono-tabular font-bold text-[#0B1F3A] dark:text-white">
                        {customStatementSummary.count}
                      </span>{' '}
                      {lang === 'om' ? 'galmee' : 'record(s)'} ·{' '}
                      <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                        {formatETB(customStatementSummary.verifiedTotal)}
                      </span>{' '}
                      {lang === 'om' ? 'mirkanaa’e' : 'verified'}
                    </div>
                    <button
                      type="button"
                      disabled={downloadingPdf}
                      onClick={() => void handleDownloadCustomStatementPDF()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#14315B] px-3 py-1.5 text-xs font-bold text-[#F3DF9E] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {downloadingPdf
                          ? '...'
                          : lang === 'om'
                          ? 'Ibsa PDF Buusi'
                          : 'Export Statement PDF'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
              {memberContributions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t.labels.emptyContributions}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0B1120] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3">{t.labels.receiptNo}</th>
                        <th className="py-2.5 px-3">{t.labels.ethiopianMonth}</th>
                        <th className="py-2.5 px-3">{t.labels.paymentMethod}</th>
                        <th className="py-2.5 px-3">{t.labels.statusLabel}</th>
                        <th className="py-2.5 px-3 text-right">{t.labels.amountETB}</th>
                        <th className="py-2.5 px-3 text-right">{t.labels.actions}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                      {memberContributions.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-[#1E293B]/40">
                          <td className="py-2.5 px-3 font-mono-tabular font-semibold text-slate-900 dark:text-white">
                            {c.receiptNumber}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {c.ethiopianMonth} {c.ethiopianYear}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                            {t.paymentMethods[c.paymentMethod] || c.paymentMethod}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isVerifiedContribution(c)
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : c.status === 'pending'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {t.status[c.status] || c.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular font-bold text-slate-900 dark:text-white">
                            {formatETB(c.amountETB)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {onEditContribution &&
                                (canEditContribution ? canEditContribution(c) : canWrite) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onEditContribution(c);
                                    }}
                                    title={t.actions.edit}
                                    className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#1E293B] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>{t.actions.edit}</span>
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() => void downloadReceiptPDF(c, centerSettings, lang)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-[#1E293B] px-2 py-1 text-[11px] font-semibold text-[#203B5B] dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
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
            </div>
          )}

          {/* Section E: Member Activity Audit Trail */}
          {activeSection === 'activity' && (
            <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] overflow-hidden">
              {memberActivity.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {t.auditLog.empty}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E293B]">
                  {memberActivity.map((log) => (
                    <div key={log.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {t.auditLog.actions[log.action] || log.action}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {log.details || log.targetId}
                        </div>
                      </div>
                      <div className="text-right text-[11px] text-slate-500 font-mono-tabular">
                        <div>{log.actorEmail}</div>
                        <div>{formatEthiopianDate(log.createdAt, { includeTime: true })}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
