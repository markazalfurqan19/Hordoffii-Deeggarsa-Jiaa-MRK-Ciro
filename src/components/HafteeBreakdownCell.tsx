import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import { formatETB } from '../types';
import { Language } from '../i18n';
import { ObligationBreakdown, ObligationRemainingReason } from '../utils/financeEngine';

interface HafteeBreakdownCellProps {
  breakdown: ObligationBreakdown;
  periodLabel: string;
  lang: Language;
  className?: string;
  renderTrigger?: (args: { open: boolean; toggle: () => void }) => React.ReactNode;
}

function getReasonExplanation(
  reason: ObligationRemainingReason,
  breakdown: ObligationBreakdown,
  lang: Language
): string {
  if (lang === 'om') {
    switch (reason) {
      case 'no_plan_expected':
        return breakdown.paidETB > 0
          ? 'Karoora ji’aa 0 ETB waan ta’eef (miseensi dhaabbataa ykn waadaan hin jiru), kaffaltiin galmaa’e jiraatus Hafteen 0 ETB dha.'
          : 'Karoora ji’aa 0 ETB waan ta’eef (miseensi dhaabbataa ykn waadaan hin jiru), Hafteen 0 ETB dha.';
      case 'paid_in_full':
        return 'Raawwiin mirkanaa’e guutummaatti Karoora waan uwwiseef, Hafteen 0 ETB ta’eera.';
      case 'overpaid':
        return `Raawwiin mirkanaa’e Karoora irra ${formatETB(breakdown.overpaidETB)} dabalataan kaffalameera, kanaaf Hafteen 0 ETB dha.`;
      case 'covered_by_pending':
        return `Kaffaltiin mirkaneessa eegaa jiru (${formatETB(breakdown.pendingETB)}) yeroo mirkanaa’u Hafteen gara 0 ETB bu’a; hanga mirkanaa’utti garuu Hafteen ${formatETB(breakdown.remainingETB)} ta’ee mul’ata.`;
      case 'partially_paid_with_pending':
        return `Kaffaltiin mirkanaa’e gartokkee uwwiseera; kaffaltiin mirkaneessa eegaa jiru (${formatETB(breakdown.pendingETB)}) hanga mirkanaa’utti Haftee hin hir’isu.`;
      case 'partially_paid':
        return `Karoora irraa ${formatETB(breakdown.paidETB)} qofti waan mirkanaa’eef, Hafteen ${formatETB(breakdown.remainingETB)} hafeera.`;
      case 'pending_only':
        return `Kaffaltiin ${formatETB(breakdown.pendingETB)} mirkaneessa eegaa jira; hanga mirkanaa’utti Raawwiin 0 ETB waan ta’eef Hafteen ${formatETB(breakdown.remainingETB)} dha.`;
      case 'overdue_unpaid':
        return 'Yeroon kaffaltii ji’a kanaa darbee jira, raawwiin mirkanaa’e waan hin jirreef Hafteen guutummaatti hafeera.';
      case 'unpaid':
      default:
        return 'Raawwiin mirkanaa’e ammaaf waan hin galmoofneef, Hafteen Karoora waliin walqixa.';
    }
  }

  switch (reason) {
    case 'no_plan_expected':
      return breakdown.paidETB > 0
        ? 'Expected (Karoora) is 0 ETB for this period (inactive or no active pledge), so Remaining (Haftee) stays 0 ETB even with recorded payments.'
        : 'Expected (Karoora) is 0 ETB for this period (inactive or no active pledge), so Remaining (Haftee) is 0 ETB.';
    case 'paid_in_full':
      return 'Verified payments fully cover Expected (Karoora), so Remaining (Haftee) is 0 ETB.';
    case 'overpaid':
      return `Verified payments exceed Expected (Karoora) by ${formatETB(breakdown.overpaidETB)}, so Remaining (Haftee) is 0 ETB.`;
    case 'covered_by_pending':
      return `Pending verification (${formatETB(breakdown.pendingETB)}) covers the remaining balance, but Haftee only deducts verified payments until approved.`;
    case 'partially_paid_with_pending':
      return `Verified payments cover part of Karoora. Pending payments (${formatETB(breakdown.pendingETB)}) do not reduce Haftee until verified.`;
    case 'partially_paid':
      return `Only ${formatETB(breakdown.paidETB)} is verified against ${formatETB(breakdown.expectedETB)}, leaving ${formatETB(breakdown.remainingETB)}.`;
    case 'pending_only':
      return `${formatETB(breakdown.pendingETB)} is awaiting verification. Until verified, Paid (Raawwii) is 0 ETB and Haftee remains ${formatETB(breakdown.remainingETB)}.`;
    case 'overdue_unpaid':
      return 'This period has passed with no verified payments recorded, leaving the full Karoora outstanding.';
    case 'unpaid':
    default:
      return 'No verified payments have been recorded yet for this period, so Haftee equals Expected (Karoora).';
  }
}

