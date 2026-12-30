import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, MessageCircle, Send, ShieldCheck, X } from 'lucide-react';
import {
  Member,
  MemberCategory,
  MemberGender,
  MemberStatus,
  SCHEMA_LIMITS,
  UserAccountType,
  formatETB,
} from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { findDuplicateMember } from '../utils/financeEngine';
import { EthiopianDateInput } from './EthiopianDateInput';
import {
  SocialRegistrationChannel,
  buildTelegramAccountLink,
  buildWhatsAppAccountLink,
  detectAutomaticTelegramIdentity,
  detectSocialRegistrationChannel,
  formatTelegramAccountValue,
  formatWhatsAppAccountValue,
  loadOperatorSocialContact,
  parseWhatsAppQueryIdentity,
  saveOperatorSocialContact,
} from '../utils/telegramAuth';

export interface MemberSaveReceipt {
  referenceCode?: string;
  submittedAt?: string;
  summary?: {
    fullName: string;
    phoneNumber: string;
    monthlyPledgeETB: number;
    status: MemberStatus;
  };
}

interface MemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    data: Omit<Member, 'id' | 'halqa' | 'createdBy' | 'createdByEmail' | 'createdAt' | 'updatedAt'>,
    options?: { isAutoCode?: boolean }
  ) => Promise<void | MemberSaveReceipt>;
  editingMember: Member | null;
  existingMembers?: Member[];
  suggestedCode: string;
  canEditMemberId?: boolean;
  defaultFullName?: string;
  defaultAccountType?: UserAccountType;
  defaultOrganizationName?: string;
  defaultAccountEmail?: string;
  defaultTelegramUsername?: string;
  defaultWhatsappPhone?: string;
  initialDefaults?: { monthlyPledgeETB?: number; category?: MemberCategory } | null;
  isFullPageRegistration?: boolean;
  isGuestMode?: boolean;
  isPublicIntakeMode?: boolean;
  isReadOnlyUser?: boolean;
  operatorUid?: string | null;
  onRememberOperatorSocial?: (contact: { telegramUsername?: string; whatsappPhone?: string }) => void;
  lang: Language;
}

