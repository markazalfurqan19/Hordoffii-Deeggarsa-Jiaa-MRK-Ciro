import React, { useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Crop,
  FileDown,
  FileText,
  Grid2x2,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Printer,
  X,
} from 'lucide-react';
import { CenterSetting, Contribution } from '../types';
import { Language } from '../i18n';
import { MemberSummaryReportRow } from '../utils/pdfGenerator';
import {
  CR80_GRID_CAPACITY,
  Cr80PdfLayout,
  exportCr80MemberCardPdf,
  getCr80LayoutMeta,
} from '../utils/cr80CardPdfExporter';

interface Cr80CardPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeRow: MemberSummaryReportRow | null;
  batchRows: MemberSummaryReportRow[];
  initialScope?: 'single' | 'batch';
  contributions: Contribution[];
  centerSettings: CenterSetting;
  ethiopianYear: number;
  nowEth: { month: string; year: number; day: number; monthNumber: number };
  lang: Language;
  issuedDateIso?: string;
  onExported?: (fileName: string) => void;
}

const LayoutSchematicPreview: React.FC<{
  layout: Cr80PdfLayout;
  includeCropMarks: boolean;
  includePrintHeader: boolean;
  includeBackSide: boolean;
}> = ({ layout, includeCropMarks, includePrintHeader, includeBackSide }) => {
  if (layout === 'cr80_exact_front') {
    return (
      <svg viewBox="0 0 220 130" className="w-full h-32">
        <rect x="34" y="20" width="152" height="90" rx="7" fill="#FAF7EC" stroke="#071B3D" strokeWidth="2.2" />
        <rect x="34" y="20" width="152" height="19" rx="7" fill="#071B3D" />
        <rect x="34" y="34" width="152" height="5" fill="#071B3D" />
        <rect x="34" y="38" width="152" height="2" fill="#D4AF37" />
        <rect x="44" y="47" width="46" height="44" rx="4" fill="#E2E8F0" />
        <rect x="97" y="47" width="80" height="8" rx="2" fill="#CBD5E1" />
        <rect x="97" y="59" width="60" height="6" rx="2" fill="#E2E8F0" />
        <rect x="97" y="70" width="80" height="21" rx="3" fill="#ECFDF5" stroke="#6EE7B7" strokeWidth="0.8" />
        <rect x="34" y="99" width="152" height="11" rx="4" fill="#071B3D" />
        <text x="110" y="124" textAnchor="middle" fontSize="9" fontWeight="700" fill="#475569">
          85.67 × 54.00 mm · Page 1 (Front)
        </text>
      </svg>
    );
  }

  if (layout === 'cr80_exact_duplex') {
    return (
      <svg viewBox="0 0 220 130" className="w-full h-32">
        {/* Page 1 Front */}
        <rect x="14" y="24" width="90" height="58" rx="5" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1.8" />
        <rect x="14" y="24" width="90" height="13" rx="4" fill="#071B3D" />
        <rect x="14" y="36" width="90" height="1.6" fill="#D4AF37" />
        <rect x="20" y="43" width="24" height="26" rx="2" fill="#E2E8F0" />
        <rect x="48" y="43" width="48" height="26" rx="2" fill="#ECFDF5" stroke="#6EE7B7" strokeWidth="0.8" />
        <text x="59" y="95" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#071B3D">
          P1 · Front
        </text>

        {/* Page 2 Back */}
        <rect x="116" y="24" width="90" height="58" rx="5" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1.8" />
        <rect x="116" y="24" width="90" height="13" rx="4" fill="#0B285B" />
        <rect x="116" y="36" width="90" height="1.6" fill="#D4AF37" />
        <rect x="122" y="43" width="78" height="7" rx="1.5" fill="#0B5E34" />
        <rect x="122" y="52" width="78" height="4" rx="1" fill="#E2E8F0" />
        <rect x="122" y="58" width="78" height="4" rx="1" fill="#CBD5E1" />
        <rect x="122" y="64" width="78" height="4" rx="1" fill="#E2E8F0" />
        <text x="161" y="95" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#047857">
          P2 · Reverse
        </text>
        <text x="110" y="120" textAnchor="middle" fontSize="8.8" fontWeight="700" fill="#475569">
          85.67 × 54.00 mm · Duplex PVC Ready
        </text>
      </svg>
    );
  }

  if (layout === 'a4_front_back_proof') {
    return (
      <svg viewBox="0 0 220 136" className="w-full h-32">
        <rect x="66" y="4" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
        {includePrintHeader && (
          <>
            <rect x="72" y="9" width="76" height="9" fill="#071B3D" />
            <rect x="72" y="17.2" width="76" height="1.2" fill="#D4AF37" />
          </>
        )}
        <rect x="74" y={includePrintHeader ? 22 : 12} width="72" height="8" rx="1.5" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="0.6" />

        {/* Front Proof */}
        <rect x="81" y={includePrintHeader ? 35 : 26} width="58" height="36" rx="2.5" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1.2" />
        <rect x="81" y={includePrintHeader ? 35 : 26} width="58" height="8" rx="2" fill="#071B3D" />
        {includeCropMarks && (
          <g stroke="#64748B" strokeWidth="0.8">
            <line x1="77" y1={includePrintHeader ? 35 : 26} x2="80" y2={includePrintHeader ? 35 : 26} />
            <line x1="140" y1={includePrintHeader ? 35 : 26} x2="143" y2={includePrintHeader ? 35 : 26} />
            <line x1="77" y1={includePrintHeader ? 71 : 62} x2="80" y2={includePrintHeader ? 71 : 62} />
            <line x1="140" y1={includePrintHeader ? 71 : 62} x2="143" y2={includePrintHeader ? 71 : 62} />
          </g>
        )}

        {/* Dashed fold line */}
        <line x1="72" y1={includePrintHeader ? 76 : 67} x2="148" y2={includePrintHeader ? 76 : 67} stroke="#94A3B8" strokeWidth="0.8" strokeDasharray="3 2" />

        {/* Reverse Proof */}
        <rect x="81" y={includePrintHeader ? 81 : 72} width="58" height="36" rx="2.5" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1.2" />
        <rect x="81" y={includePrintHeader ? 81 : 72} width="58" height="8" rx="2" fill="#0B5E34" />
        {includeCropMarks && (
          <g stroke="#64748B" strokeWidth="0.8">
            <line x1="77" y1={includePrintHeader ? 81 : 72} x2="80" y2={includePrintHeader ? 81 : 72} />
            <line x1="140" y1={includePrintHeader ? 81 : 72} x2="143" y2={includePrintHeader ? 81 : 72} />
            <line x1="77" y1={includePrintHeader ? 117 : 108} x2="80" y2={includePrintHeader ? 117 : 108} />
            <line x1="140" y1={includePrintHeader ? 117 : 108} x2="143" y2={includePrintHeader ? 117 : 108} />
          </g>
        )}
        <text x="166" y="55" fontSize="8" fontWeight="700" fill="#071B3D">Front</text>
        <text x="166" y="100" fontSize="8" fontWeight="700" fill="#047857">Reverse</text>
      </svg>
    );
  }

  if (layout === 'a4_folded_wallet_pass') {
    return (
      <svg viewBox="0 0 220 136" className="w-full h-32">
        <rect x="66" y="4" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
        {includePrintHeader && (
          <>
            <rect x="72" y="9" width="76" height="8" fill="#071B3D" />
            <rect x="72" y="16.2" width="76" height="1.1" fill="#D4AF37" />
          </>
        )}
        {[0, 1].map((idx) => {
          const y = (includePrintHeader ? 26 : 16) + idx * 50;
          return (
            <g key={`fold-${idx}`}>
              <rect x="73" y={y} width="37" height="26" rx="1.2" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1" />
              <rect x="73" y={y} width="37" height="6" fill="#071B3D" />
              <rect x="110" y={y} width="37" height="26" rx="1.2" fill="#F0FDF4" stroke="#0B5E34" strokeWidth="1" />
              <rect x="110" y={y} width="37" height="6" fill="#0B5E34" />
              <line x1="110" y1={y - 2} x2="110" y2={y + 28} stroke="#64748B" strokeWidth="0.9" strokeDasharray="2 1.5" />
              <rect x="88" y={y + 1.5} width="7" height="1.8" rx="0.9" fill="#FFFFFF" opacity="0.8" />
              <rect x="125" y={y + 1.5} width="7" height="1.8" rx="0.9" fill="#FFFFFF" opacity="0.8" />
              <rect x="73" y={y + 29} width="74" height="8" rx="1" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="0.6" />
            </g>
          );
        })}
        <text x="166" y="42" fontSize="7.5" fontWeight="700" fill="#071B3D">Side-by-side</text>
        <text x="166" y="52" fontSize="7.5" fontWeight="700" fill="#047857">Fold Center</text>
      </svg>
    );
  }

  if (layout === 'a4_grid_4up_large') {
    return (
      <svg viewBox="0 0 220 136" className="w-full h-32">
        <rect x={includeBackSide ? 36 : 66} y="5" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
        {includePrintHeader && (
          <>
            <rect x={includeBackSide ? 42 : 72} y="10" width="76" height="8" fill="#071B3D" />
            <rect x={includeBackSide ? 42 : 72} y="17.2" width="76" height="1.1" fill="#D4AF37" />
          </>
        )}
        {[0, 1].map((r) =>
          [0, 1].map((c) => {
            const x = (includeBackSide ? 43 : 73) + c * 39;
            const y = (includePrintHeader ? 26 : 16) + r * 44;
            return (
              <g key={`f4-${r}-${c}`}>
                <rect x={x} y={y} width="35" height="27" rx="1.8" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1" />
                <rect x={x} y={y} width="35" height="6.5" rx="1.2" fill="#071B3D" />
                <rect x={x + 3} y={y + 10} width="10" height="12" rx="1" fill="#E2E8F0" />
                <rect x={x + 15} y={y + 10} width="17" height="12" rx="1" fill="#ECFDF5" />
              </g>
            );
          })
        )}
        {includeBackSide && (
          <g transform="translate(98, 0)">
            <rect x="36" y="5" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
            {includePrintHeader && (
              <>
                <rect x="42" y="10" width="76" height="8" fill="#0B5E34" />
                <rect x="42" y="17.2" width="76" height="1.1" fill="#D4AF37" />
              </>
            )}
            {[0, 1].map((r) =>
              [0, 1].map((c) => (
                <rect
                  key={`b4-${r}-${c}`}
                  x={43 + c * 39}
                  y={(includePrintHeader ? 26 : 16) + r * 44}
                  width="35"
                  height="27"
                  rx="1.8"
                  fill="#F0FDF4"
                  stroke="#047857"
                  strokeWidth="1"
                />
              ))
            )}
          </g>
        )}
      </svg>
    );
  }

  if (layout === 'a4_member_certificate_card') {
    return (
      <svg viewBox="0 0 220 136" className="w-full h-32">
        <rect x="66" y="4" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
        <rect x="72" y="9" width="76" height="7" fill="#071B3D" />
        <rect x="72" y="15.2" width="76" height="1" fill="#D4AF37" />
        <rect x="72" y="19" width="76" height="58" rx="1.5" fill="#FFFDF6" stroke="#D4AF37" strokeWidth="1.1" />
        <rect x="88" y="23" width="44" height="4" rx="1" fill="#071B3D" />
        <rect x="76" y="31" width="68" height="24" rx="1" fill="#ECFDF5" stroke="#CBD5E1" strokeWidth="0.6" />
        <circle cx="136" cy="66" r="6" fill="none" stroke="#B91C1C" strokeWidth="1.1" />
        <line x1="76" y1="69" x2="106" y2="69" stroke="#64748B" strokeWidth="0.8" />
        <line x1="70" y1="83" x2="150" y2="83" stroke="#94A3B8" strokeWidth="0.8" strokeDasharray="3 2" />
        <rect x="72" y="90" width="36" height="24" rx="1.5" fill="#FAF7EC" stroke="#071B3D" strokeWidth="1" />
        <rect x="72" y="90" width="36" height="5" fill="#071B3D" />
        <rect x="112" y="90" width="36" height="24" rx="1.5" fill="#F0FDF4" stroke="#0B5E34" strokeWidth="1" />
        <rect x="112" y="90" width="36" height="5" fill="#0B5E34" />
        <text x="164" y="45" fontSize="7.4" fontWeight="700" fill="#071B3D">12-Mo Ledger</text>
        <text x="164" y="103" fontSize="7.4" fontWeight="700" fill="#047857">+ Cutout Card</text>
      </svg>
    );
  }

  // a4_batch_grid
  return (
    <svg viewBox="0 0 220 136" className="w-full h-32">
      <rect x={includeBackSide ? 36 : 66} y="5" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
      {includePrintHeader && (
        <>
          <rect x={includeBackSide ? 42 : 72} y="10" width="76" height="8" fill="#071B3D" />
          <rect x={includeBackSide ? 42 : 72} y="17.2" width="76" height="1.1" fill="#D4AF37" />
        </>
      )}
      {[0, 1, 2, 3].map((r) =>
        [0, 1].map((c) => {
          const x = (includeBackSide ? 44 : 74) + c * 38;
          const y = (includePrintHeader ? 23 : 14) + r * 24;
          return (
            <g key={`f-${r}-${c}`}>
              <rect x={x} y={y} width="34" height="20" rx="1.8" fill="#FAF7EC" stroke="#071B3D" strokeWidth="0.9" />
              <rect x={x} y={y} width="34" height="5" rx="1.2" fill="#071B3D" />
              {includeCropMarks && (
                <line x1={x - 1.5} y1={y} x2={x + 0.5} y2={y} stroke="#64748B" strokeWidth="0.6" />
              )}
            </g>
          );
        })
      )}
      {includeBackSide && (
        <g transform="translate(98, 0)">
          <rect x="36" y="5" width="88" height="124" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
          {includePrintHeader && (
            <>
              <rect x="42" y="10" width="76" height="8" fill="#0B5E34" />
              <rect x="42" y="17.2" width="76" height="1.1" fill="#D4AF37" />
            </>
          )}
          {[0, 1, 2, 3].map((r) =>
            [0, 1].map((c) => {
              const x = 44 + c * 38;
              const y = (includePrintHeader ? 23 : 14) + r * 24;
              return (
                <rect
                  key={`b-${r}-${c}`}
                  x={x}
                  y={y}
                  width="34"
                  height="20"
                  rx="1.8"
                  fill="#F0FDF4"
                  stroke="#047857"
                  strokeWidth="0.9"
                />
              );
            })
          )}
        </g>
      )}
    </svg>
  );
};

