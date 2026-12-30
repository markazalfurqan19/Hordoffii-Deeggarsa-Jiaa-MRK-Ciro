import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, Target, TrendingUp } from 'lucide-react';
import {
  CenterSetting,
  Contribution,
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyObligation,
  MonthlyPledge,
  PledgeHistoryEntry,
  getCurrentEthiopianDate,
} from '../types';
import { Language } from '../i18n';
import {
  addETB,
  computeMonthlyCollectionSummary,
  subtractETB,
} from '../utils/financeEngine';
import { DisplayCurrency, formatMoney } from '../utils/currency';
import { AnimatedCounter } from './AnimatedCounter';
import { PngExportButton } from './PngExportButton';

export type TargetGaugeScope = 'verified' | 'incl_pending' | 'ytd_avg';

interface MonthlyTargetGaugeCardProps {
  members: Member[];
  pledges: MonthlyPledge[];
  pledgeHistory: PledgeHistoryEntry[];
  obligations: MonthlyObligation[];
  contributions: Contribution[];
  centerSettings: CenterSetting;
  selectedYear?: number;
  selectedMonth?: string;
  activeFilterSummary?: string | null;
  currency?: DisplayCurrency;
  lang: Language;
  onNavigateCollections?: () => void;
}

const ARC_RADIUS = 74;
const ARC_STROKE = 14;
const ARC_CX = 100;
const ARC_CY = 96;
const START_ANGLE_DEG = 215;
const SWEEP_ANGLE_DEG = 250; // 215 -> -35 clockwise

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy - radius * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, radius: number, startDeg: number, sweepDeg: number) {
  const start = polarToCartesian(cx, cy, radius, startDeg);
  const end = polarToCartesian(cx, cy, radius, startDeg - sweepDeg);
  const largeArc = sweepDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const MonthlyTargetGaugeCard: React.FC<MonthlyTargetGaugeCardProps> = ({
  members,
  pledges,
  pledgeHistory,
  obligations,
  contributions,
  centerSettings,
  selectedYear,
  selectedMonth,
  activeFilterSummary = null,
  currency = 'ETB',
  lang,
  onNavigateCollections,
}) => {
  const currentEth = getCurrentEthiopianDate();
  const effectiveYear = selectedYear ?? currentEth.year;
  const effectiveMonth = selectedMonth ?? currentEth.month;
  const [scope, setScope] = useState<TargetGaugeScope>('verified');
  const cardRef = useRef<HTMLDivElement | null>(null);

  const monthSummary = useMemo(
    () =>
      computeMonthlyCollectionSummary({
        members,
        pledges,
        pledgeHistory,
        obligations,
        contributions,
        ethiopianYear: effectiveYear,
        ethiopianMonth: effectiveMonth,
        nowEth: currentEth,
      }),
    [
      members,
      pledges,
      pledgeHistory,
      obligations,
      contributions,
      effectiveYear,
      effectiveMonth,
      currentEth,
    ]
  );

  // Compute YTD average verified monthly collection for selected year
  const ytdAverageInfo = useMemo(() => {
    const selectedMonthIdx = Math.max(
      0,
      (ETHIOPIAN_MONTHS as readonly string[]).indexOf(effectiveMonth)
    );
    const monthsElapsed =
      effectiveYear < currentEth.year
        ? 12
        : effectiveYear === currentEth.year
        ? Math.max(1, selectedMonthIdx + 1)
        : 1;

    const validYearContributions = contributions.filter(
      (c) =>
        c.ethiopianYear === effectiveYear &&
        c.status !== 'voided' &&
        (c.status === 'verified' || c.status === 'completed')
    );

    const eligibleMonthSet = new Set(ETHIOPIAN_MONTHS.slice(0, monthsElapsed));
    const ytdCollected = addETB(
      ...validYearContributions
        .filter((c) => eligibleMonthSet.has(c.ethiopianMonth as (typeof ETHIOPIAN_MONTHS)[number]))
        .map((c) => c.amountETB)
    );
    return {
      monthsElapsed,
      ytdCollectedETB: ytdCollected,
      monthlyAvgETB: monthsElapsed > 0 ? ytdCollected / monthsElapsed : 0,
    };
  }, [contributions, effectiveYear, effectiveMonth, currentEth.year]);

  const targetETB = Math.max(0, Number(centerSettings.monthlyTargetETB) || 0);
  const verifiedETB = monthSummary.totalVerifiedCollectedETB;
  const pendingETB = addETB(...monthSummary.rows.map((row) => row.pendingAmountETB));
  const combinedETB = addETB(verifiedETB, pendingETB);

  const trackedETB =
    scope === 'verified'
      ? verifiedETB
      : scope === 'incl_pending'
      ? combinedETB
      : Math.round(ytdAverageInfo.monthlyAvgETB * 100) / 100;

  const rawPct =
    targetETB > 0
      ? Math.round((trackedETB / targetETB) * 1000) / 10
      : trackedETB > 0
      ? 100
      : 0;
  const gaugePct = Math.min(100, Math.max(0, rawPct));
  const remainingETB = targetETB > trackedETB ? subtractETB(targetETB, trackedETB) : 0;
  const surplusETB = trackedETB > targetETB ? subtractETB(trackedETB, targetETB) : 0;

  const isTargetMet = targetETB > 0 && trackedETB >= targetETB;
  const isCurrentMonthSelected =
    effectiveYear === currentEth.year && effectiveMonth === currentEth.month;
  const monthDaysTotal = effectiveMonth === 'Qaammee' ? 5 : 30;
  const pacePct = isCurrentMonthSelected
    ? Math.min(100, Math.max(0, Math.round((currentEth.day / monthDaysTotal) * 100)))
    : null;

  const arcLength = (2 * Math.PI * ARC_RADIUS * SWEEP_ANGLE_DEG) / 360;
  const dashOffset = arcLength * (1 - gaugePct / 100);
  const trackPath = describeArc(ARC_CX, ARC_CY, ARC_RADIUS, START_ANGLE_DEG, SWEEP_ANGLE_DEG);

  const gaugeColor =
    rawPct >= 100
      ? 'var(--alf-success)'
      : rawPct >= 65
      ? 'var(--alf-accent)'
      : rawPct >= 30
      ? 'var(--alf-warning)'
      : 'var(--alf-primary)';

  const glowClass =
    rawPct >= 100
      ? 'alf-kpi-glow-emerald'
      : rawPct >= 65
      ? 'alf-kpi-glow-gold'
      : rawPct >= 30
      ? 'alf-kpi-glow-amber'
      : 'alf-kpi-glow-brand';

  const statusText =
    targetETB <= 0
      ? lang === 'om'
        ? "Galmi ji'aa hin qindaa'in"
        : 'Target Not Set'
      : isTargetMet
      ? lang === 'om'
        ? "Galmi Ji'aa Guutameera"
        : 'Target Achieved'
      : rawPct >= 65
      ? lang === 'om'
        ? 'Adeemsa Gaarii Irra'
        : 'Strong Progress'
      : rawPct >= 30
      ? lang === 'om'
        ? 'Sassaabbii Giddu-galeessaa'
        : 'In Progress'
      : lang === 'om'
      ? 'Sassaabbii Jalqabaa'
      : 'Early Stage';

  const trackedLabel =
    scope === 'verified'
      ? lang === 'om'
        ? 'Mirkanaa’e'
        : 'Verified Collected'
      : scope === 'incl_pending'
      ? lang === 'om'
        ? 'Mirkanaa’e Fi Eegaa'
        : 'Verified & Pending'
      : lang === 'om'
      ? `Giddu-galeessa (${ytdAverageInfo.monthsElapsed} ji'a)`
      : `YTD Avg (${ytdAverageInfo.monthsElapsed}m)`;

  const tickMarks = [0, 25, 50, 75, 100];
  const pacePointOuter =
    pacePct !== null && scope !== 'ytd_avg'
      ? polarToCartesian(
          ARC_CX,
          ARC_CY,
          ARC_RADIUS + ARC_STROKE / 2 + 4,
          START_ANGLE_DEG - (SWEEP_ANGLE_DEG * pacePct) / 100
        )
      : null;
  const pacePointInner =
    pacePct !== null && scope !== 'ytd_avg'
      ? polarToCartesian(
          ARC_CX,
          ARC_CY,
          ARC_RADIUS - ARC_STROKE / 2 - 4,
          START_ANGLE_DEG - (SWEEP_ANGLE_DEG * pacePct) / 100
        )
      : null;

  const isOnPace =
    pacePct !== null && scope !== 'ytd_avg' && targetETB > 0 ? rawPct >= pacePct : null;

  return (
    <div
      ref={cardRef}
      className={`alf-kpi-card-enter alf-kpi-delay-5 alf-kpi-glow ${glowClass} alf-surface rounded-xl border p-5 flex flex-col justify-between gap-4`}
    >
      {/* Header + Scope Slicer */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg alf-badge-gold border flex items-center justify-center shrink-0">
              <Target className="w-4 h-4 alf-text-gold" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold alf-text-primary leading-snug">
                {lang === 'om' ? "Raawwii Galma Ji'aa" : 'Monthly Target Progress Gauge'}
              </h3>
              <p className="text-[11px] font-mono-tabular alf-text-muted leading-snug mt-0.5">
                {effectiveMonth} {effectiveYear} E.C. · {statusText}
                {activeFilterSummary ? ` · ${activeFilterSummary}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PngExportButton
              targetRef={cardRef}
              filename={`Al-Furqaan-Target-Gauge-${effectiveMonth}-${effectiveYear}`}
              lang={lang}
              compact
            />
            {onNavigateCollections && (
              <button
                type="button"
                onClick={onNavigateCollections}
                className="text-xs font-semibold alf-text-brand hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'om' ? 'Sassaabbii →' : 'Collections →'}
              </button>
            )}
          </div>
        </div>

        {/* Interactive Scope Slicer */}
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border alf-border alf-surface-muted p-0.5 text-[11px] font-semibold"
          role="group"
          aria-label={lang === 'om' ? 'Daangaa Galmaa' : 'Gauge Metric Scope'}
        >
          {(
            [
              {
                key: 'verified' as const,
                label: lang === 'om' ? 'Mirkanaa’e' : 'Verified',
              },
              {
                key: 'incl_pending' as const,
                label: lang === 'om' ? '+ Eegaa' : 'Incl. Pending',
              },
              {
                key: 'ytd_avg' as const,
                label: lang === 'om' ? 'Avg Waggaa' : 'YTD Avg',
              },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setScope(item.key)}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === item.key
                  ? 'alf-btn-primary shadow-xs'
                  : 'alf-text-secondary hover:alf-text-primary'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Dynamic SVG Gauge + Metric Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
        <div className="sm:col-span-5 flex flex-col items-center">
          <div className="relative w-full max-w-[216px] aspect-[200/160]">
            <svg
              viewBox="0 0 200 160"
              className="w-full h-full overflow-visible"
              role="img"
              aria-label={`${rawPct.toFixed(1)}% ${lang === 'om' ? 'galma irraa' : 'of monthly target'}`}
            >
              <defs>
                <filter id="alfGaugeSoftGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Background Track */}
              <path
                d={trackPath}
                fill="none"
                stroke="currentColor"
                strokeWidth={ARC_STROKE}
                strokeLinecap="round"
                className="text-slate-200 dark:text-slate-700/70"
              />

              {/* Subtle Milestone Tick Marks (0, 25, 50, 75, 100%) */}
              {tickMarks.map((tick) => {
                const angle = START_ANGLE_DEG - (SWEEP_ANGLE_DEG * tick) / 100;
                const pOuter = polarToCartesian(ARC_CX, ARC_CY, ARC_RADIUS - 11, angle);
                const pInner = polarToCartesian(ARC_CX, ARC_CY, ARC_RADIUS - 16, angle);
                return (
                  <line
                    key={tick}
                    x1={pInner.x}
                    y1={pInner.y}
                    x2={pOuter.x}
                    y2={pOuter.y}
                    stroke="currentColor"
                    strokeWidth={tick === 50 || tick === 100 ? 1.8 : 1.1}
                    strokeLinecap="round"
                    className="text-slate-300 dark:text-slate-600"
                  />
                );
              })}

              {/* Animated Value Arc */}
              <path
                d={trackPath}
                fill="none"
                stroke={gaugeColor}
                strokeWidth={ARC_STROKE}
                strokeLinecap="round"
                strokeDasharray={arcLength}
                strokeDashoffset={dashOffset}
                filter="url(#alfGaugeSoftGlow)"
                className="alf-gauge-arc-transition"
              />

              {/* Live Day-of-Month Expected Pace Marker */}
              {pacePointInner && pacePointOuter && (
                <g>
                  <title>
                    {lang === 'om'
                      ? `Saffisa guyyaa ${currentEth.day}ffaatti eegamu: ${pacePct}%`
                      : `Expected pace on day ${currentEth.day}: ${pacePct}%`}
                  </title>
                  <line
                    x1={pacePointInner.x}
                    y1={pacePointInner.y}
                    x2={pacePointOuter.x}
                    y2={pacePointOuter.y}
                    stroke="var(--alf-text-primary)"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                </g>
              )}

              {/* Scale End Labels */}
              <text
                x="33"
                y="151"
                textAnchor="middle"
                className="fill-current text-[9px] font-mono-tabular alf-text-muted"
              >
                0%
              </text>
              <text
                x="167"
                y="151"
                textAnchor="middle"
                className="fill-current text-[9px] font-mono-tabular alf-text-muted"
              >
                100%
              </text>
            </svg>

            {/* Center Tabular Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-5 text-center">
              <span
                className="text-[28px] font-extrabold font-mono-tabular leading-none"
                style={{ color: gaugeColor }}
              >
                <AnimatedCounter value={rawPct} decimals={1} formatter={(v) => `${v.toFixed(1)}%`} />
              </span>
              <span className="mt-1.5 text-[11px] font-semibold alf-text-muted">
                {lang === 'om' ? 'Galma Irraa' : 'of Monthly Target'}
              </span>
              {isOnPace !== null && (
                <span
                  className={`mt-1 text-[10px] font-mono-tabular font-semibold ${
                    isOnPace
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {isOnPace
                    ? lang === 'om'
                      ? `Saffisa gaarii (${pacePct}%)`
                      : `Ahead of pace (${pacePct}%)`
                    : lang === 'om'
                    ? `Saffisa eegamu: ${pacePct}%`
                    : `Day ${currentEth.day} pace: ${pacePct}%`}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Breakdown Rows */}
        <div className="sm:col-span-7 space-y-2.5 text-xs">
          <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/25 px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 alf-text-secondary font-medium min-w-0">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{trackedLabel}</span>
            </span>
            <span className="font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <AnimatedCounter value={trackedETB} formatter={(v) => formatMoney(v, currency)} />
            </span>
          </div>

          <div className="alf-surface-muted rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 alf-text-secondary font-medium min-w-0">
              <Target className="w-3.5 h-3.5 alf-text-gold shrink-0" />
              <span className="truncate">
                {lang === 'om' ? "Galma Ji'aa Giddu-galaa" : 'Center Monthly Target'}
              </span>
            </span>
            <span className="font-bold font-mono-tabular alf-text-primary whitespace-nowrap">
              <AnimatedCounter value={targetETB} formatter={(v) => formatMoney(v, currency)} />
            </span>
          </div>

          <div className="alf-surface rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 alf-text-secondary font-medium min-w-0">
              {isTargetMet ? (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="truncate">
                {isTargetMet
                  ? lang === 'om'
                    ? 'Dabalata Galma Ol'
                    : 'Above Target'
                  : lang === 'om'
                  ? 'Galma Gahuuf Hafe'
                  : 'Remaining to Target'}
              </span>
            </span>
            <span
              className={`font-bold font-mono-tabular whitespace-nowrap ${
                isTargetMet
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {isTargetMet ? (
                <AnimatedCounter
                  value={surplusETB}
                  formatter={(v) => `+${formatMoney(v, currency)}`}
                />
              ) : (
                <AnimatedCounter value={remainingETB} formatter={(v) => formatMoney(v, currency)} />
              )}
            </span>
          </div>

          {/* Mini Pacing & Pending Context Bar */}
          <div className="pt-0.5 space-y-1.5">
            <div className="relative h-2 w-full rounded-full alf-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-700 ease-out"
                style={{
                  width: `${gaugePct}%`,
                  backgroundColor: gaugeColor,
                }}
              />
              {pacePct !== null && scope !== 'ytd_avg' && (
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60 dark:bg-white/75"
                  style={{ left: `${pacePct}%` }}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular alf-text-muted">
              <span>
                {scope === 'ytd_avg'
                  ? lang === 'om'
                    ? `Waliigala Waggaa: ${formatMoney(ytdAverageInfo.ytdCollectedETB, currency)}`
                    : `YTD Total: ${formatMoney(ytdAverageInfo.ytdCollectedETB, currency)}`
                  : pendingETB > 0
                  ? `${lang === 'om' ? 'Eegaa' : 'Pending'}: ${formatMoney(pendingETB, currency)}`
                  : `${monthSummary.paidFullCount}/${monthSummary.rows.length} ${
                      lang === 'om' ? 'kaffalame' : 'paid full'
                    }`}
              </span>
              {targetETB > 0 && (
                <span>
                  {monthSummary.collectionRatePct}% {lang === 'om' ? 'waadaa irraa' : 'of pledged'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
