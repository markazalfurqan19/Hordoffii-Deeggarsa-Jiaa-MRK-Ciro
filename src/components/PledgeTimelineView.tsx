import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Flag,
  GitCommitHorizontal,
  PauseCircle,
  Pencil,
  Search,
} from 'lucide-react';
import {
  Member,
  MonthlyPledge,
  PledgeChangeType,
  PledgeHistoryEntry,
  formatETB,
  formatEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  MemberPledgeTimelineSummary,
  buildMemberPledgeTimeline,
} from '../utils/financeEngine';

interface PledgeTimelineViewProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  lang: Language;
  scopedMemberId?: string;
}

type TimelineEventFilter = 'all' | 'created' | 'amended' | 'status';

export const PledgeTimelineView: React.FC<PledgeTimelineViewProps> = ({
  members,
  pledges,
  pledgeHistory,
  lang,
  scopedMemberId,
}) => {
  const t = TRANSLATIONS[lang];
  const [selectedMemberId, setSelectedMemberId] = useState<string>(scopedMemberId || 'all');
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState<TimelineEventFilter>('all');
  const [sortOrder, setSortOrder] = useState<'chronological' | 'newest'>('chronological');

  const activeMemberFilter = scopedMemberId || (selectedMemberId !== 'all' ? selectedMemberId : undefined);

  const allSummaries: MemberPledgeTimelineSummary[] = useMemo(
    () =>
      buildMemberPledgeTimeline({
        members,
        pledges,
        pledgeHistory,
        memberIdFilter: scopedMemberId,
      }),
    [members, pledges, pledgeHistory, scopedMemberId]
  );

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSummaries
      .filter((summary) => {
        if (activeMemberFilter && summary.memberId !== activeMemberFilter) return false;
        if (q) {
          const matchesMember =
            summary.memberName.toLowerCase().includes(q) ||
            summary.memberId.toLowerCase().includes(q) ||
            summary.pledgeReference.toLowerCase().includes(q);
          if (!matchesMember) return false;
        }
        if (eventFilter === 'amended') return summary.amendmentCount > 0;
        if (eventFilter === 'status') return summary.statusChangeCount > 0;
        return true;
      })
      .map((summary) => {
        const filteredEvents = summary.events.filter((ev) => {
          if (eventFilter === 'created') return ev.changeType === 'created';
          if (eventFilter === 'amended') return ev.changeType === 'amended';
          if (eventFilter === 'status') {
            return (
              ev.changeType === 'suspended' ||
              ev.changeType === 'cancelled' ||
              ev.changeType === 'reactivated' ||
              ev.changeType === 'completed'
            );
          }
          return true;
        });
        const orderedEvents =
          sortOrder === 'newest' ? [...filteredEvents].reverse() : filteredEvents;
        return { ...summary, visibleEvents: orderedEvents };
      })
      .filter((s) => s.visibleEvents.length > 0);
  }, [allSummaries, activeMemberFilter, search, eventFilter, sortOrder]);

  const aggregateStats = useMemo(() => {
    let totalInitial = 0;
    let totalCurrent = 0;
    let totalAmendments = 0;
    let totalCreations = 0;
    filteredSummaries.forEach((s) => {
      totalInitial += s.initialAmountETB;
      totalCurrent += s.currentAmountETB;
      totalAmendments += s.amendmentCount;
      totalCreations += s.events.filter((e) => e.changeType === 'created').length;
    });
    return {
      memberCount: filteredSummaries.length,
      totalInitial,
      totalCurrent,
      netShift: totalCurrent - totalInitial,
      totalAmendments,
      totalCreations,
    };
  }, [filteredSummaries]);

  const getChangeStyle = (changeType: PledgeChangeType) => {
    if (changeType === 'created') {
      return {
        dotClass: 'bg-emerald-600 text-white ring-4 ring-emerald-100 dark:ring-emerald-950/60',
        badgeClass:
          'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-800/50',
        label: lang === 'om' ? 'Uumama Jalqabaa (Initial)' : 'Initial Creation',
        icon: <Flag className="w-3 h-3" />,
      };
    }
    if (changeType === 'amended') {
      return {
        dotClass: 'bg-[#C6A15B] text-[#14243A] ring-4 ring-amber-100 dark:ring-amber-950/50',
        badgeClass:
          'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-700/60',
        label: lang === 'om' ? 'Fooyya’e (Amendment)' : 'Amendment',
        icon: <Pencil className="w-3 h-3" />,
      };
    }
    return {
      dotClass: 'bg-slate-600 text-white ring-4 ring-slate-100 dark:ring-slate-800/60',
      badgeClass:
        'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      label: t.pledgeChangeTypes[changeType] || changeType,
      icon: <PauseCircle className="w-3 h-3" />,
    };
  };

  return (
    <div className="space-y-4">
      {/* Aggregate Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Waadaa Jalqabaa (Initial)' : 'Initial Monthly Baseline'}
          </div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900 dark:text-white">
            {formatETB(aggregateStats.totalInitial)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {aggregateStats.totalCreations}{' '}
            {lang === 'om' ? 'galmee jalqabaa' : 'initial creations'}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/40 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
            {lang === 'om' ? 'Fooyya’iinsa Waadaa (Amendments)' : 'Pledge Amendments'}
          </div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-amber-700 dark:text-amber-300">
            {aggregateStats.totalAmendments}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {aggregateStats.memberCount} {lang === 'om' ? 'miseensa' : 'members shown'}
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/40 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            {lang === 'om' ? 'Raawwii Waadaa Ji’aa Ammaa' : 'Current Monthly Total'}
          </div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
            {formatETB(aggregateStats.totalCurrent)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Waggaatti' : 'Annual'}: {formatETB(aggregateStats.totalCurrent * 12)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Jijjiirama Waliigalaa (Net Shift)' : 'Net Monthly Shift'}
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono-tabular ${
              aggregateStats.netShift > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : aggregateStats.netShift < 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {aggregateStats.netShift > 0 ? '+' : ''}
            {formatETB(aggregateStats.netShift)}
          </div>
          <div className="mt-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            {lang === 'om' ? 'Dhiibbaa waggaa' : 'Annual shift'}:{' '}
            {aggregateStats.netShift > 0 ? '+' : ''}
            {formatETB(aggregateStats.netShift * 12)}
          </div>
        </div>
      </div>

      {/* Filters & Legend */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GitCommitHorizontal className="w-4 h-4 text-[#C6A15B]" />
              <span>
                {lang === 'om'
                  ? 'Tartiiba Seenaa Jijjiirama Waadaa (Uumama vs Fooyya’iinsa)'
                  : 'Member Pledge Change Timeline (Initial Creation vs Amendments)'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'om'
                ? 'Maaliif ida’amni Karoora ji’aa ykn waggaa akka jijjiiramu adda baasee agarsiisa.'
                : 'Clarifies why monthly and annual Karoora totals shift over time by contrasting initial pledges against amendments.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
              {lang === 'om' ? 'Uumama Jalqabaa' : 'Initial Creation'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
              <span className="w-2.5 h-2.5 rounded-full bg-[#C6A15B]" />
              {lang === 'om' ? 'Fooyya’iinsa' : 'Amendment'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
              {lang === 'om' ? 'Jijjiirama Haalaa' : 'Status Change'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#1E293B]">
          {!scopedMemberId && (
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.labels.searchMembers}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                />
              </div>

              <select
                aria-label={t.labels.fullName}
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 max-w-[220px]"
              >
                <option value="all">
                  {lang === 'om' ? 'Miseensota Hunda' : 'All Members'}
                </option>
                {allSummaries.map((s) => (
                  <option key={s.memberId} value={s.memberId}>
                    {s.memberName} ({s.memberId})
                    {s.amendmentCount > 0 ? ` · ${s.amendmentCount}x` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1120]">
              {(
                [
                  ['all', lang === 'om' ? 'Hunda' : 'All Events'],
                  ['created', lang === 'om' ? 'Uumama' : 'Initial Creation'],
                  ['amended', lang === 'om' ? 'Fooyya’iinsa' : 'Amendments'],
                  ['status', lang === 'om' ? 'Haala' : 'Status'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEventFilter(key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    eventFilter === key
                      ? 'bg-white dark:bg-[#1E293B] text-[#14243A] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setSortOrder((prev) => (prev === 'chronological' ? 'newest' : 'chronological'))
              }
              className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap"
            >
              {sortOrder === 'chronological'
                ? lang === 'om'
                  ? 'Tartiiba: Durii → Amma'
                  : 'Order: Oldest → Newest'
                : lang === 'om'
                ? 'Tartiiba: Haaraa → Durii'
                : 'Order: Newest → Oldest'}
            </button>
          </div>
        </div>
      </div>

      {/* Member Timeline Cards */}
      {filteredSummaries.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          {lang === 'om'
            ? 'Seenaan jijjiirama waadaa walsimu hin argamne.'
            : 'No pledge timeline events match the current filter.'}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSummaries.map((summary) => (
            <div
              key={summary.memberId}
              className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden"
            >
              {/* Member Header Summary */}
              <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-[#0B1120]/60 border-b border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {summary.memberName}
                    </span>
                    <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                      {summary.memberId} · {summary.pledgeReference}
                    </span>
                    {summary.amendmentCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                        <Pencil className="w-2.5 h-2.5" />
                        <span>
                          {summary.amendmentCount}{' '}
                          {lang === 'om' ? 'Fooyya’iinsa' : summary.amendmentCount === 1 ? 'Amendment' : 'Amendments'}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 font-sans mr-1">
                      {lang === 'om' ? 'Jalqaba:' : 'Initial:'}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {formatETB(summary.initialAmountETB)}
                    </span>
                  </div>
                  <span className="text-slate-400">→</span>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 font-sans mr-1">
                      {lang === 'om' ? 'Amma:' : 'Current:'}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatETB(summary.currentAmountETB)}
                    </span>
                  </div>
                  {summary.netChangeETB !== 0 && (
                    <span
                      className={`inline-flex items-center gap-0.5 font-bold ${
                        summary.netChangeETB > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {summary.netChangeETB > 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {summary.netChangeETB > 0 ? '+' : ''}
                      {formatETB(summary.netChangeETB)}
                    </span>
                  )}
                </div>
              </div>

              {/* Vertical Timeline Rail */}
              <div className="p-5">
                <ol className="relative ml-3 border-l border-slate-200 dark:border-[#24344D] space-y-5">
                  {summary.visibleEvents.map((ev) => {
                    const style = getChangeStyle(ev.changeType);
                    const isAmendment = ev.changeType === 'amended';

                    return (
                      <li key={ev.id} className="ml-6 relative">
                        <span
                          className={`absolute -left-[33px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full ${style.dotClass}`}
                        >
                          {style.icon}
                        </span>

                        <div
                          className={`rounded-xl border p-3.5 text-xs ${
                            isAmendment
                              ? 'border-amber-200 dark:border-amber-800/50 bg-amber-50/40 dark:bg-amber-950/15'
                              : ev.changeType === 'created'
                              ? 'border-emerald-200/80 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/10'
                              : 'border-slate-200 dark:border-[#1E293B] bg-slate-50/50 dark:bg-[#0B1120]/50'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
                              >
                                {style.icon}
                                <span>{style.label}</span>
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {ev.effectiveMonth} {ev.effectiveYear} E.C.
                              </span>
                              {ev.isSynthesizedBaseline && (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ({lang === 'om' ? 'bu’uura galmee' : 'baseline record'})
                                </span>
                              )}
                            </div>

                            <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                              {ev.createdAt ? formatEthiopianDate(ev.createdAt) : '—'} ·{' '}
                              {ev.changedByEmail}
                            </span>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                            <div className="font-mono-tabular flex flex-wrap items-center gap-2">
                              {ev.changeType === 'created' ? (
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  {formatETB(ev.newAmountETB)} / {lang === 'om' ? "ji'a" : 'month'}
                                </span>
                              ) : (
                                <>
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {formatETB(ev.previousAmountETB)}
                                  </span>
                                  <span className="text-slate-400">→</span>
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {formatETB(ev.newAmountETB)}
                                  </span>
                                  {ev.deltaETB !== 0 && (
                                    <span
                                      className={`font-semibold ${
                                        ev.deltaETB > 0
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-rose-700 dark:text-rose-400'
                                      }`}
                                    >
                                      ({ev.deltaETB > 0 ? '+' : ''}
                                      {formatETB(ev.deltaETB)} / {lang === 'om' ? "ji'a" : 'mo'} ·{' '}
                                      {ev.annualDeltaETB > 0 ? '+' : ''}
                                      {formatETB(ev.annualDeltaETB)} / {lang === 'om' ? 'waggaa' : 'yr'})
                                    </span>
                                  )}
                                </>
                              )}
                            </div>

                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {t.pledgeStatus[ev.newStatus] || ev.newStatus}
                            </span>
                          </div>

                          {ev.reason && (
                            <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                              {ev.reason}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
