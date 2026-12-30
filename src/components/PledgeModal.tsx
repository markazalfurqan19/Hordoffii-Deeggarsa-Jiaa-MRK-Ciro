import React, { useEffect, useMemo, useState } from 'react';
import { Award, X } from 'lucide-react';
import {
  ETHIOPIAN_MONTHS,
  Member,
  MonthlyPledge,
  PaymentMethod,
  PledgeDurationType,
  SCHEMA_LIMITS,
  getCurrentEthiopianDate,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { EthiopianDateInput } from './EthiopianDateInput';

export interface SavePledgePayload {
  existingPledgeId?: string;
  pledgeReference: string;
  memberId: string;
  memberName: string;
  monthlyAmountETB: number;
  startMonth: string;
  startYear: number;
  effectiveMonth: string;
  effectiveYear: number;
  durationType: PledgeDurationType;
  durationMonths?: number;
  preferredPaymentMethod: PaymentMethod;
  registrationDate: string;
  notes?: string;
  reason?: string;
}

interface PledgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: SavePledgePayload) => Promise<void>;
  members: Member[];
  existingPledges: MonthlyPledge[];
  editingPledge: MonthlyPledge | null;
  preselectedMember: Member | null;
  suggestedPledgeRef: string;
  lang: Language;
}

