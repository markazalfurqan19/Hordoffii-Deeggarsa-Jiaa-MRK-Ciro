import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Share2 } from 'lucide-react';
import { Language } from '../i18n';
import {
  ShareLinkPreviewKind,
  buildCanonicalShareText,
  copyRichLinkWithVisualImage,
  formatShortDisplayUrl,
  resolveShareLinkPreview,
  shareLinkOnly,
} from '../utils/linkPreviewMeta';

interface LinkVisualPreviewCardProps {
  kind: ShareLinkPreviewKind;
  url: string;
  lang: Language;
  shareText?: string;
  customTitle?: string;
  customDescription?: string;
  openUrl?: string;
  onOpen?: () => void;
  openLabel?: string;
  compact?: boolean;
  hideBanner?: boolean;
}

export const LinkVisualPreviewCard: React.FC<LinkVisualPreviewCardProps> = ({
  kind,
  url,
  lang,
  shareText,
  customTitle,
  customDescription,
  openUrl,
  onOpen,
  openLabel,
  compact = false,
  hideBanner = false,
}) => {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const preview = resolveShareLinkPreview(kind, lang);
  const title = customTitle?.trim() || preview.title;
  const description = customDescription?.trim() || preview.description;
  const hostLabel = formatShortDisplayUrl(url);
  const canonicalShareText = buildCanonicalShareText({
    messageText: shareText,
    title,
    description,
    url,
  });

  const showTempNotice = (msg: string, durationMs = 2400) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), durationMs);
  };

  const handleCopyLink = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await copyRichLinkWithVisualImage({
        kind,
        lang,
        url,
        messageText: canonicalShareText,
        customTitle: title,
        customDescription: description,
      });
      showTempNotice(
        lang === 'om' ? 'Liinkiin Copy Ta’eera' : 'Link copied'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleShareLink = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await shareLinkOnly({
        title,
        text: canonicalShareText,
        description,
        url,
      });
      showTempNotice(
        outcome === 'shared'
          ? lang === 'om'
            ? 'Qoodamuuf qophaa’e'
            : 'Ready to share'
          : lang === 'om'
            ? 'Liinkiin Copy Ta’eera'
            : 'Link copied'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] overflow-hidden shadow-xs">
      <div className={compact && !hideBanner ? 'flex flex-col sm:flex-row' : 'flex flex-col'}>
        {!hideBanner && (
          <div
            className={`relative bg-[#07152B] overflow-hidden shrink-0 ${
              compact ? 'sm:w-48 aspect-[1200/630] sm:aspect-auto' : 'w-full aspect-[1200/630]'
            }`}
          >
            <img
              src={preview.imagePath}
              alt={preview.altText}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="flex-1 min-w-0 p-3 flex flex-col justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                {hostLabel} · {preview.badge}
              </span>
              {notice && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
                  <Check className="w-3 h-3" />
                  {notice}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <img
                src={preview.faviconPath}
                alt="Al-Furqaan favicon"
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded-full object-cover bg-white ring-1 ring-slate-200 dark:ring-slate-700 shrink-0"
              />
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {title}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
              {description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#14315B] dark:bg-blue-700 dark:hover:bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>{lang === 'om' ? 'Liinkii Copy Godhi' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleShareLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Share2 className="w-3 h-3" />
              <span>{lang === 'om' ? 'Liinkii Ergi' : 'Share Link'}</span>
            </button>
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{openLabel || (lang === 'om' ? 'Bani' : 'Open')}</span>
              </button>
            ) : openUrl ? (
              <a
                href={openUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-[#1E293B] px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{openLabel || (lang === 'om' ? 'Bani' : 'Open')}</span>
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
