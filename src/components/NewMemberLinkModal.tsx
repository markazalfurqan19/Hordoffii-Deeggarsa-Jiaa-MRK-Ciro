import React, { useEffect, useMemo, useState } from 'react';
import {
  Link2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  UserPlus,
  X,
} from 'lucide-react';
import { CenterSetting, MemberCategory } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import {
  buildLinkShareUrls,
  buildMemberRegistrationUrl,
  buildNewMemberRegistrationShareMessage,
  generateRegistrationInviteId,
} from '../utils/registrationLink';
import {
  getConfiguredTelegramBotUsername,
  saveConfiguredTelegramBotUsername,
} from '../utils/telegramAuth';
import { LinkVisualPreviewCard } from './LinkVisualPreviewCard';

interface NewMemberLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  centerSettings: CenterSetting;
  lang: Language;
  onOpenRegistrationForm?: () => void;
}

export const NewMemberLinkModal: React.FC<NewMemberLinkModalProps> = ({
  isOpen,
  onClose,
  centerSettings,
  lang,
  onOpenRegistrationForm,
}) => {
  const t = TRANSLATIONS[lang];
  const sl = t.shareLinks;
  const centerName = centerSettings.centerName || t.centerDefaultName;

  const [inviteId, setInviteId] = useState<string>(() => generateRegistrationInviteId());
  const [defaultPledgeETB, setDefaultPledgeETB] = useState<string>('500');
  const [defaultCategory, setDefaultCategory] = useState<'' | MemberCategory>('');
  const [telegramBotUsername, setTelegramBotUsername] = useState<string>(() =>
    getConfiguredTelegramBotUsername()
  );
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [customMessage, setCustomMessage] = useState<string>('');

  const generatedUrl = useMemo(() => {
    const pledgeNum = Number(defaultPledgeETB);
    return buildMemberRegistrationUrl({
      centerName,
      inviteId,
      defaultPledgeETB: Number.isFinite(pledgeNum) && pledgeNum > 0 ? pledgeNum : undefined,
      defaultCategory: defaultCategory || undefined,
      telegramBotUsername: telegramBotUsername || undefined,
    });
  }, [centerName, inviteId, defaultPledgeETB, defaultCategory, telegramBotUsername]);

  const defaultMessage = useMemo(
    () =>
      buildNewMemberRegistrationShareMessage({
        lang,
        centerName,
        url: generatedUrl,
      }),
    [lang, centerName, generatedUrl]
  );

  useEffect(() => {
    if (isOpen) {
      setCustomMessage('');
    }
  }, [isOpen]);

  const activeMessage = customMessage.trim() ? customMessage : defaultMessage;
  const { whatsappUrl, smsUrl } = useMemo(
    () => buildLinkShareUrls(recipientPhone, activeMessage),
    [recipientPhone, activeMessage]
  );

  if (!isOpen) return null;

  const handleRegenerate = () => {
    setInviteId(generateRegistrationInviteId());
    setCustomMessage('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="alf-geometric-banner px-6 py-4 border-b border-[#C6A15B]/30 flex items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#C6A15B] text-[#14243A] flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#E7D5AC] truncate">
                {centerName}
              </div>
              <h2 className="text-base font-bold text-white truncate">{sl.regLinkTitle}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <p className="text-xs text-slate-600 dark:text-slate-300">{sl.regLinkDesc}</p>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {sl.defaultPledgeOpt}
              </label>
              <input
                type="number"
                min={0}
                step={50}
                placeholder="100+"
                value={defaultPledgeETB}
                onChange={(e) => {
                  setDefaultPledgeETB(e.target.value);
                  setCustomMessage('');
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t.labels.category}
              </label>
              <select
                value={defaultCategory}
                onChange={(e) => {
                  setDefaultCategory(e.target.value as '' | MemberCategory);
                  setCustomMessage('');
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
              >
                <option value="">{t.labels.allCategories}</option>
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
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {lang === 'om'
                ? 'Telegram Bot (Auto-Login @username · Dirqama Miti)'
                : 'Telegram Bot Username (for Auto @username Login · Optional)'}
            </label>
            <input
              type="text"
              value={telegramBotUsername}
              onChange={(e) => {
                setTelegramBotUsername(e.target.value);
                saveConfiguredTelegramBotUsername(e.target.value);
              }}
              placeholder="@AlFurqaanBot"
              className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#203B5B] dark:text-[#C6A15B]" />
                <span>{sl.regLinkTitle}</span>
                <span className="text-[11px] font-mono-tabular text-slate-400">· {inviteId}</span>
              </span>
              <button
                type="button"
                onClick={handleRegenerate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{sl.generateRegLinkBtn}</span>
              </button>
            </div>

            <LinkVisualPreviewCard
              kind="register"
              url={generatedUrl}
              lang={lang}
              shareText={activeMessage}
              openUrl={generatedUrl}
              openLabel={sl.openLinkBtn}
              hideBanner
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {sl.recipientPhoneLabel}
            </label>
            <input
              type="tel"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder={sl.recipientPhonePlaceholder}
              className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-tabular text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#294A70]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {sl.messagePreviewLabel}
            </label>
            <textarea
              rows={3}
              value={activeMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#294A70]"
            />
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-[#1E293B]">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{sl.sendWhatsappBtn}</span>
              </a>
              <a
                href={smsUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#203B5B] hover:bg-[#14243A] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#E7D5AC]" />
                <span>{sl.sendSmsBtn}</span>
              </a>
            </div>

            {onOpenRegistrationForm && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRegistrationForm();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{t.actions.addMember}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
