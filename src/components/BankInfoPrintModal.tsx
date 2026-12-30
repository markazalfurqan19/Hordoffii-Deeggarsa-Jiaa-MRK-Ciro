import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Image as ImageIcon, Link2, Printer, X } from 'lucide-react';
import { CenterSetting, formatEthiopianDate } from '../types';
import { Language, TRANSLATIONS } from '../i18n';
import { downloadBankInfoImagePNG } from '../utils/bankImageUtils';
import { printSheetElement } from '../utils/printHelper';
import {
  CBE_PRIMARY_ACCOUNT,
  CBE_PRIMARY_ACCOUNT_NAME,
  buildDirectPaymentLinks,
} from '../utils/paymentLink';
import { copyRichLinkWithVisualImage } from '../utils/linkPreviewMeta';

interface BankInfoPrintModalProps {
  isOpen: boolean;
  centerSettings: CenterSetting;
  lang: Language;
  onClose: () => void;
}

export const BankInfoPrintModal: React.FC<BankInfoPrintModalProps> = ({
  isOpen,
  centerSettings,
  lang,
  onClose,
}) => {
  const [exporting, setExporting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'cbe' | 'telebirr' | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const directLinks = useMemo(
    () => buildDirectPaymentLinks({ centerSettings }),
    [centerSettings]
  );

  if (!isOpen) return null;

  const t = TRANSLATIONS[lang];
  const centerName = centerSettings.centerName || t.centerDefaultName;
  const centerContact = [centerSettings.phone, centerSettings.email].filter(Boolean).join(' · ');

  const handleDownloadPNG = async () => {
    setExporting(true);
    try {
      await downloadBankInfoImagePNG(centerSettings, lang);
    } finally {
      setExporting(false);
    }
  };

  const handleCopyPaymentLink = async (key: 'cbe' | 'telebirr', url: string) => {
    try {
      await copyRichLinkWithVisualImage({
        kind: 'payment',
        lang,
        url,
        customTitle:
          key === 'telebirr'
            ? `telebirr (*127#) · ${centerName}`
            : `CBE (*889#) · ${centerName}`,
      });
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="no-print px-6 py-4 border-b border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t.labels.bankDetails}
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {t.labels.printBankInfo}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.labels.closePanel}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1E293B] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable Bank Info Sheet */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {/* Interactive Shareable Direct Website Payment Links (CBE & Telebirr) */}
          <div className="no-print rounded-xl border alf-border alf-surface-muted p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold alf-text-brand">
              <Link2 className="w-3.5 h-3.5 alf-text-gold shrink-0" />
              <span>{t.cbePay.directLinksTitle}</span>
            </div>

            {([
              { key: 'cbe' as const, label: t.cbePay.cbeDirectLinkLabel, info: directLinks.cbe },
              {
                key: 'telebirr' as const,
                label: t.cbePay.telebirrDirectLinkLabel,
                info: directLinks.telebirr,
              },
            ]).map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="text-[11px] font-semibold alf-text-secondary">
                  {item.label} · <span className="font-mono-tabular">{item.info.accountNumber}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={item.info.websiteUrl}
                    aria-label={item.label}
                    className="flex-1 min-w-0 rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-[11px] font-mono-tabular alf-text-primary"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyPaymentLink(item.key, item.info.websiteUrl)}
                    className="inline-flex items-center gap-1 rounded-lg border alf-border alf-surface px-2.5 py-1.5 text-[11px] font-bold alf-text-primary hover:opacity-85 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedKey === item.key ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedKey === item.key ? t.cbePay.copiedLabel : t.cbePay.copyPayLinkBtn}
                    </span>
                  </button>
                  <a
                    href={item.info.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg alf-btn-primary px-2.5 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{t.shareLinks.openLinkBtn}</span>
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div
            ref={sheetRef}
            className="print-receipt-sheet rounded-xl border border-slate-200 bg-white text-slate-900 overflow-hidden"
          >
            <div className="bg-[#0B1F3A] px-6 py-5 flex items-center gap-4 text-white">
              <img
                src="/assets/aistudio/loog_6003b99d.jpg"
                alt="Al-Furqaan Logo"
                className="w-14 h-14 rounded-full object-cover border border-amber-300/40 bg-white shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-base font-bold text-[#D4AF37] leading-snug">
                  {centerName}
                </div>
                <div className="text-[11px] text-slate-200 tracking-wide mt-0.5">
                  {lang === 'om'
                    ? 'ODEEFFANNOO BAANKII FI TELEBIRR'
                    : 'OFFICIAL BANK & TELEBIRR ACCOUNT DETAILS'}
                </div>
                {centerContact && (
                  <div className="text-[11px] text-slate-300 mt-1 font-mono-tabular">
                    {centerContact}
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 space-y-5 text-xs">
              {centerSettings.bankAccountDetails && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A8A]">
                    {t.labels.bankDetails}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 whitespace-pre-line leading-relaxed">
                    {centerSettings.bankAccountDetails}
                  </div>
                </div>
              )}

              {/* CBE *889# & telebirr -> CBE *127#/SuperApp Quick Checkout Box on Printed Sheet */}
              <div className="rounded-xl border border-emerald-700/25 bg-emerald-50/70 p-4 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                  {t.cbePay.directLinksTitle}
                </div>
                <div className="text-xs font-bold text-slate-900 font-mono-tabular">
                  CBE (*889#): {CBE_PRIMARY_ACCOUNT} · {CBE_PRIMARY_ACCOUNT_NAME}
                </div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  1) *889# + PIN → 2) Transfer to Other CBE Account → 3) {CBE_PRIMARY_ACCOUNT} → 4) Amount &amp; Order ID/Name → 5) Confirm &quot;{CBE_PRIMARY_ACCOUNT_NAME}&quot; &amp; reply 1 → 6) Submit FT... SMS Ref
                </p>
                <div className="pt-1.5 border-t border-emerald-700/20 text-xs font-bold text-slate-900 font-mono-tabular">
                  telebirr → CBE ({CBE_PRIMARY_ACCOUNT}) (*127# / SuperApp):
                </div>
                <p className="text-[11px] text-slate-700 leading-relaxed">
                  Dial *127# (or open the telebirr SuperApp) → Send Money → Transfer to Bank → Commercial Bank of Ethiopia (CBE) → {CBE_PRIMARY_ACCOUNT}, type amount, verify &quot;{CBE_PRIMARY_ACCOUNT_NAME}&quot;, &amp; confirm with telebirr PIN.
                </p>
              </div>

              {centerSettings.bankInfoImage && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col items-center justify-center">
                  <img
                    src={centerSettings.bankInfoImage}
                    alt={t.labels.bankImageLabel}
                    className="max-h-96 w-auto rounded-lg object-contain border border-slate-200 bg-white"
                  />
                </div>
              )}

              {!centerSettings.bankAccountDetails && !centerSettings.bankInfoImage && (
                <div className="py-8 text-center text-slate-500">
                  {lang === 'om'
                    ? 'Odeeffannoon baankii ykn suuraan ammaaf hin galmoofne.'
                    : 'No bank details or image saved yet.'}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4 text-[11px] text-slate-500">
                <span>Jazaakumullaahu Khayran — {centerName}</span>
                <span className="font-mono-tabular">
                  {formatEthiopianDate(new Date(), { withMonthName: true })}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="no-print px-6 py-4 border-t border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0F172A]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            {t.labels.closePanel}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleDownloadPNG()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-[#0B1F3A] dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{exporting ? '...' : t.labels.downloadBankImage}</span>
            </button>
            <button
              type="button"
              onClick={() => printSheetElement(sheetRef.current, 'Al-Furqaan-Bank-Info')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132f57] dark:bg-blue-700 dark:hover:bg-blue-600 text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.actions.printReceipt}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
