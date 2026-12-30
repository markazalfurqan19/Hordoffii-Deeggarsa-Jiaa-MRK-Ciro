import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileDown,
  Maximize2,
  Printer,
  Scissors,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CenterSetting, formatETB } from '../types';
import { Language } from '../i18n';
import { MemberSummaryReportRow } from '../utils/pdfGenerator';
import { printSheetElement } from '../utils/printHelper';

export type IdCardPrintLayout = 'landscape_full' | 'cr80_actual' | 'a4_portrait';

interface IdCardPrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  cardRef: React.RefObject<HTMLDivElement | null>;
  row: MemberSummaryReportRow | null;
  centerSettings: CenterSetting;
  ethiopianYear: number;
  nowEth: { month: string; year: number; day: number; monthNumber: number };
  lang: Language;
  onDownloadPdf?: () => Promise<void> | void;
  busyPdf?: boolean;
}

const BASE_CARD_WIDTH_PX = 1028;
const BASE_CARD_HEIGHT_PX = 648;
const MM_TO_PX = 96 / 25.4;

export const IdCardPrintPreviewModal: React.FC<IdCardPrintPreviewModalProps> = ({
  isOpen,
  onClose,
  cardRef,
  row,
  centerSettings,
  ethiopianYear,
  nowEth,
  lang,
  onDownloadPdf,
  busyPdf = false,
}) => {
  const [layout, setLayout] = useState<IdCardPrintLayout>('landscape_full');
  const [showCutMarks, setShowCutMarks] = useState(true);
  const [showPrintHeader, setShowPrintHeader] = useState(true);
  const [zoom, setZoom] = useState(1);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const cloneHostRef = useRef<HTMLDivElement | null>(null);
  const printAreaRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(820);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Measure available preview canvas width
  useEffect(() => {
    if (!isOpen) return;
    const el = canvasViewportRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.max(320, el.clientWidth - 48));
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  // Reset layout/zoom gracefully each time the modal opens
  useEffect(() => {
    if (isOpen) {
      setZoom(1);
    }
  }, [isOpen, row?.memberId]);

  // Clone the live ID card DOM safely into the preview canvas (no raw HTML injection)
  useEffect(() => {
    if (!isOpen) return;
    const host = cloneHostRef.current;
    const source = cardRef.current;
    if (!host || !source) return;

    const clone = source.cloneNode(true) as HTMLElement;
    clone.style.margin = '0';
    clone.style.boxShadow = 'none';
    clone.style.transform = 'none';
    clone.style.width = `${BASE_CARD_WIDTH_PX}px`;
    clone.style.minHeight = `${BASE_CARD_HEIGHT_PX}px`;
    clone.classList.remove('hover:shadow-2xl');

    host.replaceChildren(clone);
    return () => {
      host.replaceChildren();
    };
  }, [isOpen, cardRef, row?.memberId, ethiopianYear, layout]);

  const paperMeta = useMemo(() => {
    if (layout === 'landscape_full') {
      return {
        pageWidthPx: 297 * MM_TO_PX,
        pageHeightPx: 210 * MM_TO_PX,
        cardRenderWidthPx: 278 * MM_TO_PX,
        paperLabel: 'A4 Landscape · 297 × 210 mm',
        pageRule: '@page { size: A4 landscape; margin: 6mm; }',
      };
    }
    if (layout === 'cr80_actual') {
      return {
        pageWidthPx: 210 * MM_TO_PX,
        pageHeightPx: 297 * MM_TO_PX,
        cardRenderWidthPx: 85.67 * MM_TO_PX,
        paperLabel: 'CR80 Actual (A4 Portrait) · 85.67 × 54.00 mm',
        pageRule: '@page { size: A4 portrait; margin: 10mm; }',
      };
    }
    return {
      pageWidthPx: 210 * MM_TO_PX,
      pageHeightPx: 297 * MM_TO_PX,
      cardRenderWidthPx: 186 * MM_TO_PX,
      paperLabel: 'A4 Portrait · 210 × 297 mm',
      pageRule: '@page { size: A4 portrait; margin: 10mm; }',
    };
  }, [layout]);

  const previewPaperScale = useMemo(() => {
    const baseFit = Math.min(1, containerWidth / paperMeta.pageWidthPx);
    return Math.max(0.28, Math.min(1.4, baseFit * zoom));
  }, [containerWidth, paperMeta.pageWidthPx, zoom]);

  const cardInnerScale = paperMeta.cardRenderWidthPx / BASE_CARD_WIDTH_PX;
  const cardInnerHeightPx = BASE_CARD_HEIGHT_PX * cardInnerScale;

  if (!isOpen || !row) return null;

  const printedDateLabel = `${String(nowEth.day).padStart(2, '0')} ${nowEth.month} ${nowEth.year} E.C.`;

  const handlePrintNow = () => {
    const target = printAreaRef.current;
    if (!target) return;

    const cardWidthCss =
      layout === 'cr80_actual'
        ? '85.67mm'
        : layout === 'a4_portrait'
          ? '186mm'
          : '278mm';
    const cardScaleForPrint =
      layout === 'cr80_actual'
        ? (85.67 * MM_TO_PX) / BASE_CARD_WIDTH_PX
        : layout === 'a4_portrait'
          ? (186 * MM_TO_PX) / BASE_CARD_WIDTH_PX
          : (278 * MM_TO_PX) / BASE_CARD_WIDTH_PX;
    const cardHeightCss =
      layout === 'cr80_actual'
        ? '54mm'
        : `${Math.round(BASE_CARD_HEIGHT_PX * cardScaleForPrint)}px`;

    const extraStyles = `
      .id-preview-print-page {
        width: 100% !important;
        min-height: auto !important;
        height: auto !important;
        padding: ${layout === 'cr80_actual' ? '14mm 0 0 0' : '0'} !important;
        margin: 0 auto !important;
        background: #ffffff !important;
        box-shadow: none !important;
        border: none !important;
        transform: none !important;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
      }
      .id-preview-print-header {
        width: ${cardWidthCss} !important;
      }
      .id-preview-card-frame {
        width: ${cardWidthCss} !important;
        height: ${cardHeightCss} !important;
        ${showCutMarks ? 'outline: 0.35mm dashed #64748b !important; outline-offset: 2mm !important;' : 'outline: none !important;'}
      }
      .id-preview-card-scaler {
        width: ${BASE_CARD_WIDTH_PX}px !important;
        transform: scale(${cardScaleForPrint.toFixed(5)}) !important;
        transform-origin: top left !important;
      }
      .print-receipt-sheet {
        width: ${BASE_CARD_WIDTH_PX}px !important;
        max-width: ${BASE_CARD_WIDTH_PX}px !important;
      }
    `;

    printSheetElement(
      target,
      `Al-Furqaan-ID-Report-${row.memberId}-${ethiopianYear}-EC`,
      {
        pageRule: paperMeta.pageRule,
        extraStyles,
      }
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1120]/75 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="id-print-preview-title"
    >
      <div
        className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#1E293B] bg-[#0B1F3A] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#C6A15B]/20 border border-[#C6A15B]/50 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4 text-[#FACC15]" />
            </div>
            <div className="min-w-0">
              <h2
                id="id-print-preview-title"
                className="text-sm sm:text-base font-bold truncate"
              >
                {lang === 'om'
                  ? 'Ilaalcha Duraa Maxxansa Kaardii ID'
                  : 'Member ID Card Print Preview'}
              </h2>
              <p className="text-[11px] text-slate-300 font-mono-tabular truncate">
                {row.memberName} · {row.memberId} · {ethiopianYear} E.C. ·{' '}
                {formatETB(row.monthlyPledgeETB)}/
                {lang === 'om' ? "ji'a" : 'mo'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'om' ? 'Cufi' : 'Close'}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Print Controls Toolbar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] flex flex-wrap items-center justify-between gap-3">
          {/* Layout Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  id: 'landscape_full',
                  label: lang === 'om' ? 'A4 Bal’ina (Landscape)' : 'A4 Full Landscape',
                },
                {
                  id: 'cr80_actual',
                  label: lang === 'om' ? 'Hamma ID Dhugaa (CR80)' : 'Actual CR80 (85.67×54mm)',
                },
                {
                  id: 'a4_portrait',
                  label: lang === 'om' ? 'A4 Dhaabbataa (Portrait)' : 'A4 Portrait',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLayout(opt.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  layout === opt.id
                    ? 'border-[#203B5B] bg-[#203B5B] text-white dark:border-[#C6A15B] dark:bg-[#C6A15B] dark:text-[#0B1120]'
                    : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Options & Zoom */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCutMarks((prev) => !prev)}
              aria-pressed={showCutMarks}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                showCutMarks
                  ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-600 dark:text-slate-400'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Sarara Muru' : 'Cut Guides'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPrintHeader((prev) => !prev)}
              aria-pressed={showPrintHeader}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                showPrintHeader
                  ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-600 dark:text-slate-400'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Mata-duree' : 'Header Info'}</span>
            </button>

            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] overflow-hidden">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                className="p-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="px-2 py-1 text-[11px] font-mono-tabular font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] inline-flex items-center gap-1 cursor-pointer"
                title={lang === 'om' ? 'Gara duraa deebisi' : 'Reset zoom'}
              >
                <Maximize2 className="w-3 h-3 opacity-60" />
                <span>{Math.round(zoom * 100)}%</span>
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.4, Math.round((z + 0.15) * 100) / 100))}
                className="p-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Simulated Paper Sheet Preview Canvas */}
        <div
          ref={canvasViewportRef}
          className="flex-1 overflow-auto bg-slate-200/85 dark:bg-[#070C17] p-5 sm:p-7 flex justify-center items-start min-h-[340px]"
        >
          <div
            style={{
              width: Math.round(paperMeta.pageWidthPx * previewPaperScale),
              height: Math.round(paperMeta.pageHeightPx * previewPaperScale),
            }}
            className="relative shrink-0 transition-[width,height] duration-200"
          >
            <div
              style={{
                width: paperMeta.pageWidthPx,
                height: paperMeta.pageHeightPx,
                transform: `scale(${previewPaperScale})`,
                transformOrigin: 'top left',
              }}
              className="bg-white rounded-md shadow-[0_18px_45px_rgba(15,23,42,0.28)] ring-1 ring-slate-300/80 overflow-hidden"
            >
              <div
                ref={printAreaRef}
                className="id-preview-print-page w-full h-full flex flex-col items-center justify-start pt-10 px-6 bg-white text-slate-900"
              >
                {showPrintHeader && (
                  <div
                    style={{ width: paperMeta.cardRenderWidthPx }}
                    className="id-preview-print-header mb-3 flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-500 border-b border-slate-200 pb-1.5"
                  >
                    <span className="font-semibold text-slate-700 truncate">
                      {centerSettings.centerName}
                    </span>
                    <span className="shrink-0">
                      {row.memberId} · {ethiopianYear} E.C. · {printedDateLabel}
                    </span>
                  </div>
                )}

                <div
                  style={{
                    width: paperMeta.cardRenderWidthPx,
                    height: cardInnerHeightPx,
                    outline: showCutMarks ? '1.5px dashed #64748b' : 'none',
                    outlineOffset: '8px',
                  }}
                  className="id-preview-card-frame relative overflow-hidden bg-white"
                >
                  <div
                    ref={cloneHostRef}
                    style={{
                      width: BASE_CARD_WIDTH_PX,
                      transform: `scale(${cardInnerScale})`,
                      transformOrigin: 'top left',
                    }}
                    className="id-preview-card-scaler"
                  />
                </div>

                {layout === 'cr80_actual' && (
                  <p className="no-print mt-8 text-[12px] text-slate-500 text-center max-w-md">
                    {lang === 'om'
                      ? 'Kaardiin kun hamma ID dhugaa (CR80: 85.67 × 54.00 mm) irratti maxxanfama. Maxxansa keessatti "Scale: 100%" filadhaa.'
                      : 'This card is laid out at actual physical CR80 ID size (85.67 × 54.00 mm). Choose "Scale: 100%" in your printer dialog.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            {paperMeta.paperLabel}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-[#1E293B] text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] cursor-pointer"
            >
              {lang === 'om' ? 'Cufi' : 'Close'}
            </button>
            {onDownloadPdf && (
              <button
                type="button"
                disabled={busyPdf}
                onClick={() => void onDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-semibold text-emerald-800 dark:text-emerald-300 disabled:opacity-50 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{busyPdf ? '...' : lang === 'om' ? 'PDF Buusi' : 'Download PDF'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#203B5B] hover:bg-[#14243A] dark:bg-[#C6A15B] dark:hover:bg-[#E7D5AC] dark:text-[#0B1120] text-xs font-bold text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{lang === 'om' ? 'Amma Maxxansi' : 'Print Now'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
