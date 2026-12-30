import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Eye,
  FileText,
  GraduationCap,
  HeartHandshake,
  History,
  IdCard,
  LayoutGrid,
  Link2,
  List,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  AuditLog,
  CenterSetting,
  Contribution,
  Member,
  MemberCategory,
  MemberStatus,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  PublicRegistration,
  formatETB,
  getCurrentEthiopianDate,
} from '../types';
import { formatEthiopianDate, parseDateToEthiopian } from '../utils/ethiopianCalendar';
import { Language, TRANSLATIONS } from '../i18n';
import {
  buildMembersDirectoryPdfFileName,
  downloadMembersCSV,
  downloadMembersPDF,
} from '../utils/pdfGenerator';
import {
  MemberDateRangePreset,
  buildMemberDirectoryCsvFileName,
  formatMemberDateRangeLabel,
  isMemberInDateRange,
} from '../utils/memberDateFilter';
import { NewMemberInput } from '../utils/csvImport';
import { isDuplicatePhoneInMembers } from '../utils/publicRegistration';
import {
  buildMemberNotificationDispatchTargets,
  computeMemberCodeResequencePlan,
  isMemberEffectivelyActive,
} from '../utils/financeEngine';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { AnimatedCounter } from './AnimatedCounter';
import { MemberPaymentHistory } from './MemberPaymentHistory';
import { MemberProfileModal } from './MemberProfileModal';
import { PrintReceiptModal } from './PrintReceiptModal';
import { GmailReceiptModal } from './GmailReceiptModal';
import { BulkImportMembersModal } from './BulkImportMembersModal';
import { NewMemberLinkModal } from './NewMemberLinkModal';