export const MemberModal: React.FC<MemberModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingMember,
  existingMembers = [],
  suggestedCode,
  canEditMemberId = false,
  defaultFullName = '',
  defaultAccountType,
  defaultOrganizationName = '',
  defaultAccountEmail = '',
  defaultTelegramUsername = '',
  defaultWhatsappPhone = '',
  initialDefaults = null,
  isFullPageRegistration = false,
  isGuestMode = false,
  isPublicIntakeMode = false,
  isReadOnlyUser = false,
  operatorUid = null,
  onRememberOperatorSocial,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const effectivePublicIntake = Boolean(!editingMember && (isPublicIntakeMode || isGuestMode));
  const isStaffRegistration = Boolean(!editingMember && canEditMemberId && !effectivePublicIntake);
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [gender, setGender] = useState<MemberGender>('unspecified');
  const [email, setEmail] = useState('');
  const [memberAccountEmail, setMemberAccountEmail] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [memberId, setMemberId] = useState('');
  const [hasEditedCode, setHasEditedCode] = useState(false);
  const [monthlyPledgeETB, setMonthlyPledgeETB] = useState('500');
  const [status, setStatus] = useState<MemberStatus>('monthly');
  const [category, setCategory] = useState<MemberCategory>('student');
  const [city, setCity] = useState('');
  const [kebele, setKebele] = useState('');
  const [registrationDate, setRegistrationDate] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<MemberSaveReceipt | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [socialChannel, setSocialChannel] = useState<SocialRegistrationChannel | null>(null);
  const [detectedSocialTg, setDetectedSocialTg] = useState('');
  const [detectedSocialWa, setDetectedSocialWa] = useState('');
  const [socialPromptChoice, setSocialPromptChoice] = useState<'pending' | 'granted' | 'declined'>('pending');
  const [promptTgInput, setPromptTgInput] = useState('');
  const [promptWaInput, setPromptWaInput] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (editingMember) {
        setFullName(editingMember.fullName);
        setPhoneNumber(editingMember.phoneNumber);
        setGender(editingMember.gender || 'unspecified');
        setEmail(editingMember.email || '');
        setMemberAccountEmail(editingMember.memberAccountEmail || '');
        setTelegramUsername(editingMember.telegramUsername || '');
        setWhatsappPhone(editingMember.whatsappPhone || '');
        setMemberId(editingMember.memberId);
        setHasEditedCode(false);
        setMonthlyPledgeETB(String(editingMember.monthlyPledgeETB));
        setStatus(editingMember.status);
        setCategory(editingMember.category || 'other');
        setCity(editingMember.city || '');
        setKebele(editingMember.kebele || '');
        setRegistrationDate(
          (editingMember.registrationDate || editingMember.createdAt || '').slice(0, 10) ||
            new Date().toISOString().slice(0, 10)
        );
        setNotes(editingMember.notes || '');
        setSocialChannel(null);
        setDetectedSocialTg('');
        setDetectedSocialWa('');
        setSocialPromptChoice('pending');
        setPromptTgInput('');
        setPromptWaInput('');
      } else {
        const isSelfOnboarding = !canEditMemberId || effectivePublicIntake;
        const cleanOrgOrName = (defaultOrganizationName || defaultFullName || '').trim();
        const isRealEmail =
          Boolean(defaultAccountEmail) &&
          !defaultAccountEmail.toLowerCase().endsWith('@users.alfurqaan.local');

        const liveChannel = detectSocialRegistrationChannel();
        const detectedTgObj = detectAutomaticTelegramIdentity();
        const detectedWaObj =
          typeof window !== 'undefined' ? parseWhatsAppQueryIdentity(window.location.search) : null;
        const rememberedOperator = loadOperatorSocialContact(operatorUid);

        const resolvedAdminTg = formatTelegramAccountValue(
          defaultTelegramUsername || rememberedOperator.telegram || detectedTgObj?.displayHandle || ''
        );
        const resolvedAdminWa = formatWhatsAppAccountValue(
          defaultWhatsappPhone || rememberedOperator.whatsapp || detectedWaObj?.accountLink || ''
        );

        const candidateSelfTg = formatTelegramAccountValue(
          defaultTelegramUsername || detectedTgObj?.displayHandle || ''
        );
        const candidateSelfWa = formatWhatsAppAccountValue(
          defaultWhatsappPhone || detectedWaObj?.accountLink || ''
        );

        setFullName(isSelfOnboarding ? cleanOrgOrName : '');
        setPhoneNumber(isSelfOnboarding && defaultWhatsappPhone ? defaultWhatsappPhone : '');
        setGender('unspecified');
        setEmail(isSelfOnboarding && isRealEmail ? defaultAccountEmail.toLowerCase() : '');
        setMemberAccountEmail(
          isSelfOnboarding && isRealEmail ? defaultAccountEmail.toLowerCase() : ''
        );

        if (isStaffRegistration) {
          // Admin / Staff registering a member: auto-fill with the registrar's own Telegram/WhatsApp link
          setTelegramUsername(resolvedAdminTg);
          setWhatsappPhone(resolvedAdminWa);
          setSocialChannel(liveChannel);
          setDetectedSocialTg('');
          setDetectedSocialWa('');
          setSocialPromptChoice('pending');
          setPromptTgInput('');
          setPromptWaInput('');
        } else {
          // Self-registration: ask permission before auto-filling Telegram/WhatsApp account username or link
          setTelegramUsername('');
          setWhatsappPhone('');
          setSocialChannel(liveChannel);
          setDetectedSocialTg(candidateSelfTg);
          setDetectedSocialWa(candidateSelfWa);
          setPromptTgInput(candidateSelfTg);
          setPromptWaInput(candidateSelfWa);
          setSocialPromptChoice('pending');
        }

        setMemberId(suggestedCode);
        setHasEditedCode(false);
        setMonthlyPledgeETB(
          String(
            initialDefaults?.monthlyPledgeETB && initialDefaults.monthlyPledgeETB > 0
              ? initialDefaults.monthlyPledgeETB
              : 500
          )
        );
        setStatus('monthly');
        setCategory(
          initialDefaults?.category ||
            (isSelfOnboarding && defaultAccountType === 'organization' ? 'ngo' : 'student')
        );
        setCity('');
        setKebele('');
        setRegistrationDate(new Date().toISOString().slice(0, 10));
        setNotes('');
      }
      setError(null);
      setReceipt(null);
      setCopiedRef(false);
    }
  }, [
    isOpen,
    editingMember,
    suggestedCode,
    canEditMemberId,
    effectivePublicIntake,
    isStaffRegistration,
    operatorUid,
    defaultFullName,
    defaultAccountType,
    defaultOrganizationName,
    defaultAccountEmail,
    defaultTelegramUsername,
    defaultWhatsappPhone,
    initialDefaults,
  ]);

  useEffect(() => {
    if (isOpen && !editingMember && (!canEditMemberId || !hasEditedCode)) {
      setMemberId(suggestedCode);
    }
  }, [isOpen, editingMember, canEditMemberId, hasEditedCode, suggestedCode]);

  if (!isOpen) return null;

  const handleCopyRef = async (refCode: string) => {
    try {
      await navigator.clipboard.writeText(refCode);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2500);
    } catch {
      // Fallback ignored
    }
  };

  const handleRegisterAnother = () => {
    setFullName('');
    setPhoneNumber('');
    setGender('unspecified');
    setEmail('');
    setMemberAccountEmail('');
    if (isStaffRegistration) {
      const remembered = loadOperatorSocialContact(operatorUid);
      setTelegramUsername(formatTelegramAccountValue(defaultTelegramUsername || remembered.telegram));
      setWhatsappPhone(formatWhatsAppAccountValue(defaultWhatsappPhone || remembered.whatsapp));
    } else {
      setTelegramUsername('');
      setWhatsappPhone('');
      setSocialPromptChoice('pending');
      setPromptTgInput(detectedSocialTg);
      setPromptWaInput(detectedSocialWa);
    }
    setCity('');
    setKebele('');
    setNotes('');
    setMonthlyPledgeETB(
      String(
        initialDefaults?.monthlyPledgeETB && initialDefaults.monthlyPledgeETB > 0
          ? initialDefaults.monthlyPledgeETB
          : 500
      )
    );
    setStatus('monthly');
    setCategory(initialDefaults?.category || 'student');
    setRegistrationDate(new Date().toISOString().slice(0, 10));
    setError(null);
    setReceipt(null);
    setCopiedRef(false);
  };

  const handleGrantSocialPermission = () => {
    const chosenTg = formatTelegramAccountValue(detectedSocialTg || promptTgInput);
    const chosenWa = formatWhatsAppAccountValue(detectedSocialWa || promptWaInput);
    if (chosenTg) setTelegramUsername(chosenTg);
    if (chosenWa) setWhatsappPhone(chosenWa);
    if (chosenTg || chosenWa) {
      setSocialPromptChoice('granted');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim().slice(0, SCHEMA_LIMITS.MEMBER_FULL_NAME);
    const cleanPhone = phoneNumber.trim().slice(0, SCHEMA_LIMITS.MEMBER_PHONE);
    const cleanCode = memberId.trim().slice(0, SCHEMA_LIMITS.MEMBER_CODE);
    const pledge = Number(monthlyPledgeETB);

    if (effectivePublicIntake) {
      if (cleanName.length < 2) {
        setError(
          lang === 'om'
            ? 'Maqaan guutuun yoo xiqqaate qubee 2 qabaachuu qaba.'
            : 'Full name must be at least 2 characters.'
        );
        return;
      }
      if (cleanPhone.length < 6) {
        setError(
          lang === 'om'
            ? 'Lakkoofsi bilbilaa yoo xiqqaate lakkoofsa 6 qabaachuu qaba.'
            : 'Phone number must be at least 6 characters.'
        );
        return;
      }
    } else if (!cleanName || !cleanPhone || !cleanCode) {
      setError(
        lang === 'om'
          ? 'Maqaa, bilbila fi koodiin miseensaa barbaachisaadha.'
          : 'Name, phone, and member code are required.'
      );
      return;
    }

    if (isReadOnlyUser && !effectivePublicIntake) {
      setError(
        lang === 'om'
          ? 'Aangoon keessan (Auditor) dubbisuu qofa; miseensa haaraa galmeessuu hin danda’u.'
          : 'Your Auditor role is read-only and cannot register new members.'
      );
      return;
    }

    if (Number.isNaN(pledge) || pledge < 0) {
      setError(lang === 'om' ? 'Hangi waadaa sirrii miti.' : 'Invalid monthly pledge amount.');
      return;
    }

    if (!effectivePublicIntake && existingMembers.length > 0) {
      const dup = findDuplicateMember(
        existingMembers,
        cleanPhone,
        cleanCode,
        editingMember?.id
      );
      if (dup) {
        setError(
          dup.reason === 'memberId'
            ? lang === 'om'
              ? `Koodiin miseensaa "${cleanCode}" duraanuu galmaa’eera (${dup.existing.fullName}).`
              : `Member ID "${cleanCode}" is already registered to ${dup.existing.fullName}.`
            : lang === 'om'
            ? `Lakkoofsi bilbilaa "${cleanPhone}" duraanuu galmaa’eera (${dup.existing.fullName}).`
            : `Phone number "${cleanPhone}" is already registered to ${dup.existing.fullName}.`
        );
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    const isAutoCode = !editingMember && (!canEditMemberId || !hasEditedCode);
    const formattedTelegram = formatTelegramAccountValue(telegramUsername).slice(
      0,
      SCHEMA_LIMITS.MEMBER_TELEGRAM
    );
    const formattedWhatsapp = formatWhatsAppAccountValue(whatsappPhone).slice(
      0,
      SCHEMA_LIMITS.MEMBER_PHONE
    );
    try {
      const result = await onSave(
        {
          fullName: cleanName,
          phoneNumber: cleanPhone,
          // Preserve existing alternate phone on edits without showing the removed field
          altPhoneNumber: editingMember?.altPhoneNumber || '',
          gender,
          email: email.trim().slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
          memberAccountEmail: memberAccountEmail
            .trim()
            .toLowerCase()
            .slice(0, SCHEMA_LIMITS.MEMBER_EMAIL),
          telegramUsername: formattedTelegram,
          whatsappPhone: formattedWhatsapp,
          memberId: effectivePublicIntake ? cleanCode || 'PENDING' : cleanCode,
          monthlyPledgeETB: pledge,
          status,
          category,
          city: city.trim().slice(0, SCHEMA_LIMITS.MEMBER_CITY),
          kebele: kebele.trim().slice(0, SCHEMA_LIMITS.MEMBER_KEBELE),
          registrationDate: (registrationDate || new Date().toISOString().slice(0, 10)).slice(0, 64),
          notes: notes.trim().slice(0, SCHEMA_LIMITS.MEMBER_NOTES),
        },
        { isAutoCode }
      );
      if (isStaffRegistration && (formattedTelegram || formattedWhatsapp)) {
        saveOperatorSocialContact(operatorUid, {
          telegram: formattedTelegram || undefined,
          whatsapp: formattedWhatsapp || undefined,
        });
        onRememberOperatorSocial?.({
          telegramUsername: formattedTelegram || undefined,
          whatsappPhone: formattedWhatsapp || undefined,
        });
      }
      if (effectivePublicIntake) {
        if (result && result.referenceCode) {
          setReceipt(result);
        }
      } else {
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'om'
          ? 'Erguun hin milkoofne. Interneetii keessan mirkaneessatii irra deebi’aa yaalaa.'
          : 'Submission failed. Please check your internet connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={
        isFullPageRegistration
          ? 'fixed inset-0 z-50 alf-canvas overflow-y-auto flex flex-col items-center justify-start sm:justify-center p-4 sm:p-6'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs'
      }
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden my-auto">
        <div className="alf-geometric-banner px-6 py-4 border-b border-[#C6A15B]/40 flex flex-col gap-3 text-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan Logo"
                className="w-10 h-10 rounded-full object-cover border-2 border-[#C6A15B]/70 bg-white shrink-0"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#E7D5AC] truncate">
                  {t.appName}
                </div>
                <h2 className="text-base sm:text-lg font-bold text-white truncate">
                  {editingMember ? t.actions.edit : t.actions.addMember}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              title={isFullPageRegistration ? (lang === 'om' ? 'Cufi' : 'Close') : undefined}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {receipt ? (
          <div className="p-6 sm:p-8 space-y-5 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/60 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'om' ? 'Galmeen Keessan Ergameera!' : 'Registration Submitted!'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                {lang === 'om'
                  ? 'Odeeffannoon keessan nageenyaan gara Al-Furqaan Firestore ergameera. Bulchiinsi erga mirkaneesseen booda Koodiin Miseensaa (ALF-M-XXX) isiniif kennama.'
                  : 'Your details have been saved securely to Al-Furqaan Firestore. Staff will review and assign your official Member ID (ALF-M-XXX).'}
              </p>
            </div>

            {receipt.referenceCode && (
              <div className="mx-auto max-w-sm rounded-xl border border-[#C6A15B]/60 bg-[#C6A15B]/10 dark:bg-[#203B5B]/40 p-4 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  {lang === 'om' ? 'Lakkoofsa Eenyummaa Galmee' : 'Reference Code'}
                </div>
                <div className="flex items-center justify-center gap-2">
                  <span className="text-base sm:text-lg font-bold font-mono-tabular text-[#14243A] dark:text-[#E7D5AC] tracking-wider">
                    {receipt.referenceCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyRef(receipt.referenceCode || '')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C6A15B]/60 bg-white dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    {copiedRef ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{lang === 'om' ? 'Waraabame' : 'Copied'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{lang === 'om' ? 'Waraabi' : 'Copy'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {receipt.summary && (
              <div className="mx-auto max-w-md rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-4 grid grid-cols-2 gap-3 text-left text-xs">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.labels.fullName}
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-white truncate">
                    {receipt.summary.fullName}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.labels.phone}
                  </div>
                  <div className="font-semibold font-mono-tabular text-slate-900 dark:text-white truncate">
                    {receipt.summary.phoneNumber}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'om' ? "Waadaa Ji'aa" : 'Monthly Pledge'}
                  </div>
                  <div className="font-bold font-mono-tabular text-emerald-700 dark:text-emerald-400">
                    {formatETB(receipt.summary.monthlyPledgeETB)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.labels.memberStatusLabel}
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {t.status[receipt.summary.status] || receipt.summary.status}
                  </div>
                </div>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleRegisterAnother}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
              >
                {lang === 'om' ? 'Miseensa Biraa Galmeessi' : 'Register Another'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-lg bg-[#203B5B] hover:bg-[#14243A] dark:bg-[#294A70] text-xs font-semibold text-white cursor-pointer"
              >
                {lang === 'om' ? 'Cufi' : 'Close'}
              </button>
            </div>
          </div>
        ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className={`p-6 space-y-4 overflow-y-auto ${
            isFullPageRegistration ? 'max-h-none' : 'max-h-[82vh]'
          }`}
        >
          {effectivePublicIntake && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-medium">
              {lang === 'om'
                ? 'Unka armaan gadii guutaa — namni kamuu osoo hin seenin (login malee) kallattumaan gara Al-Furqaan Firestore erguu danda’a. Bulchiinsi erga mirkaneesseen booda Koodiin Miseensaa (ALF-M-XXX) isiniif kennama.'
                : 'Fill out the form below — anyone can submit directly to Al-Furqaan Firestore with no sign-in required. Staff will review and assign your official Member ID (ALF-M-XXX).'}
            </div>
          )}
          {!editingMember && !canEditMemberId && defaultAccountType === 'organization' && (
            <div className="rounded-lg border border-[#C6A15B]/50 bg-[#C6A15B]/10 dark:bg-[#203B5B]/40 px-3.5 py-2 text-xs text-[#14243A] dark:text-[#E7D5AC] font-medium">
              {lang === 'om'
                ? `Galmee Akkaawuntii Dhaabbataa${defaultOrganizationName ? `: ${defaultOrganizationName}` : ''}`
                : `Organization Account Registration${defaultOrganizationName ? `: ${defaultOrganizationName}` : ''}`}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.fullName} *
              </label>
              <input
                type="text"
                required
                minLength={effectivePublicIntake ? 2 : undefined}
                maxLength={SCHEMA_LIMITS.MEMBER_FULL_NAME}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Abdurahmaan Ahmad..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.memberCode}{!effectivePublicIntake ? ' *' : ''}
              </label>
              <input
                type="text"
                required={!effectivePublicIntake}
                disabled={effectivePublicIntake || !canEditMemberId}
                maxLength={SCHEMA_LIMITS.MEMBER_CODE}
                value={
                  effectivePublicIntake
                    ? lang === 'om'
                      ? 'Mirkaneessa irratti kennama'
                      : 'Auto-assigned on approval'
                    : memberId
                }
                onChange={(e) => {
                  setHasEditedCode(true);
                  setMemberId(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white disabled:opacity-75 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
              {effectivePublicIntake ? (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'om'
                    ? 'Koodiin miseensaa (ALF-M-XXX) yeroo bulchiinsi mirkaneessu ofumaan kennama.'
                    : 'Your official Member ID (ALF-M-XXX) is assigned after staff approval.'}
                </p>
              ) : (
                !canEditMemberId && !editingMember && (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {t.labels.autoAssignedCodeHint}
                  </p>
                )
              )}
              {editingMember && canEditMemberId && memberId.trim() !== editingMember.memberId && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {lang === 'om'
                    ? 'Koodiin kaffaltii fi waadaa walqabatanis ofumaan ni haaromfamu.'
                    : 'Linked payments, pledges, and obligations will also update.'}
                </p>
              )}
            </div>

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

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.phone} *
              </label>
              <input
                type="tel"
                required
                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+251 9..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'om'
                  ? "Waadaa Ji'aa (ETB) 100, 200, 500..."
                  : 'Monthly Pledge (ETB) 100, 200, 500...'}
              </label>
              <input
                type="number"
                required
                min={0}
                step="any"
                placeholder="100, 200, 500..."
                value={monthlyPledgeETB}
                onChange={(e) => setMonthlyPledgeETB(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.memberStatusLabel} *
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MemberStatus)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              >
                <option value="monthly">{t.status.monthly}</option>
                <option value="semi_annual">{t.status.semi_annual}</option>
                <option value="annual">{t.status.annual}</option>
                <option value="inactive">{t.status.inactive}</option>
                <option value="suspended">{t.status.suspended}</option>
                {status === 'active' && <option value="active">{t.status.active}</option>}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.category} *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemberCategory)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              >
                <option value="student">{t.memberCategories.student}</option>
                <option value="teacher">{t.memberCategories.teacher}</option>
                <option value="supporter">{t.memberCategories.supporter}</option>
                <option value="merchant">{t.memberCategories.merchant}</option>
                <option value="gov_employee">{t.memberCategories.gov_employee}</option>
                <option value="self_employed">{t.memberCategories.self_employed}</option>
                <option value="ngo">{t.memberCategories.ngo}</option>
                <option value="other">{t.memberCategories.other}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.gender}
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value as MemberGender)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              >
                <option value="unspecified">—</option>
                <option value="male">{lang === 'om' ? 'Dhiira' : 'Male'}</option>
                <option value="female">{lang === 'om' ? 'Dubartii' : 'Female'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.city}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_CITY}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Chiro / Baha Oromiyaa..."
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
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
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.email}
              </label>
              <input
                type="email"
                maxLength={SCHEMA_LIMITS.MEMBER_EMAIL}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="member@example.com"
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.memberAccountEmail}
              </label>
              <input
                type="email"
                maxLength={SCHEMA_LIMITS.MEMBER_EMAIL}
                value={memberAccountEmail}
                onChange={(e) => setMemberAccountEmail(e.target.value)}
                placeholder="google-account@gmail.com"
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            {!editingMember && !isStaffRegistration && socialPromptChoice === 'pending' && (
              <div className="sm:col-span-2 rounded-xl border border-sky-300/80 dark:border-sky-800/70 bg-sky-50/90 dark:bg-sky-950/30 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-sky-600/15 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                    {socialChannel === 'whatsapp' ? (
                      <MessageCircle className="w-4 h-4" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {lang === 'om'
                        ? socialChannel === 'whatsapp'
                          ? 'Hayyama: Akkaawuntii WhatsApp Keessan Ofumaan Dabaluu?'
                          : socialChannel === 'telegram'
                          ? 'Hayyama: Akkaawuntii Telegram Keessan Ofumaan Dabaluu?'
                          : 'Hayyama: Telegram / WhatsApp Keessan Ofumaan Dabaluu?'
                        : socialChannel === 'whatsapp'
                        ? 'Permission: Add Your WhatsApp Account Automatically?'
                        : socialChannel === 'telegram'
                        ? 'Permission: Add Your Telegram Account Automatically?'
                        : 'Permission: Add Your Telegram / WhatsApp Account?'}
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {detectedSocialTg || detectedSocialWa
                        ? lang === 'om'
                          ? 'Liinkii ittiin seentan irraa akkaawuntiin keessan argameera. Eeyyama keessaniin unka Galmee Miseensa Haaraa irratti ofumaan haa guutamuu?'
                          : 'We detected your account from the link you opened. With your permission, add it automatically to New Member Registration?'
                        : lang === 'om'
                        ? 'Telegram ykn WhatsApp keessaniin yoo seentan, maqaa fayyadamaa (@username) ykn liinkii akkaawuntii keessanii eeyyama keessaniin galmee irratti ofumaan dabaluu dandeenya.'
                        : 'If you opened this link via Telegram or WhatsApp, grant permission to add your username or account link automatically to this registration.'}
                    </p>
                  </div>
                </div>

                {detectedSocialTg || detectedSocialWa ? (
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {detectedSocialTg && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-sky-300/70 dark:border-sky-700/60 bg-white dark:bg-[#0B1120] px-2 py-1 font-semibold text-sky-800 dark:text-sky-200">
                        <Send className="w-3 h-3" />
                        <span>{detectedSocialTg}</span>
                      </span>
                    )}
                    {detectedSocialWa && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300/70 dark:border-emerald-700/60 bg-white dark:bg-[#0B1120] px-2 py-1 font-semibold text-emerald-800 dark:text-emerald-200">
                        <MessageCircle className="w-3 h-3" />
                        <span>{detectedSocialWa}</span>
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={promptTgInput}
                      onChange={(e) => setPromptTgInput(e.target.value)}
                      placeholder={lang === 'om' ? 'Telegram @username ykn t.me/...' : 'Telegram @username or t.me/...'}
                      maxLength={SCHEMA_LIMITS.MEMBER_TELEGRAM}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <input
                      type="text"
                      value={promptWaInput}
                      onChange={(e) => setPromptWaInput(e.target.value)}
                      placeholder={lang === 'om' ? 'WhatsApp +2519... ykn wa.me/...' : 'WhatsApp +2519... or wa.me/...'}
                      maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleGrantSocialPermission}
                    disabled={!(detectedSocialTg || detectedSocialWa || promptTgInput.trim() || promptWaInput.trim())}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] dark:bg-sky-600 dark:hover:bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'om' ? 'Eeyyami Fi Ofumaan Dabali' : 'Allow & Add Automatically'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSocialPromptChoice('declined')}
                    className="rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
                  >
                    {lang === 'om' ? 'Dhiisi' : 'Skip'}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.labels.telegramUsername}</span>
                {isStaffRegistration ? (
                  <span className="rounded-md border border-[#C6A15B]/60 bg-[#C6A15B]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#14243A] dark:text-[#E7D5AC]">
                    {lang === 'om' ? 'Admin / Galmeessaa' : 'Registrar'}
                  </span>
                ) : socialPromptChoice === 'granted' && Boolean(telegramUsername) ? (
                  <span className="rounded-md border border-emerald-400/50 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    {lang === 'om' ? 'Eeyyamame' : 'Allowed'}
                  </span>
                ) : null}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_TELEGRAM}
                value={telegramUsername}
                onChange={(e) => setTelegramUsername(e.target.value)}
                placeholder="@ahmad_ali / https://t.me/..."
                className={`w-full rounded-lg border px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  isStaffRegistration && Boolean(telegramUsername)
                    ? 'border-[#C6A15B]/70 bg-[#C6A15B]/5 dark:bg-[#203B5B]/25'
                    : socialPromptChoice === 'granted' && Boolean(telegramUsername)
                    ? 'border-sky-400/60 bg-sky-50/70 dark:bg-sky-950/30 font-medium'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              />
              {buildTelegramAccountLink(telegramUsername) && (
                <a
                  href={buildTelegramAccountLink(telegramUsername)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 dark:text-sky-300 hover:underline"
                >
                  <ExternalLink className="w-2.5 h-2.5" />
                  <span>{buildTelegramAccountLink(telegramUsername)}</span>
                </a>
              )}
            </div>

            <div>
              <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.labels.whatsappPhone}</span>
                {isStaffRegistration ? (
                  <span className="rounded-md border border-[#C6A15B]/60 bg-[#C6A15B]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#14243A] dark:text-[#E7D5AC]">
                    {lang === 'om' ? 'Admin / Galmeessaa' : 'Registrar'}
                  </span>
                ) : socialPromptChoice === 'granted' && Boolean(whatsappPhone) ? (
                  <span className="rounded-md border border-emerald-400/50 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    {lang === 'om' ? 'Eeyyamame' : 'Allowed'}
                  </span>
                ) : null}
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.MEMBER_PHONE}
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                placeholder="+2519... / https://wa.me/..."
                className={`w-full rounded-lg border px-3.5 py-2 text-sm font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70] ${
                  isStaffRegistration && Boolean(whatsappPhone)
                    ? 'border-[#C6A15B]/70 bg-[#C6A15B]/5 dark:bg-[#203B5B]/25'
                    : socialPromptChoice === 'granted' && Boolean(whatsappPhone)
                    ? 'border-emerald-400/60 bg-emerald-50/70 dark:bg-emerald-950/30 font-medium'
                    : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120]'
                }`}
              />
              {buildWhatsAppAccountLink(whatsappPhone) && (
                <a
                  href={buildWhatsAppAccountLink(whatsappPhone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                >
                  <ExternalLink className="w-2.5 h-2.5" />
                  <span>{buildWhatsAppAccountLink(whatsappPhone)}</span>
                </a>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {t.labels.memberNotes}
              </label>
              <textarea
                rows={2}
                maxLength={SCHEMA_LIMITS.MEMBER_NOTES}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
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
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-[#203B5B] hover:bg-[#14243A] dark:bg-[#294A70] dark:hover:bg-[#203B5B] text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? '...'
                : effectivePublicIntake
                ? lang === 'om'
                  ? 'Galmee Ergi'
                  : 'Submit Registration'
                : t.actions.save}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
};