export const Cr80CardPdfModal: React.FC<Cr80CardPdfModalProps> = ({
  isOpen,
  onClose,
  activeRow,
  batchRows,
  initialScope = 'single',
  contributions,
  centerSettings,
  ethiopianYear,
  nowEth,
  lang,
  issuedDateIso,
  onExported,
}) => {
  const [layout, setLayout] = useState<Cr80PdfLayout>(
    initialScope === 'batch' ? 'a4_batch_grid' : 'a4_front_back_proof'
  );
  const [scope, setScope] = useState<'single' | 'batch'>(initialScope);
  const [includeCropMarks, setIncludeCropMarks] = useState(true);
  const [includePrintHeader, setIncludePrintHeader] = useState(true);
  const [includeBackSide, setIncludeBackSide] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; label: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setScope(initialScope === 'batch' && batchRows.length > 0 ? 'batch' : 'single');
      setLayout(
        initialScope === 'batch' && batchRows.length > 1
          ? 'a4_batch_grid'
          : 'a4_front_back_proof'
      );
      setErrorMsg(null);
      setProgress(null);
    }
  }, [isOpen, initialScope, batchRows.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, exporting, onClose]);

  if (!isOpen) return null;

  const targetRows =
    scope === 'batch' && batchRows.length > 0
      ? batchRows
      : activeRow
        ? [activeRow]
        : [];
  const meta = getCr80LayoutMeta(layout);

  const layoutOptions: Array<{
    id: Cr80PdfLayout;
    icon: React.FC<{ className?: string }>;
    title: string;
    subtitle: string;
  }> = [
    {
      id: 'a4_front_back_proof',
      icon: LayoutTemplate,
      title: lang === 'om' ? 'Waraqaa Proof A4 (Fuula Duraa Fi Duubaa)' : 'A4 Front & Back Proof Sheet',
      subtitle: lang === 'om'
        ? 'Mallattoo muruu, mata-duree fi ragaalee mirkaneessaa waliin'
        : 'With crop marks, fold line, metadata & official seal',
    },
    {
      id: 'cr80_exact_duplex',
      icon: Layers,
      title: lang === 'om' ? 'CR80 Sirrii Duplex (Fuula 2)' : 'Exact CR80 Duplex (2 Pages)',
      subtitle: lang === 'om'
        ? '85.67 × 54.00 mm — Fuula duraa fi duubaa (PVC ready)'
        : '85.67 × 54.00 mm exact PVC wallet card (Front + Reverse)',
    },
    {
      id: 'cr80_exact_front',
      icon: FileText,
      title: lang === 'om' ? 'CR80 Sirrii Fuula Duraa Qofa' : 'Exact CR80 Front Only',
      subtitle: lang === 'om'
        ? '85.67 × 54.00 mm — Maxxansa kaardii salphaa'
        : '85.67 × 54.00 mm exact single-sided card',
    },
    {
      id: 'a4_folded_wallet_pass',
      icon: BookOpen,
      title: lang === 'om' ? 'Kaardii Dacha’uu / Lanyard Badge (A4)' : 'Folded Wallet & Lanyard Badge (A4)',
      subtitle: lang === 'om'
        ? 'Fuula duraa Fi duubaa cinaa cinaan, sarara dachaasuu Fi qabduu waliin'
        : 'Side-by-side 1:1 CR80 with center fold seam & lanyard punch guide',
    },
    {
      id: 'a4_member_certificate_card',
      icon: Award,
      title: lang === 'om' ? 'Waraqaa Ragaa Miseensaa + Kaardii CR80' : 'Member Summary Certificate + CR80 Card',
      subtitle: lang === 'om'
        ? 'Gabaasa ji’oota 12, chaappaa ofisaa Fi kaardii muramee bahu waliin'
        : '12-month ledger, official seal & detachable CR80 front/back cutout',
    },
    {
      id: 'a4_grid_4up_large',
      icon: LayoutGrid,
      title: lang === 'om' ? 'Waraqaa A4 Guddaa 4-Up (2×2)' : 'A4 Large Proof Sheet (4-Up · 2×2)',
      subtitle: lang === 'om'
        ? 'Kaardii guddaa dubbisuuf mijatu (106%), fuula duubaa waliin'
        : '4 enlarged high-clarity cards per A4 page (optional duplex back)',
    },
    {
      id: 'a4_batch_grid',
      icon: Grid2x2,
      title: lang === 'om' ? 'Waraqaa A4 8-Up (Kaardii 8/Fuula)' : 'A4 Cut-Ready Sheet (8-Up)',
      subtitle: lang === 'om'
        ? `Tarree 2×4, hanga kaardii ${CR80_GRID_CAPACITY} fuula tokkotti`
        : `Exact 1:1 scale 2×4 grid (${CR80_GRID_CAPACITY} cards per page)`,
    },
  ];

  const handleExport = async () => {
    if (targetRows.length === 0 || exporting) return;
    setExporting(true);
    setErrorMsg(null);
    setProgress({ current: 0, total: targetRows.length, label: targetRows[0].memberName });
    try {
      const fileName = await exportCr80MemberCardPdf({
        rows: targetRows,
        contributions,
        center: centerSettings,
        ethiopianYear,
        nowEth,
        lang,
        layout,
        includeCropMarks,
        includePrintHeader,
        includeBackSide,
        issuedDateIso,
        onProgress: (current, total, label) => {
          setProgress({ current, total, label });
        },
      });
      if (fileName) {
        onExported?.(fileName);
        onClose();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : lang === 'om'
            ? 'PDF qopheessuu irratti rakkoon uumameera.'
            : 'Failed to generate the CR80 PDF export.'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'om' ? 'CR80 PDF Baasi' : 'Export CR80 Member Card PDF'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[#D4AF37]/60 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#071B3D] text-white px-5 py-3.5 border-b border-[#D4AF37]/50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/60 flex items-center justify-center shrink-0">
              <Printer className="w-4 h-4 text-[#FACC15]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                {lang === 'om'
                  ? 'CR80 Kaardii Dijitaalaa — PDF Maxxansaa Qulqulluu'
                  : 'Export CR80 Digital Member Card PDF'}
              </h3>
              <p className="text-[11px] text-[#E7D5AC] truncate">
                {lang === 'om'
                  ? 'Akkaataa maxxansaa PVC/A4 sirrii, mallattoo muruu Fi fuula duubaa waliin'
                  : 'Professional print layout formatting with exact CR80 sizing, crop marks & duplex back'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            aria-label={lang === 'om' ? 'Cufi' : 'Close'}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {/* Scope Selector */}
          {batchRows.length > 1 && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] p-1">
              <button
                type="button"
                disabled={!activeRow}
                onClick={() => setScope('single')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  scope === 'single'
                    ? 'bg-[#071B3D] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-[#1E293B]'
                }`}
              >
                {lang === 'om'
                  ? `Miseensa Ammaa (${activeRow?.memberId || '—'})`
                  : `Current Member (${activeRow?.memberId || '—'})`}
              </button>
              <button
                type="button"
                onClick={() => setScope('batch')}
                className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  scope === 'batch'
                    ? 'bg-[#071B3D] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-[#1E293B]'
                }`}
              >
                {lang === 'om'
                  ? `Tuuta Miseensotaa (${batchRows.length})`
                  : `Batch Export (${batchRows.length} cards)`}
              </button>
            </div>
          )}

          {/* Layout Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {layoutOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = layout === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayout(opt.id)}
                  className={`text-left rounded-xl border-2 p-3 transition-all cursor-pointer flex items-start gap-2.5 ${
                    selected
                      ? 'border-[#071B3D] bg-[#FAF7EC] dark:bg-[#1E293B] dark:border-[#D4AF37]'
                      : 'border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0B1120] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-[#071B3D] text-[#FACC15]'
                        : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                      {opt.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {opt.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Preview + Print Formatting Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50/80 dark:bg-[#0B1120] p-3.5">
            <div className="sm:col-span-6">
              <LayoutSchematicPreview
                layout={layout}
                includeCropMarks={includeCropMarks}
                includePrintHeader={includePrintHeader}
                includeBackSide={includeBackSide}
              />
              <div className="text-center text-[10.5px] font-mono-tabular font-bold text-slate-500 dark:text-slate-400 mt-1">
                {meta.pageSizeLabel}
              </div>
            </div>

            <div className="sm:col-span-6 space-y-2.5 text-xs">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {lang === 'om' ? 'Filannoo Maxxansaa' : 'Print Layout Options'}
              </div>

              {meta.supportsCropMarks && (
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={includeCropMarks}
                    onChange={(e) => setIncludeCropMarks(e.target.checked)}
                    className="rounded border-slate-300 text-[#071B3D] focus:ring-[#D4AF37]"
                  />
                  <Crop className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {lang === 'om' ? 'Mallattoo muruu (Crop Marks)' : 'Precision crop / cut marks'}
                  </span>
                </label>
              )}

              {meta.supportsPrintHeader && (
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={includePrintHeader}
                    onChange={(e) => setIncludePrintHeader(e.target.checked)}
                    className="rounded border-slate-300 text-[#071B3D] focus:ring-[#D4AF37]"
                  />
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {lang === 'om' ? 'Mata-duree Wiirtuu Fi guyyaa' : 'Official center header & footer'}
                  </span>
                </label>
              )}

              {meta.supportsBackToggle && (
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={includeBackSide}
                    onChange={(e) => setIncludeBackSide(e.target.checked)}
                    className="rounded border-slate-300 text-[#071B3D] focus:ring-[#D4AF37]"
                  />
                  <Layers className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {lang === 'om'
                      ? 'Fuula duubaa (Mirrored Duplex)'
                      : 'Add mirrored reverse sheet (duplex)'}
                  </span>
                </label>
              )}

              {!meta.supportsCropMarks && !meta.supportsPrintHeader && !meta.supportsBackToggle && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 p-2.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {lang === 'om'
                      ? 'Hanga kaardii PVC sirrii (85.67 × 54.00 mm) qulqullina HiDPI waliin qophaa’a.'
                      : 'Ready for direct PVC/thermal card printing at exact CR80 dimensions (2056 × 1296 px source).'}
                  </span>
                </div>
              )}

              <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'om'
                  ? `Kaardii qophaa’u: ${targetRows.length} · Bara ${ethiopianYear} E.C.`
                  : `Cards to export: ${targetRows.length} · ${ethiopianYear} E.C.`}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {progress && exporting && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="truncate">
                  {lang === 'om' ? 'Qophaa’aa jira:' : 'Rendering:'} {progress.label}
                </span>
                <span className="font-mono-tabular">
                  {progress.current} / {progress.total}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#071B3D] via-[#0B5E34] to-[#D4AF37] transition-all duration-200"
                  style={{
                    width: `${Math.min(100, Math.round((progress.current / Math.max(1, progress.total)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0B1120] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="rounded-lg border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer"
          >
            {lang === 'om' ? 'Haqi' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={exporting || targetRows.length === 0}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>
              {exporting
                ? lang === 'om'
                  ? 'PDF qophaa’aa jira...'
                  : 'Exporting PDF...'
                : lang === 'om'
                  ? 'CR80 PDF Buusi'
                  : 'Download CR80 PDF'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
