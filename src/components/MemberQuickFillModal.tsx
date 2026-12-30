import React, { useEffect, useState } from 'react';
import { AlertTriangle, Sparkles, X } from 'lucide-react';
import {
  Member,
  MemberGender,
  QuickFillMemberUpdate,
  SCHEMA_LIMITS,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { getMissingCriticalMemberFields } from '../utils/financeEngine';

interface MemberQuickFillModalProps {
  member: Member | null;
  canEditAccountEmail?: boolean;
  lang: Language;
  onClose: () => void;
  onSave: (member: Member, updates: QuickFillMemberUpdate) => Promise<void>;
}

export const MemberQuickFillModal: React.FC<MemberQuickFillModalProps> = ({
  member,
  canEditAccountEmail = false,
  lang,
  onClose,
  onSave,
}) => {
  const t = TRANSLATIONS[lang];
  const mr = t.memberReport;

  const [phoneNumber, setPhoneNumber] = useState('');
  const [altPhoneNumber, setAltPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [memberAccountEmail, setMemberAccountEmail] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [city, setCity] = useState('');
  const [kebele, setKebele] = useState('');
  const [halqa, setHalqa] = useState('');
  const [gender, setGender] = useState<MemberGender>('unspecified');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (member) {
      setPhoneNumber(member.phoneNumber || '');
      setAltPhoneNumber(member.altPhoneNumber || '');
      setEmail(member.email || '');
      setMemberAccountEmail(member.memberAccountEmail || '');
      setTelegramUsername(member.telegramUsername || '');
      setWhatsappPhone(member.whatsappPhone || '');
      setCity(member.city || '');
      setKebele(member.kebele || '');
      setHalqa(member.halqa || '');
      setGender(member.gender || 'unspecified');
      setNotes(member.notes || '');
      setError(null);
    }
  }, [member]);

  if (!member) return null;

  const missingInfo = getMissingCriticalMemberFields(member);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = phoneNumber.trim();
    if (!cleanPhone) {
      setError(
        lang === 'om'
          ? 'Lakkoofsi bilbilaa dirqama barbaachisaadha.'
          : 'Primary phone number is required.'
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(member, {
        phoneNumber: cleanPhone,
        altPhoneNumber: altPhoneNumber.trim(),
        email: email.trim(),
        ...(canEditAccountEmail ? { memberAccountEmail: memberAccountEmail.trim() } : {}),
        telegramUsername: telegramUsername.trim(),
        whatsappPhone: whatsappPhone.trim(),
        city: city.trim(),
        kebele: kebele.trim(),
        halqa: halqa.trim(),
        gender,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-fill-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="alf-geometric-banner px-6 py-4 border-b border-[#C6A15B]/30 flex items-center justify-between gap-3 text-white">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#E7D5AC] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>
                {member.memberId} · {member.fullName}
              </span>
            </div>
            <h3 id="quick-fill-title" className="text-base font-bold text-white truncate mt-0.5">
              {mr.quickFillTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.labels.closePanel}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <p className="text-xs text-slate-600 dark:text-slate-400">{mr.quickFillSubtitle}</p>

          {missingInfo.hasMissingCritical && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">{mr.missingDataTitle}: </span>
                <span>
                  {missingInfo.missingFields
                    .map((key) => mr.missingFieldLabels[key])
                    .join(', ')}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Primary Phone */}
            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.labels.phone} *</span>
                {missingInfo.missingPhone && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    {mr.missingLabel}
                  </span>
                )}
              </label>
              <input
                type="tel"
                required
                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+251 9..."
                className={`w-full rounded-lg border px-3 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  missingInfo.missingPhone
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              />
            </div>

            {/* Email */}
            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{mr.email}</span>
                {missingInfo.missingEmail && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    {mr.missingLabel}
                  </span>
                )}
              </label>
              <input
                type="email"
                maxLength={SCHEMA_LIMITS.MEMBER_EMAIL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="member@example.com"
                className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  missingInfo.missingEmail
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              />
            </div>

            {/* City / Address */}
            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.labels.city}</span>
                {missingInfo.missingCity && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    {mr.missingLabel}
                  </span>
                )}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_CITY}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Chiro / Baha Oromiyaa..."
                className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  missingInfo.missingCity
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              />
            </div>

            {/* Gender */}
            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{mr.gender}</span>
                {missingInfo.missingGender && (
                  <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    {mr.missingLabel}
                  </span>
                )}
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as MemberGender)}
                className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  missingInfo.missingGender
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              >
                <option value="unspecified">—</option>
                <option value="male">{mr.genderLabels.male}</option>
                <option value="female">{mr.genderLabels.female}</option>
              </select>
            </div>

            {/* Optional Supplementary Fields */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {mr.altPhone}
              </label>
              <input
                type="tel"
                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                value={altPhoneNumber}
                onChange={(e) => setAltPhoneNumber(e.target.value)}
                placeholder="+251 9..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.kebele}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_KEBELE}
                value={kebele}
                onChange={(e) => setKebele(e.target.value)}
                placeholder="Kebele 01..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {mr.halqa}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_HALQA}
                value={halqa}
                onChange={(e) => setHalqa(e.target.value)}
                placeholder="Halqaa..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            {canEditAccountEmail && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {mr.selfServiceEmail}
                </label>
                <input
                  type="email"
                  maxLength={SCHEMA_LIMITS.MEMBER_EMAIL}
                  value={memberAccountEmail}
                  onChange={(e) => setMemberAccountEmail(e.target.value)}
                  placeholder="google-account@gmail.com"
                  className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.telegramUsername}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_TELEGRAM}
                value={telegramUsername}
                onChange={(e) => setTelegramUsername(e.target.value)}
                placeholder="@ahmad_ali"
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.whatsappPhone}
              </label>
              <input
                type="tel"
                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                placeholder="+251 9..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {mr.notes}
              </label>
              <textarea
                rows={2}
                maxLength={SCHEMA_LIMITS.MEMBER_NOTES}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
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
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#203B5B] hover:bg-[#14243A] dark:bg-[#294A70] dark:hover:bg-[#203B5B] text-xs font-semibold text-white disabled:opacity-60"
            >
              {saving ? '...' : t.actions.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
