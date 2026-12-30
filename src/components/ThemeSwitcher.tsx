import React from 'react';
import { Check, Gem, Moon, Sun } from 'lucide-react';
import { Language, TRANSLATIONS } from '../i18n';

export type AppTheme = 'light' | 'dark' | 'deep-blue-emerald';

interface ThemeSwitcherProps {
  theme: AppTheme;
  onChange: (next: AppTheme) => void;
  lang: Language;
  variant?: 'header' | 'sidebar' | 'portal';
  compact?: boolean;
}

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  theme,
  onChange,
  lang,
  variant = 'header',
  compact = false,
}) => {
  const t = TRANSLATIONS[lang];

  const options: {
    id: AppTheme;
    label: string;
    title: string;
    swatchClass: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'light',
      label: t.theme.shortLight,
      title: t.theme.ivoryHeritage,
      swatchClass: 'alf-swatch-ivory',
      icon: <Sun className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'dark',
      label: t.theme.shortDark,
      title: t.theme.emeraldNight,
      swatchClass: 'alf-swatch-emerald',
      icon: <Moon className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'deep-blue-emerald',
      label: t.theme.shortDeepBlueEmerald,
      title: t.theme.deepBlueEmerald,
      swatchClass: 'alf-swatch-sapphire',
      icon: <Gem className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  const cycleTheme = () => {
    const next: AppTheme =
      theme === 'light' ? 'dark' : theme === 'dark' ? 'deep-blue-emerald' : 'light';
    onChange(next);
  };

  if (variant === 'sidebar' && compact) {
    const activeOpt = options.find((o) => o.id === theme) || options[0];
    return (
      <button
        type="button"
        onClick={cycleTheme}
        title={`${t.theme.themeLabel}: ${activeOpt.title}`}
        aria-label={`${t.theme.themeLabel}: ${activeOpt.title}`}
        className="w-full p-2 rounded-lg border-2 border-white/30 bg-white/10 text-white hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
      >
        <span className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${activeOpt.swatchClass}`} />
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <div
        role="radiogroup"
        aria-label={t.theme.themeLabel}
        className="rounded-xl border border-white/25 bg-black/25 p-1.5 space-y-1.5"
      >
        <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-200 flex items-center justify-between">
          <span>{t.theme.themeLabel}</span>
          <span className="text-white font-semibold">3</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {options.map((opt) => {
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                title={opt.title}
                onClick={() => onChange(opt.id)}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'border-2 border-white bg-white text-slate-950 shadow-sm'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20 hover:border-white/45'
                }`}
              >
                <span className="flex items-center gap-1">
                  <span className={`w-2.5 h-2.5 rounded-full border-2 shrink-0 ${opt.swatchClass}`} />
                  {opt.icon}
                </span>
                <span className="truncate max-w-full">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label={t.theme.themeLabel}
      className="inline-flex items-center gap-1 rounded-xl p-1 alf-theme-bar shrink-0"
    >
      {options.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.title}
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              active ? 'alf-theme-option-active shadow-xs' : 'alf-theme-option-idle'
            }`}
          >
            <span className={`w-2.5 h-2.5 rounded-full border-2 shrink-0 ${opt.swatchClass}`} />
            {opt.icon}
            <span className={variant === 'header' ? 'hidden md:inline' : 'inline'}>
              {opt.label}
            </span>
            {active && <Check className="w-3 h-3 shrink-0 hidden sm:inline" />}
          </button>
        );
      })}
    </div>
  );
};
