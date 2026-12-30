import React, { useState } from 'react';
import { Check, ImageDown, Loader2 } from 'lucide-react';
import { Language } from '../i18n';
import { exportElementToPng } from '../utils/exportElementPng';

interface PngExportButtonProps {
  targetRef: React.RefObject<HTMLElement | null>;
  filename: string;
  lang: Language;
  label?: string;
  compact?: boolean;
  className?: string;
  expandScrollableTables?: boolean;
}

export const PngExportButton: React.FC<PngExportButtonProps> = ({
  targetRef,
  filename,
  lang,
  label,
  compact = false,
  className = '',
  expandScrollableTables = true,
}) => {
  const [status, setStatus] = useState<'idle' | 'busy' | 'done'>('idle');

  const handleExport = async () => {
    const el = targetRef.current;
    if (!el || status === 'busy') return;
    setStatus('busy');
    try {
      await exportElementToPng(el, {
        filename,
        expandScrollableTables,
      });
      setStatus('done');
      window.setTimeout(() => setStatus('idle'), 1600);
    } catch (err) {
      console.error('PNG export failed:', err);
      setStatus('idle');
    }
  };

  const defaultLabel =
    lang === 'om' ? 'PNG Buusi' : 'PNG';
  const titleText =
    lang === 'om'
      ? "Akka suuraa PNG qulqullina olaanaatti buusi"
      : 'Download as high-resolution PNG image';

  return (
    <button
      type="button"
      data-png-exclude="true"
      onClick={() => void handleExport()}
      disabled={status === 'busy'}
      title={titleText}
      aria-label={titleText}
      className={`no-print png-export-ignore inline-flex items-center gap-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
        status === 'done'
          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
          : 'border-slate-200 dark:border-[#243248] bg-white dark:bg-[#0B1120] hover:bg-slate-50 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200'
      } ${compact ? 'px-2 py-1 text-[11px] font-semibold' : 'px-2.5 py-1.5 text-xs font-semibold'} ${className}`}
    >
      {status === 'busy' ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C6A15B]" />
      ) : status === 'done' ? (
        <Check className="w-3.5 h-3.5" />
      ) : (
        <ImageDown className="w-3.5 h-3.5 text-[#0B1F3A] dark:text-[#FACC15]" />
      )}
      <span>
        {status === 'busy'
          ? '...'
          : status === 'done'
            ? lang === 'om'
              ? 'Buufame'
              : 'Saved'
            : label || defaultLabel}
      </span>
    </button>
  );
};
