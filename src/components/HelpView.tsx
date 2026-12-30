import React from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  CreditCard,
  HelpCircle,
  IdCard,
  Landmark,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Language } from '../i18n';

interface HelpViewProps {
  centerName: string;
  roleLabel: string;
  lang: Language;
  onNavigateTab: (
    tab:
      | 'dashboard'
      | 'members'
      | 'pledges'
      | 'collections'
      | 'contributions'
      | 'reports'
      | 'memberCards'
      | 'notifications'
      | 'settings'
  ) => void;
  onOpenPayPortal: () => void;
  onOpenPublicPortal: () => void;
}

export const HelpView: React.FC<HelpViewProps> = ({
  centerName,
  roleLabel,
  lang,
  onNavigateTab,
  onOpenPayPortal,
  onOpenPublicPortal,
}) => {
  const om = lang === 'om';

  const guides = [
    {
      title: om ? 'Miseensota Fi Kaardii ID (CR80 PNG)' : 'Members & CR80 ID Cards',
      description: om
        ? "Miseensota haaraa galmeessi, haala isaanii calali, CSV baasi, akkasumas kaardii ID CR80 PNG maxxansaaf qopheessi."
        : 'Register new members, filter by status tabs, export CSV directories, and generate CR80 PNG ID cards for printing.',
      icon: <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
      actionLabel: om ? 'Miseensota Bani' : 'Open Members',
      onClick: () => onNavigateTab('members'),
    },
    {
      title: om ? 'Waadaa Fi Seenaa Jijjiiramaa' : 'Monthly Pledges & History',
      description: om
        ? "Waadaa ji'aa miseensotaa hordofi, jijjiirama hamma maallaqaa seenaa waliin galmeessi, dirqama ji'aas qopheessi."
        : 'Manage ongoing monthly commitments, amend amounts with full audit timeline history, and generate monthly obligations.',
      icon: <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
      actionLabel: om ? 'Waadaa Bani' : 'Open Pledges',
      onClick: () => onNavigateTab('pledges'),
    },
    {
      title: om ? 'Sassaabbii Fi Mirkaneessa Nagahee' : 'Collections & Receipt Verification',
      description: om
        ? "Kaffaltiiwwan eegaa jiran (pending) sakatta'i, ragaa baankii ilaali, mirkaneessi ykn nagahee PDF qopheessi."
        : 'Review pending payment submissions, inspect bank transfer proof images, approve entries, and print or share PDF receipts.',
      icon: <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
      actionLabel: om ? 'Sassaabbii Bani' : 'Open Sassaabbii',
      onClick: () => onNavigateTab('contributions'),
    },
    {
      title: om ? "Hordoffii Ji'aa Fi Kan Darban" : 'Overdue & Monthly Follow-Up',
      description: om
        ? "Miseensota ji'a filatame keessatti hin kaffalle ykn gartokkee kaffalan addaan baasi, yaadachiisa ergi ykn kaffaltii galmeessi."
        : 'Track unpaid, overdue, and partial monthly obligations for the active Ethiopian period and log remaining balances quickly.',
      icon: <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
      actionLabel: om ? 'Hordoffii Bani' : 'Open Hordoffii',
      onClick: () => onNavigateTab('collections'),
    },
    {
      title: om ? 'Gabaasa, Chaartii Fi PDF/CSV' : 'Reports, Charts & Exports',
      description: om
        ? "Madaallii galma ji'aa fi buusii qabatamaa ilaali, PDF Galmee Guutuu, Cuunfaa Faayinaansii, CSV fi Excel baasi."
        : 'Compare monthly targets against actual contributions, download the Full Center Ledger PDF, Summary PDF, CSV, and Excel reports.',
      icon: <BarChart3 className="w-4 h-4 text-teal-600 dark:text-teal-400" />,
      actionLabel: om ? 'Gabaasa Bani' : 'Open Reports',
      onClick: () => onNavigateTab('reports'),
    },
    {
      title: om ? 'Beeksisawwan Fi Yaadachiisa' : 'Notifications & Reminders',
      description: om
        ? "Yaadachiisa kaffaltii Telegram, WhatsApp ykn imeeliidhaan miseensotaaf qopheessi, kan hin dubbifaminis hordofi."
        : 'Prepare and dispatch payment reminders via Telegram, WhatsApp, or email and monitor unread alerts.',
      icon: <Bell className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
      actionLabel: om ? 'Beeksisawwan Bani' : 'Open Notifications',
      onClick: () => onNavigateTab('notifications'),
    },
  ];

  const tips = [
    {
      title: om ? 'Kalendara Itoophiyaa' : 'Ethiopian Calendar Period',
      detail: om
        ? "Filannoon ji'aa fi waggaa bar gubbaa irra jiru Daashboordii fi Hordoffii waliin kallattiin wal qabata. Yeroo hundaa ji'a ammaa irratti banama."
        : 'The Ethiopian month and year selector in the top bar defaults to the current period and stays synced across Overview and Follow-Up views.',
    },
    {
      title: om ? 'Barbaacha Ariifachiisaa' : 'Instant Global Search',
      detail: om
        ? "Maqaa miseensaa, koodii (ALF-M-###), bilbila ykn lakkoofsa nagahee bar gubbaa irratti barreessiitii battalumatti argadhu."
        : 'Type any member name, code (ALF-M-###), phone number, or receipt number into the top search bar to jump directly to matching records.',
    },
    {
      title: om ? 'Maxxansa Qulqulluu (Print / PDF)' : 'Clean Printing & Export',
      detail: om
        ? "Yeroo gabaasa ykn nagahee maxxansitu sidebar fi bar gubbaan ofumaan dhokatu; gabateewwanii fi kaardiiwwanis osoo hin muramin bahu."
        : 'Sidebar navigation and top chrome automatically hide during printing so reports, receipts, and charts fit cleanly without overlapping headers.',
    },
  ];

  return (
    <div className="space-y-6">
      <section className="alf-geometric-banner rounded-2xl border border-amber-400/35 px-6 py-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5 text-amber-200" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-amber-200">{centerName}</div>
              <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
                {om ? 'Gargaarsa Fi Qajeelfama Sirnaa' : 'Help & Operational Guide'}
              </h2>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                {om
                  ? `Gahee keessan ammaa: ${roleLabel}`
                  : `Current access role: ${roleLabel}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenPayPortal}
              className="inline-flex items-center gap-1.5 rounded-lg alf-btn-accent px-3 py-2 text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span>{om ? 'Liinkii Kaffaltii (*889#)' : 'CBE *889# Pay Link'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenPublicPortal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <IdCard className="w-3.5 h-3.5" />
              <span>{om ? 'Portalii Miseensaa' : 'Public Portal'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{om ? "Qindaa'ina" : 'Settings'}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {guides.map((item) => (
          <div
            key={item.title}
            className="alf-surface alf-kpi-glow-subtle rounded-xl border p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg alf-surface-muted border alf-border flex items-center justify-center shrink-0">
                  {item.icon}
                </span>
                <h3 className="text-sm font-bold alf-text-primary leading-snug">{item.title}</h3>
              </div>
              <p className="text-xs alf-text-secondary leading-relaxed">{item.description}</p>
            </div>
            <button
              type="button"
              onClick={item.onClick}
              className="self-start inline-flex items-center gap-1.5 rounded-lg border alf-border alf-surface-muted hover:alf-btn-primary px-3 py-1.5 text-xs font-semibold alf-text-brand hover:text-white transition-colors cursor-pointer"
            >
              <span>{item.actionLabel}</span>
            </button>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {tips.map((tip, idx) => (
          <div key={tip.title} className="alf-surface rounded-xl border p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold alf-text-brand">
              {idx === 0 ? (
                <Calendar className="w-4 h-4 shrink-0" />
              ) : idx === 1 ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>{tip.title}</span>
            </div>
            <p className="text-xs alf-text-secondary leading-relaxed">{tip.detail}</p>
          </div>
        ))}
      </section>

      <section className="alf-surface rounded-xl border p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold alf-text-primary">
            {om ? 'Kaardii ID CR80 PNG Fi Liinkiilee Share' : 'CR80 PNG ID Cards & Share Links'}
          </h3>
          <p className="text-xs alf-text-muted">
            {om
              ? 'Kaardii miseensaa CR80 PNG qopheessuu, preview ilaaluu fi liinkii galmee/kaffaltii qooduu.'
              : 'Preview and download CR80 PNG member ID cards and copy canonical share links.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateTab('memberCards')}
          className="inline-flex items-center gap-1.5 rounded-lg alf-btn-primary px-4 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
        >
          <IdCard className="w-4 h-4" />
          <span>{om ? 'Kaardii ID Bani' : 'Open ID Cards & Links'}</span>
        </button>
      </section>
    </div>
  );
};