export const PledgeModal: React.FC<PledgeModalProps> = ({
  isOpen,
  onClose,
  onSave,
  members,
  existingPledges,
  editingPledge,
  preselectedMember,
  suggestedPledgeRef,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const currentEth = getCurrentEthiopianDate();

  const [memberId, setMemberId] = useState('');
  const [pledgeReference, setPledgeReference] = useState('');
  const [monthlyAmountETB, setMonthlyAmountETB] = useState('500');
  const [startMonth, setStartMonth] = useState<string>(currentEth.month);
  const [startYear, setStartYear] = useState<string>(String(currentEth.year));
  const [effectiveMonth, setEffectiveMonth] = useState<string>(currentEth.month);
  const [effectiveYear, setEffectiveYear] = useState<string>(String(currentEth.year));
  const [durationType, setDurationType] = useState<PledgeDurationType>('ongoing');
  const [durationMonths, setDurationMonths] = useState('12');
  const [preferredMethod, setPreferredMethod] = useState<PaymentMethod>('bank_transfer');
  const [registrationDate, setRegistrationDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingPledge) {
      setMemberId(editingPledge.memberId);
      setPledgeReference(editingPledge.pledgeReference);
      setMonthlyAmountETB(String(editingPledge.monthlyAmountETB));
      setStartMonth(editingPledge.startMonth);
      setStartYear(String(editingPledge.startYear));
      setEffectiveMonth(currentEth.month);
      setEffectiveYear(String(currentEth.year));
      setDurationType(editingPledge.durationType);
      setDurationMonths(String(editingPledge.durationMonths || 12));
      setPreferredMethod(editingPledge.preferredPaymentMethod);
      setRegistrationDate(
        (editingPledge.registrationDate || new Date().toISOString()).slice(0, 10)
      );
      setNotes(editingPledge.notes || '');
      setReason('');
    } else {
      const target = preselectedMember || members[0] || null;
      setMemberId(target ? target.memberId : '');
      setPledgeReference(suggestedPledgeRef);
      setMonthlyAmountETB(target ? String(target.monthlyPledgeETB || 500) : '500');
      setStartMonth(currentEth.month);
      setStartYear(String(currentEth.year));
      setEffectiveMonth(currentEth.month);
      setEffectiveYear(String(currentEth.year));
      setDurationType('ongoing');
      setDurationMonths('12');
      setPreferredMethod('bank_transfer');
      setRegistrationDate(new Date().toISOString().slice(0, 10));
      setNotes('');
      setReason('');
    }
    setError(null);
  }, [
    isOpen,
    editingPledge,
    preselectedMember,
    members,
    suggestedPledgeRef,
    currentEth.month,
    currentEth.year,
  ]);

  const duplicateActivePledge = useMemo(() => {
    if (editingPledge || !memberId) return null;
    return (
      existingPledges.find(
        (p) => p.memberId === memberId && p.status === 'active'
      ) || null
    );
  }, [editingPledge, existingPledges, memberId]);

  if (!isOpen) return null;

  const handleMemberSelect = (code: string) => {
    setMemberId(code);
    const found = members.find((m) => m.memberId === code);
    if (found && !editingPledge && found.monthlyPledgeETB > 0) {
      setMonthlyAmountETB(String(found.monthlyPledgeETB));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedMember = members.find((m) => m.memberId === memberId);
    const memberName = (matchedMember?.fullName || editingPledge?.memberName || '').trim();
    const amount = Number(monthlyAmountETB);
    const sYear = Number(startYear);
    const effYear = Number(effectiveYear);
    const dMonths = durationType === 'fixed' ? Number(durationMonths) : undefined;

    if (!memberId || !memberName) {
      setError(lang === 'om' ? 'Maaloo miseensa filadhaa.' : 'Please select a member.');
      return;
    }
    if (!editingPledge && duplicateActivePledge) {
      setError(t.pledges.duplicateWarning);
      return;
    }
    if (!pledgeReference.trim()) {
      setError(
        lang === 'om' ? 'Lakkoofsi waadaa barbaachisaadha.' : 'Pledge reference is required.'
      );
      return;
    }
    if (Number.isNaN(amount) || amount <= 0) {
      setError(
        lang === 'om'
          ? 'Hangi raawwii waadaa ji’aa 0 ol ta’uu qaba.'
          : 'Monthly pledge amount must be greater than 0.'
      );
      return;
    }
    if (
      durationType === 'fixed' &&
      (!dMonths || Number.isNaN(dMonths) || dMonths < 1 || dMonths > 120)
    ) {
      setError(
        lang === 'om'
          ? 'Lakkoofsa ji’ootaa sirrii (1–120) galchaa.'
          : 'Enter a valid fixed duration (1–120 months).'
      );
      return;
    }
    if (editingPledge && !reason.trim()) {
      setError(
        lang === 'om'
          ? 'Maaloo sababa fooyya’iinsa waadaa barreessaa.'
          : 'Please provide a reason for amending this pledge.'
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSave({
        existingPledgeId: editingPledge?.id,
        pledgeReference: pledgeReference.trim().slice(0, SCHEMA_LIMITS.PLEDGE_REF),
        memberId,
        memberName,
        monthlyAmountETB: amount,
        startMonth,
        startYear: Number.isNaN(sYear) ? currentEth.year : sYear,
        effectiveMonth: editingPledge ? effectiveMonth : startMonth,
        effectiveYear: editingPledge
          ? Number.isNaN(effYear)
            ? currentEth.year
            : effYear
          : Number.isNaN(sYear)
          ? currentEth.year
          : sYear,
        durationType,
        durationMonths: dMonths,
        preferredPaymentMethod: preferredMethod,
        registrationDate: registrationDate || new Date().toISOString().slice(0, 10),
        notes: notes.trim().slice(0, SCHEMA_LIMITS.PLEDGE_NOTES),
        reason: reason.trim().slice(0, SCHEMA_LIMITS.PLEDGE_REASON),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pledge');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="alf-geometric-banner px-6 py-4 border-b border-[#C6A15B]/30 flex items-center justify-between text-white">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-[#C6A15B]" />
            <h2 className="text-base font-bold">
              {editingPledge ? t.pledges.amendBtn : t.actions.addPledge}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-6 space-y-4 max-h-[82vh] overflow-y-auto"
        >
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!editingPledge && duplicateActivePledge && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              {t.pledges.duplicateWarning} ({duplicateActivePledge.pledgeReference} ·{' '}
              {duplicateActivePledge.monthlyAmountETB} ETB)
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.fullName} *
              </label>
              {editingPledge ? (
                <input
                  type="text"
                  disabled
                  value={`${editingPledge.memberName} (${editingPledge.memberId})`}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-600 dark:text-slate-400"
                />
              ) : (
                <select
                  required
                  value={memberId}
                  onChange={(e) => handleMemberSelect(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.memberId}>
                      {m.fullName} ({m.memberId})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.pledges.pledgeRef} *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingPledge)}
                maxLength={SCHEMA_LIMITS.PLEDGE_REF}
                value={pledgeReference}
                onChange={(e) => setPledgeReference(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.pledges.monthlyAmount} *
              </label>
              <input
                type="number"
                required
                min={1}
                step="any"
                value={monthlyAmountETB}
                onChange={(e) => setMonthlyAmountETB(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
              />
            </div>

            {editingPledge ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.pledges.effectivePeriod} *
                  </label>
                  <select
                    value={effectiveMonth}
                    onChange={(e) => setEffectiveMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                  >
                    {ETHIOPIAN_MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.labels.ethiopianYear} *
                  </label>
                  <input
                    type="number"
                    min={2010}
                    max={2050}
                    value={effectiveYear}
                    onChange={(e) => setEffectiveYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.pledges.startPeriod} *
                  </label>
                  <select
                    value={startMonth}
                    onChange={(e) => setStartMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                  >
                    {ETHIOPIAN_MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.labels.ethiopianYear} *
                  </label>
                  <input
                    type="number"
                    min={2010}
                    max={2050}
                    value={startYear}
                    onChange={(e) => setStartYear(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.pledges.durationType}
              </label>
              <select
                value={durationType}
                onChange={(e) => setDurationType(e.target.value as PledgeDurationType)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
              >
                <option value="ongoing">{t.pledges.ongoing}</option>
                <option value="fixed">{t.pledges.fixed}</option>
              </select>
            </div>

            {durationType === 'fixed' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.pledges.durationMonths} *
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.pledges.preferredMethod}
                </label>
                <select
                  value={preferredMethod}
                  onChange={(e) => setPreferredMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                >
                  {(['bank_transfer', 'telebirr', 'ebirr', 'cash', 'other'] as PaymentMethod[]).map(
                    (m) => (
                      <option key={m} value={m}>
                        {t.paymentMethods[m]}
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            {durationType === 'fixed' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.pledges.preferredMethod}
                </label>
                <select
                  value={preferredMethod}
                  onChange={(e) => setPreferredMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                >
                  {(['bank_transfer', 'telebirr', 'ebirr', 'cash', 'other'] as PaymentMethod[]).map(
                    (m) => (
                      <option key={m} value={m}>
                        {t.paymentMethods[m]}
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.registrationDate}
              </label>
              <EthiopianDateInput
                value={registrationDate}
                onChange={setRegistrationDate}
                lang={lang}
              />
            </div>

            {editingPledge && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.pledges.reason} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.PLEDGE_REASON}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    lang === 'om'
                      ? 'Fakkeenya: Miseensi waadaa isaa gara 1,000 ETB guddisuu gaafate'
                      : 'e.g., Member requested pledge increase from effective month'
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.notes}
              </label>
              <textarea
                rows={2}
                maxLength={SCHEMA_LIMITS.PLEDGE_NOTES}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#203B5B]"
              />
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-200 dark:border-[#1E293B]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B]"
            >
              {t.actions.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || (!editingPledge && Boolean(duplicateActivePledge))}
              className="px-4 py-2 rounded-lg bg-[#14243A] hover:bg-[#203B5B] dark:bg-emerald-600 dark:hover:bg-emerald-700 text-xs font-semibold text-white disabled:opacity-50"
            >
              {submitting ? '...' : t.actions.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