export const HafteeBreakdownCell: React.FC<HafteeBreakdownCellProps> = ({
  breakdown,
  periodLabel,
  lang,
  className = '',
  renderTrigger,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = 310;
    const estimatedHeight = 260;
    const margin = 12;

    let left = rect.right - popoverWidth;
    if (left < margin) {
      left = Math.min(rect.left, window.innerWidth - popoverWidth - margin);
    }
    if (left + popoverWidth > window.innerWidth - margin) {
      left = window.innerWidth - popoverWidth - margin;
    }

    let top = rect.bottom + 6;
    if (top + estimatedHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - estimatedHeight - 6);
    }

    setCoords({ top, left: Math.max(margin, left) });
  };

  const toggle = () => {
    if (!open) {
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleScrollOrResize = () => {
      updatePosition();
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const explanation = getReasonExplanation(breakdown.reason, breakdown, lang);

  return (
    <div ref={triggerRef} className="inline-block">
      {renderTrigger ? (
        renderTrigger({ open, toggle })
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggle();
          }}
          aria-expanded={open}
          title={
            lang === 'om'
              ? 'Ibsa Haftee ilaaluuf cuqaasi'
              : 'Click to view Expected, Paid & Pending breakdown'
          }
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-tabular font-bold transition-colors hover:bg-slate-100 dark:hover:bg-[#1E293B] focus:outline-none focus:ring-2 focus:ring-[#203B5B] ${className}`}
        >
          <span className="underline decoration-dotted underline-offset-4">
            {formatETB(breakdown.remainingETB)}
          </span>
          <HelpCircle className="w-3 h-3 opacity-60 shrink-0" />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={periodLabel}
            onClick={(e) => e.stopPropagation()}
            style={{ top: `${coords.top}px`, left: `${coords.left}px`, width: '310px' }}
            className="fixed z-[90] rounded-xl border border-slate-200 dark:border-[#2A3B55] bg-white dark:bg-[#0F172A] shadow-xl p-3.5 text-left text-xs text-slate-800 dark:text-slate-100"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-[#1E293B]">
              <div className="font-bold text-[#14243A] dark:text-[#E7D5AC] truncate">
                {lang === 'om' ? 'Ibsa Haftee' : 'Haftee Breakdown'} · {periodLabel}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={lang === 'om' ? 'Cufi' : 'Close'}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E293B]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-2.5 space-y-1.5 font-mono-tabular">
              <div className="flex items-center justify-between gap-3">
                <span className="font-sans text-slate-500 dark:text-slate-400">
                  {lang === 'om' ? 'Karoora (Expected)' : 'Expected (Karoora)'}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {formatETB(breakdown.expectedETB)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-sans text-slate-500 dark:text-slate-400">
                  {lang === 'om' ? 'Raawwii Mirkanaa’e (Paid)' : 'Verified Paid (Raawwii)'}
                </span>
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  − {formatETB(breakdown.paidETB)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-sans text-slate-500 dark:text-slate-400">
                  {lang === 'om' ? 'Mirkaneessa Eega (Pending)' : 'Pending Verification'}
                </span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {formatETB(breakdown.pendingETB)}
                </span>
              </div>

              <div className="pt-1.5 mt-1.5 border-t border-slate-100 dark:border-[#1E293B] flex items-center justify-between gap-3">
                <span className="font-sans font-bold text-slate-900 dark:text-white">
                  {lang === 'om' ? 'Haftee = Karoora − Raawwii' : 'Remaining (Haftee)'}
                </span>
                <span
                  className={`font-bold ${
                    breakdown.remainingETB === 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {formatETB(breakdown.remainingETB)}
                </span>
              </div>

              {breakdown.pendingETB > 0 && (
                <div className="flex items-center justify-between gap-3 text-[11px] text-amber-700 dark:text-amber-300">
                  <span className="font-sans">
                    {lang === 'om' ? 'Yoo pending mirkanaa’e:' : 'If pending verified:'}
                  </span>
                  <span className="font-semibold">
                    {formatETB(breakdown.projectedRemainingAfterPendingETB)}
                  </span>
                </div>
              )}

              {breakdown.overpaidETB > 0 && (
                <div className="flex items-center justify-between gap-3 text-[11px] text-emerald-700 dark:text-emerald-400">
                  <span className="font-sans">
                    {lang === 'om' ? 'Kaffaltii dabalataa:' : 'Paid above expected:'}
                  </span>
                  <span className="font-semibold">+{formatETB(breakdown.overpaidETB)}</span>
                </div>
              )}
            </div>

            <div className="mt-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-[#1E293B] p-2.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {explanation}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