interface MembersViewProps {
  members: Member[];
  publicRegistrations?: PublicRegistration[];
  onApprovePublicRegistration?: (reg: PublicRegistration) => Promise<string>;
  onRejectPublicRegistration?: (reg: PublicRegistration, reviewNotes?: string) => Promise<void>;
  contributions: Contribution[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  auditLogs: AuditLog[];
  centerSettings: CenterSetting;
  currency?: DisplayCurrency;
  loading: boolean;
  isAdmin: boolean;
  canManageFinance?: boolean;
  canWrite: boolean;
  canDelete: boolean;
  sharedSequence?: number;
  suggestedMemberCode?: string;
  canEditContribution?: (c: Contribution) => boolean;
  lang: Language;
  onAddMember: () => void;
  onBulkImportMembers: (members: NewMemberInput[]) => Promise<void>;
  onResequenceMemberCodes?: () => Promise<number>;
  onEditMember: (member: Member) => void;
  onDeleteMember: (member: Member) => Promise<void>;
  onRecordForMember: (
    member: Member,
    period?: { month: string; year: number; amountETB?: number }
  ) => void;
  onEditContribution?: (contribution: Contribution) => void;
  onManagePledge: (member: Member) => void;
  onOpenMemberCards?: () => void;
  globalSearch?: string;
}

const PAGE_SIZE = 25;

export const MembersView: React.FC<MembersViewProps> = ({
  members,
  publicRegistrations = [],
  onApprovePublicRegistration,
  onRejectPublicRegistration,
  contributions,
  pledges,
  pledgeHistory,
  obligations,
  auditLogs,
  centerSettings,
  currency = 'ETB',
  loading,
  isAdmin,
  canManageFinance = isAdmin,
  canWrite,
  canDelete,
  sharedSequence = 0,
  suggestedMemberCode,
  canEditContribution,
  lang,
  onAddMember,
  onBulkImportMembers,
  onResequenceMemberCodes,
  onEditMember,
  onDeleteMember,
  onRecordForMember,
  onEditContribution,
  onManagePledge,
  onOpenMemberCards,
  globalSearch,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (globalSearch !== undefined) {
      setSearch(globalSearch);
    }
  }, [globalSearch]);
  const [statusFilter, setStatusFilter] = useState<'all' | MemberStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemberCategory>('all');
  const [regPeriodFilter, setRegPeriodFilter] = useState<MemberDateRangePreset>('all');
  const [regStartDate, setRegStartDate] = useState('');
  const [regEndDate, setRegEndDate] = useState('');
  const [showDateRangeControls, setShowDateRangeControls] = useState(false);
  const [sortBy, setSortBy] = useState<'memberId' | 'name_asc' | 'pledge_desc' | 'newest'>('memberId');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [page, setPage] = useState(1);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedHistoryMemberId, setSelectedHistoryMemberId] = useState<string | null>(null);
  const [profileMember, setProfileMember] = useState<Member | null>(null);
  const [printContribution, setPrintContribution] = useState<Contribution | null>(null);
  const [gmailContribution, setGmailContribution] = useState<Contribution | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingFullPdf, setExportingFullPdf] = useState(false);
  const [csvExportNotice, setCsvExportNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmResequence, setConfirmResequence] = useState(false);
  const [resequencing, setResequencing] = useState(false);
  const [resequenceNotice, setResequenceNotice] = useState<string | null>(null);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);
  const [processingRegId, setProcessingRegId] = useState<string | null>(null);
  const [regQueueNotice, setRegQueueNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const pendingPublicRegs = useMemo(
    () => publicRegistrations.filter((r) => r.reviewStatus === 'pending_review'),
    [publicRegistrations]
  );

  const handleApproveReg = async (reg: PublicRegistration) => {
    if (!onApprovePublicRegistration) return;
    setProcessingRegId(reg.id);
    setRegQueueNotice(null);
    try {
      const assignedCode = await onApprovePublicRegistration(reg);
      setRegQueueNotice({
        type: 'success',
        text:
          lang === 'om'
            ? `${reg.fullName} milkaa’inaan mirkanaa’ee Koodiin Miseensaa ${assignedCode} kennameera.`
            : `${reg.fullName} approved and added as ${assignedCode}.`,
      });
    } catch (err) {
      setRegQueueNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : lang === 'om'
            ? 'Mirkaneessuun hin milkoofne.'
            : 'Approval failed.',
      });
    } finally {
      setProcessingRegId(null);
    }
  };

  const handleRejectReg = async (reg: PublicRegistration) => {
    if (!onRejectPublicRegistration) return;
    setProcessingRegId(reg.id);
    setRegQueueNotice(null);
    try {
      await onRejectPublicRegistration(reg);
      setRegQueueNotice({
        type: 'success',
        text:
          lang === 'om'
            ? `Galmeen ${reg.fullName} (${reg.referenceCode}) haqameera.`
            : `Registration for ${reg.fullName} (${reg.referenceCode}) rejected.`,
      });
    } catch (err) {
      setRegQueueNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : lang === 'om'
            ? 'Haquun hin milkoofne.'
            : 'Rejection failed.',
      });
    } finally {
      setProcessingRegId(null);
    }
  };

  const selectedHistoryMember = useMemo(
    () => members.find((m) => m.id === selectedHistoryMemberId) || null,
    [members, selectedHistoryMemberId]
  );

  const activePledgeByMember = useMemo(() => {
    const map = new Map<string, MonthlyPledge>();
    const anyMap = new Map<string, MonthlyPledge>();
    pledges.forEach((p) => {
      anyMap.set(p.memberId, p);
      if (p.status === 'active') {
        map.set(p.memberId, p);
      }
    });
    return { active: map, any: anyMap };
  }, [pledges]);

  const paidThisMonthMemberIds = useMemo(() => {
    const set = new Set<string>();
    contributions.forEach((c) => {
      if (
        c.ethiopianYear === currentEth.year &&
        c.ethiopianMonth === currentEth.month &&
        (c.status === 'completed' || c.status === 'verified')
      ) {
        set.add(c.memberId);
      }
    });
    return set;
  }, [contributions, currentEth.month, currentEth.year]);

  const activeMonthsPaidByMember = useMemo(() => {
    const monthSets = new Map<string, Set<string>>();
    contributions.forEach((c) => {
      if (
        c.ethiopianYear === currentEth.year &&
        (c.status === 'completed' || c.status === 'verified') &&
        c.amountETB > 0
      ) {
        let set = monthSets.get(c.memberId);
        if (!set) {
          set = new Set<string>();
          monthSets.set(c.memberId, set);
        }
        set.add(c.ethiopianMonth);
      }
    });
    const counts = new Map<string, number>();
    monthSets.forEach((set, memberId) => counts.set(memberId, set.size));
    return counts;
  }, [contributions, currentEth.year]);

  const kpiStats = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let newThisMonthCount = 0;
    let withPledgeCount = 0;

    for (const m of members) {
      const isInactive = !isMemberEffectivelyActive(m);
      if (isInactive) inactiveCount += 1;
      else activeCount += 1;

      const regRaw = m.registrationDate || m.createdAt || '';
      if (regRaw) {
        const eth = parseDateToEthiopian(regRaw);
        if (eth && eth.year === currentEth.year && eth.month === currentEth.monthNumber) {
          newThisMonthCount += 1;
        }
      }

      const hasExplicitActive = activePledgeByMember.active.has(m.memberId);
      const hasAnyExplicit = activePledgeByMember.any.has(m.memberId);
      if (hasExplicitActive || (!hasAnyExplicit && !isInactive && m.monthlyPledgeETB > 0)) {
        withPledgeCount += 1;
      }
    }

    return {
      total: members.length,
      activeCount,
      inactiveCount,
      newThisMonthCount,
      withPledgeCount,
      withoutPledgeCount: Math.max(0, members.length - withPledgeCount),
    };
  }, [members, activePledgeByMember, currentEth.year, currentEth.monthNumber]);

  const unpaidThisMonthCount = useMemo(
    () =>
      members.filter(
        (m) =>
          isMemberEffectivelyActive(m) &&
          !paidThisMonthMemberIds.has(m.memberId)
      ).length,
    [members, paidThisMonthMemberIds]
  );

  const categoryCounts = useMemo(() => {
    const counts = {
      all: members.length,
      student: 0,
      teacher: 0,
      supporter: 0,
    };
    for (const m of members) {
      if (m.category === 'student') counts.student += 1;
      else if (m.category === 'teacher') counts.teacher += 1;
      else if (m.category === 'supporter') counts.supporter += 1;
    }
    return counts;
  }, [members]);

  const resequenceChanges = useMemo(
    () => computeMemberCodeResequencePlan(members),
    [members]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/[\s\-()]/g, '');

    const list = members.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      const memberCat: MemberCategory = m.category || 'other';
      if (categoryFilter !== 'all' && memberCat !== categoryFilter) return false;

      if (
        !isMemberInDateRange(m, {
          preset: regPeriodFilter,
          startDate: regStartDate,
          endDate: regEndDate,
        })
      ) {
        return false;
      }

      if (unpaidOnly) {
        const isUnpaid =
          isMemberEffectivelyActive(m) &&
          !paidThisMonthMemberIds.has(m.memberId);
        if (!isUnpaid) return false;
      }
      if (!q) return true;
      const normalizedPhone = m.phoneNumber.toLowerCase().replace(/[\s\-()]/g, '');
      const normalizedAlt = (m.altPhoneNumber || '').toLowerCase().replace(/[\s\-()]/g, '');
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.memberId.toLowerCase().includes(q) ||
        m.phoneNumber.toLowerCase().includes(q) ||
        (m.altPhoneNumber || '').toLowerCase().includes(q) ||
        (qDigits.length > 0 && (normalizedPhone.includes(qDigits) || normalizedAlt.includes(qDigits))) ||
        (m.city || '').toLowerCase().includes(q) ||
        (m.kebele || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'name_asc') return a.fullName.localeCompare(b.fullName);
      if (sortBy === 'pledge_desc') return (b.monthlyPledgeETB || 0) - (a.monthlyPledgeETB || 0);
      if (sortBy === 'newest') {
        return (b.registrationDate || b.createdAt || '').localeCompare(
          a.registrationDate || a.createdAt || ''
        );
      }
      return a.memberId.localeCompare(b.memberId);
    });

    return list;
  }, [
    members,
    search,
    statusFilter,
    categoryFilter,
    regPeriodFilter,
    regStartDate,
    regEndDate,
    unpaidOnly,
    sortBy,
    paidThisMonthMemberIds,
  ]);

  const activeDateRangeLabel = useMemo(
    () =>
      formatMemberDateRangeLabel(
        {
          preset: regPeriodFilter,
          startDate: regStartDate,
          endDate: regEndDate,
        },
        lang
      ),
    [regPeriodFilter, regStartDate, regEndDate, lang]
  );

  const hasDateRangeFilter =
    regPeriodFilter !== 'all' || Boolean(regStartDate) || Boolean(regEndDate);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, categoryFilter, regPeriodFilter, regStartDate, regEndDate, unpaidOnly, sortBy]);

  const paginated = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, page]);

  const activeFilterParts = useMemo(() => {
    const parts: string[] = [];
    if (statusFilter !== 'all') {
      parts.push(`${t.labels.memberStatusLabel}: ${t.status[statusFilter]}`);
    }
    if (categoryFilter !== 'all') {
      parts.push(`${t.labels.category}: ${t.memberCategories[categoryFilter] || categoryFilter}`);
    }
    if (hasDateRangeFilter) {
      parts.push(`${t.labels.registrationDate}: ${activeDateRangeLabel}`);
    }
    if (unpaidOnly) {
      parts.push(
        lang === 'om' ? "Kan Ji'a Kanaa Hin Kaffalin Qofa" : 'Unpaid This Month Only'
      );
    }
    if (search.trim()) {
      parts.push(`${lang === 'om' ? 'Barbaacha' : 'Search'}: "${search.trim()}"`);
    }
    return parts;
  }, [
    statusFilter,
    categoryFilter,
    hasDateRangeFilter,
    activeDateRangeLabel,
    unpaidOnly,
    search,
    t,
    lang,
  ]);

  const handleExportCompleteDirectoryPDF = async () => {
    if (members.length === 0) return;
    setExportingFullPdf(true);
    try {
      const sortedAll = [...members].sort((a, b) => a.memberId.localeCompare(b.memberId));
      const fileName = buildMembersDirectoryPdfFileName('complete');
      await downloadMembersPDF(sortedAll, centerSettings, lang, {
        scope: 'complete',
        filterSummary:
          lang === 'om'
            ? `Ulaagaa: Galmee Miseensotaa Guutuu (${sortedAll.length} Miseensota)`
            : `Scope: Complete Member Directory (${sortedAll.length} Members)`,
        pledges,
        paidThisMonthIds: paidThisMonthMemberIds,
        fileName,
      });
      setCsvExportNotice(
        lang === 'om'
          ? `PDF Galmee Miseensotaa Guutuu buufameera: ${sortedAll.length} miseensota (${fileName})`
          : `Complete Member Directory PDF exported: ${sortedAll.length} member(s) (${fileName})`
      );
    } finally {
      setExportingFullPdf(false);
    }
  };

  const handleExportPDF = async () => {
    if (filtered.length === 0) return;
    setExportingPdf(true);
    try {
      const isFiltered = activeFilterParts.length > 0;
      const filterParts = [
        `${t.labels.memberStatusLabel}: ${
          statusFilter === 'all' ? t.labels.allStatuses : t.status[statusFilter]
        }`,
        ...activeFilterParts.filter((p) => !p.startsWith(`${t.labels.memberStatusLabel}:`)),
      ];
      const filterSummary = filterParts.join('  |  ');
      const fileName = buildMembersDirectoryPdfFileName(isFiltered ? 'filtered' : 'complete');
      await downloadMembersPDF(filtered, centerSettings, lang, {
        scope: isFiltered ? 'filtered' : 'complete',
        filterSummary,
        pledges,
        paidThisMonthIds: paidThisMonthMemberIds,
        fileName,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCompleteDirectoryCSV = () => {
    if (members.length === 0) return;
    const sortedAll = [...members].sort((a, b) => a.memberId.localeCompare(b.memberId));
    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `Al-Furqaan-Member-Directory-Complete-${dateStamp}.csv`;
    downloadMembersCSV(sortedAll, pledges, fileName, {
      paidThisMonthIds: paidThisMonthMemberIds,
    });
    setCsvExportNotice(
      lang === 'om'
        ? `CSV Galmee Miseensotaa Guutuu buufameera: ${sortedAll.length} miseensota (${fileName})`
        : `Complete Member Directory CSV exported: ${sortedAll.length} member(s) (${fileName})`
    );
  };

  const handleExportDirectoryCSV = () => {
    if (filtered.length === 0) return;
    const rangeFilter = {
      preset: regPeriodFilter,
      startDate: regStartDate,
      endDate: regEndDate,
    };
    const fileName = buildMemberDirectoryCsvFileName(
      rangeFilter,
      filtered.length,
      members.length
    );
    downloadMembersCSV(filtered, pledges, fileName, {
      paidThisMonthIds: paidThisMonthMemberIds,
    });
    const summaryLabel =
      activeFilterParts.length > 0 ? activeFilterParts.join(' · ') : activeDateRangeLabel;
    setCsvExportNotice(
      `${t.labels.directoryCsvExported}: ${filtered.length} / ${members.length} · ${summaryLabel} (${fileName})`
    );
  };

  const handleConfirmResequence = async () => {
    if (!onResequenceMemberCodes) return;
    setResequencing(true);
    setActionError(null);
    try {
      const updatedCount = await onResequenceMemberCodes();
      setConfirmResequence(false);
      setResequenceNotice(
        lang === 'om'
          ? `Koodiin miseensotaa ${updatedCount} tartiibaan (ALF-M-001..) irra deebi’ee haaromfameera!`
          : `Successfully re-sequenced ${updatedCount} member code(s) to ALF-M-001..${String(members.length).padStart(3, '0')} across all linked records.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to re-sequence member codes.'
      );
    } finally {
      setResequencing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border alf-surface animate-pulse"
            />
          ))}
        </div>
        <div className="rounded-xl border alf-surface p-6 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded alf-surface-muted animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!canManageFinance && canWrite && members.length === 0 && (
        <div className="alf-geometric-banner rounded-2xl border border-amber-400/45 p-5 text-white flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white">{t.labels.selfRegisterTitle}</h3>
              {suggestedMemberCode && (
                <span className="rounded-md border border-amber-300/60 bg-black/25 px-2 py-0.5 text-[11px] font-mono-tabular font-semibold text-amber-200">
                  {suggestedMemberCode}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-200">{t.labels.selfRegisterDesc}</p>
          </div>
          <button
            type="button"
            onClick={onAddMember}
            className="inline-flex items-center gap-2 rounded-lg alf-btn-accent px-4 py-2 text-xs font-bold transition-colors shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t.labels.selfRegisterBtn}</span>
          </button>
        </div>
      )}

      {/* Public Link Pending Registrations Approval Queue */}
      {(pendingPublicRegs.length > 0 || regQueueNotice) && (
        <div className="alf-surface rounded-2xl border border-[#C6A15B]/60 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-[#C6A15B]/10 dark:bg-[#203B5B]/40 border-b border-[#C6A15B]/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <UserPlus className="w-4 h-4 text-[#9F7C34] dark:text-[#E7D5AC] shrink-0" />
              <h3 className="text-xs sm:text-sm font-bold text-[#14243A] dark:text-[#E7D5AC] truncate">
                {lang === 'om'
                  ? 'Galmeewwan Liinkii Uummataa Mirkaneessa Eeggatan'
                  : 'Pending Public Link Registrations'}
              </h3>
              {pendingPublicRegs.length > 0 && (
                <span className="inline-flex items-center justify-center rounded-md bg-[#203B5B] dark:bg-[#C6A15B] px-2 py-0.5 text-[11px] font-bold font-mono-tabular text-white dark:text-[#0B1120]">
                  {pendingPublicRegs.length}
                </span>
              )}
            </div>
            {regQueueNotice && (
              <div
                className={`text-xs font-semibold flex items-center gap-1.5 ${
                  regQueueNotice.type === 'success'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {regQueueNotice.type === 'success' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{regQueueNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setRegQueueNotice(null)}
                  className="ml-1 opacity-70 hover:opacity-100 cursor-pointer"
                  aria-label="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {pendingPublicRegs.length > 0 && (
            <div className="divide-y divide-slate-200 dark:divide-[#1E293B]">
              {pendingPublicRegs.map((reg) => {
                const dupMember = isDuplicatePhoneInMembers(members, reg.phoneNumber);
                const busy = processingRegId === reg.id;
                const submittedDate = reg.createdAt
                  ? formatEthiopianDate(reg.createdAt, { fallback: reg.createdAt.slice(0, 10) })
                  : '';
                return (
                  <div
                    key={reg.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold alf-text-primary truncate">
                          {reg.fullName}
                        </span>
                        <span className="rounded-md border alf-border bg-slate-50 dark:bg-[#0B1120] px-2 py-0.5 text-[10px] font-bold font-mono-tabular alf-text-secondary">
                          {reg.referenceCode}
                        </span>
                        {reg.category && (
                          <span className="rounded-md border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-300">
                            {t.memberCategories[reg.category] || reg.category}
                          </span>
                        )}
                        <span className="rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[11px] font-bold font-mono-tabular text-emerald-800 dark:text-emerald-300">
                          {formatMoney(reg.monthlyPledgeETB, currency)} /{' '}
                          {t.status[reg.status] || reg.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs alf-text-secondary">
                        <span className="inline-flex items-center gap-1 font-mono-tabular">
                          <Phone className="w-3 h-3 opacity-70" />
                          {reg.phoneNumber}
                        </span>
                        {(reg.city || reg.kebele) && (
                          <span>{[reg.city, reg.kebele].filter(Boolean).join(', ')}</span>
                        )}
                        {reg.telegramUsername && (
                          <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400">
                            <MessageCircle className="w-3 h-3" />
                            {reg.telegramUsername}
                          </span>
                        )}
                        {reg.whatsappPhone && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-mono-tabular">
                            <MessageSquare className="w-3 h-3" />
                            {reg.whatsappPhone}
                          </span>
                        )}
                        {submittedDate && (
                          <span className="inline-flex items-center gap-1 alf-text-muted font-mono-tabular">
                            <Calendar className="w-3 h-3" />
                            {submittedDate}
                          </span>
                        )}
                      </div>

                      {reg.notes && (
                        <p className="text-[11px] alf-text-muted truncate max-w-2xl">
                          {reg.notes}
                        </p>
                      )}

                      {dupMember && (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {lang === 'om'
                              ? `Akeekkachiisa: Lakkoofsi bilbilaa kun duraan ${dupMember.memberId} (${dupMember.fullName}) irratti galmaa’eera.`
                              : `Possible duplicate phone: already registered to ${dupMember.memberId} (${dupMember.fullName}).`}
                          </span>
                        </div>
                      )}
                    </div>

                    {(onApprovePublicRegistration || onRejectPublicRegistration) && (
                      <div className="flex items-center gap-2 shrink-0">
                        {onApprovePublicRegistration && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveReg(reg)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>
                              {busy
                                ? '...'
                                : lang === 'om'
                                ? 'Mirkaneessi Fi Galmeessi'
                                : 'Approve & Add Member'}
                            </span>
                          </button>
                        )}
                        {onRejectPublicRegistration && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRejectReg(reg)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>{lang === 'om' ? 'Haqaa' : 'Reject'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6 Member KPI Summary Cards with Animated Counting Numbers */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? 'Miseensota Waliigalaa' : 'Total Registered'}</span>
            <Users className="w-3.5 h-3.5 alf-text-brand shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-primary">
            <AnimatedCounter value={kpiStats.total} />
          </div>
        </div>

        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md hover:border-emerald-400">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? 'Sochii Irra' : 'Active Members'}</span>
            <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
            <AnimatedCounter value={kpiStats.activeCount} />
          </div>
        </div>

        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? 'Hin Sochoone / Dhorkame' : 'Inactive / Suspended'}</span>
            <UserX className="w-3.5 h-3.5 alf-text-muted shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-secondary">
            <AnimatedCounter value={kpiStats.inactiveCount} />
          </div>
        </div>

        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md hover:border-blue-400">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? "Haaraa Ji'a Kanaa" : 'New This Month'}</span>
            <UserPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular text-blue-700 dark:text-blue-400">
            <AnimatedCounter value={kpiStats.newThisMonthCount} />
          </div>
        </div>

        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md hover:border-amber-400">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? 'Waadaa Sochii Qaban' : 'With Active Pledges'}</span>
            <Award className="w-3.5 h-3.5 alf-text-gold shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular alf-text-brand">
            <AnimatedCounter value={kpiStats.withPledgeCount} />
          </div>
        </div>

        <div className="alf-surface rounded-xl border p-3.5 transition-all duration-300 ease-out hover:scale-[1.025] hover:shadow-md hover:border-amber-400">
          <div className="flex items-center justify-between text-[11px] font-semibold alf-text-secondary">
            <span className="truncate">{lang === 'om' ? 'Waadaa Hin Qabne' : 'Without Pledges'}</span>
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-xl font-bold font-mono-tabular text-amber-700 dark:text-amber-400">
            <AnimatedCounter value={kpiStats.withoutPledgeCount} />
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="alf-surface rounded-xl border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold alf-text-secondary flex items-center gap-2">
            <Users className="w-4 h-4 alf-text-brand shrink-0" />
            <span>{t.nav.members}</span>
            <span className="alf-text-muted" aria-hidden="true">·</span>
            <span className="font-mono-tabular alf-text-muted">
              <AnimatedCounter value={filtered.length} /> / {members.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={members.length === 0 || exportingFullPdf}
              onClick={() => void handleExportCompleteDirectoryPDF()}
              title={
                lang === 'om'
                  ? `Galmee miseensotaa guutuu (${members.length}) mallattoo fi chaappaa dhaabbataatiin PDF'n buusi`
                  : `Export complete branded member directory (${members.length} members) as PDF`
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-[#1D3B66] dark:hover:bg-[#25497C] border border-[#D4AF37]/60 px-3.5 py-2 text-xs font-bold text-[#F3DF9E] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>
                {exportingFullPdf
                  ? '...'
                  : lang === 'om'
                  ? 'PDF Galmee Guutuu'
                  : 'Complete Directory PDF'}
              </span>
              {!exportingFullPdf && (
                <span className="font-mono-tabular text-white/90">({members.length})</span>
              )}
            </button>

            {activeFilterParts.length > 0 && (
              <button
                type="button"
                disabled={filtered.length === 0 || exportingPdf}
                onClick={() => void handleExportPDF()}
                title={
                  lang === 'om'
                    ? `Miseensota calalaman (${filtered.length}) fi teessoo quunnamtii PDF'n buusi`
                    : `Export ${filtered.length} filtered member(s) and contact details as PDF`
                }
                className="inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface px-3 py-2 text-xs font-bold alf-text-brand hover:bg-slate-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {exportingPdf
                    ? '...'
                    : lang === 'om'
                    ? 'PDF Calalame'
                    : 'Filtered PDF'}
                </span>
                {!exportingPdf && <span className="font-mono-tabular">({filtered.length})</span>}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowDateRangeControls((prev) => !prev)}
              aria-expanded={showDateRangeControls || regPeriodFilter === 'custom'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasDateRangeFilter || showDateRangeControls
                  ? 'alf-badge-brand border'
                  : 'alf-border alf-surface alf-text-secondary hover:opacity-90'
              }`}
              title={activeDateRangeLabel}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>
                {hasDateRangeFilter ? activeDateRangeLabel : t.labels.dateRangeBtn}
              </span>
            </button>

            <button
              type="button"
              disabled={members.length === 0}
              onClick={handleExportCompleteDirectoryCSV}
              title={
                lang === 'om'
                  ? `Galmee miseensotaa guutuu (${members.length}) gara CSV’tti buusi`
                  : `Export complete member directory (${members.length} members) as CSV`
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>
                {lang === 'om' ? 'CSV Galmee Guutuu' : 'Complete Directory CSV'}
              </span>
              <span className="font-mono-tabular text-white/90">({members.length})</span>
            </button>

            {activeFilterParts.length > 0 && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExportDirectoryCSV}
                title={
                  lang === 'om'
                    ? `Miseensota calalaman ${filtered.length} / ${members.length} CSV’n buusi`
                    : `Export ${filtered.length} of ${members.length} filtered member(s) to CSV`
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/35 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/45 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'om' ? 'CSV Calalame' : 'Filtered CSV'}</span>
                <span className="font-mono-tabular">({filtered.length})</span>
              </button>
            )}

            {onOpenMemberCards && (
              <button
                type="button"
                onClick={onOpenMemberCards}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 dark:border-sky-700/70 bg-sky-50 dark:bg-sky-950/35 px-3 py-2 text-xs font-bold text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/45 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <IdCard className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'om' ? 'CR80 PNG / Kaardii ID' : 'CR80 PNG / ID Cards'}</span>
              </button>
            )}

            {isAdmin && canWrite && (
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border alf-badge-brand px-3 py-2 text-xs font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.bulkImport.button}</span>
              </button>
            )}

            {canDelete && onResequenceMemberCodes && resequenceChanges.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmResequence((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-600/50 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {lang === 'om'
                    ? `Koodii Haaromsi (${resequenceChanges.length})`
                    : `Update Member Codes (${resequenceChanges.length})`}
                </span>
              </button>
            )}

            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => setRegLinkModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border alf-surface hover:opacity-90 px-3 py-2 text-xs font-semibold alf-text-brand whitespace-nowrap shrink-0 transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5 alf-text-gold" />
                  <span>{t.shareLinks.openRegModalBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={onAddMember}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t.actions.addMember}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Secondary Filter & Sort Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t alf-border">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg alf-surface-muted border">
              {(['all', 'monthly', 'semi_annual', 'annual', 'active', 'inactive', 'suspended'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === st
                        ? 'alf-surface alf-text-brand shadow-xs'
                        : 'alf-text-muted hover:opacity-90'
                    }`}
                  >
                    {st === 'all' ? t.labels.allStatuses : t.status[st]}
                  </button>
                )
              )}
            </div>

            <select
              aria-label={t.labels.category}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | MemberCategory)}
              className="rounded-lg border alf-surface px-2.5 py-1.5 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="all">{t.labels.allCategories}</option>
              <option value="student">{t.memberCategories.student}</option>
              <option value="teacher">{t.memberCategories.teacher}</option>
              <option value="supporter">{t.memberCategories.supporter}</option>
              <option value="merchant">{t.memberCategories.merchant}</option>
              <option value="gov_employee">{t.memberCategories.gov_employee}</option>
              <option value="self_employed">{t.memberCategories.self_employed}</option>
              <option value="ngo">{t.memberCategories.ngo}</option>
              <option value="other">{t.memberCategories.other}</option>
            </select>

            <select
              aria-label={t.labels.registrationDate}
              value={regPeriodFilter}
              onChange={(e) => {
                const next = e.target.value as MemberDateRangePreset;
                setRegPeriodFilter(next);
                if (next === 'custom') {
                  setShowDateRangeControls(true);
                }
              }}
              className="rounded-lg border alf-surface px-2.5 py-1.5 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="all">{t.labels.regDateRangeAll}</option>
              <option value="this_month">{t.labels.regDateRangeThisMonth}</option>
              <option value="this_year">{t.labels.regDateRangeThisYear}</option>
              <option value="last_30_days">{t.labels.regDateRangeLast30}</option>
              <option value="custom">{t.labels.regDateRangeCustom}</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center rounded-lg border alf-surface-muted p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-pressed={viewMode === 'table'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${
                  viewMode === 'table'
                    ? 'alf-surface alf-text-brand shadow-xs'
                    : 'alf-text-muted hover:opacity-90'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'Gabatee' : 'Table'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-pressed={viewMode === 'cards'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${
                  viewMode === 'cards'
                    ? 'alf-surface alf-text-brand shadow-xs'
                    : 'alf-text-muted hover:opacity-90'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{lang === 'om' ? 'Kaardii' : 'Cards'}</span>
              </button>
            </div>

            <select
              aria-label="Sort members"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'memberId' | 'name_asc' | 'pledge_desc' | 'newest')
              }
              className="rounded-lg border alf-surface px-2.5 py-1.5 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="memberId">{lang === 'om' ? 'Tartiiba: Koodii' : 'Sort: Member ID'}</option>
              <option value="name_asc">{lang === 'om' ? 'Tartiiba: Maqaa (A-Z)' : 'Sort: Name (A-Z)'}</option>
              <option value="pledge_desc">
                {lang === 'om' ? "Tartiiba: Waadaa Olaanaa" : 'Sort: Highest Pledge'}
              </option>
              <option value="newest">{lang === 'om' ? 'Tartiiba: Haaraa' : 'Sort: Newest'}</option>
            </select>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {filtered.length} / {members.length}
            </span>
          </div>
        </div>

        {/* Registration Date Range Filter & Direct Directory CSV Export Strip */}
        {(showDateRangeControls || regPeriodFilter === 'custom') && (
          <div className="pt-3 border-t alf-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold alf-text-secondary whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 alf-text-brand shrink-0" />
                <span>{t.labels.registrationDate}:</span>
              </span>

              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg alf-surface-muted border">
                {(
                  [
                    ['all', lang === 'om' ? 'Hunda' : 'All'],
                    ['this_month', lang === 'om' ? "Ji'a Kana" : 'This Month'],
                    ['this_year', lang === 'om' ? 'Bara Kana' : 'This Year'],
                    ['last_30_days', lang === 'om' ? 'Guyyaa 30' : '30 Days'],
                    ['custom', lang === 'om' ? 'Filadhu' : 'Custom'],
                  ] as const
                ).map(([presetKey, presetLabel]) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => setRegPeriodFilter(presetKey)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      regPeriodFilter === presetKey
                        ? 'alf-surface alf-text-brand shadow-xs'
                        : 'alf-text-muted hover:opacity-90'
                    }`}
                  >
                    {presetLabel}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold alf-text-muted whitespace-nowrap">
                    {t.labels.fromDateLabel}
                  </span>
                  <input
                    type="date"
                    aria-label={t.labels.fromDateLabel}
                    value={regStartDate}
                    onChange={(e) => {
                      setRegStartDate(e.target.value);
                      setRegPeriodFilter('custom');
                    }}
                    className="rounded-lg border alf-surface px-2.5 py-1 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </label>

                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold alf-text-muted whitespace-nowrap">
                    {t.labels.toDateLabel}
                  </span>
                  <input
                    type="date"
                    aria-label={t.labels.toDateLabel}
                    value={regEndDate}
                    onChange={(e) => {
                      setRegEndDate(e.target.value);
                      setRegPeriodFilter('custom');
                    }}
                    className="rounded-lg border alf-surface px-2.5 py-1 text-xs font-mono-tabular alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </label>

                {hasDateRangeFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setRegPeriodFilter('all');
                      setRegStartDate('');
                      setRegEndDate('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border alf-border alf-surface px-2.5 py-1 text-[11px] font-semibold alf-text-muted hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>{t.labels.clearDatesBtn}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono-tabular alf-text-muted whitespace-nowrap">
                {filtered.length} {lang === 'om' ? 'galmee' : 'records'} · {activeDateRangeLabel}
              </span>
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExportDirectoryCSV}
                className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t.actions.exportDirectoryCSV} ({filtered.length})
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {csvExportNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2 font-mono-tabular">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{csvExportNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCsvExportNotice(null)}
            aria-label={t.labels.closePanel}
            className="p-1 rounded text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Current Ethiopian Month Follow-up Strip */}
      {members.length > 0 && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
            unpaidThisMonthCount > 0
              ? 'border-amber-200/90 bg-amber-50/70 dark:border-amber-500/25 dark:bg-amber-500/10'
              : 'border-emerald-200/90 bg-emerald-50/70 dark:border-emerald-500/25 dark:bg-emerald-500/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {unpaidThisMonthCount > 0 ? (
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <div className="text-xs">
              {unpaidThisMonthCount > 0 ? (
                <span className="font-medium text-amber-900 dark:text-amber-200">
                  <strong className="font-mono-tabular">
                    <AnimatedCounter value={unpaidThisMonthCount} />
                  </strong>
                  {' / '}
                  <span className="font-mono-tabular">
                    <AnimatedCounter value={kpiStats.activeCount} />
                  </span>
                  {' — '}
                  {t.labels.unpaidThisMonthBanner} ({currentEth.month} {currentEth.year} E.C.)
                </span>
              ) : (
                <span className="font-medium text-emerald-900 dark:text-emerald-200">
                  {t.labels.allCaughtUpMembers} ({currentEth.month} {currentEth.year} E.C.)
                </span>
              )}
            </div>
          </div>

          {unpaidThisMonthCount > 0 && (
            <button
              type="button"
              onClick={() => setUnpaidOnly((prev) => !prev)}
              aria-pressed={unpaidOnly}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                unpaidOnly
                  ? 'border-amber-600 bg-amber-600 text-white hover:bg-amber-700'
                  : 'border-amber-300 dark:border-amber-500/40 alf-surface text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/10'
              }`}
            >
              <span>{t.labels.filterUnpaidThisMonth}</span>
              <span className="font-mono-tabular">({unpaidThisMonthCount})</span>
            </button>
          )}
        </div>
      )}

      {actionError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span className="font-medium">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-1 rounded text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {resequenceNotice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{resequenceNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setResequenceNotice(null)}
            className="p-1 rounded text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {canDelete && onResequenceMemberCodes && resequenceChanges.length > 0 && confirmResequence && (
        <div className="rounded-xl border border-amber-300/90 dark:border-amber-600/40 bg-amber-50/80 dark:bg-amber-950/25 px-4 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-bold text-amber-950 dark:text-amber-200">
                {lang === 'om'
                  ? `Koodii Miseensotaa ${resequenceChanges.length} Irra Deebi’ii Tartiibaan Haaromsi`
                  : `Re-sequence ${resequenceChanges.length} Member Code(s) Sequentially`}
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                {lang === 'om'
                  ? 'Kaffaltii, waadaa fi dirqama ji’aa hundas koodii haaraa wajjin waliin haaromsa.'
                  : 'Automatically cascades updated Member IDs to all linked payments, pledges, and monthly obligations.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={resequencing}
                onClick={() => void handleConfirmResequence()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resequencing ? 'animate-spin' : ''}`} />
                <span>
                  {resequencing
                    ? '...'
                    : lang === 'om'
                    ? 'Mirkaneessi Fi Haaromsi'
                    : 'Confirm Update Codes'}
                </span>
              </button>
              <button
                type="button"
                disabled={resequencing}
                onClick={() => setConfirmResequence(false)}
                className="px-2.5 py-1.5 rounded-lg border alf-surface text-xs font-semibold alf-text-secondary"
              >
                {t.actions.cancel}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {resequenceChanges.slice(0, 12).map((ch) => (
              <span
                key={ch.member.id}
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-800/60 alf-surface px-2 py-0.5 text-[11px] font-mono-tabular alf-text-secondary"
              >
                <span className="alf-text-muted">{ch.oldCode}</span>
                <span>→</span>
                <strong className="text-emerald-700 dark:text-emerald-400">{ch.newCode}</strong>
                <span className="alf-text-muted truncate max-w-[110px]">({ch.member.fullName})</span>
              </span>
            ))}
            {resequenceChanges.length > 12 && (
              <span className="text-[11px] font-mono-tabular text-amber-800 dark:text-amber-300 px-1.5 py-0.5">
                +{resequenceChanges.length - 12} more
              </span>
            )}
          </div>
        </div>
      )}

      {/* Selected Member Inline Payment History Panel */}
      {selectedHistoryMember && (
        <MemberPaymentHistory
          member={selectedHistoryMember}
          pledges={pledges}
          pledgeHistory={pledgeHistory}
          obligations={obligations}
          contributions={contributions}
          centerSettings={centerSettings}
          canEditContribution={canEditContribution}
          lang={lang}
          onClose={() => setSelectedHistoryMemberId(null)}
          onRecordForMember={onRecordForMember}
          onEditContribution={onEditContribution}
          onPrintReceipt={(c) => setPrintContribution(c)}
          onSendGmail={(c) => setGmailContribution(c)}
        />
      )}

      {/* Members Table */}
      <div className="alf-surface rounded-xl border overflow-hidden">
        {/* Real-Time Search Bar & Instant Category Filter Buttons Above Members Table */}
        <div className="px-4 py-3 border-b alf-border alf-surface-muted space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 alf-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label={t.labels.searchMembers}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder={t.labels.searchMembers}
                className="w-full rounded-lg border alf-surface pl-9 pr-8 py-2 text-xs alf-text-primary focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  aria-label={lang === 'om' ? 'Barbaacha haqi' : 'Clear search'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded alf-text-muted hover:opacity-80"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="text-xs font-mono-tabular alf-text-muted">
              {filtered.length} {lang === 'om' ? 'keessaa' : 'of'} {members.length}{' '}
              {lang === 'om' ? 'miseensa' : 'members'}
            </div>
          </div>

          <div
            role="group"
            aria-label={t.labels.category}
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                {
                  key: 'all',
                  label: t.labels.allCategories,
                  count: categoryCounts.all,
                  icon: <Users className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  key: 'student',
                  label: t.memberCategories.student,
                  count: categoryCounts.student,
                  icon: <GraduationCap className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  key: 'teacher',
                  label: t.memberCategories.teacher,
                  count: categoryCounts.teacher,
                  icon: <BookOpenCheck className="w-3.5 h-3.5 shrink-0" />,
                },
                {
                  key: 'supporter',
                  label: t.memberCategories.supporter,
                  count: categoryCounts.supporter,
                  icon: <HeartHandshake className="w-3.5 h-3.5 shrink-0" />,
                },
              ] as const
            ).map((btn) => {
              const isActive = categoryFilter === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setCategoryFilter(btn.key);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'alf-btn-primary border-transparent shadow-xs'
                      : 'alf-surface alf-border alf-text-secondary hover:opacity-90'
                  }`}
                >
                  {btn.icon}
                  <span>{btn.label}</span>
                  <span
                    className={`font-mono-tabular text-[11px] px-1.5 py-0.2 rounded ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'alf-surface-muted alf-text-muted'
                    }`}
                  >
                    {btn.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {filtered.length === 0 ? (
          members.length > 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-semibold alf-text-primary">
                {lang === 'om'
                  ? 'Miseensi barbaacha kanaa wajjin walsimu hin argamne'
                  : 'No members match your search or filters'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                  setRegPeriodFilter('all');
                  setRegStartDate('');
                  setRegEndDate('');
                  setUnpaidOnly(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border alf-border px-3.5 py-1.5 text-xs font-semibold alf-text-brand hover:opacity-90"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t.labels.resetSelection}</span>
              </button>
            </div>
          ) : (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold alf-text-primary">
                {t.labels.emptyMembers}
              </p>
              <p className="text-xs alf-text-muted max-w-md mx-auto">
                {t.labels.emptyMembersHint}
              </p>
              {canWrite && (
                <button
                  type="button"
                  onClick={onAddMember}
                  className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-semibold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t.actions.addMember}</span>
                </button>
              )}
            </div>
          )
        ) : (
          <>
            {viewMode === 'cards' ? (
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {paginated.map((member) => {
                  const isInactiveOrSuspended = !isMemberEffectivelyActive(member);
                  const hasPaidCurrentMonth = paidThisMonthMemberIds.has(member.memberId);
                  const isFlaggedUnpaid = !isInactiveOrSuspended && !hasPaidCurrentMonth;
                  const activePledge = activePledgeByMember.active.get(member.memberId);
                  const effectivePledge = activePledge
                    ? activePledge.monthlyAmountETB
                    : member.monthlyPledgeETB;
                  const activeMonthsPaid = activeMonthsPaidByMember.get(member.memberId) ?? 0;
                  const elapsedTarget = Math.max(1, currentEth.monthNumber);
                  const activeMonthsBadgeClass =
                    activeMonthsPaid >= 12 || activeMonthsPaid >= elapsedTarget
                      ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : activeMonthsPaid > 0
                        ? 'border-blue-200/90 bg-blue-50 text-blue-800 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300'
                        : 'border-amber-200/90 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300';

                  return (
                    <div
                      key={member.id}
                      onClick={() => setProfileMember(member)}
                      className="group cursor-pointer rounded-xl border alf-surface p-4 flex flex-col justify-between gap-3 transition-all duration-300 ease-out hover:scale-[1.02] hover:shadow-lg hover:border-amber-400/70"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono-tabular text-[11px] font-bold px-2 py-0.5 rounded alf-badge-brand border">
                                {member.memberId}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  member.status === 'inactive'
                                    ? 'alf-text-muted'
                                    : member.status === 'suspended'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {t.status[member.status] || member.status}
                              </span>
                            </div>
                            <h4 className="mt-1.5 text-sm font-bold alf-text-primary truncate group-hover:text-emerald-700 dark:group-hover:text-amber-300 transition-colors">
                              {member.fullName}
                            </h4>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono-tabular alf-text-muted">
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 alf-text-muted" />
                                {member.phoneNumber}
                              </span>
                              {member.city && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{member.city}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Dynamic Summary Badge: Individual Active Months Paid */}
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold font-mono-tabular whitespace-nowrap shrink-0 transition-transform duration-200 group-hover:scale-105 ${activeMonthsBadgeClass}`}
                            title={
                              lang === 'om'
                                ? `Bara ${currentEth.year} E.C. keessatti ji'oota sochii ${activeMonthsPaid}/12 kaffalame`
                                : `${activeMonthsPaid} of 12 active months paid in ${currentEth.year} E.C.`
                            }
                          >
                            <Award className="w-3 h-3 shrink-0" />
                            <span>
                              {activeMonthsPaid}/12 {lang === 'om' ? "Ji'a Kaffalame" : 'Months Paid'}
                            </span>
                          </span>
                        </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t alf-border">
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-wide alf-text-muted">
                              {t.labels.monthlyPledge}
                            </div>
                            <div className="text-sm font-extrabold font-mono-tabular alf-text-primary">
                              {formatMoney(effectivePledge, currency)}
                            </div>
                          </div>

                          {isInactiveOrSuspended ? (
                            <span className="text-[11px] alf-text-muted">—</span>
                          ) : isFlaggedUnpaid ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              <span>{t.labels.unpaidThisMonthFlag}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              <span>{t.labels.paidThisMonthBadge}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-between gap-1.5 pt-2 border-t alf-border"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {(() => {
                            const centerName = centerSettings.centerName || t.centerDefaultName;
                            const msg =
                              lang === 'om'
                                ? `Assalaamu Alaykum ${member.fullName} (${member.memberId}), ${centerName}.`
                                : `Assalamu Alaikum ${member.fullName} (${member.memberId}), ${centerName}.`;
                            const targets = buildMemberNotificationDispatchTargets(
                              member,
                              msg,
                              centerName
                            );
                            return (
                              <>
                                {targets.hasWhatsApp && (
                                  <a
                                    href={targets.whatsappUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`WhatsApp: ${targets.whatsappPhone}`}
                                    aria-label={`WhatsApp ${member.fullName}`}
                                    className="p-1.5 rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                {targets.hasPhone && (
                                  <a
                                    href={targets.smsUrl}
                                    title={`SMS: ${targets.registeredPhone}`}
                                    aria-label={`SMS ${member.fullName}`}
                                    className="p-1.5 rounded-md border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/30 text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </>
                            );
                          })()}
                        </div>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setProfileMember(member)}
                            className="inline-flex items-center gap-1 rounded-md border alf-surface px-2.5 py-1 text-[11px] font-semibold alf-text-brand hover:opacity-90"
                          >
                            <Eye className="w-3 h-3" />
                            <span>{lang === 'om' ? 'Profaayila' : 'Profile'}</span>
                          </button>
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => onRecordForMember(member)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                            >
                              <CreditCard className="w-3 h-3" />
                              <span>{lang === 'om' ? 'Kaffali' : 'Pay'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b alf-border text-xs font-semibold alf-text-muted alf-surface-muted">
                      <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">{t.labels.memberCode}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap min-w-[190px]">{t.labels.fullName}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">{t.labels.category}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">{t.labels.phone}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">{t.labels.memberStatusLabel}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">{currentEth.month}</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        {lang === 'om' ? "Ji'oota Kaffalame" : 'Active Paid'}
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">{t.labels.monthlyPledge}</th>
                      <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">{t.labels.actions}</th>
                    </tr>
                  </thead>
                  <tbody
                    key={`${page}|${search}|${statusFilter}|${categoryFilter}|${regPeriodFilter}|${regStartDate}|${regEndDate}|${sortBy}|${unpaidOnly ? '1' : '0'}`}
                    className="divide-y alf-border text-xs"
                  >
                    {paginated.map((member, rowIdx) => {
                      const isHistorySelected = selectedHistoryMember?.id === member.id;
                      const isInactiveOrSuspended = !isMemberEffectivelyActive(member);
                      const hasPaidCurrentMonth = paidThisMonthMemberIds.has(member.memberId);
                      const isFlaggedUnpaid = !isInactiveOrSuspended && !hasPaidCurrentMonth;
                      const activePledge = activePledgeByMember.active.get(member.memberId);
                      const effectivePledge = activePledge
                        ? activePledge.monthlyAmountETB
                        : member.monthlyPledgeETB;
                      const activeMonthsPaid = activeMonthsPaidByMember.get(member.memberId) ?? 0;
                      const elapsedTarget = Math.max(1, currentEth.monthNumber);
                      const activeMonthsBadgeClass =
                        activeMonthsPaid >= 12 || activeMonthsPaid >= elapsedTarget
                          ? 'border-emerald-200/90 bg-emerald-50 text-emerald-800 dark:border-emerald-500/35 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : activeMonthsPaid > 0
                            ? 'border-blue-200/90 bg-blue-50 text-blue-800 dark:border-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300'
                            : 'border-amber-200/90 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300';

                      return (
                        <tr
                          key={member.id}
                          onClick={() => setProfileMember(member)}
                          style={{ animationDelay: `${Math.min(rowIdx, 12) * 18}ms` }}
                          className={`alf-row-fade-in cursor-pointer transition-colors ${
                            isHistorySelected
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'hover:bg-slate-50/80 dark:hover:bg-emerald-950/20'
                          }`}
                        >
                          <td className="py-2.5 pl-6 pr-3 font-mono-tabular font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {member.memberId}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                              {member.fullName}
                            </div>
                            {(member.city || member.email) && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {[member.city, member.email].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {t.memberCategories[member.category || 'other'] || member.category}
                          </td>
                          <td
                            className="py-2.5 px-3 font-mono-tabular text-slate-700 dark:text-slate-300 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(() => {
                              const centerName = centerSettings.centerName || t.centerDefaultName;
                              const msg =
                                lang === 'om'
                                  ? `Assalaamu Alaykum ${member.fullName} (${member.memberId}), ${centerName}.`
                                  : `Assalamu Alaikum ${member.fullName} (${member.memberId}), ${centerName}.`;
                              const targets = buildMemberNotificationDispatchTargets(
                                member,
                                msg,
                                centerName
                              );
                              return (
                                <div className="inline-flex items-center gap-1.5">
                                  <span>{member.phoneNumber || '—'}</span>
                                  {targets.hasWhatsApp && (
                                    <a
                                      href={targets.whatsappUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`WhatsApp: ${targets.whatsappPhone}`}
                                      aria-label={`WhatsApp ${member.fullName}`}
                                      className="p-1 rounded text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                  {targets.hasPhone && (
                                    <a
                                      href={targets.smsUrl}
                                      title={`SMS: ${targets.registeredPhone}`}
                                      aria-label={`SMS ${member.fullName}`}
                                      className="p-1 rounded text-[#0B1F3A] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                member.status === 'inactive'
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : member.status === 'suspended'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {t.status[member.status] || member.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {isInactiveOrSuspended ? (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                            ) : isFlaggedUnpaid ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                <span>{t.labels.unpaidThisMonthFlag}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                <span>{t.labels.paidThisMonthBadge}</span>
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold font-mono-tabular transition-transform duration-200 hover:scale-105 ${activeMonthsBadgeClass}`}
                              title={
                                lang === 'om'
                                  ? `Bara ${currentEth.year} E.C. keessatti ji'oota ${activeMonthsPaid}/12 kaffalame`
                                  : `${activeMonthsPaid} of 12 active months paid in ${currentEth.year} E.C.`
                              }
                            >
                              <Award className="w-3 h-3 shrink-0" />
                              <span>
                                {activeMonthsPaid}/12 {lang === 'om' ? "Ji'a" : 'mo'}
                              </span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-tabular font-bold alf-text-primary whitespace-nowrap">
                            {formatMoney(effectivePledge, currency)}
                          </td>
                          <td
                            className="py-2.5 pl-3 pr-6 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setProfileMember(member)}
                                title={t.actions.viewProfile}
                                className="inline-flex items-center gap-1 rounded-md border alf-surface px-2 py-1 text-[11px] font-semibold alf-text-brand hover:opacity-90 whitespace-nowrap shrink-0"
                              >
                                <Eye className="w-3 h-3" />
                                <span>{lang === 'om' ? 'Profaayila' : 'Profile'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedHistoryMemberId((prev) =>
                                    prev === member.id ? null : member.id
                                  )
                                }
                                title={t.actions.viewHistory}
                                className={`p-1.5 rounded-md border transition-colors ${
                                  isHistorySelected
                                    ? 'alf-btn-primary border-transparent'
                                    : 'alf-surface alf-text-secondary hover:opacity-90'
                                }`}
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onRecordForMember(member)}
                                    title={t.actions.recordPayment}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-600/30 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 whitespace-nowrap shrink-0"
                                  >
                                    <CreditCard className="w-3 h-3" />
                                    <span>{lang === 'om' ? 'Kaffali' : 'Pay'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onEditMember(member)}
                                    title={t.actions.edit}
                                    className="p-1.5 rounded-md alf-text-muted hover:opacity-90 hover:bg-slate-100 dark:hover:bg-emerald-950/30"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                              {canDelete &&
                                (confirmDeleteId === member.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void onDeleteMember(member);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2 py-1 rounded bg-rose-600 text-[11px] font-semibold text-white"
                                    >
                                      {t.actions.delete}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-1.5 py-1 rounded text-[11px] alf-text-muted hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      ×
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(member.id)}
                                    title={t.actions.delete}
                                    className="p-1.5 rounded-md alf-text-muted hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {totalPages > 1 && (
              <div className="px-6 py-3 border-t alf-border flex items-center justify-between text-xs alf-text-secondary">
                <span className="font-mono-tabular">
                  {lang === 'om'
                    ? `Fuula ${page} / ${totalPages} (${filtered.length} miseensa)`
                    : `Page ${page} of ${totalPages} (${filtered.length} members)`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border alf-border px-2.5 py-1 font-semibold disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-emerald-950/30"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>{lang === 'om' ? 'Duuba' : 'Prev'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border alf-border px-2.5 py-1 font-semibold disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-emerald-950/30"
                  >
                    <span>{lang === 'om' ? 'Fuuldura' : 'Next'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <MemberProfileModal
        member={profileMember}
        pledges={pledges}
        pledgeHistory={pledgeHistory}
        obligations={obligations}
        contributions={contributions}
        auditLogs={auditLogs}
        centerSettings={centerSettings}
        canWrite={canWrite}
        canEditContribution={canEditContribution}
        lang={lang}
        onClose={() => setProfileMember(null)}
        onEditMember={onEditMember}
        onRecordPayment={onRecordForMember}
        onEditContribution={onEditContribution}
        onManagePledge={onManagePledge}
      />

      <PrintReceiptModal
        contribution={printContribution}
        member={
          printContribution
            ? members.find((m) => m.memberId === printContribution.memberId) || selectedHistoryMember || undefined
            : undefined
        }
        centerSettings={centerSettings}
        lang={lang}
        onClose={() => setPrintContribution(null)}
      />

      <GmailReceiptModal
        contribution={gmailContribution}
        defaultRecipientEmail={selectedHistoryMember?.email || ''}
        centerSettings={centerSettings}
        lang={lang}
        onClose={() => setGmailContribution(null)}
      />

      <BulkImportMembersModal
        isOpen={importModalOpen}
        existingMembers={members}
        sharedSequence={sharedSequence}
        lang={lang}
        onClose={() => setImportModalOpen(false)}
        onImport={onBulkImportMembers}
      />

      <NewMemberLinkModal
        isOpen={regLinkModalOpen}
        onClose={() => setRegLinkModalOpen(false)}
        centerSettings={centerSettings}
        lang={lang}
        onOpenRegistrationForm={canWrite ? onAddMember : undefined}
      />
    </div>
  );
};
